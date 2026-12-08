# 2. Model podataka

Ovaj dokument opisuje što se sprema u bazu poslužitelja (PostgreSQL) i na QStorage, te za svako polje **što poslužitelj iz njega vidi**. Ključevi i tokovi su opisani u [hijerarhiji ključeva](01-hijerarhija-kljuceva.md), a pravila o metapodacima u [ADR-0006](../adr/0006-minimalni-metapodaci.md).

**Pravilo:** u bazi i na QStorageu ne smije postojati nijedno polje iz kojega se bez lozinke i Secret Keya člana može pročitati naziv ili vrijednost tajne. To provjerava test kanarinca: lažna tajna `KANARINAC-7f3a` ne smije se naći ni u bazi, ni u bucketu, ni u logovima.

## Pregled

```
korisnik ──< clan_organizacije >── organizacija ──< projekt ──< sef ──< clanstvo_sefa >── korisnik
                                                                 │
                                                                 └── objekt na QStorageu (šifrirani sadržaj)
dnevnik_pristupa: tko je što napravio, nad kojim sefom, kada
```

Oznake u stupcu "Poslužitelj vidi": **čitljivo** (metapodatak koji poslužitelj treba za rad), **šifrat** (vidi samo bajtove), **hash** (ne može vratiti izvornik).

## Tablice

### `korisnik`
| Stupac | Tip | Opis | Poslužitelj vidi |
|---|---|---|---|
| `id` | bytea (16 B) | nasumičan, generira ga klijent | čitljivo |
| `email` | text, jedinstven | za prijavu i dodavanje u timove | čitljivo |
| `sol` | bytea (16 B) | za Argon2id | čitljivo (nije tajna) |
| `auth_hash` | bytea (32 B) | BLAKE2b(authKey) | hash |
| `javni_kljuc` | bytea (32 B) | X25519 | čitljivo (javan) |
| `zakljucani_privatni` | bytea | `[ver][nonce][XChaCha20-Poly1305(privatni, masterKey)]` | šifrat |
| `kreiran` | timestamptz | | čitljivo |

### `organizacija`
| Stupac | Tip | Opis | Poslužitelj vidi |
|---|---|---|---|
| `id` | uuid | | čitljivo |
| `naziv` | text | npr. "Imora d.o.o." | **čitljivo** (svjesno, ADR-0006) |
| `kreirana` | timestamptz | | čitljivo |

### `clan_organizacije`
| Stupac | Tip | Opis | Poslužitelj vidi |
|---|---|---|---|
| `organizacija_id` | uuid | | čitljivo |
| `korisnik_id` | bytea | | čitljivo |
| `uloga` | enum (`vlasnik`, `clan`) | detalji u dokumentu 3 | čitljivo |
| `dodan` | timestamptz | | čitljivo |

### `projekt`
| Stupac | Tip | Opis | Poslužitelj vidi |
|---|---|---|---|
| `id` | uuid | | čitljivo |
| `organizacija_id` | uuid | | čitljivo |
| `naziv` | text | npr. "GymApp" | **čitljivo** (svjesno, ADR-0006) |

### `sef`
| Stupac | Tip | Opis | Poslužitelj vidi |
|---|---|---|---|
| `id` | uuid | ide i u AD šifrata | čitljivo |
| `projekt_id` | uuid | | čitljivo |
| `naziv_sifrat` | bytea | naziv sefa ("Produkcija") šifriran ključem sefa, AD `imora:v1\|vaultname:<id>` | šifrat |
| `verzija` | integer | raste za 1 pri svakoj izmjeni sadržaja (ADR-0003) | čitljivo |
| `generacija_kljuca` | integer | raste za 1 pri svakom opozivu (novi ključ sefa) | čitljivo |
| `objekt` | text | ime objekta na QStorageu, nasumično: `v/<32 hex>.bin` | čitljivo (ne otkriva ništa) |
| `velicina` | integer | veličina objekta, zaokružena na 1 KiB (padding) | čitljivo |
| `izmijenjen` | timestamptz | | čitljivo |

### `clanstvo_sefa`
| Stupac | Tip | Opis | Poslužitelj vidi |
|---|---|---|---|
| `sef_id` | uuid | | čitljivo |
| `korisnik_id` | bytea | | čitljivo |
| `uloga` | enum | detalji u dokumentu 3 | čitljivo |
| `zakljucani_kljuc` | bytea (73 B) | `[ver][nonce][crypto_box_easy(ključ sefa, javni ključ člana, privatni ključ pošiljatelja)]`, ADR-0002 | šifrat |
| `generacija_kljuca` | integer | za koju generaciju ključa vrijedi | čitljivo |
| `dodao` | bytea | tko je zaključao ključ (pošiljatelj); primatelj po tome provjerava autentičnost | čitljivo |

### `dnevnik_pristupa`
| Stupac | Tip | Opis | Poslužitelj vidi |
|---|---|---|---|
| `id` | bigserial | | čitljivo |
| `organizacija_id` | uuid | | čitljivo |
| `korisnik_id` | bytea | tko | čitljivo |
| `radnja` | enum | `prijava`, `citanje_sefa`, `izmjena_sefa`, `izrada_sefa`, `brisanje_sefa`, `preimenovanje_sefa`, `dodavanje_clana`, `promjena_uloge`, `opoziv_clana`, `dodavanje_u_organizaciju`, `uklanjanje_iz_organizacije` | čitljivo |
| `sef_id` | uuid, null | nad čim | čitljivo |
| `verzija` | integer, null | koja verzija sefa | čitljivo |
| `cilj` | bytea, null | na koga se radnja odnosi (dodani, uklonjeni, kome je promijenjena uloga) | čitljivo |
| `vrijeme` | timestamptz | | čitljivo |

IP adrese se ne spremaju (GDPR i manje metapodataka). Dnevnik bilježi **da** je netko pročitao sef, ali ne i **što** je u sefu.

## Objekt na QStorageu

```
ime:      v/3f9c2e7a1b...e4.bin               ← nasumično, novo za svaku verziju
sadržaj:  [1 B verzija formata][24 B nonce][XChaCha20-Poly1305( pad(JSON, 1 KiB) )][16 B tag]
AD:       imora:v1|vault:<sef.id>|ver:<sef.verzija>
```

JSON unutar šifrata:
```json
{
  "stavke": [
    { "naziv": "DATABASE_URL", "vrijednost": "postgres://gym:KANARINAC-7f3a@db.imora.local:5432/gym", "izmijenjeno": "2026-12-04T10:00:00Z" },
    { "naziv": "STRIPE_SECRET_KEY", "vrijednost": "sk_live_...", "izmijenjeno": "2026-12-04T10:05:00Z" }
  ]
}
```

Nova verzija dobiva **novo** nasumično ime objekta. Stari objekt se briše tek kad poslužitelj zapiše novu verziju, pa prekid usred spremanja ne ostavlja sef bez sadržaja.

## Zašto je zaključani ključ sefa u bazi, a ne na QStorageu
Plan izrade je predviđao da i zaključani ključevi sefa idu na QStorage. Odlučeno je da idu u bazu (`clanstvo_sefa`) jer:
- članstvo i ključ moraju se mijenjati **zajedno** (jedna transakcija u bazi), inače bi opoziv mogao ostati napola napravljen;
- zaključani ključ je šifrat od 73 B koji ni poslužitelj ne može otvoriti, pa njegovo mjesto ne utječe na NZ01;
- QStorage tako čuva samo jednu vrstu objekta, šifrirani sadržaj sefa.

## Što poslužitelj ukupno zna (i što ne)

| Zna | Ne zna |
|---|---|
| tko je u kojoj organizaciji i projektu, i s kojom ulogom | nazive sefova |
| koliko sefova ima projekt i tko je u kojem | nazive i vrijednosti tajni |
| kada je tko čitao ili mijenjao sef (dnevnik) | koliko tajni ima sef |
| približnu veličinu sefa (na 1 KiB) | lozinke, Secret Keyeve, masterKeyeve, ključeve sefova |

Lijevi stupac je cijena rada sustava s timovima i ulogama. Taj dio svjesno prihvaćamo i opisujemo kao ograničenje u ADR-0006.

## Izvori
- libsodium. (bez dat.). *Padding*. Preuzeto 04.12.2026. s https://doc.libsodium.org/padding
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
