// Dnevnik pristupa (FZ09): tko je što napravio i kada. Za organizaciju (vlasnik) i za jedan sef (administrator).
import type { FiltarDnevnika, Radnja, UpisDnevnika } from '@imora/klijent';
import { useCallback, useEffect, useState } from 'react';

const OPIS: Record<Radnja, string> = {
  prijava: 'prijava',
  citanje_sefa: 'pročitao/la sef',
  izmjena_sefa: 'izmijenio/la sef',
  izrada_sefa: 'napravio/la sef',
  brisanje_sefa: 'obrisao/la sef',
  preimenovanje_sefa: 'preimenovao/la sef',
  dodavanje_clana: 'dodao/la u sef',
  promjena_uloge: 'promijenio/la ulogu',
  opoziv_clana: 'opozvao/la iz sefa',
  dodavanje_u_organizaciju: 'dodao/la u organizaciju',
  uklanjanje_iz_organizacije: 'uklonio/la iz organizacije',
  citanje_tokenom: 'pročitao sef (servisni token)',
  izrada_tokena: 'napravio/la servisni token',
  opoziv_tokena: 'opozvao/la servisni token',
};

/** naziv tokena ili kratki ID ako je token u međuvremenu obrisan */
const nazivTokena = (t: NonNullable<UpisDnevnika['token']>) =>
  t.naziv ?? `${t.id.slice(0, 8)} (obrisan)`;

const KOLIKO = 50;
const vrijeme = (iso: string) =>
  new Date(iso).toLocaleString('hr-HR', { dateStyle: 'short', timeStyle: 'short' });

type Props = {
  /** bez naslova kad je dnevnik u sklopivom odjeljku koji već ima natpis */
  naslov?: string;
  ucitaj: (f: FiltarDnevnika) => Promise<UpisDnevnika[]>;
  /** u dnevniku jednog sefa stupac Sef ne treba */
  stupacSef?: boolean;
};

export function Dnevnik({ naslov, ucitaj, stupacSef = true }: Props) {
  const [upisi, setUpisi] = useState<UpisDnevnika[]>([]);
  const [od, setOd] = useState('');
  const [doDana, setDoDana] = useState('');
  const [jos, setJos] = useState(false);
  const [greska, setGreska] = useState<string>();

  /** prije = undefined: prva stranica; inače nastavak od zadnjeg prikazanog upisa */
  const dohvati = useCallback(
    async (prije?: number) => {
      try {
        const novi = await ucitaj({ od, do: doDana, prije, koliko: KOLIKO });
        setUpisi((s) => (prije ? [...s, ...novi] : novi));
        setJos(novi.length === KOLIKO);
        setGreska(undefined);
      } catch (g) {
        setGreska((g as Error).message);
      }
    },
    [ucitaj, od, doDana],
  );

  useEffect(() => {
    dohvati();
  }, [dohvati]);

  return (
    <section className="dnevnik">
      <div className="red">
        {naslov && <h2>{naslov}</h2>}
        <span className="razmak" />
        <label className="sitno">
          od <input type="date" value={od} onChange={(e) => setOd(e.target.value)} />
        </label>
        <label className="sitno">
          do <input type="date" value={doDana} onChange={(e) => setDoDana(e.target.value)} />
        </label>
      </div>
      <p className="sitno">
        Dnevnik bilježi da je netko pročitao ili promijenio sef, ali ne i što je u njemu: to ni
        poslužitelj ne zna.
      </p>
      {greska && <p className="greska">{greska}</p>}
      <table className="tablica">
        <thead>
          <tr>
            <th>Vrijeme</th>
            <th>Tko</th>
            <th>Radnja</th>
            {stupacSef && <th>Sef</th>}
            <th>Na koga</th>
          </tr>
        </thead>
        <tbody>
          {upisi.length === 0 && (
            <tr>
              <td colSpan={5} className="prazno">
                Nema upisa.
              </td>
            </tr>
          )}
          {upisi.map((u) => (
            <tr key={u.id}>
              <td className="sitno">{vrijeme(u.vrijeme)}</td>
              {/* stroj nije osoba: umjesto administratora koji je napravio token piše naziv tokena */}
              <td title={u.token ? `token je napravio/la ${u.tko}` : undefined}>
                {u.radnja === 'citanje_tokenom' && u.token ? `🤖 ${nazivTokena(u.token)}` : u.tko}
              </td>
              <td>
                {OPIS[u.radnja]}
                {u.verzija !== null && <span className="sitno"> · v{u.verzija}</span>}
              </td>
              {stupacSef && (
                <td>
                  {u.sef &&
                    (u.sef.naziv ?? (
                      // ne možemo ga otvoriti (nismo članovi) ili je obrisan: kratki ID umjesto naziva
                      <span className="sitno" title={u.sef.id}>
                        🔒 {u.sef.id.slice(0, 8)}
                      </span>
                    ))}
                </td>
              )}
              <td>
                {u.cilj ??
                  (u.token && u.radnja !== 'citanje_tokenom' ? `🤖 ${nazivTokena(u.token)}` : null)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {jos && (
        <button type="button" className="tihi" onClick={() => dohvati(upisi.at(-1)?.id)}>
          Učitaj starije
        </button>
      )}
    </section>
  );
}
