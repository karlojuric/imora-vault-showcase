# 1. Hijerarhija ključeva

Ovaj dokument opisuje svaki ključ u Imora Vaultu: odakle nastaje, gdje se čuva, što ga štiti i tko ga vidi. Na njemu se temelje model podataka, API i threat model. Odluke koje ga oblikuju: [ADR-0001](../adr/0001-secret-key.md) (Secret Key), [ADR-0003](../adr/0003-sef-kao-jedan-sifrat.md) (sef kao jedan šifrat) i [ADR-0004](../adr/0004-fiksni-kdf-i-jedna-shema.md) (parametri i shema).

**Temeljno pravilo:** poslužitelj i QStorage nikad ne dobiju ništa iz čega se bez lozinke **i** Secret Keya može doći do tajni (NZ01).

## Pregled

```
lozinka ──┐
          ├─ Argon2id (sol, v1 parametri) ─→ lozinkaKljuc ─┐
sol ──────┘                                                 ├─ BLAKE2b s ključem ─→ korijenskiKljuc
Secret Key (32 B, samo na uređaju) ─────────────────────────┘                          │
                                                                    crypto_kdf ┌───────┴───────┐
                                                                               ▼               ▼
                                                                           authKey         masterKey
                                                                       (ide poslužitelju) (ostaje na uređaju)
                                                                                               │ otključava
                                                                                               ▼
                                                                         privatni ključ člana (X25519)
                                                                                               │ otvara zaključani ključ sefa (crypto_box, ADR-0002)
                                                                                               ▼
                                                                                      ključ sefa (32 B)
                                                                                               │ dešifrira
                                                                                               ▼
                                                                         sadržaj sefa (nazivi + vrijednosti)
```

## Ključevi jedan po jedan

| Ključ | Veličina | Nastaje | Čuva se | Štiti ga | Poslužitelj vidi | QStorage vidi |
|---|---|---|---|---|---|---|
| lozinka | — | korisnik | samo u glavi korisnika | — | ❌ | ❌ |
| sol | 16 B | klijent, pri registraciji | poslužitelj | nije tajna | ✅ | ❌ |
| **Secret Key** | 32 B | klijent, pri registraciji | samo uređaj (CLI: `~/.imora/secret-key`, web: IndexedDB) + ispisani komplet za hitne slučajeve | uređaj korisnika | ❌ | ❌ |
| lozinkaKljuc | 32 B | Argon2id(lozinka, sol) | samo memorija, odmah se briše | — | ❌ | ❌ |
| korijenskiKljuc | 32 B | BLAKE2b(lozinkaKljuc, ključ = Secret Key) | samo memorija | — | ❌ | ❌ |
| **authKey** | 32 B | `crypto_kdf`, podključ 1 | poslužitelj čuva samo njegov hash | — | samo pri prijavi | ❌ |
| **masterKey** | 32 B | `crypto_kdf`, podključ 2 | samo memorija | — | ❌ | ❌ |
| javni ključ člana | 32 B | `crypto_box_keypair` | poslužitelj | javan je; autentičnost provjerava ADR-0002 | ✅ | ❌ |
| privatni ključ člana | 32 B | `crypto_box_keypair` | poslužitelj, **zaključan** masterKeyem | masterKey | samo šifrat | ❌ |
| **ključ sefa** | 32 B | klijent, pri izradi sefa | poslužitelj, jedan zaključani ključ po članu (`crypto_box`, ADR-0002) | javni ključ člana + provjereni ključ pošiljatelja | samo šifrate | ❌ |
| sadržaj sefa | promjenjivo | klijent | QStorage, jedan objekt s nasumičnim imenom | ključ sefa | ❌ | samo šifrat |

**Zašto se authKey smije slati:** iz njega se ne može izračunati masterKey (`crypto_kdf` daje neovisne podključeve), a zbog Secret Keya se iz njegovog hasha ne može ni pogađati lozinka. Poslužitelj ga hashira još jednom (BLAKE2b) prije spremanja, kako krađa baze ne bi dala authKey za lažnu prijavu. Spori hash nije potreban jer authKey ima 256 bita nasumičnosti.

## Tokovi

### Registracija (Ana)
1. Klijent generira `sol` (16 B), `secretKey` (32 B) i `userId` (16 B, nasumično).
2. `lozinkaKljuc = Argon2id(lozinka, sol, v1)`.
3. `korijenskiKljuc = BLAKE2b-256(poruka = lozinkaKljuc, ključ = secretKey)`.
4. `authKey = crypto_kdf(korijenskiKljuc, 1, "ImoraVlt")`, `masterKey = crypto_kdf(korijenskiKljuc, 2, "ImoraVlt")`.
5. `(javni, privatni) = crypto_box_keypair()`.
6. `zakljucaniPrivatni = XChaCha20-Poly1305(privatni, masterKey, AD = "imora:v1|privkey|<userId>")`.
7. Klijent šalje: e-mail, `userId`, `sol`, `authKey`, `javni`, `zakljucaniPrivatni`. **Ne šalje:** lozinku, Secret Key ni masterKey.
8. Klijent sprema Secret Key na uređaj i nudi komplet za hitne slučajeve (Secret Key + upute) za ispis.

### Prijava (Ana, drugi dan ili drugi uređaj)
1. Klijent šalje e-mail, a poslužitelj vraća `sol` (i ništa drugo o KDF-u, ADR-0004).
2. Klijent ponovi korake 2–4. Na novom uređaju Ana prvo unese Secret Key ili skenira QR kod.
3. Klijent šalje `authKey`. Poslužitelj usporedi hash i vrati token sesije, `zakljucaniPrivatni` i zaključane ključeve sefova u kojima je Ana.
4. Klijent masterKeyem otključa privatni ključ, provjeri da iz privatnog ključa slijedi njezin javni ključ, a zatim otvori zaključane ključeve sefova, ali samo one čiji je pošiljatelj među njezinim provjerenim ključevima (ADR-0002).

### Izrada sefa i dodavanje člana
1. Ana: `kljucSefa = crypto_aead_xchacha20poly1305_ietf_keygen()`.
2. Ana zaključa ključ sefa za sebe: `crypto_box_easy(kljucSefa, nonce, javniAna, privatniAna)`.
3. Dodavanje Marka: Ana dohvati Markov javni ključ, **provjeri otisak** (ADR-0002) i pošalje `crypto_box_easy(kljucSefa, nonce, javniMarko, privatniAna)`. Marko otvara s Aninim javnim ključem, pa zna da ključ dolazi od Ane, a ne od poslužitelja.

### Spremanje sadržaja sefa (ADR-0003)
1. Klijent sastavi JSON sa svim stavkama sefa (nazivi i vrijednosti).
2. `paket = [verzija formata][nonce 24 B][XChaCha20-Poly1305(JSON, kljucSefa, AD = "imora:v1|vault:<vaultId>|ver:<n+1>")]`.
3. Poslužitelj odobri upload samo ako je trenutna verzija `n`. Paket ide na QStorage pod nasumičnim imenom, a poslužitelj zapiše novu verziju i ime objekta.

### Opoziv (Ivan odlazi)
1. Administrator generira **novi** ključ sefa.
2. Dešifrira sadržaj starim ključem i šifrira ga novim (nova verzija, novi nonce).
3. Novi ključ zapečati samo za preostale članove.
4. Poslužitelj briše Ivanovo članstvo i stare zaključane ključeve, a stari objekt na QStorageu se briše.
5. Klijent upozori: tajne koje je Ivan vidio treba promijeniti i kod pružatelja (nova lozinka baze), jer se viđeno ne može "odvidjeti".

## Gubitak i krađa

| Događaj | Posljedica | Postupak |
|---|---|---|
| zaboravljena lozinka | računom se ne može otključati privatni ključ | novi račun; drugi administrator sefa zapečati ključ sefa za novi javni ključ |
| izgubljen Secret Key (umro disk), komplet za hitne slučajeve postoji | ništa | Secret Key se unese iz kompleta |
| izgubljen Secret Key i komplet | isto kao zaboravljena lozinka | novi račun i ponovno dodavanje u sefove |
| ukraden uređaj | napadač ima Secret Key, ali ne i lozinku | opoziv: novi ključ sefa za sve sefove tog člana |
| ukradena baza poslužitelja | napadač ima sol, hash authKeya, javne ključeve, zaključane privatne ključeve i zaključane ključeve sefova | **ništa od toga ne otvara tajne** bez lozinke i Secret Keya; pogađanje nema smisla (ADR-0001) |
| ukraden objekt s QStoragea | napadač ima šifrat sefa | bez ključa sefa ne vrijedi ništa |

**Pravilo:** svaki sef mora imati barem dva administratora, inače gubitak jednog računa trajno zaključava sef (ADR-0007).

## Što se još odlučuje

## Izvori
- AgileBits. (bez dat.). *1Password security design*. Preuzeto 04.12.2026. s https://1passwordstatic.com/files/security/1password-white-paper.pdf
- Bitwarden. (bez dat.). *Bitwarden security whitepaper*. Preuzeto 04.12.2026. s https://bitwarden.com/help/bitwarden-security-white-paper/
- libsodium. (bez dat.). *libsodium documentation*. Preuzeto 04.12.2026. s https://doc.libsodium.org/
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
