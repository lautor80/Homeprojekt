import crypto from 'node:crypto';
import { sql, type Tx } from './db.js';
import { BusinessError } from './errors.js';
import { activeModules } from './modules.js';
import type { ServerModule } from './module.js';
import { copyText, copyZeilen, manifestLesen, tabelleAusXml, tabellenDatei } from './backup-xml.js';
import { FORMAT, pruefen, ruecksichern, sichern, speichern, VERSION, type Inhalt, type Manifest } from './backup.js';
import { AUTO_ORDNER } from './backup-export.js';
import { starten, type Job } from './backup-job.js';
import { allesVerschluesseln, entschluesseln, istVerschluesselt, schluessel } from './geheimnis.js';
import { schalterLaden } from './lib/funktionen.js';
import { mappingCacheLeeren } from './lib/paperless-mapping.js';
import { verbindungenCacheLeeren } from './lib/verbindungen.js';
import { WebDav } from './lib/webdav.js';

/**
 * Umzug eines Moduls in ein eigenes Portal (29.12.2026, Euroflex auf einen zweiten Server).
 *
 * Quelle ist der tägliche Export des bisherigen Portals in die Nextcloud (Format „Einzelne XML-Dateien“, Ordner
 * portal_…_automatisch). Das neue Portal holt daraus nur, was zum Modul gehört:
 *   - alle Tabellen des Modul-Schemas,
 *   - aus der Basis die Einträge des Moduls: Nummernkreise, Anbindungen samt Zugangsdaten, API-Schlüssel, Paperless-Regeln,
 *     Funktionen, Tabellen-Varianten, Jobs, Hinweise, KI-Verbrauch, E-Mail-Protokoll und (falls gesichert) Änderungsbelege,
 *   - Benutzer mit einer Rolle, die Rechte des Moduls enthält, samt dieser Rollen – die Rollen nur mit den Rechten des Moduls.
 * Zeilen anderer Bereiche werden gleich nach dem Lesen verworfen. Der Zugang zur Nextcloud wird nicht gespeichert.
 *
 * Alles läuft in EINER Transaktion (ruecksichern mit Zusatzschritt), davor entsteht eine Sicherheitskopie. Ein erneuter Lauf
 * ersetzt den vorigen Stand; vorhandene Benutzer behalten Kennwort und Rollen und bekommen die Rollen des Moduls dazu.
 */

export interface Zugang { url: string; benutzer: string; passwort: string; ordner: string }

/** Module, die sich übernehmen lassen – nur, wenn außer ihnen kein Fachmodul aktiv ist (eigenes Portal, nicht das bisherige) */
export function uebernehmbar(): { id: string; name: string }[] {
  const aktiv = activeModules();
  return aktiv.length === 1 && aktiv[0].umzug ? [{ id: aktiv[0].id, name: aktiv[0].umzug.name }] : [];
}

function modulFinden(id: string): ServerModule & { umzug: NonNullable<ServerModule['umzug']> } {
  const m = activeModules().find((x) => x.id === id);
  if (!m?.umzug || !uebernehmbar().some((x) => x.id === id)) {
    throw new BusinessError('Die Übernahme geht nur in einem Portal, in dem ausschließlich dieser Bereich aktiv ist.');
  }
  return m as ReturnType<typeof modulFinden>;
}

type Zeile = Record<string, string | null>;
const beginnt = (v: string | null | undefined, ...p: string[]) => p.some((x) => (v ?? '').startsWith(x));

/** Tabellen der Basis, deren Zeilen des Moduls vollständig ersetzt werden: Zeilenfilter für die Sicherung und dieselbe Bedingung in SQL */
interface Ersetzen { tabelle: string; spalte: string; gleich?: string[]; praefix?: string[]; /** laufende Nummer neu vergeben */ neueId?: boolean }
const ersetzen = (m: ReturnType<typeof modulFinden>): Ersetzen[] => [
  { tabelle: 'core.number_ranges', spalte: 'id', praefix: m.umzug.nummernkreise },
  { tabelle: 'core.verbindungen', spalte: 'id', praefix: [`${m.id}.`] },
  { tabelle: 'core.paperless_mapping', spalte: 'modul', gleich: [m.id] },
  { tabelle: 'core.api_keys', spalte: 'module', gleich: [m.id] },
  // Schalter-Ids: m:<modul>, b:<modul>:<bereich>, a:<modul>:<app>, <modul>.<funktion> (funktionsschalter.ts)
  { tabelle: 'core.funktionen', spalte: 'id', gleich: [`m:${m.id}`], praefix: [`${m.id}.`, `b:${m.id}:`, `a:${m.id}:`] },
  { tabelle: 'core.varianten', spalte: 'repid', praefix: [`${m.id}.`] },
  { tabelle: 'core.jobs', spalte: 'id', praefix: [`${m.id}.`] },
  { tabelle: 'core.ki_zugang', spalte: 'modul', gleich: [m.id] },
  { tabelle: 'core.ki_verbrauch', spalte: 'modul', gleich: [m.id] },
  { tabelle: 'core.hinweise', spalte: 'modul', gleich: [m.id], neueId: true },
];
const passt = (e: Ersetzen) => (z: Zeile) => (e.gleich ?? []).includes(z[e.spalte] ?? '') || beginnt(z[e.spalte], ...(e.praefix ?? []));

const RECHTE = ['core.role_permissions', 'core.roles', 'core.user_roles', 'core.users', 'core.zwei_faktor', 'core.zwei_faktor_codes'];
const MAIL = ['core.mail_protokoll', 'core.mail_antworten'];
const BELEGE = ['core.change_header', 'core.change_item'];

// ---------------------------------------------------------------------------
// Lesen aus der Nextcloud
// ---------------------------------------------------------------------------
const dav = (z: Zugang) => new WebDav(z.url, z.benutzer.trim(), z.passwort);
const wurzel = (z: Zugang, stand: string) => `/${z.ordner.replace(/^\/+|\/+$/g, '')}/${stand}`;

/** Ordner des täglichen Exports, neueste zuerst */
export async function staende(z: Zugang): Promise<{ name: string; zeitpunkt: string }[]> {
  const l = (await dav(z).liste(z.ordner)).filter((e) => e.ordner && AUTO_ORDNER.test(e.name));
  if (!l.length) {
    throw new BusinessError(`Im Ordner ${z.ordner} liegt kein Export mit einzelnen XML-Dateien (portal_…_automatisch). Im bisherigen Portal unter `
      + 'Administration → System → Sicherung → „Täglicher Export in die Nextcloud“ dieses Format wählen und „Jetzt exportieren“.');
  }
  return l.map((e) => {
    const m = AUTO_ORDNER.exec(e.name)!;
    return { name: e.name, zeitpunkt: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` };
  }).sort((a, b) => b.name.localeCompare(a.name));
}

class Stand {
  private constructor(private readonly d: WebDav, private readonly pfad: string, readonly manifest: Manifest,
    readonly eintraege: Map<string, { datei: string; zeilen: number }>, private readonly summen: Map<string, string>) {}

  static async oeffnen(z: Zugang, name: string): Promise<Stand> {
    if (!AUTO_ORDNER.test(name)) throw new BusinessError('Unbekannte Sicherung.');
    const d = dav(z);
    const pfad = wurzel(z, name);
    const { manifest, eintraege } = manifestLesen((await d.herunterladen(`${pfad}/manifest.xml`)).toString('utf8'));
    if (manifest.format !== FORMAT) throw new BusinessError('Der Ordner enthält keine Portal-Sicherung.');
    if (manifest.version > VERSION) throw new BusinessError('Die Sicherung stammt von einer neueren Portalversion – bitte zuerst das Portal aktualisieren.');
    const summen = new Map((await d.herunterladen(`${pfad}/pruefsummen.sha256`)).toString('utf8').split('\n').filter(Boolean)
      .map((x) => { const [summe, ...rest] = x.split('  '); return [rest.join('  '), summe]; }));
    return new Stand(d, pfad, manifest as Manifest, new Map(eintraege.map((e) => [e.name, { datei: e.datei || tabellenDatei(e.name), zeilen: e.zeilen }])), summen);
  }

  async tabelle(name: string) {
    const { datei } = this.eintraege.get(name)!;
    // Pfad steht in der Sicherung – nur der bekannte Aufbau, nichts außerhalb des Ordners
    if (datei !== tabellenDatei(name)) throw new BusinessError(`manifest.xml: unerwarteter Pfad ${datei}.`);
    const b = await this.d.herunterladen(`${this.pfad}/${datei}`);
    if (crypto.createHash('sha256').update(b).digest('hex') !== this.summen.get(datei)) {
      throw new BusinessError(`${datei} ist beschädigt oder unvollständig (Prüfsumme) – bitte eine andere Sicherung wählen oder neu exportieren.`);
    }
    return tabelleAusXml(b.toString('utf8'), datei);
  }

  /** nur die passenden Zeilen einer Basistabelle; fehlt die Tabelle in der Sicherung: leer */
  async zeilen(name: string, filter: (z: Zeile) => boolean): Promise<Auszug> {
    if (!this.eintraege.has(name)) return { name, spalten: [], zeilen: [] };
    const t = await this.tabelle(name);
    const sp = t.spalten.map((s) => s.name);
    const zeilen = copyZeilen(t.text).map((w) => Object.fromEntries(sp.map((s, i) => [s, w[i] ?? null])) as Zeile).filter(filter);
    return { name, spalten: sp, zeilen };
  }
}

interface Auszug { name: string; spalten: string[]; zeilen: Zeile[] }

/** Einträge der Basis, die zum Modul gehören. `gross`: auch E-Mail-Protokoll und Änderungsbelege (für die Vorschau nicht nötig) */
async function basisLesen(s: Stand, m: ReturnType<typeof modulFinden>, gross: boolean, melde: (tabelle: string) => void = () => {}): Promise<Map<string, Auszug>> {
  const out = new Map<string, Auszug>();
  const lies = async (name: string, filter: (z: Zeile) => boolean) => {
    melde(name);
    const a = await s.zeilen(name, filter);
    out.set(name, a);
    return a.zeilen;
  };
  for (const e of ersetzen(m)) await lies(e.tabelle, passt(e));
  // Rollen mit Rechten des Moduls (nur diese Rechte) und ihre Benutzer; Administratoren des bisherigen Portals nicht
  const rollen = new Set((await lies('core.role_permissions', (z) => z.role_id !== 'ADMIN' && beginnt(z.permission, `${m.id}.`))).map((z) => z.role_id));
  await lies('core.roles', (z) => rollen.has(z.id));
  const benutzer = new Set((await lies('core.user_roles', (z) => rollen.has(z.role_id))).map((z) => z.user_id));
  await lies('core.users', (z) => benutzer.has(z.id));
  await lies('core.zwei_faktor', (z) => benutzer.has(z.user_id));
  await lies('core.zwei_faktor_codes', (z) => benutzer.has(z.user_id));
  if (gross) {
    const mails = new Set((await lies('core.mail_protokoll', (z) => m.umzug.mailAnwendungen.includes(z.anwendung ?? ''))).map((z) => z.id));
    await lies('core.mail_antworten', (z) => mails.has(z.protokoll_id));
    const koepfe = new Set((await lies('core.change_header', (z) => beginnt(z.table_name, `${m.id}.`))).map((z) => z.id));
    await lies('core.change_item', (z) => koepfe.has(z.header_id));
  }
  return out;
}

/** Zugangsdaten sind mit PORTAL_SCHLUESSEL des bisherigen Portals verschlüsselt – passt der Schlüssel hier? */
function schluesselPruefen(basis: Map<string, Auszug>): string | null {
  const werte = [
    ...(basis.get('core.verbindungen')?.zeilen ?? []).map((z) => z.geheimnis),
    ...(basis.get('core.ki_zugang')?.zeilen ?? []).flatMap((z) => [z.admin_secret, z.openai_admin_secret]),
    ...(basis.get('core.zwei_faktor')?.zeilen ?? []).map((z) => z.totp_secret),
  ].filter((v): v is string => istVerschluesselt(v));
  if (!werte.length || werte.every((v) => entschluesseln(v) !== null)) return null;
  return schluessel()
    ? 'Die Zugangsdaten passen nicht zum Schlüssel dieses Portals. Bitte im Stack PORTAL_SCHLUESSEL denselben Wert eintragen wie im bisherigen Portal und den Stack neu bereitstellen.'
    : 'Die Zugangsdaten sind verschlüsselt, in diesem Portal fehlt aber der Schlüssel. Bitte im Stack PORTAL_SCHLUESSEL denselben Wert eintragen wie im bisherigen Portal und den Stack neu bereitstellen.';
}

/** Stand der Datenbank vergleichen: beide Portale brauchen eine passende Version */
async function versionPruefen(s: Stand, modul: string): Promise<{ fehler: string | null; hinweise: string[] }> {
  if (!s.manifest.schemas.includes(modul) || !s.manifest.schemas.includes('core')) return { fehler: 'Dieser Bereich ist in der Sicherung nicht enthalten.', hinweise: [] };
  const p = await pruefen({ manifest: { ...s.manifest, schemas: ['core', modul] }, daten: {} });
  const neuer = p.schemas.find((x) => x.status === 'neuer' || x.status === 'inaktiv');
  if (neuer) return { fehler: `${neuer.text.split(' (')[0]}: ${neuer.hinweise[0]}`, hinweise: [] };
  const alt = p.schemas.filter((x) => x.status === 'aelter');
  return { fehler: null, hinweise: alt.length ? ['Das bisherige Portal war beim Export auf einem älteren Stand. Besser zuerst dort aktualisieren und neu exportieren.'] : [] };
}

export interface Vorschau {
  erstellt: string; name: string; fehler: string[]; hinweise: string[];
  tabellen: number; datensaetze: number;
  nummernkreise: { id: string; jahr: number; stand: number }[];
  anbindungen: { id: string; text: string; adresse: string; zugang: boolean }[];
  apiSchluessel: string[]; benutzer: string[]; rollen: string[]; aenderungsbelege: boolean;
}

export async function vorschau(z: Zugang, stand: string, modul: string): Promise<Vorschau> {
  const m = modulFinden(modul);
  const s = await Stand.oeffnen(z, stand);
  const v = await versionPruefen(s, modul);
  const basis = await basisLesen(s, m, false);
  const zeilen = (t: string) => basis.get(t)?.zeilen ?? [];
  const eigene = [...s.eintraege].filter(([n]) => n.startsWith(`${modul}.`));
  const key = schluesselPruefen(basis);
  const text = new Map((m.verbindungen ?? []).map((x) => [x.id, x.text]));
  return {
    erstellt: s.manifest.erstellt, name: m.umzug.name, fehler: [v.fehler, key].filter((x): x is string => !!x),
    hinweise: [...v.hinweise, ...(s.manifest.mitAenderungsbelegen ? [] : ['Änderungsbelege sind in diesem Export nicht enthalten. Sollen sie mit, im bisherigen Portal beim Export „Änderungsbelege mitsichern“ ankreuzen und neu exportieren.'])],
    tabellen: eigene.length, datensaetze: eigene.reduce((x, [, e]) => x + e.zeilen, 0),
    nummernkreise: zeilen('core.number_ranges').map((n) => ({ id: n.id!, jahr: Number(n.year), stand: Number(n.last_value) })).sort((a, b) => a.id.localeCompare(b.id) || b.jahr - a.jahr),
    anbindungen: zeilen('core.verbindungen').map((n) => ({ id: n.id!, text: text.get(n.id!) ?? n.id!, adresse: n.url ?? '', zugang: !!n.geheimnis })),
    apiSchluessel: zeilen('core.api_keys').map((n) => n.name ?? ''),
    benutzer: zeilen('core.users').map((n) => n.display_name || n.username || '').sort((a, b) => a.localeCompare(b, 'de')),
    rollen: zeilen('core.roles').map((n) => n.name ?? ''), aenderungsbelege: s.manifest.mitAenderungsbelegen,
  };
}

// ---------------------------------------------------------------------------
// Einspielen
// ---------------------------------------------------------------------------
const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
const voll = (t: string) => t.split('.').map(q).join('.');
const hilf = (t: string) => `_ue_${t.split('.')[1]}`;

/** Auszug in eine Hilfstabelle mit den Datentypen der Zieltabelle laden; liefert die gemeinsamen Spalten */
async function hilfstabelle(tx: Tx, a: Auszug): Promise<string[]> {
  const ziel = (await tx`select a.attname as name, format_type(a.atttypid, a.atttypmod) as typ from pg_attribute a
                          where a.attrelid = ${a.name}::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' order by a.attnum`) as unknown as { name: string; typ: string }[];
  const da = a.spalten.length ? ziel.filter((z) => a.spalten.includes(z.name)) : ziel;
  await tx.unsafe(`create temp table ${hilf(a.name)} (${da.map((s) => `${q(s.name)} ${s.typ}`).join(', ')}) on commit drop`);
  if (a.zeilen.length) {
    const w = await tx.unsafe(`copy ${hilf(a.name)} (${da.map((s) => q(s.name)).join(', ')}) from stdin`).writable();
    const text = copyText(a.zeilen.map((z) => da.map((s) => z[s.name])));
    await new Promise<void>((ok, err) => { w.on('error', err); w.on('finish', () => ok()); w.end(text); });
  }
  return da.map((s) => s.name);
}

const uebertragen = async (tx: Tx, tabelle: string, spalten: string[], ausdruck: Record<string, string> = {}, wo = '') =>
  (await tx.unsafe(`insert into ${voll(tabelle)} (${spalten.map(q).join(', ')}) select ${spalten.map((s) => ausdruck[s] ?? `h.${q(s)}`).join(', ')} from ${hilf(tabelle)} h ${wo}`)).count;

/** Nummern hinter die vorhandenen legen, damit nichts zusammenstößt; danach den Zähler nachziehen */
const versatz = async (tx: Tx, tabelle: string) => Number((await tx.unsafe(`select coalesce(max(id), 0)::bigint as n from ${voll(tabelle)}`))[0].n);
const zaehlerSetzen = (tx: Tx, tabelle: string) => tx.unsafe(`select setval(pg_get_serial_sequence('${tabelle}', 'id'), coalesce((select max(id) from ${voll(tabelle)}), 0) + 1, false)`);

async function basisEinspielen(tx: Tx, m: ReturnType<typeof modulFinden>, basis: Map<string, Auszug>): Promise<{ benutzerNeu: number; benutzerVorhanden: string[]; zeilen: number }> {
  let zeilen = 0;
  const lade = (t: string) => hilfstabelle(tx, basis.get(t)!);

  for (const e of ersetzen(m)) {
    const sp = await lade(e.tabelle);
    if (!basis.get(e.tabelle)!.spalten.length) continue; // Tabelle gibt es im bisherigen Portal noch nicht
    await tx.unsafe(`delete from ${voll(e.tabelle)} where ${q(e.spalte)} = any($1::text[]) or exists (select 1 from unnest($2::text[]) p where starts_with(${q(e.spalte)}, p))`, [e.gleich ?? [], e.praefix ?? []]);
    zeilen += await uebertragen(tx, e.tabelle, e.neueId ? sp.filter((s) => s !== 'id') : sp);
  }

  // Rollen: vorhandene behalten Namen und übrige Rechte, die Rechte des Moduls kommen aus der Sicherung
  await uebertragen(tx, 'core.roles', await lade('core.roles'), {}, 'on conflict (id) do nothing');
  const rp = await lade('core.role_permissions');
  await tx`delete from core.role_permissions where role_id in (select id from _ue_roles) and starts_with(permission, ${`${m.id}.`})`;
  await uebertragen(tx, 'core.role_permissions', rp);

  // Benutzer: gleicher Benutzername = derselbe Mensch, sein Konto hier bleibt; neue kommen mit Kennwort und Zwei-Faktor-Anmeldung
  const us = await lade('core.users');
  const vorhanden = (await tx`select h.username from _ue_users h where exists (select 1 from core.users u where u.id = h.id or lower(u.username) = lower(h.username)) order by 1`).map((r) => r.username as string);
  await tx`create temp table _ue_neu on commit drop as select h.id from _ue_users h where not exists (select 1 from core.users u where u.id = h.id or lower(u.username) = lower(h.username))`;
  // Hauptadministrator ist, wer das neue Portal eingerichtet hat
  const benutzerNeu = await uebertragen(tx, 'core.users', us, { hauptadmin: 'false' }, 'where h.id in (select id from _ue_neu)');
  await lade('core.user_roles');
  await tx`insert into core.user_roles (user_id, role_id)
           select u.id, r.role_id from _ue_user_roles r join _ue_users h on h.id = r.user_id join core.users u on u.id = h.id or lower(u.username) = lower(h.username)
           on conflict do nothing`;
  for (const t of ['core.zwei_faktor', 'core.zwei_faktor_codes']) await uebertragen(tx, t, await lade(t), {}, 'where h.user_id in (select id from _ue_neu)');

  // E-Mail-Protokoll (Auslöser sind aus, abhängige Zeilen deshalb ausdrücklich löschen)
  const mp = await lade('core.mail_protokoll');
  const ma = await lade('core.mail_antworten');
  await tx`delete from core.mail_antworten a using core.mail_protokoll p where p.id = a.protokoll_id and p.anwendung = any(${m.umzug.mailAnwendungen})`;
  await tx`delete from core.mail_protokoll where anwendung = any(${m.umzug.mailAnwendungen})`;
  const v = await versatz(tx, 'core.mail_protokoll');
  zeilen += await uebertragen(tx, 'core.mail_protokoll', mp, { id: `h.id + ${v}`, ursprung_id: `(select x.id + ${v} from _ue_mail_protokoll x where x.id = h.ursprung_id)` });
  zeilen += await uebertragen(tx, 'core.mail_antworten', ma.filter((s) => s !== 'id'), { protokoll_id: `h.protokoll_id + ${v}` });
  await zaehlerSetzen(tx, 'core.mail_protokoll');

  // Änderungsbelege nur ersetzen, wenn die Sicherung welche enthält
  if (basis.get('core.change_header')!.spalten.length) {
    const ch = await lade('core.change_header');
    const ci = await lade('core.change_item');
    await tx`delete from core.change_item i using core.change_header h where h.id = i.header_id and starts_with(h.table_name, ${`${m.id}.`})`;
    await tx`delete from core.change_header where starts_with(table_name, ${`${m.id}.`})`;
    const w = await versatz(tx, 'core.change_header');
    zeilen += await uebertragen(tx, 'core.change_header', ch, { id: `h.id + ${w}` });
    zeilen += await uebertragen(tx, 'core.change_item', ci.filter((s) => s !== 'id'), { header_id: `h.header_id + ${w}` });
    await zaehlerSetzen(tx, 'core.change_header');
  }
  return { benutzerNeu, benutzerVorhanden: vorhanden, zeilen };
}

/** Übernahme als Hintergrundauftrag mit Fortschritt */
export function uebernahmeStarten(z: Zugang, stand: string, modul: string, von: string, danach: (r: { sicherheitskopie: string }) => Promise<void>): Job {
  const m = modulFinden(modul);
  return starten('uebernahme', von, async (setze) => {
    setze('holen', 0, 'Sicherung wird geöffnet');
    const s = await Stand.oeffnen(z, stand);
    const v = await versionPruefen(s, modul);
    if (v.fehler) throw new BusinessError(v.fehler);

    const eigene = [...s.eintraege.keys()].filter((n) => n.startsWith(`${modul}.`));
    const gesamt = eigene.length + ersetzen(m).length + RECHTE.length + MAIL.length + BELEGE.length;
    let nr = 0;
    const basis = await basisLesen(s, m, true, (t) => setze('holen', nr++ / gesamt, t));
    const key = schluesselPruefen(basis);
    if (key) throw new BusinessError(key);
    const inhalt: Inhalt = { manifest: { ...s.manifest, schemas: [modul], tabellen: [] }, daten: {} };
    for (const n of eigene) {
      setze('holen', nr++ / gesamt, n);
      const t = await s.tabelle(n);
      inhalt.daten[n] = t.text;
      inhalt.manifest.tabellen.push({ name: t.name, spalten: t.spalten, zeilen: t.zeilen });
    }

    setze('einspielen', 0.1, 'Sicherheitskopie des jetzigen Stands');
    const vorher = await speichern(await sichern({ von, notiz: `Automatisch vor Übernahme aus ${stand}`, art: 'vor-ruecksicherung' }));
    setze('einspielen', 0.4, `${m.umzug.name} und zugehörige Einstellungen`);
    let b = { benutzerNeu: 0, benutzerVorhanden: [] as string[], zeilen: 0 };
    const r = await ruecksichern(inhalt, [modul], { zusatz: async (tx) => { b = await basisEinspielen(tx, m, basis); } });

    setze('einspielen', 0.9, 'Abschluss');
    verbindungenCacheLeeren();
    mappingCacheLeeren();
    await schalterLaden();
    await allesVerschluesseln(); // kam etwas im Klartext und dieses Portal hat einen Schlüssel: jetzt verschlüsseln
    await m.nachRuecksicherung?.();
    await danach({ sicherheitskopie: vorher.name });
    const nummern = await sql`select id, year, last_value from core.number_ranges where exists (select 1 from unnest(${m.umzug.nummernkreise}::text[]) p where starts_with(id, p)) order by id, year desc`;
    return {
      text: `${m.umzug.name} ist übernommen (Stand der Sicherung: ${new Date(s.manifest.erstellt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' })} Uhr). Sicherheitskopie des vorherigen Stands: ${vorher.name}.`,
      hinweise: [
        ...v.hinweise, ...r.hinweise,
        `${b.benutzerNeu} Benutzer neu angelegt. Sie melden sich mit ihrem bisherigen Kennwort an.`,
        ...(b.benutzerVorhanden.length ? [`Schon vorhanden, Kennwort hier unverändert: ${b.benutzerVorhanden.join(', ')}.`] : []),
      ],
      nummernkreise: nummern.map((n) => ({ id: n.id, jahr: n.year, stand: Number(n.last_value) })),
    };
  });
}
