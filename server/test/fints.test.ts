/**
 * FinTS-Client des Portals (server/src/lib/fints): Syntax, Bankparameter aus echten (anonymisierten) Antworten von DKB und
 * comdirect, und die Abläufe gegen eine nachgebaute Bank – Anmeldung mit Freigabe in der App (decoupled), Umsatzabruf über
 * mehrere Seiten, PDF-Auszug, Sammelüberweisung mit Empfängerüberprüfung. Ohne Datenbank, ohne Netz.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  antwortLesen, auszugAuftrag, auszugAuswerten, Dialog, dekodieren, feld, kopf, leereParameter, nachrichtBauen, painAufteilen, painKopf,
  parameterLesen, sammelAuftrag, segmentKodieren, text, typ, umsaetzeHolen, verfahrenWaehlen, vopAuftrag, vopAusfuehren, vopAuswerten,
  type Element, type Zustand,
} from '../src/lib/fints/index.js';

const fixture = (n: string) => readFileSync(new URL(`./fixtures/fints/${n}`, import.meta.url)).toString('latin1');

test('Syntax: Escaping, Gruppen, Binärdaten und leere Elemente am Ende', () => {
  const s = segmentKodieren([['HKTEST', '3', '1'], 'a+b:c?d\'e@f', ['x', '', ''], { bin: "AB'@+" }, '', '']);
  assert.equal(s, "HKTEST:3:1+a?+b?:c??d?'e?@f+x+@5@AB'@+'");
  const [seg] = dekodieren(s);
  assert.equal(text(seg[1] as never), "a+b:c?d'e@f");
  assert.deepEqual(seg[3], { bin: "AB'@+" });
  assert.equal(kopf(seg).typ, 'HKTEST');
});

test('Nachricht: Größe im Kopf stimmt, PIN und TAN in HNSHA, Auftrag innerhalb von HNVSD', () => {
  const n = nachrichtBauen({
    dialogId: '0', nachrichtNr: 1, referenz: '4711',
    auftraege: [{ typ: 'HKIDN', version: 2, daten: [['280', '12345678'], 'kunde', '0', '1'] }],
    sicherung: { blz: '12345678', benutzer: 'kunde', systemId: '0', pin: 'geheim', tan: '123456', funktion: '946' },
  });
  assert.equal(Number(n.slice(10, 22)), n.length);
  const segs = dekodieren(n);
  assert.deepEqual(segs.map(typ), ['HNHBK', 'HNVSK', 'HNVSD', 'HNHBS']);
  const innen = dekodieren(text(feld(segs[2], 0) as never));
  assert.deepEqual(innen.map(typ), ['HNSHK', 'HKIDN', 'HNSHA']);
  assert.deepEqual(innen[2][3], ['geheim', '123456']);
  assert.equal(text(feld(innen[0], 1) as never), '946');
  assert.equal(kopf(innen[1]).nr, 3);
});

test('Bankparameter der DKB: TAN-Verfahren v7 mit App-Freigabe, camt, Empfängerüberprüfung, TAN-Pflicht', () => {
  const a = antwortLesen(fixture('dkb_anonymous_bpd_response.fints'));
  const p = parameterLesen(a.segmente);
  assert.equal(p.bankName, 'Deutsche Kreditbank Aktiengesellschaft');
  assert.equal(p.tanVersion, 7);
  const app = p.tanVerfahren.find((v) => v.code === '940')!;
  assert.equal(app.name, 'DKB App');
  assert.equal(app.decoupled, true);
  assert.equal(app.maxAbfragen, 999);
  assert.equal(app.ersteWarten, 5);
  assert.deepEqual(p.tanVerfahren.map((v) => v.code), ['940', '910', '913']);
  assert.equal(verfahrenWaehlen(p), '940');
  assert.deepEqual(p.camtFormate.length, 2);
  assert.equal(p.camtMaxTage, 450);
  assert.ok(p.vop?.auftraege.includes('HKCCM'));
  assert.match(p.vop!.formate, /pain\.002\.001\.10/);
  assert.equal(p.tanPflicht.HKCAZ, true);
  assert.equal(p.tanPflicht.HKVPP, false);
  assert.deepEqual(p.versionen.HIKAZS, [7, 6]);
});

test('comdirect: zugelassene Verfahren (3920), Kundensystem-ID, TAN-Verfahren v6', () => {
  const a = antwortLesen(fixture('comdirect_setup_response.fints'));
  const p = parameterLesen(a.segmente);
  assert.deepEqual(p.tanVerfahren.map((v) => v.code), ['901', '902']);
  assert.equal(p.tanVersion, 6);
  assert.ok(a.meldungen.some((m) => m.code === '3920' && m.parameter.includes('901')));
});

test('Empfängerüberprüfung: HIVPP mit pain.002-Bericht und TAN-Anfrage', () => {
  const a = antwortLesen(fixture('comdirect_vop_response.fints'));
  const v = vopAuswerten(a)!;
  assert.ok(v.vopId);
  assert.equal(v.posten.length >= 1, true);
  assert.ok(a.meldungen.some((m) => m.code === '0030'));
});

test('Produkt-ID nicht registriert (9078) wird als eigener Fehler erkannt', () => {
  const a = antwortLesen(fixture('dkb_9078_response.fints'));
  assert.ok(a.meldungen.some((m) => m.code === '9078'));
});

// ---------------------------------------------------------------- nachgebaute Bank

const BLZ = '12345678';
const IBAN = 'DE02120300000000202051';
const kodiere = (dialogId: string, nr: number, segs: (Element | null)[][]) => {
  const innen = segs.map((s, i) => segmentKodieren([[...(s[0] as string[]).slice(0, 1), String(i + 2), ...(s[0] as string[]).slice(1)], ...s.slice(1)])).join('');
  const ende = segmentKodieren([['HNHBS', String(segs.length + 2), '1'], String(nr)]);
  const k = (g: number) => segmentKodieren([['HNHBK', '1', '3'], String(g).padStart(12, '0'), '300', dialogId, String(nr)]);
  return k(k(0).length + innen.length + ende.length) + innen + ende;
};

const BPD: (Element | null)[][] = [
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

const CAMT = (n: number) => `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08"><BkToCstmrAcctRpt><Rpt>
<Acct><Id><IBAN>${IBAN}</IBAN></Id></Acct><Ntry><Amt Ccy="EUR">${n}.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2030-03-0${n}</Dt></BookgDt>
<AcctSvcrRef>R${n}</AcctSvcrRef></Ntry></Rpt></BkToCstmrAcctRpt></Document>`;

/** Bank, die eine Freigabe in der App verlangt (erst nach einer Statusabfrage erteilt), camt in zwei Seiten liefert und VoP prüft */
function testbank(o: { vop: 'RCVC' | 'RVNM' } = { vop: 'RCVC' }) {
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

const zugang = { url: 'https://bank.test/fints', blz: BLZ, benutzer: 'kunde', pin: '12345', produktId: 'TEST' };

test('Einrichten: Synchronisieren, Verfahren wählen, Anmeldung mit App-Freigabe (eine Statusabfrage ausstehend)', async () => {
  const bank = testbank();
  const zustand: Zustand = { systemId: '0', parameter: leereParameter(), tanVerfahren: null, tanMedium: null };
  const d1 = new Dialog(zugang, zustand, bank.transport);
  assert.equal((await d1.oeffnen({ synchronisieren: true })).art, 'ok');
  await d1.schliessen();
  assert.equal(zustand.systemId, 'SYS-1');
  assert.deepEqual(zustand.parameter.erlaubt, ['946']);
  zustand.tanVerfahren = verfahrenWaehlen(zustand.parameter);
  assert.equal(zustand.tanVerfahren, '946');

  const d = new Dialog(zugang, zustand, bank.transport);
  const s = await d.oeffnen();
  assert.equal(s.art, 'tan');
  if (s.art !== 'tan') return;
  assert.equal(s.tan.decoupled, true);
  assert.match(s.tan.text, /SecureGo/);
  const s2 = await d.tanSenden(s.tan, null);
  assert.equal(s2.art, 'tan');           // noch nicht freigegeben
  const s3 = await d.tanSenden(s.tan, null);
  assert.equal(s3.art, 'ok');
  assert.deepEqual(bank.log[2].typen, ['HNSHK', 'HKIDN', 'HKVVB', 'HKTAN', 'HNSHA']);
  assert.equal(zustand.parameter.konten[0].iban, IBAN);
  assert.deepEqual(zustand.parameter.konten[0].auftraege, ['HKCAZ', 'HKEKA', 'HKCCM']);

  // Umsätze über zwei Seiten (Aufsetzpunkt 3040)
  const u = await umsaetzeHolen(d, IBAN, '2030-03-01', '2030-03-31');
  assert.equal(u.art, 'ok');
  if (u.art === 'ok') {
    assert.equal(u.format, 'CAMT');
    assert.equal(u.dateien.length, 2);
    assert.match(u.dateien[1], /R2/);
  }
  const hkcaz = bank.log.filter((l) => l.typen.includes('HKCAZ'));
  assert.equal(hkcaz.length, 2);
  assert.ok(hkcaz.every((l) => l.typen.includes('HKTAN')));   // HKCAZ ist TAN-pflichtig laut HIPINS

  // PDF-Auszug
  const e = await d.senden([auszugAuftrag(zustand.parameter, zustand.parameter.konten[0], null)], 'HKEKA');
  assert.equal(e.art, 'ok');
  const pdf = auszugAuswerten(e.antwort);
  assert.equal(pdf[0].pdf.toString('latin1'), '%PDF-1.4 test');
  assert.equal(pdf[0].von, '2030-01-01');
  assert.equal(pdf[0].nummer, 1);
  await d.schliessen();
});

const PAIN = (bloecke: { datum: string; e2e: string[] }[]) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09"><CstmrCdtTrfInitn><GrpHdr><MsgId>TCO-ZL-7</MsgId><NbOfTxs>${bloecke.reduce((s, b) => s + b.e2e.length, 0)}</NbOfTxs><CtrlSum>${(bloecke.reduce((s, b) => s + b.e2e.length, 0) * 10).toFixed(2)}</CtrlSum></GrpHdr>
${bloecke.map((b) => `<PmtInf><ReqdExctnDt><Dt>${b.datum}</Dt></ReqdExctnDt><DbtrAcct><Id><IBAN>${IBAN}</IBAN></Id></DbtrAcct><DbtrAgt><FinInstnId><BICFI>GENODEF1XXX</BICFI></FinInstnId></DbtrAgt>
${b.e2e.map((e) => `<CdtTrfTxInf><PmtId><EndToEndId>${e}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">10.00</InstdAmt></Amt></CdtTrfTxInf>`).join('')}</PmtInf>`).join('\n')}
</CstmrCdtTrfInitn></Document>`;

test('pain-Datei: Kopf lesen und je Zahlungsblock aufteilen (Anzahl, Summe, Nachrichten-ID)', () => {
  const x = PAIN([{ datum: '2030-03-02', e2e: ['E1', 'E2'] }, { datum: '2030-03-05', e2e: ['E3'] }]);
  const k = painKopf(x);
  assert.equal(k.descriptor, 'urn:iso:std:iso:20022:tech:xsd:pain.001.001.09');
  assert.equal(k.summe, 30);
  assert.equal(k.zahlungsbloecke, 2);
  assert.equal(k.bic, 'GENODEF1XXX');
  const t = painAufteilen(x);
  assert.equal(t.length, 2);
  assert.equal(painKopf(t[0]).summe, 20);
  assert.equal(painKopf(t[0]).anzahl, 2);
  assert.equal(painKopf(t[1]).summe, 10);
  assert.match(t[1], /<MsgId>TCO-ZL-7-2<\/MsgId>/);
  assert.equal(painAufteilen(PAIN([{ datum: '2030-03-02', e2e: ['E1'] }])).length, 1);
});

async function angemeldet(bank: ReturnType<typeof testbank>) {
  const zustand: Zustand = { systemId: 'SYS-1', parameter: parameterLesen(dekodieren(BPD.map((s) => segmentKodieren([[(s[0] as string[])[0], '9', (s[0] as string[])[1]], ...s.slice(1)])).join(''))), tanVerfahren: '946', tanMedium: null };
  const d = new Dialog(zugang, zustand, bank.transport);
  const s = await d.oeffnen();
  if (s.art === 'tan') { await d.tanSenden(s.tan, null); await d.tanSenden(s.tan, null); }
  return d;
}

test('Sammelüberweisung: HKVPP vor HKCCM, Name stimmt → TAN mit HKVPA', async () => {
  const bank = testbank({ vop: 'RCVC' });
  const d = await angemeldet(bank);
  const p = d.zustand.parameter;
  const a = sammelAuftrag(p, 'UEBERWEISUNG', PAIN([{ datum: '2030-03-02', e2e: ['E1'] }]));
  assert.equal(a.typ, 'HKCCM');
  assert.deepEqual(a.daten[1], ['10,00', 'EUR']);
  const s = await d.senden([vopAuftrag(p, 'HKCCM')!, a], 'HKCCM');
  assert.deepEqual(bank.log.at(-1)!.typen, ['HNSHK', 'HKVPP', 'HKCCM', 'HKTAN', 'HNSHA']);
  const v = vopAuswerten(s.antwort)!;
  assert.equal(v.bestaetigen, false);
  assert.equal(v.posten[0].ergebnis, 'RCVC');
  assert.equal(s.art, 'tan');
  if (s.art !== 'tan') return;
  const f = await d.tanSenden({ ...s.tan, decoupled: false }, '123456', [vopAusfuehren(v.vopId!)]);
  assert.equal(f.art, 'ok');
  assert.deepEqual(bank.log.at(-1)!.typen, ['HNSHK', 'HKVPA', 'HKTAN', 'HNSHA']);
  assert.deepEqual(bank.log.at(-1)!.tan, ['12345', '123456']);
});

test('Sammelüberweisung: Name stimmt nicht → Bestätigung nötig, dann HKVPA mit Auftrag', async () => {
  const bank = testbank({ vop: 'RVNM' });
  const d = await angemeldet(bank);
  const p = d.zustand.parameter;
  const a = sammelAuftrag(p, 'UEBERWEISUNG', PAIN([{ datum: '2030-03-02', e2e: ['E1'] }]));
  const s = await d.senden([vopAuftrag(p, 'HKCCM')!, a], 'HKCCM');
  assert.equal(s.art, 'ok');
  const v = vopAuswerten(s.antwort)!;
  assert.equal(v.bestaetigen, true);
  assert.equal(v.posten[0].name, 'Trainer A');
  assert.equal(v.posten[0].ergebnis, 'RVNM');
  const s2 = await d.senden([vopAusfuehren(v.vopId!), a], 'HKCCM');
  assert.equal(s2.art, 'tan');
});

test('Sammelauftrag: Konto nicht im Zugang wird abgelehnt', () => {
  const p = parameterLesen(dekodieren(BPD.map((s) => segmentKodieren([[(s[0] as string[])[0], '9', (s[0] as string[])[1]], ...s.slice(1)])).join('')));
  assert.throws(() => sammelAuftrag(p, 'UEBERWEISUNG', PAIN([{ datum: '2030-03-02', e2e: ['E1'] }]).replace(IBAN, 'DE02100100109307118603')), /gehört nicht zu diesem Bankzugang/);
  assert.throws(() => sammelAuftrag(p, 'LASTSCHRIFT', PAIN([{ datum: '2030-03-02', e2e: ['E1'] }])), /keine SEPA-Sammellastschrift/);
});

