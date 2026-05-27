"""
TCC - Sistema de Monitoramento de Sujidade em Painéis Fotovoltaicos
Versão 4.0 (final) — Análise diária/mensal com integração Excel + aplicação em react

Esse código faz parte do Backend na linguagem Python, e esta integrada com React na parte de Frontend
A aplicação da IA RF foi deixada de lado nessa ultima versão pois com os dados que temos disponiveis, a aplicação não se torna mais necessária.
Orientador: Marcão
Alunos: Pedro Henrique e Vinicius

"""

# Importações das bibliotecas necessárias #

import pandas as pd
import numpy as np
from openpyxl import load_workbook
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
from openpyxl.utils import get_column_letter
import os

# ─────────────────────────────────────────────
# Parametrização do Sistema
# ─────────────────────────────────────────────

CONFIG = {
    "janela_media_movel": 7,         # Dias da semana para calcular média móvel
    "limiar_moderado": 3.0,          # % de perda — início de sujidade moderada
    "limiar_severo": 10.0,           # % de perda — sujidade severa
    "dias_maximos_sem_limpeza": 30,  # Alerta adicional no front por tempo de sujeira acumulada
    "coluna_data": "Data",
    "coluna_geracao_sujo": "Geracao_Sujo_kWh",      # Módulos expostos à sujidade
    "coluna_geracao_limpo": "Geracao_Limpo_kWh",    # Módulo de referência (limpo)
    "coluna_hsp": "HSP",             # Horas de Sol Pleno ou dados de Irradiação.
}

# Retirado do CONFIG a coluna de chuva e acresentado HSP como dado não opcional #

# ─────────────────────────────────────────────
# Operações das equações de base
# As equações mais relevantes foram tiradas do TCC da Andriele e Gilberto e Wanderley
# Revisão das equações dos dois trabalhos estão em harmonia com o trabalho proposto.
# ─────────────────────────────────────────────

def calcular_razao_sujidade(geracao_sujo, geracao_limpo):
    """ 
    Calculo da Razão de Sujidade --> Calcula quanto do painel sujo está produzindo
    comparado com o limpo.
    Ex: Se RS = 0,95, isso indica que o sujo produz
    95% do que o limpo produz.
    """
    return pd.to_numeric(geracao_sujo, errors="coerce") / pd.to_numeric(geracao_limpo, errors="coerce").replace(0, np.nan)

def calcular_perda_potencia(razao_sujidade):
    """
    Converte a RS em %, seguindo o exemplo, se RS = 0,95 a perda é de 5%.
    """
    return (1 - razao_sujidade) * 100

def media_movel(series: pd.Series, janela: int) -> pd.Series:
    """
    Calculo da média dos últimos 7 dias de geração do módulo limpo.
    É bom para referência alternativa quando não tiver um segundo módulo limpo disponível para comparar.
    """
    return series.rolling(window=janela, min_periods=1).mean()

def normalizar_por_hsp(series_geracao: pd.Series, series_hsp: pd.Series) -> pd.Series:
    """
    Divide a geração por HSP e elimina o erro da influência de irradiância variável.
    Ex: Caso tiver um dia nublado. a geração será menor, por isso tem que normalizar
    para o sistema não entender dias nublados com painel sujo.
    """
    return series_geracao / series_hsp.replace(0, np.nan)

def calcular_dias_sem_limpeza(datas: pd.Series, datas_limpeza: list) -> pd.Series:
    """
    Em todos os dias registrados, é realizado o calculo de quantos dias se passaram
    da última limpeza. Acho ideal pois é um complemento,
    mesmo se a perda não for alta, uma usina sem limpeza por mais de 1 mês, tende a piorar.
    """

    datas_limpeza_dt = pd.to_datetime(datas_limpeza)
    dias = []
    for data in pd.to_datetime(datas):
        anteriores = datas_limpeza_dt[datas_limpeza_dt <= data]
        if len(anteriores) == 0:
            dias.append(np.nan)
        else:
            dias.append((data - anteriores.max()).days)
    return pd.Series(dias, index=datas.index)

def classificar_sujidade(perda: float, dias_sem_limpeza: float = None) -> tuple:
    """
    !!!!!!!!!!!!!!!!!!!!!!!!!!!!   PONTO IMPORTANTE   !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        Recebe a perda percentual e dias sujos
        Retorna a classificação e recomendação.
        Os limiares (3% e 10%) são baseados na literatura dos artigos de referência.
        (Possibilidade de aprimoramento)
        Futuramente o RForest pode substituir as regras fixas.
    """

    limiar_mod = CONFIG["limiar_moderado"]
    limiar_sev = CONFIG["limiar_severo"]
    dias_max   = CONFIG["dias_maximos_sem_limpeza"]

    if np.isnan(perda):
        return "Dados insuficientes", "Verificar sensores"

    # Critério por tempo acumulado (secundário)
    alerta_tempo = (
        dias_sem_limpeza is not None
        and not np.isnan(dias_sem_limpeza)
        and dias_sem_limpeza >= dias_max
    )

    if perda >= limiar_sev:
        return "Muita Sujeira", "Limpeza urgente"
    elif perda >= limiar_mod or alerta_tempo:
        return "Sujidade moderada", "Agendar limpeza preventiva"
    else:
        return "Sem sujidade com relevancia", "Operação normal"

def processar_dados(df: pd.DataFrame, datas_limpeza: list = None) -> pd.DataFrame:
    """
    Principal pipeline. 
    Processa todas as funções anteriores sequencialmente
    lê o DataFrame; 
    normaliza por HSP se disponível,
    calcula razão, perda, média móvel, dias sem limpeza e classificação. 
    Retorna o DataFrame completo pronto para análise.
    """

    cfg = CONFIG
    resultado = df.copy()
    resultado[cfg["coluna_data"]] = pd.to_datetime(resultado[cfg["coluna_data"]])
    resultado = resultado.sort_values(cfg["coluna_data"]).reset_index(drop=True)

    gen_sujo  = resultado[cfg["coluna_geracao_sujo"]]
    gen_limpo = resultado[cfg["coluna_geracao_limpo"]]

    # --- Normalização por HSP (se informar) ---
    if cfg["coluna_hsp"] in resultado.columns:
        hsp = resultado[cfg["coluna_hsp"]]
        gen_sujo_norm  = normalizar_por_hsp(gen_sujo, hsp)
        gen_limpo_norm = normalizar_por_hsp(gen_limpo, hsp)
        resultado["Geracao_Sujo_Norm"]  = gen_sujo_norm
        resultado["Geracao_Limpo_Norm"] = gen_limpo_norm
        base_sujo  = gen_sujo_norm
        base_limpo = gen_limpo_norm
    else:
        base_sujo  = gen_sujo
        base_limpo = gen_limpo

    # --- Referência: módulo limpo ou média móvel ---
    resultado["Referencia_kWh"] = base_limpo
    resultado["Media_Movel_Limpo"] = media_movel(base_limpo, cfg["janela_media_movel"])

    # --- Razão e perda de potência ---
    resultado["Razao_Sujidade"]   = calcular_razao_sujidade(base_sujo, base_limpo)
    resultado["Perda_Potencia_%"] = calcular_perda_potencia(resultado["Razao_Sujidade"])

    # --- Dias sem limpeza ---
    if datas_limpeza:
        resultado["Dias_Sem_Limpeza"] = calcular_dias_sem_limpeza(
            resultado[cfg["coluna_data"]], datas_limpeza
        )
    else:
        resultado["Dias_Sem_Limpeza"] = np.nan

    # --- Classificação diária ---
    classificacoes = resultado.apply(
        lambda row: classificar_sujidade(
            row["Perda_Potencia_%"],
            row.get("Dias_Sem_Limpeza", np.nan)
        ),
        axis=1
    )
    resultado["Classificacao"]  = classificacoes.apply(lambda x: x[0])
    resultado["Recomendacao"]   = classificacoes.apply(lambda x: x[1])

    # --- Estatísticas por mês ---
    resultado["Mes"] = resultado[cfg["coluna_data"]].dt.to_period("M")

    return resultado

def estatisticas_mensais(df_resultado: pd.DataFrame) -> pd.DataFrame:
    """
    Sintetiza os dados diários e resume mensal
    Perda média, perda máxima, total gerado, 
    dias com cada nível de sujidade. 
    Facilita a visualização do comportamento ao longo do tempo.
    """
    resumo = df_resultado.groupby("Mes").agg(
        Dias_Analisados       = ("Perda_Potencia_%", "count"),
        Perda_Media_Pct       = ("Perda_Potencia_%", "mean"),
        Perda_Max_Pct         = ("Perda_Potencia_%", "max"),
        Geracao_Total_Sujo    = (CONFIG["coluna_geracao_sujo"], "sum"),
        Geracao_Total_Limpo   = (CONFIG["coluna_geracao_limpo"], "sum"),
        Dias_Limpeza_Urgente  = ("Classificacao", lambda x: (x == "Muita Sujeira").sum()),
        Dias_Moderada         = ("Classificacao", lambda x: (x == "Sujidade moderada").sum()),
    ).reset_index()

    resumo["Perda_Total_Energia_%"] = (
        (resumo["Geracao_Total_Limpo"] - resumo["Geracao_Total_Sujo"])
        / resumo["Geracao_Total_Limpo"] * 100
    ).round(2)

    resumo["Mes"] = resumo["Mes"].astype(str)
    return resumo


# ─────────────────────────────────────────────
# Excel (leitura e escrita)
# ─────────────────────────────────────────────

def ler_excel(caminho: str, aba: str = "Dados") -> pd.DataFrame:
    """
    Leitura e validação da planilha anexada, 
    valida se as colunas obrigatórias existem antes de processar
    Evita erros silenciosos.
    Input do sistema.
    """
    if not os.path.exists(caminho):
        raise FileNotFoundError(f"Arquivo não encontrado: {caminho}")

    df = pd.read_excel(caminho, sheet_name=aba, parse_dates=[CONFIG["coluna_data"]])
    colunas_obrigatorias = [CONFIG["coluna_data"], CONFIG["coluna_geracao_sujo"], CONFIG["coluna_geracao_limpo"]]
    for col in colunas_obrigatorias:
        if col not in df.columns:
            raise ValueError(f"Coluna obrigatória ausente na planilha: '{col}'")
    return df

def exportar_excel(df_resultado: pd.DataFrame, df_mensal: pd.DataFrame, caminho_saida: str):
    """
    Gera e apresenta no sistema a planilha de saída com as duas abas
    análise diária e resumo mensal já formatadas.
    """
    with pd.ExcelWriter(caminho_saida, engine="openpyxl") as writer:
        # Aba de dados diários
        cols_diarios = [
            CONFIG["coluna_data"], CONFIG["coluna_geracao_sujo"],
            CONFIG["coluna_geracao_limpo"], "Referencia_kWh",
            "Razao_Sujidade", "Perda_Potencia_%",
            "Dias_Sem_Limpeza", "Classificacao", "Recomendacao"
        ]
        cols_diarios = [c for c in cols_diarios if c in df_resultado.columns]
        df_resultado[cols_diarios].to_excel(writer, sheet_name="Analise_Diaria", index=False)

        # Aba de resumo mensal
        df_mensal.to_excel(writer, sheet_name="Resumo_Mensal", index=False)

    # Formatação visual
    formatar_excel(caminho_saida)
    print(f"\n Resultados exportados para: {caminho_saida}")

def formatar_excel(caminho: str):
    """
    Estilização da planilha de saída:
    Cor por nível de sujidade (verde, amarelo, vermelho), 
    Cabeçalhos em azul escuro, bordas e larguras automáticas.
    """
    wb = load_workbook(caminho)

    cores = {
        "Sem sujidade com relevancia": "C6EFCE",   # verde claro
        "Sujidade moderada":          "FFEB9C",    # amarelo
        "Muita Sujeira":            "FFC7CE",      # vermelho claro
        "Dados insuficientes":        "D9D9D9",    # cinza
    }
    fonte_cabecalho = Font(bold=True, color="FFFFFF")
    fill_cabecalho  = PatternFill("solid", start_color="1F4E79")
    borda = Border(
        left=Side(style="thin"), right=Side(style="thin"),
        top=Side(style="thin"),  bottom=Side(style="thin")
    )

    for nome_aba in wb.sheetnames:
        ws = wb[nome_aba]

        # Cabeçalho
        for cell in ws[1]:
            cell.font      = fonte_cabecalho
            cell.fill      = fill_cabecalho
            cell.alignment = Alignment(horizontal="center")

        # Largura automática
        for col in ws.columns:
            max_len = max((len(str(c.value or "")) for c in col), default=0)
            ws.column_dimensions[get_column_letter(col[0].column)].width = min(max_len + 4, 35)

        # Colorir linhas por classificação (aba diária)
        if nome_aba == "Analise_Diaria":
            try:
                header = [cell.value for cell in ws[1]]
                col_class = header.index("Classificacao") + 1
                for row in ws.iter_rows(min_row=2):
                    classe = row[col_class - 1].value
                    cor    = cores.get(classe, "FFFFFF")
                    fill   = PatternFill("solid", start_color=cor)
                    for cell in row:
                        cell.fill   = fill
                        cell.border = borda
            except ValueError:
                pass

    wb.save(caminho)

# ─────────────────────────────────────────────
# Modelo da planilha para baixar de acordo com a aplicação do sistema
# ─────────────────────────────────────────────

def gerar_planilha_modelo(caminho: str = "dados_entrada_modelo.xlsx"):
    """
    Gera uma planilha de exemplo com dados simulados para o usuário
    entender a estrutura esperada pelo sistema.
    Botão "Baixar planilha modelo" do frontend aciona via rota /modelo do Flask.
    """
    # Gera datas de exemplo: janeiro a fevereiro (59 dias)
    datas = pd.date_range(start="2026-01-01", periods=59, freq="D")
    np.random.seed(42)

    # Simulação simples: geração limpa com ruído, sujo com degradação crescente
    geracao_limpa   = np.random.normal(loc=8.5, scale=0.4, size=59).clip(min=0)
    fator_sujidade  = np.linspace(1.0, 0.93, 59) + np.random.normal(0, 0.01, 59)
    geracao_suja    = (geracao_limpa * fator_sujidade).clip(min=0)
    hsp             = np.random.normal(loc=4.96, scale=0.3, size=59).clip(min=2)

    df = pd.DataFrame({
        CONFIG["coluna_data"]:           datas,
        CONFIG["coluna_geracao_sujo"]:   geracao_suja.round(3),
        CONFIG["coluna_geracao_limpo"]:  geracao_limpa.round(3),
        CONFIG["coluna_hsp"]:            hsp.round(2),
    })

    with pd.ExcelWriter(caminho, engine="openpyxl") as writer:
        df.to_excel(writer, sheet_name="Dados", index=False)

    # Formatar cabeçalho do modelo
    wb = load_workbook(caminho)
    ws = wb["Dados"]
    fonte = Font(bold=True, color="FFFFFF")
    fill  = PatternFill("solid", start_color="1F4E79")
    for cell in ws[1]:
        cell.font = fonte
        cell.fill = fill
        cell.alignment = Alignment(horizontal="center")
    for col in ws.columns:
        ws.column_dimensions[get_column_letter(col[0].column)].width = 22
    wb.save(caminho)
    print(f" Planilha modelo gerada: {caminho}")

# ─────────────────────────────────────────────
# Execuções com o front rodando (Integração)
# ─────────────────────────────────────────────

def executar(caminho_entrada: str, caminho_saida: str, datas_limpeza: list = None, aba: str = "Dados"):
    """
    Função da execução local
    utilizada caso o sistema rode direto pelo terminal sem o 
    frontend React. 
    Útil para testes e para rodar análises em lote sem abrir o browser.
    """
    print("=" * 55)
    print("  SISTEMA DE MONITORAMENTO DE SUJIDADE — v4.0")
    print("=" * 55)

    print(f"\n Lendo dados: {caminho_entrada} (aba: '{aba}')")
    df = ler_excel(caminho_entrada, aba=aba)
    print(f"   → {len(df)} dias carregados  |  período: "
          f"{df[CONFIG['coluna_data']].min().date()} a "
          f"{df[CONFIG['coluna_data']].max().date()}")

    print("\n Processando análise diária...")
    df_resultado = processar_dados(df, datas_limpeza=datas_limpeza)

    print("Gerando resumo mensal...")
    df_mensal = estatisticas_mensais(df_resultado)

    exportar_excel(df_resultado, df_mensal, caminho_saida)

    # Resumo no terminal
    print("\n─── RESUMO GERAL ───────────────────────────────")
    print(f"  Total de dias analisados : {len(df_resultado)}")
    print(f"  Perda média de potência  : {df_resultado['Perda_Potencia_%'].mean():.2f}%")
    print(f"  Perda máxima registrada  : {df_resultado['Perda_Potencia_%'].max():.2f}%")
    n_urgente  = (df_resultado["Classificacao"] == "Muita Sujeira").sum()
    n_moderada = (df_resultado["Classificacao"] == "Sujidade moderada").sum()
    n_limpo       = (df_resultado["Classificacao"] == "Sem sujidade com relevancia").sum()
    print(f"  Dias c/ limpeza urgente  : {n_urgente}")
    print(f"  Dias c/ limpeza prev.    : {n_moderada}")
    print(f"  Dias em operação normal  : {n_limpo}")
    print("────────────────────────────────────────────────\n")
    print("─── RESUMO MENSAL ──────────────────────────────")
    print(df_mensal[["Mes", "Dias_Analisados", "Perda_Media_Pct",
                      "Perda_Total_Energia_%", "Dias_Limpeza_Urgente"]].to_string(index=False))
    print("────────────────────────────────────────────────\n")

    return df_resultado, df_mensal

# ─────────────────────────────────────────────
# BACKEND FLASK — API para o frontend React
# ─────────────────────────────────────────────

"""
Rotas Flask de integração com o React
São 3 rotas que expõem o backend para o frontend:

/health --> verifica se o servidor (backend) está no ar
/modelo —-> gera e entrega a planilha modelo para baixar.
/processar —-> recebe a planilha do usuário, roda todo o pipeline
devolve o resultado em JSON para o React renderizar.
"""

from flask import Flask, request, jsonify, Response
from flask_cors import CORS
import io

app = Flask(__name__)
CORS(app)


@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "ok", "mensagem": "Backend do SolarMonitor rodando!"})


@app.route("/modelo", methods=["GET"])
def baixar_modelo():
    import tempfile, os
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".xlsx")
    tmp.close()
    gerar_planilha_modelo(tmp.name)
    with open(tmp.name, "rb") as f:
        dados = f.read()
    os.unlink(tmp.name)
    return Response(
        dados,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename = modelo_dados_sistema.xlsx"}
    )


@app.route("/processar", methods=["POST"])
def processar():
    if "arquivo" not in request.files:
        return jsonify({"erro": "Nenhum arquivo enviado."}), 400

    arquivo = request.files["arquivo"]

    try:
        df = pd.read_excel(io.BytesIO(arquivo.read()))

        obrigatorias = [
            CONFIG["coluna_data"],
            CONFIG["coluna_geracao_sujo"],
            CONFIG["coluna_geracao_limpo"],
        ]
        for col in obrigatorias:
            if col not in df.columns:
                return jsonify({"erro": f"Coluna ausente na planilha: {col}"}), 400

        df_resultado = processar_dados(df)
        df_mensal    = estatisticas_mensais(df_resultado)

        def limpar(df):
            import math
            df = df.copy()
            if "Mes" in df.columns:
                df = df.drop(columns=["Mes"])
            # Converte para lista de dicts e substitui NaN/inf por None
            records = df.to_dict(orient="records")
            for record in records:
                for key, value in record.items():
                    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
                        record[key] = None
            return records

        return jsonify({
            "diarios": limpar(df_resultado),
            "mensal":  limpar(df_mensal),
            "resumo": {
                "total_dias":    len(df_resultado),
                "perda_media":   round(float(df_resultado["Perda_Potencia_%"].mean()), 2),
                "dias_severo":   int((df_resultado["Classificacao"] == "Muita Sujeira").sum()),
                "dias_moderado": int((df_resultado["Classificacao"] == "Sujidade moderada").sum()),
            }
        })

    except Exception as e:
        return jsonify({"erro": str(e)}), 500


if __name__ == "__main__":
    print("\n SolarMonitor Backend iniciado!")
    print("   Teste em: http://localhost:5000/health\n")
    app.run(debug=True, port=5000)