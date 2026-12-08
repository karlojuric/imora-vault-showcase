// Tablice baze (docs/dizajn/02-model-podataka.md); komentar uz stupac kaže što poslužitelj vidi.

import { RADNJE } from '@imora/shared';
import {
  bigserial,
  customType,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/** bytea ↔ Uint8Array (Drizzle nema ugrađen tip za binarne podatke). */
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (v) => Buffer.from(v),
  fromDriver: (v) => new Uint8Array(v),
});

export const korisnik = pgTable('korisnik', {
  id: bytea('id').primaryKey(), //                                  16 B, generira klijent
  email: text('email').notNull().unique(), //                        čitljivo
  sol: bytea('sol').notNull(), //                                    javno
  authHash: bytea('auth_hash').notNull(), //                         BLAKE2b(authKey), nikad authKey
  javniKljuc: bytea('javni_kljuc').notNull(), //                     javno
  zakljucaniPrivatni: bytea('zakljucani_privatni').notNull(), //     šifrat (masterKey)
  kreiran: timestamp('kreiran', { withTimezone: true }).notNull().defaultNow(),
});

export const ulogaOrganizacije = pgEnum('uloga_organizacije', ['vlasnik', 'clan']);
export const ulogaSefa = pgEnum('uloga_sefa', ['administrator', 'pisanje', 'citanje']);

export const organizacija = pgTable('organizacija', {
  id: uuid('id').primaryKey().defaultRandom(),
  naziv: text('naziv').notNull(), //                                 čitljivo, svjesno (ADR-0006)
  kreirana: timestamp('kreirana', { withTimezone: true }).notNull().defaultNow(),
});

export const clanOrganizacije = pgTable(
  'clan_organizacije',
  {
    organizacijaId: uuid('organizacija_id')
      .notNull()
      .references(() => organizacija.id, { onDelete: 'cascade' }),
    korisnikId: bytea('korisnik_id')
      .notNull()
      .references(() => korisnik.id),
    uloga: ulogaOrganizacije('uloga').notNull(),
    dodan: timestamp('dodan', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizacijaId, t.korisnikId] })],
);

export const projekt = pgTable('projekt', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizacijaId: uuid('organizacija_id')
    .notNull()
    .references(() => organizacija.id, { onDelete: 'cascade' }),
  naziv: text('naziv').notNull(), //                                 čitljivo, svjesno (ADR-0006)
});

export const sef = pgTable('sef', {
  id: uuid('id').primaryKey(), //                                   generira klijent, ulazi u AD
  projektId: uuid('projekt_id')
    .notNull()
    .references(() => projekt.id, { onDelete: 'cascade' }),
  nazivSifrat: bytea('naziv_sifrat').notNull(), //                   šifrat (ključ sefa)
  verzija: integer('verzija').notNull(), //                          raste za 1 pri svakoj izmjeni (ADR-0003)
  generacijaKljuca: integer('generacija_kljuca').notNull().default(1), // raste pri opozivu
  objekt: text('objekt').notNull(), //                               v/<32 hex>.bin na QStorageu
  velicina: integer('velicina').notNull(), //                        višekratnik 1 KiB + 41 B
  izmijenjen: timestamp('izmijenjen', { withTimezone: true }).notNull().defaultNow(),
});

export const clanstvoSefa = pgTable(
  'clanstvo_sefa',
  {
    sefId: uuid('sef_id')
      .notNull()
      .references(() => sef.id, { onDelete: 'cascade' }),
    korisnikId: bytea('korisnik_id')
      .notNull()
      .references(() => korisnik.id),
    uloga: ulogaSefa('uloga').notNull(),
    zakljucaniKljuc: bytea('zakljucani_kljuc').notNull(), //          crypto_box, 73 B (ADR-0002)
    generacijaKljuca: integer('generacija_kljuca').notNull(),
    dodao: bytea('dodao')
      .notNull()
      .references(() => korisnik.id), //                              pošiljatelj ključa
  },
  (t) => [primaryKey({ columns: [t.sefId, t.korisnikId] })],
);

/**
 * Servisni token (ADR-0009): čita jedan sef bez osobe. Briše se pri opozivu u sefu, jer je zaključan
 * za staru generaciju ključa, a novu ga ne može dobiti (u sebi nosi javni ključ administratora koji ga je napravio).
 */
export const servisniToken = pgTable('servisni_token', {
  id: uuid('id').primaryKey(), //                                   generira klijent
  sefId: uuid('sef_id')
    .notNull()
    .references(() => sef.id, { onDelete: 'cascade' }),
  naziv: text('naziv').notNull(), //                                 npr. "radnik na poslužitelju"; vidi ga administrator
  javniKljuc: bytea('javni_kljuc').notNull(),
  hashTajne: bytea('hash_tajne').notNull(), //                       BLAKE2b; tajna se ne sprema
  zakljucaniKljuc: bytea('zakljucani_kljuc').notNull(), //           ključ sefa za javni ključ tokena (73 B)
  generacijaKljuca: integer('generacija_kljuca').notNull(),
  dodao: bytea('dodao')
    .notNull()
    .references(() => korisnik.id),
  napravljen: timestamp('napravljen', { withTimezone: true }).notNull().defaultNow(),
  istjece: timestamp('istjece', { withTimezone: true }).notNull(),
  zadnjaUpotreba: timestamp('zadnja_upotreba', { withTimezone: true }),
});

export const radnja = pgEnum('radnja', RADNJE); // popis u @imora/shared, isti za klijente

export const dnevnikPristupa = pgTable(
  'dnevnik_pristupa',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    organizacijaId: uuid('organizacija_id'), //                       null za prijavu; bez FK, dnevnik nadživi brisanje
    korisnikId: bytea('korisnik_id')
      .notNull()
      .references(() => korisnik.id),
    radnja: radnja('radnja').notNull(),
    sefId: uuid('sef_id'),
    verzija: integer('verzija'),
    /** na koga se radnja odnosi: dodani, uklonjeni, kome je promijenjena uloga. Bez FK, kao i organizacija. */
    cilj: bytea('cilj'),
    /** servisni token (čitanje, izrada, opoziv); bez FK, upis ostaje i kad se token obriše */
    tokenId: uuid('token_id'),
    vrijeme: timestamp('vrijeme', { withTimezone: true }).notNull().defaultNow(),
    // namjerno nema IP adrese (ADR-0006)
  },
  // dnevnik se čita od najnovijeg: po organizaciji (vlasnik) i po sefu (administrator)
  (t) => [
    index('dnevnik_organizacija').on(t.organizacijaId, t.id),
    index('dnevnik_sef').on(t.sefId, t.id),
  ],
);
