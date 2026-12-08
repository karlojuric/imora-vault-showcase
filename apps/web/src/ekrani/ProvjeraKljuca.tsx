// Usporedba sigurnosnog broja (ADR-0002): ista znamenka s obje strane znači da poslužitelj nije podmetnuo ključ.
import type { Osoba } from '@imora/klijent';

type Props = { osoba: Osoba; onPotvrdi: () => void; onOdustani: () => void };

export function ProvjeraKljuca({ osoba, onPotvrdi, onOdustani }: Props) {
  const promijenjen = osoba.stanje === 'promijenjen';
  return (
    <div className="pozadina-dijaloga">
      <section className="kartica dijalog" role="dialog" aria-labelledby="naslov-provjere">
        <h1 id="naslov-provjere">Provjeri ključ: {osoba.email}</h1>
        {promijenjen ? (
          <p className="greska">
            <strong>Ključ se promijenio od zadnje provjere.</strong> To je u redu samo ako je{' '}
            {osoba.email} napravio novi račun. Inače netko (možda i poslužitelj) pokušava podmetnuti
            svoj ključ: ne potvrđuj.
          </p>
        ) : (
          <p>
            Javi se osobi {osoba.email} uživo ili telefonom i usporedite ovaj broj. Ona u svojoj
            Imori vidi <strong>isti</strong> broj kad otvori provjeru tvog ključa.
          </p>
        )}
        <p className="sigurnosni-broj">{osoba.sigurnosniBroj}</p>
        <p className="sitno">
          Usporedite <strong>svih 8 skupina</strong>, jednu po jednu (npr. jedan čita naglas, drugi
          prati). Napadač može napraviti ključ kojem se poklapa početak, a ne cijeli broj. Ako se
          ijedna skupina razlikuje, netko između vas mijenja ključeve: ne potvrđuj i javi
          administratoru.
        </p>
        <div className="red">
          <span className="razmak" />
          <button type="button" className="tihi" onClick={onOdustani}>
            Odustani
          </button>
          <button type="button" className="glavni" onClick={onPotvrdi}>
            Brojevi su isti, potvrdi
          </button>
        </div>
      </section>
    </div>
  );
}
