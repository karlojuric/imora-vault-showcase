// Vrh aplikacije: ili ekran prijave ili glavni ekran. Stanje prijave (ključevi) je u radniku, ovdje samo e-mail.
import { useState } from 'react';
import { Glavna } from './ekrani/Glavna';
import { Prijava } from './ekrani/Prijava';
import { imora } from './veza';

export function App() {
  const [email, setEmail] = useState<string>();

  if (!email) return <Prijava onPrijava={setEmail} />;
  return (
    <Glavna
      email={email}
      onOdjava={async () => {
        await imora.odjavi(); // radnik briše ključeve iz memorije
        setEmail(undefined);
      }}
    />
  );
}
