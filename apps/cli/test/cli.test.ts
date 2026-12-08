// CLI protiv pravog poslužitelja: prijava, sesija, povezivanje direktorija, set/ls/get/unset i run (FZ07, FZ08).
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { bazaDostupna, pripremiAplikaciju } from '@imora/api/test';
import { Imora, procitajSecretKey, zapisiSecretKey } from '@imora/klijent';
import sodium from 'libsodium-wrappers-sumo';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cli, tajni, type Upit } from '../src/cli';
import { Mapa } from '../src/mapa';
import { MemorijskaSesija } from '../src/sesija';
import { nadjiVezu } from '../src/veza-projekta';

const izvrsi = promisify(execFile);
const BAZA = 'imora_test_cli';
const dostupna = await bazaDostupna(BAZA);
if (!dostupna && process.env.CI) throw new Error('PostgreSQL nije dostupan');

const KANARINAC = 'postgres://gym:KANARINAC-7f3a@db/gym'; // vrijednost koju tražimo po disku

it('hrvatska množina u porukama', () => {
  expect([1, 2, 5, 11, 12, 21, 22, 25].map(tajni)).toEqual([
    '1 tajna',
    '2 tajne',
    '5 tajni',
    '11 tajni',
    '12 tajni',
    '21 tajna',
    '22 tajne',
    '25 tajni',
  ]);
});

describe.skipIf(!dostupna)('CLI', () => {
  let t: Awaited<ReturnType<typeof pripremiAplikaciju>>;
  let adresa: string;
  let tmp: string;
  let secretKey: string;

  beforeAll(async () => {
    t = await pripremiAplikaciju(1000, BAZA);
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    adresa = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await t.zatvori();
  });

  /** Ana u webu: račun, organizacija, projekt i sef Produkcija s jednom tajnom. */
  beforeEach(async () => {
    await t.isprazni();
    tmp = await mkdtemp(join(tmpdir(), 'imora-cli-'));
    const web = new Imora({ adresa });
    const sk = await web.registriraj('ana@imora.hr', 'ana-lozinka');
    secretKey = zapisiSecretKey(sk);
    await web.prijavi('ana@imora.hr', 'ana-lozinka', sk);
    const org = await web.novaOrganizacija('Imora d.o.o.');
    const projekt = await web.noviProjekt(org.id, 'GymApp');
    const sefId = await web.noviSef(projekt.id, 'Produkcija');
    await web.spremiSef(
      sefId,
      { stavke: [{ naziv: 'DATABASE_URL', vrijednost: KANARINAC, izmijenjeno: '2026-12-05' }] },
      1,
    );
    await web.noviSef(projekt.id, 'Razvoj');
  });
  afterEach(async () => {
    await rm(tmp, { recursive: true, force: true });
  });

  /** CLI kao u terminalu: odgovori na pitanja redom, ispis se skuplja. */
  const napravi = (
    o: {
      odgovori?: string[];
      spremiste?: MemorijskaSesija;
      cwd?: string;
      bezTerminala?: boolean;
      token?: string;
      fetch?: typeof fetch;
      bezAdrese?: boolean;
    } = {},
  ) => {
    const odgovori = [...(o.odgovori ?? [])];
    const sljedeci = async () => {
      const a = odgovori.shift();
      if (a === undefined) throw new Error('CLI je pitao više nego što je test očekivao');
      return a;
    };
    const upit: Upit = {
      tekst: vi.fn(sljedeci),
      tajno: vi.fn(sljedeci),
      odaberi: vi.fn(async (_p: string, opcije: { vrijednost: string; oznaka: string }[]) => {
        const oznaka = await sljedeci();
        const nadjena = opcije.find((x) => x.oznaka.startsWith(oznaka));
        if (!nadjena) throw new Error(`nema opcije ${oznaka}`);
        return nadjena.vrijednost;
      }),
    };
    const izlaz: string[] = [];
    const poruke: string[] = [];
    const spremiste = o.spremiste ?? new MemorijskaSesija();
    const cli = new Cli({
      mapa: new Mapa(join(tmp, '.imora')),
      spremiste,
      upit: o.bezTerminala ? undefined : upit,
      cwd: o.cwd ?? tmp,
      adresa: o.bezAdrese ? undefined : adresa,
      token: o.token,
      fetch: o.fetch,
      ispis: {
        info: (x) => poruke.push(x),
        upozori: (x) => poruke.push(`⚠ ${x}`),
        ispisi: (x) => izlaz.push(x),
      },
    });
    return { cli, upit, izlaz, poruke, spremiste, ostalo: odgovori };
  };

  /** prijava na novom uređaju + povezivanje s Produkcijom */
  const prijavljenIPovezan = async () => {
    const spremiste = new MemorijskaSesija();
    const { cli } = napravi({
      spremiste,
      odgovori: ['ana@imora.hr', 'ana-lozinka', secretKey, 'Produkcija'],
    });
    await cli.login();
    await cli.setup();
    return spremiste;
  };

  it('prva prijava bez --adresa pita za adresu i pamti je; drugi put ne pita', async () => {
    const { cli, upit } = napravi({
      bezAdrese: true,
      odgovori: [adresa, 'ana@imora.hr', 'ana-lozinka', secretKey],
    });
    await cli.login();
    expect(upit.tekst).toHaveBeenCalledWith(
      'Adresa Vaulta (Enter za prijedlog)',
      'https://vault.example.com/api',
    );
    expect((await new Mapa(join(tmp, '.imora')).racun())?.adresa).toBe(adresa);

    const opet = napravi({ bezAdrese: true, odgovori: ['ana@imora.hr', 'ana-lozinka'] });
    await opet.cli.login();
    expect(opet.ostalo).toHaveLength(0); // adresa i Secret Key su zapamćeni
  });

  it('nedostupan poslužitelj: razumljiva poruka umjesto "fetch failed"', async () => {
    const { cli } = napravi({ odgovori: ['ana@imora.hr', 'ana-lozinka', secretKey] });
    await expect(cli.login({ adresa: 'http://127.0.0.1:9' })).rejects.toThrow(
      /Ne mogu doći do Vaulta na http:\/\/127\.0\.0\.1:9.*--adresa https:\/\/vault.example.com\/api/,
    );
    expect(await new Mapa(join(tmp, '.imora')).secretKey()).toBeUndefined();
  });

  it('login na novom uređaju traži Secret Key i sprema ga tek nakon uspješne prijave', async () => {
    const krivo = napravi({ odgovori: ['ana@imora.hr', 'kriva-lozinka', secretKey] });
    await expect(krivo.cli.login()).rejects.toThrow();
    expect(await new Mapa(join(tmp, '.imora')).secretKey()).toBeUndefined();

    const { cli, poruke } = napravi({ odgovori: ['ana@imora.hr', 'ana-lozinka', secretKey] });
    await cli.login();
    expect(poruke.at(-1)).toMatch(/Prijavljen\/a kao ana@imora.hr/);
    const mapa = new Mapa(join(tmp, '.imora'));
    expect(zapisiSecretKey((await mapa.secretKey()) as Uint8Array)).toBe(secretKey);

    // drugi put isti uređaj: samo e-mail i lozinka
    const opet = napravi({ odgovori: ['ana@imora.hr', 'ana-lozinka'] });
    await opet.cli.login();
    expect(opet.ostalo).toHaveLength(0);
  });

  it('sesija iz keychaina: sljedeća naredba ne pita lozinku; istekla ili tuđa sesija traži prijavu', async () => {
    const spremiste = await prijavljenIPovezan();

    const drugi = napravi({ spremiste });
    await drugi.cli.ls();
    expect(drugi.upit.tajno).not.toHaveBeenCalled();
    expect(drugi.izlaz.join('\n')).toMatch(/DATABASE_URL\s+2026-12-05/);

    // istekla sesija
    const z = await spremiste.procitaj(adresa);
    await spremiste.spremi(adresa, { ...(z as NonNullable<typeof z>), istjece: Date.now() - 1 });
    const treci = napravi({ spremiste, odgovori: ['ana-lozinka'] });
    await treci.cli.ls();
    expect(treci.upit.tajno).toHaveBeenCalledTimes(1);
    expect(treci.poruke[0]).toMatch(/Sesija je istekla/);

    // oštećen zapis: privatni ključ ne odgovara javnom → ne prihvaća se
    const z2 = await spremiste.procitaj(adresa);
    const tudji = z2 as NonNullable<typeof z2>;
    await spremiste.spremi(adresa, { ...tudji, privatni: btoa('x'.repeat(32)) });
    const cetvrti = napravi({ spremiste, odgovori: ['ana-lozinka'] });
    await cetvrti.cli.ls();
    expect(cetvrti.upit.tajno).toHaveBeenCalledTimes(1);
  });

  it('bez terminala (CI) naredba ne čeka unos nego kaže što treba', async () => {
    await expect(napravi({ bezTerminala: true }).cli.ls()).rejects.toThrow(/nije povezan/);
    await prijavljenIPovezan();
    // povezan, ali bez sesije: umjesto pitanja za lozinku uputa
    await expect(napravi({ bezTerminala: true }).cli.ls()).rejects.toThrow(/imora-vault login/);
  });

  it('setup piše samo ID-eve, a .imora.json se nalazi i iz poddirektorija', async () => {
    await prijavljenIPovezan();
    const tekst = await readFile(join(tmp, '.imora.json'), 'utf8');
    expect(tekst).not.toMatch(/Produkcija|GymApp/); // naziv sefa je šifriran i ne smije u git
    expect(Object.keys(JSON.parse(tekst))).toEqual(['organizacijaId', 'projektId', 'sefId']);
    const dublje = join(tmp, 'src', 'rute');
    await mkdir(dublje, { recursive: true });
    expect((await nadjiVezu(dublje))?.put).toBe(join(tmp, '.imora.json'));
  });

  it('set, get, ls i unset; --sef radi s drugim sefom istog projekta', async () => {
    const spremiste = await prijavljenIPovezan();
    const { cli, izlaz, poruke } = napravi({ spremiste, odgovori: ['skriveno-123'] });
    await cli.set(['STRIPE_KEY=sk_test_1', 'JWT_TAJNA']); // drugi se upiše skriveno
    expect(poruke.at(-1)).toMatch(/verzija 3/);
    await cli.get('JWT_TAJNA');
    expect(izlaz.at(-1)).toBe('skriveno-123');
    await cli.set(['STRIPE_KEY=sk_test_2']); // izmjena postojeće
    await cli.get('STRIPE_KEY');
    expect(izlaz.at(-1)).toBe('sk_test_2');
    await cli.unset(['JWT_TAJNA']);
    await expect(cli.get('JWT_TAJNA')).rejects.toThrow(/nema tajne/);
    await expect(cli.unset(['NEMA'])).rejects.toThrow(/Nema tajne: NEMA/);

    await cli.set(['SAMO_RAZVOJ=1'], { sef: 'Razvoj' });
    await expect(cli.get('SAMO_RAZVOJ')).rejects.toThrow(); // nije u Produkciji
    await cli.get('SAMO_RAZVOJ', { sef: 'Razvoj' });
    expect(izlaz.at(-1)).toBe('1');
  });

  it('starija verzija od zapamćene: ls odbija s uputom; --prihvati-stariju svjesno prihvaća', async () => {
    const spremiste = await prijavljenIPovezan();
    const { cli, poruke } = napravi({ spremiste });
    await cli.set(['A=1']);
    const mapa = new Mapa(join(tmp, '.imora'));
    const [sefId, zapamcena] = Object.entries(await mapa.verzijeSefova())[0] ?? [];
    expect(zapamcena).toBeGreaterThan(1); // verzija nakon set, zapamćena u ~/.imora/verzije-sefova.json
    // isti učinak kao poslužitelj koji vrati stariju verziju: uređaj je "vidio" noviju od one na poslužitelju
    await mapa.spremiVerzijeSefova({ [sefId as string]: 5 });
    await expect(cli.ls()).rejects.toThrow(
      new RegExp(`verziju ${zapamcena} .*već vidio verziju 5.*--prihvati-stariju`, 's'),
    );
    await cli.ls({ prihvatiStariju: true });
    expect(poruke.some((x) => x.startsWith('⚠ Prihvaćam verziju sefa Produkcija'))).toBe(true);
    expect((await mapa.verzijeSefova())[sefId as string]).toBe(zapamcena);
  });

  it('login: CLI zadano traži 10 h, --trajanje mijenja, izvan 1–12 se odbija prije slanja lozinke', async () => {
    const spremiste = new MemorijskaSesija();
    const prvi = napravi({ spremiste, odgovori: ['ana@imora.hr', 'ana-lozinka', secretKey] });
    await prvi.cli.login();
    expect(prvi.poruke.at(-1)).toMatch(/Sesija vrijedi 10 h/);
    const sati = async () => {
      const z = await spremiste.procitaj(adresa);
      return Math.round(((z?.istjece ?? 0) - Date.now()) / 3_600_000);
    };
    expect(await sati()).toBe(10);
    const drugi = napravi({ spremiste, odgovori: ['ana@imora.hr', 'ana-lozinka'] });
    await drugi.cli.login({ trajanje: 2 });
    expect(await sati()).toBe(2);
    const treci = napravi({ spremiste, odgovori: ['ana@imora.hr', 'ana-lozinka'] });
    await expect(treci.cli.login({ trajanje: 24 })).rejects.toThrow(/od 1 do 12/);
  });

  it('login na drugi poslužitelj istim e-mailom ponovno traži Secret Key (drugi račun)', async () => {
    const prvi = napravi({ odgovori: ['ana@imora.hr', 'ana-lozinka', secretKey] });
    await prvi.cli.login();
    // isti poslužitelj pod drugom adresom glumi produkciju (npr. https://vault.example.com/api)
    const drugaAdresa = adresa.replace('127.0.0.1', 'localhost');
    const drugi = napravi({ odgovori: ['ana@imora.hr', 'ana-lozinka', secretKey] });
    await drugi.cli.login({ adresa: drugaAdresa });
    expect(drugi.upit.tajno).toHaveBeenCalledTimes(2); // lozinka i Secret Key
    expect(drugi.ostalo).toEqual([]);
  });

  it('import .env: pokaže nove i promijenjene, pita, sprema u jednoj verziji; Ne ne sprema ništa', async () => {
    const spremiste = await prijavljenIPovezan();
    await writeFile(
      join(tmp, '.env.local'),
      `# Expo
EXPO_PUBLIC_SUPABASE_URL=https://x.supabase.co
DATABASE_URL=${KANARINAC}
GEMINI_API_KEY="g-1#2"
nije red
`,
    );
    const odbijen = napravi({ spremiste, odgovori: ['Ne'] });
    await odbijen.cli.import('.env.local');
    expect(odbijen.poruke.join('\n')).toMatch(
      /nove \(2\): EXPO_PUBLIC_SUPABASE_URL, GEMINI_API_KEY/,
    );
    expect(odbijen.poruke.join('\n')).toMatch(/već iste: 1 tajna/); // DATABASE_URL je ista
    expect(odbijen.poruke.join('\n')).toMatch(/red 5: nije NAZIV=vrijednost/);
    expect(odbijen.poruke.at(-1)).toBe('Ništa nije spremljeno.');

    const { cli, izlaz, poruke } = napravi({ spremiste, odgovori: ['Da'] });
    await cli.import('.env.local');
    expect(poruke.join('\n')).toMatch(/verzija 3/); // jedna nova verzija za sve
    expect(poruke.at(-1)).toMatch(/obriši \.env\.local/);
    await cli.get('GEMINI_API_KEY');
    expect(izlaz.at(-1)).toBe('g-1#2');

    // ponovni uvoz iste datoteke: nema promjena, nema pitanja, nema nove verzije
    const ponovno = napravi({ spremiste });
    await ponovno.cli.import('.env.local');
    expect(ponovno.poruke.at(-1)).toBe('Nema promjena.');
    // bez terminala treba --da
    await writeFile(join(tmp, '.env.local'), 'NOVA=1\n');
    const ci = napravi({ spremiste, bezTerminala: true });
    await expect(ci.cli.import('.env.local')).rejects.toThrow(/--da/);
    await ci.cli.import('.env.local', { da: true });
    expect(ci.poruke.join('\n')).toMatch(/verzija 4/);
  });

  it('istodobne izmjene dvaju uređaja: nijedna se ne gubi (ponovni pokušaj nakon sukoba)', async () => {
    const spremiste = await prijavljenIPovezan();
    const a = napravi({ spremiste });
    const b = napravi({ spremiste });
    await Promise.all([a.cli.set(['PRVA=1']), b.cli.set(['DRUGA=2'])]);
    const c = napravi({ spremiste });
    await c.cli.ls();
    const popis = c.izlaz.join('\n');
    expect(popis).toMatch(/PRVA/);
    expect(popis).toMatch(/DRUGA/);
    expect(popis).toMatch(/DATABASE_URL/);
  });

  it('run: dijete dobiva tajne u okružju, roditelj ne; izlazni kod se prenosi; ništa na disku', async () => {
    const spremiste = await prijavljenIPovezan();
    const { cli, poruke } = napravi({ spremiste });
    await cli.set(['NIJE-IME=x', 'PORT=4000']);

    const provjera = `process.exit(process.env.DATABASE_URL === ${JSON.stringify(KANARINAC)} && process.env.PORT === '4000' ? 7 : 1)`;
    expect(await cli.run([process.execPath, '-e', provjera])).toBe(7);
    expect(process.env.DATABASE_URL).toBeUndefined(); // ni u procesu CLI-ja
    expect(poruke.join('\n')).toMatch(/Preskačem "NIJE-IME"/);

    // argumenti iza naredbe pripadaju njoj (npr. --port), a kod greške se prenosi
    expect(
      await cli.run([process.execPath, '-e', 'process.exit(Number(process.argv[1]))', '3']),
    ).toBe(3);
    await expect(cli.run(['naredba-koja-ne-postoji-xyz'])).rejects.toThrow(/nije pronađena/);

    // nigdje u ~/.imora ni u direktoriju projekta nema vrijednosti tajne
    const datoteke = async (dir: string): Promise<string[]> =>
      (await readdir(dir, { withFileTypes: true, recursive: true }))
        .filter((d) => d.isFile())
        .map((d) => join(d.parentPath, d.name));
    for (const d of await datoteke(tmp))
      expect(await readFile(d, 'utf8'), d).not.toContain('KANARINAC');
  });

  it('član s pravom čitanja: provjera Anina ključa u terminalu, run radi, set ne', async () => {
    // Ana dodaje Marka s ulogom čitanje (kao u webu, uz provjeru ključa)
    const ana = new Imora({ adresa });
    const markoWeb = new Imora({ adresa });
    const markoSk = await markoWeb.registriraj('marko@imora.hr', 'marko-lozinka');
    await markoWeb.prijavi('marko@imora.hr', 'marko-lozinka', markoSk);
    await ana.prijavi('ana@imora.hr', 'ana-lozinka', procitajSecretKey(secretKey));
    const [org] = await ana.organizacije();
    const orgId = (org as { id: string }).id;
    await ana.dodajClanaOrganizacije(orgId, 'marko@imora.hr');
    const [projekt] = await ana.projekti(orgId);
    const projektId = (projekt as { id: string }).id;
    const sef = (await ana.sefovi(projektId)).find((s) => s.naziv === 'Produkcija');
    const marko = await ana.osoba({ email: 'marko@imora.hr' });
    await ana.potvrdiOsobu(marko);
    await ana.dodajUSef((sef as { id: string }).id, marko.userId, 'citanje');
    // Marko u CLI-ju: sef je zaključan Aninim ključem, koji još nije provjerio
    const prvi = napravi({
      odgovori: ['marko@imora.hr', 'marko-lozinka', zapisiSecretKey(markoSk), 'Ne'],
    });
    await prvi.cli.login();
    await expect(prvi.cli.setup()).rejects.toThrow(/nema sefova koje možeš otvoriti/);
    // terminal pokazuje isti broj koji Ana vidi za Marka
    expect(prvi.poruke.join('\n')).toContain(marko.sigurnosniBroj);
    expect(await new Mapa(join(tmp, '.imora')).poznatiKljucevi()).toEqual({}); // "Ne": ništa zapamćeno

    // drugi put potvrdi: ključ se zapamti u ~/.imora/poznati-kljucevi.json i sef se otvori
    const { cli } = napravi({ odgovori: ['marko-lozinka', 'Da'] });
    await cli.setup();
    expect(Object.keys(await new Mapa(join(tmp, '.imora')).poznatiKljucevi())).toHaveLength(1);
    expect(
      await cli.run([process.execPath, '-e', 'process.exit(process.env.DATABASE_URL ? 0 : 1)']),
    ).toBe(0);
    await expect(cli.set(['X=1'])).rejects.toThrow(/samo pravo čitanja/);
  });

  it('log: administrator vidi dnevnik sefa, vlasnik i organizacije; bez vrijednosti tajni', async () => {
    const spremiste = await prijavljenIPovezan();
    const { cli, izlaz } = napravi({ spremiste });
    await cli.set(['PORT=4000']);
    await cli.log();
    const sefa = izlaz.join('\n');
    expect(sefa).toMatch(/ana@imora.hr {2}izmjena_sefa v3/);
    expect(sefa).toMatch(/citanje_sefa/);
    expect(sefa).not.toMatch(/KANARINAC|4000/);
    izlaz.length = 0;
    await cli.log({ organizacija: true, koliko: '5' });
    expect(izlaz).toHaveLength(5);
    expect(izlaz.join('\n')).toMatch(/\[Produkcija\]/); // naziv sefa dopisuje klijent
  });

  it('servisni token: stroj bez prijave i bez .imora.json pokreće run; IMORA_TOKEN ne ide djetetu', async () => {
    const spremiste = await prijavljenIPovezan();
    const admin = napravi({ spremiste });
    await admin.cli.tokenNovi('radnik', { dana: 30 });
    const zapis = admin.izlaz.at(-1) ?? '';
    expect(zapis).toMatch(/^imora_st_/);
    expect(admin.poruke.join(' ')).toMatch(/Prikazuje se samo sada/);
    await expect(admin.cli.tokenNovi('x', { dana: 400 })).rejects.toThrow(/do 365/);

    // stroj: prazna mapa, bez računa, bez terminala; samo IMORA_TOKEN i IMORA_ADRESA
    const prazna = await mkdtemp(join(tmpdir(), 'imora-stroj-'));
    process.env.IMORA_TOKEN = zapis; // kao na stroju: token je u okružju CLI-ja
    try {
      const stroj = napravi({ cwd: prazna, bezTerminala: true, token: zapis });
      const provjera = `process.exit(process.env.DATABASE_URL === ${JSON.stringify(KANARINAC)} && !process.env.IMORA_TOKEN ? 5 : 1)`;
      expect(await stroj.cli.run([process.execPath, '-e', provjera])).toBe(5);
      await stroj.cli.get('DATABASE_URL');
      expect(stroj.izlaz).toEqual([KANARINAC]);
      await expect(stroj.cli.ls({ sef: 'Razvoj' })).rejects.toThrow(/samo sef za koji/);

      // pravi proces, kao na stroju: nitko prije nije pokrenuo libsodium (greška koju test u istom procesu ne vidi)
      const { stdout } = await izvrsi(
        process.execPath,
        [
          '--import',
          import.meta.resolve('tsx'),
          join(import.meta.dirname, '../src/index.ts'),
          'get',
          'DATABASE_URL',
        ],
        { cwd: prazna, env: { ...process.env, IMORA_TOKEN: zapis, IMORA_ADRESA: adresa } },
      );
      expect(stdout.trim()).toBe(KANARINAC);

      // env za docker --env-file: jedan red po tajni; višeredni PEM se preskače (Docker ga ne podržava)
      await admin.cli.set(['POTPIS_PEM=-----BEGIN-----\nabc\n-----END-----']);
      stroj.izlaz.length = 0;
      await stroj.cli.env();
      expect(stroj.izlaz).toEqual([`DATABASE_URL=${KANARINAC}`]);
      expect(stroj.poruke.join(' ')).toMatch(/Preskačem višeredne .*POTPIS_PEM/);

      await admin.cli.tokenLs();
      expect(admin.izlaz.at(-1)).toMatch(/radnik {2}do .* zadnja upotreba \d{4}-/);
      const id = (admin.izlaz.at(-1) ?? '').split(' ')[0] ?? '';
      await admin.cli.tokenOpozovi(id);
      await expect(stroj.cli.run([process.execPath, '-e', '0'])).rejects.toThrow(/ne vrijedi/);
      expect(await stroj.cli.nevaljanaSesija(new Error())).toBe(false);
    } finally {
      delete process.env.IMORA_TOKEN;
      await rm(prazna, { recursive: true, force: true });
    }
  });

  it('Vault ne odgovara: ls, get i run iz spremljene kopije (sesija ili lozinka); set ne radi', async () => {
    const spremiste = await prijavljenIPovezan();
    await napravi({ spremiste }).cli.ls(); // čitanje dok Vault radi sprema kopiju (samo šifrat)
    const ugasen = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;

    // sesija u keychainu još vrijedi: bez ikakvog pitanja
    const a = napravi({ spremiste, fetch: ugasen, bezTerminala: true });
    await a.cli.get('DATABASE_URL');
    expect(a.izlaz).toEqual([KANARINAC]);
    expect(a.poruke.join(' ')).toMatch(
      /Vault ne odgovara: koristim kopiju sefa Produkcija .*verzija 2/,
    );
    expect(
      await a.cli.run([
        process.execPath,
        '-e',
        `process.exit(process.env.DATABASE_URL === ${JSON.stringify(KANARINAC)} ? 4 : 1)`,
      ]),
    ).toBe(4);
    await expect(a.cli.set(['NOVO=1'])).rejects.toThrow();
    await expect(a.cli.ls({ sef: 'Razvoj' })).rejects.toThrow(/samo povezani sef/);

    // sesija istekla (prazan keychain): lozinka jednom, otvara se lokalno; kriva lozinka ne otvara
    const b = napravi({
      spremiste: new MemorijskaSesija(),
      fetch: ugasen,
      odgovori: ['ana-lozinka'],
    });
    await b.cli.get('DATABASE_URL');
    expect(b.izlaz).toEqual([KANARINAC]);
    expect(b.ostalo).toEqual([]); // pitao je samo jednom
    const c = napravi({
      spremiste: new MemorijskaSesija(),
      fetch: ugasen,
      odgovori: ['kriva-lozinka'],
    });
    await expect(c.cli.get('DATABASE_URL')).rejects.toThrow(/Kriva lozinka/);

    // bez kopije (drugi sef nikad pročitan na ovom uređaju): jasna poruka
    await rm(join(tmp, '.imora', 'offline'), { recursive: true });
    await expect(a.cli.get('DATABASE_URL')).rejects.toThrow(/nema spremljene kopije/);
  });

  it('supabase: usporedba i slanje po SHA-256, bez SUPABASE_* i bez ijedne vrijednosti u ispisu', async () => {
    const spremiste = await prijavljenIPovezan();
    await napravi({ spremiste }).cli.set([
      'SUPABASE_ACCESS_TOKEN=sbp_test',
      'API_KEY=api-KANARINAC',
    ]);

    // lažni Management API: sprema vrijednosti, a vraća samo SHA-256 (kao pravi)
    const naSupabaseu = new Map([
      ['SUPABASE_URL', 'https://x.supabase.co'],
      ['STARO', 'samo-ovdje'],
      ['DATABASE_URL', 'stara-vrijednost'],
    ]);
    const prave = fetch;
    const lazni = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (!u.startsWith('https://api.supabase.com/')) return prave(url, init);
      expect(u).toBe('https://api.supabase.com/v1/projects/abcdefghijklmnopqrst/secrets');
      if (
        (init?.headers as Record<string, string> | undefined)?.authorization !== 'Bearer sbp_test'
      )
        return new Response('{}', { status: 401 });
      if (init?.method === 'POST')
        for (const t of JSON.parse(String(init.body)) as { name: string; value: string }[])
          naSupabaseu.set(t.name, t.value);
      const popis = [...naSupabaseu].map(([name, v]) => ({
        name,
        value: createHash('sha256').update(v).digest('hex'),
      }));
      return Response.json(popis);
    }) as typeof fetch;

    const a = napravi({ spremiste, fetch: lazni });
    await a.cli.supabaseUsporedi({ projekt: 'abcdefghijklmnopqrst' });
    expect(a.izlaz).toEqual([
      'RAZLIČITO (1): DATABASE_URL',
      'samo u Vaultu (1): API_KEY',
      'samo na Supabaseu (1): STARO',
    ]);

    await a.cli.supabasePosalji({ projekt: 'abcdefghijklmnopqrst', da: true });
    expect(naSupabaseu.get('DATABASE_URL')).toBe(KANARINAC);
    expect(naSupabaseu.get('API_KEY')).toBe('api-KANARINAC');
    expect(naSupabaseu.has('SUPABASE_ACCESS_TOKEN')).toBe(false); // pristupni token ne ide funkcijama
    expect(naSupabaseu.get('STARO')).toBe('samo-ovdje'); // ništa se ne briše
    await a.cli.supabasePosalji({ projekt: 'abcdefghijklmnopqrst', da: true });
    expect(a.poruke.join(' ')).toMatch(/već ima iste vrijednosti/);

    a.izlaz.length = 0;
    // naziv sefa iz terminala: velika slova, razmak i rastavljeno slovo (NFD) ne smetaju
    await a.cli.supabaseTrazi({ projekt: 'abcdefghijklmnopqrst', sef: [' produkcija '] });
    a.izlaz.length = 0;
    await expect(a.cli.ls({ sef: 'Računi'.normalize('NFD') })).rejects.toThrow(
      /nema sefa "Računi".*Tvoji sefovi u projektu:.*"Produkcija"/,
    );
    await a.cli.supabaseTrazi({ projekt: 'abcdefghijklmnopqrst', sef: ['Produkcija'] });
    expect(a.izlaz).toContain('API_KEY  = Produkcija/API_KEY');
    expect(a.izlaz).toContain('STARO  — nema u Vaultu');
    expect([...a.izlaz, ...a.poruke].join('\n')).not.toContain('KANARINAC');
  });

  it('github: tajne šifrirane javnim ključem repoa; bez GITHUB_* i bez ijedne vrijednosti u ispisu', async () => {
    const spremiste = await prijavljenIPovezan();
    await napravi({ spremiste }).cli.set(['GITHUB_TOKEN=ghp_test', 'API_KEY=api-KANARINAC']);

    // lažni GitHub: ima par ključeva repoa i otvara zapečaćene kutije, kao pravi
    await sodium.ready;
    const repoKljuc = sodium.crypto_box_keypair();
    const naGithubu = new Map([['STARO', 'samo-ovdje']]);
    const prave = fetch;
    const lazni = (async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (!u.startsWith('https://api.github.com/')) return prave(url, init);
      if (
        (init?.headers as Record<string, string> | undefined)?.authorization !== 'Bearer ghp_test'
      )
        return new Response('{}', { status: 401 });
      const osnova = 'https://api.github.com/repos/imora/gymapp/actions/secrets';
      if (u === `${osnova}/public-key`)
        return Response.json({
          key_id: 'k1',
          key: sodium.to_base64(repoKljuc.publicKey, sodium.base64_variants.ORIGINAL),
        });
      if (u === `${osnova}?per_page=100`)
        return Response.json({
          secrets: [...naGithubu.keys()].map((name) => ({
            name,
            updated_at: '2026-12-05T00:00:00Z',
          })),
        });
      if (init?.method === 'PUT' && u.startsWith(`${osnova}/`)) {
        const t = JSON.parse(String(init.body)) as { encrypted_value: string; key_id: string };
        expect(t.key_id).toBe('k1');
        expect(t.encrypted_value).not.toContain('KANARINAC'); // u zahtjevu je šifrat, ne vrijednost
        const otvoreno = sodium.crypto_box_seal_open(
          sodium.from_base64(t.encrypted_value, sodium.base64_variants.ORIGINAL),
          repoKljuc.publicKey,
          repoKljuc.privateKey,
        );
        naGithubu.set(decodeURIComponent(u.slice(osnova.length + 1)), sodium.to_string(otvoreno));
        return new Response(null, { status: 201 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    const a = napravi({ spremiste, fetch: lazni });
    await a.cli.githubUsporedi({ repo: 'imora/gymapp' });
    expect(a.izlaz).toEqual([
      'samo u Vaultu (2): API_KEY, DATABASE_URL',
      'samo na GitHubu (1): STARO',
    ]);

    await a.cli.githubPosalji({ repo: 'imora/gymapp', da: true });
    expect(naGithubu.get('API_KEY')).toBe('api-KANARINAC');
    expect(naGithubu.get('DATABASE_URL')).toBe(KANARINAC);
    expect(naGithubu.has('GITHUB_TOKEN')).toBe(false); // GitHub ih ne dopušta, a token se ne šalje
    expect(naGithubu.get('STARO')).toBe('samo-ovdje'); // ništa se ne briše
    expect([...a.izlaz, ...a.poruke].join('\n')).not.toContain('KANARINAC');
    await expect(
      napravi({ spremiste, fetch: lazni }).cli.githubPosalji({ repo: 'kriv repo', da: true }),
    ).rejects.toThrow(/vlasnik\/ime/);
  });

  it('logout briše sesiju; --zaboravi-uredaj briše i Secret Key', async () => {
    const spremiste = await prijavljenIPovezan();
    const { cli } = napravi({ spremiste });
    await cli.logout();
    expect(await spremiste.procitaj(adresa)).toBeUndefined();
    const mapa = new Mapa(join(tmp, '.imora'));
    expect(await mapa.secretKey()).toBeDefined();
    await cli.logout(true);
    expect(await mapa.secretKey()).toBeUndefined();
  });
});
