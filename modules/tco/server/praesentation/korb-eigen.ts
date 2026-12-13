/**
 * Sammelkorb mit eigenem Layout (#655, Stufe 2): Statt „ein Inhalt je Folie“ in der Standardvorlage verteilt das Portal
 * die Einträge des Korbs auf die Bereiche eines gesicherten eigenen Layouts – in der Folienvorlage der Vorstandssitzungen.
 *
 * Regeln (korbFolien, ohne Datenbank):
 *   - Jeder Eintrag kommt in den nächsten freien Bereich seiner Art (Kennzahl → Kennzahl oder Große Zahl, Diagramm,
 *     Tabelle, Textfolie → Text). Ist keiner mehr frei, beginnt eine neue Folie mit demselben Layout.
 *   - Ein Eintrag mit eigenem Folientitel beginnt eine neue Folie (wie bei den Kennzahlen der Standardvorlage).
 *   - Kommentare stehen im ersten freien Textbereich der Folie, sonst in den Notizen.
 *   - Hat das Layout gar keinen Bereich dieser Art, bekommt der Eintrag eine eigene Folie mit einem festen Layout
 *     (L13 Große Zahl, L04/L05 Diagramm, L08 Tabelle, L01 Text). Kapitel = L02.
 * Titelfolie (L11) und Schlussfolie (L24) kommen wie in der Standardvorlage dazu.
 */
import type { Db } from '../verein.js';
import { vereinLesen } from '../verein.js';
import { heute } from '../format.js';
import { DIAGRAMME, ewKoepfe, TABELLEN, type DiagrammKopf } from './bausteine.js';
import type { Eingaben, KorbEintrag } from './erzeugen.js';
import { folienPptx, type FolienKontext } from './folien.js';
import { eigenesLayoutFest, layoutVon, mitKommentar, type BereichTyp, type EigeneAufteilung, type FolieBereich, type FolieDaten, type Layout } from './layouts.js';

const ARTEN: Partial<Record<KorbEintrag['art'], BereichTyp[]>> = { KPI: ['KENNZAHL', 'ZAHL'], DIAGRAMM: ['DIAGRAMM'], TABELLE: ['TABELLE'], TEXT: ['TEXT'] };

/** Korb → Folien (ohne Titel- und Schlussfolie). ew: Köpfe der Eigenen Werte/Diagramme (ewKoepfe) */
export function korbFolien(eintraege: KorbEintrag[], aufteilung: EigeneAufteilung, ew: Map<string, DiagrammKopf> = new Map()): FolieDaten[] {
  const fest = eigenesLayoutFest(aufteilung);
  const eigen: EigeneAufteilung = { name: aufteilung.name ?? null, bereiche: fest.bereiche.map(({ z, x, y, w, h, vorgabe }) => ({ z, x, y, w, h, vorgabe })) };
  const out: FolieDaten[] = [];
  let offen: { titel: string; bereiche: FolieBereich[]; kommentare: string[] } | null = null;
  const fertig = (l: Layout, titel: string, bereiche: FolieBereich[], kommentare: string[], eigenes: boolean) => {
    const mk = mitKommentar(l, bereiche, kommentare.join('\n'));
    out.push({ layout: l.code, titel, bereiche: mk.bereiche, notizen: mk.notizen, ...(eigenes ? { eigen } : {}) });
  };
  const schliessen = () => {
    if (offen) fertig(fest, offen.titel || fest.name, offen.bereiche, offen.kommentare, true);
    offen = null;
  };
  for (const e of eintraege) {
    const titel = e.titel?.trim() ?? '';
    const text = e.text?.trim() ?? '';
    if (e.art === 'KAPITEL') {
      schliessen();
      out.push({ layout: 'L02', titel, bereiche: text ? [{ z: 'A', typ: 'TEXT', text }] : [] });
      continue;
    }
    const typen = ARTEN[e.art];
    if (!typen) continue;
    // Inhalt und Vorgabetitel; unbekannte Schlüssel fallen weg (wie im Folienplan der Standardvorlage)
    let vorgabe = '';
    if (e.art === 'DIAGRAMM') { const d = e.schluessel ? DIAGRAMME[e.schluessel] ?? ew.get(e.schluessel) : null; if (!d) continue; vorgabe = d.titel; }
    else if (e.art === 'TABELLE') { const d = e.schluessel ? TABELLEN[e.schluessel] ?? ew.get(e.schluessel) : null; if (!d) continue; vorgabe = d.titel; }
    else if (e.art === 'KPI') { if (!e.schluessel) continue; vorgabe = 'Kennzahlen'; }
    const inhalt = (z: string, typ: BereichTyp): FolieBereich => (e.art === 'TEXT' ? { z, typ: 'TEXT', text } : { z, typ, schluessel: e.schluessel });
    const passt = (b: Layout['bereiche'][number]) => typen.some((t) => b.typen.includes(t));

    if (!fest.bereiche.some(passt)) {
      // das eigene Layout hat keinen Bereich dieser Art: eigene Folie mit festem Layout
      schliessen();
      const code = e.art === 'KPI' ? 'L13' : e.art === 'DIAGRAMM' ? (text ? 'L05' : 'L04') : e.art === 'TABELLE' ? 'L08' : 'L01';
      const l = layoutVon(code);
      const b = l.bereiche.find(passt)!;
      fertig(l, titel || vorgabe, [inhalt(b.z, typen.find((t) => b.typen.includes(t))!)], e.art === 'TEXT' || !text ? [] : [text], false);
      continue;
    }
    const frei = () => fest.bereiche.find((b) => passt(b) && !offen!.bereiche.some((x) => x.z === b.z));
    if (offen && ((titel && offen.bereiche.length) || !frei())) schliessen();
    if (!offen) offen = { titel: titel || vorgabe, bereiche: [], kommentare: [] };
    const b = frei()!;
    offen.bereiche.push(inhalt(b.z, b.vorgabe));
    if (e.art !== 'TEXT' && text) offen.kommentare.push(text);
  }
  schliessen();
  return out;
}

/** Sammelkorb als Präsentation mit eigenem Layout (Folienvorlage der Vorstandssitzungen), mit Titel- und Schlussfolie */
export async function ausKorbEigen(db: Db, eintraege: KorbEintrag[], e: Eingaben, aufteilung: EigeneAufteilung): Promise<{ datei: Buffer; folien: number; hinweise: string[] }> {
  const titel = e.titel?.trim() || `${(await vereinLesen(db)).name} ${e.jahr}`;
  const kontext: FolienKontext = { sitzung_id: 0, sitzung_nr: '', sitzung_titel: titel, art: '', jahr: e.jahr, datum: heute(), top_id: 0, top_nr: 0, top_titel: '' };
  const inhalt = korbFolien(eintraege, aufteilung, await ewKoepfe(db, eintraege.map((x) => x.schluessel)));
  const folien: FolieDaten[] = [
    { layout: 'L11', titel, bereiche: [{ z: 'A', typ: 'TEXT', text: e.untertitel?.trim() || `Geschäftsjahr ${e.jahr}` }] },
    ...inhalt,
    { layout: 'L24', titel: 'Vielen Dank', bereiche: [] },
  ];
  const r = await folienPptx(db, folien.map((folie) => ({ folie: { ...folie, kopf: folie.kopf ?? titel, jahr: e.jahr }, kontext })));
  // leere Bereiche sind hier gewollt (der Korb füllt, was er hat) – nur echte Hinweise weitergeben
  return { datei: r.datei, folien: r.anzahl, hinweise: r.hinweise.filter((h) => !/ ist leer\.$/.test(h)) };
}
