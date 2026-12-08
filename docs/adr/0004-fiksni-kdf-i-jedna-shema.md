# ADR-0004: Parametri Argon2id zapisani u klijentu i jedna shema šifriranja

- **Status:** Prihvaćeno
- **Datum:** 4. 12. 2026.
- **Povezano:** NZ01, ADR-0001, [hijerarhija ključeva](../dizajn/01-hijerarhija-kljuceva.md), prijetnja T4 u [modelu prijetnji](../dizajn/05-threat-model.md)

## Kontekst
Klijent pri prijavi od poslužitelja dobiva sol, a kod mnogih sustava i **parametre KDF-a** (broj prolaza, memorija). Zlonamjerni poslužitelj tada može:
- poslati **slabije parametre**, pa iz onoga što klijent pošalje (authKey) lakše pogađati lozinku;
- natjerati klijent da koristi **stariju, slabiju shemu** šifriranja koja je ostala radi kompatibilnosti (*downgrade*).

Scarlata i sur. (2026) opisuju oba napada: spuštanje parametara KDF-a i povratak na stari način šifriranja (CBC bez integriteta) kod više upravitelja lozinki.

## Odluka
Parametri Argon2id **zapisani su u kodu klijenta** kao dio verzije protokola `v1` (OPSLIMIT_INTERACTIVE = 2 prolaza, MEMLIMIT_INTERACTIVE = 64 MiB). Poslužitelj šalje **samo sol**, a ne parametre. Postoji **jedna shema** šifriranja (XChaCha20-Poly1305 za podatke, `crypto_box` za ključ sefa (ADR-0002)), a klijent odbija svaki paket čija oznaka verzije nije poznata.

## Razmotrene opcije
| Opcija | Prednosti | Nedostaci |
|---|---|---|
| **Parametri u klijentu, jedna shema (odabrano)** | poslužitelj ne može oslabiti zaštitu; manje koda | jača zaštita kasnije traži novu verziju protokola i migraciju |
| Parametri s poslužitelja (Bitwarden, LastPass) | lako ih je pojačati za sve korisnike | zlonamjerni poslužitelj ih može spustiti |
| Parametri s poslužitelja uz minimum u klijentu | fleksibilno | više logike; za rad nema koristi |

**Zašto INTERACTIVE, a ne MODERATE (256 MiB):** uz Secret Key (ADR-0001) sigurnost računa ne ovisi samo o snazi lozinke. INTERACTIVE je iznad OWASP-ove minimalne preporuke za Argon2id (19 MiB, 2 prolaza) i pouzdano radi u pregledniku (WebAssembly). Vrijeme se mjeri u Fazi 4 na pregledniku i CLI-ju; ako je MODERATE prihvatljivo brz, prelazi se na njega prije prve verzije.

## Posljedice
- **Dobivamo:** zlonamjerni poslužitelj ne može ni oslabiti KDF ni vratiti klijent na stariju shemu.
- **Cijena:** promjena parametara ili algoritma traži verziju `v2` i migraciju ključeva pri sljedećoj prijavi. To se uvodi tek kad zatreba.
- **Za kod:**
  - `packages/crypto`: konstante protokola u jednoj datoteci;
  - svaki zaključani zapis počinje bajtom verzije formata; nepoznata verzija znači grešku, nikad "pokušaj starim načinom".

## Izvori
- Biryukov, A., Dinu, D. i Khovratovich, D. (2016). Argon2: New generation of memory-hard functions for password hashing and other applications. U *2016 IEEE European Symposium on Security and Privacy (EuroS&P)* (str. 292–302). https://doi.org/10.1109/EuroSP.2016.31
- OWASP. (bez dat.). *Password storage cheat sheet*. Preuzeto 04.12.2026. s https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
