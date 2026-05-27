Sistema de Monitoramento de Sujidade em Módulos Fotovoltaicos

**TCC — Engenharia de Controle e Automação | PUC-GO**
Desenvolvido por:

* **Alunos:** Pedro Henrique da Silva Carvalho e Vinícius Faria do Amaral  
* **Orientador:** Prof. Dr. Marcos Antônio de Sousa

**Sobre o Projeto**

Sistema web desenvolvido para a detecção e classificação do grau de sujidade em módulos fotovoltaicos. A lógica do sistema realiza uma análise e comparação temporal entre o período sujo (pré-limpeza) e o período limpo (pós-limpeza), gerando diagnósticos precisos sobre a perda de eficiência.
O modelo matemático utilizado é fundamentado nas equações e metodologias de **Ninke (2024)** e **Gilberto & Wanderley (2025)**

**Tecnologias Utilizadas**

* Backend: Python 3, Flask, Flask-CORS, Pandas, NumPy, OpenPyXL
* Frontend: React, TypeScript, Vite, Recharts, Tailwind CSS

**Como Executar e replicar o Projeto**

> **Sobre o ambiente (`.venv`):** Os arquivos de ambiente virtual (`.venv`) e dependências do Node (`node_modules`) foram intencionalmente omitidos do repositório através do `.gitignore` para seguir as boas práticas de desenvolvimento.
> Siga os passos abaixo para recriar o ambiente localmente.

### 1. Pré-requisitos
Certifique-se de ter instalado em sua máquina:
* Python 3.10 ou superior
* Node.js (versão LTS)

### 2. Configuração do Backend
Abra o terminal na pasta raiz do projeto (`TCC`) e execute os comandos:

```bash
# Criar o ambiente virtual (.venv)
python -m venv .venv

# Instalar as dependências necessárias dentro do ambiente virtual
.venv\Scripts\pip install flask flask-cors pandas numpy openpyxl

# Executar a API/IA utilizando o Python do ambiente virtual
.venv\Scripts\python IA_tcc_v5.py
