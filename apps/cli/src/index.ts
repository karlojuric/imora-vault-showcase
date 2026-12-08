// Ulaz alata naredbenog retka imora-vault (ADR-0008): commander za naredbe, @clack/prompts za unos.
import { cancel, isCancel, password, select, text } from '@clack/prompts';
import { Command } from 'commander';
import paket from '../package.json' with { type: 'json' };
import { Cli, type Upit } from './cli';
import { Mapa } from './mapa';
import { spremisteZaSustav } from './sesija';

const odgovor = (v: string | symbol): string => {
  if (isCancel(v)) {
    cancel('Prekinuto.');
    process.exit(130);
  }
  return v as string; // isCancel je isključio prekid
};

// pitanja samo kad postoji terminal; u CI-ju naredba javi što nedostaje umjesto da čeka unos
const upit: Upit | undefined = process.stdin.isTTY
  ? {
      tekst: async (message, zadano) =>
        odgovor(
          await text({
            message,
            initialValue: zadano,
            validate: (v) => (v?.trim() ? undefined : 'Obavezno'),
          }),
        ),
      tajno: async (message) => odgovor(await password({ message, mask: '•' })),
      odaberi: async (message, opcije) =>
        odgovor(
          await select({
            message,
            options: opcije.map((o) => ({ value: o.vrijednost, label: o.oznaka })),
          }),
        ),
    }
  : undefined;

const { spremiste, keychain } = spremisteZaSustav();
const cli = new Cli({
  mapa: new Mapa(),
  spremiste,
  upit,
  cwd: process.cwd(),
  adresa: process.env.IMORA_ADRESA,
  token: process.env.IMORA_TOKEN,
  ispis: {
    info: (t) => console.error(t),
    upozori: (t) => console.error(`⚠ ${t}`),
    ispisi: (t) => console.log(t),
  },
});
// stroj sa servisnim tokenom ne treba keychain: nema sesije koju bi pamtio
if (!keychain && !process.env.IMORA_TOKEN)
  console.error(
    '⚠ OS keychain nije dostupan: sesija se ne pamti, lozinka se traži pri svakoj naredbi.',
  );

/** iz package.json, da se `--version` i ime paketa iz izdanja ne razilaze */
const VERZIJA = paket.version;

const sef = ['--sef <naziv>', 'drugi sef istog projekta umjesto povezanog'] as const;

const program = new Command()
  .name('imora-vault')
  .description('Tajne tima, šifrirane na tvom uređaju. Pokretanje aplikacija bez .env datoteke.')
  .version(VERZIJA)
  .enablePositionalOptions();

program
  .command('login')
  .description('prijava; na novom uređaju traži i Secret Key iz kompleta za hitne slučajeve')
  .option('--email <email>')
  .option(
    '--adresa <url>',
    'adresa poslužitelja, npr. vault.example.com (bez nje pita; razvoj: localhost:3000)',
  )
  .option('--trajanje <sati>', 'koliko sati vrijedi sesija, od 1 do 12 (zadano 10)', Number)
  .action((o) => cli.login(o));

program
  .command('logout')
  .description('briše sesiju iz keychaina')
  .option('--zaboravi-uredaj', 'obriši i Secret Key s ovog uređaja')
  .action((o) => cli.logout(Boolean(o.zaboraviUredaj)));

program
  .command('whoami')
  .description('tko je prijavljen i koliko još traje sesija')
  .action(() => cli.whoami());

program
  .command('provjeri')
  .description('usporedi sigurnosni broj s osobom (prije dijeljenja ili kad ti je dala sef)')
  .argument('<email>')
  .action((email) => cli.provjeri(email));

program
  .command('setup')
  .description('poveži ovaj direktorij sa sefom (.imora.json)')
  .action(() => cli.setup());

program
  .command('ls')
  .description('nazivi tajni u sefu, bez vrijednosti')
  .option(...sef)
  .option(
    '--prihvati-stariju',
    'prihvati stariju verziju sefa od zapamćene (samo kad je Vault potvrđeno vraćen iz sigurnosne kopije)',
  )
  .action((o) => cli.ls(o));

program
  .command('get')
  .description('vrijednost jedne tajne na stdout')
  .argument('<naziv>')
  .option(...sef)
  .action((naziv, o) => cli.get(naziv, o));

program
  .command('env')
  .description('cijeli sef kao NAZIV=vrijednost (za docker --env-file na stroju, ADR-0009)')
  .option(...sef)
  .action((o) => cli.env(o));

program
  .command('set')
  .description('NAZIV=vrijednost … ili samo NAZIV za skriveni unos')
  .argument('<parovi...>')
  .option(...sef)
  .action((parovi, o) => cli.set(parovi, o));

program
  .command('import')
  .description('uvoz tajni iz .env datoteke u sef (pokaže promjene i pita za potvrdu)')
  .argument('<datoteka>')
  .option(...sef)
  .option('--da', 'bez pitanja (skripte)')
  .action((datoteka, o) => cli.import(datoteka, o));

program
  .command('unset')
  .description('obriši tajne iz sefa')
  .argument('<nazivi...>')
  .option(...sef)
  .action((nazivi, o) => cli.unset(nazivi, o));

program
  .command('log')
  .description('dnevnik pristupa povezanog sefa (administrator) ili organizacije (vlasnik), UTC')
  .option(...sef)
  .option('--organizacija', 'cijela organizacija umjesto jednog sefa')
  .option('--od <datum>', 'od dana, npr. 2026-12-01')
  .option('--do <datum>', 'do dana, uključivo')
  .option('--koliko <broj>', 'koliko najnovijih upisa (zadano 30)')
  .action((o) => cli.log(o));

const supabase = program
  .command('supabase')
  .description('tajne Supabase Edge funkcija: Vault je izvor istine (usporedba po SHA-256)');
const projekt = ['--projekt <ref>', 'ref projekta na Supabaseu (20 znakova)'] as const;

supabase
  .command('usporedi')
  .description('isto / različito / samo u Vaultu / samo na Supabaseu, bez ispisa vrijednosti')
  .requiredOption(...projekt)
  .option(...sef)
  .action((o) => cli.supabaseUsporedi(o));

supabase
  .command('posalji')
  .description('nove i promijenjene tajne iz sefa na Supabase (pita za potvrdu); ništa ne briše')
  .requiredOption(...projekt)
  .option(...sef)
  .option('--da', 'bez pitanja (skripte)')
  .action((o) => cli.supabasePosalji(o));

supabase
  .command('trazi')
  .description('koje tajne funkcija već imamo u sefovima (iste vrijednosti po SHA-256)')
  .requiredOption(...projekt)
  .option(
    '--sef <naziv>',
    'sef u kojem se traži (može više puta)',
    (v: string, p: string[]) => [...p, v],
    [] as string[],
  )
  .action((o) => cli.supabaseTrazi(o));

const github = program
  .command('github')
  .description('tajne za GitHub Actions: Vault je izvor istine (šifrirano javnim ključem repoa)');
const repo = ['--repo <vlasnik/ime>', 'GitHub repo, npr. imora/gymapp'] as const;

github
  .command('usporedi')
  .description('nazivi u oba / samo u Vaultu / samo na GitHubu (GitHub vrijednosti ne vraća)')
  .requiredOption(...repo)
  .option(...sef)
  .action((o) => cli.githubUsporedi(o));

github
  .command('posalji')
  .description('sve tajne iz sefa u GitHub Actions (pita za potvrdu); ništa ne briše')
  .requiredOption(...repo)
  .option(...sef)
  .option('--da', 'bez pitanja (skripte)')
  .action((o) => cli.githubPosalji(o));

const token = program
  .command('token')
  .description('servisni tokeni: stroj (radnik, CI) čita jedan sef bez lozinke (ADR-0009)');

token
  .command('novi')
  .description('novi token za povezani sef (administrator); prikazuje se samo jednom')
  .argument('<naziv>', 'npr. "radnik na poslužitelju" ili "GitHub CI"')
  .option(...sef)
  .option('--dana <broj>', 'koliko dana vrijedi, do 365 (zadano 90)', Number)
  .action((naziv, o) => cli.tokenNovi(naziv, o));

token
  .command('ls')
  .description('tokeni povezanog sefa: naziv, rok, zadnja upotreba')
  .option(...sef)
  .action((o) => cli.tokenLs(o));

token
  .command('opozovi')
  .description('poslužitelj tokenu odmah prestaje davati sef')
  .argument('<id>')
  .option(...sef)
  .action((id, o) => cli.tokenOpozovi(id, o));

program
  .command('run')
  .description('pokreni naredbu s tajnama u varijablama okružja: imora-vault run -- npm start')
  .option(...sef)
  .argument('<naredba...>')
  .passThroughOptions() // sve iza naredbe pripada njoj, ne nama (npr. run -- node app.js --port 3000)
  .action(async (naredba, o) => {
    process.exitCode = await cli.run(naredba, o);
  });

try {
  await program.parseAsync();
} catch (g) {
  if (await cli.nevaljanaSesija(g))
    console.error('Sesija više ne vrijedi. Pokreni: imora-vault login');
  // Node za svaku mrežnu grešku kaže samo "fetch failed"; korisniku treba što učiniti
  else if (g instanceof TypeError && /fetch failed/i.test(g.message))
    console.error(
      'Greška: ne mogu doći do Vaulta. Provjeri vezu; adresu pokazuje imora-vault whoami.',
    );
  else console.error(`Greška: ${(g as Error).message}`);
  process.exitCode = 1;
}
