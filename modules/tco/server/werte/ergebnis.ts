/**
 * Eigene Werte: aus den Zeilen der Datenbank das Ergebnis bauen – Gruppen in Reihenfolge (Zeiträume lückenlos),
 * Mindestgruppe, Gesamtwerte, berechnete Felder (vektoriell, mit Vorjahr) und die Ausgaben Kachel, Diagramm, Tabelle.
 * Ohne Datenbank.
 */
import { AbfrageFehler, type Abfrage, periodenLabel } from './abfrage.js';
import { brauchtVorjahr, FormelFehler, namensAufloesung, parsen, rechnen, referenzen, type Kontext, type Reihe } from './formel.js';
import { gesamtErlaubt, KLEIN_KEY, kleinLabel, mindestgruppe } from './mindestgruppe.js';
import { alleAusgaben, alleKennzahlen, AUSWAHL_OPERATOREN, GRUPPEN_TRENNER, MAX_AUSWAHL_BEDINGUNGEN, MAX_GRUPPEN, MAX_LISTE, spaltenVon, zweigVon, type Definition } from './modell.js';

/** Zeile der Datenbank: g = Gruppe, gesamt = Gesamtzeile, w_<id> = Kennzahl, personen = Personen (personenbezogen) */
export type Zeile = Record<string, unknown>;

export interface Gruppe { key: string; label: string; verborgen?: boolean; sammel?: boolean }
export interface SpalteInfo { id: string; name: string; einheit: string; stellen: number; berechnet: boolean }
export interface Ergebnis {
  gruppen: Gruppe[];
  spalten: SpalteInfo[];
  werte: Record<string, Reihe>;
  gesamt: Record<string, number | null>;
  /** Gesamtwerte des Vorjahrs (null = nicht berechnet) */
  vorjahr: Record<string, number | null> | null;
  hinweise: string[];
  gekuerzt: boolean;
  zeitraumText: string;
  personenbezogen: boolean;
  gruppiert: boolean;
  /** Liste (#704, L3): fertige Zeilen statt Gruppen × Kennzahlen */
  liste?: { kopf: string[]; zeilen: string[][] };
}

const zahl = (x: unknown): number | null => (x === null || x === undefined ? null : Number.isFinite(Number(x)) ? Number(x) : null);
/** Ohne Datenzeile: Anzahl/Summe 0, sonst kein Wert */
const nullwert = (d: Definition, id: string) => (['ANZAHL', 'SUMME', 'EINDEUTIG'].includes(alleKennzahlen(d).find((k) => k.id === id)?.funktion ?? '') ? 0 : null);

/** Braucht die Definition das Vorjahr (Kachel mit Vorjahr – in irgendeinem Ergebnis – oder VORJAHR in einer Formel)? */
export function vorjahrNoetig(d: Definition): boolean {
  if (d.zeitraum.art === 'ALLE' || d.ausgabe.art === 'LISTE') return false;
  if (alleAusgaben(d).some((a) => a.art === 'KACHEL')) return true;
  const namen = namensAufloesung(spaltenVon(d));
  return d.berechnet.some((b) => { try { return brauchtVorjahr(parsen(b.formel, namen)); } catch { return false; } });
}

/** Formeln prüfen: Syntax, Bezüge nur auf Kennzahlen und vorher stehende berechnete Felder */
export function formelnPruefen(d: Definition): void {
  const alle = spaltenVon(d);
  const namen = namensAufloesung(alle);
  const ids = new Set(alle.map((s) => s.id));
  if (ids.size !== alle.length) throw new AbfrageFehler('Jede Kennzahl braucht eine eigene Id.');
  const bekannt = new Set(alleKennzahlen(d).map((k) => k.id));
  for (const b of d.berechnet) {
    let k;
    try { k = parsen(b.formel, namen); } catch (e) { throw new AbfrageFehler(`Berechnetes Feld „${b.name}“: ${(e as Error).message}.`); }
    for (const r of referenzen(k)) if (!bekannt.has(r)) throw new AbfrageFehler(`Berechnetes Feld „${b.name}“: „${alle.find((s) => s.id === r)?.name ?? r}“ steht erst weiter unten (oder ist das Feld selbst).`);
    bekannt.add(b.id);
  }
  for (const a of alleAusgaben(d)) {
    for (const id of [...a.reihen, ...a.linien, ...a.ampel.map((x) => x.kennzahl)]) {
      if (!ids.has(id)) throw new AbfrageFehler(`Ausgabe: Kennzahl „${id}“ gibt es nicht.`);
    }
  }
  // Gruppen auswählen (#704, K1): nur Kennzahlen und berechnete Felder, Zahlen, bei einer Liste gibt es keine Gruppen
  if (d.auswahl) {
    if (d.ausgabe.art === 'LISTE') throw new AbfrageFehler('Eine Liste hat keine Gruppen – die Gruppenauswahl bitte entfernen.');
    if (d.auswahl.bedingungen.length > MAX_AUSWAHL_BEDINGUNGEN) throw new AbfrageFehler(`Gruppenauswahl: höchstens ${MAX_AUSWAHL_BEDINGUNGEN} Bedingungen.`);
    for (const b of d.auswahl.bedingungen) {
      if (!ids.has(b.kennzahl)) throw new AbfrageFehler(`Gruppenauswahl: Wert „${b.kennzahl}“ gibt es nicht.`);
      if (!AUSWAHL_OPERATOREN.includes(b.op)) throw new AbfrageFehler('Gruppenauswahl: unbekannter Vergleich.');
      if (!Number.isFinite(b.wert)) throw new AbfrageFehler('Gruppenauswahl: bitte eine Zahl eingeben.');
    }
    if (d.auswahl.rang && !ids.has(d.auswahl.rang.kennzahl)) throw new AbfrageFehler(`Gruppenauswahl: Wert „${d.auswahl.rang.kennzahl}“ gibt es nicht.`);
  }
  // weitere Ergebnisse (#704, E1): eine Liste rechnet Zeilen statt Gruppen – daneben gibt es nichts weiter darzustellen
  if (d.ausgabe.art === 'LISTE' && d.ergebnisse?.length) throw new AbfrageFehler('Eine Liste kann keine weiteren Ergebnisse haben – erst die weiteren Ergebnisse entfernen.');
  if (d.ausgabe.art === 'LISTE' && d.zweige?.length) throw new AbfrageFehler('Eine Liste gibt es nur ohne weitere Zweige – erst die weiteren Zweige entfernen.');
}

/** Schlüssel im Vorjahr zu einem Schlüssel (Zeit: Jahr − 1, Feld: gleich) */
export const vorjahrKey = (key: string, zeit: boolean) => (zeit && /^\d{4}/.test(key) ? `${Number(key.slice(0, 4)) - 1}${key.slice(4)}` : key);

/**
 * Ergebnis aus den Zeilen. sammel = Zeile der zusammengefassten kleinen Gruppen (Mindestgruppe); vor = Ergebnis des Vorjahrs.
 */
export function ergebnisBauen(d: Definition, a: Abfrage, zeilen: Zeile[], sammel: Zeile | null = null, vor: Ergebnis | null = null): Ergebnis {
  const hinweise: string[] = [];
  const spalten = spaltenVon(d);
  const ids = d.kennzahlen.map((k) => k.id);
  const zeit = d.gruppierung.art === 'ZEIT';
  let gesamtZeile = zeilen.find((z) => z.gesamt === true) ?? null;
  let gz = zeilen.filter((z) => z.gesamt !== true);
  if (!a.gruppiert) { gesamtZeile = zeilen[0] ?? null; gz = []; }
  let gekuerzt = false;
  if (gz.length > MAX_GRUPPEN) { gekuerzt = true; gz = gz.slice(0, MAX_GRUPPEN); hinweise.push(`Mehr als ${MAX_GRUPPEN} Gruppen – nur die ersten ${MAX_GRUPPEN} sind berechnet.`); }
  const nachKey = new Map(gz.map((z) => [String(z.g ?? ''), z]));

  // Gruppen in Reihenfolge
  let gruppen: Gruppe[];
  if (!a.gruppiert) gruppen = [];
  else if (a.perioden) gruppen = a.perioden.map((p) => ({ key: p.key, label: p.label }));
  else {
    const keys = [...nachKey.keys()];
    const numerisch = keys.length > 0 && keys.every((k) => k !== '' && Number.isFinite(Number(k)));
    // zwei Gruppenfelder (Heatmap): Zahlen in den Paaren der Größe nach („Do | 9“ vor „Do | 10“)
    const paar = d.gruppierung.art === 'FELD' && !!d.gruppierung.feld2;
    keys.sort(numerisch ? (x, y) => Number(x) - Number(y) : (x, y) => x.localeCompare(y, 'de', paar ? { numeric: true } : undefined));
    const mehrere = new Set(keys.map((k) => k.slice(0, 4))).size > 1;
    gruppen = keys.map((k) => ({ key: k, label: zeit ? periodenLabel(k, mehrere) : k === '' ? '(leer)' : k }));
  }

  // Mindestgruppe
  let entfallen = 0;
  if (a.personenbezogen && gruppen.length) {
    const m = mindestgruppe(gruppen.map((g) => ({ key: g.key, personen: zahl(nachKey.get(g.key)?.personen) ?? 0 })), zeit ? 'ZEIT' : 'FELD');
    if (m.verborgen.size) {
      if (zeit) {
        for (const g of gruppen) if (m.verborgen.has(g.key)) g.verborgen = true;
        entfallen = m.verborgen.size;
        hinweise.push(`${m.verborgen.size} Zeitr${m.verborgen.size === 1 ? 'aum' : 'äume'} mit weniger als 3 Personen ausgeblendet.`);
      } else {
        gruppen = gruppen.filter((g) => !m.verborgen.has(g.key));
        const sp = zahl(sammel?.personen) ?? 0;
        if (sammel && sp >= 3) {
          gruppen.push({ key: KLEIN_KEY, label: kleinLabel(m.zusammenfassen.length), sammel: true });
          nachKey.set(KLEIN_KEY, sammel);
          hinweise.push(`${m.zusammenfassen.length} Gruppe${m.zusammenfassen.length === 1 ? '' : 'n'} mit weniger als 3 Personen zusammengefasst.`);
        } else {
          entfallen = m.zusammenfassen.length;
          hinweise.push(`${m.zusammenfassen.length} Gruppe${m.zusammenfassen.length === 1 ? '' : 'n'} mit weniger als 3 Personen nicht angezeigt.`);
        }
      }
    }
  }

  // Werte der Kennzahlen
  const werte: Record<string, Reihe> = {};
  for (const id of ids) {
    werte[id] = gruppen.map((g) => {
      if (g.verborgen) return null;
      const z = nachKey.get(g.key);
      return z ? zahl(z[`w_${id}`]) : nullwert(d, id);
    });
  }
  // Gesamtwert
  const gesamt: Record<string, number | null> = {};
  let gesamtPersonen = zahl(gesamtZeile?.personen) ?? 0;
  if (a.bestand) {
    const letzte = gruppen.length - 1;
    for (const id of ids) gesamt[id] = letzte >= 0 ? werte[id][letzte] : null;
    gesamtPersonen = letzte >= 0 && !gruppen[letzte].verborgen ? (zahl(nachKey.get(gruppen[letzte].key)?.personen) ?? 0) : 1;
    entfallen = letzte >= 0 && gruppen[letzte].verborgen ? 1 : 0;
  } else for (const id of ids) gesamt[id] = gesamtZeile ? zahl(gesamtZeile[`w_${id}`]) : nullwert(d, id);
  const gesamtOk = !a.personenbezogen || gesamtErlaubt(gesamtPersonen, entfallen);
  if (!gesamtOk) {
    for (const id of ids) gesamt[id] = null;
    hinweise.push(a.gruppiert ? 'Gesamtwert ausgeblendet (sonst ließen sich Gruppen mit weniger als 3 Personen errechnen).' : 'Weniger als 3 Personen – Wert ausgeblendet.');
  }

  felderRechnen(d, { gruppen, werte, gesamt, gruppiert: a.gruppiert }, vor, zeit, gesamtOk);
  if (!a.gruppiert) for (const s of spalten) werte[s.id] = [];
  return {
    gruppen, spalten, werte, gesamt, vorjahr: vor ? vor.gesamt : null, hinweise, gekuerzt,
    zeitraumText: a.zeitraumText, personenbezogen: a.personenbezogen, gruppiert: a.gruppiert,
  };
}

/** berechnete Felder der Definition in werte/gesamt eintragen (je Gruppe und gesamt; vor = Ergebnis des Vorjahrs für VORJAHR()) */
function felderRechnen(d: Definition, e: Pick<Ergebnis, 'gruppen' | 'werte' | 'gesamt' | 'gruppiert'>, vor: Ergebnis | null, zeit: boolean, gesamtOk: boolean) {
  const { gruppen, werte, gesamt } = e;
  const a = { gruppiert: e.gruppiert };
  const namen = namensAufloesung(spaltenVon(d));
  const vorG: Kontext | undefined = vor ? {
    n: gruppen.length,
    wert: (id) => {
      if (!vor.werte[id]) return undefined;
      if (!a.gruppiert) return [vor.gesamt[id] ?? null];
      const idx = new Map(vor.gruppen.map((g, i) => [g.key, i]));
      return gruppen.map((g) => { const i = idx.get(g.sammel ? KLEIN_KEY : vorjahrKey(g.key, zeit)); return i === undefined ? null : vor.werte[id][i]; });
    },
  } : undefined;
  const vorT: Kontext | undefined = vor ? { n: 1, wert: (id) => (id in vor.gesamt ? [vor.gesamt[id]] : undefined) } : undefined;
  const ctxG: Kontext = { n: gruppen.length, wert: (id) => werte[id], vorjahr: vorG };
  const ctxT: Kontext = { n: 1, wert: (id) => (id in gesamt ? [gesamt[id]] : undefined), vorjahr: vorT };
  for (const b of d.berechnet) {
    try {
      const k = parsen(b.formel, namen);
      werte[b.id] = rechnen(k, ctxG).map((x, i) => (gruppen[i]?.verborgen ? null : x));
      gesamt[b.id] = gesamtOk ? rechnen(k, ctxT)[0] ?? null : null;
    } catch (x) {
      if (x instanceof FormelFehler) throw new AbfrageFehler(`Berechnetes Feld „${b.name}“: ${x.message}.`);
      throw x;
    }
  }
}

// ---------------------------------------------------------------- Ausgaben

export const zahlText = (v: number | null | undefined, stellen = 0) =>
  v === null || v === undefined ? '–' : v.toLocaleString('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen });

export type Status = 'Positive' | 'Critical' | 'Negative' | 'None';
/** Kachel – Felder wie die Kennzahlen der Vereinsübersicht (dashboard/kpi.ts) */
export interface Kachel {
  key: string; title: string; subtitle: string; value: string; unit: string; delta?: string;
  trend: 'Up' | 'Down' | 'None'; state: Status; details: string; icon: string; hasDetail: boolean; todo: boolean;
  wert: number | null; vorjahr: number | null;
}

/** Ampel: gut ≥ schlecht → höher ist besser (≥ gut grün, ≤ schlecht rot), sonst umgekehrt; dazwischen gelb */
export function ampel(v: number | null, a?: { gut: number; schlecht: number }): Status {
  if (v === null || !a) return 'None';
  if (a.gut >= a.schlecht) return v >= a.gut ? 'Positive' : v <= a.schlecht ? 'Negative' : 'Critical';
  return v <= a.gut ? 'Positive' : v >= a.schlecht ? 'Negative' : 'Critical';
}

/** Kacheln je Kennzahl (n = 1 … in der Reihenfolge Kennzahlen, berechnete Felder) */
export function kacheln(d: Definition, e: Ergebnis, schluessel = '', nurGezeigte = false): Kachel[] {
  // Schlüssel nach der Stelle in der Definition (nicht im Ergebnis – das kann bei Zweigen nur einen Teil der Spalten enthalten)
  const stelle = new Map(spaltenVon(d).map((s, i) => [s.id, i + 1]));
  const alle = e.spalten.map((s, i): Kachel => {
    const v = e.gesamt[s.id] ?? null;
    const vj = e.vorjahr ? e.vorjahr[s.id] ?? null : null;
    const diff = v !== null && vj !== null ? v - vj : null;
    const delta = diff === null ? undefined : `(${diff > 0 ? '+' : ''}${zahlText(diff, s.stellen)})`;
    return {
      key: schluessel ? `${schluessel}_${stelle.get(s.id) ?? i + 1}` : s.id, title: s.name, subtitle: e.zeitraumText, value: zahlText(v, s.stellen), unit: s.einheit,
      delta, trend: diff === null || diff === 0 ? 'None' : diff > 0 ? 'Up' : 'Down', state: ampel(v, d.ausgabe.ampel.find((a) => a.kennzahl === s.id)),
      details: e.vorjahr ? `Vorjahr: ${zahlText(vj, s.stellen)}${s.einheit ? ` ${s.einheit}` : ''}` : e.hinweise[0] ?? '',
      icon: '', hasDetail: false, todo: false, wert: v, vorjahr: vj,
    };
  });
  // nurGezeigte (#704, E1): nur die Kennzahlen dieses Ergebnisses; die Schlüssel behalten ihre Nummer
  return nurGezeigte && d.ausgabe.reihen.length ? alle.filter((_k, i) => d.ausgabe.reihen.includes(e.spalten[i].id)) : alle;
}

const gezeigt = (d: Definition, e: Ergebnis) => (d.ausgabe.reihen.length ? e.spalten.filter((s) => d.ausgabe.reihen.includes(s.id)) : e.spalten);

/** Diagramm (Reihen je Kennzahl, Kategorien = Gruppen); fehlende Werte als 0 */
export function diagramm(d: Definition, e: Ergebnis): { kategorien: string[]; serien: { name: string; werte: number[]; typ?: 'linie' | 'saeulen' }[] } {
  const reihen = gezeigt(d, e);
  const typ = (id: string) => (d.ausgabe.diagramm === 'KOMBI' ? (d.ausgabe.linien.includes(id) ? 'linie' as const : 'saeulen' as const) : undefined);
  if (!e.gruppiert) return { kategorien: [e.zeitraumText], serien: reihen.map((s) => ({ name: s.name, werte: [e.gesamt[s.id] ?? 0], typ: typ(s.id) })) };
  return { kategorien: e.gruppen.map((g) => g.label), serien: reihen.map((s) => ({ name: s.name, werte: e.werte[s.id].map((x) => x ?? 0), typ: typ(s.id) })) };
}

/** Wert einer Listenzelle als Text: Zahl deutsch, Datum TT.MM.JJJJ, Ja/Nein */
export function zelleText(v: unknown, typ: 'ZAHL' | 'DATUM' | 'TEXT' | 'JANEIN'): string {
  if (v === null || v === undefined || v === '') return '';
  if (typ === 'ZAHL') { const n = Number(v); return Number.isFinite(n) ? zahlText(n, Number.isInteger(n) ? 0 : 2) : String(v); }
  if (typ === 'DATUM') {
    const s = v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}` : String(v).slice(0, 10);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : s;
  }
  if (typ === 'JANEIN') return v === true || v === 't' || v === 'true' ? 'Ja' : 'Nein';
  return String(v);
}

/** Liste (#704, L3): Zeilen der Abfrage → Ergebnis mit fertiger Tabelle; mehr als MAX_LISTE Zeilen werden abgeschnitten */
export function listeBauen(a: Abfrage, zeilen: Zeile[]): Ergebnis {
  const sp = a.liste ?? [];
  const gekuerzt = zeilen.length > MAX_LISTE;
  const z = zeilen.slice(0, MAX_LISTE).map((r) => sp.map((s, i) => zelleText(r[`c${i}`], s.typ)));
  return {
    gruppen: [], spalten: [], werte: {}, gesamt: {}, vorjahr: null, gekuerzt, zeitraumText: a.zeitraumText, personenbezogen: a.personenbezogen, gruppiert: false,
    hinweise: [...(gekuerzt ? [`Nur die ersten ${MAX_LISTE} Zeilen – bitte filtern oder sortieren.`] : []), ...(z.length ? [] : ['Keine Daten'])],
    liste: { kopf: sp.map((s) => s.text), zeilen: z.length ? z : [['Keine Daten', ...sp.slice(1).map(() => '')]] },
  };
}

/** Tabelle: Gruppen × Kennzahlen, auf Wunsch mit Anteil je Kennzahl und Gesamtzeile (Liste: deren Zeilen) */
export function tabelle(d: Definition, e: Ergebnis, gruppeText = 'Gruppe'): { kopf: string[]; zeilen: string[][] } {
  if (e.liste) return e.liste;
  const reihen = gezeigt(d, e);
  const kopf = [e.gruppiert ? gruppeText : 'Zeitraum'];
  for (const s of reihen) {
    kopf.push(`${s.name}${s.einheit ? ` (${s.einheit})` : ''}`);
    if (d.ausgabe.anteil && e.gruppiert) kopf.push(`Anteil ${s.name}`);
  }
  const anteil = (id: string, v: number | null) => {
    const summe = e.werte[id].reduce<number>((t, x) => t + (x ?? 0), 0);
    return v === null || summe === 0 ? '–' : `${zahlText((v / summe) * 100, 1)} %`;
  };
  const zeilen: string[][] = [];
  if (!e.gruppiert) zeilen.push([e.zeitraumText, ...reihen.map((s) => zahlText(e.gesamt[s.id], s.stellen))]);
  else {
    e.gruppen.forEach((g, i) => {
      const z = [g.label];
      for (const s of reihen) {
        const v = e.werte[s.id][i];
        z.push(zahlText(v, s.stellen));
        if (d.ausgabe.anteil) z.push(anteil(s.id, v));
      }
      zeilen.push(z);
    });
    if (d.ausgabe.summe) {
      const z = ['Gesamt'];
      for (const s of reihen) { z.push(zahlText(e.gesamt[s.id], s.stellen)); if (d.ausgabe.anteil) z.push(e.gesamt[s.id] === null ? '–' : '100,0 %'); }
      zeilen.push(z);
    }
  }
  if (!zeilen.length || (e.gruppiert && !e.gruppen.length)) zeilen.push([e.hinweise[0] ?? 'Keine Daten', ...reihen.flatMap(() => (d.ausgabe.anteil && e.gruppiert ? ['', ''] : ['']))]);
  return { kopf, zeilen };
}

// ---------------------------------------------------------------- Heatmap (Hallenauswertung 2026-12)

export interface Heatmap {
  zeilen: string[]; spalten: string[];
  /** werte[zeile][spalte]; null = keine Daten oder ausgeblendet (Mindestgruppe) */
  werte: (number | null)[][];
  kennzahl: string; einheit: string; stellen: number; min: number; max: number;
}

/**
 * Heatmap: Gruppen mit zwei Feldern („Wert 1 | Wert 2“) als Matrix – Zeilen = Feld 1, Spalten = Feld 2 (je in der Reihenfolge der Gruppen,
 * Zahlen der Größe nach), Wert = erste gezeigte Kennzahl. null, wenn die Ausgabe keine Heatmap ist oder nichts zu zeigen ist.
 * Zusammengefasste Kleingruppen (Mindestgruppe) gehören zu keiner Zelle und fehlen hier – sie stehen weiter in der Tabelle.
 */
export function heatmap(d: Definition, e: Ergebnis): Heatmap | null {
  if (!d.ausgabe.heatmap || d.ausgabe.art !== 'TABELLE' || d.gruppierung.art !== 'FELD' || !d.gruppierung.feld2 || e.liste) return null;
  const s = gezeigt(d, e)[0];
  if (!s) return null;
  const sortiert = (l: string[]) => {
    const u = [...new Set(l)];
    const num = u.every((x) => x !== '' && Number.isFinite(Number(x)));
    return u.sort(num ? (x, y) => Number(x) - Number(y) : (x, y) => x.localeCompare(y, 'de', { numeric: true }));
  };
  const paare = e.gruppen.filter((g) => !g.sammel && !g.verborgen && g.key.includes(GRUPPEN_TRENNER)).map((g) => {
    const t = g.key.indexOf(GRUPPEN_TRENNER);
    return { z: g.key.slice(0, t) || '(leer)', s: g.key.slice(t + GRUPPEN_TRENNER.length) || '(leer)', i: e.gruppen.indexOf(g) };
  });
  if (!paare.length) return null;
  const zeilen = sortiert(paare.map((x) => x.z));
  const spalten = sortiert(paare.map((x) => x.s));
  const werte = zeilen.map(() => spalten.map((): number | null => null));
  for (const x of paare) werte[zeilen.indexOf(x.z)][spalten.indexOf(x.s)] = e.werte[s.id][x.i] ?? null;
  const alle = werte.flat().filter((v): v is number => v !== null);
  return { zeilen, spalten, werte, kennzahl: s.name, einheit: s.einheit, stellen: s.stellen, min: alle.length ? Math.min(...alle) : 0, max: alle.length ? Math.max(...alle) : 0 };
}

// ---------------------------------------------------------------- Zweige zusammenführen (#704, Stufe Z1)

/** Ergebnis eines Zweigs (eigene Abfrage) samt Vorjahr – Grundlage für das Zusammenführen */
export interface Teil { zweig: string; name: string; gruppierung: Definition['gruppierung']; e: Ergebnis; vor: Ergebnis | null }

/** Spalten, die eine Ausgabe zeigt (reihen leer = alle), samt allem, was ihre berechneten Felder brauchen */
export function benoetigt(d: Definition, alle = false): Set<string> {
  const sp = spaltenVon(d);
  const out = new Set(alle || !d.ausgabe.reihen.length ? sp.map((s) => s.id) : d.ausgabe.reihen);
  // die Gruppenauswahl (#704, K1) wertet Spalten aus, die die Ausgabe selbst nicht zeigen muss
  for (const b of d.auswahl?.bedingungen ?? []) out.add(b.kennzahl);
  if (d.auswahl?.rang) out.add(d.auswahl.rang.kennzahl);
  const namen = namensAufloesung(sp);
  for (let neu = true; neu;) {
    neu = false;
    for (const b of d.berechnet) {
      if (!out.has(b.id)) continue;
      let refs: string[] = [];
      try { refs = [...referenzen(parsen(b.formel, namen))]; } catch { /* Formelfehler meldet formelnPruefen */ }
      for (const r of refs) if (!out.has(r)) { out.add(r); neu = true; }
    }
  }
  return out;
}

const gruppenSchluessel = (g: Definition['gruppierung']) => (g.art === 'KEINE' ? 'KEINE' : `${g.art}|${g.feld ?? ''}|${g.art === 'ZEIT' ? g.einheit : g.feld2 ?? ''}`);

/** Gruppen und Werte mehrerer Zweig-Ergebnisse nebeneinander: Gruppen vereinigt (Reihenfolge des ersten Zweigs), fehlende Werte leer */
function nebeneinander(liste: Ergebnis[], gruppiert: boolean): Pick<Ergebnis, 'gruppen' | 'werte' | 'gesamt'> {
  const gruppen: Gruppe[] = [];
  const offen = new Map<string, boolean>(); // Gruppe → in irgendeinem Zweig sichtbar
  if (gruppiert) {
    for (const e of liste) for (const g of e.gruppen) {
      if (!offen.has(g.key)) { gruppen.push({ ...g, verborgen: undefined }); offen.set(g.key, false); }
      if (!g.verborgen) offen.set(g.key, true);
    }
    for (const g of gruppen) if (!offen.get(g.key)) g.verborgen = true;
  }
  const werte: Record<string, Reihe> = {};
  const gesamt: Record<string, number | null> = {};
  for (const e of liste) {
    const idx = new Map(e.gruppen.map((g, i) => [g.key, i]));
    for (const s of e.spalten) {
      if (s.berechnet) continue;
      werte[s.id] = gruppiert ? gruppen.map((g) => { const i = idx.get(g.key); return i === undefined ? null : e.werte[s.id]?.[i] ?? null; }) : [];
      gesamt[s.id] = e.gesamt[s.id] ?? null;
    }
  }
  return { gruppen, werte, gesamt };
}

/**
 * Ergebnis einer Ausgabe aus den Zweig-Ergebnissen: nur die Zweige, deren Kennzahlen die Ausgabe braucht (`ids`). Gleiche Gruppierung →
 * Gruppen zusammengeführt; unterschiedliche → nur Gesamtwerte (Kacheln gehen immer). Berechnete Felder rechnen danach über alle Zweige.
 */
export function zusammenfuehren(d: Definition, teile: Teil[], ids: Set<string>): Ergebnis {
  const zweige = new Set([...ids].map((id) => zweigVon(d, id)).filter((x): x is string => !!x));
  let genutzt = teile.filter((t) => zweige.has(t.zweig));
  if (!genutzt.length) genutzt = teile.slice(0, 1);
  const gleich = new Set(genutzt.map((t) => gruppenSchluessel(t.gruppierung))).size === 1;
  const gruppiert = gleich && genutzt[0].e.gruppiert;
  const hinweise: string[] = [];
  if (!gleich && genutzt.some((t) => t.e.gruppiert)) hinweise.push('Werte aus unterschiedlich gruppierten Zweigen – hier nur die Gesamtwerte.');
  for (const t of genutzt) for (const h of t.e.hinweise) hinweise.push(genutzt.length > 1 ? `${t.name}: ${h}` : h);
  const jetzt = nebeneinander(genutzt.map((t) => t.e), gruppiert);
  const mitVor = genutzt.every((t) => t.vor);
  const vorTeile = mitVor ? nebeneinander(genutzt.map((t) => t.vor!), gleich && genutzt[0].vor!.gruppiert) : null;
  const vor: Ergebnis | null = vorTeile ? { ...genutzt[0].vor!, ...vorTeile, gruppiert: gleich && genutzt[0].vor!.gruppiert } : null;
  const dB: Definition = { ...d, berechnet: d.berechnet.filter((b) => ids.has(b.id)) };
  const zeit = genutzt[0].gruppierung.art === 'ZEIT';
  if (vor) felderRechnen(dB, vor, null, zeit, true);
  felderRechnen(dB, { ...jetzt, gruppiert }, vor, zeit, true);
  const spalten = spaltenVon(d).filter((s) => ids.has(s.id) && s.id in jetzt.gesamt);
  if (!gruppiert) for (const s of spalten) jetzt.werte[s.id] = [];
  return {
    gruppen: gruppiert ? jetzt.gruppen : [], spalten, werte: jetzt.werte, gesamt: jetzt.gesamt, vorjahr: vor ? vor.gesamt : null, hinweise,
    gekuerzt: genutzt.some((t) => t.e.gekuerzt), zeitraumText: genutzt[0].e.zeitraumText,
    personenbezogen: genutzt.some((t) => t.e.personenbezogen), gruppiert,
  };
}

// ---------------------------------------------------------------- Gruppen auswählen (#704, Stufe K1)

const VERGLEICH_AUSWAHL: Record<string, (a: number, b: number) => boolean> = {
  '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '=': (a, b) => a === b, '<>': (a, b) => a !== b,
};

/**
 * Letzter Schritt der Kette: Gruppen behalten, deren Werte alle Bedingungen erfüllen, dann ggf. die besten n nach einem Wert.
 * Arbeitet nur auf dem fertigen Ergebnis – ausgeblendete Gruppen (Mindestgruppe) bleiben ausgeblendet und fehlende Werte erfüllen keine
 * Bedingung; die Gesamtwerte bleiben unverändert. Ohne Gruppen gibt es nichts auszuwählen (Hinweis, Ergebnis unverändert).
 */
export function gruppenAuswaehlen(d: Definition, e: Ergebnis): Ergebnis {
  const a = d.auswahl;
  if (!a || (!a.bedingungen.length && !a.rang) || e.liste) return e;
  if (!e.gruppiert) return { ...e, hinweise: [...e.hinweise, 'Gruppenauswahl: ohne gemeinsame Gruppierung gibt es keine Gruppen auszuwählen – sie gilt hier nicht.'] };
  const wert = (id: string, i: number) => e.werte[id]?.[i] ?? null;
  const fehlt = [...a.bedingungen.map((b) => b.kennzahl), ...(a.rang ? [a.rang.kennzahl] : [])].find((id) => !e.werte[id]);
  if (fehlt) throw new AbfrageFehler(`Gruppenauswahl: Wert „${e.spalten.find((s) => s.id === fehlt)?.name ?? fehlt}“ steht in diesem Ergebnis nicht zur Verfügung.`);
  let idx = e.gruppen.map((_g, i) => i).filter((i) => !e.gruppen[i].verborgen && a.bedingungen.every((b) => {
    const v = wert(b.kennzahl, i);
    return v !== null && VERGLEICH_AUSWAHL[b.op](v, b.wert);
  }));
  if (a.rang) {
    const r = a.rang, s = r.absteigend ? -1 : 1;
    // fehlende Werte ans Ende; bei Gleichstand bleibt die bisherige Reihenfolge
    idx = idx.map((i) => ({ i, v: wert(r.kennzahl, i) })).sort((x, y) => (x.v === null ? 1 : y.v === null ? -1 : s * (x.v - y.v)) || x.i - y.i).map((x) => x.i).slice(0, r.anzahl);
  }
  const von = e.gruppen.filter((g) => !g.verborgen).length;
  const werte = Object.fromEntries(Object.entries(e.werte).map(([id, r]) => [id, idx.map((i) => r[i] ?? null)]));
  const hinweis = `Gruppenauswahl: ${idx.length} von ${von} Gruppen${idx.length ? '' : ' – keine erfüllt die Bedingungen'}; „Gesamt“ zählt alle Gruppen.`;
  // ohne Treffer zeigt die Tabelle den ersten Hinweis anstelle der Zeilen – das soll die Auswahl sein, nicht die Mindestgruppe
  return { ...e, gruppen: idx.map((i) => e.gruppen[i]), werte, hinweise: idx.length ? [...e.hinweise, hinweis] : [hinweis, ...e.hinweise] };
}
