/**
 * Bankanbindung über FinTS (docs/tco/bankabruf.md): Bankzugang einrichten, Umsätze und PDF-Kontoauszüge abrufen,
 * SEPA-Sammelaufträge (Zahlungslauf, Sollstellung, Hallen-Lastschrift) an die Bank senden.
 *
 * Zugangsdaten stehen in core.verbindungen („tco.bank1“, „tco.bank2“ – Administration → Schnittstellen → Bank (FinTS)),
 * die PIN nur verschlüsselt und nur, wenn sie dort eingetragen ist; sonst fragt das Portal bei jedem Vorgang danach.
 * Der Stand der Bank (Kundensystem-ID, Parameter, TAN-Verfahren) steht in tco.bank_zugang.
 *
 * Ein „Vorgang“ ist ein Dialog mit der Bank, der unterwegs nach PIN, TAN/Freigabe oder der Bestätigung der
 * Empfängerüberprüfung fragen kann: Der Server hält ihn im Speicher (höchstens fünf Minuten ohne Antwort), die Oberfläche
 * zeigt die Frage und schickt die Antwort. Der Job ruft dieselben Funktionen ohne Rückfragen auf – braucht die Bank dann
 * eine TAN, bricht er mit Hinweis ab.
 */
import { createHash, randomUUID } from 'node:crypto';
import { BusinessError } from '../../../../server/src/errors.js';
import { verbindungLesen, type Verbindung } from '../../../../server/src/lib/verbindungen.js';
import {
  antwortLesen, auszugAuftrag, auszugAuswerten, fehlerText, hatCode, nachrichtBauen, parameterLesen, Dialog, FintsFehler, httpsTransport, kannAuszuege, leereParameter, meldungenText, painAufteilen, painKopf,
  saldoAuftrag, saldoAuswerten, sammelAuftrag, tanMedienAuftrag, tanMedienAuswerten, umsaetzeAuswerten, umsaetzeHolen, aufsetzpunkt, verfahrenWaehlen, version, vopAuftrag,
  vopAusfuehren, vopAuswerten, VOP_TEXT, type Antwort as BankAntwort, type Auftrag, type BankKonto, type Bankparameter, type SammelArt,
  type Schritt, type TanAnfrage, type Transport, type VopPosten, type Zugang, type Zustand,
} from '../../../../server/src/lib/fints/index.js';
import { camtLesen, mt940Lesen, zusammenfuehren, type Kontoauszug, type KontoUmsatz } from '../../../../server/src/lib/kontoauszug.js';
import { kontextAblegen } from '../../../../server/src/lib/paperless-mapping.js';
import { addTage, dat, heute } from '../format.js';
import { K } from '../paperless-kontexte.js';
import { liste, paperless, plAktiv, vereinLesen, type Db } from '../verein.js';
import { sapErledigt } from './belege.js';
import { auszugUebernehmen, type GeleseneDatei } from './bank.js';
import { BANK_TEXT, BANK_VERBINDUNGEN, bankEingerichtet, bankEinstellungen } from './bank-einstellungen.js';

export { BANK_TEXT, BANK_VERBINDUNGEN, bankEingerichtet, bankEinstellungen };

// ---------------------------------------------------------------- Bankzugänge (core.verbindungen)

function zugangAus(v: Verbindung, pin: string): Zugang {
  const e = bankEinstellungen(v);
  return { url: v.url.trim(), blz: e.blz, benutzer: e.benutzer, kundenId: e.kunden_id || null, pin, produktId: e.produkt_id, produktVersion: '1.0' };
}

/** Transport zur Bank – in Tests durch eine Testbank ersetzt */
let transport: Transport = httpsTransport;
export const bankTransportSetzen = (t: Transport | null) => { transport = t ?? httpsTransport; };

/**
 * Verbindungstest (Administration → Schnittstellen): anonymer Dialog ohne PIN – zeigt, ob die Adresse stimmt, die Bank die
 * Produkt-ID annimmt und welche TAN-Verfahren sie anbietet. Die Anmeldung selbst prüft „Einrichten“ im Bankimport.
 */
export async function bankPruefen(v: Verbindung): Promise<string> {
  const e = bankEinstellungen(v);
  if (!v.url.trim() || !e.blz || !e.produkt_id) throw new BusinessError('Bitte Adresse, Bankleitzahl und Produkt-ID eintragen.');
  const roh = await transport(v.url.trim(), nachrichtBauen({
    dialogId: '0', nachrichtNr: 1, sicherung: null,
    auftraege: [
      { typ: 'HKIDN', version: 2, daten: [['280', e.blz], '9999999999', '0', '0'] },
      { typ: 'HKVVB', version: 3, daten: ['0', '0', '0', e.produkt_id, '1.0'] },
    ],
  }));
  const a = antwortLesen(roh);
  if (hatCode(a, '9078')) throw new BusinessError(`Die Bank nimmt die Produkt-ID nicht an (noch nicht freigeschaltet oder falsch): ${fehlerText(a)}`);
  const f = fehlerText(a);
  const p = parameterLesen(a.segmente);
  if (f && !p.bankName) throw new BusinessError(`Die Bank antwortet mit Fehler: ${f}`);
  if (a.dialogId && a.dialogId !== '0') {
    try { await transport(v.url.trim(), nachrichtBauen({ dialogId: a.dialogId, nachrichtNr: 2, sicherung: null, auftraege: [{ typ: 'HKEND', version: 1, daten: [a.dialogId] }] })); } catch { /* egal */ }
  }
  const verfahren = p.tanVerfahren.filter((x) => x.code !== '999').map((x) => x.name).join(', ');
  return `Bank erreicht: ${p.bankName || e.blz}. Produkt-ID angenommen.${verfahren ? ` TAN-Verfahren: ${verfahren}.` : ''} `
    + (v.geheimnis ? 'PIN ist gespeichert.' : 'Keine PIN gespeichert – das Portal fragt bei jedem Abruf danach.')
    + ' Anmelden und Konten übernehmen: FI-Belege → Bankimport → Bankzugang → Einrichten.';
}

// ---------------------------------------------------------------- Stand je Zugang (tco.bank_zugang)

interface ZugangZeile {
  system_id: string; parameter: Partial<Bankparameter>; tan_verfahren: string | null; tan_medium: string | null;
  eingerichtet_am: string | null; sca_am: string | null; letzter_abruf: string | null; letzter_fehler: string | null;
}

async function zeileLesen(db: Db, id: string): Promise<ZugangZeile | null> {
  const [r] = await db`select system_id, parameter, tan_verfahren, tan_medium, eingerichtet_am::text, sca_am::text, letzter_abruf::text, letzter_fehler
                         from tco.bank_zugang where verbindung = ${id}`;
  return (r as unknown as ZugangZeile) ?? null;
}

export async function zustandLesen(db: Db, id: string): Promise<Zustand> {
  const r = await zeileLesen(db, id);
  return {
    systemId: r?.system_id || '0', parameter: { ...leereParameter(), ...(r?.parameter ?? {}) },
    tanVerfahren: r?.tan_verfahren ?? null, tanMedium: r?.tan_medium ?? null,
  };
}

async function zustandSpeichern(db: Db, id: string, z: Zustand, benutzer: string, o: { sca?: boolean; eingerichtet?: boolean } = {}) {
  await db`insert into tco.bank_zugang (verbindung, system_id, parameter, tan_verfahren, tan_medium, eingerichtet_am, sca_am, geaendert_von, geaendert_am)
           values (${id}, ${z.systemId}, ${db.json(z.parameter as never)}, ${z.tanVerfahren}, ${z.tanMedium},
                   ${o.eingerichtet ? new Date() : null}, ${o.sca ? new Date() : null}, ${benutzer}, now())
           on conflict (verbindung) do update set system_id = excluded.system_id, parameter = excluded.parameter,
             tan_verfahren = excluded.tan_verfahren, tan_medium = excluded.tan_medium,
             eingerichtet_am = coalesce(excluded.eingerichtet_am, tco.bank_zugang.eingerichtet_am),
             sca_am = coalesce(excluded.sca_am, tco.bank_zugang.sca_am), geaendert_von = excluded.geaendert_von, geaendert_am = now()`;
}

async function abrufVermerken(db: Db, id: string, fehler: string | null) {
  await db`insert into tco.bank_zugang (verbindung, letzter_abruf, letzter_fehler) values (${id}, ${fehler ? null : new Date()}, ${fehler})
           on conflict (verbindung) do update set letzter_fehler = excluded.letzter_fehler,
             letzter_abruf = coalesce(excluded.letzter_abruf, tco.bank_zugang.letzter_abruf)`;
}

/** TAN-Verfahren und -Medium wählen (Bankimport → Bankzugang) */
export async function verfahrenSpeichern(db: Db, id: string, tanVerfahren: string | null, tanMedium: string | null, benutzer: string) {
  const z = await zustandLesen(db, id);
  if (tanVerfahren && z.parameter.tanVerfahren.length && !z.parameter.tanVerfahren.some((v) => v.code === tanVerfahren)) {
    throw new BusinessError('Dieses TAN-Verfahren bietet die Bank nicht an.');
  }
  z.tanVerfahren = tanVerfahren || verfahrenWaehlen(z.parameter);
  z.tanMedium = tanMedium?.trim() || null;
  await zustandSpeichern(db, id, z, benutzer);
}

// ---------------------------------------------------------------- Übersicht für die Oberfläche

export interface BankKontoInfo { iban: string; inhaber: string; produkt: string; fiKonto: string | null; umsaetze: boolean; auszuege: boolean; senden: string[] }
export interface ZugangInfo {
  id: string; text: string; eingerichtet: boolean; pinGespeichert: boolean; senden: boolean; bank: string | null;
  verfahren: { code: string; name: string; decoupled: boolean; mediumNoetig: boolean }[]; tanVerfahren: string | null; tanMedium: string | null;
  konten: BankKontoInfo[]; eingerichtetAm: string | null; scaAm: string | null; letzterAbruf: string | null; letzterFehler: string | null;
}

const kann = (k: BankKonto, typ: string) => !k.auftraege.length || k.auftraege.includes(typ);

export async function zugaengeLesen(db: Db): Promise<ZugangInfo[]> {
  const fi = new Map((await db`select konto, iban from tco.fibankiban`).map((r) => [r.iban as string, r.konto as string]));
  const out: ZugangInfo[] = [];
  for (const id of BANK_VERBINDUNGEN) {
    const v = await verbindungLesen(id);
    const z = await zeileLesen(db, id);
    const p: Bankparameter = { ...leereParameter(), ...(z?.parameter ?? {}) };
    const erlaubt = p.erlaubt.length ? p.tanVerfahren.filter((x) => p.erlaubt.includes(x.code)) : p.tanVerfahren;
    out.push({
      id, text: BANK_TEXT[id], eingerichtet: bankEingerichtet(v), pinGespeichert: !!v.geheimnis, senden: bankEinstellungen(v).senden,
      bank: p.bankName || null,
      verfahren: erlaubt.filter((x) => x.code !== '999').map((x) => ({ code: x.code, name: x.name, decoupled: x.decoupled, mediumNoetig: x.mediumNoetig })),
      tanVerfahren: z?.tan_verfahren ?? null, tanMedium: z?.tan_medium ?? null,
      konten: p.konten.filter((k) => k.iban).map((k) => ({
        iban: k.iban!, inhaber: k.inhaber, produkt: k.produkt, fiKonto: fi.get(k.iban!) ?? null,
        umsaetze: kann(k, 'HKCAZ') || kann(k, 'HKKAZ'), auszuege: kannAuszuege(p) && kann(k, 'HKEKA'),
        senden: [kann(k, 'HKCCM') && version(p, 'HKCCM', [1]) ? 'UEBERWEISUNG' : '', kann(k, 'HKDME') && version(p, 'HKDME', [2, 1]) ? 'LASTSCHRIFT' : ''].filter(Boolean),
      })),
      eingerichtetAm: z?.eingerichtet_am ?? null, scaAm: z?.sca_am ?? null, letzterAbruf: z?.letzter_abruf ?? null, letzterFehler: z?.letzter_fehler ?? null,
    });
  }
  return out;
}

// ---------------------------------------------------------------- Vorgänge mit Rückfragen

export type Frage =
  | { art: 'pin'; text: string }
  | { art: 'medium'; text: string; optionen: string[] }
  | { art: 'tan'; text: string; decoupled: boolean; bild: string | null; hhd: string | null; verfahren: string; warten: number; titel: string }
  | { art: 'vop'; text: string; posten: (VopPosten & { ergebnisText: string })[]; hinweis: string | null; titel: string };

export interface BankAntwortEingabe { pin?: string | null; medium?: string | null; tan?: string | null; bestaetigt?: boolean; abbrechen?: boolean }
export interface Ergebnis { text: string; hinweise: string[] }
export type Stand = { id: string; fertig: false; frage: Frage } | { id: string; fertig: true; ergebnis: Ergebnis };

export interface Kontext {
  /** null = ohne Rückfragen (Job): braucht die Bank eine TAN, bricht der Vorgang ab */
  fragen: ((f: Frage) => Promise<BankAntwortEingabe>) | null;
  benutzer: string;
}

class Abbruch extends BusinessError {
  constructor(text = 'Abgebrochen – an die Bank wurde nichts weiter gesendet.') { super(text); }
}

const TTL = 5 * 60_000;

class Vorgang {
  id = randomUUID();
  bis = Date.now() + TTL;
  fertig = false;
  private offen: { ok: (a: BankAntwortEingabe) => void; nein: (e: Error) => void } | null = null;
  private hoerer: ((x: Stand | Error) => void) | null = null;
  private puffer: Stand | Error | null = null;

  constructor(public benutzer: string, lauf: (ctx: Kontext) => Promise<Ergebnis>) {
    const ctx: Kontext = {
      benutzer,
      fragen: (frage) => new Promise((ok, nein) => {
        this.offen = { ok, nein };
        this.ausgeben({ id: this.id, fertig: false, frage });
      }),
    };
    lauf(ctx).then((ergebnis) => this.ausgeben({ id: this.id, fertig: true, ergebnis }), (e: Error) => this.ausgeben(e));
  }

  private ausgeben(x: Stand | Error) {
    if (!(x instanceof Error) && !x.fertig) this.bis = Date.now() + TTL;
    else this.fertig = true;
    if (this.hoerer) { const h = this.hoerer; this.hoerer = null; h(x); } else this.puffer = x;
  }

  /** nächste Frage oder Ergebnis abwarten */
  naechster(): Promise<Stand> {
    return new Promise<Stand | Error>((ok) => {
      if (this.puffer) { const p = this.puffer; this.puffer = null; ok(p); } else this.hoerer = ok;
    }).then((x) => { if (x instanceof Error) throw x; return x; });
  }

  antworten(a: BankAntwortEingabe): Promise<Stand> {
    if (!this.offen) throw new BusinessError('Zu diesem Vorgang ist keine Frage offen.');
    const o = this.offen;
    this.offen = null;
    if (a.abbrechen) o.nein(new Abbruch()); else o.ok(a);
    return this.naechster();
  }

  verwerfen() { if (this.offen) { const o = this.offen; this.offen = null; o.nein(new Abbruch('Abgebrochen – fünf Minuten ohne Antwort.')); } }
}

const vorgaenge = new Map<string, Vorgang>();

function aufraeumen() {
  const jetzt = Date.now();
  for (const [id, v] of vorgaenge) if (v.fertig || v.bis < jetzt) { v.verwerfen(); vorgaenge.delete(id); }
}

function fehlerAlsText(e: unknown): Error {
  if (e instanceof BusinessError) return e;
  if (e instanceof FintsFehler) return new BusinessError(e.message);
  const m = (e as Error)?.message ?? String(e);
  return new BusinessError(/fetch failed|ECONN|ENOTFOUND|timeout|aborted/i.test(m) ? `Die Bank ist nicht erreichbar (${m}). Adresse unter Administration → Schnittstellen → Bank (FinTS) prüfen.` : m);
}

async function ergebnisAbholen(v: Vorgang, p: Promise<Stand>): Promise<Stand> {
  try {
    const st = await p;
    if (st.fertig) vorgaenge.delete(v.id);
    return st;
  } catch (e) {
    vorgaenge.delete(v.id);
    throw fehlerAlsText(e);
  }
}

/** Vorgang starten – liefert die erste Frage oder gleich das Ergebnis */
export function vorgangStarten(benutzer: string, lauf: (ctx: Kontext) => Promise<Ergebnis>): Promise<Stand> {
  aufraeumen();
  const v = new Vorgang(benutzer, lauf);
  vorgaenge.set(v.id, v);
  return ergebnisAbholen(v, v.naechster());
}

/** Antwort auf die offene Frage (TAN, PIN, Bestätigung oder Abbrechen) */
export function vorgangAntworten(id: string, benutzer: string, a: BankAntwortEingabe): Promise<Stand> {
  aufraeumen();
  const v = vorgaenge.get(id);
  if (!v || v.benutzer !== benutzer) throw new BusinessError('Der Vorgang ist abgelaufen (fünf Minuten ohne Antwort) – bitte neu starten.', 404);
  return ergebnisAbholen(v, v.antworten(a));
}

// ---------------------------------------------------------------- Bausteine: Anmelden, Freigabe

const OHNE_RUECKFRAGE = 'Die Bank verlangt eine Freigabe (TAN). Bitte einmal im Bankimport „Von der Bank abrufen“ wählen und freigeben – '
  + 'danach läuft der automatische Abruf wieder ohne Rückfrage (die Bank fragt die Freigabe etwa alle 90 bis 180 Tage erneut ab).';

/** TAN-Anfragen beantworten lassen, bis die Bank fertig ist */
async function freigeben(ctx: Kontext, d: Dialog, s: Schritt, titel: string, vorher: Auftrag[] = []): Promise<BankAntwort> {
  let mit = vorher;
  while (s.art === 'tan') {
    if (!ctx.fragen) throw new BusinessError(OHNE_RUECKFRAGE);
    const t: TanAnfrage = s.tan;
    const vf = d.verfahren;
    const a = await ctx.fragen({
      art: 'tan', titel, text: t.text, decoupled: t.decoupled, bild: t.bild, hhd: t.hhd, verfahren: t.verfahren,
      warten: Math.min(Math.max(vf?.folgeWarten ?? 3, 2), 10),
    });
    const tan = a.tan?.trim() || null;
    if (!t.decoupled && !tan) continue;
    s = await d.tanSenden(t, tan, mit);
    mit = [];
  }
  return s.antwort;
}

/** PIN: gespeichert oder erfragt */
async function pinHolen(ctx: Kontext, v: Verbindung): Promise<string> {
  if (v.geheimnis) return v.geheimnis;
  if (!ctx.fragen) throw new BusinessError(`Für ${BANK_TEXT[v.id]} ist keine PIN gespeichert – der automatische Abruf braucht sie (Administration → Schnittstellen → Bank (FinTS)).`);
  const a = await ctx.fragen({ art: 'pin', text: `PIN für ${BANK_TEXT[v.id]} (Anmeldename ${bankEinstellungen(v).benutzer}) – sie wird nicht gespeichert.` });
  if (!a.pin?.trim()) throw new Abbruch();
  return a.pin.trim();
}

/**
 * Am Bankzugang anmelden. Ohne Kundensystem-ID (erstes Mal oder `neu`) zuerst synchronisieren und ein TAN-Verfahren
 * wählen; dann den Dialog mit starker Kundenauthentifizierung eröffnen (die Bank fragt die Freigabe nur ab und zu).
 */
async function anmelden(ctx: Kontext, db: Db, id: string, o: { neu?: boolean } = {}): Promise<{ d: Dialog; v: Verbindung }> {
  const v = await verbindungLesen(id);
  if (!bankEingerichtet(v)) {
    throw new BusinessError(`${BANK_TEXT[id]} ist nicht eingerichtet: Adresse, Bankleitzahl, Anmeldename und Produkt-ID unter Administration → Schnittstellen → Bank (FinTS) eintragen.`);
  }
  const zugang = zugangAus(v, await pinHolen(ctx, v));
  const z = await zustandLesen(db, id);
  let medien: string[] = [];
  if (o.neu || z.systemId === '0' || !z.tanVerfahren) {
    const sync: Zustand = { ...z, systemId: '0', tanVerfahren: null };
    const d0 = new Dialog(zugang, sync, transport);
    const s0 = await d0.oeffnen({ synchronisieren: true });
    await freigeben(ctx, d0, s0, 'Bankzugang einrichten');
    z.systemId = sync.systemId;
    z.parameter = sync.parameter;
    z.tanVerfahren = verfahrenWaehlen(z.parameter, z.tanVerfahren);
    // TAN-Medien (z. B. Gerät in SecureGo plus) gleich mit abfragen, wenn das Verfahren den Namen verlangt
    const tab = z.parameter.tanVerfahren.find((x) => x.code === z.tanVerfahren)?.mediumNoetig ? tanMedienAuftrag(z.parameter) : null;
    if (tab) {
      try { const st = await d0.senden([tab]); if (st.art === 'ok') medien = tanMedienAuswerten(st.antwort); } catch { /* dann fragen */ }
    }
    await d0.schliessen();
    if (!z.tanVerfahren) throw new BusinessError('Die Bank bietet für diesen Zugang kein TAN-Verfahren an, das das Portal nutzen kann.');
    if (z.tanMedium && medien.length && !medien.includes(z.tanMedium)) z.tanMedium = null;
    await zustandSpeichern(db, id, z, ctx.benutzer, { eingerichtet: true });
  }
  const vf = z.parameter.tanVerfahren.find((x) => x.code === z.tanVerfahren);
  if (vf?.mediumNoetig && !z.tanMedium) {
    if (medien.length === 1) z.tanMedium = medien[0];
    else if (ctx.fragen) {
      const a = await ctx.fragen({
        art: 'medium', optionen: medien,
        text: `Die Bank verlangt für „${vf.name}“ den Namen des TAN-Mediums – bei SecureGo plus der Name des Geräts, wie er im Online-Banking unter Sicherheit bzw. in der App steht.`,
      });
      if (!a.medium?.trim()) throw new Abbruch();
      z.tanMedium = a.medium.trim();
    } else {
      throw new BusinessError(`Die Bank verlangt für „${vf.name}“ den Namen des TAN-Mediums. Bitte im Bankimport unter „Bankzugang“ eintragen.`);
    }
    await zustandSpeichern(db, id, z, ctx.benutzer);
  }
  const d = new Dialog(zugang, z, transport);
  const s = await d.oeffnen();
  await freigeben(ctx, d, s, 'Anmeldung bei der Bank');
  await zustandSpeichern(db, id, z, ctx.benutzer, { sca: s.art === 'tan' });
  return { d, v };
}

// ---------------------------------------------------------------- Einrichten

/** Synchronisieren, TAN-Verfahren wählen, einmal anmelden – danach kennt das Portal Konten und Verfahren */
export async function einrichten(ctx: Kontext, db: Db, id: string): Promise<Ergebnis> {
  const { d } = await anmelden(ctx, db, id, { neu: true });
  await d.schliessen();
  const p = d.zustand.parameter;
  const info = (await zugaengeLesen(db)).find((x) => x.id === id)!;
  const vf = p.tanVerfahren.find((x) => x.code === d.zustand.tanVerfahren);
  const hinweise = info.konten.filter((k) => !k.fiKonto).map((k) => `Konto ${k.iban} (${k.produkt || k.inhaber}) ist noch keinem FI-Konto zugeordnet – das geschieht beim ersten Buchen im Bankimport.`);
  return {
    text: `${BANK_TEXT[id]} eingerichtet: ${p.bankName || 'Bank'}, TAN-Verfahren „${vf?.name ?? d.zustand.tanVerfahren}“, ${info.konten.length} Konto/Konten.`,
    hinweise,
  };
}

// ---------------------------------------------------------------- Umsätze und Kontoauszüge abrufen

/** Dublettenschlüssel: Bankreferenz, sonst Datum/Betrag/Name/Zweck mit laufender Nummer gleicher Umsätze im Abruf */
export function umsatzSchluessel(umsaetze: KontoUmsatz[]): string[] {
  const gezaehlt = new Map<string, number>();
  return umsaetze.map((u) => {
    if (u.bankRef) return `R|${u.bankRef}|${u.datum}|${u.betrag.toFixed(2)}`;
    const roh = `${u.datum}|${u.betrag.toFixed(2)}|${u.name}|${u.zweck}`;
    const n = (gezaehlt.get(roh) ?? 0) + 1;
    gezaehlt.set(roh, n);
    return `I|${createHash('sha256').update(roh).digest('hex').slice(0, 32)}|${n}`;
  });
}

/** abgerufene Umsätze speichern – bekannte (gleicher Schlüssel) bleiben unverändert; liefert die Anzahl neuer */
export async function umsaetzeSpeichern(db: Db, iban: string, a: Kontoauszug): Promise<number> {
  const keys = umsatzSchluessel(a.umsaetze);
  let neu = 0;
  for (const [i, u] of a.umsaetze.entries()) {
    const r = await db`insert into tco.bank_umsatz (iban, datum, valuta, betrag, name, partner_iban, zweck, buchungstext, bank_ref, schluessel, format)
                       values (${iban}, ${u.datum}, ${u.valuta}, ${u.betrag}, ${u.name}, ${u.iban}, ${u.zweck}, ${u.buchungstext}, ${u.bankRef}, ${keys[i]}, ${a.format})
                       on conflict (iban, schluessel) do nothing returning id`;
    neu += r.length;
  }
  if (a.endsaldo !== null && a.endsaldoDatum) {
    await db`insert into tco.bank_saldo (iban, betrag, datum) values (${iban}, ${a.endsaldo}, ${a.endsaldoDatum})
             on conflict (iban) do update set betrag = excluded.betrag, datum = excluded.datum, abgerufen_am = now()
             where tco.bank_saldo.datum <= excluded.datum`;
  }
  return neu;
}

function dateienLesen(format: 'CAMT' | 'MT940', dateien: string[]): Kontoauszug | null {
  if (!dateien.length) return null;
  const teile = format === 'CAMT' ? dateien.map((x) => camtLesen(Buffer.from(x, 'latin1').toString('utf8'))) : [mt940Lesen(dateien.join('\n'))];
  return zusammenfuehren(teile);
}

/** Umsätze eines Kontos im Zeitraum mit allen Seiten; fragt bei Bedarf nach der TAN */
async function kontoUmsaetze(ctx: Kontext, d: Dialog, iban: string, von: string, bis: string): Promise<Kontoauszug | null> {
  let start = { dateien: [] as string[], aufsetzpunkt: null as string | null };
  for (let runde = 0; runde < 20; runde++) {
    const r = await umsaetzeHolen(d, iban, von, bis, start);
    if (r.art === 'ok') return dateienLesen(r.format, r.dateien);
    const a = await freigeben(ctx, d, r.schritt, `Umsätze ${iban}`);
    const teil = umsaetzeAuswerten(a);
    const ap = aufsetzpunkt(a);
    if (!ap) return dateienLesen(teil.format, [...r.dateien, ...teil.dateien]);
    start = { dateien: [...r.dateien, ...teil.dateien], aufsetzpunkt: ap };
  }
  throw new BusinessError('Die Bank liefert die Umsätze in zu vielen Teilen.');
}

/** neue PDF-Kontoauszüge holen und in Paperless ablegen (höchstens 24 je Abruf) */
async function pdfAuszuege(ctx: Kontext, db: Db, d: Dialog, k: BankKonto): Promise<number> {
  const v = await vereinLesen();
  if (!plAktiv(v)) return 0;
  let abgelegt = 0;
  const gesehen = new Set<string>();
  for (let i = 0; i < 24; i++) {
    const s = await d.senden([auszugAuftrag(d.zustand.parameter, k, null)], 'HKEKA');
    const a = await freigeben(ctx, d, s, `Kontoauszug ${k.iban}`);
    const auszuege = auszugAuswerten(a);
    if (!auszuege.length) break;
    let neue = 0;
    for (const x of auszuege) {
      const sha = createHash('sha256').update(x.pdf).digest('hex');
      if (gesehen.has(sha)) continue;
      gesehen.add(sha);
      const [da] = await db`select id from tco.bank_auszug where iban = ${k.iban} and sha256 = ${sha}`;
      if (da) continue;
      neue++;
      const datei = `Kontoauszug_${k.iban}_${x.jahr ?? ''}_${String(x.nummer ?? '').padStart(3, '0')}.pdf`.replace(/_+/g, '_');
      const werte = {
        iban: k.iban, konto: k.produkt || k.inhaber, nummer: x.nummer ?? '', jahr: x.jahr ?? '', von: x.von ?? '', bis: x.bis ?? x.von ?? heute(),
        fi_belegpfad: liste(v.fi_beleg_pfad)[0] ?? '',
        heute: heute(), benutzer: ctx.benutzer,
      };
      const r = await kontextAblegen(paperless(v), K.fiKontoauszug, 'tco', werte, x.pdf, datei, { benutzer: ctx.benutzer, ueberschreiben: sapErledigt(v) });
      await db`insert into tco.bank_auszug (iban, jahr, nummer, von, bis, doc_id, datei, sha256)
               values (${k.iban}, ${x.jahr}, ${x.nummer}, ${x.von}, ${x.bis}, ${r.id}, ${datei}, ${sha}) on conflict do nothing`;
      abgelegt++;
    }
    if (!neue) break;
  }
  return abgelegt;
}

/**
 * Umsätze (und, wenn die Bank sie anbietet, PDF-Kontoauszüge) aller Konten des Zugangs abrufen. Zeitraum: ab dem letzten
 * gespeicherten Umsatz mit fünf Tagen Überlappung, beim ersten Mal die letzten 90 Tage (bzw. so weit die Bank zurückreicht).
 */
export async function abrufen(ctx: Kontext, db: Db, id: string, o: { ibans?: string[]; auszuege?: boolean } = {}): Promise<Ergebnis> {
  let d: Dialog | null = null;
  try {
    ({ d } = await anmelden(ctx, db, id));
    const p = d.zustand.parameter;
    const konten = p.konten.filter((k) => k.iban && (kann(k, 'HKCAZ') || kann(k, 'HKKAZ')) && (!o.ibans?.length || o.ibans.includes(k.iban)));
    if (!konten.length) throw new BusinessError('Für diesen Zugang meldet die Bank kein Konto, dessen Umsätze abgerufen werden können.');
    const teile: string[] = [];
    const hinweise: string[] = [];
    const bis = heute();
    for (const k of konten) {
      const [l] = await db`select max(datum)::text as datum from tco.bank_umsatz where iban = ${k.iban}`;
      const maxTage = Math.min(p.camtMaxTage ?? 90, 365) || 90;
      const grenze = addTage(bis, -Math.min(maxTage, 90));
      const von = l?.datum ? (addTage(l.datum as string, -5) > grenze ? addTage(l.datum as string, -5) : grenze) : grenze;
      const a = await kontoUmsaetze(ctx, d, k.iban!, von, bis);
      let neu = 0;
      if (a) {
        neu = await umsaetzeSpeichern(db, k.iban!, a);
        if (a.vorgemerkt) hinweise.push(`${k.iban}: ${a.vorgemerkt} vorgemerkte Umsätze sind noch nicht gebucht und wurden nicht übernommen.`);
      }
      // ohne Schlusssaldo in den Daten (MT940 ohne :62F:, leere Antwort): Saldo eigens abfragen
      if (!a?.endsaldoDatum && version(p, 'HKSAL', [7, 6, 5])) {
        try {
          const s = await d.senden([saldoAuftrag(p, k)], 'HKSAL');
          const sa = saldoAuswerten(await freigeben(ctx, d, s, `Saldo ${k.iban}`));
          if (sa) {
            await db`insert into tco.bank_saldo (iban, betrag, datum) values (${k.iban}, ${sa.betrag}, ${sa.datum})
                     on conflict (iban) do update set betrag = excluded.betrag, datum = excluded.datum, abgerufen_am = now()`;
          }
        } catch (e) { if (e instanceof Abbruch) throw e; hinweise.push(`${k.iban}: Saldo nicht abrufbar (${(e as Error).message}).`); }
      }
      let pdf = 0;
      if (o.auszuege !== false && kannAuszuege(p) && kann(k, 'HKEKA')) {
        try { pdf = await pdfAuszuege(ctx, db, d, k); } catch (e) {
          if (e instanceof Abbruch) throw e;
          hinweise.push(`${k.iban}: PDF-Kontoauszüge nicht abrufbar (${(e as Error).message}).`);
        }
      }
      teile.push(`${k.iban}: ${a?.umsaetze.length ?? 0} Umsätze seit ${dat(von)}, davon ${neu} neu${pdf ? `, ${pdf} Kontoauszug/-auszüge nach Paperless` : ''}`);
    }
    await abrufVermerken(db, id, null);
    return { text: teile.join(' · '), hinweise };
  } catch (e) {
    if (!(e instanceof Abbruch)) await abrufVermerken(db, id, fehlerAlsText(e).message).catch(() => undefined);
    throw e;
  } finally {
    if (d) await d.schliessen();
  }
}

/** Job „Kontoumsätze abrufen“: alle eingerichteten Zugänge mit gespeicherter PIN, ohne Rückfragen */
export async function abrufJob(db: Db, log: (t: string) => void): Promise<string | null> {
  const ergebnisse: string[] = [];
  const fehler: string[] = [];
  for (const id of BANK_VERBINDUNGEN) {
    const v = await verbindungLesen(id);
    if (!bankEingerichtet(v)) continue;
    if (!v.geheimnis) { log(`${BANK_TEXT[id]}: keine PIN gespeichert – kein automatischer Abruf.`); continue; }
    try {
      const r = await abrufen({ fragen: null, benutzer: 'JOB' }, db, id);
      ergebnisse.push(`${BANK_TEXT[id]}: ${r.text}`);
      for (const h of r.hinweise) log(h);
    } catch (e) {
      fehler.push(`${BANK_TEXT[id]}: ${fehlerAlsText(e).message}`);
    }
  }
  if (fehler.length) throw new Error([...fehler, ...ergebnisse].join('\n'));
  return ergebnisse.length ? ergebnisse.join('\n') : null;
}

// ---------------------------------------------------------------- Eingang für den Bankimport

/** IBAN zum FI-Konto (tco.fibankiban), sonst die gewählte IBAN eines Bankkontos, das noch keinem FI-Konto gehört */
export async function eingangIban(db: Db, konto: string, iban: string | null): Promise<string> {
  const [k] = await db`select iban from tco.fibankiban where konto = ${konto}`;
  if (k) return k.iban as string;
  const frei = (await zugaengeLesen(db)).flatMap((z) => z.konten).filter((x) => !x.fiKonto).map((x) => x.iban);
  if (iban && frei.includes(iban)) return iban;
  throw new BusinessError(frei.length
    ? `Konto ${konto} ist noch keiner IBAN zugeordnet – bitte das Bankkonto wählen (${frei.join(', ')}).`
    : `Konto ${konto} ist noch keiner IBAN zugeordnet und der Bankzugang meldet kein freies Konto.`);
}

/** abgerufene Umsätze ab `von` wie eine eingelesene Datei (danach Abgleich wie beim Datei-Import) */
export async function eingangLesen(db: Db, iban: string, von: string): Promise<GeleseneDatei> {
  const rows = await db`select datum::text, valuta::text, betrag::float8, name, partner_iban, zweck, buchungstext, bank_ref, format
                          from tco.bank_umsatz where iban = ${iban} and datum >= ${von} order by datum, id`;
  if (!rows.length) throw new BusinessError(`Seit ${dat(von)} sind für ${iban} keine abgerufenen Umsätze gespeichert – bitte „Von der Bank abrufen“ wählen.`);
  const [sa] = await db`select betrag::float8, datum::text from tco.bank_saldo where iban = ${iban}`;
  const [st] = await db`select max(abgerufen_am)::text as am from tco.bank_umsatz where iban = ${iban}`;
  const bis = rows[rows.length - 1].datum as string;
  const auszug: Kontoauszug = {
    format: rows.every((r) => r.format === 'MT940') ? 'MT940' : 'CAMT', iban,
    info: `Abruf per FinTS (${iban}), zuletzt ${String(st?.am ?? '').slice(0, 16).replace('T', ' ')}`,
    umsaetze: rows.map((r) => ({
      datum: r.datum as string, valuta: r.valuta as string | null, name: r.name as string, iban: r.partner_iban as string | null, zweck: r.zweck as string,
      buchungstext: r.buchungstext as string, betrag: r.betrag as number, saldo: null, bankRef: r.bank_ref as string | null,
    })),
    // Schlusssaldo nur, wenn er zum jüngsten Umsatz passt (sonst stimmt die Differenz zur Bank nicht)
    endsaldo: sa && sa.datum >= bis ? (sa.betrag as number) : null, endsaldoDatum: sa?.datum ?? null, vorgemerkt: 0,
  };
  const d = auszugUebernehmen(auszug);
  if (sa && sa.datum < bis) d.hinweise.push(`Der Kontostand der Bank ist vom ${dat(sa.datum as string)} – älter als der jüngste Umsatz, daher ohne Differenz zur Bank.`);
  return d;
}

// ---------------------------------------------------------------- Aufträge an die Bank senden

export type AuftragQuelle = 'ZAHLUNGSLAUF' | 'SOLL';

export interface SendeDaten { quelle: AuftragQuelle; ref: string; art: SammelArt; xml: string; titel: string }

/** pain-Datei der Quelle lesen und prüfen, ob sie gesendet werden darf */
/** Laufnummer der Sollstellung zehnstellig wie in tco.soll_kopf (Oberfläche schickt sie ohne führende Nullen) */
const refNorm = (quelle: AuftragQuelle, ref: string) => (quelle === 'SOLL' && /^\d+$/.test(ref) ? ref.padStart(10, '0') : ref);

export async function sendeDatenLesen(db: Db, quelle: AuftragQuelle, roh: string): Promise<SendeDaten> {
  const ref = refNorm(quelle, roh);
  let xml: string | null = null;
  let titel: string;
  if (quelle === 'ZAHLUNGSLAUF') {
    const [l] = await db`select xml, status from tco.zahlungslaeufe where id = ${Number(ref) || 0}`;
    if (!l) throw new BusinessError('Zahlungslauf nicht gefunden.', 404);
    if (l.status !== 'EXPORTIERT') {
      throw new BusinessError(l.status === 'FREIGABE_OFFEN' || l.status === 'FREIGEGEBEN'
        ? 'Bitte zuerst die Überweisungsdatei erzeugen (nach der Freigabe).' : `Der Zahlungslauf hat den Status ${l.status} – senden geht nur mit erzeugter Datei.`);
    }
    xml = l.xml as string | null;
    titel = `Zahlungslauf ${ref}`;
  } else {
    const [k] = await db`select xml, status, typ, faellig::text as faellig from tco.soll_kopf where laufid = ${ref}`;
    if (!k) throw new BusinessError('Lauf nicht gefunden.', 404);
    if (k.status === 'S') throw new BusinessError('Der Lauf ist storniert.');
    // nur frisch erzeugte Läufe: Ein schon eingegangener oder verbuchter Lauf ging per Datei an die Bank – erneut senden hieße doppelt abbuchen
    if (k.status !== 'E') throw new BusinessError('Senden geht nur für einen Lauf mit Status „Datei erzeugt“ – dieser ist bereits eingegangen bzw. verbucht.');
    if (k.faellig && k.faellig < heute()) throw new BusinessError(`Die Fälligkeit ${dat(k.faellig as string)} liegt in der Vergangenheit – bitte einen neuen Lauf erzeugen.`);
    xml = k.xml as string | null;
    titel = `${k.typ === 'HALLE' ? 'Hallen-Lastschrift' : 'Sollstellung'} ${/^\d+$/.test(ref) ? Number(ref) : ref}`;
  }
  if (!xml) throw new BusinessError('Zu diesem Lauf ist keine SEPA-Datei gespeichert.');
  const [schon] = await db`select to_char(gesendet_am, 'DD.MM.YYYY HH24:MI') as am, gesendet_von from tco.bank_auftrag
                            where quelle = ${quelle} and quelle_ref = ${ref} and status = 'GESENDET' order by id limit 1`;
  if (schon) throw new BusinessError(`${titel} wurde bereits am ${schon.am} von ${schon.gesendet_von} an die Bank gesendet – ein zweites Mal geht nicht.`);
  return { quelle, ref, art: quelle === 'ZAHLUNGSLAUF' ? 'UEBERWEISUNG' : 'LASTSCHRIFT', xml, titel };
}

/** Bankzugang, zu dem das Auftraggeberkonto der Datei gehört und der Aufträge senden darf */
export async function zugangFuerIban(db: Db, iban: string | null): Promise<string> {
  if (!iban) throw new BusinessError('In der SEPA-Datei fehlt das Konto des Vereins.');
  const zs = await zugaengeLesen(db);
  const z = zs.find((x) => x.konten.some((k) => k.iban === iban));
  if (!z) throw new BusinessError(`Das Konto ${iban} gehört zu keinem eingerichteten Bankzugang (Bankimport → Bankzugang → Einrichten).`);
  if (!z.senden) throw new BusinessError(`Für ${z.text} ist das Senden von Aufträgen ausgeschaltet (Administration → Schnittstellen → Bank (FinTS) → „Aufträge an die Bank senden“ = ja).`);
  return z.id;
}

const betragText = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function auftragProtokoll(db: Db, x: { verbindung: string; s: SendeDaten; teil: number; iban: string; betrag: number; anzahl: number; status: string; vop: unknown; meldung: string; benutzer: string }) {
  await db`insert into tco.bank_auftrag (verbindung, art, quelle, quelle_ref, teil, iban, betrag, anzahl, status, vop, meldung, gesendet_von)
           values (${x.verbindung}, ${x.s.art}, ${x.s.quelle}, ${x.s.ref}, ${x.teil}, ${x.iban}, ${x.betrag}, ${x.anzahl}, ${x.status},
                   ${x.vop ? db.json(x.vop as never) : null}, ${x.meldung.slice(0, 2000)}, ${x.benutzer})`;
}

/**
 * SEPA-Datei als Sammelauftrag senden: je Zahlungsblock (Ausführungs-/Fälligkeitstag) ein Auftrag mit eigener Freigabe.
 * Vor jeder Überweisung prüft die Bank die Empfängernamen (VoP); weicht ein Name ab, muss der Benutzer bestätigen.
 */
export async function senden(ctx: Kontext, db: Db, s: SendeDaten): Promise<Ergebnis> {
  if (!ctx.fragen) throw new BusinessError('Aufträge gehen nur mit Freigabe durch einen Benutzer an die Bank.');
  const kopf = painKopf(s.xml);
  const id = await zugangFuerIban(db, kopf.iban);
  const teile = painAufteilen(s.xml);
  const { d } = await anmelden(ctx, db, id);
  const texte: string[] = [];
  try {
    for (const [i, xml] of teile.entries()) {
      const k = painKopf(xml);
      const titel = `${s.titel}: ${s.art === 'UEBERWEISUNG' ? 'Sammelüberweisung' : 'Sammellastschrift'} ${k.anzahl} Posten, ${betragText(k.summe)} €`
        + (teile.length > 1 ? ` (Teil ${i + 1} von ${teile.length})` : '');
      const p = d.zustand.parameter;
      const auftrag = sammelAuftrag(p, s.art, xml, kopf.bic);
      const vop = vopAuftrag(p, auftrag.typ);
      const basis = { verbindung: id, s, teil: i + 1, iban: kopf.iban!, betrag: k.summe, anzahl: k.anzahl, benutzer: ctx.benutzer };
      let vopErg: ReturnType<typeof vopAuswerten> = null;
      try {
        let st = await d.senden(vop ? [vop, auftrag] : [auftrag], auftrag.typ);
        vopErg = vop ? vopAuswerten(st.antwort) : null;
        // Prüfung läuft noch: nach der angegebenen Wartezeit erneut fragen (höchstens zehnmal)
        for (let n = 0; vop && vopErg?.pollingId && vopErg.posten.some((x) => x.ergebnis === 'PDNG') && n < 10; n++) {
          await new Promise((r) => setTimeout(r, Math.min(vopErg!.warten ?? 2, 10) * 1000));
          st = await d.senden([vopAuftrag(p, auftrag.typ, vopErg!.pollingId)!, auftrag], auftrag.typ);
          vopErg = vopAuswerten(st.antwort);
        }
        let antwort: BankAntwort;
        if (vopErg?.bestaetigen) {
          const a = await ctx.fragen({
            art: 'vop', titel, hinweis: vopErg.hinweis,
            text: 'Die Bank hat die Empfängernamen geprüft und Abweichungen gefunden. Wird trotzdem ausgeführt, haftet die Bank nicht, '
              + 'wenn das Geld beim falschen Empfänger landet. Bitte die Namen prüfen.',
            posten: vopErg.posten.map((x) => ({ ...x, ergebnisText: VOP_TEXT[x.ergebnis] ?? x.ergebnis })),
          });
          if (!a.bestaetigt) throw new Abbruch();
          st = await d.senden([vopAusfuehren(vopErg.vopId!), auftrag], auftrag.typ);
          antwort = await freigeben(ctx, d, st, titel);
        } else {
          antwort = await freigeben(ctx, d, st, titel, vopErg?.vopId && st.art === 'tan' ? [vopAusfuehren(vopErg.vopId)] : []);
        }
        const meldung = meldungenText(antwort.meldungen) || 'Auftrag angenommen.';
        await auftragProtokoll(db, { ...basis, status: 'GESENDET', vop: vopErg?.posten ?? null, meldung });
        texte.push(`${teile.length > 1 ? `Teil ${i + 1}: ` : ''}${k.anzahl} Posten, ${betragText(k.summe)} € – ${meldung}`);
      } catch (e) {
        const abbruch = e instanceof Abbruch;
        await auftragProtokoll(db, { ...basis, status: abbruch ? 'ABGEBROCHEN' : 'ABGELEHNT', vop: vopErg?.posten ?? null, meldung: fehlerAlsText(e).message });
        if (i > 0) throw new BusinessError(`${fehlerAlsText(e).message} Achtung: ${texte.join(' · ')} ist bereits an die Bank gegangen.`);
        throw e;
      }
    }
  } finally {
    await d.schliessen();
  }
  return { text: `${s.titel} an die Bank gesendet: ${texte.join(' · ')}`, hinweise: [] };
}

/** Sendeprotokoll einer Quelle (für die Anzeige im Zahlungslauf bzw. in der Sollstellung) */
export async function auftraegeLesen(db: Db, quelle: AuftragQuelle, roh: string) {
  const ref = refNorm(quelle, roh);
  return db`select teil, status, betrag::float8 as betrag, anzahl, meldung, gesendet_von, to_char(gesendet_am, 'YYYY-MM-DD"T"HH24:MI') as gesendet_am
              from tco.bank_auftrag where quelle = ${quelle} and quelle_ref = ${ref} order by id`;
}

/** FI-Konten, für die der Bankimport abrufen kann: FI-Konto mit IBAN eines eingerichteten Zugangs */
export async function abrufKonten(db: Db): Promise<{ konto: string | null; iban: string; zugang: string }[]> {
  const zs = await zugaengeLesen(db);
  return zs.filter((z) => z.eingerichtet).flatMap((z) => z.konten.filter((k) => k.umsaetze).map((k) => ({ konto: k.fiKonto, iban: k.iban, zugang: z.id })));
}

