# ADR-0003: Sef se šifrira kao jedan objekt, uz associated data

- **Status:** Prihvaćeno
- **Datum:** 4. 12. 2026.
- **Povezano:** NZ01, FZ04, [hijerarhija ključeva](../dizajn/01-hijerarhija-kljuceva.md), prijetnje T1, T2 i T3 u [modelu prijetnji](../dizajn/05-threat-model.md), ADR-0006

## Kontekst
Ključem sefa treba šifrirati tajne u sefu. Ako se svaka tajna, ili čak svako polje (naziv, vrijednost), šifrira zasebno, zlonamjerni poslužitelj može:
- **zamijeniti** šifrate između stavki ili sefova (*cut-and-paste*);
- vratiti **stariju** ispravnu verziju šifrata (napad ponavljanjem), npr. staru lozinku baze;
- iz broja i veličine šifrata saznati **metapodatke** (koliko tajni ima sef, koje su duge).

Scarlata i sur. (2026) zasebno šifriranje polja navode kao jedan od glavnih uzroka napada na Bitwarden i LastPass.

## Odluka
Cijeli sadržaj sefa (nazivi i vrijednosti svih stavki) serijalizira se u **jedan JSON dokument i šifrira kao jedan šifrat** (XChaCha20-Poly1305) ključem sefa. Kao *associated data* uz šifrat se vežu **ID sefa, broj verzije sefa i verzija formata**. Klijent pamti najveću verziju koju je vidio i odbija stariju.

## Razmotrene opcije
| Opcija | Prednosti | Nedostaci |
|---|---|---|
| **Cijeli sef kao jedan šifrat (odabrano)** | nema zamjene između stavki; nazivi su šifrirani sami po sebi; jedna verzija za cijeli sef; jednostavan kod | svaka izmjena ponovno šifrira i šalje cijeli sef; dva istovremena urednika trebaju razriješiti sukob |
| Svaka stavka zasebno, s ID-om stavke u AD | manji upload po izmjeni | otkriva broj i veličinu tajni; zamjena i vraćanje starije verzije pojedine stavke teže se sprječavaju; više koda |
| Svako polje zasebno (Bitwarden, LastPass) | fino zrnato | upravo obrazac koji je omogućio napade (Scarlata i sur., 2026) |

Cijena prve opcije je mala: tipičan sef ima desetke tajni od stotinjak bajtova, dakle nekoliko kilobajta.

## Posljedice
- **Dobivamo:**
  - zamjena šifrata između sefova ne prolazi (drugi ID sefa u AD, Poly1305 odbije);
  - vraćanje starije verzije ne prolazi (klijent odbija manju verziju od zadnje viđene);
  - poslužitelj i QStorage ne vide ni nazive ni broj tajni, nego samo ukupnu veličinu sefa.
- **Cijena:**
  - istovremene izmjene: poslužitelj prihvaća upload samo ako je verzija točno za jedan veća od trenutne, inače klijent osvježi sef i ponovi izmjenu (optimistično zaključavanje, kao u planu izrade);
  - ukupna veličina sefa i dalje se vidi. *Padding* na blokove (npr. 1 KiB) razmatra se u ADR-0006.
- **Ograničenje:** zlonamjerni poslužitelj može **sakriti** noviju verziju i nekom članu poslati staru, ako taj član noviju još nije vidio. Potpuna zaštita traži potpisane zapise verzija između članova i ide u budući rad.
- **Za kod:**
  - `packages/crypto`: `encryptVault(sadrzaj, kljucSefa, {vaultId, verzija})` i `decryptVault(...)`;
  - format paketa: `[verzija formata 1 B][nonce 24 B][šifrat + tag 16 B]`;
  - AD: `imora:v1|vault:<vaultId>|ver:<verzija>`.

**Napomena:** poglavlje 7 bilješke "Teorija na primjeru Imore" opisuje šifriranje po stavci. Ovaj ADR to mijenja u šifriranje cijelog sefa; primjer AD-a ostaje isti po ideji.

## Izvori
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
- Backendal, M., Haller, M. i Paterson, K. G. (2023). MEGA: Malleable encryption goes awry. U *2023 IEEE Symposium on Security and Privacy (SP)* (str. 146–163). https://doi.org/10.1109/SP46215.2023.10179290
