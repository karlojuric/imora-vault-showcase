# ADR-0008: CLI kao primarni klijent, web za upravljanje

- **Status:** Prihvaćeno
- **Datum:** 4. 12. 2026.
- **Povezano:** NZ01, FZ07, FZ08, [popis API ruta](../dizajn/04-api-rute.md), prijetnja I4 u [modelu prijetnji](../dizajn/05-threat-model.md)

## Kontekst
Kod E2EE web aplikacije **poslužitelj isporučuje i kod koji radi šifriranje**. Pri svakom otvaranju stranice preglednik preuzme JavaScript s poslužitelja. Hakirani poslužitelj može jednom korisniku, jednom, poslati izmijenjeni kod koji pošalje lozinku i Secret Key napadaču. Korisnik to ne može primijetiti. Isto ograničenje imaju web klijenti Bitwardena, 1Passworda i Protona.

Kod alata naredbenog retka (CLI) kod se instalira jednom, određene verzije, i ne mijenja se pri svakom pokretanju. Uz to, glavna namjena Imora Vaulta, pokretanje aplikacije s tajnama bez datoteke `.env` (`imora-vault run`), ionako se radi iz terminala.

## Odluka
**CLI je primarni klijent:** prijava, pokretanje aplikacija s tajnama, unos i izmjena tajni, dodavanje članova i usporedba sigurnosnog broja. **Web aplikacija služi za upravljanje** (organizacija, projekti, sefovi, članovi, dnevnik) i ima iste kriptografske funkcije, ali se u radu i u sučelju navodi da je izložena riziku zloćudnog koda s poslužitelja. Oba klijenta koriste isti paket `packages/crypto`.

## Razmotrene opcije
| Opcija | Prednosti | Nedostaci |
|---|---|---|
| **CLI primarni, web za upravljanje (odabrano)** | glavni scenarij (run) bez rizika svakodnevne isporuke koda; web ostaje udoban za upravljanje | dvije aplikacije za održavanje |
| Samo web | jedan klijent, najlakše za korisnike | svaka prijava ovisi o poštenju poslužitelja koji šalje kod |
| Samo CLI | najmanja površina napada | upravljanje timom u terminalu je nespretno; plan predviđa web |
| Web uz potpisane, provjerljive buildove (npr. proširenje preglednika) | smanjuje rizik weba | izvan opsega rada; budući rad |

## Posljedice
- **Dobivamo:** svakodnevna upotreba (pokretanje aplikacija, rad s tajnama) ne ovisi o tome šalje li poslužitelj pošten kod.
- **Cijena:** web ostaje izložen riziku zloćudnog JavaScripta. Ublažava se, ali ne uklanja:
  - Content Security Policy bez `unsafe-inline` i bez vanjskih skripti;
  - Subresource Integrity za statične datoteke;
  - kriptografija u Web Workeru;
  - jasna napomena u radu i u sučelju.
- **Za kod:**
  - CLI: `commander` i `@clack/prompts`, token sesije u OS keychainu (`@napi-rs/keyring`), Secret Key u `~/.imora/secret-key`;
  - `imora-vault run -- <naredba>`: tajne idu u varijable okružja podprocesa, nikad na disk.

### Dopuna pri izradi (5. 12. 2026.): što se točno pamti između naredbi
Sam token nije dovoljan: za otvaranje ključa sefa treba i otključani privatni ključ, a za njega lozinka (Argon2id). Da `run` ne traži lozinku pri svakom pokretanju, CLI nakon prijave u keychain sprema **sesiju**: token, otključani privatni ključ i vrijeme isteka. Ona vrijedi koliko i token (1 sat), a pri čitanju se provjerava da privatni ključ odgovara javnom. Ključevi sefova se ne spremaju, nego se otvaraju iz popisa sefova pri svakoj naredbi. Prije pokretanja podprocesa `run` briše ključeve iz memorije.

- **Zašto je to prihvatljivo:** kompromitirani uređaj je izvan modela prijetnji ([pretpostavka 1 u dokumentu 5](../dizajn/05-threat-model.md)). Tko čita keychain prijavljenog korisnika, može čitati i memoriju i okružje aplikacije koju je `run` pokrenuo. Isti kompromis rade 1Password CLI (sesija od 30 minuta) i `gh` (token u keychainu).
- **Gdje keychaina nema** (npr. Linux poslužitelj bez Secret Servicea), sesija se ne pamti i lozinka se traži pri svakoj naredbi.
- **Što se ne sprema nigdje:** lozinka, masterKey, ključevi sefova i tajne.
- `.imora.json` u direktoriju aplikacije sadrži samo ID-eve organizacije, projekta i sefa, jer je naziv sefa šifriran.

### Dopuna, 5. 12. 2026.: trajanje sesije
U stvarnoj upotrebi sesija od 1 sata znači da programer upisuje lozinku više puta dnevno, pa alat počne smetati i ljudi ga zaobiđu (vraćaju `.env`). Zato klijent pri prijavi traži trajanje u satima: web 1 h (zadano), CLI zadano 10 h (radni dan), najviše 12 h. Granica se provjerava na poslužitelju. Cijena: otključani privatni ključ ostaje u keychainu dulje, pa netko s pristupom otključanom računalu dulje može otvarati sefove. To je ista razina rizika kao kod upravitelja lozinki koji ostaje otključan tijekom dana. `imora-vault logout` prekida sesiju ranije. Opoziv u sefu (FZ06) djeluje odmah, bez obzira na trajanje sesije, jer se sef otvara ključem koji opozvana osoba više ne dobiva.

## Izvori
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
- MDN Web Docs. (bez dat.). *Subresource Integrity*. Preuzeto 04.12.2026. s https://developer.mozilla.org/en-US/docs/Web/Security/Subresource_Integrity

### Dopuna (5. 12. 2026.): rad kad Vault ne odgovara
Vault je postao uvjet za pokretanje stvarnih aplikacija (GymApp), pa njegov pad ne smije zaustaviti razvoj.

- **Kopija na uređaju:** nakon svakog čitanja (`ls`, `get`, `run`, `env`) CLI u `~/.imora/offline/` spremi šifrat zadnje verzije sefa, ključ sefa zaključan za korisnika i šifrirani naziv. Pri prijavi sprema i sol i zaključani privatni ključ. Sve su to podaci koje ionako drži poslužitelj, pa na disku ne otkrivaju ništa više nego baza.
- **Kad Vault ne odgovara** (greška mreže, 502–504 ili čekanje dulje od 20 s), CLI otvara kopiju povezanog sefa. Ključ dolazi iz sesije u keychainu ako još vrijedi; inače se traži lozinka, a ključevi se izvode lokalno (Argon2id, Secret Key). Prije pitanja za lozinku provjeri se odgovara li Vault, pa se lozinka ne traži dvaput.
- **Iste provjere kao na mreži:** ključ sefa prihvaća se samo od provjerenog pošiljatelja (ADR-0002), a sadržaj se otvara uz AD s ID-em sefa i verzijom (ADR-0003). Izmijenjena kopija daje grešku, a ne krive tajne.
- **Ograničenja:**
  - samo čitanje povezanog sefa; `set` i `unset` trebaju Vault;
  - kopija može biti starija od stanja na poslužitelju, pa CLI uvijek ispiše od kada je i koja je verzija;
  - opozvana osoba i dalje može otvoriti kopiju **stare** verzije koju je već imala. To je isto kao i prije: tajne koje je jednom vidjela ionako zna.

### Dopuna (5. 12. 2026.): instalacija bez pristupa repou
Kolege na projektima (npr. GymApp) instaliraju CLI bez kloniranja repoa Vaulta. Datoteka `imora-vault-<verzija>.tgz` je jedan JS paket i jedna ovisnost s npm-a (`@napi-rs/keyring`). Poslužuje se na `https://vault.example.com/cli/`, a instalira s `npm i -g`.

Paket dolazi s poslužitelja kojem model prijetnji ne vjeruje, pa se prije instalacije provjerava **SHA-256 zapisan u repou projekta**, a ne onaj koji daje poslužitelj. Izdanje je ponovljivo, jer esbuild daje isti izlaz i `npm pack` postavlja fiksna vremena, a repo ima `eol=lf`. Zato isti commit daje isti zbroj na Windowsima i Linuxu. Za razliku od weba (I4), kod se provjerava jednom, pri instalaciji određene verzije, a ne pri svakom pokretanju.

### Dopuna (7. 12. 2026.): arhiva izdanja
U početku je poslužitelj nudio samo zadnju verziju, pa je objava 0.4.3 prekinula poveznicu na 0.4.2 u uputama jednog projekta dok ih netko nije ažurirao. Sada poslužitelj čuva sve objavljene verzije (`deploy/arhiva-cli.sh`). Projekt nadograđuje kad sam odluči, a stara poveznica i stari zbroj i dalje vrijede.

Uz arhivu vrijedi pravilo da se **objavljena verzija ne mijenja**. Ako bi isti broj verzije dobio drugi sadržaj, upute s ispravnim zbrojem javljale bi da paket ne valja. Još gore, korisnik bi se naučio da je takva poruka normalna. Zato objava staje ako paket iste verzije već postoji, a razlikuje se. Provjera ponovljivosti: 0.4.2 je 7. 12. ponovno izgrađen iz svog commita i dao je isti SHA-256 (`fdfdc7b1…b062a`).
