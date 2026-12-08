#!/usr/bin/env bash
# Arhiva izdanja CLI-ja na poslužitelju: bash deploy/arhiva-cli.sh <novo-izdanje> <arhiva>
# Poziva ga skripta za objavu prije pokretanja nove verzije Vaulta. Caddy poslužuje arhivu na /cli/.
#
# Zašto arhiva: upute u projektima (npr. GymApp) imaju zapisanu verziju i njezin SHA-256 (ADR-0008).
# Kad bi poslužitelj nudio samo zadnju verziju, svaka objava prekinula bi poveznicu u tuđim uputama.
# Zato se svaka objavljena verzija čuva, a projekt nadograđuje kad sam odluči.
#
# Pravilo: objavljena verzija se ne mijenja. Ako paket iste verzije već postoji, a sadržaj se razlikuje,
# skripta staje i objava se prekida prije nego što se išta pokrene. Inače bi isti broj verzije imao dva
# različita SHA-256, i upute s ispravnim zbrojem javljale bi da paket ne valja.
set -euo pipefail

NOVO="${1:?upotreba: arhiva-cli.sh <novo-izdanje> <arhiva>}"
ARHIVA="${2:?upotreba: arhiva-cli.sh <novo-izdanje> <arhiva>}"
mkdir -p "$ARHIVA"

shopt -s nullglob
paketi=("$NOVO"/imora-vault-*.tgz)
if [ "${#paketi[@]}" -ne 1 ]; then
  echo "U $NOVO mora biti točno jedan paket imora-vault-<verzija>.tgz (ima ${#paketi[@]})." >&2
  exit 1
fi
paket="${paketi[0]}"
ime="$(basename "$paket")"

if [ -e "$ARHIVA/$ime" ]; then
  if ! cmp -s "$paket" "$ARHIVA/$ime"; then
    echo "$ime je već objavljen, a novi paket iste verzije je drukčiji." >&2
    echo "Objavljena verzija se ne mijenja: povećaj verziju u apps/cli/package.json (i README) pa objavi ponovno." >&2
    exit 1
  fi
  echo "$ime je već u arhivi, isti sadržaj."
else
  # prvo pod privremenim imenom, pa preimenuj: Caddy nikad ne posluži napola kopiranu datoteku
  cp "$paket" "$ARHIVA/.$ime.novo"
  mv "$ARHIVA/.$ime.novo" "$ARHIVA/$ime"
  echo "$ime dodan u arhivu."
fi

cd "$ARHIVA"
# SHA256SUMS za sve verzije (oblik sha256sum, pa radi `sha256sum -c`), poredano po verziji
sha256sum -t imora-vault-*.tgz | sort -k2,2V > .SHA256SUMS.novo
mv .SHA256SUMS.novo SHA256SUMS
# najnovija je najviša verzija u arhivi, ne ona iz zadnjeg commita: objava starijeg commita ne vraća broj unatrag
najnovija="$(printf '%s\n' imora-vault-*.tgz | sort -V | tail -n 1)"
najnovija="${najnovija#imora-vault-}"
printf '%s\n' "${najnovija%.tgz}" > .najnovije.novo
mv .najnovije.novo najnovije.txt
echo "U arhivi: $(printf '%s ' imora-vault-*.tgz)"
