# Imora Vault

**End-to-end encrypted secrets manager for development teams**: API keys, database URLs and other application secrets are encrypted on the user's device, shared with teammates through public-key cryptography, and stored as ciphertext on decentralized storage (Quilibrium QStorage). The server only ever sees ciphertext.

Built as a master's thesis project and running in production, where real applications fetch their secrets from it at startup.

> Code identifiers, comments and design documents are in Croatian. This README is the English overview.

![Architecture](docs/slike/dijagram-arhitektura.png)

## What it does

- **Teams, projects and vaults.** An organization has projects, and each project has vaults (e.g. _Development_, _Production_) with per-member roles.
- **`imora-vault run -- npm start`.** The CLI decrypts a vault and injects the secrets as environment variables of the child process. No `.env` file ever touches the disk.
- **Import and sync.** Import an existing `.env` file, and push secrets to GitHub Actions (sealed with the repository's public key) or Supabase Edge Functions (compared by hash, never printed).
- **Machine access.** Service tokens give a server or CI job read-only access to exactly one vault, with an expiry date and revocation.
- **Web app.** React UI for managing members, vaults, safety-number verification and the access log.
- **Offline mode.** If the server is down, `ls`, `get` and `run` work from an encrypted local copy of the last version read.

| Vault                            | Members and roles                           | Safety number                                        |
| -------------------------------- | ------------------------------------------- | ---------------------------------------------------- |
| ![Vault](docs/slike/web-sef.png) | ![Members](docs/slike/web-clanovi-sefa.png) | ![Safety number](docs/slike/web-sigurnosni-broj.png) |

## Security design

The server is treated as **untrusted**. A full database and storage dump must not reveal any secret.

- **Key derivation with a Secret Key (2SKD).** `Argon2id(password, salt)` is combined with a 32-byte device-only Secret Key via keyed BLAKE2b. `crypto_kdf` then splits the result into an `authKey` (sent to the server, stored only as a hash) and a `masterKey` (never leaves the device). A stolen database cannot be brute-forced without the Secret Key.
- **Authenticated encryption.** XChaCha20-Poly1305 with associated data that binds every ciphertext to its user, vault and version, so ciphertexts cannot be swapped between contexts.
- **Sharing.** Each vault has a random 32-byte key, wrapped per member with X25519 `crypto_box`. Public keys are verified through a **safety number** compared out of band, which defeats key substitution by a malicious server.
- **Rollback protection.** The client remembers the highest vault version it has seen and rejects older ones.
- **Minimal metadata.** Vault names are encrypted, the vault content is one padded ciphertext (1 KiB blocks), objects have random names, and IP addresses are not logged.
- **Revocation and audit log.** Removing a member creates a new vault key and re-encrypts the vault for the remaining members. Every read and change is logged.
- **Reproducible CLI builds.** Anyone can rebuild the package from the same commit and compare SHA-256, so the server cannot serve a tampered CLI.
- **Crypto isolated in the browser.** In the web app all keys live in a Web Worker, separate from the code that renders the page.

All cryptography uses libsodium and lives in a single package (`packages/crypto`). Applications never call libsodium directly.

![Key hierarchy](docs/slike/dijagram-hijerarhija-kljuceva.png)

Design documents: [key hierarchy](docs/dizajn/01-hijerarhija-kljuceva.md), [data model](docs/dizajn/02-model-podataka.md), [roles](docs/dizajn/03-uloge-i-pristup.md), [API](docs/dizajn/04-api-rute.md), [STRIDE threat model](docs/dizajn/05-threat-model.md) and nine [architecture decision records](docs/adr/).

## Testing

- **Over 110 tests** across unit, integration and end-to-end suites, run on every pull request in GitHub Actions against real PostgreSQL and S3 (RustFS) containers.
- **Tampering tests.** The crypto tests double as the threat model: a wrong password, a modified ciphertext, wrong associated data or a substituted key must all throw.
- **Canary test.** The end-to-end test drives two users in Chrome plus the CLI through sharing, revocation and the audit log. It then searches all network traffic, every database table and every stored object for the secret value. The test fails if the secret appears anywhere in plaintext.
- **Storage contract tests.** The same suite runs against every storage backend (QStorage, local S3).
- **Measurements.** Argon2id cost in Node and the browser, ciphertext size, and storage latency on QStorage vs Cloudflare R2 ([results](docs/evaluacija/)).

![Data flow and trust boundaries](docs/slike/dijagram-tok-podataka.png)

## Tech stack

| Layer    | Technologies                                                                         |
| -------- | ------------------------------------------------------------------------------------ |
| Language | TypeScript (strict, ESM), pnpm monorepo, Biome                                       |
| Crypto   | libsodium (Argon2id, BLAKE2b, XChaCha20-Poly1305, X25519)                            |
| Server   | Fastify, Drizzle ORM, PostgreSQL, Zod, JWT, rate limiting                            |
| Storage  | S3 API: Quilibrium QStorage in production, RustFS locally                            |
| CLI      | Commander, OS keychain (`@napi-rs/keyring`)                                          |
| Web      | React, Vite, crypto in a Web Worker                                                  |
| Ops      | Docker Compose, Caddy (automatic HTTPS, security headers), encrypted nightly backups |
| Testing  | Vitest, Playwright (Chrome), GitHub Actions                                          |

## Repository layout

```
packages/crypto    all cryptography: key derivation, vault encryption, key sharing
packages/klijent   client logic shared by web and CLI; keys never leave this layer
packages/storage   one interface for ciphertext storage (QStorage, local S3)
packages/shared    Zod schemas and types shared by server and clients
apps/api           server (Fastify, Drizzle, PostgreSQL)
apps/cli           imora-vault command-line tool
apps/web           React web app
apps/e2e           end-to-end test with the canary search
apps/mjerenja      performance measurements for the evaluation
docs/              design, ADRs, evaluation
deploy/            Dockerfile, Compose and Caddy configuration
```

## Running locally

Requires Node 22, pnpm 10 and Docker.

```bash
cp .env.example .env
pnpm install
pnpm infra:gore      # PostgreSQL and local S3 (RustFS)
pnpm dev:api         # server on http://localhost:3000
pnpm dev:web         # web app on http://localhost:5173
pnpm provjera        # lint, types, tests and build, same as CI
```

CLI:

```bash
pnpm --filter @imora/cli build && cd apps/cli && npm link
imora-vault login --adresa localhost:3000
imora-vault setup                 # link a directory to a vault
imora-vault set API_KEY           # value is typed hidden
imora-vault run -- npm start      # secrets as environment variables, no .env file
```

## License

Published as a portfolio and thesis showcase. All rights reserved: no license is granted to use, copy or distribute this code.
