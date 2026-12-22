/**
 * Kontoauszüge in den Bankformaten lesen: camt.052/camt.053/camt.054 (ISO 20022, XML) und MT940 (SWIFT). Beide liefert die
 * Bank als Datei im Online-Banking und über FinTS (HKCAZ bzw. HKKAZ, siehe lib/fints). Ergebnis ist eine flache Liste von
 * Umsätzen im selben Zuschnitt wie der CSV-Export (Name, Verwendungszweck, Buchungstext, Betrag), damit Abgleich und
 * Vorbelegung im Bankimport unverändert bleiben.
 *
 * Verwendungszweck: unstrukturierter Text, dazu wie im CSV-Export die SEPA-Referenzen „EREF: … MREF: … CRED: …“ – darüber
 * erkennt der Bankimport z. B. Rücklastschriften der eigenen Lastschriften (End-to-End-Referenz).
 * Buchungstext: Text der Bank zur Buchung (AddtlNtryInf bzw. ?00), ergänzt um ein Stichwort aus dem Geschäftsvorfall-Code
 * (GVC), damit die Regeln des Bankimports (EINR.-LASTSCHRIFT, RETOURE, ABSCHLUSS) auch hier greifen.
 * Vorgemerkte Umsätze (camt Status PDNG, MT940 Teil „vorgemerkt“) werden nicht übernommen, nur gezählt.
 */
import { betragLesen } from '../zahlen.js';
import { attribut, block, bloecke, text } from './xmltext.js';

export interface KontoUmsatz {
  datum: string;
  valuta: string | null;
  /** Zahlungsbeteiligter (bei Gutschrift der Zahler, bei Belastung der Empfänger) */
  name: string;
  /** IBAN des Zahlungsbeteiligten, sofern geliefert */
  iban: string | null;
  zweck: string;
  buchungstext: string;
  betrag: number;
  /** Saldo nach der Buchung – nur, wenn die Bank ihn je Umsatz liefert (CSV); camt/MT940: null */
  saldo: number | null;
  /** Referenz der Bank (camt AcctSvcrRef) – zum Erkennen doppelt gelieferter Umsätze */
  bankRef: string | null;
}

export interface Kontoauszug {
  format: 'CAMT' | 'MT940';
  iban: string | null;
  /** Kontobezeichnung für die Anzeige */
  info: string;
  umsaetze: KontoUmsatz[];
  /** Schlusssaldo des jüngsten Auszugs und sein Datum (camt CLBD bzw. MT940 :62F:) */
  endsaldo: number | null;
  endsaldoDatum: string | null;
  /** nicht übernommene vorgemerkte Umsätze */
  vorgemerkt: number;
}

const runden = (n: number) => Math.round(n * 100) / 100;
const ibanNorm = (s: string | null | undefined) => (s ? s.replace(/\s/g, '').toUpperCase() || null : null);
const leer = (s: string | null | undefined) => !s || /^NOTPROVIDED$/i.test(s.trim());

/** Stichwort aus dem Geschäftsvorfall-Code (GVC) der Deutschen Kreditwirtschaft – nur die, auf die der Bankimport Regeln hat */
export function gvcStichwort(gvc: string | null): string | null {
  if (!gvc) return null;
  const n = Number(gvc);
  if ([192, 194, 196].includes(n)) return 'EINR.-LASTSCHRIFT';              // Sammler-Gutschrift eingereichter Lastschriften
  if ([108, 109, 159, 184, 190].includes(n)) return 'RETOURE';               // Rücklastschrift / Rücküberweisung
  if (n === 805 || n === 806) return 'ABSCHLUSS';                            // Rechnungsabschluss, Entgelte
  return null;
}

/** Verwendungszweck wie im CSV-Export: Text, dann EREF/MREF/CRED */
function zweckBauen(teile: string[], eref: string | null, mref: string | null, cred: string | null): string {
  const z = teile.map((t) => t.trim()).filter(Boolean).join(' ');
  return [z, !leer(eref) ? `EREF: ${eref}` : '', !leer(mref) ? `MREF: ${mref}` : '', !leer(cred) ? `CRED: ${cred}` : '']
    .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- camt

/** Name einer Partei in camt.05x.001.02 (Dbtr/Nm) bzw. ab .08 (Dbtr/Pty/Nm) */
const partei = (xml: string | null, rolle: string) => text(xml, `${rolle}/Nm`) ?? text(xml, `${rolle}/Pty/Nm`);

/** camt.052/.053/.054 lesen; mehrere Auszüge (Stmt/Rpt/Ntfctn) in einer Datei werden zusammengeführt */
export function camtLesen(xml: string): Kontoauszug {
  const auszuege = [...bloecke(xml, 'Stmt'), ...bloecke(xml, 'Rpt'), ...bloecke(xml, 'Ntfctn')];
  if (!auszuege.length) throw new Error('Keine camt-Datei: Es fehlt ein Kontoauszug (Stmt, Rpt oder Ntfctn).');
  const umsaetze: KontoUmsatz[] = [];
  let iban: string | null = null;
  let info = '';
  let endsaldo: number | null = null;
  let endsaldoDatum: string | null = null;
  let vorgemerkt = 0;
  for (const st of auszuege) {
    const acct = block(st, 'Acct');
    iban ??= ibanNorm(text(acct, 'Id/IBAN'));
    info ||= [text(acct, 'Nm'), text(acct, 'Ownr/Nm'), text(acct, 'Svcr/FinInstnId/Nm')].filter(Boolean).join(' · ');
    // Schlusssaldo: gebucht (CLBD), sonst Tagessaldo (ITBD/CLAV) – der jüngste gewinnt
    for (const b of bloecke(st, 'Bal')) {
      const art = text(b, 'Tp/CdOrPrtry/Cd') ?? text(b, 'Tp/CdOrPrtry/Prtry');
      if (!art || !['CLBD', 'ITBD'].includes(art)) continue;
      // <Dt><Dt>…</Dt></Dt> ist in sich geschachtelt – das Datum direkt suchen
      const d = /<(?:[A-Za-z0-9_-]+:)?Dt(?:Tm)?>\s*(\d{4}-\d{2}-\d{2})/.exec(b)?.[1] ?? '';
      const betrag = Number(text(b, 'Amt'));
      if (!d || !Number.isFinite(betrag)) continue;
      const wert = runden(text(b, 'CdtDbtInd') === 'DBIT' ? -betrag : betrag);
      if (!endsaldoDatum || d > endsaldoDatum || (d === endsaldoDatum && art === 'CLBD')) { endsaldo = wert; endsaldoDatum = d; }
    }
    for (const e of bloecke(st, 'Ntry')) {
      const sts = text(e, 'Sts/Cd') ?? text(e, 'Sts');
      if (sts && sts !== 'BOOK') { vorgemerkt++; continue; }
      const datum = (text(e, 'BookgDt/Dt') ?? text(e, 'BookgDt/DtTm') ?? '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) continue;
      const roh = Number(text(e, 'Amt'));
      if (!Number.isFinite(roh)) continue;
      // Storno (RvslInd) dreht das Vorzeichen der Kennzeichnung um
      const soll = (text(e, 'CdtDbtInd') === 'DBIT') !== (text(e, 'RvslInd') === 'true');
      const betrag = runden(soll ? -roh : roh);
      const tx = bloecke(e, 'TxDtls');
      const t0 = tx[0] ?? null;
      // Bei Belastung ist der Empfänger (Cdtr) der Beteiligte, bei Gutschrift der Zahler (Dbtr)
      const rolle = betrag < 0 ? 'Cdtr' : 'Dbtr';
      const rp = block(t0, 'RltdPties');
      const name = tx.length > 1 ? `Sammelbuchung (${tx.length} Posten)` : (partei(rp, rolle) ?? partei(rp, `Ultmt${rolle}`) ?? '');
      const partnerIban = tx.length > 1 ? null : ibanNorm(text(rp, `${rolle}Acct/Id/IBAN`));
      const ustrd = tx.length > 1 ? [] : bloecke(block(t0, 'RmtInf'), 'Ustrd').map((u) => text(`<x>${u}</x>`, 'x') ?? '');
      const refs = block(t0, 'Refs');
      const eref = tx.length > 1 ? null : text(refs, 'EndToEndId');
      const mref = tx.length > 1 ? null : text(refs, 'MndtId') ?? text(t0, 'MndtRltdInf/MndtId');
      const cred = tx.length > 1 ? null : text(rp, 'Cdtr/Id/PrvtId/Othr/Id') ?? text(rp, 'Cdtr/Pty/Id/PrvtId/Othr/Id') ?? text(t0, 'CdtrSchmeId/Id/PrvtId/Othr/Id');
      const zusatz = text(t0, 'AddtlTxInf');
      const prtry = text(e, 'BkTxCd/Prtry/Cd') ?? text(t0, 'BkTxCd/Prtry/Cd');
      const gvc = prtry ? (/^[A-Z]{4}\+(\d{3})/.exec(prtry)?.[1] ?? null) : null;
      const bt = [text(e, 'AddtlNtryInf'), gvcStichwort(gvc)].filter(Boolean).join(' ').toUpperCase();
      umsaetze.push({
        datum, valuta: (text(e, 'ValDt/Dt') ?? text(e, 'ValDt/DtTm') ?? '').slice(0, 10) || null,
        name, iban: partnerIban,
        zweck: zweckBauen(ustrd.length ? ustrd : zusatz ? [zusatz] : [], eref, mref, cred),
        buchungstext: bt, betrag, saldo: null, bankRef: text(e, 'AcctSvcrRef') ?? text(e, 'NtryRef'),
      });
    }
  }
  return { format: 'CAMT', iban, info: info || (iban ?? ''), umsaetze, endsaldo, endsaldoDatum, vorgemerkt };
}

// ---------------------------------------------------------------- MT940

/** JJMMTT → JJJJ-MM-TT */
const jjmmtt = (s: string) => `20${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
const mtBetrag = (s: string) => betragLesen(s) ?? NaN;

/** :86:-Feld mit ?-Unterfeldern (Strukturierter Verwendungszweck der DK) zerlegen */
function feld86(v: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const t = v.replace(/\r?\n/g, '');
  if (!/^\d{3}\?/.test(t)) { out.set('frei', [t]); return out; }
  out.set('gvc', [t.slice(0, 3)]);
  for (const m of t.slice(3).matchAll(/\?(\d{2})([^?]*)/g)) out.set(m[1], [...(out.get(m[1]) ?? []), m[2]]);
  return out;
}

/** SEPA-Schlüssel aus dem Verwendungszweck („EREF+…“, „SVWZ+…“) – DK-Format in ?20–?29 */
function sepaTeile(z: string): { svwz: string; eref: string | null; mref: string | null; cred: string | null } {
  const teile = new Map<string, string>();
  const re = /(EREF|KREF|MREF|CRED|DEBT|COAM|OAMT|SVWZ|ABWA|ABWE|IBAN|BIC)\+/g;
  const treffer = [...z.matchAll(re)];
  if (!treffer.length) return { svwz: z, eref: null, mref: null, cred: null };
  for (let i = 0; i < treffer.length; i++) {
    const von = treffer[i].index! + treffer[i][0].length;
    const bis = i + 1 < treffer.length ? treffer[i + 1].index! : z.length;
    teile.set(treffer[i][1], z.slice(von, bis).trim());
  }
  const vorn = z.slice(0, treffer[0].index!).trim();
  return { svwz: [vorn, teile.get('SVWZ') ?? ''].filter(Boolean).join(' '), eref: teile.get('EREF') ?? null, mref: teile.get('MREF') ?? null, cred: teile.get('CRED') ?? null };
}

/** MT940 lesen (ein oder mehrere Auszüge, Blöcke durch „-“ getrennt) */
export function mt940Lesen(roh: string): Kontoauszug {
  const t = roh.replace(/\r\n?/g, '\n');
  if (!/:20:/.test(t) || !/:61:/.test(t) && !/:60[FM]:/.test(t)) throw new Error('Keine MT940-Datei: Es fehlen die Felder :20: und :61:.');
  // Felder: „:NN[A]:Wert“, Folgezeilen gehören zum Feld
  const felder: { tag: string; wert: string }[] = [];
  for (const zeile of t.split('\n')) {
    const m = /^:(\d{2}[A-Z]?):(.*)$/.exec(zeile);
    if (m) felder.push({ tag: m[1], wert: m[2] });
    else if (felder.length && zeile !== '-' && zeile.trim() !== '') felder[felder.length - 1].wert += `\n${zeile}`;
  }
  const umsaetze: KontoUmsatz[] = [];
  let konto = '';
  let endsaldo: number | null = null;
  let endsaldoDatum: string | null = null;
  for (let i = 0; i < felder.length; i++) {
    const f = felder[i];
    if (f.tag === '25') konto ||= f.wert.trim();
    if (f.tag === '62F' || f.tag === '62M') {
      const m = /^([CD])(\d{6})[A-Z]{3}([\d,]+)/.exec(f.wert.trim());
      if (m) {
        const d = jjmmtt(m[2]);
        if (!endsaldoDatum || d >= endsaldoDatum) { endsaldoDatum = d; endsaldo = runden((m[1] === 'D' ? -1 : 1) * mtBetrag(m[3])); }
      }
    }
    if (f.tag !== '61') continue;
    // Valuta JJMMTT, Buchung MMTT (optional), C/D/RC/RD, Währungsbuchstabe (optional), Betrag, N + Code, Referenzen
    const m = /^(\d{6})(\d{4})?(R?[CD])[A-Z]?([\d,]+)N?([A-Z0-9]{3})?/.exec(f.wert.split('\n')[0]);
    if (!m) continue;
    const valuta = jjmmtt(m[1]);
    let datum = valuta;
    if (m[2]) {
      // Buchungstag ohne Jahr: Jahreswechsel (Valuta Januar, Buchung Dezember) beachten
      let jahr = Number(valuta.slice(0, 4));
      const mon = Number(m[2].slice(0, 2));
      if (mon === 12 && Number(valuta.slice(5, 7)) === 1) jahr--;
      else if (mon === 1 && Number(valuta.slice(5, 7)) === 12) jahr++;
      datum = `${jahr}-${m[2].slice(0, 2)}-${m[2].slice(2, 4)}`;
    }
    const haben = m[3] === 'C' || m[3] === 'RD';
    const betrag = runden((haben ? 1 : -1) * mtBetrag(m[4]));
    const n86 = felder[i + 1]?.tag === '86' ? feld86(felder[i + 1].wert) : new Map<string, string[]>();
    const z = n86.has('frei') ? n86.get('frei')!.join('') : ['20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '60', '61', '62', '63']
      .flatMap((k) => n86.get(k) ?? []).join('');
    const s = sepaTeile(z);
    const gvc = n86.get('gvc')?.[0] ?? null;
    umsaetze.push({
      datum, valuta, name: [...(n86.get('32') ?? []), ...(n86.get('33') ?? [])].join('').trim(),
      iban: ibanNorm(n86.get('31')?.[0]),
      zweck: zweckBauen([s.svwz], s.eref, s.mref, s.cred),
      buchungstext: [n86.get('00')?.[0], gvcStichwort(gvc)].filter(Boolean).join(' ').toUpperCase(),
      betrag, saldo: null, bankRef: null,
    });
  }
  const ibanKonto = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(konto.replace(/\s/g, '')) ? ibanNorm(konto) : null;
  return { format: 'MT940', iban: ibanKonto, info: konto, umsaetze, endsaldo, endsaldoDatum, vorgemerkt: 0 };
}

// ---------------------------------------------------------------- Erkennung

export type Bankformat = 'CAMT' | 'MT940' | 'CSV';

/** Format am Inhalt erkennen (Dateiendungen sind bei Bankexporten unzuverlässig) */
export function bankformat(textInhalt: string): Bankformat {
  const t = textInhalt.replace(/^\uFEFF/, '').trimStart();
  if (t.startsWith('<') && /camt\.05[234]/.test(t.slice(0, 2000))) return 'CAMT';
  if (t.startsWith('<') && /<(?:[A-Za-z0-9_-]+:)?(?:BkToCstmrStmt|BkToCstmrAcctRpt|BkToCstmrDbtCdtNtfctn)[\s>]/.test(t)) return 'CAMT';
  if (/^:20:|\n:20:/.test(t.slice(0, 500)) || /^\{1:/.test(t)) return 'MT940';
  return 'CSV';
}

/**
 * Mehrere Auszüge zusammenführen (z. B. ZIP mit einer camt-Datei je Tag oder überlappende Abrufe): doppelte Umsätze fallen
 * heraus – über die Bankreferenz, ohne sie über Datum, Betrag, Name und Verwendungszweck.
 */
export function zusammenfuehren(teile: Kontoauszug[]): Kontoauszug {
  if (!teile.length) throw new Error('Keine Kontoauszüge.');
  const ibans = [...new Set(teile.map((t) => t.iban).filter(Boolean))];
  if (ibans.length > 1) throw new Error(`Die Dateien gehören zu verschiedenen Konten (${ibans.join(', ')}). Bitte je Konto einzeln einlesen.`);
  const gesehen = new Set<string>();
  const umsaetze: KontoUmsatz[] = [];
  for (const t of teile) {
    for (const u of t.umsaetze) {
      const k = u.bankRef ? `R|${u.bankRef}|${u.datum}|${u.betrag}` : `I|${u.datum}|${u.betrag}|${u.name}|${u.zweck}`;
      if (gesehen.has(k)) continue;
      gesehen.add(k);
      umsaetze.push(u);
    }
  }
  const letzter = [...teile].filter((t) => t.endsaldoDatum).sort((a, b) => (a.endsaldoDatum! < b.endsaldoDatum! ? -1 : 1)).pop();
  return {
    format: teile[0].format, iban: ibans[0] ?? null, info: teile.find((t) => t.info)?.info ?? '', umsaetze: umsaetze.sort((a, b) => a.datum.localeCompare(b.datum)),
    endsaldo: letzter?.endsaldo ?? null, endsaldoDatum: letzter?.endsaldoDatum ?? null, vorgemerkt: teile.reduce((s, t) => s + t.vorgemerkt, 0),
  };
}

/** Währung des ersten Betrags (Hinweis bei Fremdwährungskonten) */
export const camtWaehrung = (xml: string) => attribut(xml, 'Amt', 'Ccy');
