"""
TCC - Sistema de Monitoramento de Sujidade em Painéis Fotovoltaicos
Versão 5.0 (final) — Comparação Temporal Pré e Pós-Limpeza

Backend em Python + Flask integrado com Frontend React + TypeScript.
Lógica: período sujo (antes da limpeza) comparado com período limpo (após limpeza).
A perda é calculada usando a linha de base = média normalizada do período limpo.(geração em khW/HSP)

Orientador: Marcos Antônio de Sousa (Marcão)
Alunos: Pedro Henrique da Silva Carvalho e Vinícius Faria do Amaral.
"""

#Importações das bibliotecas utilizadas 

import pandas as pd
import numpy as np
from flask import Flask, request, jsonify, Response
from flask_cors import CORS
from openpyxl import load_workbook
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
from openpyxl.utils import get_column_letter
import io, math, tempfile, os

# ─────────────────────────────────────────────
# Parametrização do Sistema
# ─────────────────────────────────────────────

CONFIG = {
    "limiar_moderado": 3.0,   # % de perda — sujidade moderada
    "limiar_severo":   10.0,  # % de perda — sujidade severa
    "janela_media":    7,     # dias para média móvel

    # Colunas período SUJO
    "col_data_sujo":    "Data_Sujo",
    "col_geracao_sujo": "Geracao_Suja_kWh",
    "col_hsp_sujo":     "HSP_Sujo",

    # Colunas período LIMPO
    "col_data_limpo":    "Data_Limpo",
    "col_geracao_limpo": "Geracao_Limpa_kWh",
    "col_hsp_limpo":     "HSP_Limpo",
}

# ─────────────────────────────────────────────
# Equações utilizadas
# Alinhadas com Ninke (2024) e Gilberto & Wanderley (2025)
# ─────────────────────────────────────────────

def normalizar_por_hsp(geracao: pd.Series, hsp: pd.Series) -> pd.Series:
    """
    Geracao_Norm = Geracao_kWh / HSP
    Remove influência da irradiância variável (sazonalidade, nuvens).
    Garante comparação justa entre períodos com irradiações diferentes.
    """
    return pd.to_numeric(geracao, errors="coerce") / pd.to_numeric(hsp, errors="coerce").replace(0, np.nan)

def calcular_linhabase(geracao_limpa_norm: pd.Series) -> float:
    """
    Linha de base = média(Geracao_Limpa_Norm)
    Representa a geração esperada de um painel limpo por unidade de HSP.
    É o P_limpo de referência usado na equação de perda.
    """
    return float(geracao_limpa_norm.mean())

def calcular_razao_sujidade(geracao_suja_norm: pd.Series, linhabase: float) -> pd.Series:
    """
    RS = P_sujo_norm / linhabase
    Quanto o painel sujo produz em relação ao painel limpo normalizado.
    Ex: RS = 0,85 → painel sujo produz 85% do esperado quando limpo.
    """
    return pd.to_numeric(geracao_suja_norm, errors="coerce") / linhabase

def calcular_perda_potencia(razao_sujidade: pd.Series) -> pd.Series:
    """
    ΔP = (1 - RS) × 100%
    Perda de potência de saída — equação (5) de Ninke (2024).
    Ex: RS = 0,85 → ΔP = 15%
    """
    return (1 - razao_sujidade) * 100

def media_movel(series: pd.Series, janela: int) -> pd.Series:
    """
    Média móvel dos últimos N dias da perda.
    Suaviza variações diárias e mostra tendência real de acúmulo de sujidade.
    """
    return series.rolling(window=janela, min_periods=1).mean()

def classificar_sujidade(perda: float) -> str:
    """
    PONTO IMPORTANTE — classifica o nível de sujidade.
    Limiares (3% e 10%) baseados nos artigos de referência.
    """
    if pd.isna(perda):
        return "Dados insuficientes"
    if perda >= CONFIG["limiar_severo"]:
        return "Sujidade Severa"
    if perda >= CONFIG["limiar_moderado"]:
        return "Sujidade moderada"
    return "Sem sujidade significativa"

# ─────────────────────────────────────────────
# Pipeline principal
# ─────────────────────────────────────────────

def processar_dados(df: pd.DataFrame) -> dict:
    """
    Pipeline principal — dois períodos temporais independentes.
    Fluxo:
    1. Separa período sujo e período limpo (séries independentes, tamanhos diferentes);
    2. Normaliza ambos por HSP (remove influência da irradiância);
    3. Calcula linha de base = média normalizada do período limpo;
    4. Calcula RS e ΔP para cada dia do período sujo usando a linha de base;
    5. Classifica cada dia do período sujo;
    6. Calcula ganho médio após limpeza (comparativo).

    Retorna dict com os dois DataFrames e a linha de base.
    """

    cfg = CONFIG

    #  ──────────────────────────────────── Período SUJO ──────────────────────────────────────────
    df_sujo = df[[cfg["col_data_sujo"], cfg["col_geracao_sujo"], cfg["col_hsp_sujo"]]]\
        .dropna(subset=[cfg["col_data_sujo"], cfg["col_geracao_sujo"]]).copy()
    df_sujo.columns = ["Data", "Geracao_Suja_kWh", "HSP_Sujo"]
    df_sujo["Data"] = pd.to_datetime(df_sujo["Data"])
    df_sujo = df_sujo.sort_values("Data").reset_index(drop=True)

    # ─────────────────────────────────── Período LIMPO ─────────────────────────────────────────
    df_limpo = df[[cfg["col_data_limpo"], cfg["col_geracao_limpo"], cfg["col_hsp_limpo"]]]\
        .dropna(subset=[cfg["col_data_limpo"], cfg["col_geracao_limpo"]]).copy()
    df_limpo.columns = ["Data", "Geracao_Limpa_kWh", "HSP_Limpo"]
    df_limpo["Data"] = pd.to_datetime(df_limpo["Data"])
    df_limpo = df_limpo.sort_values("Data").reset_index(drop=True)

    # ────────────────────────────────────── Normalização por HSP ──────────────────────────────────
    df_sujo["Geracao_Suja_Norm"]  = normalizar_por_hsp(df_sujo["Geracao_Suja_kWh"],   df_sujo["HSP_Sujo"])
    df_limpo["Geracao_Limpa_Norm"] = normalizar_por_hsp(df_limpo["Geracao_Limpa_kWh"], df_limpo["HSP_Limpo"])

    # ───────────────────────────────────── Linha de Base ──────────────────────────────────────────────
    linhabase = calcular_linhabase(df_limpo["Geracao_Limpa_Norm"])

    # ────────────────────────────────────── Equações no período sujo ──────────────────────────────
    df_sujo["Razao_Sujidade"]   = calcular_razao_sujidade(df_sujo["Geracao_Suja_Norm"], linhabase)
    df_sujo["Perda_Potencia_%"] = calcular_perda_potencia(df_sujo["Razao_Sujidade"])
    df_sujo["Media_Movel_%"]    = media_movel(df_sujo["Perda_Potencia_%"], cfg["janela_media"])
    df_sujo["Classificacao"]    = df_sujo["Perda_Potencia_%"].apply(classificar_sujidade)

    # ────────────────────────────────────── Mês para agrupamento ──────────────────────────────────
    df_sujo["Mes"]  = df_sujo["Data"].dt.to_period("M")
    df_limpo["Mes"] = df_limpo["Data"].dt.to_period("M")

    return {"sujo": df_sujo, "limpo": df_limpo, "Linha de Base": linhabase}

def estatisticas_mensais(df_sujo: pd.DataFrame) -> pd.DataFrame:
    """
    Agrega resultados diários do período sujo em resumo mensal.
    Perda média, perda máxima, geração total e dias por classificação.
    """
    resumo = df_sujo.groupby("Mes").agg(
        Dias_Analisados      = ("Perda_Potencia_%", "count"),
        Perda_Media_Pct      = ("Perda_Potencia_%", "mean"),
        Perda_Max_Pct        = ("Perda_Potencia_%", "max"),
        Geracao_Total_kWh    = ("Geracao_Suja_kWh", "sum"),
        Dias_Limpeza_Urgente = ("Classificacao", lambda x: (x == "Sujidade Severa").sum()),
        Dias_Moderada        = ("Classificacao", lambda x: (x == "Sujidade moderada").sum()),
    ).reset_index()
    resumo["Mes"] = resumo["Mes"].astype(str)
    return resumo

# ─────────────────────────────────────────────
# Excel (leitura, escrita e formatação)
# ─────────────────────────────────────────────

def ler_excel(caminho: str, aba: str = "Dados") -> pd.DataFrame:
    """
    Lê e valida a planilha com 6 colunas:
    Data_Sujo | Geracao_Suja_kWh | HSP_Sujo | Data_Limpo | Geracao_Limpa_kWh | HSP_Limpo
    Analise funcionando com periodos de analises diferentes.
    """
    if not os.path.exists(caminho):
        raise FileNotFoundError(f"Arquivo não encontrado: {caminho}")
    df = pd.read_excel(caminho, sheet_name=aba)
    obrigatorias = [
        CONFIG["col_data_sujo"],  CONFIG["col_geracao_sujo"], CONFIG["col_hsp_sujo"],
        CONFIG["col_data_limpo"], CONFIG["col_geracao_limpo"], CONFIG["col_hsp_limpo"],
    ]
    for col in obrigatorias:
        if col not in df.columns:
            raise ValueError(f"Coluna obrigatória ausente na planilha: '{col}'")
    return df

def exportar_excel(df_sujo: pd.DataFrame, df_limpo: pd.DataFrame,
                   df_mensal: pd.DataFrame, caminho_saida: str):
    """
    Exporta resultados em 3 abas:
    Periodo_Sujo | Periodo_Limpo | Resumo_Mensal
    """
    cols_sujo  = ["Data","Geracao_Suja_kWh","HSP_Sujo","Geracao_Suja_Norm",
                  "Razao_Sujidade","Perda_Potencia_%","Media_Movel_%","Classificacao"]
    cols_limpo = ["Data","Geracao_Limpa_kWh","HSP_Limpo","Geracao_Limpa_Norm"]
    cols_sujo  = [c for c in cols_sujo  if c in df_sujo.columns]
    cols_limpo = [c for c in cols_limpo if c in df_limpo.columns]

    with pd.ExcelWriter(caminho_saida, engine="openpyxl") as writer:
        df_sujo[cols_sujo].to_excel(writer,   sheet_name="Periodo_Sujo",  index=False)
        df_limpo[cols_limpo].to_excel(writer, sheet_name="Periodo_Limpo", index=False)
        df_mensal.to_excel(writer,            sheet_name="Resumo_Mensal", index=False)

    formatar_excel(caminho_saida)

def formatar_excel(caminho: str):
    """
    Estilização da planilha
    """
    wb  = load_workbook(caminho)
    cores = {
        "Sem sujidade significativa":  "71EC89",
        "Sujidade moderada":           "FDDC58",
        "Sujidade Severa":             "FF3B53",
        "Dados insuficientes":         "929292",
    }
    fonte_cab = Font(bold=True, color="FFFFFF")
    fill_cab  = PatternFill("solid", start_color="1A466F")
    borda = Border(left=Side(style="thin"), right=Side(style="thin"),
                   top=Side(style="thin"),  bottom=Side(style="thin"))

    for nome_aba in wb.sheetnames:
        ws = wb[nome_aba]
        for cell in ws[1]:
            cell.font = fonte_cab; cell.fill = fill_cab
            cell.alignment = Alignment(horizontal="center")
        for col in ws.columns:
            max_len = max((len(str(c.value or "")) for c in col), default=0)
            ws.column_dimensions[get_column_letter(col[0].column)].width = min(max_len + 4, 35)
        if nome_aba == "Periodo_Sujo":
            try:
                header = [cell.value for cell in ws[1]]
                col_class = header.index("Classificacao") + 1
                for row in ws.iter_rows(min_row=2):
                    classe = row[col_class - 1].value
                    cor    = cores.get(classe, "FFFFFF")
                    fill   = PatternFill("solid", start_color=cor)
                    for cell in row:
                        cell.fill = fill; cell.border = borda
            except ValueError:
                pass
    wb.save(caminho)

# ─────────────────────────────────────────────
# Planilha modelo
# ─────────────────────────────────────────────

def gerar_planilha_modelo(caminho: str = "modelo_SistMonitora_solar.xlsx"):
    """
    Gera planilha modelo com dois períodos de tamanhos diferentes:
    Período sujo, período limpo.
    Botão "Baixar modelo" do frontend aciona via rota /modelo do Flask.
    """
    np.random.seed(42)

    n_sujo  = 15
    n_limpo = 15

    datas_sujo  = pd.date_range(start="2025-01-01", periods=n_sujo,  freq="D")
    datas_limpo = pd.date_range(start="2026-01-01", periods=n_limpo, freq="D")

    hsp_sujo    = np.random.normal(4.7, 0.3, n_sujo ).clip(min=2).round(2)
    hsp_limpo   = np.random.normal(5.0, 0.2, n_limpo).clip(min=2).round(2)

    # Degradação crescente ao longo do período sujo
    fator_deg  = np.linspace(1.0, 0.70, n_sujo) + np.random.normal(0, 0.02, n_sujo)
    gen_suja   = (8.5 * hsp_sujo * fator_deg / 4.96).clip(min=0).round(3)
    gen_limpa  = np.random.normal(8.8, 0.30, n_limpo).clip(min=0).round(3)

    def pad(lst, total):
        return list(lst) + [None] * (total - len(lst))

    max_rows = max(n_sujo, n_limpo)
    df = pd.DataFrame({
        CONFIG["col_data_sujo"]:    pad(datas_sujo.strftime("%Y-%m-%d"),  max_rows),
        CONFIG["col_geracao_sujo"]: pad(gen_suja,                         max_rows),
        CONFIG["col_hsp_sujo"]:     pad(hsp_sujo,                         max_rows),
        CONFIG["col_data_limpo"]:   pad(datas_limpo.strftime("%Y-%m-%d"), max_rows),
        CONFIG["col_geracao_limpo"]:pad(gen_limpa,                         max_rows),
        CONFIG["col_hsp_limpo"]:    pad(hsp_limpo,                         max_rows),
    })

    with pd.ExcelWriter(caminho, engine="openpyxl") as writer:
        df.to_excel(writer, sheet_name="Dados", index=False)

    wb = load_workbook(caminho)
    ws = wb["Dados"]
    fonte = Font(bold=True, color="FFFFFF")
    fill  = PatternFill("solid", start_color="1A466F")
    for cell in ws[1]:
        cell.font = fonte; cell.fill = fill
        cell.alignment = Alignment(horizontal="center")
    for col in ws.columns:
        ws.column_dimensions[get_column_letter(col[0].column)].width = 24
    wb.save(caminho)
    print(f" Planilha modelo gerada: {caminho}")

# ─────────────────────────────────────────────
# BACKEND FLASK — API para o frontend React

# Rotas:
#   /health    → verifica se o servidor está online
#   /modelo    → gera e entrega a planilha modelo
#   /processar → recebe planilha, processa e devolve em formato JSON
# ─────────────────────────────────────────────

app = Flask(__name__)
CORS(app)

@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "mensagem": "Sistema de Monitoramento rodando"})

@app.route("/modelo", methods=["GET"])
def baixar_modelo():
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".xlsx")
    tmp.close()
    gerar_planilha_modelo(tmp.name)
    with open(tmp.name, "rb") as f:
        dados = f.read()
    os.unlink(tmp.name)
    return Response(
        dados,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename = modelo_SistMonitora_solar.xlsx"}
    )

@app.route("/processar", methods=["POST"])
def processar():
    """
    Endpoint principal — recebe a planilha, roda o pipeline e
    devolve JSON com os dados formatados para o frontend React.
    """
    if "arquivo" not in request.files:
        return jsonify({"erro": "Nenhum arquivo enviado"}), 400

    try:
        arquivo = request.files["arquivo"]
        df      = pd.read_excel(io.BytesIO(arquivo.read()))

        obrigatorias = [
            CONFIG["col_data_sujo"],  CONFIG["col_geracao_sujo"], CONFIG["col_hsp_sujo"],
            CONFIG["col_data_limpo"], CONFIG["col_geracao_limpo"], CONFIG["col_hsp_limpo"],
        ]
        for col in obrigatorias:
            if col not in df.columns:
                return jsonify({"erro": f"Coluna ausente: '{col}'"}), 400

        resultado  = processar_dados(df)
        df_sujo    = resultado["sujo"]
        df_limpo   = resultado["limpo"]
        linhabase = resultado["Linha de Base"]
        df_mensal  = estatisticas_mensais(df_sujo)

        def limpar(dataframe: pd.DataFrame, col_data: str = "Data") -> list:
            """
            Serializa DataFrame para JSON — trata NaN, Period e datas.
            """

            d = dataframe.copy()
            if "Mes" in d.columns:
                d = d.drop(columns=["Mes"])
            if col_data in d.columns:
                d[col_data] = pd.to_datetime(d[col_data]).dt.strftime("%Y-%m-%d")
            records = d.to_dict(orient="records")
            for rec in records:
                for k, v in rec.items():
                    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
                        rec[k] = None
                    elif hasattr(v, "isoformat"):
                        rec[k] = str(v)
            return records

        ganho_medio = float(
            ((df_limpo["Geracao_Limpa_Norm"].mean() - df_sujo["Geracao_Suja_Norm"].mean())
             / df_sujo["Geracao_Suja_Norm"].mean()) * 100
        ) if df_sujo["Geracao_Suja_Norm"].mean() > 0 else 0

        return jsonify({
            "dados_sujo":  limpar(df_sujo,  col_data="Data"),
            "dados_limpo": limpar(df_limpo, col_data="Data"),
            "mensal":      limpar(df_mensal),
            "linhabase": round(linhabase, 4),
            "resumo": {
                "total_dias_sujos":    len(df_sujo),
                "total_dias_limpos":   len(df_limpo),
                "perda_media":         round(float(df_sujo["Perda_Potencia_%"].mean()),    2),
                "perda_maxima":        round(float(df_sujo["Perda_Potencia_%"].max()),     2),
                "ganho_medio_limpeza": round(ganho_medio, 2),
                "dias_severos":        int((df_sujo["Classificacao"] == "Sujidade Severa").sum()),
                "dias_moderados":      int((df_sujo["Classificacao"] == "Sujidade moderada").sum()),
                "geracao_media_suja":  round(float(df_sujo["Geracao_Suja_kWh"].mean()),   3),
                "geracao_media_limpa": round(float(df_limpo["Geracao_Limpa_kWh"].mean()), 3),
            }
        })

    except Exception as e:
        return jsonify({"erro": str(e)}), 500

if __name__ == "__main__":
    print("\n Sistema de Monitoramento iniciado!")
    print("   Teste em: http://localhost:5000/health\n")
    app.run(debug=True, port=5000)

#Ultima revião do Backend feita, essa v5 é a versão final    