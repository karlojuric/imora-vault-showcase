# 5. Model prijetnji (STRIDE)

Ovaj dokument zatvara dizajn: za svaku prijetnju navodi zaštitu i dokument ili ADR u kojem je opisana, ili priznaje da zaštite nema. Metoda slijedi Shostackova četiri pitanja (Shostack, 2014):
1. na čemu radimo;
2. što može poći po zlu (STRIDE);
3. što ćemo s tim napraviti;
4. jesmo li to dobro napravili.

Na kraju je provjera dizajna prema svih 25 napada iz rada Scarlata i sur. (2026).

## 1. Na čemu radimo

### Dijagram toka podataka
```mermaid
flowchart LR
  subgraph U["Uređaj korisnika (pouzdano)"]
    CLI["CLI / web klijent<br/>lozinka, Secret Key,<br/>ključevi u memoriji"]
    LOK["~/.imora<br/>Secret Key, provjereni ključevi"]
  end
  subgraph P["Imora poslužitelj (nepouzdano)"]
    API["API (Fastify)"]
    DB[("PostgreSQL<br/>metapodaci, šifrati ključeva")]
  end
  subgraph Q["Quilibrium (nepouzdano)"]
    QS["QStorage<br/>šifrirani sefovi"]
  end
  CLI <--> LOK
  CLI -- "HTTPS: authKey, šifrati" --> API
  API --> DB
  API -- "S3, potpis u zaglavlju" --> QS
```
**Granica povjerenja 1** je između uređaja i interneta, a **granica 2** između našeg poslužitelja i Quilibriuma. Sve desno od granice 1 smatra se nepouzdanim za povjerljivost.

### Imovina
| Imovina | Gdje je čitljiva | Vrijednost |
|---|---|---|
| vrijednosti i nazivi tajni | samo u memoriji klijenta | najviša |
| ključ sefa, privatni ključ, masterKey | samo u memoriji klijenta | najviša |
| lozinka, Secret Key | korisnik; Secret Key i na uređaju | najviša |
| pristupni ključevi za QStorage | poslužitelj | srednja (šifrati, ne sadržaj) |
| metapodaci (tko, gdje, kada) | poslužitelj | niža, svjesno čitljivo (ADR-0006) |

### Napadači
| Oznaka | Napadač | Što može |
|---|---|---|
| N1 | vanjski napadač | šalje zahtjeve API-ju, krade lozinke (phishing) |
| N2 | kradljivac baze | ima kopiju baze i bucketa (kao LastPass 2022.) |
| N3 | **zlonamjeran poslužitelj** (hakiran, nepošten operater, Quilibrium) | čita, mijenja, briše i podmeće sve što prolazi kroz poslužitelj i pohranu; šalje klijentima što želi |
| N4 | bivši član | zna sve što je vidio, uključujući stari ključ sefa |
| N5 | pravni zahtjev (CLOUD Act, sud) | dobiva sve što operater ima, isto kao N2 |

**Glavni model je N3.** Ako dizajn izdrži zlonamjeran poslužitelj, izdržava i N1, N2 i N5.

### Pretpostavke
1. Uređaj korisnika nije ugrožen (nema zloćudnog softvera).
2. libsodium je ispravno implementiran.
3. Korisnik ne dijeli lozinku i Secret Key.
4. Korisnici usporede sigurnosni broj pri dodavanju člana.
5. CLI je instaliran iz ispravnog izvora (npm paket nije kompromitiran).

TLS se koristi, ali se na njega ne oslanjamo za povjerljivost tajni.

## 2. i 3. Prijetnje i zaštite

Status: ✅ riješeno dizajnom · ⚠️ djelomično ili poznato ograničenje · ❌ izvan opsega

### S: lažno predstavljanje
| ID | Prijetnja | Zaštita | Status |
|---|---|---|---|
| S1 | N1 ukrade lozinku (phishing) i prijavi se | treba i Secret Key s uređaja (ADR-0001) | ✅ |
| S2 | N3 podmetne svoj javni ključ kao Markov | sigurnosni broj, zapamćeni ključevi (ADR-0002) | ✅ uz pretpostavku 4 |
| S3 | N3 pošalje Marku ključ sefa koji je sam napravio (podmetanje sefa) | `crypto_box` od provjerenog pošiljatelja umjesto sealed boxa (ADR-0002) | ✅ |
| S4 | N3 podmetne korisniku tuđi zaključani privatni ključ ili javni ključ | privatni ključ je šifriran masterKeyem s AD-om `imora:v1\|privkey\|<userId>`; klijent provjerava `scalarmult_base(privatni) == javni` (ADR-0002) | ✅ |
| S5 | krađa tokena sesije | JWT od 1 sata, token u OS keychainu; token daje samo šifrate | ✅ |

### T: neovlaštena izmjena
| ID | Prijetnja | Zaštita | Status |
|---|---|---|---|
| T1 | izmjena bajta u šifratu | Poly1305 (XChaCha20-Poly1305) | ✅ |
| T2 | podmetanje starije verzije sefa | verzija u AD-u; klijent pamti najvišu viđenu verziju i odbija manju (ADR-0003): CLI trajno u `~/.imora/verzije-sefova.json`, web samo dok traje sesija; test napada `packages/klijent/test/vracanje.test.ts` | ⚠️ član koji novu verziju još nije vidio ne može otkriti da mu je uskraćena; web kod ionako dolazi s poslužitelja (I4) |
| T3 | zamjena šifrata između sefova ili naziva sefova | ID sefa u AD-u sadržaja i naziva (ADR-0003, ADR-0006) | ✅ |
| T4 | poslužitelj spusti parametre Argon2id ili natjera stariju shemu | parametri i shema zapisani u klijentu; nepoznata verzija formata je greška (ADR-0004) | ✅ |
| T5 | član s ulogom čitanja uz pomoć N3 spremi izmjenu | provjera uloge na poslužitelju | ⚠️ ograničenje; budući rad: potpisane verzije (dokument 3) |

### R: poricanje
| ID | Prijetnja | Zaštita | Status |
|---|---|---|---|
| R1 | član poriče izmjenu ili čitanje | `dnevnik_pristupa` na poslužitelju | ⚠️ dnevnik vodi poslužitelj, pa ga N3 može krivotvoriti; budući rad: potpisani upisi |

### I: otkrivanje podataka
| ID | Prijetnja | Zaštita | Status |
|---|---|---|---|
| I1 | N3 dođe do ključeva preko oporavka računa (*key escrow*) | nema escrowa; oporavak preko drugog administratora (ADR-0007) | ✅ |
| I2 | N2 ili N5 offline pogađa lozinke iz ukradene baze | Argon2id + Secret Key u izvođenju oba ključa (ADR-0001) | ✅ |
| I3 | metapodaci (tko, gdje, kada, koliko) | šifrirani nazivi sefova, nasumična imena objekata, padding na 1 KiB, bez IP adresa (ADR-0006) | ⚠️ e-mailovi, nazivi projekata i članstva ostaju čitljivi |
| I4 | N3 pošalje zloćudni JavaScript web klijentu | CLI je primarni klijent; za web CSP, SRI, Web Worker (ADR-0008) | ⚠️ za web se ne može potpuno riješiti |
| I5 | N4 i dalje zna tajne nakon odlaska | opoziv: novi ključ sefa, ponovno šifriranje (dokument 3) | ⚠️ već viđene tajne treba promijeniti kod izvornog pružatelja |
| I6 | tajne ostanu na disku, u logovima ili povijesti terminala | `run` bez datoteke `.env`, tijela zahtjeva se ne logiraju, `sodium.memzero` | ✅ |
| I7 | otkrivanje ima li netko račun | lažna, ali stalna sol (dokument 4) | ✅ |
| I8 | klijent otkrije sadržaj sefa vanjskim zahtjevom (npr. dohvat ikone za URL, napadi BW06 i LP03) | klijent nikad ne šalje mrežne zahtjeve na temelju sadržaja sefa | ✅ pravilo za implementaciju |

### D: uskraćivanje usluge
| ID | Prijetnja | Zaštita | Status |
|---|---|---|---|
| D1 | N3 ne isporuči šifrat ili je QStorage nedostupan | jedno sučelje za pohranu (ADR-0005) | ⚠️ budući rad: rezervna pohrana, lokalna predmemorija šifrata |
| D2 | N3 obriše sef | nema zaštite na strani poslužitelja | ⚠️ budući rad: šifrirani izvoz sefa |
| D3 | pogađanje lozinke preko API-ja | ograničenje broja zahtjeva + Argon2id; bez Secret Keya prijava ionako ne uspijeva | ✅ |

### E: povećanje ovlasti
| ID | Prijetnja | Zaštita | Status |
|---|---|---|---|
| E1 | član bez ovlasti zove administratorske rute | provjera uloge za svaki zahtjev (dokument 3 i 4) | ✅ (N1); ⚠️ N3 ih može zaobići, ali time ne dobiva tajne |
| E2 | poslužitelj doda sebe ili nekog drugog u sef | ne može: ključ sefa zaključava samo postojeći administrator na svom uređaju | ✅ |
| E3 | vlasnik organizacije uđe u sef u kojem nije član | isto kao E2 | ✅ |

## 4. Provjera: napadi iz rada Scarlata i sur. (2026)
Objavljena verzija rada opisuje 25 napada zlonamjernog poslužitelja na Bitwarden (BW), LastPass (LP) i Dashlane (DL), u četiri skupine. Autori kao lijekove predlažu autentificirano šifriranje (AE), odvajanje ključeva (KS), autentifikaciju nešifriranih podataka (AD), autentifikaciju javnih ključeva (PKA) i autentifikaciju pošiljatelja šifrata (SC). Za svaki napad provjereno je postoji li u Imori isti mehanizam.

### Pohrana ključeva za oporavak (*key escrow*)
| Napad | Bit napada | Imora | Zašto |
|---|---|---|---|
| BW01 Malicious Auto-Enrolment | poslužitelj upiše korisnika u oporavak s javnim ključem koji sam bira | ✅ ne primjenjuje se | nema escrowa (ADR-0007) |
| BW02 Malicious Key Rotation | podmetanje ključa pri rotaciji; šifrat javnim ključem može napraviti bilo tko | ✅ | nema escrowa; ključ sefa dolazi samo od provjerenog pošiljatelja (ADR-0002) |
| BW03 Malicious KC Conversion | podmetanje pri prelasku na *Key Connector* | ✅ ne primjenjuje se | nema Key Connectora ni SSO-a |
| LP01 Malicious Password Reset | reset lozinke preko administratorskog ključa koji isporučuje poslužitelj | ✅ ne primjenjuje se | nema administratorskog reseta (ADR-0007) |

### Šifriranje sefa
| Napad | Bit napada | Imora | Zašto |
|---|---|---|---|
| BW04, LP06 Unprotected Item Metadata | metapodaci stavki nisu zaštićeni | ✅ | cijeli sadržaj je jedan AEAD šifrat (ADR-0003) |
| BW05, LP02 Item Field Swapping | zamjena šifrata između polja i stavki | ✅ | nema zasebno šifriranih polja; ID sefa i verzija u AD-u |
| BW06, LP03 Icon URL Item Decryption | klijent dohvaća ikonu za "URL" koji je zapravo podmetnuti šifrat lozinke | ✅ | nema zasebnih polja ni dohvata ikona (prijetnja I8) |
| BW07, LP04 Remove KDF Iterations | poslužitelj spusti broj iteracija KDF-a | ✅ | parametri zapisani u klijentu (ADR-0004) |
| LP05 Malleable Vault | šifriranje bez integriteta | ✅ | XChaCha20-Poly1305 |
| DL01 Transaction Replay | ponovno slanje starih transakcija | ⚠️ djelomično | verzija u AD-u, klijent odbija nižu verziju; uskraćivanje nove verzije uređaju koji je nije vidio ostaje moguće (T2) |

### Dijeljenje
| Napad | Bit napada | Imora | Zašto |
|---|---|---|---|
| BW08 Organisation Injection | poslužitelj doda korisnika u organizaciju koju sam kontrolira | ✅ | članstvo u organizaciji ne nosi ključeve; ključ sefa se prihvaća samo od provjerenog pošiljatelja (ADR-0002) |
| BW09 Organisation Overwrite | zamjena ključa organizacije | ✅ | isto kao BW08 |
| LP07, DL02 Sharing Key Overwrite | podmetanje javnog ključa pri dijeljenju | ✅ uz pretpostavku 4 | sigurnosni broj i zapamćeni ključevi (ADR-0002) |

### Kompatibilnost unatrag
| Napad | Bit napada | Imora | Zašto |
|---|---|---|---|
| BW10 Disable Per-Item Keys | poslužitelj isključi noviju hijerarhiju ključeva | ✅ | jedna shema; nepoznata verzija formata je greška (ADR-0004) |
| BW11, BW12, DL03–DL06 | napadi preko podrške za AES-CBC (prepisivanje ključa, *downgrade*, *padding oracle*, Lucky 64) | ✅ ne primjenjuje se | nema CBC-a ni starih shema; samo XChaCha20-Poly1305 |

**Rezultat:** 24 od 25 napada ne primjenjuje se na dizajn Imore ili ga dizajn sprječava. DL01 je djelomično pokriven, a preostali dio je poznato ograničenje T2.

**Napomena o ADR-0003:** autori navode da je jedan AEAD šifrat za cijeli sef neprikladan za velike količine podataka i predlažu odvajanje ključeva po stavci. Sefovi s tajnama za aplikacije imaju nekoliko kilobajta, pa jedan šifrat ovdje nije problem. Odvajanje ključeva po stavci je mogući budući rad za veće sefove.

**Proširena verzija rada** (Cryptology ePrint Archive, 2026/058) analizira i 1Password sa šest dodatnih napada. Ovdje nije obrađena jer nije dio objavljene verzije.

## Poznata ograničenja (za rad)
1. **T2 / DL01:** član koji novu verziju sefa nije vidio ne može otkriti da mu je poslužitelj uskraćuje.
2. **T5 i R1:** ovlasti pisanja i dnevnik provodi poslužitelj. Budući rad: potpisane verzije i potpisani upisi.
3. **I3:** e-mailovi, nazivi organizacija i projekata te članstva su čitljivi.
4. **I4:** web klijent ovisi o kodu koji isporučuje poslužitelj.
5. **D1 i D2:** poslužitelj može uskratiti ili obrisati podatke.
6. **Pretpostavka 4:** zaštita od podmetanja ključa ovisi o tome hoće li korisnici usporediti sigurnosni broj.
7. **Servisni tokeni (ADR-0009):** opoziv tokena ne mijenja ključ sefa (nakon curenja treba i opoziv u sefu), a stroj bez pamćenja ne otkriva vraćanje na stariju verziju (T2).

## Što ovaj model ne pokriva
- **Ugrožen uređaj korisnika** (pretpostavka 1).
- **Privatnost obrazaca korištenja** (tko s kim surađuje): za to postoji metoda LINDDUN.
- **Formalni dokaz sigurnosti:** ovo je strukturirana analiza, a ne formalni model.

## Izvori
- Scarlata, M., Torrisi, G., Backendal, M. i Paterson, K. G. (2026). Zero knowledge (about) encryption: A comparative security analysis of three cloud-based password managers. U *Proceedings of the 35th USENIX Security Symposium* (str. 4267–4286). USENIX Association. Preuzeto 04.12.2026. s https://www.usenix.org/system/files/usenixsecurity26-scarlata.pdf
- Shostack, A. (2014). *Threat modeling: Designing for security*. Wiley.
- Mohan, G. i Gumbley, J. (2025, 20. svibnja). *Threat modeling guide for software teams*. martinfowler.com. Preuzeto 04.12.2026. s https://martinfowler.com/articles/agile-threat-modelling.html
