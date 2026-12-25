/**
 * Versorgungsverträge der Vermietung (19.12.2026) – reine Rechenlogik ohne Datenbank (testbar mit tsx --test).
 *
 *  - Kosten eines Vertrags im Zeitraum: Verbrauch (Ablesungen) × Arbeitspreis je Preisperiode, Grundpreis monatsgenau
 *    anteilig, Bonus auf die ersten zwölf Monate verteilt
 *  - Fristen: nächstes mögliches Vertragsende, „kündbar bis“, Sonderkündigungsrecht bei Preiserhöhung, Ampel
 *  - Verbrauch der letzten zwölf Monate je Zähler, Hochrechnung je Vertrag und Jahr, Tarifvergleich mit Angeboten
 *  - Prüfungen je Zähler: Überschneidungen, Lücken, fehlende Ablesung zum Wechselstichtag
 *  - Übernahme in die Nebenkosten: Vertragskosten als Kostenposition der hinterlegten Kostenart; Belege derselben
 *    Kostenart werden im Vertragszeitraum ersetzt (keine Doppelzählung von Abschlägen/Rechnungen des Versorgers)
 *
 * Datumswerte sind ISO-Zeichenketten (JJJJ-MM-TT); Zeiträume schließen Anfang und Ende ein. Preise sind brutto.
 */
import {
  maxDatum, minDatum, monateImZeitraum, monatsLetzter, plusTage, r2, tage, ueberlappung, verbrauch,
  type Ablesung, type Kosten,
} from './logik.js';

export type VersorgungStatus = 'angebot' | 'aktiv' | 'gekuendigt' | 'beendet';
export type FristEinheit = 'tage' | 'wochen' | 'monate';

export const STATUS_TEXT: Record<VersorgungStatus, string> = { angebot: 'Angebot', aktiv: 'aktiv', gekuendigt: 'gekündigt', beendet: 'beendet' };

export interface VersorgungPreis { gueltig_ab: string; arbeitspreis: number; grundpreis: number; abschlag: number | null }
export interface Versorgung {
  id: number;
  zaehler_id: number;
  kostenart_id: number | null;
  status: VersorgungStatus;
  anbieter: string;
  tarif: string | null;
  beginn: string;
  ende: string | null;
  mindestlaufzeit_monate: number;
  frist_wert: number;
  frist_einheit: FristEinheit;
  verlaengerung_monate: number;
  preisgarantie_bis: string | null;
  bonus: number;
  vorkasse: boolean;
  /** geplanter Jahresverbrauch laut Vertrag (kWh) */
  verbrauch_plan?: number | null;
  preise: VersorgungPreis[];
}

const de = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const zahl = (x: number, nk = 2) => x.toLocaleString('de-DE', { minimumFractionDigits: nk, maximumFractionDigits: nk });
const name = (v: Pick<Versorgung, 'anbieter' | 'tarif'>) => `${v.anbieter}${v.tarif ? ` (${v.tarif})` : ''}`;

/** gleicher Tag n Monate später (bzw. früher); gibt es den Tag nicht, der Monatsletzte (31.01. + 1 Monat = 28./29.02.) */
export function plusMonate(d: string, n: number): string {
  const m0 = +d.slice(0, 4) * 12 + (+d.slice(5, 7) - 1) + n;
  const y = Math.floor(m0 / 12), m = m0 - y * 12 + 1;
  const erster = `${y}-${String(m).padStart(2, '0')}-01`;
  const letzter = monatsLetzter(erster);
  return `${erster.slice(0, 8)}${String(Math.min(+d.slice(8, 10), +letzter.slice(8, 10))).padStart(2, '0')}`;
}

/** Monatsbetrag (Grundpreis, Abschlag) für einen Zeitraum: je Monat anteilig nach Tagen des Monats */
export function monatsAnteil(betragMonat: number, von: string, bis: string): number {
  if (bis < von || !betragMonat) return 0;
  let s = 0;
  for (const m of monateImZeitraum(von, bis)) {
    const u = ueberlappung(m, monatsLetzter(m), von, bis);
    if (u) s += betragMonat * u.tage / tage(m, monatsLetzter(m));
  }
  return s;
}

/** Preise nach Stichtag sortiert; der erste Preis gilt ab Vertragsbeginn, auch wenn er später eingetragen ist */
const sortiert = (v: Versorgung) => [...v.preise].sort((a, b) => a.gueltig_ab.localeCompare(b.gueltig_ab));

/** gültiger Preis an einem Tag */
export function preisAm(v: Versorgung, datum: string): VersorgungPreis | null {
  const p = sortiert(v);
  let k: VersorgungPreis | null = p[0] ?? null;
  for (const x of p) if (x.gueltig_ab <= datum) k = x;
  return k;
}

/** Preisperioden eines Vertrags innerhalb eines Zeitraums */
export function preisSegmente(v: Versorgung, von: string, bis: string): { von: string; bis: string; preis: VersorgungPreis }[] {
  const u = ueberlappung(v.beginn, v.ende, von, bis);
  const p = sortiert(v);
  if (!u || !p.length) return [];
  const out: { von: string; bis: string; preis: VersorgungPreis }[] = [];
  p.forEach((preis, i) => {
    const ab = i === 0 ? v.beginn : preis.gueltig_ab;
    const bisP = p[i + 1] ? plusTage(p[i + 1].gueltig_ab, -1) : null;
    const s = ueberlappung(ab, bisP, u.von, u.bis);
    if (s) out.push({ von: s.von, bis: s.bis, preis });
  });
  return out;
}

/** Zeitraum, auf den der Bonus verteilt wird: die ersten zwölf Monate ab Beginn */
export const bonusZeitraum = (v: Pick<Versorgung, 'beginn'>) => ({ von: v.beginn, bis: plusTage(plusMonate(v.beginn, 12), -1) });

export interface KostenTeil { von: string; bis: string; arbeitspreis: number; grundpreis: number; verbrauch: number | null; arbeit: number; grund: number }
export interface VersorgungKosten {
  von: string; bis: string; tage: number;
  /** Verbrauch im Zeitraum (null, wenn ein Teil nicht ermittelbar war) */
  verbrauch: number | null;
  arbeit: number; grund: number; bonus: number;
  /** Arbeit + Grund − Bonus */
  summe: number;
  /** laut Abschlag erwartete Zahlungen im Zeitraum */
  abschlaege: number;
  /** Kosten je kWh inkl. Grundpreis und Bonus */
  effektivpreis: number | null;
  /** Verbrauch ganz aus Ablesungen */
  vollstaendig: boolean;
  /** Teile ohne eingrenzende Ablesungen mit dem Tagesdurchschnitt der letzten zwölf Monate geschätzt */
  geschaetzt?: boolean;
  teile: KostenTeil[];
}

/** Verbrauchsquelle für einen Zeitraum (Ablesungen oder Hochrechnung) */
export type VerbrauchFn = (von: string, bis: string) => number | null;

/** Kosten eines Vertrags im Zeitraum (nur der Teil, in dem der Vertrag läuft); null ohne Überschneidung oder ohne Preis */
export function kostenMit(v: Versorgung, von: string, bis: string, vfn: VerbrauchFn): VersorgungKosten | null {
  const u = ueberlappung(v.beginn, v.ende, von, bis);
  const segs = preisSegmente(v, von, bis);
  if (!u || !segs.length) return null;
  const teile: KostenTeil[] = segs.map((s) => {
    const vb = vfn(s.von, s.bis);
    return { von: s.von, bis: s.bis, arbeitspreis: Number(s.preis.arbeitspreis), grundpreis: Number(s.preis.grundpreis), verbrauch: vb,
      arbeit: vb === null ? 0 : vb * Number(s.preis.arbeitspreis) / 100, grund: monatsAnteil(Number(s.preis.grundpreis), s.von, s.bis) };
  });
  const bz = bonusZeitraum(v);
  const bu = ueberlappung(bz.von, bz.bis, u.von, u.bis);
  const bonus = bu && Number(v.bonus) ? Number(v.bonus) * bu.tage / tage(bz.von, bz.bis) : 0;
  const abschlaege = segs.reduce((s, x) => s + monatsAnteil(Number(x.preis.abschlag ?? 0), x.von, x.bis), 0);
  const vollstaendig = teile.every((t) => t.verbrauch !== null);
  const vb = vollstaendig ? teile.reduce((s, t) => s + (t.verbrauch ?? 0), 0) : null;
  const arbeit = teile.reduce((s, t) => s + t.arbeit, 0), grund = teile.reduce((s, t) => s + t.grund, 0);
  const summe = arbeit + grund - bonus;
  return {
    von: u.von, bis: u.bis, tage: u.tage, verbrauch: vb === null ? null : Math.round(vb * 1000) / 1000,
    arbeit: r2(arbeit), grund: r2(grund), bonus: r2(bonus), summe: r2(summe), abschlaege: r2(abschlaege),
    effektivpreis: vb && vb > 0 ? Math.round(summe / vb * 10000) / 100 : null, vollstaendig,
    teile: teile.map((t) => ({ ...t, arbeit: r2(t.arbeit), grund: r2(t.grund) })),
  };
}

/**
 * Kosten eines Vertrags im Zeitraum aus den Ablesungen des Zählers. Nur die Tage vor der ersten und nach der letzten
 * Ablesung (laufender Monat, Jahresende vor der Ablesung) werden mit dem Tagesdurchschnitt der letzten zwölf Monate
 * geschätzt – der abgelesene Teil des Zeitraums zählt immer mit seinen Zählerständen.
 */
export function versorgungKosten(v: Versorgung, ablesungen: Ablesung[], von: string, bis: string): VersorgungKosten | null {
  let v12: Verbrauch12 | null | undefined;
  let geschaetzt = false;
  const daten = ablesungen.map((x) => x.datum).sort();
  const erste = daten[0], letzte = daten[daten.length - 1];
  const k = kostenMit(v, von, bis, (a, b) => {
    const m = verbrauch(ablesungen, a, b);
    if (m !== null) return m;
    if (v12 === undefined) v12 = verbrauchLetzte12(ablesungen, '9999-12-31');
    if (!v12) return null;
    geschaetzt = true;
    // abgelesener Teil: ab dem Tag nach der ersten bis zur letzten Ablesung
    const ab = erste > a ? plusTage(erste, 1) : a;
    const ende = minDatum(letzte, b);
    const gemessen = ab <= ende ? verbrauch(ablesungen, ab, ende) : null;
    return gemessen === null ? v12.rate * tage(a, b) : gemessen + v12.rate * (tage(a, b) - tage(ab, ende));
  });
  return k && { ...k, vollstaendig: k.vollstaendig && !geschaetzt, geschaetzt };
}

export interface MonatsKosten { monat: string; von: string; bis: string; verbrauch: number | null; arbeit: number; grund: number; bonus: number; betrag: number; abschlag: number; geschaetzt: boolean }

/** Kosten eines Vertrags je Monat eines Jahres (Laufende Kosten) */
export function monatsKosten(v: Versorgung, ablesungen: Ablesung[], jahr: number): MonatsKosten[] {
  const out: MonatsKosten[] = [];
  for (const m of monateImZeitraum(`${jahr}-01-01`, `${jahr}-12-31`)) {
    const k = versorgungKosten(v, ablesungen, m, monatsLetzter(m));
    if (!k) continue;
    out.push({ monat: m, von: k.von, bis: k.bis, verbrauch: k.verbrauch, arbeit: k.arbeit, grund: k.grund, bonus: k.bonus, betrag: k.summe, abschlag: k.abschlaege,
      geschaetzt: !!k.geschaetzt || !k.vollstaendig });
  }
  return out;
}

// ---------------------------------------------------------------- Verbrauch und Hochrechnung
export interface Verbrauch12 {
  /** Zeitraum der zwölf Monate bis zur letzten Ablesung */
  von: string; bis: string;
  verbrauch: number;
  /** Verbrauch je Tag */
  rate: number;
  /** true = weniger als zwölf Monate Ablesungen, auf ein Jahr hochgerechnet */
  hochgerechnet: boolean;
  /** Tage, auf denen der Wert beruht */
  basisTage: number;
}

/** Verbrauch der letzten zwölf Monate bis zur letzten Ablesung (an oder vor dem Stichtag); bei kürzerer Historie hochgerechnet */
export function verbrauchLetzte12(ablesungen: Ablesung[], stichtag: string): Verbrauch12 | null {
  const a = [...ablesungen].filter((x) => x.datum <= stichtag).sort((x, y) => x.datum.localeCompare(y.datum));
  if (a.length < 2) return null;
  const bis = a[a.length - 1].datum;
  const von = plusTage(plusMonate(bis, -12), 1);
  if (a[0].datum <= plusTage(von, -1)) {
    const vb = verbrauch(a, von, bis);
    if (vb !== null) { const t = tage(von, bis); return { von, bis, verbrauch: vb, rate: vb / t, hochgerechnet: false, basisTage: t }; }
  }
  // kürzere Historie: Rate zwischen erster und letzter Ablesung, auf zwölf Monate hochgerechnet
  const t = tage(a[0].datum, bis) - 1;
  if (t <= 0) return null;
  const rate = (Number(a[a.length - 1].stand) - Number(a[0].stand)) / t;
  const tj = tage(von, bis);
  return { von, bis, verbrauch: Math.round(rate * tj * 1000) / 1000, rate, hochgerechnet: true, basisTage: t };
}

export interface Hochrechnung {
  jahr: number; von: string; bis: string;
  /** Ablesungen reichen bis … – danach ist der Verbrauch geschätzt (Durchschnitt der letzten zwölf Monate) */
  abgelesenBis: string | null;
  verbrauch: number | null; kosten: number; abschlaege: number;
  /** Kosten − Abschläge: positiv = voraussichtlich Nachzahlung, negativ = Guthaben */
  differenz: number;
  /** Abschlag, der die hochgerechneten Kosten deckt (auf volle Euro aufgerundet) */
  abschlagEmpfohlen: number | null;
  effektivpreis: number | null;
}

/**
 * Hochrechnung eines Vertrags für ein Kalenderjahr: bis zur letzten Ablesung aus den Zählerständen, danach nach dem Trend
 * (Saisonprofil aus eigenen Jahren und Standardprofil, trend.ts), ohne Trend mit dem Tagesverbrauch der letzten zwölf Monate. null, wenn der Vertrag das Jahr nicht berührt.
 */
export function hochrechnung(v: Versorgung, ablesungen: Ablesung[], jahr: number, stichtag: string,
  /** Schätzung nach Saisonprofil (trend.ts) – sonst gleichmäßig mit dem Tagesverbrauch der letzten zwölf Monate */
  trend?: ((von: string, bis: string) => number | null) | null): Hochrechnung | null {
  const v12 = verbrauchLetzte12(ablesungen, stichtag);
  const sortiertA = [...ablesungen].sort((x, y) => x.datum.localeCompare(y.datum));
  const letzte = sortiertA.length ? sortiertA[sortiertA.length - 1].datum : null;
  const vfn: VerbrauchFn = (a, b) => {
    const schaetzung = (x: string, y: string) => trend?.(x, y) ?? (v12 && y >= x ? v12.rate * tage(x, y) : null);
    if (letzte && b <= letzte) return verbrauch(ablesungen, a, b) ?? schaetzung(a, b);
    if (!letzte || a > letzte) return schaetzung(a, b);
    const bekannt = verbrauch(ablesungen, a, letzte) ?? schaetzung(a, letzte);
    const rest = schaetzung(plusTage(letzte, 1), b);
    return bekannt === null || rest === null ? null : bekannt + rest;
  };
  const k = kostenMit(v, `${jahr}-01-01`, `${jahr}-12-31`, vfn);
  if (!k) return null;
  const monate = k.tage / 30.4375;
  return {
    jahr, von: k.von, bis: k.bis, abgelesenBis: letzte && letzte >= k.von ? minDatum(letzte, k.bis) : null,
    verbrauch: k.verbrauch, kosten: k.summe, abschlaege: k.abschlaege, differenz: r2(k.summe - k.abschlaege),
    abschlagEmpfohlen: k.vollstaendig && monate > 0 ? Math.ceil(k.summe / monate) : null, effektivpreis: k.effektivpreis,
  };
}

export interface Vergleich {
  /** Kosten im ersten Jahr (mit Bonus) und in den Folgejahren (ohne Bonus) bei gleichem Verbrauch */
  ersteJahr: number; folgejahr: number;
  arbeitspreis: number; grundpreis: number; bonus: number;
}

/** Jahreskosten eines Tarifs bei gegebenem Jahresverbrauch – mit dem jüngsten (auch angekündigten) Preis */
export function jahresKosten(v: Versorgung, jahresverbrauch: number, mitBonus: boolean): Vergleich | null {
  const p = sortiert(v).at(-1);
  if (!p) return null;
  const folgejahr = r2(jahresverbrauch * Number(p.arbeitspreis) / 100 + 12 * Number(p.grundpreis));
  const bonus = mitBonus ? Number(v.bonus) : 0;
  return { ersteJahr: r2(folgejahr - bonus), folgejahr, arbeitspreis: Number(p.arbeitspreis), grundpreis: Number(p.grundpreis), bonus };
}

// ---------------------------------------------------------------- Fristen
export interface Fristen {
  /** nächstes mögliches Vertragsende bei Kündigung (null = Ende schon eingetragen) */
  naechstesEnde: string | null;
  /** spätestens kündigen bis (null = Ende eingetragen oder keine Frist) */
  kuendigenBis: string | null;
  /** Preiserhöhung angekündigt: Sonderkündigung bis zum Tag vor Wirksamwerden */
  sonderkuendigung: { ab: string; bis: string; text: string } | null;
  ampel: 'gruen' | 'gelb' | 'rot' | null;
  texte: string[];
}

/** spätester Tag, an dem die Kündigung beim Anbieter sein muss, damit der Vertrag am Ende-Tag endet */
export function kuendigungsTermin(ende: string, wert: number, einheit: FristEinheit): string {
  if (!wert) return ende;
  if (einheit === 'monate') return plusTage(plusMonate(plusTage(ende, 1), -wert), -1);
  return plusTage(ende, -(einheit === 'wochen' ? 7 * wert : wert));
}

const fristText = (wert: number, e: FristEinheit) => `${wert} ${e === 'tage' ? (wert === 1 ? 'Tag' : 'Tage') : e === 'wochen' ? (wert === 1 ? 'Woche' : 'Wochen') : (wert === 1 ? 'Monat' : 'Monate')}`;

/** Fristen und Ampel eines Vertrags am Stichtag (gelb = Frist in den nächsten acht Wochen, rot = Handlungsbedarf) */
export function fristen(v: Versorgung, heute: string): Fristen {
  const texte: string[] = [];
  let ampel: Fristen['ampel'] = null;
  const hebe = (a: 'gelb' | 'rot') => { if (ampel !== 'rot') ampel = a; };
  if (v.status === 'angebot' || v.status === 'beendet') return { naechstesEnde: null, kuendigenBis: null, sonderkuendigung: null, ampel: null, texte };
  ampel = 'gruen';

  // Preiserhöhung, die noch nicht wirksam ist (oder heute wirksam wird): Sonderkündigung bis zum Vortag
  let sonder: Fristen['sonderkuendigung'] = null;
  const p = sortiert(v);
  for (let i = 1; i < p.length; i++) {
    const alt = p[i - 1], neu = p[i];
    const teurer = Number(neu.arbeitspreis) > Number(alt.arbeitspreis) || Number(neu.grundpreis) > Number(alt.grundpreis);
    if (teurer && neu.gueltig_ab > heute && (!v.ende || neu.gueltig_ab <= v.ende)) {
      const bis = plusTage(neu.gueltig_ab, -1);
      sonder = { ab: neu.gueltig_ab, bis, text: `Preiserhöhung zum ${de(neu.gueltig_ab)} (${zahl(Number(alt.arbeitspreis))} → ${zahl(Number(neu.arbeitspreis))} ct/kWh, Grundpreis ${zahl(Number(alt.grundpreis))} → ${zahl(Number(neu.grundpreis))} €/Monat) – Sonderkündigung bis ${de(bis)} möglich.` };
      break;
    }
  }
  if (sonder && v.status === 'aktiv') { texte.push(sonder.text); hebe('rot'); }
  // Folgevertrag: abgeschlossen, Lieferbeginn in der Zukunft – wird am Startdatum von selbst der laufende Vertrag
  if (v.beginn > heute) texte.push(`Folgevertrag – Lieferbeginn am ${de(v.beginn)}.`);

  if (v.ende) {
    if (v.ende < heute && v.status === 'aktiv') { texte.push(`Das Vertragsende (${de(v.ende)}) ist vorbei – Status auf „beendet“ setzen oder Ende korrigieren.`); hebe('rot'); }
    else texte.push(`Endet am ${de(v.ende)}.`);
    return { naechstesEnde: null, kuendigenBis: null, sonderkuendigung: sonder, ampel, texte };
  }

  // nächstes mögliches Ende: Mindestlaufzeit, danach in Schritten der Verlängerung bzw. jederzeit mit Frist
  const minEnde = v.mindestlaufzeit_monate > 0 ? plusTage(plusMonate(v.beginn, v.mindestlaufzeit_monate), -1) : null;
  let ende: string;
  let kuendigenBis: string | null;
  if (minEnde && kuendigungsTermin(minEnde, v.frist_wert, v.frist_einheit) >= heute) {
    ende = minEnde;
    kuendigenBis = kuendigungsTermin(ende, v.frist_wert, v.frist_einheit);
  } else if (minEnde && v.verlaengerung_monate > 0) {
    ende = minEnde;
    let n = 0;
    while (kuendigungsTermin(ende, v.frist_wert, v.frist_einheit) < heute && n++ < 1200) ende = plusTage(plusMonate(plusTage(ende, 1), v.verlaengerung_monate), -1);
    kuendigenBis = kuendigungsTermin(ende, v.frist_wert, v.frist_einheit);
  } else {
    // jederzeit kündbar: Ende = heute + Frist
    ende = v.frist_einheit === 'monate' ? plusTage(plusMonate(heute, v.frist_wert), 0) : plusTage(heute, v.frist_einheit === 'wochen' ? 7 * v.frist_wert : v.frist_wert);
    kuendigenBis = null;
    texte.push(`Jederzeit mit ${fristText(v.frist_wert, v.frist_einheit)} Frist kündbar – frühestens zum ${de(ende)}.`);
  }
  if (kuendigenBis) {
    const rest = tage(heute, kuendigenBis) - 1;
    texte.push(`Kündbar bis ${de(kuendigenBis)} zum ${de(ende)} (Frist ${fristText(v.frist_wert, v.frist_einheit)}${v.verlaengerung_monate ? `, sonst Verlängerung um ${v.verlaengerung_monate} Monate` : ''}).`);
    if (rest <= 56) hebe('gelb');
  }
  if (v.preisgarantie_bis) {
    if (v.preisgarantie_bis >= heute) {
      texte.push(`Preisgarantie bis ${de(v.preisgarantie_bis)}.`);
      if (tage(heute, v.preisgarantie_bis) - 1 <= 56) hebe('gelb');
    } else texte.push(`Preisgarantie abgelaufen (${de(v.preisgarantie_bis)}).`);
  }
  return { naechstesEnde: ende, kuendigenBis, sonderkuendigung: sonder, ampel, texte };
}

// ---------------------------------------------------------------- Prüfungen je Zähler
/** Verträge, die tatsächlich liefern (nicht Angebote) */
export const liefernd = (v: Pick<Versorgung, 'status'>) => v.status !== 'angebot';

/** Überschneidung mit einem anderen liefernden Vertrag desselben Zählers (für das Sichern) – Fehlertext oder null */
export function ueberschneidung(v: Pick<Versorgung, 'id' | 'zaehler_id' | 'status' | 'beginn' | 'ende'>, alle: Versorgung[]): string | null {
  if (!liefernd(v)) return null;
  const x = alle.find((a) => a.id !== v.id && a.zaehler_id === v.zaehler_id && liefernd(a) && ueberlappung(a.beginn, a.ende, v.beginn, v.ende));
  return x ? `Der Zähler hat in diesem Zeitraum schon den Vertrag ${name(x)} (${de(x.beginn)}${x.ende ? ` – ${de(x.ende)}` : ''}). Ein Vertrag je Zähler – dort erst ein Ende eintragen.` : null;
}

export interface Pruefung { art: 'luecke' | 'ablesung' | 'ohne'; datum: string; text: string }

/**
 * Prüfungen der Verträge eines Zählers: Lücken zwischen Verträgen, kein laufender Vertrag, fehlende Ablesung am
 * Wechselstichtag (Vortag oder erster Tag des neuen Vertrags bzw. letzter Tag oder Folgetag des alten) – sonst wird
 * der Verbrauch an der Grenze linear geschätzt. Geprüft wird nur, was bis zum Stichtag (plus 14 Tage) fällig ist.
 */
export function pruefen(vertraege: Versorgung[], ablesungen: Ablesung[], heute: string): Pruefung[] {
  const out: Pruefung[] = [];
  const vs = vertraege.filter(liefernd).sort((a, b) => a.beginn.localeCompare(b.beginn));
  if (!vs.length) return out;
  const abgelesen = (d: string) => ablesungen.some((a) => a.datum === d);
  const bald = plusTage(heute, 14);
  for (let i = 1; i < vs.length; i++) {
    const vor = vs[i - 1], neu = vs[i];
    if (vor.ende && plusTage(vor.ende, 1) < neu.beginn) out.push({ art: 'luecke', datum: plusTage(vor.ende, 1), text: `Lücke ohne Vertrag vom ${de(plusTage(vor.ende, 1))} bis ${de(plusTage(neu.beginn, -1))}.` });
  }
  const letzter = vs[vs.length - 1];
  if (letzter.ende && letzter.ende < heute) out.push({ art: 'ohne', datum: plusTage(letzter.ende, 1), text: `Seit ${de(plusTage(letzter.ende, 1))} kein Vertrag – neuen Vertrag erfassen.` });
  // Wechselstichtage: jeder Beginn nach einem Vorgänger und jedes Ende
  const tageSet = new Map<string, string>();
  vs.forEach((v, i) => {
    if (i > 0 && v.beginn <= bald && !abgelesen(v.beginn) && !abgelesen(plusTage(v.beginn, -1))) tageSet.set(plusTage(v.beginn, -1), `Wechsel zu ${name(v)}`);
    if (v.ende && plusTage(v.ende, 1) <= bald && !abgelesen(v.ende) && !abgelesen(plusTage(v.ende, 1))) tageSet.set(v.ende, `Ende ${name(v)}`);
  });
  for (const [d, grund] of [...tageSet].sort()) {
    out.push({ art: 'ablesung', datum: d, text: `Ablesung zum ${de(d)} fehlt (${grund}) – sonst wird der Verbrauch an der Vertragsgrenze linear geschätzt.` });
  }
  return out;
}

// ---------------------------------------------------------------- Umrechnung Gas m³ → kWh
interface MitUmrechnung { ablesungen: Ablesung[]; brennwert?: number | null; zustandszahl?: number | null }

/** kWh je Zählereinheit (Gas: Brennwert × Zustandszahl) oder null, wenn der Zähler direkt in der Preiseinheit zählt */
export function kwhFaktor(z: Pick<MitUmrechnung, 'brennwert' | 'zustandszahl'>): number | null {
  return z.brennwert && z.zustandszahl ? z.brennwert * z.zustandszahl : null;
}

/** Ablesungen in der Preiseinheit der Verträge (kWh): bei Gas mit Brennwert und Zustandszahl umgerechnet, sonst unverändert */
export function preisStaende(z: MitUmrechnung): Ablesung[] {
  const f = kwhFaktor(z);
  return f ? z.ablesungen.map((a) => ({ ...a, stand: a.stand * f })) : z.ablesungen;
}

// ---------------------------------------------------------------- Übernahme in die Nebenkosten
interface ZaehlerKurz extends MitUmrechnung { id: number; einheit_id: number | null; bezeichnung: string }

/**
 * Kosten eines Zeitraums mit den Versorgungsverträgen: je liefernder Vertrag mit Kostenart eine berechnete Kostenposition
 * (Verbrauch × Preis + Grundpreis − Bonus). Belege derselben Kostenart werden für die Tage ersetzt, die ein Vertrag
 * abdeckt (Belege mit Leistungszeitraum anteilig, ohne Leistungszeitraum ganz, wenn das Belegdatum abgedeckt ist).
 */
export function kostenMitVersorgung<T extends Kosten>(kosten: T[], vertraege: Versorgung[], zaehler: ZaehlerKurz[], von: string, bis: string):
  { kosten: (T | Kosten)[]; hinweise: string[] } {
  const relevant = vertraege.filter((v) => liefernd(v) && v.kostenart_id && ueberlappung(v.beginn, v.ende, von, bis));
  if (!relevant.length) return { kosten, hinweise: [] };
  const hinweise: string[] = [];
  // abgedeckte Tage je Kostenart (sortiert, zusammengefasst)
  const abdeckung = new Map<number, { von: string; bis: string }[]>();
  for (const v of relevant) {
    const u = ueberlappung(v.beginn, v.ende, von, bis)!;
    abdeckung.set(v.kostenart_id!, [...(abdeckung.get(v.kostenart_id!) ?? []), { von: u.von, bis: u.bis }]);
  }
  for (const [k, l] of abdeckung) abdeckung.set(k, l.sort((a, b) => a.von.localeCompare(b.von)));
  const abgedeckt = (ka: number, d: string) => (abdeckung.get(ka) ?? []).some((x) => x.von <= d && d <= x.bis);

  const out: (T | Kosten)[] = [];
  const ersetzt = new Map<number, number>();
  for (const k of kosten) {
    const bereiche = abdeckung.get(k.kostenart_id);
    if (!bereiche) { out.push(k); continue; }
    if (!k.von || !k.bis) {
      if (abgedeckt(k.kostenart_id, k.datum)) ersetzt.set(k.kostenart_id, (ersetzt.get(k.kostenart_id) ?? 0) + 1);
      else out.push(k);
      continue;
    }
    // Leistungszeitraum: nur die nicht abgedeckten Tage bleiben (anteilig)
    const gesamtTage = tage(k.von, k.bis);
    let ab = k.von;
    let getroffen = false;
    const rest: { von: string; bis: string }[] = [];
    for (const b of bereiche) {
      if (b.bis < ab || b.von > k.bis) continue;
      getroffen = true;
      if (b.von > ab) rest.push({ von: ab, bis: minDatum(plusTage(b.von, -1), k.bis) });
      ab = maxDatum(ab, plusTage(b.bis, 1));
    }
    if (ab <= k.bis) rest.push({ von: ab, bis: k.bis });
    if (!getroffen) { out.push(k); continue; }
    ersetzt.set(k.kostenart_id, (ersetzt.get(k.kostenart_id) ?? 0) + 1);
    for (const r of rest) out.push({ ...k, von: r.von, bis: r.bis, betrag: Number(k.betrag) * tage(r.von, r.bis) / gesamtTage });
  }
  for (const v of relevant) {
    const z = zaehler.find((x) => x.id === v.zaehler_id);
    const k = versorgungKosten(v, z ? preisStaende(z) : [], von, bis);
    if (!k) { hinweise.push(`Versorgungsvertrag ${name(v)}: keine Preise hinterlegt – keine Kosten übernommen.`); continue; }
    if (k.verbrauch === null) hinweise.push(`Versorgungsvertrag ${name(v)}${z ? ` (${z.bezeichnung})` : ''}: Verbrauch ${de(k.von)} – ${de(k.bis)} nicht ermittelbar (Ablesungen fehlen) – nur Grundpreis übernommen.`);
    else if (k.geschaetzt) hinweise.push(`Versorgungsvertrag ${name(v)}${z ? ` (${z.bezeichnung})` : ''}: Verbrauch ${de(k.von)} – ${de(k.bis)} teilweise geschätzt (Durchschnitt der letzten 12 Monate) – Ablesung zu Beginn und Ende des Zeitraums erfassen.`);
    out.push({ kostenart_id: v.kostenart_id!, datum: k.bis, von: k.von, bis: k.bis, betrag: k.summe, einheit_id: z?.einheit_id ?? null });
  }
  return { kosten: out, hinweise };
}
