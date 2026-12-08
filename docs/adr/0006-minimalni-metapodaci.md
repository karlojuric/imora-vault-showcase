# ADR-0006: Minimalni metapodaci

- **Status:** Prihvaćeno
- **Datum:** 4. 12. 2026.
- **Povezano:** NZ01, [model podataka](../dizajn/02-model-podataka.md), ADR-0003, prijetnja I3 u [modelu prijetnji](../dizajn/05-threat-model.md)

## Kontekst
I kad je sadržaj šifriran, metapodaci govore puno. Kod LastPassa su ukradeni sefovi sadržavali nešifrirane adrese web stranica, pa je napadač znao koga gađati (LastPass, 2022). Scarlata i sur. (2026) pokazuju da zasebno šifrirana polja otkrivaju metapodatke zlonamjernom poslužitelju, a Fábrega i sur. (2024) da se iz **veličine** šifrata mogu izvući podaci o sadržaju. Prema CLOUD Actu pružatelj pohrane (Quilibrium Inc.) može biti prisiljen predati metapodatke koje drži.

S druge strane, poslužitelj mora znati tko je u kojem timu i sefu, inače ne može provjeravati prava pristupa.

## Odluka
1. **Šifrira se:** naziv sefa (ključem sefa) i cijeli sadržaj sefa (nazivi i vrijednosti tajni, ADR-0003).
2. **Sakriva se:** ime objekta na QStorageu je nasumično i novo za svaku verziju; veličina sadržaja zaokružuje se na 1 KiB (`sodium.pad`) prije šifriranja; IP adrese se ne spremaju.
3. **Svjesno ostaje čitljivo:** e-mailovi, nazivi organizacija i projekata, članstva i uloge, broj sefova i dnevnik pristupa, jer bez njih poslužitelj ne može upravljati pristupom.

## Razmotrene opcije
| Opcija | Prednosti | Nedostaci |
|---|---|---|
| **Šifrirani sadržaj i nazivi sefova, ostalo čitljivo (odabrano)** | štiti ono najosjetljivije; poslužitelj i dalje provjerava prava | struktura tima je vidljiva |
| Šifrirani i nazivi projekata i organizacija | manje curenja | treba ključ organizacije i ključ projekta, dodatna razina ključeva i složeniji opoziv |
| Bez paddinga | jednostavnije | veličina otkriva otprilike koliko tajni ima sef i koliko su duge |
| Padding na veće blokove (npr. 16 KiB) | jače skrivanje | više prometa za male sefove; za rad je 1 KiB dovoljan |

## Posljedice
- **Dobivamo:** ni poslužitelj ni Quilibrium ne vide nazive tajni ("DATABASE_URL"), nazive sefova ("Produkcija") ni broj tajni.
- **Cijena:**
  - poslužitelj zna strukturu tima i vrijeme pristupa. U radu se to navodi kao ograničenje;
  - korisnicima se savjetuju neutralni nazivi projekata ako je i naziv osjetljiv.
- **Budući rad:** ključ organizacije za šifriranje naziva projekata; skrivanje vremena pristupa (npr. redoviti lažni zahtjevi).
- **Za kod:**
  - `packages/crypto`: `sodium.pad(json, 1024)` prije šifriranja i `sodium.unpad` nakon dešifriranja;
  - `packages/storage`: ime objekta je `v/<randombytes(16) u hex>.bin`, nikad naziv sefa ili projekta.

## Izvori
- Fábrega, A., Namavari, A., Agarwal, R., Nassi, B. i Ristenpart, T. (2024). *Exploiting leakage in password managers via injection attacks*. arXiv. https://arxiv.org/abs/2408.07054
- LastPass. (2022, 22. prosinca). *Notice of security incident*. Preuzeto 04.12.2026. s https://blog.lastpass.com/posts/notice-of-recent-security-incident
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
