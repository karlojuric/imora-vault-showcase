#!/usr/bin/env bash
# Noćni backup baze (cron na poslužitelju). Baza sadrži samo šifrate i metapodatke
# (dokument 2), ali bez nje se zaključani ključevi sefova gube, pa je backup nužan.
#  1. pg_dump na stroj (~/imora/backup, 14 dana): brzi povratak nakon greške u bazi
#  2. ista datoteka, šifrirana javnim ključem vlasnika, na QStorage (backup/dan-N.bin, backup/mjesec-MM.bin):
#     povratak i kad se izgubi cijeli stroj. Otvara je samo vlasnik privatnim ključem (apps/api/src/alati/backup.ts).
set -euo pipefail
cd "$HOME/imora/kod/deploy"
COMPOSE=(docker compose --env-file ../../imora-tajne/compose.env)
DATOTEKA="$HOME/imora/backup/imora-$(date +%F).sql.gz"

"${COMPOSE[@]}" exec -T baza pg_dump -U imora --no-owner imora | gzip > "$DATOTEKA.tmp"
mv "$DATOTEKA.tmp" "$DATOTEKA"
find "$HOME/imora/backup" -name 'imora-*.sql.gz' -mtime +14 -delete
echo "$(date -Is) lokalno $(du -h "$DATOTEKA" | cut -f1)"

if grep -q '^BACKUP_JAVNI_KLJUC=' ../../imora-tajne/imora.env; then
  "${COMPOSE[@]}" exec -T api node_modules/.bin/tsx src/alati/backup-cli.ts posalji < "$DATOTEKA" |
    sed "s/^/$(date -Is) QStorage /"
else
  echo "$(date -Is) UPOZORENJE: nema BACKUP_JAVNI_KLJUC, backup je samo na ovom stroju"
fi
