/**
 * Spielberichte (Sport → Spielberichte): Mannschaftsspieltage und Meldelisten aus STB.LIGA.NU übernehmen, je Spieltag
 * den Spielbericht nach dem DTB-Formular erfassen, vom Mannschaftsführer der eigenen Mannschaft freigeben lassen (die Freigabe
 * des Gegners ist freiwillig) und einreichen.
 *
 * Unterkapitel Import (eingefügte Tabelle, wie die Massenanlage im Vereinskalender):
 *  - Spieltage: Spielplan Tag | Datum | Uhrzeit | Nr. | Halle | Platz | Liga | Heim | Gast (`kalender/spielplan.ts`);
 *    gleiche Begegnung (Datum, Liga, Heim, Gast) wird aktualisiert statt doppelt angelegt.
 *  - Meldelisten: Rang | Mannschaft | LK | ID-Nummer | Name, Vorname | Nation (`meldeliste.ts`) je Saison, Verein und
 *    Konkurrenz; ein erneuter Import ersetzt die Liste. Spielberichte behalten die Spieler, wie sie aufgestellt wurden.
 *
 * Zuordnung Spieltag → Meldeliste: Verein und Mannschaftsnummer aus dem Mannschaftsnamen („TC Oberthal 2“), Konkurrenz
 * = längster Listenname, der in der Liga vorkommt („Herren 40“ in „Herren 40 Verbandsliga“).
 */
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { can } from '../../../../server/src/auth.js';
import type { Aufgabe } from '../../../../server/src/lib/arbeitsvorrat.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { sql, withChange } from '../../../../server/src/db.js';
import type { Db } from '../verein.js';
import { condense } from '../format.js';
import { spielplanLesen } from '../kalender/spielplan.js';
import { konkurrenzZurLiga, meldelisteLesen } from './meldeliste.js';
import { berichtWerten, datenMitFormat, saisonZu, vereinUndNummer, type SbDaten, type SbSpieler } from './spielbericht-logik.js';
import { nuligaDaten, type NuDaten } from './nuliga-uebertragung.js';
import { eigeneSeiten, gleicheEinsaetze, istEigeneMannschaft } from '../halle/spieltag-anteile.js';

export type BerichtStatus = 'entwurf' | 'eingereicht' | 'geprueft' | 'uebertragen';

const zeitText = (v: unknown) => (v == null ? null : String(v));

// ---------------------------------------------------------------- Spieltage

export interface SpieltagImport { datum: string; uhrzeit: string | null; nr: string; halle: string; platz: string; liga: string; heim: string; gast: string }

/** Eingefügten Spielplan lesen – schreibt nichts; je Zeile „neu“, „vorhanden“ (wird aktualisiert) oder Fehler */
export async function spieltageVorschau(db: Db, text: string) {
  const { zeilen, ignoriert } = spielplanLesen(text);
  if (zeilen.length > 300) throw new BusinessError(`Der Text enthält ${zeilen.length} Spieltage – höchstens 300 je Import.`);
  const ok = zeilen.filter((z) => !z.fehler && z.heim && z.gast);
  const da = ok.length
    ? await db`select datum::text as datum, liga, heim, gast from tco.sb_spieltage
                where datum = any(${ok.map((z) => z.datum)}::date[])`
    : [];
  const k = (z: { datum: string; liga: string; heim: string; gast: string }) => `${z.datum}|${z.liga}|${z.heim}|${z.gast}`.toLowerCase();
  const vorhanden = new Set(da.map((r) => k(r as never)));
  return {
    ignoriert,
    zeilen: zeilen.map((z) => ({
      ...z,
      fehler: z.fehler ?? (!z.heim || !z.gast ? 'Heim- oder Gastmannschaft fehlt' : null),
      saison: z.datum ? saisonZu(z.datum) : '',
      status: z.fehler || !z.heim || !z.gast ? 'fehler' : vorhanden.has(k(z)) ? 'vorhanden' : 'neu',
    })),
  };
}

export async function spieltageImportieren(tx: Db, zeilen: SpieltagImport[]): Promise<string> {
  let neu = 0, aktualisiert = 0;
  for (const z of zeilen) {
    const [r] = await tx`
      insert into tco.sb_spieltage (saison, datum, uhrzeit, nr, halle, platz, liga, heim, gast)
      values (${saisonZu(z.datum)}, ${z.datum}, ${z.uhrzeit}, ${z.nr}, ${z.halle}, ${z.platz}, ${condense(z.liga)}, ${condense(z.heim)}, ${condense(z.gast)})
      on conflict (datum, liga, heim, gast) do update set uhrzeit = excluded.uhrzeit, nr = excluded.nr, halle = excluded.halle, platz = excluded.platz
      returning (xmax = 0) as neu`;
    if (r.neu) neu++; else aktualisiert++;
  }
  return `${neu} Spieltag${neu === 1 ? '' : 'e'} angelegt, ${aktualisiert} aktualisiert.`;
}

export async function spieltagLoeschen(tx: Db, id: number): Promise<string> {
  const [b] = await tx`select status from tco.sb_berichte where spieltag_id = ${id}`;
  if (b) throw new BusinessError('Zu diesem Spieltag gibt es schon einen Spielbericht – er kann nicht gelöscht werden.');
  const [r] = await tx`delete from tco.sb_spieltage where id = ${id} returning heim, gast`;
  if (!r) throw new BusinessError('Spieltag nicht gefunden.', 404);
  return `Spieltag ${r.heim} – ${r.gast} gelöscht.`;
}

interface ListeKopf { id: number; saison: string; verein: string; konkurrenz: string; spieler: number }

/** passende Meldeliste zu einer Mannschaft im Spieltag */
function listeZu<T extends ListeKopf>(listen: T[], saison: string, team: string, liga: string): T | null {
  const { verein } = vereinUndNummer(team);
  return konkurrenzZurLiga(liga, listen.filter((l) => l.saison === saison && l.verein.toLowerCase() === verein.toLowerCase()));
}

export async function spieltageLesen(db: Db) {
  const rows = await db`
    select s.id, s.saison, s.datum::text as datum, s.uhrzeit, s.nr, s.halle, s.platz, s.liga, s.heim, s.gast,
           b.status, b.daten, b.heim_name, b.gast_name, b.rueckgabe_text, b.nuliga_hinweis, b.eingereicht_am::text, b.eingereicht_von, b.quelle,
           s.verrechnet_am::text as verrechnet_am
      from tco.sb_spieltage s left join tco.sb_berichte b on b.spieltag_id = s.id
     order by s.datum desc, s.uhrzeit nulls last, s.id`;
  const listen = await listenLesen(db);
  const verein = eigenerVereinAus(rows.flatMap((r) => [r.heim as string, r.gast as string]));
  return {
    saisons: [...new Set(rows.map((r) => r.saison as string))],
    zeilen: rows.map((r) => {
      const w = r.daten ? berichtWerten(r.daten as SbDaten) : null;
      return {
        id: r.id, saison: r.saison, datum: r.datum, uhrzeit: zeitText(r.uhrzeit), nr: r.nr, halle: r.halle, platz: r.platz, liga: r.liga, heim: r.heim, gast: r.gast,
        status: (r.status ?? 'kein') as 'kein' | BerichtStatus,
        offen: w ? w.pruefungen.filter((p) => !p.ok).map((p) => p.text) : [],
        rueckgabe: (r.rueckgabe_text ?? null) as string | null, nuliga_hinweis: (r.nuliga_hinweis ?? null) as string | null,
        eingereicht: r.eingereicht_am ? { am: r.eingereicht_am as string, von: r.eingereicht_von as string } : null,
        punkte: w && w.fertig ? w.summe.punkte : null, fertig: w?.fertig ?? 0, anzahl: w?.anzahl ?? 0,
        freigaben: (r.heim_name ? 1 : 0) + (r.gast_name ? 1 : 0),
        listeHeim: listeZu(listen, r.saison, r.heim, r.liga)?.id ?? null, listeGast: listeZu(listen, r.saison, r.gast, r.liga)?.id ?? null,
        /** Bericht aus nuLiga übernommen (Auswärtsspiel) */
        quelle: (r.quelle ?? null) as 'portal' | 'nuliga' | null,
        auswaerts: istAuswaerts(r as never, verein),
        /** in der App „Rechnungen verwalten“ abgerechnet (Datum) */
        abgerechnet: (r.verrechnet_am ?? null) as string | null,
      };
    }),
  };
}

// ---------------------------------------------------------------- Meldelisten

export async function listenLesen(db: Db): Promise<(ListeKopf & { stand: string })[]> {
  const rows = await db`
    select l.id, l.saison, l.verein, l.konkurrenz, l.updated_at::text as stand, count(p.rang)::int as spieler
      from tco.sb_meldelisten l left join tco.sb_meldespieler p on p.liste_id = l.id
     group by l.id order by l.saison desc, lower(l.verein), lower(l.konkurrenz)`;
  return rows as never;
}

export async function listeLesen(db: Db, id: number) {
  const [l] = await db`select id, saison, verein, konkurrenz, updated_at::text as stand from tco.sb_meldelisten where id = ${id}`;
  if (!l) throw new BusinessError('Meldeliste nicht gefunden.', 404);
  // Mitglied über die ID-Nr. aus den nuLiga-Spielerdaten
  const spieler = await db`
    select p.rang, p.mannschaft, p.nachname, p.vorname, p.id_nr, p.lk::float8 as lk, p.nation,
           (select m.adrnr from tco.mitgliedera a join tco.mitglieder m on m.adrnr = a.adrnr where a.id_nr = p.id_nr limit 1) as adrnr
      from tco.sb_meldespieler p where p.liste_id = ${id} order by p.rang`;
  return { ...l, spieler };
}

/** Meldeliste lesen (Vorschau) – schreibt nichts */
export function listeVorschau(text: string) {
  const r = meldelisteLesen(text);
  if (r.spieler.length > 300) throw new BusinessError('Höchstens 300 Spieler je Meldeliste.');
  return r;
}

export async function listeSpeichern(tx: Db, b: { saison: string; verein: string; konkurrenz: string; text: string }): Promise<{ id: number; text: string }> {
  const r = listeVorschau(b.text);
  if (r.fehler.length) throw new BusinessError(`Die Meldeliste enthält Fehler:\n${r.fehler.slice(0, 5).map((f) => `Zeile ${f.zeile}: ${f.text}`).join('\n')}`);
  if (!r.spieler.length) throw new BusinessError('In der Tabelle wurden keine Spieler erkannt (Rang und Name je Zeile).');
  const saison = condense(b.saison), verein = condense(b.verein), konkurrenz = condense(b.konkurrenz);
  const [l] = await tx`
    insert into tco.sb_meldelisten (saison, verein, konkurrenz) values (${saison}, ${verein}, ${konkurrenz})
    on conflict (saison, verein, konkurrenz) do update set updated_at = now() returning id`;
  await tx`delete from tco.sb_meldespieler where liste_id = ${l.id}`;
  const s = r.spieler;
  // leere Werte als '' übergeben und in SQL zu null machen (Listen mit null-Einträgen vermeiden)
  const t = (v: unknown) => (v == null ? '' : String(v));
  await tx`
    insert into tco.sb_meldespieler (liste_id, rang, mannschaft, nachname, vorname, id_nr, lk, nation)
    select ${l.id}, u.r, nullif(u.m, '')::int, u.n, u.v, nullif(u.i, ''), nullif(u.l, '')::numeric, u.na
      from unnest(${s.map((x) => x.rang)}::int[], ${s.map((x) => t(x.mannschaft))}::text[], ${s.map((x) => x.nachname)}::text[],
                  ${s.map((x) => x.vorname)}::text[], ${s.map((x) => t(x.id_nr))}::text[], ${s.map((x) => t(x.lk))}::text[],
                  ${s.map((x) => x.nation)}::text[]) as u(r, m, n, v, i, l, na)`;
  return { id: l.id, text: `Meldeliste ${konkurrenz} von ${verein} (${saison}) mit ${s.length} Spieler${s.length === 1 ? '' : 'n'} gespeichert.` };
}

export async function listeLoeschen(tx: Db, id: number): Promise<string> {
  const [r] = await tx`delete from tco.sb_meldelisten where id = ${id} returning verein, konkurrenz`;
  if (!r) throw new BusinessError('Meldeliste nicht gefunden.', 404);
  return `Meldeliste ${r.konkurrenz} von ${r.verein} gelöscht.`;
}

// ---------------------------------------------------------------- Spielbericht

export interface Freigabe { name: string; am: string; von: string }
const freigabe = (r: Record<string, unknown>, k: 'heim' | 'gast' | 'osr'): Freigabe | null =>
  (r[`${k}_name`] ? { name: String(r[`${k}_name`]), am: String(r[`${k}_am`]), von: String(r[`${k}_von`] ?? '') } : null);

export interface SpieltagDaten {
  id: number; saison: string; datum: string; uhrzeit: string | null; nr: string; halle: string; platz: string; liga: string; heim: string; gast: string;
  /** Mannschaftsgröße aus der nuLiga-Mannschaftsmeldung; null = unbekannt */
  format?: string | null;
}

async function spieltag(db: Db, id: number): Promise<SpieltagDaten> {
  const [s] = await db`select id, saison, datum::text as datum, uhrzeit, nr, halle, platz, liga, heim, gast, format from tco.sb_spieltage where id = ${id}`;
  if (!s) throw new BusinessError('Spieltag nicht gefunden.', 404);
  return { ...(s as unknown as SpieltagDaten), uhrzeit: zeitText(s.uhrzeit) };
}

export async function berichtLesen(db: Db, id: number) {
  const s = await spieltag(db, id);
  const [b] = await db`select daten, status, heim_name, heim_am::text, heim_von, gast_name, gast_am::text, gast_von, osr_name, osr_am::text, osr_von,
                              eingereicht_am::text, eingereicht_von, updated_at::text as stand,
                              geprueft_am::text, geprueft_von, nuliga_am::text, nuliga_von, nuliga_hinweis,
                              rueckgabe_text, rueckgabe_am::text, rueckgabe_von,
                              gegner_email, versand_am::text, versand_an, versand_von, versand_fehler, quelle, nuliga_meeting
                         from tco.sb_berichte where spieltag_id = ${id}`;
  const [v] = await db`select verrechnet_am::text as am, verrechnet_von as von, verrechnet_rgnr as rgnr from tco.sb_spieltage where id = ${id}`;
  const listen = await listenLesen(db);
  const teams = await db`select heim, gast from tco.sb_spieltage`;
  const verein = eigenerVereinAus(teams.flatMap((t) => [t.heim as string, t.gast as string]));
  const eigen = eigeneMannschaften(s, verein, listen).map((m) => (m.team === s.heim ? 'heim' : 'gast') as 'heim' | 'gast');
  const pflichtSeiten = eigen.length ? eigen : ['heim'];
  const gegnerSeite = (['heim', 'gast'] as const).find((x) => !pflichtSeiten.includes(x)) ?? null;
  const seite = async (team: string) => {
    const l = listeZu(listen, s.saison, team, s.liga);
    const spieler: (SbSpieler & { lk: number | null; vorname: string; nachname: string })[] = l
      ? (await db`select rang, mannschaft, nachname, vorname, id_nr, lk::float8 as lk from tco.sb_meldespieler where liste_id = ${l.id} order by rang`)
        .map((p) => ({ rang: p.rang, mannschaft: p.mannschaft, name: condense(`${p.vorname} ${p.nachname}`), id_nr: p.id_nr, lk: p.lk, vorname: p.vorname, nachname: p.nachname }))
      : [];
    return { team, ...vereinUndNummer(team), liste: l ? { id: l.id, konkurrenz: l.konkurrenz, verein: l.verein } : null, spieler };
  };
  return {
    spieltag: s,
    /** Auswärtsspiel: der Bericht kommt aus nuLiga (der Gastgeber erfasst ihn) und wird im Portal nicht gepflegt */
    auswaerts: istAuswaerts(s, verein),
    quelle: (b?.quelle ?? 'portal') as 'portal' | 'nuliga',
    nuligaMeeting: (b?.nuliga_meeting ?? null) as string | null,
    heim: await seite(s.heim), gast: await seite(s.gast),
    // ohne Bericht: Mannschaftsgröße aus der nuLiga-Mannschaftsmeldung (4er/6er), sonst 6er
    daten: datenMitFormat(b?.daten as SbDaten | undefined, s.format),
    gespeichert: !!b, status: (b?.status ?? 'entwurf') as BerichtStatus, stand: b?.stand ?? null,
    freigaben: { heim: b ? freigabe(b, 'heim') : null, gast: b ? freigabe(b, 'gast') : null, osr: b ? freigabe(b, 'osr') : null },
    /** Pflicht-Freigaben: die eigene(n) Mannschaft(en); ohne erkannten eigenen Verein die Heimmannschaft */
    freigabePflicht: (eigen.length ? [...new Set(eigen)] : ['heim']) as ('heim' | 'gast')[],
    /** Gegner (bekommt den Bericht per E-Mail): die Seite, die nicht zum eigenen Verein gehört; null bei Vereinsduell */
    gegner: gegnerSeite,
    gegnerMail: gegnerSeite ? {
      email: (b?.gegner_email ?? null) as string | null,
      /** letzte Adresse dieser Gegnermannschaft (Vorschlag) */
      vorschlag: b?.gegner_email ? null : ((await db`select email from tco.sb_gegner_kontakte where team = ${gegnerSeite === 'heim' ? s.heim : s.gast}`)[0]?.email ?? null) as string | null,
      gesendet: b?.versand_am ? { am: b.versand_am as string, an: b.versand_an as string, von: (b.versand_von ?? '') as string } : null,
      fehler: (b?.versand_fehler ?? null) as string | null,
    } : null,
    eingereicht: b?.eingereicht_am ? { am: b.eingereicht_am, von: b.eingereicht_von } : null,
    geprueft: b?.geprueft_am ? { am: b.geprueft_am as string, von: b.geprueft_von as string } : null,
    nuliga: b?.nuliga_am || b?.nuliga_hinweis ? { am: (b.nuliga_am ?? null) as string | null, von: (b.nuliga_von ?? null) as string | null, hinweis: (b.nuliga_hinweis ?? null) as string | null } : null,
    rueckgabe: b?.rueckgabe_text ? { text: b.rueckgabe_text as string, am: b.rueckgabe_am as string, von: b.rueckgabe_von as string } : null,
    /** in der App „Rechnungen verwalten“ abgerechnet (Übernahme in Rechnungen) – mit Rechnungsnummern */
    abgerechnet: v?.am ? { am: v.am as string, von: (v.von ?? null) as string | null, rechnungen: (v.rgnr ?? []) as string[] } : null,
  };
}

async function sperreEingereicht(tx: Db, id: number) {
  const [b] = await tx`select status, daten, heim_name, gast_name, osr_name from tco.sb_berichte where spieltag_id = ${id} for update`;
  if (b?.status === 'eingereicht') throw new BusinessError('Der Spielbericht ist eingereicht und kann nicht mehr geändert werden. Zum Korrigieren zuerst die Einreichung zurücknehmen.');
  if (b?.status === 'geprueft') throw new BusinessError('Der Spielbericht ist vom Sportwart geprüft und kann nicht mehr geändert werden. Für eine Korrektur gibt ihn der Sportwart zurück.');
  if (b?.status === 'uebertragen') throw new BusinessError('Der Spielbericht ist bereits in nuLiga übertragen. Korrekturen bitte in nuLiga und danach hier über den Sportwart.');
  return b;
}

/** Entwurf sichern; eine inhaltliche Änderung setzt bereits erteilte Freigaben zurück */
export async function berichtSpeichern(tx: Db, id: number, daten: SbDaten): Promise<string> {
  const st = await spieltag(tx, id);
  const teams = await tx`select heim, gast from tco.sb_spieltage`;
  if (istAuswaerts(st, eigenerVereinAus(teams.flatMap((t) => [t.heim as string, t.gast as string])))) throw new BusinessError(AUSWAERTS_TEXT);
  const alt = await sperreEingereicht(tx, id);
  // Vergleich in der Datenbank: jsonb ordnet die Schlüssel, ein Textvergleich würde immer „geändert“ melden
  if (alt) {
    const [g] = await tx`select daten = ${tx.json(daten as never)}::jsonb as gleich from tco.sb_berichte where spieltag_id = ${id}`;
    if (g?.gleich) return 'Keine Änderungen.';
  }
  const [r] = await tx`
    insert into tco.sb_berichte (spieltag_id, daten) values (${id}, ${tx.json(daten as never)})
    on conflict (spieltag_id) do update set daten = excluded.daten,
      heim_name = null, heim_am = null, heim_von = null, gast_name = null, gast_am = null, gast_von = null, osr_name = null, osr_am = null, osr_von = null
    returning (xmax = 0) as neu`;
  if (r.neu) return 'Spielbericht angelegt.';
  return alt.heim_name || alt.gast_name || alt.osr_name ? 'Spielbericht gesichert – die Freigaben wurden zurückgesetzt, weil sich der Inhalt geändert hat.' : 'Spielbericht gesichert.';
}

/** Freigabe statt Unterschrift erteilen oder zurücknehmen (name = null) */
export async function freigeben(tx: Db, id: number, rolle: 'heim' | 'gast' | 'osr', name: string | null, wer: string): Promise<string> {
  const b = await sperreEingereicht(tx, id);
  if (!b) throw new BusinessError('Bitte den Spielbericht zuerst sichern.');
  const n = name ? condense(name) : null;
  if (rolle === 'heim') await tx`update tco.sb_berichte set heim_name = ${n}, heim_am = ${n ? new Date() : null}, heim_von = ${n ? wer : null} where spieltag_id = ${id}`;
  else if (rolle === 'gast') await tx`update tco.sb_berichte set gast_name = ${n}, gast_am = ${n ? new Date() : null}, gast_von = ${n ? wer : null} where spieltag_id = ${id}`;
  else await tx`update tco.sb_berichte set osr_name = ${n}, osr_am = ${n ? new Date() : null}, osr_von = ${n ? wer : null} where spieltag_id = ${id}`;
  const wen = { heim: 'Mannschaftsführer Heim', gast: 'Mannschaftsführer Gast', osr: 'Oberschiedsrichter' }[rolle];
  return n ? `Freigabe ${wen} (${n}) erteilt.` : `Freigabe ${wen} zurückgenommen.`;
}

export async function einreichen(tx: Db, id: number, wer: string): Promise<string> {
  const b = await sperreEingereicht(tx, id);
  if (!b) throw new BusinessError('Bitte den Spielbericht zuerst sichern.');
  const f = b;
  const s = await berichtLesen(tx, id);
  const w = berichtWerten(b.daten as SbDaten, { a: s.heim.nr, b: s.gast.nr });
  // Aufstellungsfehler (Reihenfolge) sind nur Hinweise – der Bericht geht trotzdem an den Sportwart
  const offen = w.pruefungen.filter((p) => !p.ok && !p.hinweis).map((p) => p.text);
  const hinweise = w.pruefungen.filter((p) => !p.ok && p.hinweis).map((p) => p.text);
  // Pflicht ist nur die Freigabe der eigenen Mannschaft; die des Gegners ist freiwillig
  for (const r of s.freigabePflicht) if (!(r === 'heim' ? f.heim_name : f.gast_name)) offen.push(`Freigabe durch den Mannschaftsführer von ${r === 'heim' ? s.spieltag.heim : s.spieltag.gast}`);
  if ((b.daten as SbDaten).osr?.trim() && !f.osr_name) offen.push('Freigabe durch den Oberschiedsrichter');
  if (offen.length) throw new BusinessError(`Der Spielbericht kann noch nicht eingereicht werden:\n– ${offen.join('\n– ')}`);
  await tx`update tco.sb_berichte set status = 'eingereicht', eingereicht_am = now(), eingereicht_von = ${wer},
                   rueckgabe_text = null, rueckgabe_am = null, rueckgabe_von = null where spieltag_id = ${id}`;
  const p = w.summe.punkte;
  return `Spielbericht ${s.spieltag.heim} – ${s.spieltag.gast} (${p[0]}:${p[1]}) eingereicht.${hinweise.length ? ` Hinweis an den Sportwart – nicht erfüllt: ${hinweise.join(', ')}.` : ''}`;
}

export async function zuruecknehmen(tx: Db, id: number): Promise<string> {
  const [r] = await tx`update tco.sb_berichte set status = 'entwurf', eingereicht_am = null, eingereicht_von = null
                        where spieltag_id = ${id} and status = 'eingereicht' returning spieltag_id`;
  if (!r) {
    const [b] = await tx`select status from tco.sb_berichte where spieltag_id = ${id}`;
    if (b?.status === 'geprueft' || b?.status === 'uebertragen') throw new BusinessError('Der Sportwart hat den Spielbericht schon geprüft – zurückgeben kann ihn nur noch der Sportwart.');
    throw new BusinessError('Der Spielbericht ist nicht eingereicht.');
  }
  return 'Einreichung zurückgenommen – der Spielbericht ist wieder ein Entwurf.';
}


// ---------------------------------------------------------------- Ablauf: Prüfung durch den Sportwart, nuLiga

/** Sportwart: eingereichten Bericht als geprüft markieren (danach nuLiga) */
export async function pruefen(tx: Db, id: number, wer: string): Promise<string> {
  const [r] = await tx`update tco.sb_berichte set status = 'geprueft', geprueft_am = now(), geprueft_von = ${wer}, nuliga_hinweis = null
                        where spieltag_id = ${id} and status = 'eingereicht' returning spieltag_id`;
  if (!r) throw new BusinessError('Geprüft werden können nur eingereichte Spielberichte.');
  return 'Spielbericht geprüft – er ist jetzt für die Übertragung nach nuLiga vorgemerkt.';
}

/** Sportwart: eingereichten oder geprüften Bericht mit Kommentar an den Mannschaftsführer zurückgeben */
export async function zurueckgeben(tx: Db, id: number, text: string, wer: string): Promise<string> {
  const [r] = await tx`update tco.sb_berichte set status = 'entwurf', rueckgabe_text = ${condense(text)}, rueckgabe_am = now(), rueckgabe_von = ${wer},
                              eingereicht_am = null, eingereicht_von = null, geprueft_am = null, geprueft_von = null
                        where spieltag_id = ${id} and status in ('eingereicht', 'geprueft') returning spieltag_id`;
  if (!r) throw new BusinessError('Zurückgeben lassen sich nur eingereichte oder geprüfte Spielberichte, die noch nicht in nuLiga stehen.');
  return 'Spielbericht an den Mannschaftsführer zurückgegeben.';
}

/** Übertragung nach nuLiga von Hand setzen oder zurücknehmen (z. B. selbst in nuLiga eingetragen) */
export async function uebertragenSetzen(tx: Db, id: number, ja: boolean, wer: string): Promise<string> {
  const [r] = ja
    ? await tx`update tco.sb_berichte set status = 'uebertragen', nuliga_am = now(), nuliga_von = ${wer}, nuliga_hinweis = null
                where spieltag_id = ${id} and status = 'geprueft' returning spieltag_id`
    : await tx`update tco.sb_berichte set status = 'geprueft', nuliga_am = null, nuliga_von = null
                where spieltag_id = ${id} and status = 'uebertragen' and quelle = 'portal' returning spieltag_id`;
  if (!r) throw new BusinessError(ja ? 'Als übertragen markiert werden können nur geprüfte Spielberichte.' : 'Der Spielbericht ist nicht als übertragen markiert.');
  return ja ? 'Als in nuLiga übertragen markiert.' : 'Markierung „in nuLiga übertragen“ zurückgenommen.';
}

// ---------------------------------------------------------------- Auswärtsspiele: Bericht aus nuLiga

export const AUSWAERTS_TEXT = 'Auswärtsspiele werden im Portal nicht erfasst – der Spielbericht kommt aus nuLiga (dort trägt ihn der Gastgeber ein). Mit „Jetzt aus nuLiga laden“ lässt er sich sofort holen.';

/** Auswärtsspiel: nur der Gast gehört zum eigenen Verein bzw. einer SG mit ihm (Vereinsduell und unbekannter Verein zählen als Heimspiel) */
export function istAuswaerts(st: { heim: string; gast: string }, verein: string | null): boolean {
  // eigene Mannschaft auch als Spielgemeinschaft („SG Altenk./Oberthal 2“) – wie in der App „Rechnungen verwalten“
  return istEigeneMannschaft(st.gast, verein) && !istEigeneMannschaft(st.heim, verein);
}

/**
 * Spielbericht aus nuLiga speichern (Auswärtsspiel): Status „in nuLiga“, Herkunft nuLiga, ohne Freigaben; Hinweise der
 * Übernahme am Bericht. Ein unveränderter Bericht wird nicht neu geschrieben. Rückgabe: angelegt, aktualisiert oder unverändert.
 */
export async function nuligaBerichtSpeichern(tx: Db, id: number, daten: SbDaten, meeting: string, hinweis: string | null, wer: string): Promise<'neu' | 'geaendert' | 'gleich'> {
  const [alt] = await tx`select b.daten = ${tx.json(daten as never)}::jsonb as gleich, b.quelle, b.nuliga_hinweis, b.daten as alt_daten, s.verrechnet_am, s.heim, s.gast
                           from tco.sb_spieltage s left join tco.sb_berichte b on b.spieltag_id = s.id where s.id = ${id}`;
  if (!alt) throw new BusinessError('Spieltag nicht gefunden.', 404);
  if (alt.gleich && alt.quelle === 'nuliga' && (alt.nuliga_hinweis ?? null) === hinweis) return 'gleich';
  if (alt.verrechnet_am && alt.quelle) {
    // abgerechnet: Korrekturen am Ergebnis gehen noch, solange die Einsätze unserer Spieler (Kostenaufteilung) gleich bleiben
    if (alt.quelle !== 'nuliga') throw new BusinessError('Der Spieltag ist bereits in der App „Rechnungen verwalten“ verrechnet – der im Portal erfasste Spielbericht wird nicht mehr geändert.');
    const teams = await tx`select heim, gast from tco.sb_spieltage`;
    const eigene = eigeneSeiten(alt.heim as string, alt.gast as string, eigenerVereinAus(teams.flatMap((t) => [t.heim as string, t.gast as string])));
    if (!gleicheEinsaetze(alt.alt_daten as SbDaten, daten, eigene.length ? eigene : ['a', 'b'])) {
      throw new BusinessError('Der Spieltag ist bereits in der App „Rechnungen verwalten“ verrechnet, und in nuLiga hat sich die Aufstellung unserer Mannschaft geändert – der Spielbericht wird nicht geändert. Bitte die Rechnungen prüfen.');
    }
  }
  await tx`
    insert into tco.sb_berichte (spieltag_id, daten, status, quelle, nuliga_meeting, nuliga_am, nuliga_von, nuliga_hinweis)
    values (${id}, ${tx.json(daten as never)}, 'uebertragen', 'nuliga', ${meeting}, now(), ${wer}, ${hinweis})
    on conflict (spieltag_id) do update set daten = excluded.daten, status = 'uebertragen', quelle = 'nuliga', nuliga_meeting = excluded.nuliga_meeting,
      nuliga_am = now(), nuliga_von = excluded.nuliga_von, nuliga_hinweis = excluded.nuliga_hinweis,
      heim_name = null, heim_am = null, heim_von = null, gast_name = null, gast_am = null, gast_von = null, osr_name = null, osr_am = null, osr_von = null,
      eingereicht_am = null, eingereicht_von = null, geprueft_am = null, geprueft_von = null, rueckgabe_text = null, rueckgabe_am = null, rueckgabe_von = null`;
  return alt.quelle ? 'geaendert' : 'neu';
}

// ---------------------------------------------------------------- Mannschaften und Mannschaftsführer

export interface Mannschaft { konkurrenz: string; nr: number }
const mKey = (m: Mannschaft) => `${m.konkurrenz.toLowerCase()}|${m.nr}`;

/** eigener Verein: der Verein, der in den meisten Spieltagen vorkommt */
export function eigenerVereinAus(teams: string[]): string | null {
  const n = new Map<string, number>();
  for (const t of teams) { const v = vereinUndNummer(t).verein; n.set(v, (n.get(v) ?? 0) + 1); }
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))[0]?.[0] ?? null;
}

/** eigene Mannschaft(en) eines Spieltags: Konkurrenz aus der eigenen Meldeliste, sonst die Liga */
export function eigeneMannschaften<T extends ListeKopf>(st: { saison: string; liga: string; heim: string; gast: string }, verein: string | null, listen: T[]):
  (Mannschaft & { team: string })[] {
  if (!verein) return [];
  return [st.heim, st.gast].filter((t) => vereinUndNummer(t).verein.toLowerCase() === verein.toLowerCase())
    .map((team) => ({ team, nr: vereinUndNummer(team).nr, konkurrenz: listeZu(listen, st.saison, team, st.liga)?.konkurrenz ?? st.liga }));
}

/**
 * Rechte-Kontext für die Spielberichte: `alle` (Recht „erfassen“) darf jeden Bericht bearbeiten; mit dem Recht
 * „eigene Mannschaft“ nur Berichte der Mannschaften, deren Mitgliedergruppe (Spielberichte → Mannschaften) den
 * Benutzer – über sein Mitglied – mit der Rolle „Mannschaftsführer“ enthält.
 */
export async function rechteKontext(db: Db, userId: string | null, alle: boolean, eigene: boolean) {
  const listen = await listenLesen(db);
  const teams = await db`select heim, gast from tco.sb_spieltage`;
  const verein = eigenerVereinAus(teams.flatMap((t) => [t.heim as string, t.gast as string]));
  const zuordnung = new Map<string, number | null>((await db`select konkurrenz, nr, gruppe_id from tco.sb_mannschaften`)
    .map((r) => [mKey({ konkurrenz: String(r.konkurrenz), nr: Number(r.nr) }), r.gruppe_id == null ? null : Number(r.gruppe_id)] as [string, number | null]));
  const gruppen = new Set<number>(eigene && userId
    ? (await db`select g.gruppe_id from tco.kal_gruppe_mitglieder g join tco.mitglied_benutzer b on b.adrnr = g.adrnr
                 where b.benutzer_id = ${userId} and g.rolle ilike '%mannschaftsf%'`).map((r) => r.gruppe_id as number)
    : []);
  // Zuordnung über die Konkurrenz der Meldeliste; ältere Zuordnungen über den Liganamen (ohne gefundene Meldeliste) gelten weiter
  const meine = (st: { saison: string; liga: string; heim: string; gast: string }) => eigeneMannschaften(st, verein, listen)
    .filter((m) => [mKey(m), mKey({ konkurrenz: st.liga, nr: m.nr })].some((k) => { const g = zuordnung.get(k); return g != null && gruppen.has(g); }));
  return {
    verein, listen, zuordnung,
    darf: (st: { saison: string; liga: string; heim: string; gast: string }) => alle || (eigene && meine(st).length > 0),
    istMannschaftsfuehrer: gruppen.size > 0,
  };
}

export async function erfassenPruefen(db: Db, id: number, k: Awaited<ReturnType<typeof rechteKontext>>) {
  const st = await spieltag(db, id);
  if (!k.darf(st)) throw new BusinessError('Diesen Spielbericht darf nur der Mannschaftsführer der Mannschaft oder der Sportwart bearbeiten.', 403);
}

/** eigene Mannschaften aus den Spieltagen mit ihrer Gruppe und den Mannschaftsführern */
export async function mannschaftenLesen(db: Db) {
  const k = await rechteKontext(db, null, false, false);
  const st = await db`select saison, liga, heim, gast from tco.sb_spieltage order by datum desc`;
  const m = new Map<string, Mannschaft & { team: string; spieltage: number; saisons: Set<string> }>();
  for (const s of st) {
    for (const x of eigeneMannschaften(s as never, k.verein, k.listen)) {
      const e = m.get(mKey(x)) ?? { ...x, spieltage: 0, saisons: new Set<string>() };
      e.spieltage++; e.saisons.add(s.saison as string);
      m.set(mKey(x), e);
    }
  }
  // zugeordnete Mannschaften ohne aktuelle Spieltage bleiben sichtbar
  const zusatz = new Map<string, { auto: boolean; nuliga_mf: string | null }>();
  for (const r of await db`select konkurrenz, nr, auto, nuliga_mf from tco.sb_mannschaften`) {
    zusatz.set(mKey({ konkurrenz: String(r.konkurrenz), nr: Number(r.nr) }), { auto: !!r.auto, nuliga_mf: (r.nuliga_mf ?? null) as string | null });
    const x = { konkurrenz: String(r.konkurrenz), nr: Number(r.nr) };
    if (!m.has(mKey(x))) m.set(mKey(x), { ...x, team: `${k.verein ?? ''} ${x.nr}`.trim(), spieltage: 0, saisons: new Set<string>() });
  }
  const gruppen = await db`select id, name from tco.kal_gruppen where aktiv order by name`;
  const fuehrer = await db`select g.gruppe_id, g.rolle, m.vorname, m.nachname
                             from tco.kal_gruppe_mitglieder g join tco.mitglieder m on m.adrnr = g.adrnr
                            where g.rolle ilike '%mannschaftsf%' order by m.nachname, m.vorname`;
  return {
    verein: k.verein,
    gruppen: gruppen.map((g) => ({ id: g.id as number, name: g.name as string })),
    mannschaften: [...m.values()].sort((a, b) => a.konkurrenz.localeCompare(b.konkurrenz, 'de') || a.nr - b.nr).map((x) => {
      const g = k.zuordnung.get(mKey(x)) ?? null;
      return {
        konkurrenz: x.konkurrenz, nr: x.nr, team: x.team, spieltage: x.spieltage, saisons: [...x.saisons],
        gruppe_id: g, auto: zusatz.get(mKey(x))?.auto ?? false, nuliga_mf: zusatz.get(mKey(x))?.nuliga_mf ?? null, mannschaftsfuehrer: g == null ? [] : fuehrer.filter((f) => f.gruppe_id === g).map((f) => condense(`${f.vorname} ${f.nachname}`)),
      };
    }),
  };
}

export async function mannschaftSetzen(tx: Db, m: Mannschaft, gruppeId: number | null): Promise<string> {
  if (gruppeId != null) {
    const [g] = await tx`select name from tco.kal_gruppen where id = ${gruppeId}`;
    if (!g) throw new BusinessError('Mitgliedergruppe nicht gefunden.', 404);
  }
  // von Hand gesetzt: der nuLiga-Abgleich überschreibt diese Zuordnung nicht mehr (auto = false)
  await tx`insert into tco.sb_mannschaften (konkurrenz, nr, gruppe_id, auto) values (${condense(m.konkurrenz)}, ${m.nr}, ${gruppeId}, false)
           on conflict (konkurrenz, nr) do update set gruppe_id = excluded.gruppe_id, auto = false`;
  return gruppeId == null ? `${m.konkurrenz} ${m.nr}: Zuordnung entfernt.` : `${m.konkurrenz} ${m.nr}: Mitgliedergruppe gesichert.`;
}

// ---------------------------------------------------------------- nuLiga-Sammellauf

export const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');
export interface SammelDaten { typ: 'tco-sammellauf'; v: 1; token: string; rueckmeldung: string; gueltig_bis: string; berichte: (NuDaten & { id: number })[] }

/** Sammellauf anlegen: alle geprüften Berichte (oder die gewählten) mit Einmal-Schlüssel für die Rückmeldung (2 Tage gültig) */
export async function laufAnlegen(tx: Db, ids: number[] | null, wer: { id: string | null; name: string }, portal: string): Promise<SammelDaten> {
  const rows = ids?.length
    ? await tx`select b.spieltag_id from tco.sb_berichte b join tco.sb_spieltage s on s.id = b.spieltag_id
                where b.status = 'geprueft' and b.spieltag_id = any(${ids}::int[]) order by s.datum, s.uhrzeit nulls last, s.id`
    : await tx`select b.spieltag_id from tco.sb_berichte b join tco.sb_spieltage s on s.id = b.spieltag_id
                where b.status = 'geprueft' order by s.datum, s.uhrzeit nulls last, s.id`;
  if (!rows.length) throw new BusinessError('Es gibt keine geprüften Spielberichte, die noch nach nuLiga müssen.');
  if (rows.length > 40) throw new BusinessError(`${rows.length} Berichte auf einmal sind zu viele – bitte höchstens 40 je Sammellauf auswählen.`);
  const token = randomBytes(24).toString('base64url');
  const spieltage = rows.map((r) => r.spieltag_id as number);
  const [l] = await tx`insert into tco.sb_nuliga_laeufe (token_hash, spieltage, erstellt_von_id, erstellt_von, gueltig_bis)
                       values (${sha256(token)}, ${spieltage}::int[], ${wer.id}, ${wer.name}, now() + interval '2 days') returning gueltig_bis::text`;
  await tx`delete from tco.sb_nuliga_laeufe where gueltig_bis < now() - interval '7 days'`;
  const berichte: SammelDaten['berichte'] = [];
  for (const id of spieltage) {
    const b = await berichtLesen(tx, id);
    berichte.push({ id, ...nuligaDaten(b.spieltag, b.daten) });
  }
  return { typ: 'tco-sammellauf', v: 1, token, rueckmeldung: `${portal}/api/m/tco/sport/spielberichte/nuliga/rueckmeldung`, gueltig_bis: l.gueltig_bis, berichte };
}

export type Rueckmeldung = 'gespeichert' | 'nicht_gefunden' | 'uebersprungen';
/**
 * Rückmeldung des Browser-Skripts (ohne Anmeldung, nur mit dem Einmal-Schlüssel des Laufs): „gespeichert“ setzt den
 * Bericht auf „in nuLiga übertragen“ – im Namen dessen, der den Lauf angelegt hat; sonst wird der Hinweis vermerkt.
 */
export async function rueckmeldungVerarbeiten(token: string, id: number, ergebnis: Rueckmeldung, text: string): Promise<string> {
  const [l] = await sql`
    select erstellt_von_id::text as uid, erstellt_von from tco.sb_nuliga_laeufe
     where token_hash = ${sha256(token)} and gueltig_bis > now() and ${id} = any(spieltage)`;
  if (!l) throw new BusinessError('Der Sammellauf ist abgelaufen oder gehört nicht zu diesem Spielbericht – bitte im Portal neu kopieren.', 403);
  const wer = `${l.erstellt_von} (nuLiga-Sammellauf)`;
  return withChange({ userId: l.uid ?? null, username: wer, sitzung: null, action: 'SB_NULIGA', reason: ergebnis }, async (tx) => {
    if (ergebnis === 'gespeichert') {
      const [r] = await tx`update tco.sb_berichte set status = 'uebertragen', nuliga_am = now(), nuliga_von = ${wer}, nuliga_hinweis = null
                            where spieltag_id = ${id} and status = 'geprueft' returning spieltag_id`;
      return r ? 'übertragen' : 'unverändert';
    }
    const hinweis = condense(`${ergebnis === 'nicht_gefunden' ? 'Begegnung in nuLiga nicht gefunden' : 'im Sammellauf übersprungen'}${text ? `: ${text}` : ''}`).slice(0, 300);
    await tx`update tco.sb_berichte set nuliga_hinweis = ${hinweis} where spieltag_id = ${id} and status = 'geprueft'`;
    return 'vermerkt';
  });
}


// ---------------------------------------------------------------- Arbeitsvorrat

const datDe = (iso: string) => iso.split('-').reverse().join('.');
/**
 * Arbeitsvorrat: Sportwart – jeder eingereichte Bericht einzeln (prüfen) und ein Sammelpunkt für geprüfte, die noch nach
 * nuLiga müssen (mit dem Hinweis des letzten Sammellaufs); Mannschaftsführer – zurückgegebene Berichte ihrer Mannschaft.
 * Aus dem aktuellen Stand berechnet: die Einträge verschwinden mit der Prüfung, der Übertragung bzw. dem Einreichen.
 */
export async function aufgaben(db: Db, req: FastifyRequest): Promise<Aufgabe[]> {
  const pruefen = can(req, 'tco.spielbericht:pruefen'), alle = can(req, 'tco.spielbericht:edit'), eigene = can(req, 'tco.spielbericht:eigene');
  if (!pruefen && !alle && !eigene) return [];
  const rows = await db`
    select s.id, s.saison, s.datum::text as datum, s.liga, s.heim, s.gast, b.status, b.eingereicht_von, b.nuliga_hinweis, b.rueckgabe_text, b.rueckgabe_von,
           to_char(b.eingereicht_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as eingereicht, to_char(b.rueckgabe_am at time zone 'Europe/Berlin', 'YYYY-MM-DD') as zurueck
      from tco.sb_berichte b join tco.sb_spieltage s on s.id = b.spieltag_id
     where b.status in ('eingereicht', 'geprueft') or (b.status = 'entwurf' and b.rueckgabe_text is not null)
     order by s.datum, s.id`;
  const out: Aufgabe[] = [];
  if (pruefen) {
    for (const r of rows.filter((x) => x.status === 'eingereicht')) {
      out.push({
        key: `SPIELBERICHT:${r.id}`, bereich: 'Sportwart', icon: 'form', state: 'Critical',
        titel: `Spielbericht prüfen: ${r.heim} – ${r.gast}`,
        text: [`${datDe(r.datum)} · ${r.liga}`, r.eingereicht_von ? `eingereicht von ${r.eingereicht_von}` : ''].filter(Boolean).join(' · '),
        datum: r.eingereicht ?? r.datum, pfad: `/tco/spielberichte?id=${r.id}`,
      });
    }
    const g = rows.filter((x) => x.status === 'geprueft');
    if (g.length) {
      const probleme = g.filter((x) => x.nuliga_hinweis);
      out.push({
        key: 'SPIELBERICHT_NULIGA', bereich: 'Sportwart', icon: 'upload', state: probleme.length ? 'Critical' : 'Information',
        titel: `${g.length} geprüfte${g.length === 1 ? 'r' : ''} Spielbericht${g.length === 1 ? '' : 'e'} nach nuLiga übertragen`,
        text: probleme.length
          ? `Letzter Sammellauf: ${probleme.slice(0, 3).map((x) => `${datDe(x.datum)} ${x.gast}: ${x.nuliga_hinweis}`).join(' · ')}`
          : 'In nuLiga die Ergebniserfassung öffnen und im Feld „TC-Vereinsportal → nuLiga“ den Sammellauf starten.',
        datum: g[0].datum, pfad: '/tco/spielberichte?tab=pruefung',
      });
    }
  }
  // zurückgegebene Berichte: an die, die sie bearbeiten (der Sportwart hat sie selbst zurückgegeben)
  const zurueck = rows.filter((x) => x.status === 'entwurf');
  if (!pruefen && zurueck.length) {
    const k = await rechteKontext(db, req.user?.id || null, alle, eigene);
    for (const r of zurueck.filter((x) => k.darf(x as never))) {
      out.push({
        key: `SPIELBERICHT_RUECKGABE:${r.id}`, bereich: 'Mannschaftsführer', icon: 'response', state: 'Critical',
        titel: `Spielbericht zurückgegeben: ${r.heim} – ${r.gast}`,
        text: `${datDe(r.datum)} · ${r.rueckgabe_von ?? 'Sportwart'}: ${String(r.rueckgabe_text).slice(0, 160)}`,
        datum: r.zurueck ?? r.datum, pfad: `/tco/spielberichte?id=${r.id}`,
      });
    }
  }
  return out;
}


// ---------------------------------------------------------------- Spielbericht an den Gegner (E-Mail mit PDF)

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** E-Mail-Adresse des Gegners setzen oder löschen (auch nach dem Einreichen, solange nicht gesendet werden muss) */
export async function gegnerMailSetzen(tx: Db, id: number, email: string | null): Promise<string> {
  const b = await berichtLesen(tx, id);
  if (!b.gespeichert) throw new BusinessError('Bitte den Spielbericht zuerst sichern.');
  if (!b.gegner) throw new BusinessError('Bei einem Vereinsduell gibt es keinen Gegner, an den der Bericht geht.');
  const e = email?.trim().toLowerCase() || null;
  if (e && !EMAIL.test(e)) throw new BusinessError(`„${email}“ ist keine gültige E-Mail-Adresse.`);
  await tx`update tco.sb_berichte set gegner_email = ${e}, versand_fehler = null where spieltag_id = ${id}`;
  if (e) {
    const team = b.gegner === 'heim' ? b.spieltag.heim : b.spieltag.gast;
    await tx`insert into tco.sb_gegner_kontakte (team, email) values (${team}, ${e}) on conflict (team) do update set email = excluded.email`;
  }
  return e ? (b.status === 'entwurf' ? `E-Mail-Adresse gesichert – der Bericht geht beim Einreichen als PDF an ${e}.` : `E-Mail-Adresse gesichert (${e}).`) : 'E-Mail-Adresse entfernt.';
}

/**
 * Bericht als PDF an den Gegner senden (nach dem Einreichen automatisch, sonst „Jetzt senden“). Der Versand läuft nach
 * der Transaktion; ein Fehler hält das Einreichen nicht auf, steht am Bericht und – über das Mailprotokoll – im
 * Arbeitsvorrat der Administration. Liefert einen Satz für die Rückmeldung oder null, wenn keine Adresse eingetragen ist.
 */
export async function anGegnerSenden(db: Db, id: number, wer: string, senden: (m: {
  an: string; betreff: string; text: string; dateiname: string; pdf: Buffer; objekt: string;
}) => Promise<{ status: string; fehler?: string }>, texte: (werte: Record<string, string>) => Promise<{ betreff: string; text: string }>,
pdf: (b: Awaited<ReturnType<typeof berichtLesen>>) => Promise<Buffer>,
/** Versandergebnis speichern – mit Änderungsbeleg im Namen des Benutzers (Aufrufer: change()) */
merken: (fn: (tx: Db) => Promise<unknown>) => Promise<unknown> = (fn) => fn(db)): Promise<string | null> {
  const b = await berichtLesen(db, id);
  const an = b.gegnerMail?.email;
  if (!an) return null;
  if (b.status === 'entwurf') throw new BusinessError('Gesendet wird der eingereichte Bericht – bitte zuerst einreichen.');
  const w = berichtWerten(b.daten);
  const p = w.summe;
  const datum = b.spieltag.datum.split('-').reverse().join('.');
  const t = await texte({
    Heim: b.spieltag.heim, Gast: b.spieltag.gast, Datum: datum, Liga: b.spieltag.liga,
    Ergebnis: `${p.punkte[0]}:${p.punkte[1]} (Sätze ${p.saetze[0]}:${p.saetze[1]}, Spiele ${p.spiele[0]}:${p.spiele[1]})`,
    Sieger: w.sieger === 'a' ? b.spieltag.heim : w.sieger === 'b' ? b.spieltag.gast : w.sieger === 'x' ? 'Unentschieden' : 'noch offen',
  });
  let fehler: string | null = null;
  try {
    const r = await senden({
      an, betreff: t.betreff, text: t.text, objekt: `SB-${id}`, pdf: await pdf(b),
      dateiname: `Spielbericht ${datum} ${b.spieltag.heim} - ${b.spieltag.gast}.pdf`.replace(/[^\wäöüÄÖÜß .()-]/g, '_'),
    });
    if (r.status !== 'gesendet') fehler = r.fehler || `Status ${r.status}`;
  } catch (e) { fehler = (e as Error).message; }
  if (fehler) {
    const f = fehler.slice(0, 500);
    await merken((tx) => tx`update tco.sb_berichte set versand_fehler = ${f} where spieltag_id = ${id}`);
    return `Die E-Mail an ${an} wurde nicht gesendet: ${fehler}`;
  }
  await merken((tx) => tx`update tco.sb_berichte set versand_am = now(), versand_an = ${an}, versand_von = ${wer}, versand_fehler = null where spieltag_id = ${id}`);
  return `Spielbericht als PDF an ${an} gesendet.`;
}
