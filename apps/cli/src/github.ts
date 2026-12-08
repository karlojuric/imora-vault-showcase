// Integracija s GitHubom: tajne za GitHub Actions iz Vaulta (izvor istine) u repo.
//
// Za razliku od Supabasea, GitHub ne vraća ni hash vrijednosti, samo nazive i vrijeme izmjene; tajne su
// "samo za pisanje". Zato se ne može znati je li vrijednost na GitHubu ista, pa `posalji` šalje sve tajne
// iz sefa (ponovno slanje iste vrijednosti ništa ne mijenja).
//
// Slanje: GitHub daje javni ključ repoa (X25519), a svaka vrijednost se šifrira zapečaćenom kutijom
// (crypto_box_seal) prije slanja. Otvara je samo GitHub, u trenutku kad pokreće radni tok.
// Odluka (5. 12.): Vault puni GitHub, a radni tokovi se ne mijenjaju, pa backup i objava rade i kad Vault ne radi.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { init, zapecati } from '@imora/crypto';
import { izBase64, uBase64 } from '@imora/shared';

const API = 'https://api.github.com';

/** GitHub ne dopušta nazive koji počinju s GITHUB_; a token za pristup GitHubu se ne šalje u Actions. */
export const NE_SALJE_SE = /^(GITHUB_|GH_TOKEN$)/;

/**
 * Token za GitHub API: iz sefa (GITHUB_TOKEN), iz okružja (GH_TOKEN, GITHUB_TOKEN) ili iz prijavljenog `gh` alata.
 * Treba pravo "Secrets: write" na repou.
 */
export const githubToken = async (izSefa?: string) => {
  const t = izSefa ?? process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  if (t) return t;
  try {
    const { stdout } = await promisify(execFile)('gh', ['auth', 'token'], { windowsHide: true });
    if (stdout.trim()) return stdout.trim();
  } catch {}
  throw new Error('Treba GITHUB_TOKEN (u sefu ili okružju) ili prijava u gh (gh auth login).');
};

export class GithubRepo {
  constructor(
    private readonly token: string,
    private readonly repo: string,
    private readonly f: typeof fetch = fetch,
  ) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`Repo se piše vlasnik/ime: ${repo}`);
  }

  private async zahtjev(metoda: 'GET' | 'PUT', put: string, tijelo?: unknown) {
    const odg = await this.f(`${API}/repos/${this.repo}/actions/secrets${put}`, {
      method: metoda,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'imora-vault',
        ...(tijelo ? { 'content-type': 'application/json' } : {}),
      },
      body: tijelo ? JSON.stringify(tijelo) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    if (odg.status === 401) throw new Error('GitHub je odbio token (istekao ili kriv)');
    if (odg.status === 403 || odg.status === 404)
      throw new Error(`GitHub: nema prava na tajne repoa ${this.repo} (treba Secrets: write)`);
    if (!odg.ok) throw new Error(`GitHub: greška ${odg.status}`);
    return odg;
  }

  /** naziv → vrijeme zadnje izmjene (vrijednosti GitHub ne vraća) */
  async nazivi(): Promise<Map<string, string>> {
    const r = (await (await this.zahtjev('GET', '?per_page=100')).json()) as {
      secrets: { name: string; updated_at: string }[];
    };
    return new Map(r.secrets.map((s) => [s.name, s.updated_at]));
  }

  /** Šifrira svaku vrijednost javnim ključem repoa i postavlja je; ostale tajne ne dira. */
  async postavi(parovi: { name: string; value: string }[]) {
    await init(); // libsodium mora biti učitan prije crypto_box_seal
    const kljuc = (await (await this.zahtjev('GET', '/public-key')).json()) as {
      key_id: string;
      key: string;
    };
    const javni = izBase64(kljuc.key);
    for (const p of parovi) {
      const sifrat = zapecati(new TextEncoder().encode(p.value), javni);
      await this.zahtjev('PUT', `/${encodeURIComponent(p.name)}`, {
        encrypted_value: uBase64(sifrat),
        key_id: kljuc.key_id,
      });
    }
  }
}
