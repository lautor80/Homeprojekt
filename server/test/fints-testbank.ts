/**
 * Testbank für FinTS-Tests (ohne Netz): Freigabe in der App (SecureGo-artig, erst nach einer Statusabfrage erteilt), camt in
 * zwei Seiten, PDF-Auszug, Sammelüberweisung mit Empfängerüberprüfung. Genutzt von fints.test.ts und tco_bankabruf.test.ts.
 */
import { dekodieren, feld, segmentKodieren, text, typ, type Element } from '../src/lib/fints/index.js';

export const BLZ = '12345678';
export const IBAN = 'DE02120300000000202051';
export const kodiere = (dialogId: string, nr: number, segs: (Element | null)[][]) => {
  const innen = segs.map((s, i) => segmentKodieren([[...(s[0] as string[]).slice(0, 1), String(i + 2), ...(s[0] as string[]).slice(1)], ...s.slice(1)])).join('');
  const ende = segmentKodieren([['HNHBS', String(segs.length + 2), '1'], String(nr)]);
  const k = (g: number) => segmentKodieren([['HNHBK', '1', '3'], String(g).padStart(12, '0'), '300', dialogId, String(nr)]);
  return k(k(0).length + innen.length + ende.length) + innen + ende;
};

export const BPD: (Element | null)[][] = [
  [['HIBPA', '3'], '5', ['280', BLZ], 'Testbank', '1', '1', '300'],
  [['HITANS', '7'], '1', '1', '0', ['N', 'N', '0',
    '946', '2', 'SecureGo', 'Decoupled', '', 'SecureGo plus', '', '', 'SecureGo plus', '2048', 'N', '1', 'N', '0', '0', 'N', 'J', '00', '2', 'N', '', '60', '2', '2', 'J', 'J']],
  [['HIPINS', '1'], '1', '1', '0', ['5', '20', '6', 'VR-NetKey', 'Kunden-ID', 'HKCAZ', 'J', 'HKEKA', 'J', 'HKCCM', 'J', 'HKVPP', 'N', 'HKVPA', 'N']],
  [['HICAZS', '1'], '1', '1', '0', ['365', 'N', 'N', 'urn:iso:std:iso:20022:tech:xsd:camt.052.001.08']],
  [['HIEKAS', '5'], '1', '1', '0', ['J', 'N', 'N', '3']],
  [['HICCMS', '1'], '1', '1', '0', ['1000', 'N', 'J']],
  [['HIVPPS', '1'], '1', '1', '0', ['1000', 'N', 'V', 'J', 'N', 'urn:iso:std:iso:20022:tech:xsd:pain.002.001.10', 'HKCCM', 'HKCCS']],
  [['HIUPA', '4'], 'kunde', '3', '0'],
  [['HIUPD', '6'], ['202051', '', '280', BLZ], IBAN, 'kunde', '1', 'EUR', 'Tennisclub Beispiel e.V.', '', 'Vereinskonto', '', ['HKCAZ', '1'], ['HKEKA', '1'], ['HKCCM', '1']],
];

export const CAMT = (n: number) => `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><BkToCstmrAcctRpt><Rpt>
<Acct><Id><IBAN>${IBAN}</IBAN></Id></Acct><Ntry><Amt Ccy="EUR">${n}.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2030-03-0${n}</Dt></BookgDt>
<AcctSvcrRef>R${n}</AcctSvcrRef></Ntry></Rpt></BkToCstmrAcctRpt></Document>`;

/** Bank, die eine Freigabe in der App verlangt (erst nach einer Statusabfrage erteilt), camt in zwei Seiten liefert und VoP prüft */
export function testbank(o: { vop: 'RCVC' | 'RVNM' } = { vop: 'RCVC' }) {
  const log: { typen: string[]; tan: string[] }[] = [];
  let abfragen = 0;
  const transport = async (_url: string, nachricht: string) => {
    const segs = dekodieren(nachricht);
    const innen = dekodieren(text(feld(segs.find((s) => typ(s) === 'HNVSD')!, 0) as never));
    const typen = innen.map(typ);
    const sha = innen.find((s) => typ(s) === 'HNSHA')!;
    log.push({ typen, tan: (Array.isArray(sha[3]) ? sha[3] : [sha[3]]).map((x) => text(x as never)) });
    const auftrag = (t: string) => innen.find((s) => typ(s) === t);
    const tan = auftrag('HKTAN');
    const ok = (segsA: (Element | null)[][]) => kodiere('D1', 1, [[['HIRMG', '2'], ['0010', '', 'Nachricht entgegengenommen.']], ...segsA]);
    if (auftrag('HKIDN')) {
      if (auftrag('HKSYN')) return ok([...BPD, [['HISYN', '4'], 'SYS-1'], [['HIRMS', '2'], ['3920', '', 'Zugelassene Verfahren', '946']]]);
      return ok([...BPD, [['HIRMS', '2'], ['3955', '', 'Sicherheitsfreigabe über anderen Kanal']], [['HITAN', '7'], '4', '', 'REF-1', 'Bitte in SecureGo plus freigeben']]);
    }
    if (tan && text(tan[1] as never) === 'S') {
      abfragen++;
      if (abfragen === 1) return ok([[['HIRMS', '2'], ['3956', '', 'Freigabe ausstehend']], [['HITAN', '7'], 'S', '', 'REF-1']]);
      return ok([[['HIRMS', '2'], ['0020', '', 'Freigabe erteilt']], [['HITAN', '7'], 'S', '', 'noref']]);
    }
    const caz = auftrag('HKCAZ');
    if (caz) {
      const ap = text(caz[7] as never);
      if (!ap) return ok([[['HIRMS', '2'], ['3040', '', 'Weitere Umsätze vorhanden', 'SEITE2'], ['3076', '', 'Keine SCA nötig']], [['HICAZ', '1'], [IBAN], 'camt052', [{ bin: CAMT(1) }]]]);
      return ok([[['HIRMS', '2'], ['0020', '', 'ok']], [['HICAZ', '1'], [IBAN], 'camt052', [{ bin: CAMT(2) }]]]);
    }
    if (auftrag('HKEKA')) return ok([[['HIRMS', '2'], ['0020', '', 'ok']], [['HIEKA', '5'], '3', ['20300101', '20300131'], '20300201', '2030', '1', { bin: '%PDF-1.4 test' }]]);
    if (auftrag('HKVPA')) return ok([[['HIRMS', '2'], ['0030', '', 'TAN erforderlich']], [['HITAN', '7'], '4', '', 'REF-2', 'Sammelüberweisung freigeben']]);
    if (auftrag('HKCCM')) {
      const bericht = `<Document><CstmrPmtStsRpt><OrgnlPmtInfAndSts><TxInfAndSts><OrgnlEndToEndId>E1</OrgnlEndToEndId><TxSts>${o.vop}</TxSts><OrgnlTxRef><Cdtr><Nm>Trainer A</Nm></Cdtr></OrgnlTxRef></TxInfAndSts></OrgnlPmtInfAndSts></CstmrPmtStsRpt></Document>`;
      if (o.vop === 'RVNM') return ok([[['HIRMS', '2'], ['3945', '', 'Abweichung – bitte bestätigen']], [['HIVPP', '1'], { bin: 'VOP-1' }, '', '', 'pain.002', { bin: bericht }]]);
      return ok([[['HIRMS', '2'], ['0025', '', 'Keine Namensabweichung'], ['0030', '', 'TAN erforderlich']], [['HIVPP', '1'], { bin: 'VOP-1' }, '', '', 'pain.002', { bin: bericht }],
        [['HITAN', '7'], '4', '', 'REF-2', 'Sammelüberweisung freigeben']]);
    }
    if (tan && text(tan[1] as never) === '2') return ok([[['HIRMS', '2'], ['0020', '', 'Auftrag ausgeführt']]]);
    if (auftrag('HKEND')) return ok([[['HIRMS', '2'], ['0100', '', 'Dialog beendet']]]);
    return ok([[['HIRMS', '2'], ['9010', '', 'unbekannt']]]);
  };
  return { transport, log };
}

export const zugang = { url: 'https://bank.test/fints', blz: BLZ, benutzer: 'kunde', pin: '12345', produktId: 'TEST' };
