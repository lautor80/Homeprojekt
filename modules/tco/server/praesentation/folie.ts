/**
 * „Folie generieren“ (Vorstandssitzungen): PowerPoint-Folien aus einem Tagesordnungspunkt.
 *
 * Beschreibung der Folie
 *   - die Texte der Aufgaben des TOP mit Verantwortlich „Präsentation“ (offene und erledigte),
 *   - gibt es keine, der Protokolltext des TOP.
 *
 * Anweisungen in der Beschreibung (je Zeile, Groß-/Kleinschreibung egal):
 *   Folie: <Titel>                 neue Folie mit diesem Titel (der folgende Text gehört zu ihr)
 *   Kennzahlen: <KEY>, <KEY> …     Kennzahlen-Kacheln (Schlüssel wie im Katalog der App „Präsentationen“)
 *   Diagramm: <KEY>                Diagramm; folgender Text steht daneben als Kommentar
 *   Tabelle: <KEY>                 Tabelle
 *   alle übrigen Zeilen            Text der aktuellen Folie (Aufzählungen „- “, „* “, „• “ werden zu Punkten)
 *
 * Thema mit fester Vorlage: „Vereinsportal“ (im Titel oder in der Beschreibung) ohne eigene Anweisungen –
 * Nutzung (Kennzahlen PORTAL_*, Diagramm BENUTZER, Meilensteine aus der Beschreibung) und Funktionen für Mitglieder.
 * Ohne Anweisungen und ohne Thema: eine Textfolie mit dem Titel des TOP.
 *
 * Reine Logik ohne Datenbank (server/test/tco_folie.test.ts).
 */
import type { Kpi } from '../dashboard/kpi.js';
import type { KorbEintrag } from './erzeugen.js';

export interface TopQuelle {
  titel: string;
  text: string | null;
  aufgaben: { text: string; verantwortlich: string | null }[];
}
export interface Bekannt { kpi: (k: string) => boolean; diagramm: (k: string) => boolean; tabelle: (k: string) => boolean }
export interface FolienAusTop { eintraege: KorbEintrag[]; hinweise: string[]; thema: string | null; quelle: 'AUFGABE' | 'TOP' | 'TITEL' }

/** Verantwortlich „Präsentation“ (auch mit Zusatz, z. B. „Präsentation (GV)“) */
export const istPraesentation = (v: string | null | undefined) => !!v && /^\s*pr(ä|ae)sentation\b/i.test(v);

/** Markdown-Auszeichnung des Protokolltexts entfernen (fett, kursiv, Überschriften, Links) */
function klartext(z: string): string {
  return z
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/^#{1,6}\s+/, '')
    .trim();
}
/** Zeile als Aufzählungspunkt („- “, „* “, „• “, „1. “) → „• Text“, sonst Klartext */
function zeile(z: string): string {
  const m = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(z);
  return m ? `• ${klartext(m[1])}` : klartext(z);
}

export function beschreibung(q: TopQuelle): { text: string; quelle: FolienAusTop['quelle'] } {
  const a = q.aufgaben.filter((x) => istPraesentation(x.verantwortlich)).map((x) => x.text.trim()).filter(Boolean);
  if (a.length) return { text: a.join('\n'), quelle: 'AUFGABE' };
  if (q.text?.trim()) return { text: q.text, quelle: 'TOP' };
  return { text: '', quelle: 'TITEL' };
}

const ANWEISUNG = /^\s*(folie|kennzahlen?|diagramm|tabelle)\s*:\s*(.*)$/i;
const schluessel = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);

/** Funktionen für Mitglieder (Mein Bereich) auf der Folie „Vereinsportal“ – App-Name, Satz */
export const PORTAL_FUNKTIONEN: [string, string][] = [
  ['Platz buchen', 'Halle und Freiplätze buchen, auch als Abo – abgerechnet wird per Rechnung.'],
  ['Spielpartner finden', 'Gesuch aufgeben, Zusage per E-Mail oder Push aufs Handy.'],
  ['Trainingsplan', 'Termine des Jugendtrainings ansehen und als PDF laden.'],
  ['Meine Daten', 'Adresse und Kontaktdaten selbst aktuell halten.'],
  ['Meine Arbeitsstunden', 'Geleistete Stunden jederzeit im Blick.'],
  ['Schaden melden', 'Defekt an Platz oder Halle direkt an den Vorstand melden.'],
];
const PORTAL_MEILENSTEINE = [
  '• Die Hallenbuchung läuft komplett über das Portal.',
  '• Einladungen und Rundschreiben gehen per E-Mail aus dem Portal.',
];

/** Feste Folien „Vereinsportal“; text = Zeilen der Beschreibung (Meilensteine), aktiv = App eingeschaltet */
export function vereinsportal(text: string[], aktiv: (app: string) => boolean = () => true, adresse = ''): KorbEintrag[] {
  const ms = text.length ? text.map((z) => (z.startsWith('• ') ? z : `• ${z}`)) : PORTAL_MEILENSTEINE;
  const funktionen = PORTAL_FUNKTIONEN.filter(([app]) => aktiv(app)).map(([app, satz]) => `• ${app}: ${satz}`);
  const zugang = `Noch kein Zugang? ${adresse ? `${adresse} → ` : ''}„Registrieren“ wählen. Mitglieder werden nach Prüfung durch den Verein freigeschaltet.`;
  return [
    { id: 'vp-1', art: 'KPI', schluessel: 'PORTAL_BENUTZER', titel: 'Das Vereinsportal', text: null },
    { id: 'vp-2', art: 'KPI', schluessel: 'PORTAL_MITGLIEDER', titel: null, text: null },
    { id: 'vp-3', art: 'KPI', schluessel: 'PORTAL_QUOTE', titel: null, text: null },
    { id: 'vp-4', art: 'KPI', schluessel: 'PORTAL_HALLE', titel: null, text: null },
    { id: 'vp-5', art: 'DIAGRAMM', schluessel: 'BENUTZER', titel: 'Registrierte Benutzer, letzte 24 Monate', text: ['Meilensteine', ...ms].join('\n') },
    { id: 'vp-6', art: 'TEXT', schluessel: null, titel: 'Was ihr im Portal selbst erledigt', text: [...funktionen, '', zugang].join('\n') },
  ];
}

export function folienAusTop(q: TopQuelle, bekannt: Bekannt, opt: { aktiv?: (app: string) => boolean; adresse?: string } = {}): FolienAusTop {
  const b = beschreibung(q);
  const titel = q.titel.trim();
  const zeilen = b.text.split(/\r?\n/);
  const hinweise: string[] = [];
  const hatAnweisung = zeilen.some((z) => ANWEISUNG.test(z));
  const thema = /vereinsportal/i.test(`${titel}\n${b.text}`) ? 'Vereinsportal' : null;

  if (thema && !hatAnweisung) {
    const text = zeilen.map(zeile).filter(Boolean);
    return { eintraege: vereinsportal(text, opt.aktiv, opt.adresse), hinweise, thema, quelle: b.quelle };
  }

  const out: KorbEintrag[] = [];
  let n = 0;
  const id = () => `top-${++n}`;
  /** aktuelle Folie: Titel und Text, Ziel für Folgezeilen (Text-Folie, Diagramm-Kommentar oder Kennzahlen-Text) */
  let folienTitel = titel;
  let ziel = null as KorbEintrag | null;
  let titelVergeben = false;
  const nimmTitel = () => { if (titelVergeben) return null; titelVergeben = true; return folienTitel; };
  const text = (z: string) => {
    let x = ziel;
    if (!x) { x = { id: id(), art: 'TEXT', schluessel: null, titel: nimmTitel() ?? folienTitel, text: '' }; out.push(x); ziel = x; }
    x.text = x.text ? `${x.text}\n${z}` : z;
  };

  for (const roh of zeilen) {
    const m = ANWEISUNG.exec(roh);
    if (!m) {
      const z = zeile(roh);
      if (z || (ziel && ziel.text)) text(z);
      continue;
    }
    const art = m[1].toLowerCase();
    const wert = m[2].trim();
    if (art === 'folie') { folienTitel = klartext(wert) || titel; titelVergeben = false; ziel = null; continue; }
    if (art.startsWith('kennzahl')) {
      const keys = schluessel(wert);
      const ok = keys.filter((k) => bekannt.kpi(k));
      for (const k of keys.filter((k) => !bekannt.kpi(k))) hinweise.push(`Kennzahl ${k} gibt es nicht.`);
      if (!ok.length) continue;
      const t = nimmTitel();
      ok.forEach((k, i) => out.push({ id: id(), art: 'KPI', schluessel: k, titel: i === 0 ? (t ?? folienTitel) : null, text: null }));
      ziel = out[out.length - ok.length];
      ziel.text = '';
      continue;
    }
    const k = schluessel(wert)[0] ?? '';
    const ist = art === 'diagramm' ? bekannt.diagramm(k) : bekannt.tabelle(k);
    if (!ist) { hinweise.push(`${art === 'diagramm' ? 'Diagramm' : 'Tabelle'} ${k || '(ohne Schlüssel)'} gibt es nicht.`); continue; }
    ziel = { id: id(), art: art === 'diagramm' ? 'DIAGRAMM' : 'TABELLE', schluessel: k, titel: nimmTitel() ?? folienTitel, text: '' };
    out.push(ziel);
  }
  // Leerzeilen am Ende abschneiden; leerer Text = keiner
  for (const e of out) e.text = (e.text ?? '').replace(/\n+$/, '').trim() || null;
  if (!out.length) out.push({ id: id(), art: 'TEXT', schluessel: null, titel, text: null });
  return { eintraege: out, hinweise, thema, quelle: b.quelle };
}

// ---------------------------------------------------------------- Kennzahlen „Portal“

const kachel = (key: string, title: string, subtitle: string, value: string, unit: string): Kpi =>
  ({ key, title, subtitle, value, unit, trend: 'None', state: 'None', details: '', icon: '', hasDetail: false, todo: false });

/** Kennzahlen „Portal“ (Folie „Vereinsportal“): registrierte Benutzer, davon Mitglieder, Anteil der Mitglieder mit Zugang, reine Hallennutzer */
export function portalKpis(v: { gesamt: number; mitglieder: number; hallennutzer: number; neu12: number }, mitgliederGesamt: number, stand: string): Kpi[] {
  const ganz = (x: number) => Math.trunc(x).toLocaleString('de-DE');
  const quote = mitgliederGesamt > 0 ? Math.round((v.mitglieder / mitgliederGesamt) * 100) : 0;
  return [
    { ...kachel('PORTAL_BENUTZER', 'Registrierte Benutzer', `Stand ${stand}`, ganz(v.gesamt), 'Benutzer'), delta: `+${ganz(v.neu12)} in 12 Monaten` },
    kachel('PORTAL_MITGLIEDER', 'davon Mitglieder', 'Benutzer mit Rolle Mitglied', ganz(v.mitglieder), 'Benutzer'),
    kachel('PORTAL_QUOTE', 'Mitglieder mit Zugang', `von ${ganz(mitgliederGesamt)} Mitgliedern`, String(quote), '%'),
    kachel('PORTAL_HALLE', 'Reine Hallennutzer', 'Benutzer nur mit Rolle Hallennutzer', ganz(v.hallennutzer), 'Benutzer'),
  ];
}

