# ADR-0005: Pristup QStorageu preko poslužitelja, bez presigned URL-a

- **Status:** Prihvaćeno
- **Datum:** 4. 12. 2026.
- **Povezano:** NZ02, [popis API ruta](../dizajn/04-api-rute.md), eksperiment `eksperimenti/hello-vault`, prijetnja D1 u [modelu prijetnji](../dizajn/05-threat-model.md)

## Kontekst
Prvotni plan bio je da klijent šalje šifrirani sef **izravno** na QStorage preko presigned URL-a: poslužitelj potpiše kratkotrajnu adresu, a klijent na nju šalje bajtove. Pristupni ključevi za QStorage tada ostaju na poslužitelju, a promet ne ide kroz njega.

Eksperiment *hello vault* (4. 12. 2026.) pokazao je da QStorage na presigned URL (potpis u adresi, SigV4 *query string*) vraća **403**, dok isti zahtjev potpisan u zaglavlju (SigV4 *Authorization header*) prolazi. Plan izrade je za ovaj slučaj već predvidio rezervu: poslužitelj prosljeđuje šifrirane podatke.

## Odluka
Klijent šalje i prima šifrirani sef **preko našeg poslužitelja**, a poslužitelj razgovara s QStorageom izravnim, potpisanim zahtjevima AWS SDK-a. Pristupni ključevi za QStorage nikad ne napuštaju poslužitelj. Paket `packages/storage` ima jedno sučelje (`spremi`, `dohvati`, `obrisi`), pa se kasnije može prijeći na presigned URL ili dodati rezervna pohrana bez promjene klijenata.

## Razmotrene opcije
| Opcija | Prednosti | Nedostaci |
|---|---|---|
| **Poslužitelj prosljeđuje šifrat (odabrano)** | radi danas; ključevi za QStorage samo na poslužitelju; nema CORS-a u pregledniku; isti put za rezervnu pohranu | sav promet ide kroz poslužitelj; poslužitelj je i dalje na putu do podataka |
| Presigned URL (prvotni plan) | manje prometa kroz poslužitelj | ne radi na QStorageu (403) |
| Pristupni ključevi za QStorage kod svakog klijenta | izravan pristup | ključ daje pristup **cijelom** bucketu: svaki član mogao bi brisati tuđe sefove |

## Posljedice
- **Dobivamo:** jednostavan i ispitan put. Za povjerljivost nema razlike, jer poslužitelj ionako vidi samo šifrat (ADR-0003, ADR-0006).
- **Cijena:**
  - poslužitelj može zadržati ili ne isporučiti šifrat (uskraćivanje usluge). To bi mogao i s presigned URL-om, jer on izdaje adrese;
  - izmjenu šifrata otkriva Poly1305, a podmetanje starije verzije provjera verzije u klijentu (ADR-0003);
  - veći promet kroz poslužitelj. Za sefove od nekoliko kilobajta to nije problem.
- **Za kod:**
  - `packages/storage`: sučelje `Pohrana` i jedna izvedba `S3Pohrana` za QStorage i lokalni RustFS (razlikuju se samo adresa i ključevi), plus `MemorijskaPohrana` za testove; konfiguracija `forcePathStyle` i `requestChecksumCalculation: 'WHEN_REQUIRED'` kao u eksperimentu;
  - poslužitelj ograničava veličinu paketa (npr. 1 MiB).
- **Budući rad:** prijaviti problem s presigned URL-om Quilibriumu; ako se popravi, uvesti izravni upload kao optimizaciju.

## Izvori
- Amazon Web Services. (bez dat.). *Authenticating requests: Using query parameters (AWS Signature Version 4)*. Preuzeto 04.12.2026. s https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
- Quilibrium. (bez dat.). *QStorage*. Preuzeto 04.12.2026. s https://docs.quilibrium.com/
