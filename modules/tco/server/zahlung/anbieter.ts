import { BusinessError } from '../../../../server/src/errors.js';
import type { Verbindung } from '../../../../server/src/lib/verbindungen.js';

/**
 * Online-Zahlung – Anbieter-Adapter ohne Datenbank (Tests: server/test/tco_zahlung_anbieter.test.ts mit aufgezeichneten Antworten).
 *
 *  - SumUp Hosted Checkout: POST /v0.1/checkouts mit hosted_checkout.enabled → hosted_checkout_url; Endstand per
 *    GET /v0.1/checkouts/{id} (PENDING, PAID, FAILED, EXPIRED). Kartendaten berühren das Portal nie.
 *  - PayPal Orders v2: POST /v2/checkout/orders (intent CAPTURE) → Link „payer-action“; nach der Freigabe durch den Käufer
 *    (APPROVED) zieht das Portal die Zahlung mit POST …/capture ein (PayPal-Request-Id = unsere Referenz, also idempotent).
 *
 * Ein Rücksprung oder Webhook gilt nie selbst als Zahlung: Der Stand wird immer beim Anbieter abgefragt und Betrag und
 * Währung werden mit der eigenen Zahlung verglichen (zahlung/logik.ts).
 */

export type Anbieter = 'SUMUP' | 'PAYPAL';
export const ANBIETER_TEXT: Record<Anbieter, string> = { SUMUP: 'SumUp', PAYPAL: 'PayPal' };
export const VERBINDUNG: Record<Anbieter, string> = { SUMUP: 'tco.sumup', PAYPAL: 'tco.paypal' };

/** Stand beim Anbieter, auf unsere Sicht gebracht */
export type Stand = 'OFFEN' | 'BEZAHLT' | 'FEHLGESCHLAGEN' | 'ABGELAUFEN' | 'ABGEBROCHEN';
export interface Abfrage { stand: Stand; betrag: number | null; waehrung: string | null; transaktion: string | null; roh: string }
export interface Angelegt { extern_id: string; url: string }
export interface Auftrag { referenz: string; betrag: number; text: string; zurueck: string; abbruch: string; webhook: string }

export type Abruf = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; text: () => Promise<string> }>;
/** nur für Tests: alle Abrufe an die Anbieter umleiten (aufgezeichnete Antworten statt Netz) */
let umleitung: Abruf | null = null;
export const abrufUmleiten = (a: Abruf | null) => { umleitung = a; };
const standardAbruf: Abruf = (url, init) => (umleitung ? umleitung(url, init) : fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }));

export interface Adapter {
  anlegen(a: Auftrag): Promise<Angelegt>;
  /** Stand abfragen; `einziehen` = bei PayPal eine freigegebene Bestellung jetzt einziehen */
  abfragen(externId: string, o: { einziehen: boolean; referenz: string }): Promise<Abfrage>;
  /** Bezahlseite ungültig machen (SumUp: Checkout deaktivieren); PayPal braucht das nicht – ohne unser Einziehen fließt kein Geld */
  abbrechen?(externId: string): Promise<void>;
  pruefen(): Promise<string>;
}

const betragText = (b: number) => (Math.round(b * 100) / 100).toFixed(2);
const kurz = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

async function json(r: { status: number; text: () => Promise<string> }, was: string): Promise<{ status: number; daten: any; roh: string }> {
  const roh = await r.text();
  let daten: any = null;
  try { daten = roh ? JSON.parse(roh) : null; } catch { /* kein JSON */ }
  if (r.status >= 400) {
    const grund = daten?.message || daten?.error_message || daten?.details?.[0]?.description || daten?.error_description || daten?.name || roh.slice(0, 200);
    throw new BusinessError(`${was}: Anbieter meldet ${r.status}${grund ? ` – ${grund}` : ''}`, 502);
  }
  return { status: r.status, daten, roh: roh.slice(0, 4000) };
}

// ---------------------------------------------------------------- SumUp

/** API-Schlüssel ohne vorangestelltes „Bearer “ (wird auch so eingetragen) */
const sumupKey = (v: Verbindung) => (v.geheimnis ?? '').trim().replace(/^Bearer\s+/i, '');
export const SUMUP_URL = 'https://api.sumup.com';

export function sumup(v: Verbindung, abruf: Abruf = standardAbruf): Adapter {
  const basis = (v.url || SUMUP_URL).replace(/\/+$/, '');
  const haendler = String(v.einstellungen?.merchant_code ?? '').trim();
  const kopf = () => {
    const k = sumupKey(v);
    if (!k) throw new BusinessError('SumUp: Der API-Schlüssel fehlt (Administration → Schnittstellen → Online-Zahlung).');
    return { Authorization: `Bearer ${k}`, 'Content-Type': 'application/json', Accept: 'application/json' };
  };
  const stand = (s: string | undefined): Stand => (s === 'PAID' ? 'BEZAHLT' : s === 'FAILED' ? 'FEHLGESCHLAGEN' : s === 'EXPIRED' ? 'ABGELAUFEN' : 'OFFEN');
  return {
    async anlegen(a) {
      if (!haendler) throw new BusinessError('SumUp: Der Händlercode (Merchant Code) fehlt (Administration → Schnittstellen → Online-Zahlung).');
      const r = await json(await abruf(`${basis}/v0.1/checkouts`, {
        method: 'POST', headers: kopf(),
        body: JSON.stringify({
          checkout_reference: a.referenz, amount: Number(betragText(a.betrag)), currency: 'EUR', merchant_code: haendler,
          description: kurz(a.text, 100), redirect_url: a.zurueck, return_url: a.webhook, hosted_checkout: { enabled: true },
        }),
      }), 'SumUp: Zahlung anlegen');
      const url = r.daten?.hosted_checkout_url as string | undefined;
      if (!r.daten?.id || !url) throw new BusinessError('SumUp: Die Antwort enthält keine Bezahlseite (hosted_checkout_url).', 502);
      return { extern_id: String(r.daten.id), url };
    },
    async abfragen(id) {
      const r = await json(await abruf(`${basis}/v0.1/checkouts/${encodeURIComponent(id)}`, { method: 'GET', headers: kopf() }), 'SumUp: Stand abfragen');
      const d = r.daten ?? {};
      const t = Array.isArray(d.transactions) ? d.transactions.find((x: any) => x?.status === 'SUCCESSFUL') ?? d.transactions[0] : null;
      return { stand: stand(d.status), betrag: d.amount == null ? null : Number(d.amount), waehrung: d.currency ?? null, transaktion: t?.transaction_code ?? t?.id ?? d.transaction_code ?? null, roh: r.roh };
    },
    async abbrechen(id) {
      await json(await abruf(`${basis}/v0.1/checkouts/${encodeURIComponent(id)}`, { method: 'DELETE', headers: kopf() }), 'SumUp: Bezahlseite deaktivieren');
    },
    async pruefen() {
      const r = await json(await abruf(`${basis}/v0.1/me`, { method: 'GET', headers: kopf() }), 'SumUp: Verbindung');
      const code = r.daten?.merchant_profile?.merchant_code ?? r.daten?.merchant_code;
      if (haendler && code && code !== haendler) return `Verbunden, aber der Schlüssel gehört zum Händler ${code} – eingetragen ist ${haendler}.`;
      return `Verbunden${code ? ` (Händler ${code})` : ''}.`;
    },
  };
}

// ---------------------------------------------------------------- SumUp Kartenleser (Solo, Cloud API)

/** Stand einer Zahlung am Kartenleser, auf unsere Sicht gebracht */
export type LeserStand = 'OFFEN' | 'BEZAHLT' | 'FEHLGESCHLAGEN';
export interface Leser { id: string; name: string; status: string; modell: string | null; seriennummer: string | null }

/**
 * SumUp Solo über die Cloud API (Terminal-Zahlung aus dem Portal, z. B. Theke):
 *  - koppeln:   POST /v0.1/merchants/{code}/readers { pairing_code, name } – der Code steht am Solo unter Verbindungen → API
 *  - kassieren: POST /v0.1/merchants/{code}/readers/{id}/checkout { total_amount: { value (Cent), currency } } → data.client_transaction_id
 *  - Stand:     GET  /v2.1/merchants/{code}/transactions?client_transaction_id=… (404 = noch keine Transaktion)
 *  - abbrechen: POST /v0.1/merchants/{code}/readers/{id}/terminate (nur solange der Leser auf die Karte wartet)
 * Der Händlercode kommt aus der Verbindung tco.sumup oder aus GET /v0.1/me.
 */
export function sumupLeser(v: Verbindung, abruf: Abruf = standardAbruf) {
  const basis = (v.url || SUMUP_URL).replace(/\/+$/, '');
  const kopf = () => {
    const k = sumupKey(v);
    if (!k) throw new BusinessError('SumUp: Der API-Schlüssel fehlt (Administration → Schnittstellen → Online-Zahlung).');
    return { Authorization: `Bearer ${k}`, 'Content-Type': 'application/json', Accept: 'application/json' };
  };
  let code = String(v.einstellungen?.merchant_code ?? '').trim();
  async function haendler() {
    if (code) return code;
    const me = await json(await abruf(`${basis}/v0.1/me`, { method: 'GET', headers: kopf() }), 'SumUp: Händler ermitteln');
    code = String(me.daten?.merchant_profile?.merchant_code ?? me.daten?.merchant_code ?? '').trim();
    if (!code) throw new BusinessError('SumUp: Der Händlercode ist nicht eingetragen und lässt sich nicht ermitteln.', 502);
    return code;
  }
  const pfad = async (rest: string) => `${basis}/v0.1/merchants/${encodeURIComponent(await haendler())}/readers${rest}`;
  const leser = (d: any): Leser => ({ id: String(d?.id ?? ''), name: String(d?.name ?? ''), status: String(d?.status ?? 'unknown'), modell: d?.device?.model ?? null, seriennummer: d?.device?.identifier ?? null });
  return {
    async koppeln(pairing: string, name: string): Promise<Leser> {
      const r = await json(await abruf(await pfad(''), { method: 'POST', headers: kopf(), body: JSON.stringify({ pairing_code: pairing.trim().toUpperCase(), name: kurz(name, 100) }) }), 'SumUp: Kartenleser koppeln');
      if (!r.daten?.id) throw new BusinessError('SumUp: Die Antwort enthält keinen Kartenleser.', 502);
      return leser(r.daten);
    },
    async lesen(id: string): Promise<Leser> {
      return leser((await json(await abruf(await pfad(`/${encodeURIComponent(id)}`), { method: 'GET', headers: kopf() }), 'SumUp: Kartenleser lesen')).daten);
    },
    async entfernen(id: string): Promise<void> {
      await json(await abruf(await pfad(`/${encodeURIComponent(id)}`), { method: 'DELETE', headers: kopf() }), 'SumUp: Kartenleser entkoppeln');
    },
    async kassieren(id: string, betrag: number, text: string): Promise<string> {
      const r = await json(await abruf(await pfad(`/${encodeURIComponent(id)}/checkout`), {
        method: 'POST', headers: kopf(),
        body: JSON.stringify({ total_amount: { value: Math.round(betrag * 100), currency: 'EUR' }, description: kurz(text, 100) }),
      }), 'SumUp: Zahlung an den Kartenleser senden');
      const tx = r.daten?.data?.client_transaction_id ?? r.daten?.client_transaction_id;
      if (!tx) throw new BusinessError('SumUp: Die Antwort enthält keine Transaktionsnummer (client_transaction_id).', 502);
      return String(tx);
    },
    async abbrechen(id: string): Promise<void> {
      await json(await abruf(await pfad(`/${encodeURIComponent(id)}/terminate`), { method: 'POST', headers: kopf() }), 'SumUp: Zahlung am Kartenleser abbrechen');
    },
    async stand(clientTx: string): Promise<{ stand: LeserStand; betrag: number | null; code: string | null }> {
      const url = `${basis}/v2.1/merchants/${encodeURIComponent(await haendler())}/transactions?client_transaction_id=${encodeURIComponent(clientTx)}`;
      const r0 = await abruf(url, { method: 'GET', headers: kopf() });
      if (r0.status === 404) return { stand: 'OFFEN', betrag: null, code: null };
      const d = (await json(r0, 'SumUp: Stand abfragen')).daten ?? {};
      const st = String(d.status ?? d.simple_status ?? '').toUpperCase();
      const stand: LeserStand = st === 'SUCCESSFUL' || st === 'PAID' ? 'BEZAHLT' : ['FAILED', 'CANCELLED', 'CANCEL_FAILED', 'NON_COLLECTION'].includes(st) ? 'FEHLGESCHLAGEN' : 'OFFEN';
      return { stand, betrag: d.amount == null ? null : Number(d.amount), code: d.transaction_code ?? null };
    },
  };
}

/** Eine Transaktion aus der Historie des SumUp-Kontos (Terminal, Online, Zahlungslink …), auf unsere Sicht gebracht */
export interface SumupTransaktion {
  id: string; code: string | null; zeitpunkt: string | null; betrag: number; waehrung: string;
  status: string; status_text: string; art: string; art_text: string; weg: string; weg_text: string;
  karte: string | null; benutzer: string | null; beschreibung: string | null;
}
export const SU_STATUS: Record<string, string> = { SUCCESSFUL: 'erfolgreich', FAILED: 'fehlgeschlagen', CANCELLED: 'storniert', PENDING: 'ausstehend' };
export const SU_ART: Record<string, string> = { PAYMENT: 'Zahlung', REFUND: 'Erstattung', CHARGE_BACK: 'Rückbuchung' };
export const SU_WEG: Record<string, string> = { POS: 'Kartenterminal', ECOM: 'Online', CASH: 'bar', RECURRING: 'wiederkehrend', BALANCE: 'Guthaben', APM: 'alternative Zahlart', MOTO: 'Telefon/Post' };
/** höchstens so viele Seiten à 100 Einträge je Abruf – schützt vor endlosen Schleifen */
export const SUMUP_MAX_SEITEN = 20;

/**
 * Transaktionshistorie des SumUp-Kontos: GET /v2.1/merchants/{merchant_code}/transactions/history (Recht transactions.history),
 * seitenweise über links[rel=next]. Ohne eingetragenen Händlercode wird er über GET /v0.1/me ermittelt.
 * `von`/`bis` sind Zeitpunkte (ISO); `mehr` = es gäbe noch weitere Seiten (Zeitraum verkleinern).
 */
export async function sumupTransaktionen(v: Verbindung, z: { von: string; bis: string }, abruf: Abruf = standardAbruf): Promise<{ haendler: string; transaktionen: SumupTransaktion[]; mehr: boolean }> {
  const basis = (v.url || SUMUP_URL).replace(/\/+$/, '');
  const k = sumupKey(v);
  if (!k) throw new BusinessError('SumUp: Der API-Schlüssel fehlt (Administration → Schnittstellen → Online-Zahlung).');
  const kopf = { Authorization: `Bearer ${k}`, Accept: 'application/json' };
  let haendler = String(v.einstellungen?.merchant_code ?? '').trim();
  if (!haendler) {
    const me = await json(await abruf(`${basis}/v0.1/me`, { method: 'GET', headers: kopf }), 'SumUp: Händler ermitteln');
    haendler = String(me.daten?.merchant_profile?.merchant_code ?? me.daten?.merchant_code ?? '').trim();
    if (!haendler) throw new BusinessError('SumUp: Der Händlercode ist nicht eingetragen und lässt sich nicht ermitteln.', 502);
  }
  const pfad = `${basis}/v2.1/merchants/${encodeURIComponent(haendler)}/transactions/history`;
  const q = new URLSearchParams({ limit: '100', order: 'descending', oldest_time: z.von, newest_time: z.bis });
  let url: string | null = `${pfad}?${q}`;
  const liste: SumupTransaktion[] = [];
  let seiten = 0;
  while (url && seiten < SUMUP_MAX_SEITEN) {
    seiten++;
    const r = await json(await abruf(url, { method: 'GET', headers: kopf }), 'SumUp: Transaktionen abrufen');
    const items: any[] = Array.isArray(r.daten?.items) ? r.daten.items : Array.isArray(r.daten) ? r.daten : [];
    for (const t of items) {
      const status = String(t?.status ?? ''), art = String(t?.type ?? 'PAYMENT'), weg = String(t?.payment_type ?? '');
      liste.push({
        id: String(t?.id ?? t?.transaction_id ?? t?.transaction_code ?? ''), code: t?.transaction_code ?? null, zeitpunkt: t?.timestamp ?? null,
        betrag: Number(t?.amount ?? 0), waehrung: String(t?.currency ?? 'EUR'),
        status, status_text: SU_STATUS[status] ?? (status.toLowerCase() || '–'), art, art_text: SU_ART[art] ?? art, weg, weg_text: SU_WEG[weg] ?? (weg || '–'),
        karte: t?.card_type ?? null, benutzer: t?.user ?? null, beschreibung: t?.product_summary ?? null,
      });
    }
    const next = (Array.isArray(r.daten?.links) ? r.daten.links : []).find((l: any) => l?.rel === 'next')?.href as string | undefined;
    // absolute Adressen nur beim selben Anbieter – der Schlüssel geht nie an einen fremden Rechner
    url = !next || !items.length ? null
      : /^https?:\/\//.test(next) ? (next.startsWith(`${basis}/`) ? next : null)
        : next.startsWith('/') ? `${basis}${next}` : `${pfad}${next.startsWith('?') ? '' : '?'}${next}`;
  }
  return { haendler, transaktionen: liste, mehr: !!url };
}

/** Ein Eintrag der SumUp-Auszahlungen: je Transaktion Betrag und Gebühr und der Tag, an dem SumUp aufs Bankkonto überwiesen hat */
export interface SumupAuszahlung {
  id: string; typ: string; code: string | null; datum: string; betrag: number; gebuehr: number; waehrung: string; status: string; referenz: string | null;
}
export const SU_AUSZAHLUNG_TYP: Record<string, string> = {
  PAYOUT: 'Auszahlung', REFUND_DEDUCTION: 'Abzug Erstattung', CHARGE_BACK_DEDUCTION: 'Abzug Rückbuchung',
  DD_RETURN_DEDUCTION: 'Abzug Lastschriftrückgabe', BALANCE_DEDUCTION: 'Abzug Kontoausgleich',
};

/**
 * Auszahlungen des SumUp-Kontos: GET /v1.0/merchants/{merchant_code}/payouts?start_date&end_date&format=json (Recht payouts.read
 * bzw. user.profile_readonly). Je Transaktion ein Eintrag mit Betrag, Gebühr, Auszahlungstag und Transaktionscode; Abzüge
 * (Erstattung, Rückbuchung …) als eigene Einträge. `von`/`bis` sind Kalendertage (JJJJ-MM-TT, einschließlich).
 */
export async function sumupAuszahlungen(v: Verbindung, z: { von: string; bis: string }, abruf: Abruf = standardAbruf): Promise<SumupAuszahlung[]> {
  const basis = (v.url || SUMUP_URL).replace(/\/+$/, '');
  const k = sumupKey(v);
  if (!k) throw new BusinessError('SumUp: Der API-Schlüssel fehlt (Administration → Schnittstellen → Online-Zahlung).');
  const kopf = { Authorization: `Bearer ${k}`, Accept: 'application/json' };
  let haendler = String(v.einstellungen?.merchant_code ?? '').trim();
  if (!haendler) {
    const me = await json(await abruf(`${basis}/v0.1/me`, { method: 'GET', headers: kopf }), 'SumUp: Händler ermitteln');
    haendler = String(me.daten?.merchant_profile?.merchant_code ?? me.daten?.merchant_code ?? '').trim();
    if (!haendler) throw new BusinessError('SumUp: Der Händlercode ist nicht eingetragen und lässt sich nicht ermitteln.', 502);
  }
  const q = new URLSearchParams({ start_date: z.von, end_date: z.bis, format: 'json', order: 'asc', limit: '9999' });
  const r = await json(await abruf(`${basis}/v1.0/merchants/${encodeURIComponent(haendler)}/payouts?${q}`, { method: 'GET', headers: kopf }), 'SumUp: Auszahlungen abrufen');
  const items: any[] = Array.isArray(r.daten) ? r.daten : Array.isArray(r.daten?.items) ? r.daten.items : [];
  return items.filter((x) => x && x.date).map((x) => ({
    id: String(x.id ?? `${x.date}|${x.transaction_code ?? ''}|${x.type ?? ''}|${x.amount ?? ''}`), typ: String(x.type ?? 'PAYOUT'),
    code: x.transaction_code ? String(x.transaction_code) : null, datum: String(x.date).slice(0, 10),
    betrag: Number(x.amount ?? 0), gebuehr: Number(x.fee ?? 0), waehrung: String(x.currency ?? 'EUR'), status: String(x.status ?? ''),
    referenz: x.reference ? String(x.reference) : null,
  }));
}

// ---------------------------------------------------------------- PayPal

export const PAYPAL_SANDBOX = 'https://api-m.sandbox.paypal.com';
export const PAYPAL_LIVE = 'https://api-m.paypal.com';

export function paypal(v: Verbindung, abruf: Abruf = standardAbruf): Adapter {
  const basis = (v.url || PAYPAL_SANDBOX).replace(/\/+$/, '');
  let token: { wert: string; bis: number } | null = null;
  async function kopf(extra: Record<string, string> = {}) {
    if (!v.auth_user || !v.geheimnis) throw new BusinessError('PayPal: Client-ID und Secret fehlen (Administration → Schnittstellen → Online-Zahlung).');
    if (!token || token.bis < Date.now()) {
      const r = await json(await abruf(`${basis}/v1/oauth2/token`, {
        method: 'POST',
        headers: { Authorization: `Basic ${Buffer.from(`${v.auth_user}:${v.geheimnis}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: 'grant_type=client_credentials',
      }), 'PayPal: Anmeldung');
      if (!r.daten?.access_token) throw new BusinessError('PayPal: Anmeldung ohne Zugriffsschlüssel.', 502);
      token = { wert: r.daten.access_token, bis: Date.now() + Math.max(60, Number(r.daten.expires_in ?? 300) - 60) * 1000 };
    }
    return { Authorization: `Bearer ${token.wert}`, 'Content-Type': 'application/json', Accept: 'application/json', ...extra };
  }
  const auswerten = (d: any, roh: string): Abfrage => {
    const unit = d?.purchase_units?.[0];
    const cap = unit?.payments?.captures?.[0];
    const status = d?.status as string | undefined;
    const stand: Stand = status === 'COMPLETED' && (!cap || cap.status === 'COMPLETED') ? 'BEZAHLT'
      : status === 'VOIDED' ? 'ABGEBROCHEN'
        : cap && ['DECLINED', 'FAILED'].includes(cap.status) ? 'FEHLGESCHLAGEN' : 'OFFEN';
    const amount = cap?.amount ?? unit?.amount;
    return { stand, betrag: amount?.value == null ? null : Number(amount.value), waehrung: amount?.currency_code ?? null, transaktion: cap?.id ?? null, roh };
  };
  return {
    async anlegen(a) {
      const r = await json(await abruf(`${basis}/v2/checkout/orders`, {
        method: 'POST', headers: await kopf({ 'PayPal-Request-Id': `${a.referenz}-anlegen`, Prefer: 'return=representation' }),
        body: JSON.stringify({
          intent: 'CAPTURE',
          purchase_units: [{ reference_id: a.referenz, custom_id: a.referenz, invoice_id: a.referenz, description: kurz(a.text, 127), amount: { currency_code: 'EUR', value: betragText(a.betrag) } }],
          payment_source: { paypal: { experience_context: { return_url: a.zurueck, cancel_url: a.abbruch, user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING', locale: 'de-DE' } } },
        }),
      }), 'PayPal: Zahlung anlegen');
      const url = (r.daten?.links ?? []).find((l: any) => l?.rel === 'payer-action' || l?.rel === 'approve')?.href as string | undefined;
      if (!r.daten?.id || !url) throw new BusinessError('PayPal: Die Antwort enthält keine Bezahlseite (payer-action).', 502);
      return { extern_id: String(r.daten.id), url };
    },
    async abfragen(id, o) {
      const r = await json(await abruf(`${basis}/v2/checkout/orders/${encodeURIComponent(id)}`, { method: 'GET', headers: await kopf() }), 'PayPal: Stand abfragen');
      if (r.daten?.status === 'APPROVED' && o.einziehen) {
        const c = await json(await abruf(`${basis}/v2/checkout/orders/${encodeURIComponent(id)}/capture`, {
          method: 'POST', headers: await kopf({ 'PayPal-Request-Id': `${o.referenz}-einziehen`, Prefer: 'return=representation' }), body: '{}',
        }), 'PayPal: Zahlung einziehen');
        return auswerten(c.daten, c.roh);
      }
      return auswerten(r.daten, r.roh);
    },
    async pruefen() {
      await kopf();
      return `Verbunden (${basis.includes('sandbox') ? 'Sandbox – Testmodus' : 'Live'}).`;
    },
  };
}

export function adapter(anbieter: Anbieter, v: Verbindung, abruf?: Abruf): Adapter {
  return anbieter === 'SUMUP' ? sumup(v, abruf) : paypal(v, abruf);
}
