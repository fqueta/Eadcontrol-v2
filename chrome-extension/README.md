# EadControl Recorder — Extensão Chrome (Manifest V3)

Extensão oficial para gravar tela e câmera estilo Loom diretamente para a Mediateca do EadControl (Cloudflare R2 + HLS), com **janela flutuante (PiP)** e **atalhos globais de teclado**.

## Como instalar no Chrome (Modo Desenvolvedor)

1. Copie a pasta `chrome-extension/` para o seu computador.
2. Abra o Chrome e acesse: `chrome://extensions`
3. Ative o **Modo do desenvolvedor** (canto superior direito).
4. Clique em **Carregar sem compactação** (*Load unpacked*) e selecione a pasta `chrome-extension/`.
5. Fixe o ícone do **EadControl Recorder** na barra do Chrome.

## Como usar

1. Clique no ícone da extensão e faça login informando a URL da API do seu tenant (ex.: `https://api-app.eadcontrol.com.br/api/v1`), e-mail e senha.
2. Clique em **Abrir Estúdio de Gravação** e depois em **Iniciar Gravação**.
3. Clique em **Flutuante (PiP)** para manter os botões de **Pausar / Concluir** sempre por cima de outras abas/programas.

## Atalhos Globais (funcionam em qualquer aba)

- **Pausar / Retomar**: `Alt + Shift + P`
- **Concluir e Salvar**: `Alt + Shift + S`

*(Você pode personalizar os atalhos em `chrome://extensions/shortcuts`.)*
