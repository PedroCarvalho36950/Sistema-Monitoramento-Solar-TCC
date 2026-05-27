/*
TCC - Sistema de Monitoramento de Sujidade em Painéis Fotovoltaicos
Versão 5.0 (final) — Frontend React + TypeScript
Esse código faz parte do Frontend integrado com o Backend em Python (Flask)
Orientador: Marcos Antônio de Sousa (Marcão)
Alunos: Pedro Henrique da Silva Carvalho e Vinícius Faria do Amaral.
*/

// Importações das funções

import { useState, useCallback, useRef } from "react";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine, Cell,
} from "recharts";


// ─── CONFIG ─────────────────────────────────
const API             = "http://localhost:5000";
const LIMIAR_MODERADO = 3.0;   // % de perda que ativa alerta amarelo
const LIMIAR_SEVERO   = 10.0;  // % de perda que ativa alerta vermelho
const POR_PAG         = 15;    // linhas por página na tabela

// ─── TIPOS ──────────────────────────────────
/*
Tipos que definem a forma dos dados que circulam no sistema.
Se adicionar nova coluna na planilha, adicione o campo aqui também.
*/

interface EstiloLabel { label: string; cor: string; bg: string; }

// Linha do período SUJO (inclui perda e classificação)
interface DiarioSujoRow extends EstiloLabel {
  data:       string;
  dataFmt:    string;
  geracao:    number | null;  // Geracao_Suja_kWh
  geracaoNorm:number | null;  // Geracao_Suja_Norm
  perda:      number | null;  // Perda_Potencia_%
  mediaMovel: number | null;  // Media_Movel_%
}

// Linha do período LIMPO (referência — sem perda)
interface DiarioLimpoRow {
  data:        string;
  dataFmt:     string;
  geracao:     number | null;  // Geracao_Limpa_kWh
  geracaoNorm: number | null;  // Geracao_Limpa_Norm
}

// Linha do resumo mensal
interface MensalRow {
  mes:        string;
  perdaMedia: number;
  perdaMax:   number;
  severo:     number;
  moderado:   number;
  normal:     number;
}

// Resultado completo mapeado do backend
interface Resultado {
  diariosSujo:   DiarioSujoRow[];
  diariosLimpo:  DiarioLimpoRow[];
  mensal:        MensalRow[];
  linhabase:      number;
  totalDiasSujos:    number;
  totalDiasLimpos:   number;
  perdaMedia:        number;
  perdaMaxima:       number;
  ganhoLimpeza:      number;
  diasSevero:        number;
  diasModerado:      number;
  geracaoMediaSuja:  number;
  geracaoMediaLimpa: number;
}

interface CustomTooltipProps {
  active?:  boolean;
  payload?: { color?: string; name?: string; value?: number }[];
  label?:   string;
}

// ─── MAPEIA LABEL DO BACKEND → CORES ────────
/*
Recebe o texto do Python e devolve cor + fundo.
Se mudar label no backend, atualizar aqui também.
É o ponto de conexão entre os textos do Python e as cores do React.
*/

function estiloLabel(label: string): EstiloLabel {
  if (label === "Sujidade Severa")
    return { label: "Sujidade Severa",     cor: "#ef4444", bg: "#450a0a" };
  if (label === "Sujidade moderada")
    return { label: "Sujidade moderada", cor: "#f59e0b", bg: "#451a03" };
  if (label === "Sem sujidade significativa")
    return { label: "Sem sujidade significativa",   cor: "#22c55e", bg: "#052e16" };
  return       { label: "—",             cor: "#4b5563", bg: "#1f2937" };
}

// ─── MAPEIA RESPOSTA DO BACKEND → FRONT ─────

/*
Traduz o JSON do Flask para os objetos que os componentes React consomem.
O backend v5 retorna dados_sujo, dados_limpo e mensal separados.
*/

function mapearResposta(json: Record<string, unknown>): Resultado {
  const dadosSujo  = (json.dados_sujo  as Record<string, unknown>[]) ?? [];
  const dadosLimpo = (json.dados_limpo as Record<string, unknown>[]) ?? [];
  const mensalRaw  = (json.mensal      as Record<string, unknown>[]) ?? [];

  const diariosSujo: DiarioSujoRow[] = dadosSujo.map(d => ({
    data:        String(d["Data"] ?? ""),
    dataFmt:     d["Data"] ? new Date(String(d["Data"])).toLocaleDateString("pt-BR") : "",
    geracao:     d["Geracao_Suja_kWh"]  != null ? +Number(d["Geracao_Suja_kWh"]).toFixed(3)  : null,
    geracaoNorm: d["Geracao_Suja_Norm"] != null ? +Number(d["Geracao_Suja_Norm"]).toFixed(4)  : null,
    perda:       d["Perda_Potencia_%"]  != null ? +Number(d["Perda_Potencia_%"]).toFixed(2)   : null,
    mediaMovel:  d["Media_Movel_%"]     != null ? +Number(d["Media_Movel_%"]).toFixed(2)      : null,
    ...estiloLabel(String(d["Classificacao"] ?? "")),
  }));

  const diariosLimpo: DiarioLimpoRow[] = dadosLimpo.map(d => ({
    data:        String(d["Data"] ?? ""),
    dataFmt:     d["Data"] ? new Date(String(d["Data"])).toLocaleDateString("pt-BR") : "",
    geracao:     d["Geracao_Limpa_kWh"]  != null ? +Number(d["Geracao_Limpa_kWh"]).toFixed(3)  : null,
    geracaoNorm: d["Geracao_Limpa_Norm"] != null ? +Number(d["Geracao_Limpa_Norm"]).toFixed(4)  : null,
  }));

  const mensal: MensalRow[] = mensalRaw.map(m => ({
    mes:        String(m["Mes"] ?? ""),
    perdaMedia: m["Perda_Media_Pct"]      != null ? +Number(m["Perda_Media_Pct"]).toFixed(2)  : 0,
    perdaMax:   m["Perda_Max_Pct"]        != null ? +Number(m["Perda_Max_Pct"]).toFixed(2)    : 0,
    severo:     Number(m["Dias_Limpeza_Urgente"] ?? 0),
    moderado:   Number(m["Dias_Moderada"]        ?? 0),
    normal:     Number(m["Dias_Analisados"] ?? 0)
              - Number(m["Dias_Limpeza_Urgente"] ?? 0)
              - Number(m["Dias_Moderada"] ?? 0),
  }));

  const resumo = (json.resumo as Record<string, number>) ?? {};

  return {
    diariosSujo,
    diariosLimpo,
    mensal,
    linhabase:          Number(json.linhabase         ?? 0),
    totalDiasSujos:    Number(resumo.total_dias_sujos    ?? 0),
    totalDiasLimpos:   Number(resumo.total_dias_limpos   ?? 0),
    perdaMedia:        Number(resumo.perda_media          ?? 0),
    perdaMaxima:       Number(resumo.perda_maxima         ?? 0),
    ganhoLimpeza:      Number(resumo.ganho_medio_limpeza  ?? 0),
    diasSevero:        Number(resumo.dias_severos          ?? 0),
    diasModerado:      Number(resumo.dias_moderados        ?? 0),
    geracaoMediaSuja:  Number(resumo.geracao_media_suja   ?? 0),
    geracaoMediaLimpa: Number(resumo.geracao_media_limpa  ?? 0),
  };
}

// ─── TOOLTIP ────────────────────────────────

// Caixa que aparece ao passar o mouse nos gráficos

const CustomTooltip = ({ active, payload, label }: CustomTooltipProps) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: "#0f172a", border: "1px solid #334155",
      padding: "10px 14px", borderRadius: 8, fontSize: 12, color: "#cbd5e1" }}>
      <p style={{ marginBottom: 4, color: "#94a3b8" }}>{label}</p>
      {payload.map((p: { color?: string; name?: string; value?: number }, i: number) => (
        <p key={i} style={{ color: p.color, margin: "2px 0" }}>
          {p.name}: <strong>{p.value}</strong>
        </p>
      ))}
    </div>
  );
};

// ─── BADGE ──────────────────────────────────

// Pill colorido de status — cores vêm sempre do estiloLabel

const Badge = ({ label, cor, bg }: EstiloLabel) => (
  <span style={{ background: bg, color: cor, border: `1px solid ${cor}33`,
    padding: "2px 10px", borderRadius: 99, fontSize: 11, fontWeight: 600,
    letterSpacing: "0.04em", whiteSpace: "nowrap" }}>{label}</span>
);

// ─── CARD KPI ───────────────────────────────

// Cards numéricos grandes no topo da aplicação

interface KpiCardProps { label: string; value: number | string; unit: string; cor: string; icon: string; }
const KpiCard = ({ label, value, unit, cor, icon }: KpiCardProps) => (
  <div style={{ background: "#0f172a", border: "1px solid #1e293b",
    borderRadius: 12, padding: "20px 24px", flex: 1, minWidth: 140 }}>
    <div style={{ fontSize: 22, marginBottom: 6 }}>{icon}</div>
    <div style={{ fontSize: 28, fontWeight: 700, color: cor, fontFamily: "'DM Mono', monospace" }}>
      {value}<span style={{ fontSize: 14, marginLeft: 4, color: "#64748b" }}>{unit}</span>
    </div>
    <div style={{ fontSize: 12, color: "#64748b", marginTop: 4, letterSpacing: "0.05em" }}>{label}</div>
  </div>
);

// ─── BLOCO GRÁFICO ──────────────────────────

// Container padrão para cada gráfico

interface GraficoBlockProps { titulo: string; subtitulo?: string; children: React.ReactNode; }
const GraficoBlock = ({ titulo, subtitulo, children }: GraficoBlockProps) => (
  <div style={{ background: "#0f172a", border: "1px solid #1e293b",
    borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
    <h3 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 700,
      letterSpacing: "0.08em", color: "#64748b" }}>{titulo}</h3>
    {subtitulo && (
      <p style={{ margin: "0 0 16px", fontSize: 11, color: "#334155" }}>{subtitulo}</p>
    )}
    {!subtitulo && <div style={{ marginBottom: 18 }} />}
    {children}
  </div>
);

// ─── MAIN ───────────────────────────────────

export default function SolarDashboard() {
  const [resultado, setResultado] = useState<Resultado | null>(null); // dados do backend
  const [loading,   setLoading]   = useState(false);                  // aguardando resposta
  const [erro,      setErro]      = useState<string | null>(null);    // mensagem de erro
  const [fileName,  setFileName]  = useState<string | null>(null);    // nome do arquivo
  const [activeTab, setActiveTab] = useState<"sujo" | "limpo" | "mensal">("sujo"); // aba ativa
  const [pagina,    setPagina]    = useState(0);                      // paginação da tabela
  const inputRef = useRef<HTMLInputElement>(null);

/*
handleFile — coração da integração
1. Monta FormData com o arquivo;
2. Envia POST para /processar no Flask;
3. Recebe JSON e chama mapearResposta;
4. Salva no estado resultado
*/

  const handleFile = useCallback(async (file: File) => {
    if (!file) return;
    setLoading(true); setErro(null); setFileName(file.name);
    try {
      const formData = new FormData();
      formData.append("arquivo", file);
      const res = await fetch(`${API}/processar`, { method: "POST", body: formData });
      if (!res.ok) {
        const err = await res.json() as { erro: string };
        throw new Error(err.erro || "Erro no servidor.");
      }
      const json = await res.json() as Record<string, unknown>;
      setResultado(mapearResposta(json));
      setPagina(0);
      setActiveTab("sujo");
    } catch (e) {
      setErro(e instanceof Error ? e.message
        : "Não conectou com o BACKEND. Verificar se o Python está rodando.");
    } finally {
      setLoading(false);
    }
  }, []);

  /* onDrop — suporte a arrastar arquivo para a área de upload */

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const totalPag    = resultado ? Math.ceil(resultado.diariosSujo.length / POR_PAG) : 0;
  const paginaDados = resultado ? resultado.diariosSujo.slice(pagina * POR_PAG, (pagina + 1) * POR_PAG) : [];
  const barCores    = resultado?.mensal.map((m: MensalRow) =>
    m.perdaMedia >= LIMIAR_SEVERO ? "#ef4444" : m.perdaMedia >= LIMIAR_MODERADO ? "#f59e0b" : "#22c55e"
  ) ?? [];
  const intervalo   = (arr: unknown[]) => Math.max(1, Math.floor(arr.length / 8));

  return (
    <div style={{ minHeight: "100vh", background: "#020817",
      fontFamily: "'Syne','DM Sans',sans-serif", color: "#e2e8f0", padding: "32px 24px" }}>
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>

        {/* HEADER */}
        <div style={{ display: "flex", alignItems: "flex-end", gap: 16, marginBottom: 40 }}>
          <div style={{ width: 48, height: 48, borderRadius: 12,
            background: "linear-gradient(135deg,#f59e0b,#dc2626)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: 24, flexShrink: 0 }}>☀</div>
          <div>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1 }}>
              Monitoramento de <span style={{ color: "#f59e0b" }}>Energia Solar</span>
            </h1>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "#475569", letterSpacing: "0.06em" }}>
              SISTEMA DE DETECÇÃO DO GRAU DE SUJIDADE EM MÓDULOS FOTOVOLTAICOS
            </p>
          </div>
        </div>

        {/* UPLOAD */}
        {!resultado && (
          <div onDrop={onDrop} onDragOver={e => e.preventDefault()}
            style={{ border: "1.5px dashed #334155", borderRadius: 16, padding: "56px 32px",
              textAlign: "center", background: "#0f172a", cursor: "pointer" }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>📊</div>
            <p style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Começar a analisar a sujidade</p>
            <p style={{ color: "#64748b", marginBottom: 8, fontSize: 14 }}>Estrutura esperada da planilha de modelo:</p>
            <code style={{ color: "#94a3b8", background: "#1e293b", padding: "8px 14px",
              borderRadius: 6, fontSize: 12, display: "inline-block", marginBottom: 24 }}>
              Data_Sujo · Geracao_Suja_kWh · HSP_Sujo · Data_Limpo · Geracao_Limpa_kWh · HSP_Limpo
            </code>
            <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
              <button onClick={() => inputRef.current?.click()}
                style={{ background: "#f59e0b", color: "#000", border: "none",
                  padding: "12px 28px", borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
                Escolher arquivo
              </button>
              <button onClick={() => window.open(`${API}/modelo`, "_blank")}
                style={{ background: "transparent", color: "#94a3b8", border: "1px solid #334155",
                  padding: "12px 28px", borderRadius: 8, fontWeight: 600, fontSize: 14, cursor: "pointer" }}>
                Baixar modelo de planilha
              </button>
            </div>
            <input ref={inputRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }}
              onChange={e => { if (e.target.files?.[0]) handleFile(e.target.files[0]); }} />
            {loading && <p style={{ marginTop: 20, color: "#f59e0b", fontSize: 14 }}> ⟳ Processando no servidor...</p>}
            {erro    && <p style={{ marginTop: 16, color: "#ef4444", fontSize: 13 }}>⚠️ {erro}</p>}
          </div>
        )}

        {/* RESULTADO */}
        {resultado && (
          <>
          
            {/* Topbar */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
              marginBottom: 28, flexWrap: "wrap", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ background: "#1e293b", border: "1px solid #334155",
                  padding: "6px 14px", borderRadius: 8, fontSize: 13, color: "#94a3b8" }}>
                  📄 {fileName}
                </span>
                <span style={{ color: "#475569", fontSize: 13 }}>
                  {resultado.totalDiasSujos} dias sujos · {resultado.totalDiasLimpos} dias limpos
                </span>
              </div>
              <button onClick={() => { setResultado(null); setFileName(null); setErro(null); }}
                style={{ background: "#1e293b", color: "#e2e8f0", border: "1px solid #334155",
                  padding: "8px 18px", borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
                🔄 Nova análise
              </button>
            </div>

            {/* KPIs */}
            <div style={{ display: "flex", gap: 14, marginBottom: 28, flexWrap: "wrap" }}>
              <KpiCard label="PERDA MÉDIA (SUJO)"   value={resultado.perdaMedia.toFixed(2)}   unit="%" cor={resultado.perdaMedia >= LIMIAR_SEVERO ? "#ef4444" : resultado.perdaMedia >= LIMIAR_MODERADO ? "#f59e0b" : "#22c55e"} icon="📉" />
              <KpiCard label="GANHO APÓS LIMPEZA"   value={resultado.ganhoLimpeza.toFixed(2)} unit="%" cor="#22c55e" icon="🧼" />
              <KpiCard label="DIAS LIMPEZA URGENTE" value={resultado.diasSevero}              unit="DIAS" cor="#ef4444" icon="🚨" />
              <KpiCard label="REFERÊNCIA DE GERAÇÃO LIMPA"   value={resultado.linhabase.toFixed(4)}     unit=""     cor="#60a5fa" icon="📟" />
            </div>

            {/* ── GRÁFICO 1 — Geração período SUJO ── */}
            <GraficoBlock
              titulo="GERAÇÃO — PERÍODO SUJO (kWh)"
              subtitulo="Geração bruta diária antes da limpeza · quanto menor, maior o acúmulo de sujidade">
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={resultado.diariosSujo} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="dataFmt" tick={{ fontSize: 10, fill: "#475569" }}
                    interval={intervalo(resultado.diariosSujo)} />
                  <YAxis tick={{ fontSize: 10, fill: "#475569" }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Line dataKey="geracao" name="Geração suja (kWh)" stroke="#ef4444" dot={false} strokeWidth={1.5} />
                </LineChart>
              </ResponsiveContainer>
            </GraficoBlock>

            {/* ── GRÁFICO 2 — Geração período LIMPO ── */}
            <GraficoBlock
              titulo="GERAÇÃO — PERÍODO LIMPO (kWh)"
              subtitulo={`Geração diária após limpeza · linha de base calculada: ${resultado.linhabase.toFixed(4)} kWh/HSP`}>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={resultado.diariosLimpo} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="dataFmt" tick={{ fontSize: 10, fill: "#475569" }}
                    interval={intervalo(resultado.diariosLimpo)} />
                  <YAxis tick={{ fontSize: 10, fill: "#475569" }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Line dataKey="geracao" name="Geração limpa (kWh)" stroke="#22c55e" dot={false} strokeWidth={1.5} />
                </LineChart>
              </ResponsiveContainer>
            </GraficoBlock>

            {/* ── GRÁFICO 3 — Perda de potência ── */}
            <GraficoBlock
              titulo="PERDA DE POTÊNCIA DIÁRIA (%)"
              subtitulo="ΔP = (1 − P_sujo_norm / linha de base) × 100 · Linha azul = média móvel 7 dias">
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={resultado.diariosSujo} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="dataFmt" tick={{ fontSize: 10, fill: "#475569" }}
                    interval={intervalo(resultado.diariosSujo)} />
                  <YAxis tick={{ fontSize: 10, fill: "#475569" }} />
                  <Tooltip content={<CustomTooltip />} />
                  <ReferenceLine y={LIMIAR_SEVERO}   stroke="#ef4444" strokeDasharray="4 4"
                    label={{ value: "Severo",   fill: "#ef4444", fontSize: 10 }} />
                  <ReferenceLine y={LIMIAR_MODERADO} stroke="#f59e0b" strokeDasharray="4 4"
                    label={{ value: "Moderado", fill: "#f59e0b", fontSize: 10 }} />
                  <Line dataKey="perda"      name="Perda %"    stroke="#f59e0b" dot={false} strokeWidth={1.5} />
                  <Line dataKey="mediaMovel" name="Média 7d"   stroke="#60a5fa" dot={false} strokeWidth={1.5} strokeDasharray="4 3" />
                </LineChart>
              </ResponsiveContainer>
            </GraficoBlock>

            {/* ── GRÁFICO 4 — Perda mensal ── */}
            <GraficoBlock titulo="PERDA MÉDIA MENSAL (%)">
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={resultado.mensal} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="mes" tick={{ fontSize: 11, fill: "#475569" }} />
                  <YAxis              tick={{ fontSize: 10, fill: "#475569" }} />
                  <Tooltip content={<CustomTooltip />} />
                  <ReferenceLine y={LIMIAR_SEVERO}   stroke="#ef4444" strokeDasharray="4 4" />
                  <ReferenceLine y={LIMIAR_MODERADO} stroke="#f59e0b" strokeDasharray="4 4" />
                  <Bar dataKey="perdaMedia" name="Perda média %" radius={[4,4,0,0]}>
                    {resultado.mensal.map((_: MensalRow, i: number) => (
                      <Cell key={i} fill={barCores[i]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </GraficoBlock>

            {/* Tabs */}
            <div style={{ display: "flex", gap: 4, marginBottom: 16 }}>
              {([
                { id: "sujo",   label: "Período Sujo"  },
                { id: "limpo",  label: "Período Limpo" },
                { id: "mensal", label: "Resumo Mensal" },
              ] as const).map(t => (
                <button key={t.id} onClick={() => { setActiveTab(t.id); setPagina(0); }}
                  style={{ padding: "8px 18px", borderRadius: 8, border: "1px solid",
                    fontSize: 13, fontWeight: 600, cursor: "pointer",
                    borderColor: activeTab === t.id ? "#f59e0b" : "#1e293b",
                    background:  activeTab === t.id ? "#f59e0b22" : "transparent",
                    color:       activeTab === t.id ? "#f59e0b" : "#64748b" }}>
                  {t.label}
                </button>
              ))}
            </div>

            {/* Tabela — Período Sujo */}
            {activeTab === "sujo" && (
              <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 12, overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#1e293b" }}>
                      {["Data","Geração (kWh)","Perda (%)","Média Móvel (%)","Status"].map(h => (
                        <th key={h} style={{ padding: "12px 16px", textAlign: "left",
                          color: "#64748b", fontWeight: 600, letterSpacing: "0.05em",
                          fontSize: 11, whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {paginaDados.map((d: DiarioSujoRow, i: number) => (
                      <tr key={i} style={{ borderBottom: "1px solid #1e293b",
                        background: i % 2 === 0 ? "transparent" : "#0f1929" }}>
                        <td style={{ padding: "10px 16px", color: "#94a3b8", fontFamily: "monospace" }}>{d.dataFmt}</td>
                        <td style={{ padding: "10px 16px", color: "#f59e0b", fontFamily: "monospace" }}>
                          {d.geracao != null ? d.geracao.toFixed(3) : "—"}
                        </td>
                        <td style={{ padding: "10px 16px", fontFamily: "monospace",
                          color: (d.perda ?? 0) >= LIMIAR_SEVERO ? "#ef4444"
                               : (d.perda ?? 0) >= LIMIAR_MODERADO ? "#f59e0b" : "#22c55e" }}>
                          {d.perda != null ? d.perda.toFixed(2) + "%" : "—"}
                        </td>
                        <td style={{ padding: "10px 16px", color: "#60a5fa", fontFamily: "monospace" }}>
                          {d.mediaMovel != null ? d.mediaMovel.toFixed(2) + "%" : "—"}
                        </td>
                        <td style={{ padding: "10px 16px" }}>
                          <Badge label={d.label} cor={d.cor} bg={d.bg} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
                  padding: "12px 16px", borderTop: "1px solid #1e293b" }}>
                  <span style={{ fontSize: 12, color: "#64748b" }}>
                    Página {pagina + 1} de {totalPag} · {resultado.totalDiasSujos} registros
                  </span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => setPagina(p => Math.max(0, p - 1))} disabled={pagina === 0}
                      style={{ padding: "6px 14px", borderRadius: 6, border: "1px solid #334155",
                        background: "transparent", color: pagina === 0 ? "#334155" : "#94a3b8",
                        cursor: pagina === 0 ? "default" : "pointer", fontSize: 13 }}>← Anterior</button>
                    <button onClick={() => setPagina(p => Math.min(totalPag - 1, p + 1))} disabled={pagina === totalPag - 1}
                      style={{ padding: "6px 14px", borderRadius: 6, border: "1px solid #334155",
                        background: "transparent", color: pagina === totalPag - 1 ? "#334155" : "#94a3b8",
                        cursor: pagina === totalPag - 1 ? "default" : "pointer", fontSize: 13 }}>Próxima →</button>
                  </div>
                </div>
              </div>
            )}

            {/* Tabela — Período Limpo */}
            {activeTab === "limpo" && (
              <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 12, overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#1e293b" }}>
                      {["Data","Geração (kWh)","Geração Norm. (kWh/HSP)"].map(h => (
                        <th key={h} style={{ padding: "12px 16px", textAlign: "left",
                          color: "#64748b", fontWeight: 600, letterSpacing: "0.05em", fontSize: 11 }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {resultado.diariosLimpo.map((d: DiarioLimpoRow, i: number) => (
                      <tr key={i} style={{ borderBottom: "1px solid #1e293b",
                        background: i % 2 === 0 ? "transparent" : "#0f1929" }}>
                        <td style={{ padding: "10px 16px", color: "#94a3b8", fontFamily: "monospace" }}>{d.dataFmt}</td>
                        <td style={{ padding: "10px 16px", color: "#22c55e", fontFamily: "monospace" }}>
                          {d.geracao != null ? d.geracao.toFixed(3) : "—"}
                        </td>
                        <td style={{ padding: "10px 16px", color: "#94a3b8", fontFamily: "monospace" }}>
                          {d.geracaoNorm != null ? d.geracaoNorm.toFixed(4) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ padding: "12px 16px", borderTop: "1px solid #1e293b",
                  display: "flex", justifyContent: "space-between", fontSize: 12, color: "#64748b" }}>
                  <span>{resultado.totalDiasLimpos} registros</span>
                  <span>Linha de Base: <strong style={{ color: "#22c55e" }}>{resultado.linhabase.toFixed(4)} kWh/HSP</strong></span>
                </div>
              </div>
            )}

            {/* Tabela — Resumo Mensal */}
            {activeTab === "mensal" && (
              <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 12, overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#1e293b" }}>
                      {["Mês","Perda Média (%)","Perda Máx (%)","Dias Urgente","Dias Preventiva","Dias Normal"].map(h => (
                        <th key={h} style={{ padding: "12px 16px", textAlign: "left",
                          color: "#64748b", fontWeight: 600, letterSpacing: "0.05em", fontSize: 11 }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {resultado.mensal.map((m: MensalRow, i: number) => (
                      <tr key={i} style={{ borderBottom: "1px solid #1e293b",
                        background: i % 2 === 0 ? "transparent" : "#0f1929" }}>
                        <td style={{ padding: "10px 16px", fontWeight: 700, color: "#e2e8f0" }}>{m.mes}</td>
                        <td style={{ padding: "10px 16px", fontFamily: "monospace",
                          color: m.perdaMedia >= LIMIAR_SEVERO ? "#ef4444"
                               : m.perdaMedia >= LIMIAR_MODERADO ? "#f59e0b" : "#22c55e" }}>
                          {m.perdaMedia.toFixed(2)}%
                        </td>
                        <td style={{ padding: "10px 16px", fontFamily: "monospace", color: "#94a3b8" }}>
                          {m.perdaMax.toFixed(2)}%
                        </td>
                        <td style={{ padding: "10px 16px" }}>
                          {m.severo > 0
                            ? <Badge label={`${m.severo} dias`} cor="#ef4444" bg="#450a0a" />
                            : <span style={{ color: "#334155" }}>—</span>}
                        </td>
                        <td style={{ padding: "10px 16px" }}>
                          {m.moderado > 0
                            ? <Badge label={`${m.moderado} dias`} cor="#f59e0b" bg="#451a03" />
                            : <span style={{ color: "#334155" }}>—</span>}
                        </td>
                        <td style={{ padding: "10px 16px" }}>
                          <Badge label={`${m.normal} dias`} cor="#22c55e" bg="#052e16" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Legenda */}
            <div style={{ marginTop: 20, display: "flex", gap: 20, flexWrap: "wrap",
              fontSize: 12, color: "#475569" }}>
              <span>🟢 Classe 0: Sem sujidade significativa (ΔP &lt; {LIMIAR_MODERADO}%)</span>
              <span>🟡 Classe 1: Sujidade Moderada ({LIMIAR_MODERADO}% – {LIMIAR_SEVERO}%)</span>
              <span>🔴 Classe 2: Sujidade Severa (ΔP ≥ {LIMIAR_SEVERO}%)</span>
              <span style={{ marginLeft: "auto", color: "#334155", fontFamily: "monospace", fontSize: 11 }}>
                ΔP = (1 − P_sujo_norm / linha de base) × 100
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

//Versão final do frontend