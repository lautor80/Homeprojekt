/**
 * FinTS 3.0 – Geschäftsvorfälle, die das Portal nutzt:
 *  - Umsätze abrufen: camt (HKCAZ) bevorzugt, sonst MT940 (HKKAZ); Folgeseiten über den Aufsetzpunkt (Rückmeldung 3040)
 *  - Saldo (HKSAL)
 *  - elektronische Kontoauszüge als PDF (HKKAU listet, HKEKA holt)
 *  - SEPA-Sammelüberweisung (HKCCM) und SEPA-Sammellastschrift (HKDME) mit Empfängerüberprüfung (HKVPP/HKVPA, Pflicht seit
 *    9.10.2025 für Überweisungen)
 *
 * Jeder Auftrag kann eine TAN verlangen; dann kommt ein Schritt „tan“ zurück, den der Aufrufer mit Dialog.tanSenden() fortsetzt
 * und das Ergebnis mit der passenden „…Auswerten“-Funktion liest. Segmentaufbau nach „FinTS Messages – Multibankfähige
 * Geschäftsvorfälle“ (abgeglichen mit python-fints 5.0).
 */
import { betragLesen } from '../../zahlen.js';
import { block, bloecke, text as xtext } from '../xmltext.js';
import type { Antwort, Auftrag, Rueckmeldung } from './nachricht.js';
import { kontoZurIban, version, type BankKonto, type Bankparameter } from './parameter.js';
import { binaerAusUtf8, binaerBuffer, feld, istBinaer, kopf, liste, segmente, text, type Binaer, type Skalar } from './wire.js';
import { FintsFehler, type Dialog, type Schritt } from './dialog.js';

const datum8 = (d: string) => d.replace(/-/g, '');
const kti = (k: BankKonto, bic?: string | null) => [k.iban ?? '', bic ?? '', k.kontonummer, k.unterkonto, '280', k.blz];
const ktv = (k: BankKonto) => [k.kontonummer, k.unterkonto, '280', k.blz];

export function konto(p: Bankparameter, iban: string): BankKonto {
  const k = kontoZurIban(p, iban);
  if (!k) throw new FintsFehler(`Das Konto ${iban} gehört nicht zu diesem Bankzugang (die Bank meldet: ${p.konten.map((x) => x.iban).filter(Boolean).join(', ') || 'keine Konten'}).`);
  return k;
}

// ---------------------------------------------------------------- Umsätze

export interface UmsatzAbruf { format: 'CAMT' | 'MT940'; auftrag: Auftrag; typ: 'HKCAZ' | 'HKKAZ' }

/** Auftrag „Umsätze von–bis“ bauen; Aufsetzpunkt für Folgeseiten */
export function umsatzAuftrag(p: Bankparameter, k: BankKonto, von: string, bis: string, aufsetzpunkt: string | null = null): UmsatzAbruf {
  const camt = version(p, 'HKCAZ', [1]);
  if (camt && p.camtFormate.length) {
    // camt.052 in der höchsten Version, die die Bank anbietet
    const formate = [...p.camtFormate].sort().reverse();
    return { format: 'CAMT', typ: 'HKCAZ', auftrag: { typ: 'HKCAZ', version: 1, daten: [kti(k), formate, 'N', datum8(von), datum8(bis), null, aufsetzpunkt] } };
  }
  const mt = version(p, 'HKKAZ', [7, 6, 5]);
  if (!mt) throw new FintsFehler('Die Bank bietet über FinTS keinen Umsatzabruf an (weder camt noch MT940).');
  return { format: 'MT940', typ: 'HKKAZ', auftrag: { typ: 'HKKAZ', version: mt, daten: [mt >= 7 ? kti(k) : ktv(k), 'N', datum8(von), datum8(bis), null, aufsetzpunkt] } };
}

/** Aufsetzpunkt für die nächste Seite (3040), sonst null */
export const aufsetzpunkt = (a: Antwort): string | null => a.meldungen.find((m) => m.code === '3040')?.parameter[0] ?? null;

/** gelieferte Umsatzdateien aus der Antwort: camt-XML-Dokumente bzw. MT940-Text (nur gebuchte) */
export function umsaetzeAuswerten(a: Antwort): { format: 'CAMT' | 'MT940'; dateien: string[] } {
  const caz = segmente(a.segmente, 'HICAZ');
  if (caz.length) {
    const dateien: string[] = [];
    for (const s of caz) {
      // Feld 2: gebuchte Umsätze, eine oder mehrere camt-Dateien (Binär)
      for (const x of liste(feld(s, 2))) if (istBinaer(x) && x.bin.trim()) dateien.push(binaerBuffer(x).toString('utf8'));
    }
    return { format: 'CAMT', dateien };
  }
  const dateien = segmente(a.segmente, 'HIKAZ').map((s) => feld(s, 0)).filter(istBinaer).map((b) => (b as Binaer).bin).filter((t) => t.trim());
  return { format: 'MT940', dateien };
}

/**
 * Umsätze im Zeitraum vollständig abrufen (alle Seiten). Verlangt die Bank eine TAN, kommt der Schritt zurück – der Aufrufer
 * setzt nach der Freigabe mit `weiter` fort.
 */
export async function umsaetzeHolen(d: Dialog, iban: string, von: string, bis: string, start: { dateien: string[]; aufsetzpunkt: string | null } = { dateien: [], aufsetzpunkt: null }):
  Promise<{ art: 'ok'; format: 'CAMT' | 'MT940'; dateien: string[] } | { art: 'tan'; schritt: Extract<Schritt, { art: 'tan' }>; dateien: string[]; aufsetzpunkt: string | null }> {
  const k = konto(d.zustand.parameter, iban);
  let { aufsetzpunkt: ap } = start;
  const dateien = [...start.dateien];
  let format: 'CAMT' | 'MT940' = 'CAMT';
  for (let seite = 0; seite < 50; seite++) {
    const ab = umsatzAuftrag(d.zustand.parameter, k, von, bis, ap);
    format = ab.format;
    const s = await d.senden([ab.auftrag], ab.typ);
    if (s.art === 'tan') return { art: 'tan', schritt: s, dateien, aufsetzpunkt: ap };
    const r = umsaetzeAuswerten(s.antwort);
    dateien.push(...r.dateien);
    ap = aufsetzpunkt(s.antwort);
    if (!ap) break;
  }
  return { art: 'ok', format, dateien };
}

// ---------------------------------------------------------------- TAN-Medien

/** TAN-Medien abfragen (HKTAB) – nötig, wenn das Verfahren die Bezeichnung des Mediums verlangt (z. B. SecureGo plus) */
export function tanMedienAuftrag(p: Bankparameter): Auftrag | null {
  const v = version(p, 'HKTAB', [5, 4]);
  return v ? { typ: 'HKTAB', version: v, daten: ['0', 'A'] } : null;
}

/**
 * Bezeichnungen der TAN-Medien aus HITAB (aktive zuerst). Je Medium eine Gruppe: Klasse, Status (1 = aktiv), in v5 die
 * Sicherheitsfunktion, Kartennummer, Folgenummer, Kartenart, Kontoverbindung (4), gültig ab/bis, Listennummer, Bezeichnung.
 */
export function tanMedienAuswerten(a: Antwort): string[] {
  const s = segmente(a.segmente, 'HITAB')[0];
  if (!s) return [];
  const v = kopf(s).version;
  const aktiv: string[] = [];
  const andere: string[] = [];
  for (let i = 1; feld(s, i) !== undefined; i++) {
    const g = liste(feld(s, i)).map((x: Skalar) => text(x));
    const name = g[v >= 5 ? 13 : 12]?.trim();
    if (!name) continue;
    (g[1] === '1' ? aktiv : andere).push(name);
  }
  return [...new Set([...aktiv, ...andere])];
}

// ---------------------------------------------------------------- Saldo

export function saldoAuftrag(p: Bankparameter, k: BankKonto): Auftrag {
  const v = version(p, 'HKSAL', [7, 6, 5]) ?? 6;
  return { typ: 'HKSAL', version: v, daten: [v >= 7 ? kti(k) : ktv(k), 'N'] };
}
/** gebuchter Saldo aus HISAL: Gruppe C/D, Betrag, Währung, Datum */
export function saldoAuswerten(a: Antwort): { betrag: number; datum: string } | null {
  const s = segmente(a.segmente, 'HISAL')[0];
  if (!s) return null;
  const g = liste(feld(s, 3)).map((x) => text(x));
  const betrag = betragLesen(g[1] ?? '');
  if (betrag == null) return null;
  const d = g[3] ?? '';
  return { betrag: (g[0] === 'D' ? -1 : 1) * betrag, datum: /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : '' };
}

// ---------------------------------------------------------------- elektronische Kontoauszüge (PDF)

export const kannAuszuege = (p: Bankparameter) => version(p, 'HKEKA', [5, 4, 3]) !== null;

/** Übersicht der Kontoauszüge (HKKAU), falls angeboten */
export function auszugListeAuftrag(p: Bankparameter, k: BankKonto): Auftrag | null {
  const v = version(p, 'HKKAU', [2, 1]);
  if (!v) return null;
  return { typ: 'HKKAU', version: v, daten: [v >= 2 ? kti(k) : ktv(k)] };
}
export function auszugListeAuswerten(a: Antwort): { nummer: number; jahr: number; abholbar: boolean }[] {
  return segmente(a.segmente, 'HIKAU').map((s) => ({
    nummer: Number(text(feld(s, 0) as never)), abholbar: text(feld(s, 2) as never) !== 'N', jahr: Number(text(feld(s, 3) as never)) || 0,
  })).filter((x) => x.nummer > 0);
}

/** einen Auszug als PDF holen (Format 3); ohne Nummer liefert die Bank den nächsten noch nicht abgeholten */
export function auszugAuftrag(p: Bankparameter, k: BankKonto, nr: { nummer: number; jahr: number } | null): Auftrag {
  const v = version(p, 'HKEKA', [5, 4, 3]);
  if (!v) throw new FintsFehler('Die Bank bietet keine elektronischen Kontoauszüge über FinTS an.');
  return { typ: 'HKEKA', version: v, daten: [v >= 4 ? kti(k) : ktv(k), '3', nr ? String(nr.nummer) : null, nr ? String(nr.jahr) : null] };
}

export interface PdfAuszug { pdf: Buffer; von: string | null; bis: string | null; nummer: number | null; jahr: number | null; name: string | null }
export function auszugAuswerten(a: Antwort): PdfAuszug[] {
  const d8 = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);
  const out: PdfAuszug[] = [];
  for (const s of segmente(a.segmente, 'HIEKA')) {
    const v = Number(text((Array.isArray(s[0]) ? s[0][2] : '') as never));
    const zeit = liste(feld(s, 1)).map((x) => text(x));
    const daten = v >= 5 ? feld(s, 5) : feld(s, 2);
    if (!istBinaer(daten) || !daten.bin.length) continue;
    out.push({
      pdf: binaerBuffer(daten), von: d8(zeit[0] ?? ''), bis: d8(zeit[1] ?? ''),
      jahr: v >= 5 ? Number(text(feld(s, 3) as never)) || null : null, nummer: v >= 5 ? Number(text(feld(s, 4) as never)) || null : null,
      name: text(feld(s, v >= 5 ? 11 : 8) as never) || null,
    });
  }
  return out;
}

// ---------------------------------------------------------------- SEPA-Sammelaufträge

export type SammelArt = 'UEBERWEISUNG' | 'LASTSCHRIFT';

/** Kopfdaten einer pain-Datei: Namensraum (SEPA-Descriptor), Summe, Anzahl, Auftraggeberkonto und BIC */
export function painKopf(xml: string): { descriptor: string; summe: number; anzahl: number; iban: string | null; bic: string | null; zahlungsbloecke: number } {
  const ns = /xmlns="(urn:iso:std:iso:20022:tech:xsd:pain\.[0-9.]+)"/.exec(xml)?.[1];
  if (!ns) throw new FintsFehler('Die SEPA-Datei hat keinen pain-Namensraum.');
  const gh = block(xml, 'GrpHdr');
  const pmt = block(xml, 'PmtInf');
  // Konto des Vereins: bei Überweisungen (pain.001) der Auftraggeber (Dbtr…), bei Lastschriften (pain.008) der Gläubiger (Cdtr…) –
  // die jeweils andere Seite steht in jeder Transaktion und darf nicht gemeint sein
  const seite = /pain\.008/.test(ns) ? 'Cdtr' : 'Dbtr';
  const iban = xtext(pmt, `${seite}Acct/Id/IBAN`);
  const bic = xtext(pmt, `${seite}Agt/FinInstnId/BICFI`) ?? xtext(pmt, `${seite}Agt/FinInstnId/BIC`);
  return {
    descriptor: ns, summe: Number(xtext(gh, 'CtrlSum') ?? '0'), anzahl: Number(xtext(gh, 'NbOfTxs') ?? '0'),
    iban: iban ? iban.replace(/\s/g, '').toUpperCase() : null, bic, zahlungsbloecke: bloecke(xml, 'PmtInf').length,
  };
}

/**
 * pain-Datei je Zahlungsblock (PmtInf) aufteilen: Ein FinTS-Sammelauftrag trägt genau einen Block (ein Ausführungs- bzw.
 * Fälligkeitsdatum, ein Sequenztyp). Kopf (Anzahl, Kontrollsumme, Nachrichten-ID) wird je Teil angepasst.
 */
export function painAufteilen(xml: string): string[] {
  const teile = [...xml.matchAll(/<(?:[A-Za-z0-9_-]+:)?PmtInf[\s>][\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?PmtInf\s*>/g)].map((m) => ({ text: m[0], start: m.index!, ende: m.index! + m[0].length }));
  if (teile.length <= 1) return [xml];
  const vor = xml.slice(0, teile[0].start);
  const nach = xml.slice(teile[teile.length - 1].ende);
  return teile.map((t, i) => {
    const anz = bloecke(t.text, 'CdtTrfTxInf').length + bloecke(t.text, 'DrctDbtTxInf').length;
    const summe = [...t.text.matchAll(/<(?:[A-Za-z0-9_-]+:)?(?:InstdAmt)[^>]*>([\d.]+)</g)].reduce((s, m) => s + Number(m[1]), 0);
    const kopfNeu = vor
      .replace(/(<(?:[A-Za-z0-9_-]+:)?MsgId>)([^<]*)(<)/, (_, a, id, c) => `${a}${`${id}`.slice(0, 32)}-${i + 1}${c}`)
      .replace(/(<(?:[A-Za-z0-9_-]+:)?GrpHdr>[\s\S]*?<(?:[A-Za-z0-9_-]+:)?NbOfTxs>)\d+(<)/, `$1${anz}$2`)
      .replace(/(<(?:[A-Za-z0-9_-]+:)?GrpHdr>[\s\S]*?<(?:[A-Za-z0-9_-]+:)?CtrlSum>)[\d.]+(<)/, `$1${summe.toFixed(2)}$2`);
    return kopfNeu + t.text + nach;
  });
}

/** Sammelauftrag (HKCCM bzw. HKDME) für eine pain-Datei mit einem Zahlungsblock */
export function sammelAuftrag(p: Bankparameter, art: SammelArt, xml: string, bicStandard: string | null = null): Auftrag {
  const k0 = painKopf(xml);
  if (!k0.iban) throw new FintsFehler('In der SEPA-Datei fehlt das Konto des Vereins.');
  const k = konto(p, k0.iban);
  const typ = art === 'UEBERWEISUNG' ? 'HKCCM' : 'HKDME';
  const v = version(p, typ, art === 'UEBERWEISUNG' ? [1] : [2, 1]);
  if (!v) throw new FintsFehler(art === 'UEBERWEISUNG' ? 'Die Bank bietet keine SEPA-Sammelüberweisung über FinTS an.' : 'Die Bank bietet keine SEPA-Sammellastschrift über FinTS an (Lastschriftvereinbarung mit der Bank nötig).');
  // UPD: Ist der Geschäftsvorfall für dieses Konto freigeschaltet? (leere Liste = keine Angabe)
  if (k.auftraege.length && !k.auftraege.includes(typ)) throw new FintsFehler(`Für das Konto ${k0.iban} ist ${art === 'UEBERWEISUNG' ? 'die Sammelüberweisung' : 'die Sammellastschrift'} bei der Bank nicht freigeschaltet.`);
  const betrag = k0.summe.toFixed(2).replace('.', ',');
  return { typ, version: v, daten: [kti(k, k0.bic ?? bicStandard), [betrag, 'EUR'], 'N', k0.descriptor, binaerAusUtf8(xml)] };
}

// ---------------------------------------------------------------- Empfängerüberprüfung (Verification of Payee)

/** Braucht der Auftrag die Empfängerüberprüfung? Dann HKVPP davor */
export function vopAuftrag(p: Bankparameter, typ: string, pollingId: Binaer | null = null): Auftrag | null {
  if (!p.vop || !p.vop.auftraege.includes(typ)) return null;
  return { typ: 'HKVPP', version: 1, daten: [[p.vop.formate || 'sepade.pain.002.001.10.xsd'], pollingId] };
}

export interface VopPosten { name: string | null; iban: string | null; ergebnis: string; hinweis: string | null; e2e: string | null }
export interface VopErgebnis {
  vopId: Binaer | null;
  pollingId: Binaer | null;
  warten: number | null;
  /** RCVC = stimmt, RVMC = ähnlicher Name, RVNM = stimmt nicht, RVNA = nicht prüfbar, PDNG = in Arbeit */
  posten: VopPosten[];
  hinweis: string | null;
  /** Bestätigung des Auftraggebers nötig (Abweichung oder Bank verlangt es) */
  bestaetigen: boolean;
}

export const VOP_TEXT: Record<string, string> = {
  RCVC: 'Name stimmt', RVMC: 'Name ähnlich', RVNM: 'Name stimmt nicht', RVNA: 'nicht prüfbar', PDNG: 'Prüfung läuft',
};

/** Ergebnis der Empfängerüberprüfung aus HIVPP (Einzelergebnis oder pain.002-Bericht) */
export function vopAuswerten(a: Antwort): VopErgebnis | null {
  const s = segmente(a.segmente, 'HIVPP')[0];
  if (!s) return null;
  const bin = (e: unknown) => (istBinaer(e) && e.bin ? e : null);
  const posten: VopPosten[] = [];
  const bericht = feld(s, 4);
  if (istBinaer(bericht) && bericht.bin) {
    const xml = binaerBuffer(bericht).toString('utf8');
    for (const t of bloecke(xml, 'TxInfAndSts')) {
      const ref = block(t, 'OrgnlTxRef');
      posten.push({
        e2e: xtext(t, 'OrgnlEndToEndId'), ergebnis: xtext(t, 'TxSts') ?? xtext(t, 'StsRsnInf/Rsn/Cd') ?? '',
        name: xtext(ref, 'Cdtr/Nm') ?? xtext(ref, 'Cdtr/Pty/Nm') ?? xtext(ref, 'Dbtr/Nm') ?? xtext(ref, 'Dbtr/Pty/Nm'),
        iban: xtext(ref, 'CdtrAcct/Id/IBAN') ?? xtext(ref, 'DbtrAcct/Id/IBAN'),
        hinweis: bloecke(t, 'AddtlInf').map((x) => xtext(`<x>${x}</x>`, 'x')).filter(Boolean).join(' ') || null,
      });
    }
    // Bericht nur mit Gesamtstatus (z. B. eine einzelne Überweisung): GrpSts gilt für alle Posten
    const gruppe = block(xml, 'OrgnlGrpInfAndSts');
    if (!posten.length && gruppe) {
      posten.push({
        e2e: null, iban: null, name: null, ergebnis: xtext(gruppe, 'GrpSts') ?? '',
        hinweis: bloecke(gruppe, 'AddtlInf').map((x) => xtext(`<x>${x}</x>`, 'x')).filter(Boolean).join(' ') || null,
      });
    }
  }
  const einzel = liste(feld(s, 5)).map((x: Skalar) => text(x));
  if (einzel.length && einzel.some(Boolean)) {
    posten.push({ iban: einzel[0] || null, name: einzel[2] || null, ergebnis: einzel[4] ?? '', hinweis: einzel[5] || null, e2e: null });
  }
  const hinweis = text(feld(s, 6) as never) || null;
  const abweichend = posten.some((x) => x.ergebnis && x.ergebnis !== 'RCVC' && x.ergebnis !== 'PDNG');
  return {
    vopId: bin(feld(s, 0)), pollingId: bin(feld(s, 2)), warten: Number(text(feld(s, 7) as never)) || null, posten, hinweis,
    bestaetigen: abweichend || a.meldungen.some((m) => m.code === '3945' || m.code === '9076'),
  };
}

export const vopAusfuehren = (vopId: Binaer): Auftrag => ({ typ: 'HKVPA', version: 1, daten: [vopId] });

/** Rückmeldungen zum Auftrag als Text (für Protokoll und Anzeige) */
export const meldungenText = (m: Rueckmeldung[]) => [...new Set(m.filter((x) => !['0010', '3060', '3076', '0900'].includes(x.code)).map((x) => `${x.code} ${x.text}`.trim()))].join(' · ');
