// Čitanje sefa servisnim tokenom (ADR-0009): stroj bez osobe, bez lozinke i bez keychaina.
// Sve se dešifrira ovdje, na stroju; poslužitelj daje samo šifrat i ključ sefa zaključan za token.
import {
  decryptVault,
  init,
  otkljucajKljucSefa,
  procitajServisniToken,
  type SadrzajSefa,
} from '@imora/crypto';
import { SefTokenomOdgovor, ZAGLAVLJE_TOKENA } from '@imora/shared';
import sodium from 'libsodium-wrappers-sumo';
import { GreskaApi } from './greske';

export type SefTokenom = { sefId: string; verzija: number; sadrzaj: SadrzajSefa };

export const procitajSefTokenom = async (
  adresa: string,
  zapis: string,
  f: typeof fetch = fetch,
): Promise<SefTokenom> => {
  // stroj nema prijave, pa libsodium nitko drugi nije pokrenuo; bez ovoga svaka funkcija baca grešku
  await init();
  const t = procitajServisniToken(zapis);
  // šalje se samo id i tajna za prijavu; privatni ključ tokena ne napušta stroj
  const tajna = sodium.to_base64(t.tajna, sodium.base64_variants.URLSAFE_NO_PADDING);
  const odg = await f(`${adresa}/token/sef`, {
    headers: { [ZAGLAVLJE_TOKENA]: `${t.id}.${tajna}` },
  });
  const json = (await odg.json().catch(() => ({}))) as { greska?: string };
  if (odg.status === 401)
    throw new GreskaApi(
      401,
      'Servisni token ne vrijedi (istekao, opozvan ili je sef dobio novi ključ)',
    );
  if (!odg.ok) throw new GreskaApi(odg.status, json.greska ?? `Greška ${odg.status}`);
  const r = SefTokenomOdgovor.parse(json);

  // otvara se samo ako je ključ zaključao administrator čiji je javni ključ u tokenu, a ne poslužitelj
  let kljuc: Uint8Array;
  try {
    kljuc = otkljucajKljucSefa(r.zakljucaniKljuc, t.javniAdministratora, t.privatni);
  } catch {
    throw new Error(
      'Ključ sefa nije zaključao administrator koji je napravio token: ništa nije pročitano',
    );
  }
  try {
    // AD veže ID sefa i verziju, kao i kod osobe (ADR-0003)
    const sadrzaj = decryptVault(r.paket, kljuc, { vaultId: r.sefId, verzija: r.verzija });
    return { sefId: r.sefId, verzija: r.verzija, sadrzaj };
  } finally {
    sodium.memzero(kljuc);
    sodium.memzero(t.privatni);
  }
};
