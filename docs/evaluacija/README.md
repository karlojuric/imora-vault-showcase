# Evaluacija: mjerenja

Brojke za poglavlje Evaluacija (Faza 5). Svako mjerenje ponavlja se više puta, a navodi se medijan i p95. Rezultati su u `rezultati/` kao JSON, uz opis računala.

| Naredba | Što mjeri | Zašto |
|---|---|---|
| `pnpm --filter @imora/mjerenja mjeri kdf` | Argon2id (INTERACTIVE, 64 MiB) u Nodeu (CLI) i u Chromeu (web) | ADR-0004: fiksni parametri moraju biti podnošljivi korisniku |
| `pnpm --filter @imora/mjerenja mjeri velicina` | veličina šifrata za 0 do 1000 tajni | ADR-0006: nadopuna na 1 KiB skriva broj tajni |
| `pnpm --filter @imora/mjerenja mjeri pohrana --oznaka <ime>` | spremanje, dohvat i brisanje objekta od 1 KiB do 1 MiB | H3: cijena decentralizirane pohrane |

Pohrana se mjeri na S3 pohrani iz varijabli `S3_*`. Ključevi se ne upisuju u datoteku, nego se predaju iz sefa:

```bash
# QStorage (sef s varijablama S3_*)
imora-vault run -- pnpm --filter @imora/mjerenja mjeri pohrana --oznaka qstorage

# Cloudflare R2 (poseban sef; ključ samo za jedan bucket, rok 7 dana, S3_REGION=auto)
imora-vault run --sef "Mjerenje R2" -- pnpm --filter @imora/mjerenja mjeri pohrana --oznaka r2

# lokalni RustFS (razvojni ključevi iz apps/api/lokalno.env)
cd apps/mjerenja && npx tsx --env-file=../api/lokalno.env src/index.ts pohrana --oznaka rustfs-lokalno
```

U rezultate ide samo naziv poslužitelja pohrane, nikad bucket ni ključevi. Kod R2 se i ID računa u nazivu zamjenjuje s `<račun>`.
