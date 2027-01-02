/**
 * Zugangsdaten zu Fremdsystemen verschlüsselt speichern (Sicherheitsprüfung 21.12.2026).
 *
 * Bis dahin lagen Paperless-Tokens, n8n-Schlüssel, Zugänge zu PayPal, SumUp, Immich, Facebook, der Admin-Schlüssel für den
 * Claude-Verbrauch, die Online-Zugänge der Versorgungsverträge und die Geheimnisse der Zwei-Faktor-Anmeldung im Klartext in
 * der Datenbank – und damit in jeder Sicherung (auch in der Nextcloud).
 *
 * Mit PORTAL_SCHLUESSEL (Umgebungsvariable des Stacks, mindestens 16 Zeichen) verschlüsselt das Portal diese Werte mit
 * AES-256-GCM: beim Speichern und beim Start für alles, was noch im Klartext steht. Gespeichert wird „enc:v1:<Base64>“
 * (12 Byte IV, 16 Byte Prüfwert, Inhalt). Ohne Schlüssel bleibt alles wie bisher; der Sicherheits-Check meldet es.
 * Der Schlüssel gehört NICHT in die Sicherung – wer eine Sicherung auf einem anderen Server einspielt, braucht ihn dort
 * ebenfalls (sonst die Zugänge neu eintragen).
 */
import crypto from 'node:crypto';
import { sql, withChange } from './db.js';

const PRAEFIX = 'enc:v1:';

/** verschlüsselte Spalten: Tabelle, Spalte, Schlüsselspalte */
export const GEHEIME_SPALTEN = [
  { tabelle: 'core.verbindungen', spalte: 'geheimnis', id: 'id' },
  { tabelle: 'core.ki_zugang', spalte: 'admin_secret', id: 'modul' },
  { tabelle: 'core.ki_zugang', spalte: 'openai_admin_secret', id: 'modul' },
  { tabelle: 'core.zwei_faktor', spalte: 'totp_secret', id: 'user_id' },
  { tabelle: 'miete.versorgung', spalte: 'zugang_passwort', id: 'id' },
  { tabelle: 'tco.versorgung', spalte: 'zugang_passwort', id: 'id' },
  { tabelle: 'miete.shelly', spalte: 'cloud_token', id: 'id' },
] as const;

let schluesselCache: { quelle: string | undefined; key: Buffer | null } | null = null;
/** Schlüssel aus PORTAL_SCHLUESSEL (SHA-256 des Textes); null = keine Verschlüsselung */
export function schluessel(): Buffer | null {
  const quelle = process.env.PORTAL_SCHLUESSEL;
  if (schluesselCache && schluesselCache.quelle === quelle) return schluesselCache.key;
  const t = (quelle ?? '').trim();
  const key = t.length >= 16 ? crypto.createHash('sha256').update(t, 'utf8').digest() : null;
  schluesselCache = { quelle, key };
  return key;
}

export const istVerschluesselt = (v: string | null | undefined): boolean => typeof v === 'string' && v.startsWith(PRAEFIX);

/** Klartext → gespeicherter Wert (ohne Schlüssel unverändert; leer bleibt leer; schon verschlüsselt bleibt) */
export function verschluesseln(klar: string | null | undefined, key: Buffer | null = schluessel()): string | null {
  if (klar == null || klar === '') return klar ?? null;
  if (!key || istVerschluesselt(klar)) return klar;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const inhalt = Buffer.concat([c.update(klar, 'utf8'), c.final()]);
  return PRAEFIX + Buffer.concat([iv, c.getAuthTag(), inhalt]).toString('base64');
}

/**
 * Gespeicherter Wert → Klartext. Klartext (alte Einträge, ohne Schlüssel) kommt unverändert zurück. Verschlüsselt, aber
 * Schlüssel fehlt oder passt nicht: null – der Zugang gilt dann als nicht eingetragen, statt mit Datenmüll anzufragen.
 */
export function entschluesseln(wert: string | null | undefined, key: Buffer | null = schluessel()): string | null {
  if (wert == null) return null;
  if (!istVerschluesselt(wert)) return wert;
  if (!key) { warnen('Zugangsdaten sind verschlüsselt, aber PORTAL_SCHLUESSEL fehlt – sie lassen sich nicht lesen.'); return null; }
  try {
    const roh = Buffer.from(wert.slice(PRAEFIX.length), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key, roh.subarray(0, 12));
    d.setAuthTag(roh.subarray(12, 28));
    return Buffer.concat([d.update(roh.subarray(28)), d.final()]).toString('utf8');
  } catch {
    warnen('Zugangsdaten passen nicht zu PORTAL_SCHLUESSEL (anderer Schlüssel?) – bitte den richtigen Schlüssel setzen oder die Zugänge neu eintragen.');
    return null;
  }
}

let gewarnt = false;
function warnen(text: string) {
  if (gewarnt) return;
  gewarnt = true;
  console.warn(text);
}

const vorhanden = async (tabelle: string) => {
  const [r] = await sql`select to_regclass(${tabelle}) is not null as da`;
  return !!r?.da;
};

/**
 * Beim Start: alles, was noch im Klartext steht, verschlüsseln (nur mit Schlüssel). Liefert die Zahl der umgestellten Werte.
 * Die Änderungsbelege dieser Spalten sind maskiert (enable_audit), es landet also kein Geheimnis im Beleg.
 */
export async function allesVerschluesseln(): Promise<number> {
  const key = schluessel();
  if (!key) return 0;
  let n = 0;
  for (const f of GEHEIME_SPALTEN) {
    if (!(await vorhanden(f.tabelle))) continue;
    const rows = await sql.unsafe(`select ${f.id}::text as id, ${f.spalte} as wert from ${f.tabelle}
                                    where ${f.spalte} is not null and ${f.spalte} <> '' and ${f.spalte} not like '${PRAEFIX}%'`);
    if (!rows.length) continue;
    await withChange({ userId: null, username: 'system', action: 'VERSCHLUESSELN', reason: 'Zugangsdaten verschlüsselt (PORTAL_SCHLUESSEL)' }, async (tx) => {
      for (const r of rows) {
        await tx.unsafe(`update ${f.tabelle} set ${f.spalte} = $1 where ${f.id}::text = $2`, [verschluesseln(r.wert as string, key)!, r.id as string]);
        n++;
      }
    });
  }
  return n;
}

/** Stand für den Sicherheits-Check: Schlüssel gesetzt? wie viele Werte verschlüsselt bzw. im Klartext? */
export async function verschluesselungStand(): Promise<{ schluessel: boolean; verschluesselt: number; klartext: number }> {
  let verschluesselt = 0, klartext = 0;
  for (const f of GEHEIME_SPALTEN) {
    if (!(await vorhanden(f.tabelle))) continue;
    const [r] = await sql.unsafe(`select count(*) filter (where ${f.spalte} like '${PRAEFIX}%')::int as v,
                                         count(*) filter (where ${f.spalte} not like '${PRAEFIX}%')::int as k
                                    from ${f.tabelle} where ${f.spalte} is not null and ${f.spalte} <> ''`);
    verschluesselt += r.v as number; klartext += r.k as number;
  }
  return { schluessel: !!schluessel(), verschluesselt, klartext };
}
