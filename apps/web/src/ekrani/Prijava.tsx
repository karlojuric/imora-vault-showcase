// Prijava i registracija. Lozinka i Secret Key odlaze radniku; poslužitelj dobije samo izvedeni authKey (Teorija pogl. 24).
import { type FormEvent, useEffect, useState } from 'react';
import { imora } from '../veza';
import { Komplet } from './Komplet';

const NAJKRACA_LOZINKA = 12;

export function Prijava({ onPrijava }: { onPrijava: (email: string) => void }) {
  const [nacin, setNacin] = useState<'prijava' | 'registracija'>('prijava');
  const [email, setEmail] = useState('');
  const [lozinka, setLozinka] = useState('');
  const [ponovljena, setPonovljena] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [trebaSecretKey, setTrebaSecretKey] = useState(false);
  const [noviSecretKey, setNoviSecretKey] = useState<string>();
  const [greska, setGreska] = useState<string>();
  const [radi, setRadi] = useState(false);

  /**
   * Ima li ovaj preglednik Secret Key za upisani e-mail? Provjera ide pri svakoj promjeni e-maila,
   * ne tek kad korisnik izađe iz polja: preglednik koji sam popuni e-mail i lozinku ne izaziva izlazak
   * iz polja, pa je polje za Secret Key prije ostajalo skriveno ili se pojavljivalo bez reda (dnevnik
   * upotrebe, 6. 12.). `vazi` odbacuje odgovor za e-mail koji je u međuvremenu promijenjen.
   */
  useEffect(() => {
    const e = email.trim();
    if (nacin !== 'prijava' || !e.includes('@')) return setTrebaSecretKey(false);
    let vazi = true;
    const t = setTimeout(async () => {
      const ima = await imora.imaKljucUredaja(e);
      if (vazi) setTrebaSecretKey(!ima);
    }, 200);
    return () => {
      vazi = false;
      clearTimeout(t);
    };
  }, [email, nacin]);

  const posalji = async (ev: FormEvent) => {
    ev.preventDefault();
    setGreska(undefined);
    const e = email.trim();
    if (nacin === 'registracija') {
      if (lozinka.length < NAJKRACA_LOZINKA)
        return setGreska(`Lozinka mora imati barem ${NAJKRACA_LOZINKA} znakova.`);
      if (lozinka !== ponovljena) return setGreska('Lozinke se ne podudaraju.');
    }
    setRadi(true);
    try {
      if (nacin === 'registracija') setNoviSecretKey(await imora.registriraj(e, lozinka));
      else {
        // odluka se donosi sada, iz IndexedDB-a, a ne iz stanja ekrana koje je možda zastarjelo
        const naUredaju = await imora.imaKljucUredaja(e);
        if (!naUredaju && !secretKey.trim()) {
          setTrebaSecretKey(true);
          return setGreska('Ovaj preglednik nema tvoj Secret Key. Prepiši ga iz kompleta.');
        }
        onPrijava(await imora.prijavi(e, lozinka, naUredaju ? undefined : secretKey));
        // zamoli preglednik da ne briše podatke stranice (Secret Key u IndexedDB-u) kad mu treba mjesta
        navigator.storage?.persist?.().catch(() => {});
      }
    } catch (g) {
      // ista poruka za sve tri greške: ne otkrivamo što je točno krivo
      setGreska(
        (g as { status?: number }).status === 401
          ? 'Pogrešan e-mail, lozinka ili Secret Key.'
          : (g as Error).message,
      );
    } finally {
      setRadi(false);
    }
  };

  if (noviSecretKey)
    return (
      <Komplet
        email={email}
        secretKey={noviSecretKey}
        onNastavi={async () => onPrijava(await imora.prijavi(email.trim(), lozinka))}
      />
    );

  return (
    <main className="sredina">
      <form className="kartica prijava" onSubmit={posalji}>
        <h1>Imora Vault</h1>
        <p className="sitno">Tajne tima, šifrirane na tvom uređaju.</p>
        <div className="kartice">
          <button
            type="button"
            className={nacin === 'prijava' ? 'aktivna' : ''}
            onClick={() => setNacin('prijava')}
          >
            Prijava
          </button>
          <button
            type="button"
            className={nacin === 'registracija' ? 'aktivna' : ''}
            onClick={() => setNacin('registracija')}
          >
            Novi račun
          </button>
        </div>
        <label>
          E-mail
          <input
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Lozinka
          <input
            type="password"
            required
            autoComplete={nacin === 'prijava' ? 'current-password' : 'new-password'}
            value={lozinka}
            onChange={(e) => setLozinka(e.target.value)}
          />
        </label>
        {nacin === 'registracija' && (
          <label>
            Ponovi lozinku
            <input
              type="password"
              required
              autoComplete="new-password"
              value={ponovljena}
              onChange={(e) => setPonovljena(e.target.value)}
            />
          </label>
        )}
        {nacin === 'prijava' && trebaSecretKey && (
          <label>
            Secret Key{' '}
            <span className="sitno">
              (ovaj preglednik ga nema: novi uređaj, privatni prozor ili obrisani podaci; prepiši iz
              kompleta)
            </span>
            <input
              className="secret-key"
              required
              placeholder="IMORA-…"
              value={secretKey}
              onChange={(e) => setSecretKey(e.target.value)}
            />
          </label>
        )}
        {greska && <p className="greska">{greska}</p>}
        <button type="submit" className="glavni" disabled={radi}>
          {radi ? 'Izvodim ključeve…' : nacin === 'prijava' ? 'Prijavi se' : 'Napravi račun'}
        </button>
      </form>
    </main>
  );
}
