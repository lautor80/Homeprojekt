/**
 * Drilldown (BI-Stufe B2): ein Zeitraum (Säule/Punkt) eines nach Zeit gruppierten Eigenen Werts, aufgeschlüsselt nach
 * einem Merkmal der Quelle (z. B. Eintritte im März nach Geschlecht). Es rechnet die normale Engine (berechnen) mit
 * einer abgeleiteten Definition – also mit Rechten der Quelle und der Mindestgruppe 3 bei personenbezogenen Quellen.
 *
 *   Fluss (Anzahl, Summe …): Zeitraum „gesamt“ + Filter Datumsfeld zwischen Anfang und Ende des Zeitraums
 *   Bestand (Stichtag):      Stichtag = Ende des Zeitraums
 */
import { AbfrageFehler, datumDe, type Periode } from './abfrage.js';
import { spaltenVon, type Definition, type Quelle } from './modell.js';
import { namensAufloesung, parsen, referenzen } from './formel.js';

/** Merkmale zum Aufschlüsseln: Text- und Ja/Nein-Felder der Quelle (ohne gesperrte); bekannte Merkmale zuerst */
const MERKMAL = /geschlecht|art|kategorie|gruppe|status|platz|konto|rubrik|typ|klasse|ort/i;
export function merkmale(q: Quelle): { ref: string; text: string }[] {
  return q.spalten.filter((s) => !s.gesperrt && !s.immerGesperrt && (s.typ === 'TEXT' || s.typ === 'JANEIN') && s.name !== q.person)
    .sort((a, b) => Number(MERKMAL.test(b.name)) - Number(MERKMAL.test(a.name)))
    .map((s) => ({ ref: s.name, text: s.text }));
}

/** Anfang eines Zeitraums aus seinem Schlüssel (2026-03, 2026-Q2, 2026) */
export function periodenAnfang(key: string): string {
  const q = /^(\d{4})-Q([1-4])$/.exec(key);
  if (q) return `${q[1]}-${String((Number(q[2]) - 1) * 3 + 1).padStart(2, '0')}-01`;
  if (/^\d{4}-\d{2}$/.test(key)) return `${key}-01`;
  if (/^\d{4}$/.test(key)) return `${key}-01-01`;
  throw new AbfrageFehler(`Unbekannter Zeitraum ${key}.`);
}

/** Ende eines Zeitraums aus seinem Schlüssel (letzter Tag des Monats, Quartals bzw. Jahres) */
export function periodenEnde(key: string): string {
  const a = periodenAnfang(key);
  const monate = /Q/.test(key) ? 3 : /^\d{4}$/.test(key) ? 12 : 1;
  const d = new Date(Date.UTC(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1 + monate, 0));
  return d.toISOString().slice(0, 10);
}

/** abgeleitete Definition für einen Zeitraum, gruppiert nach feld; Formeln mit Vorjahr/Kumuliert entfallen (ohne Zeitachse sinnlos) */
export function aufschluesselnDefinition(d: Definition, q: Quelle, p: Pick<Periode, 'key' | 'ende'>, feld: string): Definition {
  if (d.gruppierung.art !== 'ZEIT') throw new AbfrageFehler('Aufschlüsseln geht nur bei Werten je Monat, Quartal oder Jahr.');
  // ein Stichtag/Ende nach heute (laufender Monat) ist erlaubt – die Engine rechnet mit den vorhandenen Daten
  const ende = p.ende ?? periodenEnde(p.key);
  // nur Zweig 1 (#704, Z1): weitere Zweige und Ergebnisse gehören nicht zur Aufschlüsselung
  const { zweige: _zweige, ergebnisse: _ergebnisse, ...nurZweig1 } = d;
  const basis: Definition = {
    ...nurZweig1,
    gruppierung: { art: 'FELD', feld, einheit: d.gruppierung.einheit },
    berechnet: d.berechnet.filter((b) => !/VORJAHR\s*\(|KUMULIERT\s*\(/i.test(b.formel) && nurZweig1Formel(d, b.formel)),
    ausgabe: { ...d.ausgabe, art: 'TABELLE', reihen: [], linien: [], ampel: [], summe: true },
  };
  if (d.zeitraum.art === 'STICHTAG') {
    return { ...basis, zeitraum: { ...d.zeitraum, stichtag: 'DATUM', datum: datumDe(ende) } };
  }
  const zf = d.gruppierung.feld || d.zeitraum.feld || q.zeitfeld;
  if (!zf) throw new AbfrageFehler('Die Quelle hat kein Datumsfeld für den Zeitraum.');
  return {
    ...basis,
    zeitraum: { ...d.zeitraum, art: 'ALLE' },
    filter: [...d.filter, { feld: zf, op: '>=', wert: datumDe(periodenAnfang(p.key)) }, { feld: zf, op: '<=', wert: datumDe(ende) }],
  };
}

/** Formel nutzt nur Kennzahlen von Zweig 1 (#704, Z1) – sonst fehlt ihr in der Aufschlüsselung ein Wert */
function nurZweig1Formel(d: Definition, formel: string): boolean {
  if (!d.zweige?.length) return true;
  try {
    const erlaubt = new Set([...d.kennzahlen, ...d.berechnet].map((x) => x.id));
    return [...referenzen(parsen(formel, namensAufloesung(spaltenVon(d))))].every((r) => erlaubt.has(r));
  } catch { return false; }
}
