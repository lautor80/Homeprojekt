/**
 * FinTS 3.0 – Bankparameter (BPD) und Userparameter (UPD) lesen: TAN-Verfahren, unterstützte Geschäftsvorfälle und ihre
 * Versionen, Formate (camt, SEPA), Empfängerüberprüfung (VoP) und die Konten des Zugangs.
 *
 * Die Parametersegmente enthalten wiederholte und geschachtelte Gruppen, die im Format flach erscheinen; gelesen werden nur
 * die Teile, die das Portal braucht. Unbekannte Segmente und Versionen stören nicht. Das Ergebnis ist reines JSON und wird
 * je Bankzugang gespeichert (dann muss der Dialog die Parameter nicht jedes Mal neu holen).
 */
import { feld, kopf, liste, text, type Segment } from './wire.js';

export interface TanVerfahren {
  /** Sicherheitsfunktion, z. B. „946“ (SecureGo plus) */
  code: string;
  name: string;
  /** TAN-Prozess („2“ = Zwei-Schritt) */
  prozess: string;
  /** Freigabe in einer App ohne TAN-Eingabe (decoupled, z. B. SecureGo plus, pushTAN 2.0) */
  decoupled: boolean;
  /** Bezeichnung des TAN-Mediums verlangt („2“ = Pflicht) */
  mediumNoetig: boolean;
  /** Decoupled: höchstens so viele Statusabfragen, Wartezeit vor der ersten und zwischen den Abfragen (Sekunden) */
  maxAbfragen: number | null;
  ersteWarten: number | null;
  folgeWarten: number | null;
}

export interface BankKonto {
  iban: string | null;
  kontonummer: string;
  unterkonto: string;
  blz: string;
  kundenId: string;
  kontoart: string;
  waehrung: string;
  inhaber: string;
  produkt: string;
  /** erlaubte Geschäftsvorfälle laut UPD, z. B. HKCAZ, HKCCM */
  auftraege: string[];
}

export interface Bankparameter {
  bpdVersion: number;
  updVersion: number;
  bankName: string;
  /** höchste angebotene HKTAN-Version (6 oder 7) */
  tanVersion: number;
  tanVerfahren: TanVerfahren[];
  /** für diesen Benutzer zugelassene Sicherheitsfunktionen (Rückmeldung 3920) */
  erlaubt: string[];
  /** Geschäftsvorfall → TAN nötig (HIPINS) */
  tanPflicht: Record<string, boolean>;
  /** Parametersegment (z. B. HICAZS) → angebotene Versionen */
  versionen: Record<string, number[]>;
  /** Parameterwerte je Parametersegment und Version (Gruppe nach den drei Kopf-Elementen), flach */
  werte: Record<string, string[]>;
  camtFormate: string[];
  sepaFormate: string[];
  camtMaxTage: number | null;
  vop: { formate: string; auftraege: string[]; sammelErlaubt: boolean } | null;
  konten: BankKonto[];
}

export const leereParameter = (): Bankparameter => ({
  bpdVersion: 0, updVersion: 0, bankName: '', tanVersion: 6, tanVerfahren: [], erlaubt: [], tanPflicht: {}, versionen: {}, werte: {},
  camtFormate: [], sepaFormate: [], camtMaxTage: null, vop: null, konten: [],
});

const zahl = (s: string | undefined) => (s && /^\d+$/.test(s) ? Number(s) : null);
const texte = (e: Segment[number] | undefined) => liste(e).map((x) => text(x));

/** Verfahren aus HITANS (v6: 20 Felder + optional Anzahl Medien; v7: 26 Felder) */
function verfahrenLesen(werte: string[], version: number): TanVerfahren[] {
  const out: TanVerfahren[] = [];
  let r = werte;
  while (r.length >= 20) {
    const m = r.slice(0, version >= 7 ? 26 : 20);
    if (version >= 7) r = r.slice(26);
    else {
      r = r.slice(20);
      // optionales Feld „Anzahl unterstützter aktiver TAN-Medien“
      if (r.length > 20 && (r[0] === '' || /^\d+$/.test(r[0]))) r = r.slice(1);
      else if (r.length === 1) r = [];
    }
    out.push({
      code: m[0], prozess: m[1], name: m[5], decoupled: /^decoupled/i.test(m[3]) || /^decoupled/i.test(m[2]),
      mediumNoetig: m[18] === '2',
      maxAbfragen: version >= 7 ? zahl(m[21]) : null, ersteWarten: version >= 7 ? zahl(m[22]) : null, folgeWarten: version >= 7 ? zahl(m[23]) : null,
    });
  }
  return out.filter((v) => v.code && /^\d{3}$/.test(v.code));
}

/** Parameter aus den Segmenten einer Antwort übernehmen (BPD und UPD können in verschiedenen Nachrichten kommen) */
export function parameterLesen(segmente: Segment[], alt: Bankparameter = leereParameter()): Bankparameter {
  const p: Bankparameter = structuredClone(alt);
  const neueKonten: BankKonto[] = [];
  for (const s of segmente) {
    const k = kopf(s);
    switch (k.typ) {
      case 'HIBPA':
        p.bpdVersion = zahl(text(feld(s, 0) as never)) ?? 0;
        p.bankName = text(feld(s, 2) as never);
        break;
      case 'HIUPA':
        p.updVersion = zahl(text(feld(s, 1) as never)) ?? 0;
        break;
      case 'HIUPD': {
        const ktv = texte(feld(s, 0));
        neueKonten.push({
          kontonummer: ktv[0] ?? '', unterkonto: ktv[1] ?? '', blz: ktv[3] ?? '',
          iban: text(feld(s, 1) as never).replace(/\s/g, '').toUpperCase() || null,
          kundenId: text(feld(s, 2) as never), kontoart: text(feld(s, 3) as never), waehrung: text(feld(s, 4) as never),
          inhaber: [text(feld(s, 5) as never), text(feld(s, 6) as never)].filter(Boolean).join(' '), produkt: text(feld(s, 7) as never),
          auftraege: s.slice(10).map((e) => texte(e)[0]).filter((x) => /^HK[A-Z]{3}$/.test(x ?? '')),
        });
        break;
      }
      case 'HIPINS': {
        const w = texte(feld(s, 3));
        p.tanPflicht = {};
        for (let i = 5; i + 1 < w.length; i += 2) if (/^HK/.test(w[i])) p.tanPflicht[w[i]] = w[i + 1] === 'J';
        break;
      }
      case 'HITANS': {
        if (k.version < 6 || k.version > 7 || k.version < p.tanVersion) break;
        const w = texte(feld(s, 3));
        const v = verfahrenLesen(w.slice(3), k.version);
        if (v.length) { p.tanVerfahren = v; p.tanVersion = k.version; }
        break;
      }
      default:
        if (/^HI[A-Z]{3}S$/.test(k.typ)) {
          p.versionen[k.typ] = [...new Set([...(p.versionen[k.typ] ?? []), k.version])].sort((a, b) => b - a);
          const w = texte(feld(s, 3));
          p.werte[`${k.typ}${k.version}`] = w;
          if (k.typ === 'HICAZS') { p.camtMaxTage = zahl(w[0]); p.camtFormate = w.slice(3).filter((x) => x.includes('camt')); }
          if (k.typ === 'HISPAS') p.sepaFormate = w.slice(3).filter((x) => x.includes('pain'));
          if (k.typ === 'HIVPPS') {
            p.vop = { formate: w[5] ?? '', auftraege: w.slice(6).filter((x) => /^HK[A-Z]{3}$/.test(x)), sammelErlaubt: w[3] === 'J' };
          }
        }
    }
  }
  if (neueKonten.length) p.konten = neueKonten;
  return p;
}

/** höchste Version eines Geschäftsvorfalls, die Bank und Portal können; null = nicht angeboten */
export function version(p: Bankparameter, auftrag: string, kann: number[]): number | null {
  const angeboten = p.versionen[`HI${auftrag.slice(2)}S`] ?? [];
  return kann.filter((v) => angeboten.includes(v)).sort((a, b) => b - a)[0] ?? null;
}

/** Braucht der Geschäftsvorfall eine TAN (HIPINS)? Ohne Angabe: ja */
export const tanNoetig = (p: Bankparameter, auftrag: string) => p.tanPflicht[auftrag] ?? true;

/** Konto zur IBAN */
export const kontoZurIban = (p: Bankparameter, iban: string) => p.konten.find((k) => k.iban === iban.replace(/\s/g, '').toUpperCase()) ?? null;
