# 4. Popis API ruta

Ovaj dokument navodi sve rute poslužitelja: tko ih smije zvati, što primaju i vraćaju te **što poslužitelj iz njih vidi**. Uloge su opisane u dokumentu [uloge i pristup](03-uloge-i-pristup.md), tablice u [modelu podataka](02-model-podataka.md), a put do QStoragea u [ADR-0005](../adr/0005-qstorage-preko-posluzitelja.md).

## Opća pravila
- HTTPS, JSON; binarni podaci (šifrati, ključevi) kao base64.
- Svaki ulaz provjerava se Zod shemom iz `packages/shared`.
- Prijavljene rute traže token sesije (JWT, `Authorization: Bearer`, trajanje 1 sat).
- Rute za prijavu imaju ograničenje broja zahtjeva (*rate limit*).
- Tijela zahtjeva i odgovora **nikad se ne zapisuju u logove**; logira se samo ruta, status i trajanje.
- Najveći paket sefa: 1 MiB.
- Svaka radnja nad sefom ili članstvom zapisuje se u `dnevnik_pristupa`.

Oznake u stupcu "Poslužitelj vidi": **čitljivo**, **šifrat**, **prolazno** (vidi u trenutku zahtjeva, ne sprema u izvornom obliku).

## Prijava (FZ02)

| Ruta | Tko | Prima | Vraća | Poslužitelj vidi |
|---|---|---|---|---|
| `POST /auth/registracija` | svatko | e-mail, `userId`, sol, `authKey`, javni ključ, zaključani privatni ključ | potvrda | e-mail, sol, javni ključ (čitljivo); `authKey` prolazno, sprema BLAKE2b; privatni ključ kao šifrat |
| `POST /auth/sol` | svatko | e-mail | sol | e-mail |
| `POST /auth/prijava` | svatko | e-mail, `authKey` | token, javni ključ, zaključani privatni ključ | `authKey` prolazno |
| `POST /auth/odjava` | prijavljen | — | potvrda | — |

**`/auth/sol` i postojanje računa:** za nepostojeći e-mail poslužitelj vraća **lažnu, ali uvijek istu** sol, izračunatu kao HMAC(tajna poslužitelja, e-mail). Tako se iz odgovora ne može saznati ima li netko račun.

## Korisnici i ključevi (FZ05)

| Ruta | Tko | Prima | Vraća | Poslužitelj vidi |
|---|---|---|---|---|
| `GET /korisnici/javni-kljuc?email=` | prijavljen, ista organizacija | e-mail | `userId`, javni ključ | ništa novo |

Klijent javni ključ ne prihvaća naslijepo: uspoređuje ga sa zapamćenim ili traži usporedbu sigurnosnog broja (ADR-0002).

## Organizacije i projekti (FZ01, FZ03)

| Ruta | Tko | Prima | Vraća | Poslužitelj vidi |
|---|---|---|---|---|
| `POST /organizacije` | prijavljen | naziv | organizacija (autor postaje vlasnik) | naziv (čitljivo) |
| `GET /organizacije` | prijavljen | — | moje organizacije | — |
| `POST /organizacije/:id/clanovi` | vlasnik | e-mail | potvrda | tko je dodan |
| `DELETE /organizacije/:id/clanovi/:userId` | vlasnik | — | potvrda; sefovi tog člana označeni "čeka opoziv" | tko je uklonjen |
| `POST /organizacije/:id/projekti` | vlasnik | naziv | projekt | naziv (čitljivo) |
| `GET /organizacije/:id/projekti` | član organizacije | — | projekti | — |

## Sefovi i sadržaj (FZ03, FZ04)

| Ruta | Tko | Prima | Vraća | Poslužitelj vidi |
|---|---|---|---|---|
| `POST /projekti/:id/sefovi` | član organizacije | šifrirani naziv, zaključani ključ sefa za sebe, prvi paket (verzija 1) | sef (autor postaje administrator) | šifrat naziva, šifrat ključa, šifrat sadržaja |
| `GET /projekti/:id/sefovi` | član organizacije | — | samo sefovi u kojima sam: šifrirani naziv, verzija, moja uloga, moj zaključani ključ i tko ga je zaključao | ništa novo |
| `GET /sefovi/:id/sadrzaj` | bilo koja uloga u sefu | — | paket i verzija (poslužitelj ga dohvati s QStoragea) | šifrat |
| `PUT /sefovi/:id/sadrzaj` | pisanje, administrator | verzija `n+1`, paket | nova verzija; **409** ako trenutna verzija nije `n` | šifrat, veličina (na 1 KiB) |
| `PUT /sefovi/:id/naziv` | administrator | šifrirani naziv | potvrda | šifrat |
| `DELETE /sefovi/:id` | administrator | — | potvrda; objekt na QStorageu se briše | — |

**Spremanje nove verzije na poslužitelju, redom:** provjeri ulogu i verziju → spremi paket na QStorage pod novim nasumičnim imenom → u jednoj transakciji zapiše novu verziju, ime objekta i upis u dnevnik → obriše stari objekt. Ako bilo što padne prije transakcije, stara verzija ostaje važeća.

## Članstvo u sefu (FZ05, FZ06)

| Ruta | Tko | Prima | Vraća | Poslužitelj vidi |
|---|---|---|---|---|
| `POST /sefovi/:id/clanovi` | administrator | `userId`, uloga, zaključani ključ sefa (`crypto_box`, ADR-0002) | potvrda | tko je dodan i s kojom ulogom; šifrat ključa |
| `PATCH /sefovi/:id/clanovi/:userId` | administrator | uloga | potvrda; odbija ako bi sef ostao bez administratora | nova uloga |
| `POST /sefovi/:id/opoziv` | administrator | popis uklonjenih, nova generacija ključa, novi paket (verzija `n+1`), novi šifrirani naziv, novi zaključani ključevi za preostale članove | potvrda | sve kao šifrat; tko je uklonjen |

**Opoziv je jedna transakcija:** brišu se članstva uklonjenih, svi zaključani ključevi zamjenjuju se novima, zapisuje se nova verzija i generacija, a zatim se briše stari objekt. Poslužitelj odbija opoziv ako novi zaključani ključevi ne pokrivaju **točno** sve preostale članove.

## Dnevnik (FZ09)

| Ruta | Tko | Prima | Vraća | Poslužitelj vidi |
|---|---|---|---|---|
| `GET /organizacije/:id/dnevnik` | vlasnik | `od`, `do` (datum), `korisnik` (userId), `prije` i `koliko` (stranice, najviše 500) | upisi za organizaciju, od najnovijeg | — |
| `GET /sefovi/:id/dnevnik` | administrator sefa | isti filtri | upisi za sef | — |

Upis sadrži vrijeme, radnju, tko ju je napravio, na koga se odnosi (`cilj`: dodani, uklonjeni, kome je promijenjena uloga), ID sefa i verziju. **Naziv sefa poslužitelj ne zna**, pa ga klijent dopisuje iz naziva koje je sam otključao. Opoziv bilježi po jedan upis za svakog uklonjenog člana.

## Servisni tokeni (FZ08 za strojeve, ADR-0009)

| Ruta | Tko | Prima | Vraća | Poslužitelj vidi |
|---|---|---|---|---|
| `POST /sefovi/:id/tokeni` | administrator | ID, naziv, javni ključ tokena, hash tajne za prijavu, ključ sefa zaključan za token (`crypto_box`), generacija, broj dana | ID i rok | naziv, javni ključ, hash; ključ sefa samo kao šifrat |
| `GET /sefovi/:id/tokeni` | administrator | — | naziv, tko je napravio, rok, zadnja upotreba | — |
| `DELETE /sefovi/:id/tokeni/:tokenId` | administrator | — | potvrda | koji je token opozvan |
| `GET /token/sef` | stroj, zaglavlje `x-imora-token: <id>.<tajna>` | — | ID sefa, verzija, paket, zaključani ključ | da je token čitao (dnevnik, zadnja upotreba) |

Čitanje tokenom nema JWT i ima vlastito ograničenje (60 zahtjeva u minuti). Svaka greška (nepoznat ID, kriva tajna, istekao rok, stara generacija) vraća istu 401. **Opoziv u sefu briše sve tokene sefa.**

## Klijent: od naredbe do rute (FZ07, FZ08)

| Naredba (CLI) | Rute |
|---|---|
| `imora-vault login` | `/auth/sol` → (Argon2id, Secret Key, `crypto_kdf` na uređaju) → `/auth/prijava` |
| `imora-vault run --sef produkcija -- pnpm start` | `/projekti/:id/sefovi` → (otvaranje ključa sefa) → `/sefovi/:id/sadrzaj` → (dešifriranje) → pokretanje podprocesa s tajnama u varijablama okružja |
| `imora-vault set DATABASE_URL=...` | `/sefovi/:id/sadrzaj` (GET) → izmjena u memoriji → `/sefovi/:id/sadrzaj` (PUT, verzija `n+1`) |
| `imora-vault share produkcija marko@imora.hr` | `/korisnici/javni-kljuc` → sigurnosni broj → `/sefovi/:id/clanovi` |
| `imora-vault token novi "radnik"` | `/sefovi/:id/clanovi` (generacija) → (sjeme, ključevi tokena, `crypto_box` na uređaju) → `POST /sefovi/:id/tokeni` |
| `IMORA_TOKEN=… imora-vault run -- node radnik.js` | `/token/sef` → (otvaranje ključa javnim ključem administratora iz tokena, dešifriranje) → podproces |
| `imora-vault revoke produkcija ivan@imora.hr` | `/sefovi/:id/sadrzaj` (GET) → novi ključ, ponovno šifriranje → `/sefovi/:id/opoziv` |

## Što poslužitelj ukupno vidi kroz API
Sve što prima ili je čitljivi metapodatak iz [modela podataka](02-model-podataka.md), ili šifrat, ili je `authKey`, koji vidi samo prolazno i iz kojega ne može izvesti masterKey. **Nijedna ruta ne prima lozinku, Secret Key, masterKey, privatni ključ, ključ sefa ni sadržaj sefa u čitljivom obliku.**
