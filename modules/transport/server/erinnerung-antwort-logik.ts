/**
 * Antwort des Frachtführers auf die Erinnerung – Antwortblock der E-Mail und das Auslesen der Antwort. Reine Regeln ohne Datenbank
 * (Test: server/test/transport_erinnerung.test.ts, Doku: docs/transport/erinnerung-an-frachtfuehrer.md).
 *
 * Abgehakt wird nur, was eindeutig ist („OK“, „geladen“, eine Uhrzeit). Alles andere zeigt das Portal der Disposition als Antwort.
 */
import type { TerminArt } from './erinnerung-logik.js';

export interface FormularTermin { kennung: string; art: TerminArt }
export type Meldung = { status: 'ok' | 'problem'; notiz: string | null };
export type Deutung = Meldung | { status: 'unklar'; text: string };

const PFEIL = '>>>';
const WORT = { D: { L: 'Laden', E: 'Entladen' }, E: { L: 'loading', E: 'unloading' } } as const;
/** ohne 0/O und 1/I, damit sich die Referenz vorlesen lässt */
export const CODE_ZEICHEN = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_RE = /\bEF-([A-HJ-NP-Z2-9]{10})\b/i;
export const codeImText = (...texte: string[]): string | null => {
  for (const t of texte) { const m = CODE_RE.exec(t); if (m) return `EF-${m[1].toUpperCase()}`; }
  return null;
};

/** Block {ANTWORT} der Erinnerung */
export function antwortBlock(termine: FormularTermin[], s: 'D' | 'E', o: { link: string | null; code: string | null }): string {
  const d = s === 'D';
  const teile: string[] = [];
  if (o.link) teile.push(`${d ? 'Am schnellsten geht es hier, ohne Anmeldung:' : 'The quickest way, no login needed:'}\n${o.link}`);
  if (o.code) {
    const einleitung = d ? `${o.link ? 'Oder antworten Sie' : 'Bitte antworten Sie'} auf diese E-Mail und schreiben Sie hinter die Pfeile: OK, eine Uhrzeit (z. B. 14:30) oder was los ist.`
      : `${o.link ? 'Or reply' : 'Please reply'} to this e-mail and write after the arrows: OK, a time (e.g. 14:30) or what the problem is.`;
    teile.push(`${einleitung}\n\n${termine.map((t) => `${t.kennung} ${WORT[s][t.art]} ${PFEIL} `).join('\n')}\n\n${d ? 'Referenz' : 'Reference'}: ${o.code}`);
  }
  return teile.length ? teile.join('\n\n') : d ? 'Eine kurze Antwort auf diese E-Mail genügt.' : 'A short reply to this e-mail is enough.';
}

const OK_RE = /^(ok|okay|ja|yes|erledigt|done|fertig|geladen|loaded|unloaded|ist geladen|ist entladen|wurde geladen|wurde entladen|in ordnung|alles ok|alles in ordnung|all good|passt|✓|✔|👍)[\s.!]*$/i;
const ZEIT_RE = /^(?:ca\.?|gegen|um|ab|at|around|about|approx\.?)?\s*(\d{1,2})(?:([:.])(\d{2}))?\s*(uhr|h)?[\s.!]*$/i;

/** Uhrzeit → Notiz; dieselbe Form wie auf der Seite /rueckmeldung */
export const spaeter = (uhrzeit: string, notiz = ''): Meldung => ({ status: 'problem', notiz: [`kommt später, ca. ${uhrzeit} Uhr`, notiz.trim()].filter(Boolean).join(' – ') });

export function deuten(roh: string, art: TerminArt): Deutung | null {
  const text = roh.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  // „entladen“ heißt beim Entladen „ist entladen“
  if (OK_RE.test(text) || (art === 'E' && /^entladen[.!]*$/i.test(text))) return { status: 'ok', notiz: null };
  const z = ZEIT_RE.exec(text);
  // eine bloße Zahl ist keine Uhrzeit, „02.01.“ ein Datum
  if (z && (z[2] === ':' || z[4]) && Number(z[1]) < 24 && Number(z[3] ?? 0) < 60) return spaeter(`${z[1].padStart(2, '0')}:${z[3] ?? '00'}`);
  return { status: 'unklar', text: text.slice(0, 300) };
}

const GRUSS = /^(mit (freundlichen|besten|vielen)|freundliche|beste|viele|liebe|mfg\b|vg\b|lg\b|gru(ß|ss)|(best|kind) regards|regards|--\s*$|gesendet von|sent from|von meinem)/i;
const ZITAT = /^(-{2,}\s*(urspr|original)|_{5,}|(von|from|gesendet|sent)\s*:|(am|on) .{5,160}(schrieb|wrote)\b)/i;
const ENDE = /^(referenz|reference)\s*:/i;
const ohneZitat = (z: string) => z.replace(/^(\s*>(?!>))+\s?/, '').replace(/\u00a0/g, ' ').trim();

/** Antworten aus dem ausgefüllten Formular: hinter dem Pfeil oder in den Zeilen darunter */
export function formularLesen(text: string, termine: FormularTermin[]): Map<number, string> {
  const antworten = new Map<number, string>();
  const zeile = /(\d{4}_\d{4}(?:-\d+)?)\s+(laden|entladen|loading|unloading)\s*(?:>>>|»>|>»|→)\s*(.*)$/i;
  let offen = -1;
  let inhalt: string[] = [];
  const schliessen = () => {
    const a = inhalt.join(' ').trim();
    if (offen >= 0 && a && !antworten.has(offen)) antworten.set(offen, a);
    offen = -1; inhalt = [];
  };
  for (const roh of text.split(/\r?\n/)) {
    const m = zeile.exec(roh.replace(/\u00a0/g, ' '));
    if (m) {
      schliessen();
      const art: TerminArt = /^(laden|loading)$/i.test(m[2]) ? 'L' : 'E';
      offen = termine.findIndex((t) => t.kennung === m[1] && t.art === art);
      if (m[3].trim()) inhalt.push(m[3].trim());
      continue;
    }
    if (offen < 0) continue;
    const z = ohneZitat(roh);
    if (ENDE.test(z) || GRUSS.test(z) || ZITAT.test(z)) schliessen();
    else if (!z) { if (inhalt.length) schliessen(); } else inhalt.push(z);
  }
  schliessen();
  return antworten;
}

const glatt = (t: string) => t.replace(/\s+/g, ' ').trim();
/** was über der zitierten Erinnerung steht, ohne Anrede und Gruß; `original` = unser Text, falls das Mailprogramm ihn ohne Kennzeichen zitiert */
export function freierText(text: string, original = ''): string {
  const zeilen: string[] = [];
  const ganz = glatt(original);
  const eigene = new Set(original.split(/\r?\n/).map(glatt));
  for (const roh of text.split(/\r?\n/)) {
    const z = roh.replace(/\u00a0/g, ' ').trim();
    if (ZITAT.test(z) || z.startsWith('>') || GRUSS.test(z) || ENDE.test(z) || z.includes(PFEIL)) break;
    // Mailprogramme brechen lange Zeilen um: auch ein längeres Stück unseres Textes zählt
    if (z.includes('/rueckmeldung?t=') || eigene.has(glatt(z)) || (z.length >= 20 && ganz.includes(glatt(z)))) continue;
    if (z && !/^(hallo|guten (tag|morgen|abend)|moin|servus|hi|hello|dear|sehr geehrte)\b.{0,60}$/i.test(z)) zeilen.push(z);
  }
  return zeilen.join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** Antwort-E-Mail auswerten: je Termin eine Deutung; ohne Formular gilt freier Text für alle Termine – abgehakt nur bei einem einzigen */
export function antwortLesen(text: string, termine: FormularTermin[], original = ''): Map<number, Deutung> {
  const erg = new Map<number, Deutung>();
  for (const [i, a] of formularLesen(text, termine)) { const d = deuten(a, termine[i].art); if (d) erg.set(i, d); }
  const frei = freierText(text, original);
  if (erg.size) {
    // zusätzlicher Text über dem Formular darf nicht verloren gehen: dann sieht ihn ein Mensch an
    if (frei) for (const [i, d] of erg) {
      erg.set(i, d.status === 'problem' ? { ...d, notiz: `${d.notiz} – ${frei}`.slice(0, 300) } : { status: 'unklar', text: `${'text' in d ? d.text : 'OK'} – ${frei}`.slice(0, 300) });
    }
    return erg;
  }
  if (!frei) return erg;
  termine.forEach((t, i) => { const d = termine.length === 1 ? deuten(frei, t.art) : { status: 'unklar' as const, text: frei }; if (d) erg.set(i, d); });
  return erg;
}

const FREEMAIL = /^(gmail|googlemail|gmx|web|t-online|outlook|hotmail|live|yahoo|icloud|freenet|aol|me|msn|mail|wp|o2|onet|interia|seznam)\./i;
/** Absender gehört zum Empfänger der Erinnerung: gleiche Adresse oder gleiche Firmen-Domain */
export function absenderPasst(von: string, empfaenger: string[]): boolean {
  const v = von.trim().toLowerCase();
  const domain = v.split('@')[1] ?? '';
  return empfaenger.some((e) => { const x = e.trim().toLowerCase(); return x === v || (!!domain && !FREEMAIL.test(domain) && x.endsWith(`@${domain}`)); });
}
