// Glavni ekran: lijevo organizacija, projekt i sefovi, desno otvoreni sef.
import type { ClanOrganizacije, Organizacija, Osoba, Projekt, Sef } from '@imora/klijent';
import { useCallback, useEffect, useState } from 'react';
import { imora } from '../veza';
import { BrziUnos } from './BrziUnos';
import { Dnevnik } from './Dnevnik';
import { Komplet } from './Komplet';
import { ProvjeraKljuca } from './ProvjeraKljuca';
import { SefPogled } from './SefPogled';

type Props = { email: string; onOdjava: () => void };

export function Glavna({ email, onOdjava }: Props) {
  const [organizacije, setOrganizacije] = useState<Organizacija[]>([]);
  const [org, setOrg] = useState<Organizacija>();
  const [projekti, setProjekti] = useState<Projekt[]>([]);
  const [projekt, setProjekt] = useState<Projekt>();
  const [sefovi, setSefovi] = useState<Sef[]>([]);
  const [sefId, setSefId] = useState<string>();
  const [poruka, setPoruka] = useState<string>();
  const [clanoviOrg, setClanoviOrg] = useState<ClanOrganizacije[]>([]);
  const [komplet, setKomplet] = useState<string>();
  const [provjera, setProvjera] = useState<Osoba>();
  const [dnevnik, setDnevnik] = useState(false);

  const ucitajOrganizacije = useCallback(async (odaberi?: string) => {
    const o = await imora.organizacije();
    setOrganizacije(o);
    setOrg((s) => o.find((x) => x.id === (odaberi ?? s?.id)) ?? o[0]);
  }, []);

  const ucitajProjekte = useCallback(async (orgId: string, odaberi?: string) => {
    const p = await imora.projekti(orgId);
    setProjekti(p);
    setProjekt((s) => p.find((x) => x.id === (odaberi ?? s?.id)) ?? p[0]);
  }, []);

  const ucitajSefove = useCallback(async (projektId: string) => {
    setSefovi(await imora.sefovi(projektId)); // radnik dešifrira nazive
  }, []);

  useEffect(() => {
    ucitajOrganizacije();
  }, [ucitajOrganizacije]);

  useEffect(() => {
    setProjekti([]);
    setProjekt(undefined);
    if (org) ucitajProjekte(org.id);
    if (org) imora.clanoviOrganizacije(org.id).then(setClanoviOrg);
  }, [org, ucitajProjekte]);

  useEffect(() => {
    setSefovi([]);
    setSefId(undefined);
    if (projekt) ucitajSefove(projekt.id);
  }, [projekt, ucitajSefove]);

  // otvoren sef ili druga organizacija: dnevnik se zatvara
  useEffect(() => {
    if (sefId) setDnevnik(false);
  }, [sefId]);
  useEffect(() => {
    if (org) setDnevnik(false);
  }, [org]);

  const vlasnik = org?.uloga === 'vlasnik';

  return (
    <div className="aplikacija">
      <header className="zaglavlje">
        {/* naslovna = početno stanje: ništa otvoreno; organizacija i projekt ostaju odabrani */}
        <button
          type="button"
          className="logo"
          title="Naslovna"
          onClick={() => {
            setSefId(undefined);
            setDnevnik(false);
            setPoruka(undefined);
          }}
        >
          Imora Vault
        </button>
        <span className="sitno">{email}</span>
        <button
          type="button"
          className="tihi"
          onClick={async () => setKomplet(await imora.mojSecretKey())}
        >
          Komplet za hitne slučajeve
        </button>
        <button type="button" className="tihi" onClick={onOdjava}>
          Odjava
        </button>
      </header>

      <nav className="bocna">
        <h2>Organizacija</h2>
        {organizacije.length > 0 && (
          <select
            value={org?.id}
            onChange={(e) => setOrg(organizacije.find((o) => o.id === e.target.value))}
          >
            {organizacije.map((o) => (
              <option key={o.id} value={o.id}>
                {o.naziv} {o.uloga === 'vlasnik' ? '(vlasnik)' : ''}
              </option>
            ))}
          </select>
        )}
        <BrziUnos
          oznaka="Nova organizacija"
          placeholder="npr. Imora d.o.o."
          onSpremi={async (naziv) => ucitajOrganizacije((await imora.novaOrganizacija(naziv)).id)}
        />

        {org && (
          <>
            <h2>Projekti</h2>
            <ul className="popis">
              {projekti.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={p.id === projekt?.id ? 'odabran' : ''}
                    onClick={() => {
                      setProjekt(p);
                      if (p.id === projekt?.id) ucitajSefove(p.id); // ponovni klik osvježi popis
                    }}
                  >
                    {p.naziv}
                  </button>
                </li>
              ))}
            </ul>
            {vlasnik && (
              <BrziUnos
                oznaka="Novi projekt"
                placeholder="npr. GymApp"
                onSpremi={async (naziv) =>
                  ucitajProjekte(org.id, (await imora.noviProjekt(org.id, naziv)).id)
                }
              />
            )}
          </>
        )}

        {projekt && (
          <>
            <h2>Sefovi</h2>
            <ul className="popis">
              {sefovi.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className={s.id === sefId ? 'odabran' : ''}
                    title={
                      s.naziv === null ? 'Prvo provjeri ključ člana koji ti je dao pristup.' : ''
                    }
                    onClick={async () => {
                      if (s.naziv !== null) return setSefId(s.id);
                      // sef je zaključan ključem osobe koju još nismo provjerili: pokaži sigurnosni broj
                      if (s.posiljatelj) setProvjera(await imora.osoba({ userId: s.posiljatelj }));
                    }}
                  >
                    {s.naziv ?? '🔒 dijeljeni sef: provjeri ključ'}
                    {s.cekaOpoziv && s.uloga === 'administrator' && (
                      <span title="čeka opoziv"> ⚠</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            <BrziUnos
              oznaka="Novi sef"
              placeholder="npr. Produkcija"
              onSpremi={async (naziv) => {
                const id = await imora.noviSef(projekt.id, naziv);
                await ucitajSefove(projekt.id);
                setSefId(id);
              }}
            />
          </>
        )}
        {org && (
          <>
            <h2>Članovi organizacije</h2>
            <ul className="popis clanovi-org">
              {[...clanoviOrg]
                .sort((x, y) => Number(y.uloga === 'vlasnik') - Number(x.uloga === 'vlasnik'))
                .map((c) => (
                  <li key={c.userId}>
                    <span className="clan-ime" title={c.email}>
                      {c.email}
                      {c.email === email && <span className="sitno"> (ti)</span>}
                    </span>
                    {c.uloga === 'vlasnik' ? (
                      <span className="oznaka">vlasnik</span>
                    ) : (
                      vlasnik && (
                        <button
                          type="button"
                          className="tihi opasno"
                          title={`Ukloni ${c.email} iz organizacije`}
                          onClick={async () => {
                            if (
                              !confirm(
                                `Ukloniti ${c.email} iz organizacije? Odmah gubi pristup, a sefovi u kojima je bio čekat će opoziv.`,
                              )
                            )
                              return;
                            await imora.ukloniIzOrganizacije(org.id, c.userId);
                            setClanoviOrg(await imora.clanoviOrganizacije(org.id));
                            if (projekt) await ucitajSefove(projekt.id);
                            setPoruka(
                              `${c.email} je uklonjen. Administratori njegovih sefova trebaju provesti opoziv.`,
                            );
                          }}
                        >
                          ukloni
                        </button>
                      )
                    )}
                  </li>
                ))}
            </ul>
            {vlasnik && (
              <button
                type="button"
                className={`tihi ${dnevnik ? 'odabran' : ''}`}
                onClick={() => {
                  setDnevnik(true);
                  setSefId(undefined);
                }}
              >
                Dnevnik organizacije
              </button>
            )}
            {vlasnik && (
              <BrziUnos
                oznaka="Dodaj člana"
                placeholder="e-mail (mora imati račun)"
                tip="email"
                onSpremi={async (e) => {
                  await imora.dodajClanaOrganizacije(org.id, e);
                  setClanoviOrg(await imora.clanoviOrganizacije(org.id));
                  setPoruka(`${e} je dodan u organizaciju. U sef ga dodaje administrator sefa.`);
                }}
              />
            )}
          </>
        )}
      </nav>

      <main className="sadrzaj">
        {poruka && (
          <p className="obavijest">
            {poruka}{' '}
            <button type="button" className="tihi" onClick={() => setPoruka(undefined)}>
              ✕
            </button>
          </p>
        )}
        {dnevnik && org ? (
          <Dnevnik
            key={org.id}
            naslov={`Dnevnik: ${org.naziv}`}
            ucitaj={(f) => imora.dnevnikOrganizacije(org.id, f)}
          />
        ) : sefId && projekt ? (
          <SefPogled
            key={sefId}
            sef={sefovi.find((s) => s.id === sefId)}
            onPromjena={() => ucitajSefove(projekt.id)}
            onObrisan={async () => {
              setSefId(undefined);
              await ucitajSefove(projekt.id);
            }}
          />
        ) : (
          <div className="prazno">
            {organizacije.length === 0
              ? 'Za početak napravi organizaciju (lijevo).'
              : !projekt
                ? 'Napravi ili odaberi projekt.'
                : 'Odaberi sef ili napravi novi.'}
          </div>
        )}
      </main>

      {komplet && (
        <div className="pozadina-dijaloga">
          <Komplet
            email={email}
            secretKey={komplet}
            pregled
            onNastavi={() => setKomplet(undefined)}
          />
        </div>
      )}
      {provjera && (
        <ProvjeraKljuca
          osoba={provjera}
          onOdustani={() => setProvjera(undefined)}
          onPotvrdi={async () => {
            await imora.potvrdiOsobu(provjera.userId);
            setProvjera(undefined);
            if (projekt) await ucitajSefove(projekt.id); // sad se ključ otvara provjerenim ključem pošiljatelja
          }}
        />
      )}
    </div>
  );
}
