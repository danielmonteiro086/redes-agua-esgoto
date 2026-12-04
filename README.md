# Redes de Água e Esgoto — app de campo

App para cadastrar e atualizar redes de água (azul) e esgoto (laranja) sobre mapa de ruas ou satélite, usando o GPS do celular.

## Publicar no GitHub Pages (uma vez só)

1. No GitHub, crie um repositório **público** chamado `redes-agua-esgoto`.
2. Clique em **Add file → Upload files** e arraste **todo o conteúdo desta pasta** (index.html, app.js, sw.js, manifest.webmanifest e as pastas `icons` e `vendor`). Depois clique em **Commit changes**.
3. Vá em **Settings → Pages**. Em *Branch*, escolha `main` e a pasta `/ (root)` e clique em **Save**.
4. Em 1 ou 2 minutos o app fica no ar em:
   `https://SEU-USUARIO.github.io/redes-agua-esgoto/`

## Instalar no celular

1. Abra esse endereço no **Chrome** do celular.
2. Permita a **localização** quando o navegador pedir.
3. No menu (⋮), toque em **Instalar app** ou **Adicionar à tela inicial**.

Depois de instalado, o app abre em tela cheia como um app comum.

## Como usar

- **Rede de água / Rede de esgoto**: toque no mapa no início da rede e em cada curva. Estando no local, use **+ Aqui (GPS)** para marcar o ponto onde você está. Depois toque em **Concluir** e preencha a ficha.
- **PV / Registro**: escolha o tipo e toque no mapa ou em **Marcar aqui (GPS)**.
- **Selecionar**: toque numa rede para editar. No mapa, arraste os círculos para corrigir o traçado, puxe o "+" para criar uma curva e toque num círculo para removê-lo.
- **Satélite / Mapa** alterna a base. O botão redondo centraliza o mapa em você.
- **Resumo** mostra metragens por rede e situação, além de exportar em CSV (Excel), KML (Google Earth / My Maps) e GeoJSON (backup).

## Importante

- Os dados ficam salvos **no celular**. Faça backup em GeoJSON com frequência. Para passar o cadastro a outro aparelho, use **Importar GeoJSON** nele.
- Os trechos de mapa já vistos ficam guardados, então o app funciona com internet fraca. Áreas nunca abertas precisam de internet.
- A precisão do GPS do celular costuma ser de 3 a 10 m: serve para cadastro e acompanhamento, não para levantamento topográfico.
- Mapa: © colaboradores do OpenStreetMap. Satélite: © Esri.
