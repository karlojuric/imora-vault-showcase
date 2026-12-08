# Zapisi arhitekturnih odluka (ADR)

Svaka važna odluka u dizajnu Imora Vaulta ima kratak zapis: kontekst, odluka, razmotrene opcije i posljedice. Iz ovih zapisa nastaje poglavlje o dizajnu u diplomskom radu.

Pravilo: ako se odluka ne može objasniti u tri rečenice, nije gotova.

| Broj | Odluka | Status |
|---|---|---|
| [0001](0001-secret-key.md) | Ključevi se izvode iz lozinke i Secret Keya (2SKD) | Prihvaćeno |
| [0002](0002-provjera-javnih-kljuceva.md) | Provjera javnih ključeva (sigurnosni broj) i autentificirano dijeljenje ključa sefa | Prihvaćeno |
| [0003](0003-sef-kao-jedan-sifrat.md) | Sef se šifrira kao jedan objekt, uz associated data | Prihvaćeno |
| [0004](0004-fiksni-kdf-i-jedna-shema.md) | Parametri Argon2id zapisani u klijentu i jedna shema šifriranja | Prihvaćeno |
| [0005](0005-qstorage-preko-posluzitelja.md) | Pristup QStorageu preko poslužitelja, bez presigned URL-a | Prihvaćeno |
| [0006](0006-minimalni-metapodaci.md) | Minimalni metapodaci (šifrirani nazivi, nasumična imena, padding) | Prihvaćeno |
| [0007](0007-oporavak-racuna.md) | Oporavak preko drugog administratora, bez escrowa | Prihvaćeno |
| [0008](0008-cli-primarni-klijent.md) | CLI kao primarni klijent, web za upravljanje | Prihvaćeno |
| [0009](0009-servisni-tokeni.md) | Servisni tokeni za strojeve (radnik, CI) | Prihvaćeno |

Novi zapis: kopirati [predložak](0000-predlozak.md) i dati mu sljedeći broj.

**Statusi:** Planirano → Predloženo → Prihvaćeno. Prihvaćena odluka se ne briše; ako se promijeni, novi zapis je zamjenjuje i oba se međusobno povežu.
