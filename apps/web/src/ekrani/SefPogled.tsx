// Otvoreni sef: unos, izmjena i brisanje tajni (FZ04). Promjene su lokalne dok korisnik ne spremi novu verziju.
import type { SadrzajSefa, Sef } from '@imora/klijent';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { type GreskaRadnika, imora } from '../veza';
import { Clanovi } from './Clanovi';
import { Dnevnik } from './Dnevnik';

type Stavka = SadrzajSefa['stavke'][number];
type Props = { sef: Sef | undefined; onPromjena: () => void; onObrisan: () => void };

const danas = () => new Date().toISOString().slice(0, 10);
const BRISANJE_MEDJUSPREMNIKA_MS = 30_000;

export function SefPogled({ sef, onPromjena, onObrisan }: Props) {
  const [stavke, setStavke] = useState<Stavka[]>([]);
  const [verzija, setVerzija] = useState(0);
  const [promijenjeno, setPromijenjeno] = useState(false);
  const [uredjuje, setUredjuje] = useState<number | 'nova'>();
  const [vidljive, setVidljive] = useState<Set<number>>(new Set());
  const [greska, setGreska] = useState<string>();
  const [sukob, setSukob] = useState(false);
  const [radi, setRadi] = useState(false);

  const smijePisati = sef?.uloga === 'administrator' || sef?.uloga === 'pisanje';
  const administrator = sef?.uloga === 'administrator';
  const sefId = sef?.id;

  const ucitaj = useCallback(async () => {
    if (!sefId) return;
    const o = await imora.otvoriSef(sefId); // radnik dohvati paket i dešifrira ga
    setStavke(o.sadrzaj.stavke);
    setVerzija(o.verzija);
    setPromijenjeno(false);
    setSukob(false);
    setVidljive(new Set());
  }, [sefId]);

  useEffect(() => {
    ucitaj().catch((g) => {
      // 404: sef je obrisan ili više nismo u njemu (opoziv): makni ga s popisa
      if ((g as GreskaRadnika).status === 404) onObrisan();
      else setGreska((g as Error).message);
    });
  }, [ucitaj, onObrisan]);

  // upozori prije zatvaranja kartice ako ima nespremljenih promjena
  useEffect(() => {
    if (!promijenjeno) return;
    const upozori = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', upozori);
    return () => window.removeEventListener('beforeunload', upozori);
  }, [promijenjeno]);

  if (!sef) return null;

  const spremi = async () => {
    setRadi(true);
    setGreska(undefined);
    try {
      setVerzija(await imora.spremiSef(sef.id, { stavke }, verzija)); // šifrira se u radniku, s verzijom n+1 u AD-u
      setPromijenjeno(false);
      onPromjena();
    } catch (g) {
      if ((g as GreskaRadnika).sukob) setSukob(true);
      else setGreska((g as Error).message);
    } finally {
      setRadi(false);
    }
  };

  const promijeni = (nove: Stavka[]) => {
    setStavke(nove);
    setPromijenjeno(true);
  };

  const kopiraj = async (vrijednost: string) => {
    await navigator.clipboard.writeText(vrijednost);
    // tajna ne smije zauvijek ostati u međuspremniku
    setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), BRISANJE_MEDJUSPREMNIKA_MS);
  };

  const prikazi = (i: number) =>
    setVidljive((v) => {
      const n = new Set(v);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });

  return (
    <section>
      <div className="naslov-sefa">
        <h1>{sef.naziv}</h1>
        <span className="oznaka">{sef.uloga}</span>
        <span className="sitno">verzija {verzija}</span>
        <span className="razmak" />
        {administrator && (
          <>
            <button
              type="button"
              className="tihi"
              onClick={async () => {
                const naziv = prompt('Novi naziv sefa', sef.naziv ?? '');
                if (naziv?.trim()) {
                  await imora.preimenujSef(sef.id, naziv.trim());
                  onPromjena();
                }
              }}
            >
              Preimenuj
            </button>
            <button
              type="button"
              className="opasno"
              onClick={async () => {
                if (
                  confirm(`Obrisati sef "${sef.naziv}" sa svim tajnama? Ovo se ne može poništiti.`)
                ) {
                  await imora.obrisiSef(sef.id);
                  onObrisan();
                }
              }}
            >
              Obriši sef
            </button>
          </>
        )}
      </div>

      {sukob && (
        <p className="greska">
          Netko je u međuvremenu spremio noviju verziju sefa, pa tvoje promjene nisu spremljene.{' '}
          <button type="button" onClick={() => ucitaj()}>
            Učitaj najnoviju (tvoje promjene se odbacuju)
          </button>
        </p>
      )}
      {greska && <p className="greska">{greska}</p>}

      <table className="tablica">
        <thead>
          <tr>
            <th>Naziv</th>
            <th>Vrijednost</th>
            <th>Izmijenjeno</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {stavke.map((s, i) =>
            uredjuje === i ? (
              <UrediStavku
                key={s.naziv}
                pocetna={s}
                onSpremi={(nova) => {
                  promijeni(stavke.map((x, j) => (j === i ? nova : x)));
                  setUredjuje(undefined);
                }}
                onOdustani={() => setUredjuje(undefined)}
              />
            ) : (
              <tr key={s.naziv}>
                <td className="mono">{s.naziv}</td>
                <td className="mono">{vidljive.has(i) ? s.vrijednost : '••••••••••••'}</td>
                <td className="sitno">{s.izmijenjeno}</td>
                <td className="radnje">
                  <button type="button" className="tihi" onClick={() => prikazi(i)}>
                    {vidljive.has(i) ? 'Sakrij' : 'Prikaži'}
                  </button>
                  <button
                    type="button"
                    className="tihi"
                    onClick={() => kopiraj(s.vrijednost)}
                    title="Briše se iz međuspremnika nakon 30 s"
                  >
                    Kopiraj
                  </button>
                  {smijePisati && (
                    <>
                      <button type="button" className="tihi" onClick={() => setUredjuje(i)}>
                        Uredi
                      </button>
                      <button
                        type="button"
                        className="tihi opasno"
                        onClick={() =>
                          confirm(`Obrisati ${s.naziv}?`) &&
                          promijeni(stavke.filter((_, j) => j !== i))
                        }
                      >
                        Obriši
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ),
          )}
          {uredjuje === 'nova' && (
            <UrediStavku
              onSpremi={(nova) => {
                promijeni([...stavke, nova]);
                setUredjuje(undefined);
              }}
              onOdustani={() => setUredjuje(undefined)}
            />
          )}
          {stavke.length === 0 && uredjuje !== 'nova' && (
            <tr>
              <td colSpan={4} className="prazno">
                Sef je prazan.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {smijePisati && (
        <div className="red">
          <button
            type="button"
            className="tihi"
            disabled={uredjuje !== undefined}
            onClick={() => setUredjuje('nova')}
          >
            + Nova tajna
          </button>
          <span className="razmak" />
          {promijenjeno && <span className="sitno">Nespremljene promjene</span>}
          <button
            type="button"
            className="tihi"
            disabled={!promijenjeno || radi}
            onClick={() => ucitaj()}
          >
            Odbaci
          </button>
          <button
            type="button"
            className="glavni"
            disabled={!promijenjeno || radi}
            onClick={spremi}
          >
            {radi ? 'Šifriram…' : `Spremi (verzija ${verzija + 1})`}
          </button>
        </div>
      )}
      <Clanovi
        sef={sef}
        onPromjena={() => {
          onPromjena();
          ucitaj();
        }}
      />
      {administrator && (
        // otvara se na klik: dnevnik se ne učitava dok ga nitko ne treba
        <details className="dnevnik-sefa">
          <summary>Dnevnik sefa</summary>
          <Dnevnik stupacSef={false} ucitaj={(f) => imora.dnevnikSefa(sef.id, f)} />
        </details>
      )}
    </section>
  );
}

type UrediProps = { pocetna?: Stavka; onSpremi: (s: Stavka) => void; onOdustani: () => void };

function UrediStavku({ pocetna, onSpremi, onOdustani }: UrediProps) {
  const [naziv, setNaziv] = useState(pocetna?.naziv ?? '');
  const [vrijednost, setVrijednost] = useState(pocetna?.vrijednost ?? '');
  // skriveno dok se ne zatraži (netko može gledati ekran), ali da se može provjeriti što je upisano
  const [vidljivo, setVidljivo] = useState(false);
  const spremi = (e: FormEvent) => {
    e.preventDefault();
    onSpremi({ naziv: naziv.trim(), vrijednost, izmijenjeno: danas() });
  };
  return (
    <tr className="uredjivanje">
      <td colSpan={4}>
        <form className="red" onSubmit={spremi}>
          <input
            // biome-ignore lint/a11y/noAutofocus: polje se otvara na klik, fokus je očekivan
            autoFocus
            required
            className="mono"
            placeholder="DATABASE_URL"
            value={naziv}
            onChange={(e) => setNaziv(e.target.value)}
          />
          <input
            required
            className="mono siroko"
            type={vidljivo ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false} // provjera pravopisa u pregledniku može tekst poslati vanjskoj usluzi
            placeholder="vrijednost"
            value={vrijednost}
            onChange={(e) => setVrijednost(e.target.value)}
          />
          <button
            type="button"
            className="tihi"
            aria-pressed={vidljivo}
            onClick={() => setVidljivo((v) => !v)}
          >
            {vidljivo ? 'Sakrij' : 'Prikaži'}
          </button>
          <button type="submit">U redu</button>
          <button type="button" className="tihi" onClick={onOdustani}>
            Odustani
          </button>
        </form>
      </td>
    </tr>
  );
}
