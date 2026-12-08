# ADR-0009: Servisni tokeni za strojeve

- **Status:** Prihvaćeno
- **Datum:** 5. 12. 2026.
- **Povezano:** FZ08, [ADR-0002](0002-provjera-javnih-kljuceva.md), [ADR-0003](0003-sef-kao-jedan-sifrat.md), [ADR-0008](0008-cli-primarni-klijent.md), prijetnje S3, T2 i I2 u [modelu prijetnji](../dizajn/05-threat-model.md)

## Kontekst
`imora-vault run` traži prijavljenu osobu: lozinku, Secret Key i sesiju u keychainu. To ne radi na mjestima gdje tajne trebaju **strojevi**:
- radni proces na poslužitelju, koji se pokreće sam nakon ponovnog pokretanja stroja;
- GitHub Actions i drugi CI, koji nemaju ni terminal ni keychain.

Ako se na stroj stavi lozinka i Secret Key osobe, stroj dobiva sve sefove te osobe i može mijenjati sadržaj. Tada je gubitak jednog stroja jednak gubitku cijelog računa. Stroj treba vlastiti identitet, ograničen na jedan sef, samo za čitanje, s rokom trajanja i mogućnošću opoziva.

Usporedivi proizvodi imaju isti koncept: 1Password *service accounts*, Bitwarden *machine accounts*, Doppler i Infisical *service tokens*. Kod 1Passworda i Bitwardena token u sebi nosi ključ za dešifriranje, pa poslužitelj ni ovdje ne vidi tajne.

## Odluka
**Servisni token je kriptografski član sefa s pravom samo čitanja, napravljen na uređaju administratora.**

1. **Administrator sefa** (`imora-vault token novi "<naziv>"`) na svom uređaju generira 32 nasumična bajta (sjeme). Iz sjemena nastaju:
   - par ključeva X25519 (`crypto_box_seed_keypair`);
   - tajna za prijavu: BLAKE2b sjemena s kontekstom `imora:token:prijava:v1`.

   Dva izvedena ključa odvojena su kontekstom, pa tajna za prijavu ne otkriva privatni ključ.
2. Ključ sefa zaključa se za javni ključ tokena **privatnim ključem administratora** (`crypto_box`, kao za novog člana, ADR-0002).
3. **Poslužitelju idu:** javni ključ tokena, hash tajne za prijavu, zaključani ključ sefa, generacija ključa, naziv i rok (zadano 90, najviše 365 dana).
4. **Administrator dobiva zapis tokena, jednom:** `imora_st_` + base64url(ID 16 B | sjeme 32 B | javni ključ administratora 32 B). Zapis se nigdje ne sprema. Prefiks olakšava skenerima tajni (GitHub, gitleaks) da ga prepoznaju.
5. **Stroj** (`IMORA_TOKEN` i `IMORA_ADRESA` u okružju, zatim `imora-vault run -- …`):
   - šalje samo `x-imora-token: <id>.<tajna>`;
   - dobiva šifrat sefa i zaključani ključ;
   - ključ otvara **javnim ključem administratora iz zapisa** i dešifrira sadržaj na stroju.

   `IMORA_TOKEN` se ne prosljeđuje aplikaciji: ona dobiva tajne, a ne pristup sefu.
6. **Poslužitelj** provjerava hash tajne (usporedba u stalnom vremenu), rok i to da je token zaključan za trenutnu generaciju ključa. Svaku grešku vraća kao istu 401 i ograničava učestalost.
7. **Dnevnik** bilježi `izrada_tokena`, `citanje_tokenom` i `opoziv_tokena` s ID-em tokena. Popis tokena pokazuje i zadnju upotrebu.
8. **Opoziv:**
   - opoziv tokena (`token opozovi`): poslužitelj mu odmah prestaje davati sef;
   - opoziv člana u sefu (nova generacija ključa) **briše sve tokene sefa**, pa administrator napravi nove.

## Razmotrene opcije
| Opcija | Prednosti | Nedostaci |
|---|---|---|
| **Token kao kriptografski član, napravljen kod administratora (odabrano)** | poslužitelj ne može čitati sef ni napraviti token; vrijedi jedan sef, samo čitanje, rok, opoziv; uklapa se u postojeći `crypto_box` | nakon opoziva u sefu tokene treba napraviti ponovno |
| Lozinka i Secret Key osobe na stroju | ništa novo za izraditi | stroj dobiva sve sefove osobe i pravo pisanja; nema opoziva bez promjene lozinke |
| Token koji poslužitelju samo potvrđuje identitet (kao API ključ), a poslužitelj dešifrira | najjednostavnije za stroj | poslužitelj vidi tajne: ruši temeljno svojstvo sustava (E2EE) |
| `crypto_box_seal` (anonimno) umjesto `crypto_box` | zapis tokena kraći za 32 B | poslužitelj može tokenu podmetnuti svoj sef s lažnim tajnama (S3); stroj to ne bi primijetio |
| Ponovno zaključavanje ključa za tokene pri opozivu | tokeni preživljavaju opoziv | javni ključ tokena dao bi administratoru poslužitelj, koji može podmetnuti svoj i dobiti novi ključ sefa (S2). Siguran bi bio samo uz lokalno zapamćene ključeve tokena, što je dodatna složenost |

## Posljedice
- **Dobivamo:**
  - radnik i CI čitaju tajne bez osobe i bez datoteke `.env` na disku (FZ08 za strojeve);
  - gubitak stroja ugrožava samo jedan sef, i to samo za čitanje.
- **Zaštita od zlonamjernog poslužitelja:**
  - ne može pročitati sef: zna samo javni ključ i hash;
  - ne može napraviti token: za zaključavanje treba privatni ključ administratora;
  - ne može podmetnuti lažni ključ sefa: stroj ga otvara samo javnim ključem administratora iz zapisa. Ovo provjerava test „napad: poslužitelj tokenu podmetne svoj ključ sefa”.
- **Cijena i ograničenja:**
  - **Opoziv tokena ne mijenja ključ sefa.** Ako je zapis procurio, napadač zna ključ sefa trenutne generacije. Šifrat ipak dobiva samo preko poslužitelja (koji ga više ne daje) ili izravno s pohrane (koja traži ključeve QStoragea). Za potpunu sigurnost nakon curenja treba provesti i opoziv u sefu (novi ključ).
  - **Stroj nema pamćenje:** ne zna koju je verziju zadnju vidio, pa ga poslužitelj može vratiti na stariju verziju (T2). To je jednako ograničenje kao za osobu na novom uređaju.
  - **Nakon opoziva člana tokene treba napraviti ponovno.** To je i namjerno: član koji je opozvan možda je znao zapis tokena.
  - Naziv tokena poslužitelj vidi u čitljivom obliku, kao i naziv projekta (ADR-0006). U naziv se ne stavljaju tajne.
- **Za kod:**
  - `packages/crypto/src/token.ts`: zapis i izvođenje ključeva;
  - `apps/api/src/rute/tokeni.ts`: rute i provjera;
  - tablica `servisni_token`;
  - `packages/klijent/src/token.ts`: čitanje tokenom;
  - CLI `token novi | ls | opozovi` i `IMORA_TOKEN`.
