// Komplet za hitne slučajeve (ADR-0001): nakon registracije i kasnije na zahtjev, iz IndexedDB-a ovog uređaja.
import { useState } from 'react';

type Props = {
  email: string;
  secretKey: string;
  onNastavi: () => void;
  /** ponovni prikaz iz zaglavlja: bez potvrde, gumb Zatvori */
  pregled?: boolean;
};

export function Komplet({ email, secretKey, onNastavi, pregled = false }: Props) {
  const [zapisano, setZapisano] = useState(pregled);
  return (
    <main className={pregled ? undefined : 'sredina'}>
      <section className="kartica komplet">
        <h1>Komplet za hitne slučajeve</h1>
        <p>
          Ovo je tvoj <strong>Secret Key</strong>. Spremljen je u ovom pregledniku, ali trebat će ti
          na svakom novom uređaju. <strong>Imora ga nema i ne može ga vratiti</strong>: bez njega i
          lozinke nitko, ni poslužitelj, ne može otvoriti tvoje sefove.
        </p>
        <dl>
          <dt>E-mail</dt>
          <dd>{email}</dd>
          <dt>Secret Key</dt>
          <dd className="secret-key">{secretKey}</dd>
          <dt>Lozinka</dt>
          <dd className="crta">upiši rukom ili ostavi prazno</dd>
        </dl>
        <p className="sitno">
          Ispiši ili zapiši i čuvaj odvojeno od lozinke. Ne šalji ga e-mailom i ne fotografiraj.
        </p>
        <div className="red skrij-pri-ispisu">
          <button type="button" onClick={() => window.print()}>
            Ispiši
          </button>
          {!pregled && (
            <label className="kvacica">
              <input
                type="checkbox"
                checked={zapisano}
                onChange={(e) => setZapisano(e.target.checked)}
              />
              Spremio/la sam Secret Key na sigurno mjesto
            </label>
          )}
          <span className="razmak" />
          <button type="button" className="glavni" disabled={!zapisano} onClick={onNastavi}>
            {pregled ? 'Zatvori' : 'Nastavi'}
          </button>
        </div>
      </section>
    </main>
  );
}
