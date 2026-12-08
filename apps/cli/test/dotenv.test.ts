// Čitanje .env datoteka kakve stvarno postoje (Expo .env.local, radnik.env, PEM ključevi u navodnicima).
import { describe, expect, it } from 'vitest';
import { procitajDotenv } from '../src/dotenv';

const parovi = (tekst: string) =>
  Object.fromEntries(procitajDotenv(tekst).parovi.map((p) => [p.naziv, p.vrijednost]));

describe('procitajDotenv', () => {
  it('komentari, prazni redovi, export, razmaci oko =', () => {
    expect(
      parovi('# komentar\n\nexport A=1\n  B = dva  \nC=\nEXPO_PUBLIC_URL=https://x.supabase.co\n'),
    ).toEqual({ A: '1', B: 'dva', C: '', EXPO_PUBLIC_URL: 'https://x.supabase.co' });
  });

  it('# je komentar tek iza razmaka, pa lozinka s # ostaje cijela', () => {
    expect(parovi('LOZINKA=ab#cd # stara\nURL=postgres://u:p#1@h/db')).toEqual({
      LOZINKA: 'ab#cd',
      URL: 'postgres://u:p#1@h/db',
    });
  });

  it('dvostruki navodnici: escape nizovi i višeredna vrijednost (PEM)', () => {
    const pem = '-----BEGIN PRIVATE KEY-----\nMC4CAQ\n-----END PRIVATE KEY-----';
    expect(
      parovi(
        `KLJUC="-----BEGIN PRIVATE KEY-----\nMC4CAQ\n-----END PRIVATE KEY-----"\nRED="a\\nb \\"c\\" # nije komentar"\nNAKON=1`,
      ),
    ).toEqual({ KLJUC: pem, RED: 'a\nb "c" # nije komentar', NAKON: '1' });
  });

  it('jednostruki navodnici su doslovni', () => {
    expect(parovi("A='x\\ny $HOME'")).toEqual({ A: 'x\\ny $HOME' });
  });

  it('Windows: BOM i CRLF', () => {
    expect(parovi('﻿A=1\r\nB=2\r\n')).toEqual({ A: '1', B: '2' });
  });

  it('neispravni redovi i nezatvoreni navodnici javljaju se s brojem reda, ostalo se čita', () => {
    const r = procitajDotenv('A=1\nnije par\nB="otvoren\nC=3');
    expect(r.parovi.map((p) => p.naziv)).toEqual(['A']);
    expect(r.greske).toEqual([
      'red 2: nije NAZIV=vrijednost',
      'red 3: B nema zatvarajući navodnik',
    ]);
  });
});
