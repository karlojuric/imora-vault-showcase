# ADR-0001: Ključevi se izvode iz lozinke i Secret Keya (2SKD)

- **Status:** Prihvaćeno
- **Datum:** 4. 12. 2026.
- **Povezano:** NZ01, NZ03, [hijerarhija ključeva](../dizajn/01-hijerarhija-kljuceva.md), prijetnje S1 i I2 u [modelu prijetnji](../dizajn/05-threat-model.md), ADR-0004

## Kontekst
Poslužitelj čuva zaključani privatni ključ svakog člana i hash njegovog authKeya, kako bi se član mogao prijaviti s bilo kojeg uređaja. Ako napadač ukrade bazu poslužitelja (kao kod LastPassa 2022.), može offline pogađati lozinke: za svaku pretpostavku izračuna Argon2id i provjeri otvara li se privatni ključ. Argon2id pogađanje usporava, ali slaba lozinka i dalje pada. Scarlata i sur. (2026) pokazali su da je od četiri analizirana upravitelja lozinki samo 1Password, zahvaljujući Secret Keyu, ostao otporan na pogađanje i kada zlonamjerni poslužitelj spusti parametre KDF-a.

## Odluka
Pri registraciji klijent generira **Secret Key** od 32 nasumična bajta koji ostaje samo na uređaju korisnika i nikad ne ide na poslužitelj. Izlaz Argon2id-a iz lozinke miješa se sa Secret Keyem (BLAKE2b s ključem) u **korijenski ključ**, a iz njega se izvode **i authKey i masterKey**. Bez Secret Keya pogađanje lozinke iz ukradene baze nema smisla, jer svaka pretpostavka traži i 2^256 mogućnosti za Secret Key.

## Razmotrene opcije
| Opcija | Prednosti | Nedostaci |
|---|---|---|
| **Lozinka + Secret Key (odabrano)** | ukradena baza ne vrijedi za pogađanje; dokazano u praksi (1Password); samo libsodium | korisnik čuva još jedan podatak; novi uređaj traži unos ključa |
| Samo lozinka (Bitwarden) | jednostavno za korisnika | ukradena baza omogućuje offline pogađanje slabih lozinki |
| Secret Key samo za masterKey, authKey samo iz lozinke | malo jednostavnije | **ne radi**: hash authKeya u bazi i dalje omogućuje pogađanje lozinke, pa 2SKD gubi smisao |
| SRP (PAKE) umjesto slanja authKeya | ni authKey ne putuje mrežom | dodatna biblioteka izvan libsodiuma; ne mijenja NZ01; vidi bilješku o PAKE-u |

Treća opcija je važna zamka: Secret Key mora ući u **oba** izvedena ključa.

## Posljedice
- **Dobivamo:** krađa baze poslužitelja ne vodi do tajni ni uz slabu lozinku; zlonamjerni poslužitelj ne može olakšati pogađanje.
- **Cijena:**
  - korisnik mora sačuvati Secret Key (klijent nudi "komplet za hitne slučajeve" za ispis, kao Emergency Kit kod 1Passworda);
  - na novom uređaju korisnik unese Secret Key ili ga prenese QR kodom;
  - izgubljen Secret Key i lozinka znače izgubljen račun. Pristup sefovima vraća drugi administrator sefa (zato svaki sef mora imati **barem dva administratora**, ADR-0007).
- **Ukraden uređaj sa Secret Keyem:** napadač i dalje treba lozinku. Postupak je kao kod opoziva člana: novi ključ sefa i ponovno šifriranje.
- **Za kod:**
  - `packages/crypto`: `generateSecretKey()` i `deriveKeys(lozinka, sol, secretKey)`;
  - CLI: Secret Key u `~/.imora/secret-key` s pravima samo za korisnika (ili u OS keychainu);
  - web: Secret Key u IndexedDB-u preglednika, uz mogućnost unosa pri prijavi.

## Izvori
- AgileBits. (bez dat.). *1Password security design*. Preuzeto 04.12.2026. s https://1passwordstatic.com/files/security/1password-white-paper.pdf
- LastPass. (2022, 22. prosinca). *Notice of security incident*. Preuzeto 04.12.2026. s https://blog.lastpass.com/posts/notice-of-recent-security-incident
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
