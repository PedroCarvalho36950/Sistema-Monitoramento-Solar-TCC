/*
TCC - Sistema de Monitoramento de Sujidade em Painéis Fotovoltaicos
Versão 4.0 (final) — Frontend React + TypeScript
Esse código faz parte do Frontend integrado com o Backend em Python (Flask)
Orientador: Marcão
Alunos: Pedro Henrique e Vinicius
*/

import { useState, useCallback, useRef } from "react";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine, Cell,
} from "recharts";

// ─── CONFIG ─────────────────
const API             = "http://localhost:5000";  // Endereço do backend Python
const LIMIAR_MODERADO = 3.0;                      // % de perda que ativa o alerta amarelo
const LIMIAR_SEVERO   = 10.0;                     // % de perda que ativa o alerta vermelho
const JANELA_MM       = 7;                        // Dias da média móvel (só para o nome no gráfico)
const POR_PAG         = 15;                       // Linhas por página na tabela

// ─── TIPOS ─────────────

/*
Tipos que definem a forma dos dados que circulam no sistema:
Se adicionar uma nova coluna na planilha por exemplo
para exibir no front, é aqui que você
adiciona o campo novo.
*/

interface EstiloLabel {
  label: string;
  cor:   string;
  bg:    string;
}

interface DiarioRow extends EstiloLabel {
  data:       string;
  dataFmt:    string;
  sujo:       number | null;
  limpo:      number | null;
  perda:      number | null;
  mediaMovel: number | null;
}

interface MensalRow {
  mes:        string;
  perdaMedia: number;
  perdaMax:   number;
  severo:     number;
  moderado:   number;
  normal:     number;
}

interface Resultado {
  diarios:      DiarioRow[];
  mensal:       MensalRow[];
  totalDias:    number;
  perdaGlobal:  number;
  diasSevero:   number;
  diasModerado: number;
}

interface CustomTooltipProps {
  active?:  boolean;
  payload?: { color?: string; name?: string; value?: number }[];
  label?:   string;
}

// ─── MAPEIA LABEL DO BACKEND → CORES ───────────────────────
/*
Recebe o texto que vem do Backend 
("Muita Sujeira", "Sujidade moderada", "Sem sujidade com relevancia") 
Devolve a cor e o fundo correspondente.
Se mudar o nome de algum label no backend 
precisa atualizar aqui também. 
É o ponto de conexão entre os textos do Python e as cores do React.
*/

function estiloLabel(label: string): EstiloLabel {
  if (label === "Muita Sujeira")
    return { label: "Muita Sujeira",     cor: "#ef4444", bg: "#450a0a" };
  if (label === "Sujidade moderada")
    return { label: "Sujidade moderada", cor: "#f59e0b", bg: "#451a03" };
  if (label === "Sem sujidade com relevancia")
    return { label: "Operação normal",   cor: "#22c55e", bg: "#052e16" };
  return       { label: "—",             cor: "#4b5563", bg: "#1f2937" };
}

// ─── MAPEIA RESPOSTA DO BACKEND → FORMATO DO FRONT ─────────
/*
Função principal da integração. 
Pa o JSON que chega do Flask e converte para os objetos que os componentes React trabalham
*/

function mapearResposta(json: Record<string, unknown>): Resultado {
  const diarios = (json.diarios as Record<string, unknown>[]).map(
    (d): DiarioRow => ({
      data:       String(d["Data"] ?? ""),
      dataFmt:    new Date(String(d["Data"])).toLocaleDateString("pt-BR"),
      sujo:       d["Geracao_Sujo_kWh"]  != null ? Number(d["Geracao_Sujo_kWh"])  : null,
      limpo:      d["Geracao_Limpo_kWh"] != null ? Number(d["Geracao_Limpo_kWh"]) : null,
      perda:      d["Perda_Potencia_%"]  != null ? +Number(d["Perda_Potencia_%"]).toFixed(2)  : null,
      mediaMovel: d["Media_Movel_Limpo"] != null ? +Number(d["Media_Movel_Limpo"]).toFixed(2) : null,
      ...estiloLabel(String(d["Classificacao"] ?? "")),
    })
  );

  const mensal = (json.mensal as Record<string, unknown>[]).map(
    (m): MensalRow => ({
      mes:        String(m["Mes"] ?? ""),
      perdaMedia: m["Perda_Media_Pct"] != null ? +Number(m["Perda_Media_Pct"]).toFixed(2) : 0,
      perdaMax:   m["Perda_Max_Pct"]   != null ? +Number(m["Perda_Max_Pct"]).toFixed(2)   : 0,
      severo:     Number(m["Dias_Limpeza_Urgente"] ?? 0),
      moderado:   Number(m["Dias_Moderada"] ?? 0),
      normal:     Number(m["Dias_Analisados"] ?? 0)
                - Number(m["Dias_Limpeza_Urgente"] ?? 0)
                - Number(m["Dias_Moderada"] ?? 0),
    })
  );

  const resumo = json.resumo as Record<string, number>;

  return {
    diarios,
    mensal,
    totalDias:    resumo.total_dias,
    perdaGlobal:  resumo.perda_media,
    diasSevero:   resumo.dias_severo,
    diasModerado: resumo.dias_moderado,
  };
}

// ─── TOOLTIP ────────────────────
/* 
Caixa que aparece ao passar o mouse nos gráficos,
Exibe o nome da linha e o valor em %. 
*/

const CustomTooltip = ({ active, payload, label }: CustomTooltipProps) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: "#0f172a", border: "1px solid #334155",
      padding: "10px 14px", borderRadius: 8, fontSize: 12, color: "#cbd5e1" }}>
      <p style={{ marginBottom: 4, color: "#94a3b8" }}>{label}</p>
      {payload.map((p: { color?: string; name?: string; value?: number }, i: number) => (
        <p key={i} style={{ color: p.color, margin: "2px 0" }}>
          {p.name}: <strong>{p.value}%</strong>
        </p>
      ))}
    </div>
  );
};

// ─── BADGE ───────────────────────────────────
/*
Pill colorido de status,
Usado na coluna "Status" da tabela.
Cores vêm sempre do estiloLabel
*/

const Badge = ({ label, cor, bg }: EstiloLabel) => (
  <span style={{ background: bg, color: cor, border: `1px solid ${cor}33`,
    padding: "2px 10px", borderRadius: 99, fontSize: 11, fontWeight: 600,
    letterSpacing: "0.04em", whiteSpace: "nowrap" }}>{label}</span>
);

// ─── CARD KPI ──────────────────────────────────────────────
// Cards numéricos grandes no começo da aplicação

interface KpiCardProps { label: string; value: number; unit: string; cor: string; icon: string; }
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

// ─── MAIN ───────────────────────────────

export default function SolarDashboard() {
  const [resultado, setResultado] = useState<Resultado | null>(null); // dados processados vindos do backend
  const [loading,   setLoading]   = useState(false); // true enquanto aguarda resposta do servidor
  const [erro,      setErro]      = useState<string | null>(null);  // mensagem de erro para exibir ao usuário
  const [fileName,  setFileName]  = useState<string | null>(null); // nome do arquivo carregado
  const [activeTab, setActiveTab] = useState<"diario" | "mensal">("diario"); // "diario" ou "mensal"
  const [pagina,    setPagina]    = useState(0); // página atual da tabela diária
  const inputRef = useRef<HTMLInputElement>(null); // referência ao input file invisível

  /* const handleFile
  Ponto chave da integração 
  Chamado quando o usuário seleciona ou arrasta um arquivo no local dedicado.
   Faz:
   1 Monta um FormData com o arquivo enviado
   2 Envia para POST http://localhost:5000/processar
   3 Recebe o JSON do Flask
   4 Chama mapearResposta e salva no estado resultado
   5 Em caso de erro, salva a mensagem no estado erro 
  */

  const handleFile = useCallback(async (file: File) => {
    if (!file) return;
    setLoading(true);
    setErro(null);
    setFileName(file.name);
    try {
      const formData = new FormData();
      formData.append("arquivo", file);

      const res = await fetch(`${API}/processar`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json() as { erro: string };
        throw new Error(err.erro || "Erro no servidor.");
      }

      const json = await res.json() as Record<string, unknown>;
      setResultado(mapearResposta(json));
      setPagina(0);
      setActiveTab("diario");

    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : "Não foi possível conectar ao backend. Verifique se o Python está rodando."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  /* const onDrop
  Suporte a arrasto de arquivo
  Captura o arquivo arrastado e passa para o handleFile.
  Funciona em conjunto com o onDragOver que previne o comportamento padrão do browser. 
  */
  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const totalPag    = resultado ? Math.ceil(resultado.diarios.length / POR_PAG) : 0; // total de páginas da tabela
  const paginaDados = resultado ? resultado.diarios.slice(pagina * POR_PAG, (pagina + 1) * POR_PAG) : []; // só as 15 linhas da página atual
  const barCores    = resultado?.mensal.map((m: MensalRow) =>
    m.perdaMedia >= LIMIAR_SEVERO ? "#ef4444" : m.perdaMedia >= LIMIAR_MODERADO ? "#f59e0b" : "#22c55e"
  ) ?? []; // cor de cada barra do gráfico mensal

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
            <p style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Iniciar Análise de Sujidade</p>
            <p style={{ color: "#64748b", marginBottom: 24, fontSize: 14 }}>
              Colunas esperadas:{" "}
              <code style={{ color: "#94a3b8", background: "#1e293b", padding: "2px 6px", borderRadius: 4 }}>
                Data · Geracao_Sujo_kWh · Geracao_Limpo_kWh · HSP/Irradiação
              </code>
            </p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
              <button onClick={() => inputRef.current?.click()}
                style={{ background: "#f59e0b", color: "#000", border: "none",
                  padding: "12px 28px", borderRadius: 8, fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
                Selecionar arquivo
              </button>
              <button onClick={() => window.open(`${API}/modelo`, "_blank")}
                style={{ background: "transparent", color: "#94a3b8", border: "1px solid #334155",
                  padding: "12px 28px", borderRadius: 8, fontWeight: 600, fontSize: 14, cursor: "pointer" }}>
                Baixar template modelo
              </button>
            </div>
            <input ref={inputRef} type="file" accept=".xlsx,.xls" style={{ display: "none" }}
              onChange={e => { if (e.target.files?.[0]) handleFile(e.target.files[0]); }} />
            {loading && <p style={{ marginTop: 20, color: "#f59e0b", fontSize: 14 }}>⏳ Processando no servidor...</p>}
            {erro    && <p style={{ marginTop: 16, color: "#ef4444", fontSize: 13 }}>⚠️ {erro}</p>}
          </div>
        )}

        {/* RESULTADO */}
        {resultado && (
          <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
              marginBottom: 28, flexWrap: "wrap", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ background: "#1e293b", border: "1px solid #334155",
                  padding: "6px 14px", borderRadius: 8, fontSize: 13, color: "#94a3b8" }}>
                  📄 {fileName}
                </span>
                <span style={{ color: "#475569", fontSize: 13 }}>{resultado.totalDias} dias analisados</span>
              </div>
              <button onClick={() => { setResultado(null); setFileName(null); setErro(null); }}
                style={{ background: "#1e293b", color: "#e2e8f0", border: "1px solid #334155",
                  padding: "8px 18px", borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
                🔄 Nova análise
              </button>
            </div>

            <div style={{ display: "flex", gap: 14, marginBottom: 28, flexWrap: "wrap" }}>
              <KpiCard label="PERDA MÉDIA GLOBAL" value={resultado.perdaGlobal} unit="%"
                cor={resultado.perdaGlobal >= LIMIAR_SEVERO ? "#ef4444" : resultado.perdaGlobal >= LIMIAR_MODERADO ? "#f59e0b" : "#22c55e"}
                icon="📉" />
              <KpiCard label="LIMPEZA URGENTE NECESSÁRIA"    value={resultado.diasSevero}   unit="DIAS" cor="#ef4444" icon="🔴" />
              <KpiCard label="LIMPEZA PREVENTIVA NECESSÁRIA" value={resultado.diasModerado} unit="DIAS" cor="#f59e0b" icon="🟡" />
              <KpiCard label="TOTAIS ANALISADOS"             value={resultado.totalDias}    unit="DIAS" cor="#60a5fa" icon="📅" />
            </div>

            <div style={{ background: "#0f172a", border: "1px solid #1e293b",
              borderRadius: 12, padding: "20px 24px", marginBottom: 20 }}>
              <h3 style={{ margin: "0 0 18px", fontSize: 14, fontWeight: 700,
                letterSpacing: "0.08em", color: "#64748b" }}>PERDA DA POTÊNCIA DIÁRIA (%)</h3>
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={resultado.diarios} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="dataFmt" tick={{ fontSize: 10, fill: "#475569" }}
                    interval={Math.floor(resultado.diarios.length / 6)} />
                  <YAxis tick={{ fontSize: 10, fill: "#475569" }} />
                  <Tooltip content={<CustomTooltip />} />
                  <ReferenceLine y={LIMIAR_SEVERO}   stroke="#ef4444" strokeDasharray="4 4"
                    label={{ value: "Severo",   fill: "#ef4444", fontSize: 10 }} />
                  <ReferenceLine y={LIMIAR_MODERADO} stroke="#f59e0b" strokeDasharray="4 4"
                    label={{ value: "Moderado", fill: "#f59e0b", fontSize: 10 }} />
                  <Line dataKey="perda"      name="Perda %"               stroke="#f59e0b" dot={false} strokeWidth={1.5} />
                  <Line dataKey="mediaMovel" name={`Média ${JANELA_MM}d`} stroke="#60a5fa" dot={false} strokeWidth={1.5} strokeDasharray="4 3" />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div style={{ background: "#0f172a", border: "1px solid #1e293b",
              borderRadius: 12, padding: "20px 24px", marginBottom: 28 }}>
              <h3 style={{ margin: "0 0 18px", fontSize: 14, fontWeight: 700,
                letterSpacing: "0.08em", color: "#64748b" }}>PERDA MÉDIA MENSAL (%)</h3>
              <ResponsiveContainer width="100%" height={180}>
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
            </div>

            <div style={{ display: "flex", gap: 4, marginBottom: 16 }}>
              {(["diario","mensal"] as const).map(t => (
                <button key={t} onClick={() => setActiveTab(t)}
                  style={{ padding: "8px 18px", borderRadius: 8, border: "1px solid",
                    fontSize: 13, fontWeight: 600, cursor: "pointer",
                    borderColor: activeTab === t ? "#f59e0b" : "#1e293b",
                    background:  activeTab === t ? "#f59e0b22" : "transparent",
                    color:       activeTab === t ? "#f59e0b" : "#64748b" }}>
                  {t === "diario" ? "Análise Diária" : "Resumo Mensal"}
                </button>
              ))}
            </div>

            {activeTab === "diario" && (
              <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 12, overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#1e293b" }}>
                      {["Datas","Painel Limpo (kWh)","Painel Sujo (kWh)","Perda (%)","Média Móvel (%)","Status"].map(h => (
                        <th key={h} style={{ padding: "12px 16px", textAlign: "left",
                          color: "#64748b", fontWeight: 600, letterSpacing: "0.05em",
                          fontSize: 11, whiteSpace: "nowrap" }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {paginaDados.map((d: DiarioRow, i: number) => (
                      <tr key={i} style={{ borderBottom: "1px solid #1e293b",
                        background: i % 2 === 0 ? "transparent" : "#0f1929" }}>
                        <td style={{ padding: "10px 16px", color: "#94a3b8", fontFamily: "monospace" }}>{d.dataFmt}</td>
                        <td style={{ padding: "10px 16px", color: "#22c55e", fontFamily: "monospace" }}>
                          {d.limpo != null ? Number(d.limpo).toFixed(3) : "—"}
                        </td>
                        <td style={{ padding: "10px 16px", color: "#f59e0b", fontFamily: "monospace" }}>
                          {d.sujo != null ? Number(d.sujo).toFixed(3) : "—"}
                        </td>
                        <td style={{ padding: "10px 16px", fontFamily: "monospace",
                          color: (d.perda ?? 0) >= LIMIAR_SEVERO ? "#ef4444"
                               : (d.perda ?? 0) >= LIMIAR_MODERADO ? "#f59e0b" : "#22c55e" }}>
                          {d.perda != null ? d.perda.toFixed(2) : "—"}
                        </td>
                        <td style={{ padding: "10px 16px", color: "#60a5fa", fontFamily: "monospace" }}>
                          {d.mediaMovel != null ? d.mediaMovel.toFixed(2) : "—"}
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
                    Página {pagina + 1} de {totalPag} · {resultado.totalDias} registros
                  </span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => setPagina(p => Math.max(0, p - 1))} disabled={pagina === 0}
                      style={{ padding: "6px 14px", borderRadius: 6, border: "1px solid #334155",
                        background: "transparent", color: pagina === 0 ? "#334155" : "#94a3b8",
                        cursor: pagina === 0 ? "default" : "pointer", fontSize: 13 }}>
                      ← Anterior
                    </button>
                    <button onClick={() => setPagina(p => Math.min(totalPag - 1, p + 1))} disabled={pagina === totalPag - 1}
                      style={{ padding: "6px 14px", borderRadius: 6, border: "1px solid #334155",
                        background: "transparent", color: pagina === totalPag - 1 ? "#334155" : "#94a3b8",
                        cursor: pagina === totalPag - 1 ? "default" : "pointer", fontSize: 13 }}>
                      Próxima →
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === "mensal" && (
              <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 12, overflow: "hidden" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#1e293b" }}>
                      {["Mês","Perda Média (%)","Perda Máx (%)","Dias Severo","Dias Moderado","Dias Normal"].map(h => (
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
                          color: m.perdaMedia >= LIMIAR_SEVERO ? "#ef4444" : m.perdaMedia >= LIMIAR_MODERADO ? "#f59e0b" : "#22c55e" }}>
                          {m.perdaMedia}%
                        </td>
                        <td style={{ padding: "10px 16px", fontFamily: "monospace", color: "#94a3b8" }}>{m.perdaMax}%</td>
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

            <div style={{ marginTop: 20, display: "flex", gap: 20, flexWrap: "wrap",
              fontSize: 12, color: "#475569" }}>
              <span>🟢 Operação Normal: perda &lt; {LIMIAR_MODERADO}%</span>
              <span>🟡 Moderado: {LIMIAR_MODERADO}% – {LIMIAR_SEVERO}%</span>
              <span>🔴 Severo: perda &gt; {LIMIAR_SEVERO}%</span>
              <span style={{ marginLeft: "auto", color: "#334155" }}>
                Equação: ΔP = (P_limpo – P_sujo) / P_limpo × 100
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}