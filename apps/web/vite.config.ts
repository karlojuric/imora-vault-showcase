// Vite: razvojni poslužitelj s proxyjem na API i CSP u produkcijskom buildu (prijetnja I4, ADR-0008).
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Stranica smije učitati skripte, stilove i Web Worker samo sa svoje adrese i razgovarati samo sa svojim poslužiteljem.
// 'wasm-unsafe-eval' treba libsodiumu (WebAssembly); obični eval ostaje zabranjen.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "connect-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

// samo za build: Vite u razvoju ubacuje vlastite skripte koje bi CSP blokirao
const csp = (): Plugin => ({
  name: 'imora-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      '<head>',
      `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
    ),
});

// preglednik zove /api/..., a Vite to prosljeđuje poslužitelju bez /api (ista adresa, pa nema CORS-a);
// IMORA_API koristi E2E test, koji poslužitelj pokreće na slobodnom portu
const proxy = {
  '/api': {
    target: process.env.IMORA_API ?? 'http://127.0.0.1:3000',
    rewrite: (p: string) => p.replace(/^\/api/, ''),
  },
};

export default defineConfig({
  plugins: [react(), csp()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  worker: { format: 'es' },
});
