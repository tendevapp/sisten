# Scripts do leitor de digital (HID DigitalPersona)

Cópia fixa dos pacotes npm do fabricante, MIT (licenças ao lado):

| Arquivo | Pacote |
|---|---|
| `websdk-1.1.0.client.ui.min.js` | `@digitalpersona/websdk@1.1.0` `dist/websdk.client.ui.min.js` |
| `fingerprint-1.0.0.sdk.min.js` | `@digitalpersona/fingerprint@1.0.0` `dist/fingerprint.sdk.min.js` |

São scripts IIFE que criam os globais `WebSdk` e `Fingerprint` — o fabricante
manda carregar por `<script>`, não por bundler. O app só os carrega nas telas
de biometria (`src/lib/biometria/leitorDigital.ts`) e eles ficam fora do
precache do PWA.

O WebSdk conversa com o *HID Authentication Device Client* (antigo *Lite
Client*), instalado no PC do leitor, em `https://127.0.0.1:52181`.

Para atualizar: `npm pack` das versões novas, copiar o mesmo arquivo de `dist/`
com a versão no nome e trocar as URLs em `leitorDigital.ts`.
