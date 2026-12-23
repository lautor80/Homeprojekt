/**
 * Datenauskunft (Art. 15 DSGVO) und Löschfristen – Lesen aus der Datenbank.
 *
 * Die Auskunft liest je Quelle des Registers (register.ts) die Zeilen zur Adressnummer des Mitglieds, zu seinen
 * Portal-Benutzern (tco.mitglied_benutzer) bzw. zu seiner E-Mail-Adresse. Die Löschfristen sind eine reine Auswertung:
 * hier wird nichts gelöscht oder anonymisiert, das macht auf Knopfdruck bereinigen.ts.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db, Verein } from '../verein.js';
import { condense, heute } from '../format.js';
import { abfrageSql, MAX_ZEILEN, QUELLEN, type BezugArt } from './register.js';
import {
  abschnittBauen, auskunftBauen, fristenOrdnen, fristZeile, istAusgetreten, quellenFuer, texteMitVorgabe, FRIST_JAHRE_STANDARD, TEXTE_STANDARD,
  type Abschnitt, type Auskunft, type AuskunftArt, type FristZeile, type Maskierer, type Texte,
} from './regeln.js';

export const P_DA = { display: 'tco.datenauskunft:display', admin: 'tco.datenauskunft:admin', bereinigen: 'tco.datenauskunft:bereinigen', selbst: 'tco.selbstauskunft:display' };

// ---------------------------------------------------------------------------------------------------------------- Einstellungen

export interface Cfg extends Texte { frist_jahre: number; wartezeit_monate: number }

/** Einstellungen; leere Texte bleiben leer (die Vorgabe steht in `standard`) */
export async function cfgLesen(db: Db): Promise<Cfg & { standard: Texte }> {
  const [c] = await db`select frist_jahre, wartezeit_monate, zwecke, empfaenger, speicherdauer, hinweis from tco.da_cfg where id = 1`;
  return {
    frist_jahre: Number(c?.frist_jahre ?? FRIST_JAHRE_STANDARD), wartezeit_monate: Number(c?.wartezeit_monate ?? 14), zwecke: c?.zwecke ?? '', empfaenger: c?.empfaenger ?? '', speicherdauer: c?.speicherdauer ?? '',
    hinweis: c?.hinweis ?? '', standard: TEXTE_STANDARD,
  };
}

export async function cfgSichern(tx: Db, c: Cfg): Promise<string> {
  await tx`update tco.da_cfg set frist_jahre = ${c.frist_jahre}, wartezeit_monate = ${c.wartezeit_monate}, zwecke = ${c.zwecke.trim()}, empfaenger = ${c.empfaenger.trim()},
                                 speicherdauer = ${c.speicherdauer.trim()}, hinweis = ${c.hinweis.trim()} where id = 1`;
  return 'Einstellungen gesichert.';
}

// ---------------------------------------------------------------------------------------------------------------- Auskunft

export interface Person { adrnr: string; name: string; geburtsdatum: string | null; anschrift: string; austritt: string | null; emails: string[]; benutzer: string[] }

export async function personLesen(db: Db, adrnr: string): Promise<Person> {
  const [m] = await db`select adrnr, vorname, nachname, geburtsdatum::text as geburtsdatum, strasse, plz, ort, email, austritt::text as austritt
                         from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.', 404);
  const benutzer = (await db`select benutzer_id::text as id from tco.mitglied_benutzer where adrnr = ${adrnr} order by angelegt_am`).map((r) => r.id as string);
  const email = String(m.email ?? '').trim().toLowerCase();
  return {
    adrnr: m.adrnr as string, name: condense(`${m.vorname ?? ''} ${m.nachname ?? ''}`) || (m.adrnr as string), geburtsdatum: (m.geburtsdatum as string | null) ?? null,
    anschrift: [condense(String(m.strasse ?? '')), condense(`${m.plz ?? ''} ${m.ort ?? ''}`)].filter(Boolean).join(', '),
    austritt: (m.austritt as string | null) ?? null,
    // ein Komma trennt die Werte in der Abfrage – Adressen mit Komma (ungültig) bleiben außen vor
    emails: email && !email.includes(',') ? [email] : [], benutzer,
  };
}

const bezugswerte = (p: Person, art: BezugArt): string[] => (art === 'adrnr' ? [p.adrnr] : art === 'benutzer' ? p.benutzer : p.emails);

/** Mitglieder zur Auswahl (alle, auch ausgetretene) */
export async function auswahlLesen(db: Db) {
  const rows = await db`select adrnr, vorname, nachname, mitglnrn, ort, austritt::text as austritt from tco.mitglieder order by nachname, vorname, adrnr`;
  return rows.map((m) => ({
    adrnr: m.adrnr as string, name: condense(`${m.nachname ?? ''}, ${m.vorname ?? ''}`).replace(/^, |,$/g, '') || (m.adrnr as string),
    info: [condense(String(m.mitglnrn ?? '')), condense(String(m.ort ?? '')), m.austritt ? `Austritt ${String(m.austritt).slice(8, 10)}.${String(m.austritt).slice(5, 7)}.${String(m.austritt).slice(0, 4)}` : '']
      .filter(Boolean).join(' · '),
  }));
}

/**
 * Auskunft zu einem Mitglied zusammenstellen.
 * `m` = Feldschutz für Bankdaten: Klartext nur mit `tco.bankdaten:display` – auch in der Selbstauskunft (wie „Meine Daten“,
 * das die eigene IBAN ebenfalls maskiert zeigt); die vollständige Fassung erzeugt, wer das Recht auf Bankdaten hat.
 */
export async function auskunftLesen(db: Db, v: Verein, adrnr: string, art: AuskunftArt, m: Maskierer, erstelltVon: string): Promise<Auskunft> {
  if (adrnr.includes(',')) throw new BusinessError('Mitglied nicht gefunden.', 404);
  const p = await personLesen(db, adrnr);
  const texte = texteMitVorgabe(await cfgLesen(db));
  const abschnitte: Abschnitt[] = [];
  for (const q of quellenFuer(QUELLEN, art)) {
    const werte = bezugswerte(p, q.art);
    const roh = werte.length ? ((await db.unsafe(abfrageSql(q, MAX_ZEILEN), [werte.join(',')])) as unknown as Record<string, unknown>[]) : [];
    abschnitte.push(abschnittBauen(q, roh, m, MAX_ZEILEN));
  }
  return auskunftBauen({
    art, erstelltAm: new Date().toISOString(), erstelltVon,
    verantwortlicher: {
      name: v.name, anschrift: [v.strasse, v.plz_ort].map((x) => (x ?? '').trim()).filter(Boolean).join(', '), ansprechpartner: (v.ansprechpartner ?? '').trim(),
      email: (v.email ?? '').trim(),
    },
    person: { adrnr: p.adrnr, name: p.name, geburtsdatum: p.geburtsdatum, anschrift: p.anschrift },
    texte, bankdatenKlar: m.klar, abschnitte,
    aufAnfrage: art === 'SELBST' ? QUELLEN.filter((q) => q.nurVerwaltung).map((q) => q.titel) : [],
  });
}

// ---------------------------------------------------------------------------------------------------------------- Protokoll

export type Format = 'ANSICHT' | 'JSON' | 'PDF';

/** jede erzeugte Auskunft protokollieren: wer, wann, für wen, in welchem Format */
export async function protokollieren(tx: Db, a: Auskunft, format: Format, wer: { id: string | null; name: string }): Promise<void> {
  await tx`insert into tco.da_protokoll (benutzer_id, benutzer, adrnr, name, art, format, bankdaten_klar, quellen, zeilen)
           values (${wer.id}, ${wer.name}, ${a.person.adrnr}, ${a.person.name}, ${a.art}, ${format}, ${a.bankdaten_klar}, ${a.summe.mit_daten}, ${a.summe.zeilen})`;
}

export async function protokollLesen(db: Db, adrnr?: string | null) {
  return db`select id::int as id, to_char(zeit at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as zeit, benutzer, adrnr, name, art, format, bankdaten_klar,
                   quellen, zeilen
              from tco.da_protokoll where ${adrnr ?? null}::text is null or adrnr = ${adrnr ?? null} order by id desc limit 1000`;
}

// ---------------------------------------------------------------------------------------------------------------- Löschfristen

export interface Fristen { heute: string; frist_jahre: number; zeilen: FristZeile[]; anzahl: { gesamt: number; abgelaufen: number; hindernis: number; laeuft: number } }

/** ausgetretene Mitglieder mit Aufbewahrungsfrist und Hinderungsgründen – nur Auswertung */
export async function fristenLesen(db: Db, h = heute()): Promise<Fristen> {
  const { frist_jahre } = await cfgLesen(db);
  const rows = await db`
    select m.adrnr, m.vorname, m.nachname, m.mitglnrn, m.austritt::text as austritt,
           (select count(*) from tco.rgkopf k where k.adrnr = m.adrnr and k.status in ('1', '2', '3', '5'))::int as rg_n,
           (select coalesce(sum(k.betrag - coalesce((select sum(z.betrag) from tco.rgtz z where z.rgnr_txt = k.rgnr_txt), 0)), 0)
              from tco.rgkopf k where k.adrnr = m.adrnr and k.status in ('1', '2', '3', '5'))::float8 as rg_betrag,
           (select count(*) from tco.vz_belege b where b.adrnr = m.adrnr and b.status in ('OFFEN', 'GESTELLT'))::int as vz_n,
           (select coalesce(sum(b.betrag), 0) from tco.vz_belege b where b.adrnr = m.adrnr and b.status in ('OFFEN', 'GESTELLT'))::float8 as vz_betrag,
           (select count(*) from tco.vertraege v where (v.adrnr = m.adrnr or v.zahler_adrnr = m.adrnr) and (v.vertragende is null or v.vertragende >= ${h}::date))::int as vertraege,
           (select count(*) from tco.schluessel s where s.adrnr = m.adrnr and s.ausgabe is not null and s.ruecknahme is null)::int as schluessel
      from tco.mitglieder m
     where m.austritt is not null and m.austritt <= ${h}::date`;
  const zeilen = fristenOrdnen(rows.filter((r) => istAusgetreten(r.austritt as string, h)).map((r) => fristZeile(
    { adrnr: r.adrnr as string, name: condense(`${r.nachname ?? ''}, ${r.vorname ?? ''}`).replace(/^, |,$/g, '') || (r.adrnr as string), mitglnrn: r.mitglnrn as string | null, austritt: r.austritt as string },
    {
      offenePosten: Number(r.rg_n) + Number(r.vz_n), offenerBetrag: Math.round((Number(r.rg_betrag) + Number(r.vz_betrag)) * 100) / 100,
      laufendeVertraege: Number(r.vertraege), schluessel: Number(r.schluessel),
    },
    h, frist_jahre,
  )));
  return {
    heute: h, frist_jahre, zeilen,
    anzahl: {
      gesamt: zeilen.length, abgelaufen: zeilen.filter((z) => z.status === 'ABGELAUFEN').length, hindernis: zeilen.filter((z) => z.status === 'HINDERNIS').length,
      laeuft: zeilen.filter((z) => z.status === 'LAEUFT').length,
    },
  };
}
