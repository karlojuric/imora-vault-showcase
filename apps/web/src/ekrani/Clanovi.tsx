// Članovi sefa: dodavanje uz provjeru ključa, promjena uloge i opoziv (FZ05, FZ06; ADR-0002, dokument 3).
import type { ClanSefa, Osoba, Sef, UlogaSefa } from '@imora/klijent';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { type GreskaRadnika, imora } from '../veza';
import { ProvjeraKljuca } from './ProvjeraKljuca';

const ULOGE: UlogaSefa[] = ['administrator', 'pisanje', 'citanje'];

type Props = { sef: Sef; onPromjena: () => void };

export function Clanovi({ sef, onPromjena }: Props) {
  const [clanovi, setClanovi] = useState<ClanSefa[]>([]);
  const [email, setEmail] = useState('');
  const [uloga, setUloga] = useState<UlogaSefa>('citanje');
  const [zaUkloniti, setZaUkloniti] = useState<Set<string>>(new Set());
  const [provjera, setProvjera] = useState<{ osoba: Osoba; nastavak: () => Promise<void> }>();
  const [greska, setGreska] = useState<string>();
  const [poruka, setPoruka] = useState<string>();
  const administrator = sef.uloga === 'administrator';

  const ucitaj = useCallback(async () => {
    const c = await imora.clanoviSefa(sef.id);
    setClanovi(c);
    // tko više nije u organizaciji, odmah je označen za opoziv
    setZaUkloniti(new Set(c.filter((x) => !x.uOrganizaciji).map((x) => x.userId)));
  }, [sef.id]);

  useEffect(() => {
    ucitaj().catch((g) => setGreska((g as Error).message));
  }, [ucitaj]);

  /** Izvede radnju; ako traži provjeren ključ, prvo pokaže sigurnosni broj, pa nakon potvrde pokuša ponovno. */
  const sProvjerom = async (radnja: () => Promise<void>) => {
    setGreska(undefined);
    try {
      await radnja();
    } catch (g) {
      const osoba = (g as GreskaRadnika).osoba;
      if (osoba) setProvjera({ osoba, nastavak: radnja });
      else setGreska((g as Error).message);
    }
  };

  const dodaj = (e: FormEvent) => {
    e.preventDefault();
    sProvjerom(async () => {
      const o = await imora.osoba({ email: email.trim() });
      if (o.stanje !== 'provjeren') {
        setProvjera({ osoba: o, nastavak: () => dodajProvjerenog(o.userId) });
        return;
      }
      await dodajProvjerenog(o.userId);
    });
  };

  const dodajProvjerenog = async (userId: string) => {
    await imora.dodajUSef(sef.id, userId, uloga);
    setEmail('');
    setPoruka('Član je dodan. Ključ sefa zaključan je njegovim provjerenim ključem.');
    await ucitaj();
  };

  const opozovi = () =>
    sProvjerom(async () => {
      const imena = clanovi.filter((c) => zaUkloniti.has(c.userId)).map((c) => c.email);
      if (
        !confirm(
          `Ukloniti ${imena.join(', ')} i promijeniti ključ sefa?\n\nSvi ostali dobit će novi ključ. ` +
            'Tajne koje su uklonjeni već vidjeli promijeni i kod pružatelja (npr. novi API ključ).',
        )
      )
        return;
      await imora.opozovi(sef.id, [...zaUkloniti]);
      setPoruka(
        'Opoziv proveden: novi ključ sefa, nova verzija. Promijeni tajne koje su uklonjeni vidjeli.',
      );
      await ucitaj();
      onPromjena();
    });

  const oznaci = (userId: string) =>
    setZaUkloniti((s) => {
      const n = new Set(s);
      if (n.has(userId)) n.delete(userId);
      else n.add(userId);
      return n;
    });

  const vaniOrganizacije = clanovi.filter((c) => !c.uOrganizaciji);

  return (
    <section className="clanovi">
      <h2>Članovi sefa</h2>
      {administrator && vaniOrganizacije.length > 0 && (
        <p className="greska">
          {vaniOrganizacije.map((c) => c.email).join(', ')} više nije u organizaciji, ali stari
          ključ sefa još zna. Provedi opoziv (označeni su dolje).
        </p>
      )}
      {poruka && <p className="obavijest">{poruka}</p>}
      {greska && <p className="greska">{greska}</p>}

      <table className="tablica">
        <tbody>
          {clanovi.map((c) => (
            <tr key={c.userId}>
              <td>
                {c.email} {c.ja && <span className="sitno">(ti)</span>}
                {!c.uOrganizaciji && <span className="oznaka upozorenje">izvan organizacije</span>}
              </td>
              <td>
                {administrator && !c.ja ? (
                  <select
                    value={c.uloga}
                    onChange={(e) =>
                      sProvjerom(async () => {
                        await imora.promijeniUlogu(sef.id, c.userId, e.target.value as UlogaSefa);
                        await ucitaj();
                      })
                    }
                  >
                    {ULOGE.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                ) : (
                  <span className="oznaka">{c.uloga}</span>
                )}
              </td>
              <td className="radnje">
                {administrator && !c.ja && (
                  <label className="kvacica">
                    <input
                      type="checkbox"
                      checked={zaUkloniti.has(c.userId)}
                      onChange={() => oznaci(c.userId)}
                    />
                    ukloni
                  </label>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {administrator && (
        <div className="red">
          <form className="red tijesno" onSubmit={dodaj}>
            <input
              type="email"
              required
              placeholder="e-mail člana organizacije"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <select value={uloga} onChange={(e) => setUloga(e.target.value as UlogaSefa)}>
              {ULOGE.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
            <button type="submit">Dodaj u sef</button>
          </form>
          <span className="razmak" />
          <button
            type="button"
            className="opasno"
            disabled={zaUkloniti.size === 0}
            onClick={opozovi}
          >
            Ukloni označene i promijeni ključ
          </button>
        </div>
      )}

      {provjera && (
        <ProvjeraKljuca
          osoba={provjera.osoba}
          onOdustani={() => setProvjera(undefined)}
          onPotvrdi={async () => {
            const { osoba, nastavak } = provjera;
            setProvjera(undefined);
            await imora.potvrdiOsobu(osoba.userId);
            await sProvjerom(nastavak);
          }}
        />
      )}
    </section>
  );
}
