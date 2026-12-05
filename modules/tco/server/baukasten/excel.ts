/**
 * Diagramm-Baukasten: „Aus Excel einfügen“ – kopierter Tabellentext (Tab-getrennt, wie Excel/LibreOffice/Google Tabellen
 * ihn in die Zwischenablage legen) → Festwerte-Diagramm (FolieDiagrammDaten) für „Auf Folie“. Ohne Datenbank; genutzt
 * von der Oberfläche (modules/tco/web/baukasten) und den Tests.
 *
 *   erste Zeile    Kopf: erste Zelle beliebig (z. B. „Monat“), dann die Namen der Reihen
 *   weitere Zeilen erste Spalte = Kategorie, dann die Werte in deutscher Schreibweise (1.234,5 · -12 · 12,5 % · 1.000 €)
 * Leere Zellen am Ende einer Reihe lassen die Linie enden, leere Zellen davor zählen 0. Grenzen wie die Festwerte der
 * Folien (FESTWERTE_MAX: 120 Kategorien, 8 Reihen).
 */
import { FESTWERTE_MAX, festwerteNormalisieren, type FolieDiagrammArt, type FolieDiagrammDaten } from '../praesentation/layouts.js';
import { PALETTE } from './modell.js';

/** Zahl in deutscher (oder englischer) Schreibweise; null = leer, NaN = keine Zahl */
export function zahlDeutsch(zelle: string): number | null {
  let t = zelle.replace(/[\s  ]/g, '').replace(/[€$%]|EUR/gi, '');
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  t = t.replace(/^\+/, '').replace(/^[−–]/, '-');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^-?\d+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else if (!/^-?\d*\.?\d+(e-?\d+)?$/i.test(t)) return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

/** Zeilen und Zellen: Tab-getrennt, Zellen in Anführungszeichen (mit Zeilenumbruch oder "") werden entpackt */
export function zellenLesen(text: string): string[][] {
  const zeilen: string[][] = [];
  let zeile: string[] = [], zelle = '', inQ = false;
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '"' && s[i + 1] === '"') { zelle += '"'; i++; } else if (c === '"') inQ = false; else zelle += c;
    } else if (c === '"' && zelle === '') inQ = true;
    else if (c === '\t') { zeile.push(zelle); zelle = ''; } else if (c === '\n') { zeile.push(zelle); zeilen.push(zeile); zeile = []; zelle = ''; } else zelle += c;
  }
  if (zelle !== '' || zeile.length) { zeile.push(zelle); zeilen.push(zeile); }
  return zeilen.map((z) => z.map((x) => x.trim())).filter((z) => z.some((x) => x !== ''));
}

export interface ExcelErgebnis { daten: FolieDiagrammDaten | null; fehler: string[]; hinweise: string[] }

/** Eingefügten Tabellentext lesen; art = Darstellung (Vorgabe: bis 12 Kategorien Säulen, sonst Linie) */
export function excelLesen(text: string, o: { titel?: string; art?: FolieDiagrammArt } = {}): ExcelErgebnis {
  const fehler: string[] = [], hinweise: string[] = [];
  const z = zellenLesen(text);
  if (z.length < 2) return { daten: null, fehler: ['Bitte eine Tabelle mit Kopfzeile und mindestens einer Datenzeile einfügen (Tab-getrennt, z. B. aus Excel kopiert).'], hinweise };
  const breite = Math.max(...z.map((r) => r.length));
  if (breite < 2) return { daten: null, fehler: ['Die Tabelle braucht mindestens zwei Spalten: Kategorie und Werte.'], hinweise };
  const kopf = z[0];
  let daten = z.slice(1);
  if (daten.length > FESTWERTE_MAX.kategorien) {
    hinweise.push(`${daten.length} Zeilen – nur die letzten ${FESTWERTE_MAX.kategorien} kommen ins Diagramm.`);
    daten = daten.slice(-FESTWERTE_MAX.kategorien);
  }
  let spalten = Array.from({ length: breite - 1 }, (_x, i) => i + 1);
  if (spalten.length > FESTWERTE_MAX.serien) {
    hinweise.push(`${spalten.length} Reihen – nur die ersten ${FESTWERTE_MAX.serien} kommen ins Diagramm.`);
    spalten = spalten.slice(0, FESTWERTE_MAX.serien);
  }
  const kategorien = daten.map((r, i) => r[0] || `Zeile ${i + 2}`);
  const serien = spalten.map((c, si) => {
    const roh = daten.map((r, i) => {
      const v = zahlDeutsch(r[c] ?? '');
      if (v !== null && Number.isNaN(v)) { if (fehler.length < 10) fehler.push(`Zeile ${i + 2}, Spalte ${c + 1}: „${(r[c] ?? '').slice(0, 30)}“ ist keine Zahl.`); return null; }
      return v;
    });
    let ende = roh.length;
    while (ende > 0 && roh[ende - 1] === null) ende--;
    return { name: kopf[c] || `Reihe ${si + 1}`, werte: roh.slice(0, ende).map((v) => v ?? 0), farbe: PALETTE[si % PALETTE.length] };
  }).filter((s) => s.werte.length);
  if (!serien.length) return { daten: null, fehler: fehler.length ? fehler : ['Die Tabelle enthält keine Zahlen.'], hinweise };
  const art: FolieDiagrammArt = o.art ?? (kategorien.length <= 12 ? 'SAEULEN' : 'LINIE');
  const d = festwerteNormalisieren({ titel: o.titel?.trim() || kopf[0] || 'Diagramm', art, kategorien, serien, quelle: 'Aus Excel eingefügt' });
  return { daten: d, fehler, hinweise };
}
