# Pravila rada

## Grane i PR-ovi

- `main` je produkcija i mijenja se samo spajanjem iz `develop`.
- `develop` je glavna razvojna grana.
- Svaki zadatak ima svoju granu iz `develop`: `feature/…`, `fix/…`, `docs/…`.
- Jedan tjedan iz plana izrade je jedna grana i jedan PR u `develop`, s opisom što radi i kako je testirano.
- Prije spajanja mora proći `pnpm provjera` (lint, tipovi, testovi). Isto provjerava GitHub Actions.

## Kod

- TypeScript, ESM, `strict`.
- Svaka datoteka ima jednu svrhu, opisanu jednom rečenicom u komentaru na vrhu.
- Manje koda je bolje: prvo gotovo rješenje (libsodium, AWS SDK, Fastify, Drizzle), a vlastiti kod samo gdje je nužno.
- Sva kriptografija je u `packages/crypto`. Aplikacije ne pozivaju libsodium izravno.
- Odluke iz `docs/adr/` su obvezujuće. Promjena odluke znači novi ili izmijenjen ADR.
- Formatiranje i lint: `pnpm format` (Biome).

## Sigurnost

- Tajne, ključevi i lozinke nikad se ne ispisuju u log, konzolu ni poruku greške.
- `.env` nikad ne ide u git. Predložak je `.env.example`.
- Svaka nova funkcija u `packages/crypto` ima test, uključujući test da kriva lozinka, izmijenjen šifrat ili krivi AD bacaju grešku.

## Struktura

| Mapa               | Svrha                                                       |
| ------------------ | ----------------------------------------------------------- |
| `packages/crypto`  | izvođenje ključeva, šifriranje sefa, dijeljenje ključa sefa |
| `packages/storage` | sučelje za pohranu šifrata (QStorage, lokalni S3)           |
| `packages/shared`  | Zod sheme i tipovi za API                                   |
| `apps/api`         | poslužitelj (Fastify, Drizzle, PostgreSQL)                  |
| `apps/cli`         | alat naredbenog retka `imora-vault`                         |
| `apps/web`         | web aplikacija za upravljanje                               |
| `docs/`            | dizajn, ADR-ovi, evaluacija                                 |
| `eksperimenti/`    | jednokratni pokusi, izvan monorepa                          |
