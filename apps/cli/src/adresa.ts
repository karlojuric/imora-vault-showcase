// Adresa poslužitelja Vaulta za CLI.
//
// Do verzije 0.4.1 CLI je bez --adresa tražio poslužitelj na http://localhost:3000 (zgodno za razvoj),
// pa je novi član tima koji je preskočio --adresa dobio samo Nodeovu poruku "fetch failed" (dnevnik
// upotrebe, 6. 12.). Sada login, kad adresa nije zadana ni zapamćena, pita za nju i nudi javni
// poslužitelj; razvoj na svom računalu koristi --adresa http://localhost:3000 ili IMORA_ADRESA.

/** Prijedlog pri prvoj prijavi; Enter ga prihvaća. */
export const PREDLOZENA_ADRESA = 'https://vault.example.com/api';

const lokalno = (host: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);

/**
 * Ono što ljudi stvarno upišu pretvara u adresu API-ja:
 * "vault.example.com" → https://vault.example.com/api (API je iza Caddyja na /api),
 * "localhost:3000" → http://localhost:3000 (lokalni poslužitelj nema /api),
 * puna adresa ostaje kakva jest, bez kose crte na kraju.
 */
export const normalizirajAdresu = (upisano: string) => {
  const t = upisano.trim();
  if (!t) throw new Error('Adresa poslužitelja je prazna.');
  const sShemom = /^https?:\/\//i.test(t)
    ? t
    : `${lokalno(t.split('/')[0] ?? '') ? 'http' : 'https'}://${t}`;
  let url: URL;
  try {
    url = new URL(sShemom);
  } catch {
    throw new Error(`Neispravna adresa poslužitelja: ${upisano}`);
  }
  // javni poslužitelj bez putanje: API je na /api (deploy/Caddyfile)
  if ((url.pathname === '/' || url.pathname === '') && !lokalno(url.host)) url.pathname = '/api';
  return url.toString().replace(/\/+$/, '');
};

/** Poruka umjesto "fetch failed": što se dogodilo i što učiniti. */
export const porukaNedostupan = (adresa: string) =>
  `Ne mogu doći do Vaulta na ${adresa}. Provjeri internetsku vezu i adresu` +
  (adresa === PREDLOZENA_ADRESA ? '.' : ` (za Imorin poslužitelj: --adresa ${PREDLOZENA_ADRESA}).`);
