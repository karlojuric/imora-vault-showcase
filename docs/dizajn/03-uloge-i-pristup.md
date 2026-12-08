# 3. Uloge i pristup

Ovaj dokument opisuje tko što smije u Imora Vaultu i, što je jednako važno, **tko to provodi**: poslužitelj (pravilom u kodu) ili kriptografija (bez ključa se ne može). Ključevi su opisani u [hijerarhiji ključeva](01-hijerarhija-kljuceva.md), tablice u [modelu podataka](02-model-podataka.md), a odluke u [ADR-0002](../adr/0002-provjera-javnih-kljuceva.md) i [ADR-0007](../adr/0007-oporavak-racuna.md).

## Dvije razine uloga

### Organizacija
| Uloga | Smije |
|---|---|
| **vlasnik** | dodati i ukloniti člana organizacije, napraviti i obrisati projekt |
| **član** | vidjeti projekte organizacije, napraviti sef u projektu |

### Sef
| Uloga | Čita sadržaj | Mijenja sadržaj | Dodaje i uklanja članove sefa | Mijenja uloge |
|---|---|---|---|---|
| **administrator** | ✅ | ✅ | ✅ | ✅ |
| **pisanje** | ✅ | ✅ | ❌ | ❌ |
| **čitanje** | ✅ | ❌ | ❌ | ❌ |

Uloga "čitanje" je namijenjena npr. računalu za deploy ili članu koji samo pokreće aplikaciju preko CLI-ja.

**Važno: vlasnik organizacije ne vidi automatski sve sefove.** Da bi ušao u sef, treba ga dodati administrator tog sefa, jer samo administrator ima ključ sefa i može ga zaključati za novog člana. Isto vrijedi za poslužitelj: ne može nikoga dodati u sef.

## Tko što provodi

| Pravilo | Provodi | Što ako je poslužitelj zlonamjeran |
|---|---|---|
| samo članovi sefa mogu **pročitati** tajne | **kriptografija** (ključ sefa) | i dalje vrijedi (NZ01) |
| samo administrator može **dodati** člana | **kriptografija** (treba ključ sefa) + poslužitelj | i dalje vrijedi: poslužitelj nema ključ sefa |
| poslužitelj ne može podmetnuti ključ ni sef | **kriptografija** (sigurnosni broj, `crypto_box`, ADR-0002) | i dalje vrijedi |
| član s ulogom "čitanje" ne smije mijenjati sadržaj | **poslužitelj** (odbija upload) | ⚠️ ne vrijedi: član "čitanje" ima ključ sefa, pa bi uz suradnju poslužitelja mogao spremiti izmjenu |
| uklonjeni član ne smije preuzeti novu verziju | **poslužitelj** do opoziva, zatim **kriptografija** (novi ključ sefa) | nakon opoziva vrijedi |
| sef mora imati barem dva administratora | **poslužitelj** + upozorenje u klijentu | poslužitelj može prekršiti, ali time ne dobiva pristup |
| vlasnik organizacije upravlja članstvom | **poslužitelj** | poslužitelj može lagati o članstvu, ali ne može dati pristup tajnama |

**Zaključak za rad:** **povjerljivost** tajni štiti kriptografija i ne ovisi o poštenju poslužitelja. **Ovlasti pisanja** i administracija provode se na poslužitelju. Potpuna kriptografska zaštita pisanja traži potpisane verzije sefa (svaka verzija potpisana ključem autora, a klijenti provjeravaju je li autor administrator ili član s pravom pisanja) i ide u budući rad.

## Tokovi

### Novi član u organizaciji
1. Marko se registrira (hijerarhija ključeva, registracija).
2. Ana (vlasnica) ga doda u organizaciju po e-mailu. Poslužitelj zapiše `clan_organizacije` i upis u dnevnik.

### Dodavanje člana u sef (ADR-0002)
1. Ana (administrator sefa) odabere Marka. Klijent dohvati Markov javni ključ.
2. Ako Markov ključ nije u Aninim provjerenim ključevima, oba klijenta prikažu **sigurnosni broj**, npr. `3f9a 81c2 07de 55b1 c4e0 9a17 6b2f d803`. Ana i Marko ga usporede i potvrde.
3. Anin klijent zaključa ključ sefa za Marka: `crypto_box_easy(kljucSefa, nonce, javniMarko, privatniAna)`.
4. Poslužitelj zapiše `clanstvo_sefa` (uloga, zaključani ključ, `dodao = Ana`) i upis u dnevnik.
5. Marko pri sljedećem otvaranju provjeri da je pošiljatelj (Ana) u njegovim provjerenim ključevima i otvori ključ sefa.

### Promjena uloge
Administrator mijenja ulogu (npr. Ivan iz "pisanje" u "čitanje"). Ključ sefa se ne mijenja, jer Ivan i dalje smije čitati. Poslužitelj odbija promjenu ako bi sef ostao bez administratora.

### Uklanjanje člana iz sefa (opoziv)
1. Administrator pokrene opoziv (hijerarhija ključeva, opoziv): novi ključ sefa, ponovno šifriranje, novi zaključani ključevi za preostale članove, uvećana `generacija_kljuca`.
2. Poslužitelj u istoj transakciji briše članstvo, sprema nove zaključane ključeve i novu verziju.
3. Klijent podsjeti administratora da tajne koje je uklonjeni član vidio treba promijeniti i kod izvornog pružatelja.

### Uklanjanje člana iz organizacije
1. Vlasnik ukloni Ivana iz organizacije. Poslužitelj **odmah** prestane Ivanu davati bilo što (sefove, zaključane ključeve, šifrate).
2. Svi sefovi u kojima je Ivan bio označavaju se kao "čeka opoziv". Administrator sefa pri sljedećem otvaranju dobije upit i provede opoziv.
3. Do opoziva Ivan i dalje zna stari ključ sefa, ali ne može dobiti nove šifrate. Ono što je već vidio ionako zna.

### Izgubljen pristup (ADR-0007)
1. Marko izgubi lozinku i Secret Key. Napravi novi račun.
2. Drugi administrator (Ana) ukloni stari Markov račun (opoziv nije nužan, jer stari račun nitko ne može otključati, ali se radi radi urednosti) i doda novi, uz usporedbu sigurnosnog broja.
3. Ključ sefa se ne mijenja. Marko odmah vidi sve tajne.

## Pravila za poslužitelj (sažetak za API)
- Svaki zahtjev provjerava: je li korisnik prijavljen, je li član organizacije i ima li u tom sefu ulogu potrebnu za radnju.
- Upload nove verzije sefa: uloga "pisanje" ili "administrator" i verzija točno za jedan veća od trenutne.
- Dodavanje, uklanjanje i promjena uloge: samo "administrator"; ne smije ostaviti sef bez administratora.
- Uklonjeni član organizacije odmah gubi pristup svim rutama.
- Svaka radnja ide u `dnevnik_pristupa`.

## Izvori
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
