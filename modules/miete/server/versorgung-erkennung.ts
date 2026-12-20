/**
 * Versorgungsvertrag aus einem Dokument vorbelegen (19.12.2026): Auftragsbestätigung, Vertragsbestätigung oder
 * Preisblatt eines Strom-/Wärmepumpenanbieters bzw. Vergleichsportals (z. B. CHECK24) – Text per pdftotext/tesseract
 * (lokal, ohne KI), hier nur reine Mustererkennung. Erkannt wird, was eindeutig dasteht; alles andere bleibt leer.
 * Beträge sind brutto. Ein Grundpreis „pro Jahr“ wird in €/Monat umgerechnet.
 */
import { zahlOder0 } from '../../../server/src/zahlen.js';
import { plusTage } from './logik.js';
import { plusMonate, type FristEinheit } from './versorgung.js';

export interface Erkannt {
  anbieter?: string;
  tarif?: string;
  vertragsnummer?: string;
  kundennummer?: string;
  marktlokation?: string;
  zaehlernummer?: string;
  beginn?: string;
  arbeitspreis?: number;
  /** €/Monat */
  grundpreis?: number;
  abschlag?: number;
  /** geplanter Jahresverbrauch (kWh) */
  verbrauch_plan?: number;
  bonus?: number;
  preisgarantie_monate?: number;
  preisgarantie_bis?: string;
  mindestlaufzeit_monate?: number;
  frist_wert?: number;
  frist_einheit?: FristEinheit;
  verlaengerung_monate?: number;
  vorkasse?: boolean;
  /** bisheriger Anbieter laut Wechselauftrag */
  bisheriger_anbieter?: string;
  /** erkannte Angaben zum Anzeigen („Arbeitspreis 26,08 ct/kWh“) */
  belege: string[];
  hinweise: string[];
}

const zahl = (s: string) => zahlOder0(s);
const de = (x: number, nk = 2) => x.toLocaleString('de-DE', { minimumFractionDigits: nk, maximumFractionDigits: nk });
const isoAus = (d: string) => `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;
/** Wert einer Zeile „Label: Wert“ (Rest der Zeile, Mehrfachleerzeichen = Spaltenende) */
const zeilenwert = (text: string, label: RegExp) => {
  const m = text.match(new RegExp(`${label.source}\\s*:\\s*([^\\n]+)`, label.flags.replace('g', '')));
  return m ? m[1].split(/\s{3,}/)[0].trim() : undefined;
};
const BETRAG = String.raw`(\d{1,3}(?:\.\d{3})*,\d{2})`;

/** Vertragsdaten aus dem Text eines Dokuments */
export function vertragErkennen(roh: string): Erkannt {
  const text = roh.replace(/\r/g, '').replace(/\u00a0/g, ' ');
  const e: Erkannt = { belege: [], hinweise: [] };

  // Anbieter und Tarif: „gewählter Anbieter: EnBW“, „Anbieter: EnBW“, „Lieferant: …“ – nicht der derzeitige Anbieter
  e.anbieter = zeilenwert(text, /(?:gewählter\s+)?(?<!derzeitiger\s)(?:Anbieter|Lieferant|Versorger)/i);
  e.tarif = zeilenwert(text, /(?:gewählter\s+)?Tarif(?:name)?/i);
  if (e.anbieter) e.belege.push(`Anbieter ${e.anbieter}`);
  if (e.tarif) e.belege.push(`Tarif ${e.tarif}`);

  // Nummern
  // Nummern enthalten mindestens eine Ziffer (sonst wäre „Auftragsnummer wird …“ ein Treffer)
  const NR = String.raw`([A-Z0-9-/]*\d[A-Z0-9-/]*)\b`;
  const vn = text.match(new RegExp(String.raw`Vertrags(?:nummer|konto(?:nummer)?)\s*:?\s*${NR}`)) ?? text.match(new RegExp(String.raw`Auftragsnummer\s*:?\s*${NR}`));
  if (vn) { e.vertragsnummer = vn[1]; e.belege.push(`${/Auftrag/i.test(vn[0]) ? 'Auftragsnummer' : 'Vertragsnummer'} ${vn[1]}`); }
  const kn = text.match(new RegExp(String.raw`Kunden(?:nummer|nr\.?)\s*:?\s*${NR}`));
  if (kn) { e.kundennummer = kn[1]; e.belege.push(`Kundennummer ${kn[1]}`); }
  const malo = text.match(/Marktlokation[\s\S]{0,250}?\b(\d{11})\b/i);
  if (malo) { e.marktlokation = malo[1]; e.belege.push(`Marktlokation ${malo[1]}`); }
  // Zählernummer: Wert in derselben Zeile oder (Tabellenlayout) in der Zeile darunter an gleicher Stelle
  const zn = text.match(/Zählernummer\s*:?\s*([0-9][A-Z0-9]{6,}|[A-Z0-9]*\d[A-Z0-9]*\d{4,})\b/i)
    ?? (() => {
      const zeilen = text.split('\n');
      const i = zeilen.findIndex((z) => /Zählernummer/i.test(z));
      if (i < 0 || !zeilen[i + 1]) return null;
      const m = zeilen[i + 1].slice(Math.max(0, zeilen[i].search(/Zählernummer/i) - 5)).match(/\b([0-9][A-Z0-9]{6,}|[A-Z0-9]*\d[A-Z0-9]*\d{4,})\b/i);
      return m;
    })();
  if (zn) { e.zaehlernummer = zn[1]; e.belege.push(`Zählernummer ${zn[1]}`); }
  const bisher = zeilenwert(text, /derzeitiger\s+Anbieter/i) ?? (() => {
    const zeilen = text.split('\n');
    const i = zeilen.findIndex((z) => /derzeitige[rn]?\s+Anbieter/i.test(z));
    return i >= 0 && zeilen[i + 1] ? zeilen[i + 1].trim().split(/\s{3,}/)[0] || undefined : undefined;
  })();
  if (bisher) { e.bisheriger_anbieter = bisher; e.belege.push(`bisheriger Anbieter ${bisher}`); }

  // Preise (brutto – der erste Betrag vor einer Klammer mit dem Nettowert)
  const ap = text.match(new RegExp(String.raw`Arbeitspreis[^\n]{0,80}?(\d{1,3},\d{1,4})\s*(?:brutto\s*)?(?:\([^)]*\)\s*)?(Ct|ct|Cent|€|Euro|EUR)\.?\s*(?:/|pro|je)\s*kWh`));
  if (ap) {
    const w = zahl(ap[1]);
    e.arbeitspreis = /^(€|Euro|EUR)$/.test(ap[2]) ? Math.round(w * 100 * 10000) / 10000 : w;
    e.belege.push(`Arbeitspreis ${de(e.arbeitspreis)} ct/kWh`);
  }
  const gp = text.match(new RegExp(String.raw`Grundpreis[^\n]{0,80}?${BETRAG}\s*(?:brutto\s*)?(?:\([^)]*\)\s*)?(?:€|Euro|EUR)\s*(?:/|pro|je)\s*(Jahr|Monat)`, 'i'));
  if (gp) {
    const w = zahl(gp[1]);
    e.grundpreis = /jahr/i.test(gp[2]) ? Math.round(w / 12 * 100) / 100 : w;
    e.belege.push(`Grundpreis ${de(w)} €/${/jahr/i.test(gp[2]) ? `Jahr = ${de(e.grundpreis)} €/Monat` : 'Monat'}`);
  }
  const ab = text.match(new RegExp(String.raw`Abschlag(?!szahlung\s+\d+\s*$)[^\n]{0,60}?${BETRAG}\s*(?:\([^)]*\)\s*)?(?:€|Euro|EUR)\s*(?:/|pro|je)\s*Monat`, 'im'));
  if (ab) { e.abschlag = zahl(ab[1]); e.belege.push(`Abschlag ${de(e.abschlag)} €/Monat`); }
  // geplanter Jahresverbrauch: „Jahresverbrauch“, „voraussichtlicher/prognostizierter/angegebener Verbrauch“, „Verbrauchsprognose“
  const jv = text.match(/(?:Jahresverbrauch|(?:voraussichtliche[rn]?|prognostizierte[rn]?|geschätzte[rn]?|angegebene[rn]?|erwartete[rn]?)\s+(?:Jahres)?verbrauch|Verbrauchsprognose)[^\n\d]{0,60}?(\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?\s*kWh/i);
  if (jv) { e.verbrauch_plan = zahl(jv[1]); e.belege.push(`Jahresverbrauch ${e.verbrauch_plan.toLocaleString('de-DE')} kWh`); }

  // Boni: je Art nur der erste Treffer (Tabelle und Fließtext nennen sie doppelt)
  const boni = new Map<string, number>();
  for (const m of text.matchAll(new RegExp(String.raw`(Sofortbonus|Neukundenbonus|Wechselbonus|Treuebonus|Willkommensbonus|Smily Punkte)[^\n\d]{0,60}?${BETRAG}\s*(?:€|Euro|EUR)`, 'gi'))) {
    if (![...boni.keys()].some((k) => k.toLowerCase() === m[1].toLowerCase())) boni.set(m[1], zahl(m[2]));
  }
  if (boni.size) {
    e.bonus = Math.round([...boni.values()].reduce((s, x) => s + x, 0) * 100) / 100;
    e.belege.push(`Bonus ${de(e.bonus)} € (${[...boni].map(([k, v]) => `${k} ${de(v)} €`).join(', ')})`);
  }

  // Laufzeit, Fristen, Preisgarantie
  const ml = text.match(/Mindest(?:vertrags)?laufzeit[^\n\d]{0,60}?(\d{1,3})\s*Monat/i) ?? text.match(/Erstlaufzeit[^\n\d]{0,60}?(\d{1,3})\s*Monat/i);
  if (ml) { e.mindestlaufzeit_monate = +ml[1]; e.belege.push(`Mindestlaufzeit ${ml[1]} Monate`); }
  const kf = text.match(/Kündigungsfrist[^\n\d]{0,60}?(\d{1,3})\s*(Tag|Woche|Monat)/i);
  if (kf) {
    e.frist_wert = +kf[1];
    e.frist_einheit = /tag/i.test(kf[2]) ? 'tage' : /woche/i.test(kf[2]) ? 'wochen' : 'monate';
    const einheit = { tage: ['Tag', 'Tage'], wochen: ['Woche', 'Wochen'], monate: ['Monat', 'Monate'] }[e.frist_einheit];
    e.belege.push(`Kündigungsfrist ${kf[1]} ${einheit[+kf[1] === 1 ? 0 : 1]}`);
  }
  const vl = text.match(/verlängert sich[^.\n]{0,100}?(\d{1,2})\s*Monat/i);
  if (vl) { e.verlaengerung_monate = +vl[1]; e.belege.push(`Verlängerung um ${vl[1]} Monate`); }
  const pgBis = text.match(/Preisgarantie[^\n]{0,60}?bis\s*(?:zum\s*)?(\d{2}\.\d{2}\.\d{4})/i);
  const pgMon = text.match(/Preisgarantie[^\n\d]{0,60}?(\d{1,2})\s*Monat/i) ?? text.match(/(\d{1,2})\s*Monate\s*Preisgarantie/i);
  if (pgBis) { e.preisgarantie_bis = isoAus(pgBis[1]); e.belege.push(`Preisgarantie bis ${pgBis[1]}`); }
  else if (pgMon) { e.preisgarantie_monate = +pgMon[1]; e.belege.push(`Preisgarantie ${pgMon[1]} Monate`); }

  // Beginn
  const bg = text.match(/(?:Lieferbeginn|Vertragsbeginn|Belieferung\s+ab|Lieferung\s+ab|Beginn\s+der\s+Belieferung)[^\n\d]{0,80}?(\d{2}\.\d{2}\.\d{4})/i);
  if (bg) { e.beginn = isoAus(bg[1]); e.belege.push(`Lieferbeginn ${bg[1]}`); }
  else if (/Lieferbeginn[\s\S]{0,200}?schnellstmöglich/i.test(text)) e.hinweise.push('Lieferbeginn „schnellstmöglich“ – den Termin aus der Bestätigung des Anbieters eintragen.');
  if (e.beginn && e.preisgarantie_monate && !e.preisgarantie_bis) e.preisgarantie_bis = plusTage(plusMonate(e.beginn, e.preisgarantie_monate), -1);
  if (e.preisgarantie_monate && !e.preisgarantie_bis) e.hinweise.push(`Preisgarantie ${e.preisgarantie_monate} Monate – „bis“ wird aus dem Beginn berechnet.`);

  if (/Vorkasse|Vorauszahlung\s+(?:des|für\s+den)\s+(?:Jahres|gesamten)/i.test(text)) { e.vorkasse = true; e.belege.push('Vorkasse'); }
  if (/Neukundenbon(?:us|i)[^.]{0,200}nach\s+Ablauf\s+von\s+12/i.test(text)) e.hinweise.push('Der Neukundenbonus wird erst nach 12 Belieferungsmonaten gutgeschrieben – im Portal auf das erste Vertragsjahr verteilt.');
  return e;
}
