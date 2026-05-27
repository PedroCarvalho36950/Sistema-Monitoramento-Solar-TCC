def calcular_media_movel(historico):
    return sum(historico) / len(historico)


def calcular_perda(pc, pd):
    return ((pc - pd) / pc) * 100


def classificar_sujidade(perda):
    if perda < 3:
        return "Sem sujidade", "Operação normal"
    elif 3 <= perda <= 10:
        return "Sujidade moderada", "Agendar limpeza preventiva"
    else:
        return "Sujidade severa", "Limpeza urgente"


def extrair_features(historico, geracao_atual, mes, geracao_nominal=None):
    pc = calcular_media_movel(historico)
    pd = geracao_atual
    
    perda_media = calcular_perda(pc, pd)
    
    features = {
        "mes": mes,
        "geracao_atual": pd,
        "media_movel": pc,
        "perda_media": perda_media
    }
    
    if geracao_nominal is not None:
        perda_nominal = calcular_perda(geracao_nominal, pd)
        features["geracao_nominal"] = geracao_nominal
        features["perda_nominal"] = perda_nominal
    
    return features


def prever_sujidade(features, usar_modelo=False, modelo=None):
    
    if usar_modelo and modelo is not None:
        # Preparando dados para IA
        entrada = list(features.values())
        pred = modelo.predict([entrada])[0]
        
        if pred == 0:
            return "Sem sujidade", "Operação normal"
        elif pred == 1:
            return "Sujidade moderada", "Agendar limpeza preventiva"
        else:
            return "Sujidade severa", "Limpeza urgente"
    
    else:
        # Regra atual baseada na perda média
        return classificar_sujidade(features["perda_media"])


def sistema_sujidade():
    print("=== Sistema de Monitoramento de Sujidade ===\n")
    
    # Escolha do número de meses
    n = int(input("Quantos meses deseja analisar? (mínimo 3): "))
    
    if n < 3:
        print("⚠️ É necessário pelo menos 3 meses!")
        return
    
    # Entrada dos dados históricos
    historico = []
    for i in range(n):
        valor = float(input(f"Digite a geração do mês {i+1} (kWh): "))
        historico.append(valor)
    
    # Entrada do mês atual
    geracao_atual = float(input("\nDigite a geração atual (kWh): "))
    mes = int(input("Digite o mês atual (1-12): "))
    
    # Entrada opcional de geração nominal
    usar_nominal = input("Deseja informar geração nominal? (s/n): ")
    
    if usar_nominal.lower() == "s":
        geracao_nominal = float(input("Digite a geração nominal (kWh): "))
    else:
        geracao_nominal = None
    
    # Extração de features
    features = extrair_features(historico, geracao_atual, mes, geracao_nominal)
    
    # Previsão (regra ou IA futura)
    classe, recomendacao = prever_sujidade(features)
    
    # Saída
    print("\n===== RESULTADO =====")
    print(f"Geração esperada (Pc - média): {features['media_movel']:.2f} kWh")
    print(f"Geração atual (Pd): {features['geracao_atual']:.2f} kWh")
    print(f"Perda pela média: {features['perda_media']:.2f}%")
    
    if "perda_nominal" in features:
        print(f"Perda pela nominal: {features['perda_nominal']:.2f}%")
    
    print(f"Classificação: {classe}")
    print(f"Recomendação: {recomendacao}")


# Executar sistema
sistema_sujidade()