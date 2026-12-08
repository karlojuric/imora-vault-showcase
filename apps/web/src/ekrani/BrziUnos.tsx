// Gumb koji se pretvori u polje za unos: za nove organizacije, projekte, sefove i članove.
import { type FormEvent, useState } from 'react';

type Props = {
  oznaka: string;
  placeholder: string;
  tip?: 'text' | 'email';
  onSpremi: (vrijednost: string) => Promise<void>;
};

export function BrziUnos({ oznaka, placeholder, tip = 'text', onSpremi }: Props) {
  const [otvoren, setOtvoren] = useState(false);
  const [vrijednost, setVrijednost] = useState('');
  const [greska, setGreska] = useState<string>();

  const spremi = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await onSpremi(vrijednost.trim());
      setVrijednost('');
      setOtvoren(false);
      setGreska(undefined);
    } catch (g) {
      setGreska((g as Error).message);
    }
  };

  if (!otvoren)
    return (
      <button type="button" className="tihi" onClick={() => setOtvoren(true)}>
        + {oznaka}
      </button>
    );
  return (
    <form className="brzi-unos" onSubmit={spremi}>
      <input
        // biome-ignore lint/a11y/noAutofocus: polje se otvara na klik, fokus je očekivan
        autoFocus
        type={tip}
        required
        placeholder={placeholder}
        value={vrijednost}
        onChange={(e) => setVrijednost(e.target.value)}
      />
      <div className="red tijesno">
        <button type="submit">Dodaj</button>
        <button type="button" className="tihi" onClick={() => setOtvoren(false)}>
          Odustani
        </button>
      </div>
      {greska && <p className="greska">{greska}</p>}
    </form>
  );
}
