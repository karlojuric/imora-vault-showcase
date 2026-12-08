# Imora za poslužitelj: jedna slika gradi sve, dvije završne faze (api i web).
# Kod se ne prevodi u JS: paketi se koriste iz src preko tsx-a, kao u razvoju (manje razlika = manje iznenađenja).
FROM node:22-slim AS osnova
RUN corepack enable
WORKDIR /imora
COPY . .
RUN pnpm install --frozen-lockfile

# web: produkcijski build s CSP-om (apps/web/vite.config.ts)
FROM osnova AS gradnja-weba
RUN pnpm --filter @imora/web build
# izdanje CLI-ja (imora-vault-<verzija>.tgz, SHA256SUMS): instalacija bez pristupa repou
RUN pnpm --filter @imora/cli izdanje

# API: Fastify iza Caddyja; migracije baze pokreće sam pri startu
FROM osnova AS api
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 IZA_PROXYJA=true
USER node
WORKDIR /imora/apps/api
CMD ["node_modules/.bin/tsx", "src/posluzitelj.ts"]

# CLI za strojeve na istom poslužitelju (radnik, cron): čita sef servisnim tokenom (ADR-0009).
# Domaćin ne treba Node; slika nema nikakvih tajni, token dolazi u okružju pri pokretanju.
FROM osnova AS cli
USER node
WORKDIR /imora/apps/cli
ENTRYPOINT ["node_modules/.bin/tsx", "src/index.ts"]

# samo izdanje CLI-ja: skripta za objavu ga izvuče (--output) i doda u arhivu na stroju (deploy/arhiva-cli.sh)
FROM scratch AS izdanje-cli
COPY --from=gradnja-weba /imora/apps/cli/izdanje /

# web: Caddy poslužuje statične datoteke i HTTPS (Let's Encrypt), a /api/* šalje API-ju.
# /srv/cli nije u slici: to je arhiva svih izdanja CLI-ja, montirana iz ~/imora/cli-izdanja (docker-compose.yml).
FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=gradnja-weba /imora/apps/web/dist /srv
