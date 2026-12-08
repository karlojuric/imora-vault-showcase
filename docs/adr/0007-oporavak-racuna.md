# ADR-0007: Oporavak računa pod pretpostavkom zlonamjernog poslužitelja

- **Status:** Prihvaćeno
- **Datum:** 4. 12. 2026.
- **Povezano:** NZ01, ADR-0001, ADR-0002, [uloge i pristup](../dizajn/03-uloge-i-pristup.md), prijetnja I1 u [modelu prijetnji](../dizajn/05-threat-model.md)

## Kontekst
Ključevi se izvode iz lozinke i Secret Keya (ADR-0001). Ako korisnik izgubi oboje, ne može otključati svoj privatni ključ, a time ni sefove. Korisnici i tvrtke očekuju neki oblik oporavka.

Oporavak je istovremeno najopasniji dio E2EE sustava. Scarlata i sur. (2026) pokazuju da su upravo funkcije oporavka (*key escrow*: automatski upis u oporavak računa kod Bitwardena, BW01 i BW03, i reset glavne lozinke kod LastPassa, LP01) omogućile zlonamjernom poslužitelju da dođe do sefova cijele organizacije. Uzrok je uvijek isti: privatni ključ korisnika šifrira se javnim ključem "oporavitelja", a taj javni ključ isporučuje poslužitelj, koji ga može zamijeniti svojim.

## Odluka
1. **Oporavak pristupa sefovima ide preko drugih članova, a ne preko poslužitelja.** Svaki sef mora imati **barem dva administratora**. Korisnik koji izgubi pristup napravi novi račun, a drugi administrator ga, nakon usporedbe sigurnosnog broja (ADR-0002), ponovno doda u sefove. Ključ sefa se pritom ne mijenja.
2. **Nema administratorskog ni poslužiteljskog ključa za oporavak (*escrow*).** Nijedan ključ korisnika nikad se ne šifrira za ključ koji bira poslužitelj.
3. **Ključ za oporavak (opcionalno, ako ostane vremena u Fazi 4).** Klijent pri registraciji može napraviti **ključ za oporavak** od 32 nasumična bajta koji se ispisuje u komplet za hitne slučajeve zajedno sa Secret Keyem. Kopija privatnog ključa šifrira se tim ključem i čuva na poslužitelju. Poslužitelj ga ne može otvoriti, a ključ za oporavak nikad ne vidi.

## Razmotrene opcije
| Opcija | Prednosti | Nedostaci |
|---|---|---|
| **Oporavak preko drugog administratora sefa (odabrano)** | poslužitelj nema nikakav put do ključeva; nema novog koda za kriptografiju | treba barem dva administratora po sefu; korisnik dobiva novi račun |
| **Ključ za oporavak na papiru (opcionalno)** | korisnik sam vraća svoj račun | komplet za hitne slučajeve postaje vrijedan kao lozinka + Secret Key i treba ga čuvati |
| Administrator organizacije može resetirati račun (escrow, kao Bitwarden) | udobno za tvrtke | zlonamjerni poslužitelj podmetne ključ administratora i dobije sve (Scarlata i sur., 2026) |
| Dijeljenje tajne među članovima (Shamir, npr. 2 od 3) | nema jedne točke | složeno; budući rad |
| Bez ikakvog oporavka | najsigurnije | jedini administrator koji izgubi pristup trajno zaključava sef |

## Posljedice
- **Dobivamo:** dizajn bez ijednog mjesta na kojem bi poslužitelj mogao podmetnuti ključ za oporavak.
- **Cijena:**
  - poslužitelj odbija ukloniti ili spustiti ulogu administratoru ako bi sef ostao bez administratora; klijent upozorava dok sef ima samo jednog;
  - tim od jedne osobe nema drugog administratora, pa mu ostaje samo komplet za hitne slučajeve (Secret Key, a ako se implementira, i ključ za oporavak);
  - izgubljen račun znači novi račun, pa se u dnevniku vidi kao novi korisnik.
- **Za kod:** pravilo o dva administratora provjerava se na poslužitelju (ruta za uloge) i u klijentu (upozorenje). Ključ za oporavak je na popisu stvari koje se režu ako ponestane vremena.

## Izvori
- AgileBits. (bez dat.). *1Password security design*. Preuzeto 04.12.2026. s https://1passwordstatic.com/files/security/1password-white-paper.pdf
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
