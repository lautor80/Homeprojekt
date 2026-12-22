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
  type Zustand,
} from '../src/lib/fints/index.js';

import { BPD, IBAN, testbank, zugang } from './fints-testbank.js';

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

