// Cijeli tok kroz prave klijente (tjedan 8, FZ01–FZ09):
// Ana i Marko u pregledniku (build s CSP-om), Marko i u CLI-ju, opoziv, dnevnik.
// Na kraju se traži tajna svugdje gdje poslužitelj išta ima: mrežni promet, baza i pohrana. Ne smije je biti.
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { bazaDostupna, pripremiAplikaciju } from '@imora/api/test';
import { Cli, type Upit } from '@imora/cli/cli';
import { Mapa } from '@imora/cli/mapa';
import { MemorijskaSesija } from '@imora/cli/sesija';
import { sql } from 'drizzle-orm';
import { type Browser, chromium, type Page } from 'playwright-core';
import { build, type PreviewServer, preview } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const BAZA = 'imora_test_e2e';
const TAJNA = 'postgres://gym:KANARINAC-e2e-91c4@db/gym';
const ZNAKOVI = ['KANARINAC', Buffer.from('KANARINAC').toString('hex'), 'Produkcija'];
const LOZINKA = { ana: 'Ana-lozinka-dugacka-1', marko: 'Marko-lozinka-dugacka-1' };
const WEB = resolve(import.meta.dirname, '../../web');

const dostupna = await bazaDostupna(BAZA);
// Chrome koji je već instaliran (lokalno i na GitHub Actions); ne preuzimamo zaseban preglednik
const preglednik: Browser | undefined = await chromium
  .launch({ channel: 'chrome' })
  .catch(() => undefined);
if ((!dostupna || !preglednik) && process.env.CI) throw new Error('E2E treba PostgreSQL i Chrome');

describe.skipIf(!dostupna || !preglednik)('cijeli tok: web, CLI, opoziv, dnevnik', () => {
  let t: Awaited<ReturnType<typeof pripremiAplikaciju>>;
  let web: PreviewServer;
  let url: string;
  let tmp: string;
  /** svako tijelo zahtjeva koje je stiglo do poslužitelja, iz preglednika i iz CLI-ja */
  const promet: string[] = [];
  const greskeStranice: string[] = [];

  beforeAll(async () => {
    t = await pripremiAplikaciju(1000, BAZA);
    await t.isprazni();
    t.app.addHook('preHandler', async (req) => {
      if (req.body) promet.push(JSON.stringify(req.body));
    });
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    process.env.IMORA_API = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`;

    // produkcijski build (s CSP-om) u privremenu mapu, pa vite preview s proxyjem na testni poslužitelj
    tmp = await mkdtemp(join(tmpdir(), 'imora-e2e-'));
    const dist = join(tmp, 'dist');
    await build({ root: WEB, logLevel: 'warn', build: { outDir: dist, emptyOutDir: true } });
    web = await preview({
      root: WEB,
      logLevel: 'warn',
      build: { outDir: dist },
      preview: { port: 0 },
    });
    url = web.resolvedUrls?.local[0] ?? '';
  });

  afterAll(async () => {
    await preglednik?.close();
    await web?.close();
    await t?.zatvori();
    if (tmp) await rm(tmp, { recursive: true, force: true });
  });

  const stranica = async () => {
    const s = await (preglednik as Browser).newPage({ viewport: { width: 1280, height: 820 } });
    s.on('pageerror', (g) => greskeStranice.push(String(g)));
    s.on('dialog', (d) => d.accept()); // potvrda opoziva
    return s;
  };

  /** Registracija u webu; vraća Secret Key s kompleta za hitne slučajeve. */
  const registriraj = async (s: Page, email: string, lozinka: string) => {
    await s.goto(url);
    await s.getByRole('button', { name: 'Novi račun' }).click();
    await s.getByLabel('E-mail').fill(email);
    await s.getByLabel('Lozinka', { exact: true }).fill(lozinka);
    await s.getByLabel('Ponovi lozinku').fill(lozinka);
    await s.getByRole('button', { name: 'Napravi račun' }).click();
    const secretKey = (await s.locator('.secret-key').textContent({ timeout: 30_000 })) ?? '';
    await s.getByLabel('Spremio/la sam').check();
    await s.getByRole('button', { name: 'Nastavi' }).click();
    await s.getByRole('button', { name: '+ Nova organizacija' }).waitFor();
    return secretKey;
  };

  const unesi = async (s: Page, gumb: string, placeholder: string, vrijednost: string) => {
    await s.getByRole('button', { name: gumb }).click();
    await s.getByPlaceholder(placeholder).fill(vrijednost);
    await s.getByRole('button', { name: 'Dodaj', exact: true }).click();
  };

  /** Markov CLI na drugom računalu: odgovori na pitanja redom, ispis se skuplja. */
  const markovCli = (mapa: string, spremiste: MemorijskaSesija, odgovori: string[]) => {
    const poruke: string[] = [];
    const sljedeci = async () => {
      const a = odgovori.shift();
      if (a === undefined) throw new Error('CLI je pitao više nego što je test očekivao');
      return a;
    };
    const upit: Upit = {
      tekst: sljedeci,
      tajno: sljedeci,
      odaberi: async (_p, opcije) => {
        const a = await sljedeci();
        return opcije.find((o) => o.oznaka.startsWith(a))?.vrijednost ?? '';
      },
    };
    const cli = new Cli({
      mapa: new Mapa(mapa),
      spremiste,
      upit,
      cwd: tmp,
      adresa: process.env.IMORA_API,
      ispis: { info: (x) => poruke.push(x), upozori: (x) => poruke.push(x), ispisi: () => {} },
    });
    return { cli, poruke };
  };

  it('Ana dijeli Produkciju s Markom, Marko je koristi iz CLI-ja, Ana ga opoziva; tajna nigdje nije čitljiva', async () => {
    // 1. dvije osobe, svaka u svom pregledniku
    const marko = await stranica();
    const markoSk = await registriraj(marko, 'marko@imora.hr', LOZINKA.marko);
    const ana = await stranica();
    await registriraj(ana, 'ana@imora.hr', LOZINKA.ana);

    // 2. Ana: organizacija, Marko član, projekt, sef s tajnom
    await unesi(ana, '+ Nova organizacija', 'npr. Imora d.o.o.', 'Imora d.o.o.');
    await unesi(ana, '+ Dodaj člana', 'e-mail (mora imati račun)', 'marko@imora.hr');
    await unesi(ana, '+ Novi projekt', 'npr. GymApp', 'GymApp');
    await unesi(ana, '+ Novi sef', 'npr. Produkcija', 'Produkcija');
    await ana.getByRole('button', { name: '+ Nova tajna' }).click();
    await ana.getByPlaceholder('DATABASE_URL').fill('DATABASE_URL');
    await ana.getByPlaceholder('vrijednost').fill(TAJNA);
    await ana.getByRole('button', { name: 'U redu' }).click();
    await ana.getByRole('button', { name: /Spremi \(verzija 2\)/ }).click();
    await ana.getByText('verzija 2', { exact: true }).waitFor();

    // 3. Ana dodaje Marka u sef: sigurnosni broj
    await ana.getByPlaceholder('e-mail člana organizacije').fill('marko@imora.hr');
    await ana.getByRole('button', { name: 'Dodaj u sef' }).click();
    const brojAna = await ana.locator('.sigurnosni-broj').textContent();
    await ana.getByRole('button', { name: 'Brojevi su isti, potvrdi' }).click();
    await ana.getByText('Član je dodan').waitFor();

    // 4. Marko u webu: sef je zaključan dok ne usporedi isti broj
    await marko.reload();
    await marko.getByLabel('E-mail').fill('marko@imora.hr');
    await marko.getByLabel('Lozinka', { exact: true }).fill(LOZINKA.marko);
    await marko.getByRole('button', { name: 'Prijavi se' }).click();
    await marko.getByRole('button', { name: /dijeljeni sef/ }).click({ timeout: 30_000 });
    expect(await marko.locator('.sigurnosni-broj').textContent()).toBe(brojAna);
    await marko.getByRole('button', { name: 'Brojevi su isti, potvrdi' }).click();
    await marko.getByRole('button', { name: 'Produkcija' }).click();
    await marko.getByRole('button', { name: 'Prikaži' }).click();
    expect(await marko.getByText(TAJNA).isVisible()).toBe(true);

    // 5. Marko na drugom računalu: CLI ne zna što je potvrdio u pregledniku, pa i ovdje pokaže isti broj
    const mapa = join(tmp, 'marko-imora');
    const spremiste = new MemorijskaSesija();
    const prvi = markovCli(mapa, spremiste, ['marko@imora.hr', LOZINKA.marko, markoSk, 'Da']);
    await prvi.cli.login();
    await prvi.cli.setup();
    expect(prvi.poruke.join('\n')).toContain(brojAna);
    const provjera = `process.exit(process.env.DATABASE_URL === ${JSON.stringify(TAJNA)} ? 7 : 1)`;
    expect(await prvi.cli.run([process.execPath, '-e', provjera])).toBe(7);

    // 6. Ana opoziva Marka u webu
    await ana.getByLabel('ukloni').check();
    await ana.getByRole('button', { name: 'Ukloni označene i promijeni ključ' }).click();
    await ana.getByText('Opoziv proveden').waitFor();

    // 7. Markov CLI više ne dobiva tajne
    const drugi = markovCli(mapa, spremiste, []);
    await expect(drugi.cli.run([process.execPath, '-e', provjera])).rejects.toThrow(
      /više nisi njegov član/,
    );

    // 8. Ana u dnevniku vidi da je Marko čitao i da ga je opozvala; naziv sefa dopisao je njezin preglednik
    await ana.getByRole('button', { name: 'Dnevnik organizacije' }).click();
    const dnevnik = ana.locator('.dnevnik');
    await dnevnik.getByText('opozvao/la iz sefa').waitFor();
    const redovi = await dnevnik.locator('tbody tr').allInnerTexts();
    expect(redovi.some((r) => r.includes('marko@imora.hr') && r.includes('pročitao/la sef'))).toBe(
      true,
    );
    expect(redovi.some((r) => r.includes('opozvao/la iz sefa') && r.includes('Produkcija'))).toBe(
      true,
    );

    // 9. Gdje god poslužitelj išta ima, tajne (ni naziva sefa) nema: promet, svaka tablica, svaki objekt
    expect(promet.length).toBeGreaterThan(10); // registracije, prijave, sefovi, članstvo, opoziv
    for (const tijelo of promet) for (const z of ZNAKOVI) expect(tijelo).not.toContain(z);
    // kontrola: pretraga vidi ono što je namjerno čitljivo (e-mail), pa "nije nađeno" nešto znači
    expect(promet.join()).toContain('marko@imora.hr');

    const tablice = await t.db.execute<{ tablename: string }>(
      sql`select tablename from pg_tables where schemaname = 'public'`,
    );
    expect(tablice.length).toBeGreaterThan(5);
    for (const { tablename } of tablice) {
      const redoviTablice = await t.db.execute<{ r: string }>(
        sql`select row_to_json(x)::text as r from ${sql.identifier(tablename)} x`,
      );
      for (const { r } of redoviTablice)
        for (const z of ZNAKOVI) expect(r, tablename).not.toContain(z);
    }

    expect(t.pohrana.objekti.size).toBeGreaterThan(0);
    for (const [ime, bajtovi] of t.pohrana.objekti) {
      expect(Buffer.from(bajtovi).includes('KANARINAC'), ime).toBe(false);
      expect(Buffer.from(bajtovi).includes('DATABASE_URL'), ime).toBe(false);
    }

    // CSP nije ništa blokirao i stranica nije javila grešku
    expect(greskeStranice).toEqual([]);
  });
});
