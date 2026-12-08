#!/usr/bin/env bash
# Tajne iz Vaulta za servis na ovom stroju (ADR-0009), npr. kao ExecStartPre u systemd jedinici:
#
#   sudo deploy/tajne-za-stroj.sh <datoteka-tokena> <odredište.env> [--grupa G] [NAZIV=putanja ...]
#
#   <datoteka-tokena>  zapis imora_st_… (root, 600); jedina tajna koja ostaje na disku, a vrijedi
#                      samo za jedan sef, samo za čitanje, s rokom i opozivom
#   <odredište.env>    NAZIV=vrijednost za `docker run --env-file`; treba biti u /run (RAM),
#                      pa tajne nisu na disku i nestaju pri gašenju stroja
#   NAZIV=putanja      višeredna tajna (npr. PEM ključ) u zasebnu datoteku, također u /run
#
# Ako Vault ne odgovara (npr. tek se pali nakon ponovnog pokretanja stroja), pokušava 2 minute, a ako
# u /run već postoje prošle tajne, ostavlja njih: kratki prekid Vaulta ne smije zaustaviti servis.
set -euo pipefail
umask 077

TOKEN_DATOTEKA="${1:?upotreba: tajne-za-stroj.sh <datoteka-tokena> <odredište.env> [--grupa G] [NAZIV=putanja ...]}"
ODREDISTE="${2:?nedostaje odredište .env}"
shift 2
GRUPA=root
if [[ "${1:-}" == "--grupa" ]]; then GRUPA="${2:?--grupa traži ime grupe}"; shift 2; fi
ADRESA="${IMORA_ADRESA:-https://vault.example.com/api}"

[[ -r "$TOKEN_DATOTEKA" ]] || { echo "Nema datoteke tokena: $TOKEN_DATOTEKA" >&2; exit 1; }
# token ide u okružje naredbe docker (ne u argumente, koje vidi svatko kroz ps); -e IMORA_TOKEN ga prenosi
IMORA_TOKEN="$(tr -d '[:space:]' < "$TOKEN_DATOTEKA")"
export IMORA_TOKEN IMORA_ADRESA="$ADRESA"
vault() { docker run --rm -e IMORA_TOKEN -e IMORA_ADRESA imora-cli "$@"; }
# get dopiše JEDAN prelazak reda (za terminal); skida se točno taj, a ne i onaj koji je dio vrijednosti.
# ("x" na kraju čuva prelaske reda od $( ), koji bi ih sve skinuo)
vault_datoteka() {
  local v
  v="$(vault get "$1" && echo x)" || return 1
  v="${v%x}"
  printf '%s' "${v%$'\n'}"
}

# novi sadržaj prvo u privremenu datoteku pored odredišta; stari se zamijeni tek kad je sve uspjelo
zapisi() { # zapisi <odredište> <naredba...>
  local cilj="$1"; shift
  install -d -m 750 -g "$GRUPA" "$(dirname "$cilj")"
  local tmp; tmp="$(mktemp "$cilj.XXXXXX")"
  for pokusaj in $(seq 1 24); do
    if "$@" > "$tmp" 2>/dev/null && [[ -s "$tmp" ]]; then
      chgrp "$GRUPA" "$tmp"; chmod 640 "$tmp"; mv "$tmp" "$cilj"
      return 0
    fi
    sleep 5
  done
  rm -f "$tmp"
  if [[ -s "$cilj" ]]; then
    echo "UPOZORENJE: Vault ne odgovara, $cilj ostaje od prošlog puta" >&2
    return 0
  fi
  echo "Vault ne odgovara i nema prošlih tajni za $cilj: servis se ne pokreće" >&2
  return 1
}

zapisi "$ODREDISTE" vault env
for par in "$@"; do
  zapisi "${par#*=}" vault_datoteka "${par%%=*}"
done
