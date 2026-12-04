/**
 * Folien in Vorstandssitzungen (Eintragsart „Folie“): Inhalte je Bereich laden (Voransicht) und PowerPoint erzeugen.
 *
 * Vorlage `assets/praesentation_folien.pptx`: Folie n = LAYOUTS[n-1]. Je Bereich Z liegen alle erlaubten Varianten
 * übereinander (Objektnamen „Z Kachel …“, „Z Diagramm …“, „Z Tabelle …“, „Z Text“, „Z Bild“); die gewählte bleibt,
 * die übrigen werden entfernt. Diagramme bekommen Farben und Strichart wie in der Vereinsübersicht.
 * Es wird nur gelesen.
 */
import type { Db } from '../verein.js';
import { asset, vereinLesen } from '../verein.js';
import { dat, heute } from '../format.js';
import { sitzungNr } from '../vorstand/regeln.js';
import { datenLaden, diagrammLaden, DIAGRAMME, reihenStil, reihenTyp, tabelleLaden, TABELLEN, type Daten } from './bausteine.js';
import { BEREICH_TYPEN, layoutVon, LAYOUTS, type FolieDaten, folieNormalisieren } from './layouts.js';
import { folieEntfernen, folienPfade, lesen, ordnen, schreiben, type Diagramm } from './pptx.js';
import { festwerteAufloesen, folieEinsetzen, textZeilen, type FolieVoransicht, type VorschauBereich } from './folien-bau.js';

export type { FolieVoransicht, VorschauBereich } from './folien-bau.js';

/** Sitzung und TOP, zu denen eine Folie gehört */
export interface FolienKontext {
  sitzung_id: number; sitzung_nr: string; sitzung_titel: string; art: string; jahr: number; datum: string;
  top_id: number; top_nr: number; top_titel: string;
}

export async function folienKontext(db: Db, topId: number): Promise<FolienKontext | null> {
  const [r] = await db`
    select t.id as top_id, t.titel as top_titel, s.id as sitzung_id, s.titel as s_titel, s.art, s.jahr, s.lfd, s.reihe,
           coalesce(s.datum, current_date)::text as datum,
           (select count(*) from tco.vs_tops x where x.sitzung_id = t.sitzung_id and (x.pos < t.pos or (x.pos = t.pos and x.id <= t.id)))::int as nr
      from tco.vs_tops t join tco.vs_sitzungen s on s.id = t.sitzung_id where t.id = ${topId}`;
  if (!r) return null;
  return {
    sitzung_id: Number(r.sitzung_id), sitzung_nr: sitzungNr(Number(r.jahr), Number(r.lfd), r.reihe as string), sitzung_titel: r.s_titel as string,
    art: r.art as string, jahr: Number(r.jahr), datum: r.datum as string, top_id: Number(r.top_id), top_nr: Number(r.nr), top_titel: r.top_titel as string,
  };
}

/** Daten je Jahr nur einmal laden (alle Kennzahlen sind teuer) */
type Cache = Map<number, Promise<Daten>>;
const daten = (db: Db, c: Cache, jahr: number) => { if (!c.has(jahr)) c.set(jahr, datenLaden(db, jahr, {})); return c.get(jahr)!; };

interface Aufgeloest { vorschau: FolieVoransicht; bilder: Map<string, Buffer>; diagramme: Map<string, Diagramm> }

/** Inhalte einer Folie auflösen (Kennzahlen, Diagramme, Tabellen, Texte, Bilder) */
export async function folieAufloesen(db: Db, roh: Partial<FolieDaten>, k: FolienKontext, c: Cache = new Map()): Promise<Aufgeloest> {
  const f = folieNormalisieren(roh);
  const l = layoutVon(f.layout);
  const jahr = f.jahr ?? k.jahr;
  const d = await daten(db, c, jahr);
  const hinweise: string[] = [];
  const bilder = new Map<string, Buffer>();
  const diagramme = new Map<string, Diagramm>();
  const bereiche: VorschauBereich[] = [];
  for (const b of f.bereiche) {
    const v: VorschauBereich = { z: b.z, typ: b.typ, leer: true };
    if (b.typ === 'KENNZAHL' && b.schluessel) {
      const kpi = d.kpis.get(b.schluessel);
      if (kpi) v.kpi = { key: kpi.key, title: kpi.title, subtitle: kpi.subtitle, value: kpi.value, unit: kpi.unit === 'EUR' ? '€' : kpi.unit, delta: kpi.delta, state: kpi.state, trend: kpi.trend, details: kpi.details };
      else hinweise.push(`Bereich ${b.z}: Kennzahl ${b.schluessel} gibt es nicht.`);
    } else if (b.typ === 'DIAGRAMM' && b.schluessel) {
      const def = DIAGRAMME[b.schluessel];
      const dia = def ? await diagrammLaden(db, b.schluessel, jahr) : undefined;
      if (def && dia) {
        const typen = dia.serien.map((s, i) => reihenTyp(def.art, s.typ ?? def.stil?.[i]?.typ));
        v.diagramm = {
          titel: def.titel, art: def.art, kategorien: dia.kategorien,
          serien: dia.serien.map((s, i) => { const st = reihenStil(b.schluessel!, i, typen); return { name: s.name, werte: s.werte, farbe: st.farbe, gestrichelt: !!st.gestrichelt, typ: typen[i] }; }),
        };
        diagramme.set(b.z, { ...dia, serien: dia.serien.map((s, i) => ({ ...s, typ: typen[i] })) });
      } else hinweise.push(`Bereich ${b.z}: Diagramm ${b.schluessel} gibt es nicht.`);
    } else if (b.typ === 'DIAGRAMM' && b.daten) {
      // Festwerte (nur ohne Schlüssel – der Schlüssel hat Vorrang, siehe folieNormalisieren)
      const fw = festwerteAufloesen(b.daten);
      diagramme.set(b.z, fw.diagramm);
      v.diagramm = fw.vorschau;
    } else if (b.typ === 'TABELLE' && b.schluessel) {
      const def = TABELLEN[b.schluessel];
      if (def) v.tabelle = { titel: def.titel, ...((await tabelleLaden(db, b.schluessel, jahr)) ?? { kopf: ['Hinweis'], zeilen: [['Keine Daten']] }) };
      else hinweise.push(`Bereich ${b.z}: Tabelle ${b.schluessel} gibt es nicht.`);
    } else if (b.typ === 'TEXT' && b.text) {
      v.text = textZeilen(b.text);
    } else if (b.typ === 'BILD' && b.anlage_id) {
      const [a] = await db`select id, dateiname, mime, inhalt from tco.vs_anlagen where id = ${b.anlage_id} and sitzung_id = ${k.sitzung_id} and url is null`;
      if (a && String(a.mime).startsWith('image/')) {
        v.bild = { anlage_id: Number(a.id), dateiname: a.dateiname as string, url: `/api/m/tco/vorstand/sitzungen/${k.sitzung_id}/anlagen/${a.id}` };
        bilder.set(b.z, Buffer.from(a.inhalt as Uint8Array));
      } else hinweise.push(`Bereich ${b.z}: Das Bild gibt es nicht (mehr) in den Anlagen der Sitzung.`);
    }
    v.leer = !(v.kpi || v.diagramm || v.tabelle || v.text || v.bild);
    if (v.leer && !hinweise.some((h) => h.startsWith(`Bereich ${b.z}:`))) hinweise.push(`Bereich ${b.z} (${BEREICH_TYPEN[b.typ]}) ist leer.`);
    bereiche.push(v);
  }
  return {
    vorschau: {
      layout: l.code, titel: f.titel || k.top_titel, kopf: f.kopf ?? `TOP ${k.top_nr} · ${k.top_titel}`,
      fuss: `${k.sitzung_nr} ${k.sitzung_titel} · Stand ${dat(heute())}`, notizen: f.notizen ?? '', hinweise, bereiche,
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
