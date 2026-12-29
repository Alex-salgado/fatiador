# Fatiador Web do Alex

Ferramenta web **100% no seu navegador** para dividir imagens grandes em folhas **A4/A3** prontas para impressão e montagem em murais e painéis — sem backend, sem instalação e sem envio de imagens para a nuvem.

- **Acesse online:** https://alex-salgado.github.io/fatiador/
- **Manual de uso:** [docs/manuais/MANUAL_FATIADOR_WEB.md](docs/manuais/MANUAL_FATIADOR_WEB.md)

## Privacidade

Todo o processamento (corte, redimensionamento, fatiamento, geração de PDF e resumo para WhatsApp / Instagram Stories) acontece localmente no seu navegador. Suas imagens não são enviadas nem salvas em nenhum servidor.

## Como rodar localmente

```bash
npm ci
npm run dev
```

## Validação

```bash
npm run typecheck
npm test
npm run build
```
