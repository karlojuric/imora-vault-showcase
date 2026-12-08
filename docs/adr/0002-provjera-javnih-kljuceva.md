# ADR-0002: Provjera javnih ključeva i autentificirano dijeljenje ključa sefa

- **Status:** Prihvaćeno
- **Datum:** 4. 12. 2026.
- **Povezano:** NZ01, FZ05, FZ06, [hijerarhija ključeva](../dizajn/01-hijerarhija-kljuceva.md), [uloge i pristup](../dizajn/03-uloge-i-pristup.md), prijetnje S2 i S3 u [modelu prijetnji](../dizajn/05-threat-model.md)
- **Mijenja:** dio hijerarhije ključeva koji je za dijeljenje koristio `crypto_box_seal`

## Kontekst
E2EE štiti samo ako klijent šifrira za **pravi** javni ključ. Javne ključeve članova dijeli poslužitelj, pa zlonamjerni poslužitelj može izvesti dva napada:

1. **Podmetanje ključa primatelja.** Ana traži Markov javni ključ, a poslužitelj vrati svoj. Ana zaključa ključ sefa za poslužitelj, a poslužitelj zatim čita sve tajne.
2. **Podmetanje sefa (*injection*).** Poslužitelj Marku pošalje zaključani ključ sefa koji je **sam** napravio. Sealed box (`crypto_box_seal`) je anoniman, pa Marko ne može znati tko ga je napravio. Marko tada sprema nove tajne u sef čiji ključ zna poslužitelj.

Scarlata i sur. (2026) opisuju upravo ove napade. Javni ključevi nisu autentificirani, pa poslužitelj podmeće ključ pri dijeljenju (LastPass LP07, Dashlane DL02, Bitwarden BW09). Šifrat javnim ključem može napraviti bilo tko, pa poslužitelj podmeće svoje ključeve i organizacije (Bitwarden BW02, BW08). Kao lijek predlažu pamćenje provjerenih ključeva nakon provjere izvan sustava i autentifikaciju pošiljatelja šifrata (*signcryption*).

## Odluka
1. **Sigurnosni broj.** Kad Ana dodaje Marka, oba klijenta prikažu isti **sigurnosni broj** izračunat iz oba javna ključa (32 heksadecimalna znaka u 8 skupina). Ana i Marko ga usporede uživo ili preko drugog kanala (poziv, poruka). Jedna usporedba provjerava ključeve u oba smjera.
2. **Zapamćeni ključevi.** Klijent provjereni ključ sprema lokalno (CLI: `~/.imora/poznati-kljucevi.json`, web: IndexedDB). Ako poslužitelj kasnije pošalje drugi ključ za istu osobu, klijent odbija nastaviti i traži ponovnu provjeru.
3. **Autentificirano dijeljenje.** Ključ sefa dijeli se s `crypto_box_easy` (ključ pošiljatelja + javni ključ primatelja) umjesto anonimnog sealed boxa. Primatelj ga otvara samo ako je javni ključ pošiljatelja u njegovim **provjerenim** ključevima. Time poslužitelj ne može podmetnuti svoj ključ sefa.
4. **Provjera vlastitog para ključeva.** Nakon otključavanja privatnog ključa klijent provjeri da iz njega slijedi javni ključ koji je poslužitelj vratio (`crypto_scalarmult_base`).

## Razmotrene opcije
| Opcija | Prednosti | Nedostaci |
|---|---|---|
| **Sigurnosni broj + zapamćeni ključevi + crypto_box (odabrano)** | štiti od oba napada; isti obrazac kao Signal; samo libsodium | korisnici moraju jednom usporediti broj |
| Samo zapamćivanje pri prvom kontaktu (TOFU) | nema koraka za korisnika | ne štiti pri prvom dodavanju, a tada se napad i izvodi |
| Vlasnik organizacije potpisuje ključeve članova | jedna usporedba po članu (s vlasnikom) | dodatni par ključeva za potpis i više koda; razmotriti kao budući rad |
| Javni dnevnik ključeva (*key transparency*) | bez ručne usporedbe | složena infrastruktura; daleko izvan opsega rada |
| Sealed box bez provjere (prvotni plan) | najjednostavnije | ranjivo na oba napada |

## Posljedice
- **Dobivamo:** zlonamjerni poslužitelj ne može ni preusmjeriti ključ sefa na sebe ni podmetnuti svoj sef.
- **Cijena:**
  - pri dodavanju člana potreban je jedan korak usporedbe sigurnosnog broja. CLI ga prikaže i traži potvrdu;
  - član koji primi ključ sefa od administratora kojega još nije provjerio dobiva upit za provjeru;
  - preskakanje provjere je moguće (npr. za demo), ali klijent ključ tada označi kao **neprovjeren** i to prikazuje.
- **Ograničenje:** sigurnost ovisi o tome hoće li korisnici zaista usporediti broj. To je poznati problem upotrebljivosti i kod Signala, pa se u radu navodi.
- **Za kod (`packages/crypto`):**
  - `otisak(userId, javni) = BLAKE2b-128("imora:v1|fp|" ‖ userId ‖ javni)`;
  - `sigurnosniBroj(A, B) = BLAKE2b-128(min(otisakA, otisakB) ‖ max(otisakA, otisakB))`, prikazan kao 8 skupina po 4 znaka;
  - `zakljucajKljucSefa(kljucSefa, javniPrimatelja, privatniPosiljatelja)` vraća `[ver 1 B][nonce 24 B][crypto_box_easy 48 B]`, ukupno 73 B.

## Izvori
- Marlinspike, M. (2016, 18. svibnja). *Safety number updates*. Signal. Preuzeto 04.12.2026. s https://signal.org/blog/safety-number-updates/
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
- libsodium. (bez dat.). *Authenticated encryption (crypto_box)*. Preuzeto 04.12.2026. s https://doc.libsodium.org/public-key_cryptography/authenticated_encryption
