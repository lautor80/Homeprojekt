/**
 * Folien in Vorstandssitzungen (Eintragsart „Folie“): Inhalte je Bereich laden (Voransicht) und PowerPoint erzeugen.
 *
 * Vorlage `assets/praesentation_folien.pptx`: Folie n = LAYOUTS[n-1]. Je Bereich Z liegen alle erlaubten Varianten
 * übereinander (Objektnamen „Z Kachel …“, „Z Zahl …“, „Z Diagramm …“, „Z Tabelle …“, „Z Text“, „Z Bild“, „Z Agenda“,
 * „Z Aufgaben …“, „Z Beschluss …“, „Z Personen …“, „Z Zeit …“); die gewählte bleibt, die übrigen werden entfernt.
 * Diagramme bekommen Farben und Strichart wie in der Vereinsübersicht. Automatische Inhalte kommen aus der Sitzung
 * (Tagesordnung, offene Aufgaben, Beschlüsse des TOP), dem Vereinskalender (Termine der nächsten 6 Monate), den
 * Vereinsjubiläen seit der letzten Generalversammlung (vorstand/gv.ts) und der Vorstandsgruppe. Es wird nur gelesen.
 */
import type { Db } from '../verein.js';
import { asset, vereinLesen } from '../verein.js';
import { dat, heute } from '../format.js';
import { beschlussNr, sitzungNr } from '../vorstand/regeln.js';
import { cfgLesen, vorstandLesen } from '../vorstand/logik.js';
import { jubilareSeitGv } from '../vorstand/gv.js';
import { datenLaden, diagrammDef, diagrammLaden, reihenStil, reihenTyp, tabelleDef, tabelleLaden, type Daten } from './bausteine.js';
import { deckblattTexte } from './deckblatt.js';
import { AUTO_TEXT, BEREICH_TYPEN, layoutVon, LAYOUTS, PERSONEN_MAX, ZEITSTRAHL_MAX, type FolieDaten, folieNormalisieren, zahlenJahr } from './layouts.js';
import { folieEntfernen, folienPfade, lesen, ordnen, schreiben, type Diagramm } from './pptx.js';
import { anlageInhalt, dateiAus } from '../vorstand/anlagen-ablage.js';
import {
  festwerteAufloesen, folieEinsetzen, personenAusText, textZeilen, zeitstrahlAusText, type DiagrammDaten, type FolieVoransicht, type KachelDaten, type VorschauBereich,
} from './folien-bau.js';

export type { FolieVoransicht, VorschauBereich } from './folien-bau.js';

/**
 * Sitzung und TOP, zu denen eine Folie gehört; datum, beginn, ort bei verknüpfter Veranstaltung von dort.
 * Deckblatt ohne Folien (sitzungKontext): top_id 0, top_nr 0, top_titel leer.
 */
export interface FolienKontext {
  sitzung_id: number; sitzung_nr: string; sitzung_titel: string; art: string; jahr: number; datum: string;
  top_id: number; top_nr: number; top_titel: string;
  beginn?: string | null; ort?: string | null; leitung?: string | null;
}

export async function folienKontext(db: Db, topId: number): Promise<FolienKontext | null> {
  const [r] = await db`
    select t.id as top_id, t.titel as top_titel, s.id as sitzung_id, s.titel as s_titel, s.art, s.jahr, s.lfd, s.reihe, s.leitung,
           coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum, current_date)::text as datum,
           to_char(case when e.id is not null and not e.ganztags then (e.beginn at time zone 'Europe/Berlin')::time else s.beginn end, 'HH24:MI') as beginn,
           coalesce(e.ort, s.ort) as ort,
           (select count(*) from tco.vs_tops x where x.sitzung_id = t.sitzung_id and (x.pos < t.pos or (x.pos = t.pos and x.id <= t.id)))::int as nr
      from tco.vs_tops t join tco.vs_sitzungen s on s.id = t.sitzung_id left join tco.kal_events e on e.id = s.event_id where t.id = ${topId}`;
  if (!r) return null;
  return {
    sitzung_id: Number(r.sitzung_id), sitzung_nr: sitzungNr(Number(r.jahr), Number(r.lfd), r.reihe as string), sitzung_titel: r.s_titel as string,
    art: r.art as string, jahr: Number(r.jahr), datum: r.datum as string, top_id: Number(r.top_id), top_nr: Number(r.nr), top_titel: r.top_titel as string,
    beginn: (r.beginn as string) ?? null, ort: (r.ort as string) ?? null, leitung: (r.leitung as string) ?? null,
  };
}

/**
 * Gesicherte Folien (Einträge der Art FOLIE) mit Kontext, Reihenfolge TOP, dann Eintrag – für eine Folie, einen TOP oder
 * die ganze Sitzung (Herunterladen und Einbetten ins Protokoll-PDF).
 */
export async function gesicherteFolien(db: Db, wo: { eintrag?: number; top?: number; sitzung?: number }): Promise<{ id: number; folie: Partial<FolieDaten>; kontext: FolienKontext }[]> {
  const rows = await db`
    select x.id, x.top_id, x.text, x.folie from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id
     where x.art = 'FOLIE'
       and (${wo.eintrag ?? null}::int is null or x.id = ${wo.eintrag ?? null}::int)
       and (${wo.top ?? null}::int is null or x.top_id = ${wo.top ?? null}::int)
       and (${wo.sitzung ?? null}::int is null or t.sitzung_id = ${wo.sitzung ?? null}::int)
     order by t.pos, t.id, x.pos, x.id`;
  const k = new Map<number, FolienKontext | null>();
  const out: { id: number; folie: Partial<FolieDaten>; kontext: FolienKontext }[] = [];
  for (const r of rows) {
    const tid = Number(r.top_id);
    if (!k.has(tid)) k.set(tid, await folienKontext(db, tid));
    const kx = k.get(tid);
    if (kx) out.push({ id: Number(r.id), folie: { ...(r.folie as FolieDaten), titel: r.text as string }, kontext: kx });
  }
  return out;
}

/** Kontext einer Sitzung ohne TOP (Deckblatt, auch wenn die Sitzung keine Folien hat) */
export async function sitzungKontext(db: Db, sitzungId: number): Promise<FolienKontext | null> {
  const [r] = await db`
    select s.id as sitzung_id, s.titel as s_titel, s.art, s.jahr, s.lfd, s.reihe, s.leitung,
           coalesce((e.beginn at time zone 'Europe/Berlin')::date, s.datum, current_date)::text as datum,
           to_char(case when e.id is not null and not e.ganztags then (e.beginn at time zone 'Europe/Berlin')::time else s.beginn end, 'HH24:MI') as beginn,
           coalesce(e.ort, s.ort) as ort
      from tco.vs_sitzungen s left join tco.kal_events e on e.id = s.event_id where s.id = ${sitzungId}`;
  if (!r) return null;
  return {
    sitzung_id: Number(r.sitzung_id), sitzung_nr: sitzungNr(Number(r.jahr), Number(r.lfd), r.reihe as string), sitzung_titel: r.s_titel as string,
    art: r.art as string, jahr: Number(r.jahr), datum: r.datum as string, top_id: 0, top_nr: 0, top_titel: '',
    beginn: (r.beginn as string) ?? null, ort: (r.ort as string) ?? null, leitung: (r.leitung as string) ?? null,
  };
}

const WOCHENTAG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
/** „Dienstag, 01.03.2093 · 19:30 Uhr · Clubhaus“ (Titelfolie L11, wenn der Text leer ist) */
export function terminText(k: Pick<FolienKontext, 'datum' | 'beginn' | 'ort'>): string {
  const tag = /^\d{4}-\d{2}-\d{2}/.test(k.datum) ? WOCHENTAG[new Date(`${k.datum.slice(0, 10)}T12:00:00Z`).getUTCDay()] : '';
  return [`${tag ? `${tag}, ` : ''}${dat(k.datum)}`, k.beginn ? `${k.beginn} Uhr` : null, k.ort?.trim() || null].filter(Boolean).join(' · ');
}
/** „Nachname, Vorname“ → „Vorname Nachname“ */
const anzeigeName = (n: string) => n.replace(/^\s*([^,]+?),\s*(.+?)\s*$/, '$2 $1');

/** Daten je Jahr nur einmal laden (alle Kennzahlen sind teuer) */
type Cache = Map<number, Promise<Daten>>;
const daten = (db: Db, c: Cache, jahr: number) => { if (!c.has(jahr)) c.set(jahr, datenLaden(db, jahr, {})); return c.get(jahr)!; };

type KpiZeile = Daten['kpis'] extends Map<string, infer K> ? K : never;

interface Aufgeloest { vorschau: FolieVoransicht; bilder: Map<string, Buffer>; diagramme: Map<string, Diagramm> }

/**
 * Diagramm des Katalogs (auch EW_/ED_) als Voransicht und für PowerPoint – Farben, Strichart, Achsen wie in der
 * Vereinsübersicht bzw. aus dem Baukasten. Auch für die Cockpits (cockpit/routes.ts). undefined = gibt es nicht.
 */
export async function katalogDiagramm(db: Db, key: string, jahr: number, titel: (t: string) => string = (t) => t): Promise<{ vorschau: DiagrammDaten; diagramm: Diagramm; bereich: string } | undefined> {
  const def = await diagrammDef(db, key);
  const dia = def ? await diagrammLaden(db, key, jahr) : undefined;
  if (!def || !dia) return undefined;
  const typen = dia.serien.map((s, i) => reihenTyp(def.art, s.typ ?? def.stil?.[i]?.typ));
  // Eigene Diagramme (Baukasten) bringen Farbe, Strichart, Achse und Lücken je Reihe mit (dia.aufbau)
  const ab = dia.aufbau;
  return {
    bereich: def.bereich,
    vorschau: {
      titel: titel(def.titel), art: def.art, kategorien: dia.kategorien,
      serien: dia.serien.map((s, i) => {
        const a = ab?.reihen[i];
        if (a) return { name: s.name, werte: s.werte, farbe: a.farbe, gestrichelt: a.gestrichelt, typ: typen[i], achse: a.achse, leer: a.leer ?? [], rolle: a.ziel ? 'ziel' as const : 'reihe' as const };
        const st = reihenStil(key, i, typen, def);
        return { name: s.name, werte: s.werte, farbe: st.farbe, gestrichelt: !!st.gestrichelt, typ: typen[i] };
      }),
      ...(ab ? { gestapelt: ab.gestapelt, werteZeigen: ab.werte } : {}),
    },
    diagramm: { ...dia, serien: dia.serien.map((s, i) => ({ ...s, typ: typen[i] })) },
  };
}

/** Inhalte einer Folie auflösen (Kennzahlen, Diagramme, Tabellen, Texte, Bilder und automatische Inhalte der Sitzung) */
export async function folieAufloesen(db: Db, roh: Partial<FolieDaten>, k: FolienKontext, c: Cache = new Map()): Promise<Aufgeloest> {
  const f = folieNormalisieren(roh);
  const l = layoutVon(f.layout, f.eigen);
  // ohne eigenes Jahr: Berichtsjahr der Sitzung (zahlenJahr – GV: Vorjahr)
  const basisJahr = f.jahr ?? zahlenJahr(k.art, k.jahr);
  // zeigt ein Bereich das Vorjahr, tragen alle Katalog-Inhalte der Folie ihr Jahr im Titel
  const mitJahr = f.bereiche.some((b) => b.versatz === -1);
  const hinweise: string[] = [];
  const bilder = new Map<string, Buffer>();
  const diagramme = new Map<string, Diagramm>();
  const bereiche: VorschauBereich[] = [];
  const kachel = (kpi: KpiZeile, jahr: number): KachelDaten => ({
    key: kpi.key, title: mitJahr ? `${kpi.title} · ${jahr}` : kpi.title, subtitle: kpi.subtitle, value: kpi.value, unit: kpi.unit === 'EUR' ? '€' : kpi.unit,
    delta: kpi.delta, state: kpi.state, trend: kpi.trend, details: kpi.details,
  });
  for (const b of f.bereiche) {
    const v: VorschauBereich = { z: b.z, typ: b.typ, leer: true };
    const jahr = basisJahr + (b.versatz ?? 0);
    if (jahr !== basisJahr) v.jahr = jahr;
    const mj = (t: string) => (mitJahr ? `${t} · ${jahr}` : t);
    if ((b.typ === 'KENNZAHL' || b.typ === 'ZAHL') && b.schluessel) {
      const kpi = (await daten(db, c, jahr)).kpis.get(b.schluessel);
      if (kpi) v[b.typ === 'ZAHL' ? 'zahl' : 'kpi'] = kachel(kpi, jahr);
      else hinweise.push(`Bereich ${b.z}: Kennzahl ${b.schluessel} gibt es nicht.`);
    } else if (b.typ === 'DIAGRAMM' && b.schluessel) {
      const kd = await katalogDiagramm(db, b.schluessel, jahr, mj);
      if (kd) {
        v.diagramm = kd.vorschau;
        diagramme.set(b.z, kd.diagramm);
      } else hinweise.push(`Bereich ${b.z}: Diagramm ${b.schluessel} gibt es nicht.`);
    } else if (b.typ === 'DIAGRAMM' && b.daten) {
      // Festwerte (nur ohne Schlüssel – der Schlüssel hat Vorrang, siehe folieNormalisieren); Festwerte haben kein Jahr
      const fw = festwerteAufloesen(b.daten);
      diagramme.set(b.z, fw.diagramm);
      v.diagramm = fw.vorschau;
    } else if (b.typ === 'TABELLE' && b.schluessel) {
      const def = await tabelleDef(db, b.schluessel);
      if (def) v.tabelle = { titel: mj(def.titel), ...((await tabelleLaden(db, b.schluessel, jahr)) ?? { kopf: ['Hinweis'], zeilen: [['Keine Daten']] }) };
      else hinweise.push(`Bereich ${b.z}: Tabelle ${b.schluessel} gibt es nicht.`);
    } else if (b.typ === 'TEXT') {
      const auto = l.bereiche.find((x) => x.z === b.z)?.auto;
      if (b.text) v.text = textZeilen(b.text);
      else if (l.deckblatt) v.text = deckblattTexte(k)[b.z as 'A' | 'B' | 'C'] || undefined;
      else if (auto === AUTO_TEXT.TERMIN) v.text = terminText(k);
      else if (auto) v.text = auto;
    } else if (b.typ === 'BILD' && b.anlage_id) {
      const [a] = await db`select id, dateiname, mime, inhalt, paperless_id, immich_id from tco.vs_anlagen where id = ${b.anlage_id} and sitzung_id = ${k.sitzung_id} and url is null`;
      if (a && String(a.mime).startsWith('image/')) {
        v.bild = { anlage_id: Number(a.id), dateiname: a.dateiname as string, url: `/api/m/tco/vorstand/sitzungen/${k.sitzung_id}/anlagen/${a.id}` };
        // Bild aus dem Portal oder aus Paperless (Issue 639)
        try { bilder.set(b.z, await anlageInhalt(dateiAus(a))); } catch (e) { hinweise.push(`Bereich ${b.z}: ${(e as Error).message}`); }
      } else hinweise.push(`Bereich ${b.z}: Das Bild gibt es nicht (mehr) in den Anlagen der Sitzung.`);
    } else if (b.typ === 'AGENDA') {
      const tops = await db`select id, titel from tco.vs_tops where sitzung_id = ${k.sitzung_id} order by pos, id`;
      v.agenda = tops.map((t, i) => ({ nr: i + 1, titel: t.titel as string, aktiv: Number(t.id) === k.top_id }));
    } else if (b.typ === 'AUFGABEN') {
      const sitzung = b.quelle === 'SITZUNG';
      const rows = await db`
        select x.text, x.verantwortlich, x.faellig::text as faellig, t.id as top_id
          from tco.vs_eintraege x join tco.vs_tops t on t.id = x.top_id
         where x.art = 'AUFGABE' and x.erledigt_am is null and ${sitzung ? db`t.sitzung_id = ${k.sitzung_id}` : db`t.id = ${k.top_id}`}
         order by t.pos, t.id, x.faellig nulls last, x.pos, x.id`;
      const nrn = sitzung ? new Map((await db`select id from tco.vs_tops where sitzung_id = ${k.sitzung_id} order by pos, id`).map((t, i) => [Number(t.id), i + 1])) : null;
      v.aufgaben = {
        titel: sitzung ? 'Offene Aufgaben der Sitzung' : 'Offene Aufgaben',
        zeilen: rows.map((r) => ({ text: r.text as string, verantwortlich: (r.verantwortlich as string) ?? '', faellig: dat(r.faellig as string | null), top_nr: nrn?.get(Number(r.top_id)) ?? null })),
      };
    } else if (b.typ === 'BESCHLUSS' && b.eintrag_id) {
      const [x] = await db`select text, nr_jahr, nr_lfd, ja, nein, enthaltung, ergebnis from tco.vs_eintraege
                            where id = ${b.eintrag_id} and top_id = ${k.top_id} and art = 'BESCHLUSS'`;
      const n = (z: unknown) => (z == null ? null : Number(z));
      if (x) v.beschluss = { nr: beschlussNr(Number(x.nr_jahr), Number(x.nr_lfd)), text: textZeilen(x.text as string), ja: n(x.ja), nein: n(x.nein), enthaltung: n(x.enthaltung), ergebnis: (x.ergebnis as 'ANGENOMMEN' | 'ABGELEHNT') ?? null };
      else hinweise.push(`Bereich ${b.z}: Den Beschluss gibt es in diesem Tagesordnungspunkt nicht (mehr).`);
    } else if (b.typ === 'PERSONEN') {
      let titel = 'Personen', liste: { name: string; zusatz: string }[] = [];
      if (b.quelle === 'JUBILARE') {
        const j = await jubilareSeitGv(db, k.sitzung_id, heute());
        titel = `Jubilare ${j.letzte_gv ? 'seit der letzten Generalversammlung' : 'der letzten 12 Monate'} (${dat(j.zeitraum.von)} – ${dat(j.zeitraum.bis)})`;
        liste = [...j.anlaesse].sort((a, z) => z.zahl - a.zahl || a.name.localeCompare(z.name, 'de'))
          .map((a) => ({ name: anzeigeName(a.name), zusatz: `${a.zahl} Jahre · ${dat(a.datum)}` }));
      } else if (b.quelle === 'VORSTAND') {
        titel = 'Vorstand';
        liste = (await vorstandLesen(db, (await cfgLesen(db)).gruppe_id)).map((p) => ({ name: `${p.vorname} ${p.nachname}`.trim(), zusatz: p.rolle ?? '' }));
      } else liste = personenAusText(b.text);
      // höchstens 24 Zeilen: bei mehr Personen 23 und „… und n weitere“
      const max = liste.length > PERSONEN_MAX ? PERSONEN_MAX - 1 : PERSONEN_MAX;
      if (b.quelle !== 'TEXT' || liste.length) v.personen = { titel, liste: liste.slice(0, max), weitere: liste.length - Math.min(liste.length, max) };
    } else if (b.typ === 'ZEITSTRAHL') {
      if (b.quelle === 'KALENDER') {
        const rows = await db`
          select e.titel, (e.beginn at time zone 'Europe/Berlin')::date::text as datum from tco.kal_events e
           where not e.abgesagt and e.kategorie not in ('TRAINING', 'MANNSCHAFT')
             and (e.beginn at time zone 'Europe/Berlin')::date >= ${k.datum}::date
             and (e.beginn at time zone 'Europe/Berlin')::date <= (${k.datum}::date + interval '6 months')::date
             and e.id is distinct from (select event_id from tco.vs_sitzungen where id = ${k.sitzung_id})
           order by e.beginn, e.id limit ${ZEITSTRAHL_MAX}`;
        v.zeitstrahl = rows.length ? rows.map((r) => ({ datum: dat(r.datum as string), text: r.titel as string })) : [{ datum: '', text: 'Keine Termine in den nächsten 6 Monaten' }];
      } else {
        const m = zeitstrahlAusText(b.text);
        if (m.length) v.zeitstrahl = m;
      }
    }
    v.leer = !(v.kpi || v.zahl || v.diagramm || v.tabelle || v.text || v.bild || v.agenda || v.aufgaben || v.beschluss || v.personen || v.zeitstrahl);
    // automatische Bereiche ohne Inhalt (z. B. Deckblatt ohne Berichtszeitraum und Leitung) sind kein Fehler
    if (v.leer && !(b.typ === 'TEXT' && l.bereiche.find((x) => x.z === b.z)?.auto) && !hinweise.some((h) => h.startsWith(`Bereich ${b.z}:`))) hinweise.push(`Bereich ${b.z} (${BEREICH_TYPEN[b.typ]}) ist leer.`);
    bereiche.push(v);
  }
  const sitzungsTitel = l.code === 'L11' || !!l.deckblatt;
  const titel = f.titel || (sitzungsTitel ? k.sitzung_titel : k.top_titel);
  return {
    vorschau: {
      layout: l.code, ...(f.eigen ? { eigen: f.eigen } : {}), titel, kopf: f.kopf ?? (sitzungsTitel ? k.sitzung_nr : `TOP ${k.top_nr} · ${k.top_titel}`),
      fuss: `${[k.sitzung_nr, k.sitzung_titel].filter(Boolean).join(' ')} · Stand ${dat(heute())}`, notizen: f.notizen ?? '', hinweise, bereiche,
    },
    bilder, diagramme,
  };
}

/** PowerPoint aus Folien (in dieser Reihenfolge); Hinweise gesammelt */
export async function folienPptx(db: Db, folien: { folie: Partial<FolieDaten>; kontext: FolienKontext }[]): Promise<{ datei: Buffer; hinweise: string[]; anzahl: number }> {
  const t = lesen(asset('praesentation_folien.pptx'));
  const basis = folienPfade(t);
  if (basis.length < LAYOUTS.length) throw new Error('Die Folienvorlage ist unvollständig.');
  const verein = (await vereinLesen(db)).name;
  const cache: Cache = new Map();
  const hinweise: string[] = [];
  const reihe: string[] = [];
  for (const [i, x] of folien.entries()) {
    const a = await folieAufloesen(db, x.folie, x.kontext, cache);
    const r = folieEinsetzen(t, basis, a.vorschau, a.diagramme, a.bilder, verein);
    for (const h of [...a.vorschau.hinweise, ...r.hinweise]) hinweise.push(folien.length > 1 ? `Folie ${i + 1} „${a.vorschau.titel}“: ${h}` : h);
    reihe.push(r.pfad);
  }
  for (const b of basis) folieEntfernen(t, b);
  ordnen(t, reihe);
  return { datei: schreiben(t), hinweise, anzahl: reihe.length };
}
