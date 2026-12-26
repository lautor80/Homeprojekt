import { BusinessError } from '../../../../server/src/errors.js';
import { paperless, plAktiv, type Db, type Verein } from '../verein.js';
import { condense, dat } from '../format.js';
import { adrnrAusZuid } from '../kommunikation.js';
import { kopfLesen, manuellePosition, rechnungAnlegen, rgAenderbar } from './daten.js';
import { eigenerVereinAus } from '../sport/spielbericht.js';
import type { SbDaten } from '../sport/spielbericht-logik.js';
import { eigeneSeiten, einsaetzeZaehlen, gegnerSchluessel, istEigeneMannschaft, istJugend, istWinterhallenrunde, konkurrenzAusLiga } from './spieltag-anteile.js';
import { konkurrenzZurLiga } from '../sport/meldeliste.js';
import { vereinUndNummer } from '../sport/spielbericht-logik.js';

/**
 * Rechnungen ohne Hallenbuchung (z. B. „Teilnahme Winterhallenrunde“): eine Position für viele Personen,
 * je Person eine Rechnung. Personen sind Mitglieder oder Kunden (EP3 bzw. im Portal angelegt, ab 90.000.000).
 * Namen lassen sich als Text einfügen oder aus einem Bild (Zwischenablage) per Paperless-OCR lesen und werden
 * gegen Mitglieder und Kunden abgeglichen – die Entscheidung trifft der Benutzer.
 */

export interface Kandidat {
  key: string; art: 'M' | 'K'; name: string; kunde: string; adrnr: string; info: string; vorname: string; nachname: string;
  /** abweichender Zahler laut Mitgliederstamm (Schlüssel M:…) – Vorgabe für „Rechnung an“; fehlt, wenn die Person selbst zahlt */
  zahler?: string | null; zahlerName?: string | null;
}

const norm = (s: string) => s.toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 -]+/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s: string) => norm(s).split(/[ -]/).filter((t) => t.length > 1);

/** Levenshtein-Abstand (für Tippfehler aus der Texterkennung) */
export function abstand(a: string, b: string): number {
  if (a === b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
const gleich = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && abstand(a, b) <= 1);

/** Anzeigename eines Kunden: Vor- und Nachname, ohne beides die Firma (Einmalkunde nur mit Verein/Firma) */
export const kundenName = (x: { vorname?: string | null; nachname?: string | null; firma?: string | null }) =>
  condense(`${x.vorname ?? ''} ${x.nachname ?? ''}`) || condense(x.firma ?? '');

/** Mitglieder (ohne lange Ausgetretene) und Kunden ohne Mitgliedschaft */
export async function kandidaten(db: Db): Promise<Kandidat[]> {
  // abweichender Zahler (adrnrkih) wie bei der Platzbuchung (platz/logik.ts zahlerVon): an ihn geht die Rechnung
  const m = await db`select m.adrnr, m.vorname, m.nachname, m.ort, m.austritt::text as austritt, z.adrnr as z_adrnr, z.vorname as z_vorname, z.nachname as z_nachname
                       from tco.mitglieder m
                       left join tco.mitglieder z on z.adrnr = case when coalesce(trim(m.adrnrkih), '') ~ '^0*$' then null else trim(m.adrnrkih) end and z.adrnr <> m.adrnr
                      where m.austritt is null or m.austritt >= current_date - interval '2 years' order by m.nachname, m.vorname`;
  const k = await db`select distinct on (zuid) zuid, vorname, nachname, firma, wohnort, email from tco.kunden
                      where zuid not in (select zuid from tco.mitgliedera where zuid is not null) and coalesce(status, '') not in ('deleted')
                      order by zuid, zalias`;
  const name = (v: string | null, n: string | null) => condense(`${v ?? ''} ${n ?? ''}`);
  return [
    ...m.map((x) => ({
      key: `M:${x.adrnr}`, art: 'M' as const, adrnr: x.adrnr, name: name(x.vorname, x.nachname), kunde: name(x.vorname, x.nachname).toUpperCase(),
      vorname: x.vorname ?? '', nachname: x.nachname ?? '',
      info: `Mitglied${x.ort ? ` · ${x.ort}` : ''}${x.austritt ? ' · ausgetreten' : ''}`,
      zahler: x.z_adrnr ? `M:${x.z_adrnr}` : null, zahlerName: x.z_adrnr ? name(x.z_vorname, x.z_nachname) : null,
    })),
    ...k.filter((x) => kundenName(x)).map((x) => ({
      key: `K:${x.zuid}`, art: 'K' as const, adrnr: adrnrAusZuid(x.zuid), name: kundenName(x), kunde: kundenName(x).toUpperCase(),
      vorname: x.vorname ?? '', nachname: x.nachname ?? '',
      info: `${Number(x.zuid) >= 90_000_000 ? 'Kunde (Portal)' : 'EP3-Kunde'}${x.firma?.trim() && name(x.vorname, x.nachname) ? ` · ${condense(x.firma)}` : ''}${x.wohnort ? ` · ${x.wohnort}` : x.email ? ` · ${x.email}` : ''}`,
    })),
  ];
}

export interface Treffer { zeile: string; vorschlaege: (Kandidat & { punkte: number })[]; vorname: string; nachname: string }

/**
 * Rohtext (eingefügt oder aus der Texterkennung) in Namenszeilen zerlegen. Typische Aufstellungen wie
 * „1  Gross, Alexander (1, LK5,3)“ (nuLiga/Meldeliste): Rang vorne, Klammerzusätze (Position, LK) und
 * LK-Angaben werden entfernt. Enthalten mehrere Zeilen „Nachname, Vorname“, gelten Zeilen ohne Komma
 * als Überschrift (z. B. „TC Oberthal 1“) und werden übergangen.
 */
export function zeilenBereinigen(text: string): string[] {
  const roh = text.split(/\r?\n|;/)
    .map((z) => condense(z
      .replace(/\([^)]*\)?|\[[^\]]*\]?/g, ' ')                   // (1, LK5,3) bzw. abgeschnittene Klammer aus der OCR
      .replace(/\bLK\s*\d+(?:[.,]\d+)?\b/gi, ' ')                  // LK-Angaben ohne Klammer
      .replace(/^[\s\d.)\-•*|:]+/, '')                             // Rang/Aufzählung vorne
      .replace(/[\s\d.,|:]+$/, '')))                                // Reste hinten
    .filter((z) => tokens(z).length >= 1 && /[a-zäöüß]/i.test(z));
  const mitKomma = roh.filter((z) => /^[^,]+,\s*\S/.test(z));
  return mitKomma.length >= 2 ? mitKomma : roh;
}

/** Zeilen (eine Person je Zeile) gegen Mitglieder/Kunden abgleichen – beste Vorschläge zuerst */
export function namenAbgleichen(text: string, liste: Kandidat[]): Treffer[] {
  const zeilen = zeilenBereinigen(text);
  const vorbereitet = liste.map((k) => ({ k, vn: tokens(k.vorname), nn: tokens(k.nachname) }));
  const out: Treffer[] = [];
  const gesehen = new Set<string>();
  for (const zeile of zeilen) {
    // „Nachname, Vorname“ → „Vorname Nachname“
    const z = zeile.includes(',') ? zeile.split(',').map((t) => t.trim()).reverse().join(' ') : zeile;
    const t = tokens(z);
    if (!t.length || gesehen.has(t.join(' '))) continue;
    gesehen.add(t.join(' '));
    const bewertet = vorbereitet.map(({ k, vn, nn }) => {
      const nachnameOk = nn.length > 0 && nn.every((x) => t.some((y) => gleich(x, y)));
      const vornameOk = vn.length > 0 && vn.some((x) => t.some((y) => gleich(x, y)));
      const initial = vn.length > 0 && t.some((y) => y.length === 1 || y[0] === vn[0][0]);
      let punkte = 0;
      if (nachnameOk && vornameOk) punkte = t.length === vn.length + nn.length ? 100 : 90;
      else if (nachnameOk && initial) punkte = 70;
      else if (nachnameOk) punkte = 50;
      else if (vornameOk && t.length === 1) punkte = 20;
      return { ...k, punkte };
    }).filter((x) => x.punkte >= 50).sort((a, b) => b.punkte - a.punkte || (a.art === 'M' ? -1 : 1) || a.name.localeCompare(b.name, 'de'));
    const teile = z.split(' ');
    out.push({ zeile, vorschlaege: bewertet.slice(0, 5), vorname: teile.length > 1 ? teile.slice(0, -1).join(' ') : '', nachname: teile[teile.length - 1] ?? '' });
  }
  return out;
}

// ---------------------------------------------------------------- aus einem Spielbericht der Winterhallenrunde

export interface SammelSpieltag {
  id: number; datum: string; uhrzeit: string | null; liga: string; heim: string; gast: string; status: string;
  /** Mannschaft (Konkurrenz aus der Liga, z. B. „Herren 40“) */
  mannschaft: string;
  /** eigene Mannschaft(en) – TC Oberthal bzw. SG mit Oberthal */
  eigene: string[]; spieler: number; einzel: number; doppel: number;
}

/**
 * Spieler aus der Meldeliste des Gegners, die nicht auch in unserer stehen (Saison, Verein, Konkurrenz zur Liga) – sie werden
 * nie abgerechnet, auch wenn sie im Spielbericht auf unserer Seite stehen (z. B. Spalten vertauscht)
 */
/** eigener Verein: Name aus den Stammdaten (TC Oberthal), sonst der Verein, der in den meisten Spieltagen vorkommt */
export async function eigenerVerein(db: Db): Promise<string | null> {
  const [v] = await db`select name from tco.verein where id = 1`;
  const name = String(v?.name ?? '').replace(/\s+/g, ' ').trim();
  const teams = await db`select heim, gast from tco.sb_spieltage`;
  const alle = teams.flatMap((t) => [t.heim as string, t.gast as string]);
  // nur wenn der Stammdaten-Name in den Spieltagen vorkommt (sonst z. B. „TC Oberthal e.V.“)
  return name && alle.some((t) => istEigeneMannschaft(t, name)) ? name : eigenerVereinAus(alle);
}

export async function gegnerSpieler(db: Db, s: { saison: string; liga: string; heim: string; gast: string }, seiten: ('a' | 'b')[]): Promise<Set<string>> {
  const listen = await db`select l.id, l.verein, l.konkurrenz from tco.sb_meldelisten l where l.saison = ${s.saison}`;
  const liste = (team: string) => konkurrenzZurLiga(s.liga, listen.filter((l) => String(l.verein).toLowerCase() === vereinUndNummer(team).verein.toLowerCase()) as never as { id: number; konkurrenz: string }[]);
  const spieler = async (teams: string[]) => {
    const ids = teams.map(liste).filter((l): l is { id: number; konkurrenz: string } => !!l).map((l) => l.id);
    return ids.length ? (await db`select id_nr, vorname, nachname from tco.sb_meldespieler where liste_id = any(${ids}::int[])`) as never as { id_nr: string | null; vorname: string; nachname: string }[] : [];
  };
  const eigen = seiten.map((x) => (x === 'a' ? s.heim : s.gast));
  const fremd = (['a', 'b'] as const).filter((x) => !seiten.includes(x)).map((x) => (x === 'a' ? s.heim : s.gast));
  return fremd.length ? gegnerSchluessel(await spieler(fremd), await spieler(eigen)) : new Set();
}

/**
 * Spieltage der Winterhallenrunde (1.10.–30.4.) mit Spielbericht, in denen eine eigene Mannschaft (auch SG) gespielt hat –
 * ohne bereits verrechnete (`sb_spieltage.verrechnet_am`) und ohne Jugendmannschaften (für Mitglieder immer kostenlos).
 * Gezählt werden nur Spieler der eigenen Seite, nie Spieler aus der Meldeliste des Gegners.
 */
export async function sammelSpieltage(db: Db): Promise<SammelSpieltag[]> {
  const verein = await eigenerVerein(db);
  const rows = await db`select s.id, s.saison, s.datum::text as datum, s.uhrzeit::text as uhrzeit, s.liga, s.heim, s.gast, b.status, b.daten
                          from tco.sb_spieltage s join tco.sb_berichte b on b.spieltag_id = s.id
                         where s.verrechnet_am is null
                         order by s.datum desc, s.uhrzeit nulls last, s.id`;
  const out: SammelSpieltag[] = [];
  for (const r of rows) {
    if (!istWinterhallenrunde(r.datum as string) || istJugend(r.liga as string)) continue;
    const seiten = eigeneSeiten(r.heim as string, r.gast as string, verein);
    if (!seiten.length) continue;
    const e = einsaetzeZaehlen(r.daten as SbDaten, seiten, 'beide', await gegnerSpieler(db, r as never, seiten));
    if (!e.length) continue;
    out.push({
      id: r.id as number, datum: r.datum as string, uhrzeit: (r.uhrzeit ?? null) as string | null, liga: r.liga as string,
      heim: r.heim as string, gast: r.gast as string, status: r.status as string, mannschaft: konkurrenzAusLiga(r.liga as string),
      eigene: seiten.map((x) => (x === 'a' ? r.heim : r.gast) as string), spieler: e.length,
      einzel: e.reduce((x, y) => x + y.einzel, 0), doppel: e.reduce((x, y) => x + y.doppel, 0),
    });
    if (out.length >= 300) break;
  }
  return out;
}

/** Text des Spielberichts (wie Titel des Spielbericht-PDFs) – Positionstext der Rechnung, höchstens 80 Zeichen */
export const spielberichtText = (datum: string, heim: string, gast: string) => `Spielbericht ${dat(datum)} ${heim} - ${gast}`.slice(0, 80);

/** spieler/spielerName: Schlüssel und Name im Spielbericht – der Dialog gibt sie beim Buchen zurück (Kontrolle Winterhallenrunde) */
export interface SpieltagTreffer extends Treffer { gewicht: number; einzel: number; doppel: number; spieler: string; spielerName: string }

/**
 * Spieler der eigenen Mannschaft(en) eines Spieltags mit ihren Einsätzen (Gewicht für die Kostenaufteilung). Zuordnung
 * zum Mitglied über die ID-Nr. aus nuLiga (Spielerdaten), sonst über den Namen wie bei der Namensliste.
 */
export async function spieltagPersonen(db: Db, id: number) {
  const [s] = await db`select s.id, s.saison, s.datum::text as datum, s.liga, s.heim, s.gast, s.verrechnet_am, b.daten
                         from tco.sb_spieltage s join tco.sb_berichte b on b.spieltag_id = s.id where s.id = ${id}`;
  if (!s) throw new BusinessError('Zu diesem Spieltag gibt es keinen Spielbericht.', 404);
  if (s.verrechnet_am) throw new BusinessError('Dieser Spieltag ist bereits verrechnet.');
  if (!istWinterhallenrunde(s.datum as string)) throw new BusinessError('Der Spieltag liegt nicht in der Winterhallenrunde (1.10. bis 30.4.).');
  if (istJugend(s.liga as string)) throw new BusinessError('Jugendmannschaften werden nicht abgerechnet – für Mitglieder ist die Winterhallenrunde kostenlos.');
  const seiten = eigeneSeiten(s.heim as string, s.gast as string, await eigenerVerein(db));
  if (!seiten.length) throw new BusinessError('In diesem Spieltag spielt keine Mannschaft des TC Oberthal bzw. einer Spielgemeinschaft.');
  const gegner = await gegnerSpieler(db, s as never, seiten);
  const einsaetze = einsaetzeZaehlen(s.daten as SbDaten, seiten, 'beide', gegner);
  // zur Meldung: Spieler auf unserer Seite, die zum Gegner gehören und deshalb nicht übernommen werden
  const ausgelassen = einsaetzeZaehlen(s.daten as SbDaten, seiten).filter((e) => !einsaetze.some((x) => x.key === e.key)).map((e) => e.name);
  if (!einsaetze.length) {
    throw new BusinessError(ausgelassen.length
      ? `Auf unserer Seite stehen nur Spieler aus der Meldeliste des Gegners (${ausgelassen.join(', ')}) – bitte den Spielbericht prüfen.`
      : 'Im Spielbericht sind keine Spieler eingetragen.');
  }
  const ids = einsaetze.map((e) => e.id_nr).filter((x): x is string => !!x);
  const perId = new Map<string, string>(ids.length
    ? (await db`select a.id_nr, m.adrnr from tco.mitgliedera a join tco.mitglieder m on m.adrnr = a.adrnr where a.id_nr = any(${ids})`)
      .map((r) => [r.id_nr as string, r.adrnr as string] as [string, string])
    : []);
  const liste = await kandidaten(db);
  const treffer: SpieltagTreffer[] = einsaetze.map((e) => {
    const info = [e.einzel && `${e.einzel}× Einzel`, e.doppel && `${e.doppel}× Doppel`].filter(Boolean).join(', ');
    const zeile = `${e.name} (${info})`;
    const adrnr = e.id_nr ? perId.get(e.id_nr) : undefined;
    const k = adrnr ? liste.find((x) => x.key === `M:${adrnr}`) : undefined;
    const basis: Treffer = k
      ? { zeile, vorschlaege: [{ ...k, punkte: 100 }], vorname: k.vorname, nachname: k.nachname }
      : { ...(namenAbgleichen(e.name, liste)[0] ?? { vorschlaege: [], vorname: '', nachname: e.name }), zeile };
    return { ...basis, gewicht: e.einsaetze, einzel: e.einzel, doppel: e.doppel, spieler: e.key, spielerName: e.name };
  });
  return { ausgelassen, titel: `${konkurrenzAusLiga(s.liga as string)}: ${s.heim} – ${s.gast}`, datum: s.datum as string, positionstext: spielberichtText(s.datum as string, s.heim as string, s.gast as string), treffer };
}

export const BELEG_TITEL = 'Sammelrechnung Namensliste';

/**
 * Bild (z. B. Screenshot einer Mannschaftsaufstellung) in Paperless ablegen und den erkannten Text lesen.
 * Das Dokument bleibt erhalten (DOKID), damit es erneut gelesen und mit den Rechnungspositionen verknüpft
 * werden kann; wird die Sammelrechnung verworfen, kennzeichnet der Dialog es mit dem Tag „verworfen“ (belegVerwerfen).
 */
export async function bildLesen(v: Verein, bild: Buffer, mime: string): Promise<{ text: string; docId: number }> {
  if (!plAktiv(v)) throw new BusinessError('Für die Texterkennung aus Bildern wird Paperless benötigt (Administration → Schnittstellen).');
  if (!/^image\/(png|jpe?g|webp|gif|tiff)$/.test(mime)) throw new BusinessError('Bitte ein Bild (PNG, JPG, WEBP, GIF, TIFF) einfügen.');
  const pl = paperless(v);
  const endung = mime.split('/')[1].replace('jpeg', 'jpg');
  const jetzt = new Date();
  const titel = `${BELEG_TITEL} ${jetzt.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' })} ${jetzt.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' })}`;
  const task = await pl.upload(bild, `sammelrechnung-${jetzt.getTime()}.${endung}`, { title: titel, mime });
  const id = await pl.warteAufDokument(task, 60, 1000);
  if (!id) throw new BusinessError('Die Texterkennung dauert zu lange – bitte in einer Minute die DOKID des Belegs eingeben und „Lesen“ wählen.');
  const d = await pl.dokument(id);
  return { text: String(d.content ?? ''), docId: id };
}

/** vorhandenen Paperless-Beleg (DOKID) erneut lesen – Text der Texterkennung */
export async function belegLesen(v: Verein, id: number): Promise<{ text: string; titel: string; docId: number }> {
  if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (Administration → Schnittstellen).');
  const d = await paperless(v).dokument(id).catch(() => null);
  if (!d) throw new BusinessError(`Paperless-Dokument ${id} nicht gefunden.`, 404);
  const text = String(d.content ?? '');
  if (!text.trim()) throw new BusinessError(`Paperless-Dokument ${id} enthält (noch) keinen erkannten Text – die Texterkennung läuft eventuell noch.`);
  return { text, titel: String(d.title ?? ''), docId: id };
}

/** Tag für Belege, die nicht verwendet wurden – in Paperless von Hand zu löschen */
export const VERWORFEN_TAG = 'verworfen';

/**
 * Nicht verwendeten Beleg als verworfen kennzeichnen – nur eigene Namenslisten, die noch an keiner Position hängen.
 * Das Portal löscht in Paperless nichts (sein Benutzer braucht kein Löschrecht): Der Beleg bekommt den Tag „verworfen“
 * und eine Notiz; weggeräumt wird er in Paperless von Hand.
 */
export async function belegVerwerfen(db: Db, v: Verein, id: number, benutzer?: string) {
  if (!plAktiv(v)) return;
  const [verknuepft] = await db`select 1 from tco.rgpos where beleg_doc_id = ${id} limit 1`;
  if (verknuepft) return;
  const pl = paperless(v);
  const d = await pl.dokument(id).catch(() => null);
  if (!d || !String(d.title ?? '').startsWith(BELEG_TITEL)) return;
  await pl.tagHinzufuegen(id, VERWORFEN_TAG);
  const heute = new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
  await pl.notizAnlegen(id, `Sammelrechnung verworfen am ${heute}${benutzer ? ` durch ${benutzer}` : ''} – Beleg wird nicht verwendet und kann in Paperless gelöscht werden.`);
}

export interface NeuerKunde {
  firma?: string | null; vorname?: string | null; nachname?: string | null; email?: string | null; telefon?: string | null;
  strasse?: string | null; plz?: string | null; ort?: string | null;
}
export interface Empfaenger { key?: string | null; neu?: NeuerKunde | null }

/** Eingaben eines (Einmal-)Kunden bereinigen und prüfen: Nachname oder Firma ist Pflicht */
export function kundeBereinigen(n: NeuerKunde) {
  const t = (x: string | null | undefined) => condense(x ?? '') || null;
  const d = { firma: t(n.firma), vorname: t(n.vorname), nachname: t(n.nachname), email: n.email?.trim() || null, telefon: t(n.telefon),
              strasse: t(n.strasse), plz: t(n.plz), ort: t(n.ort) };
  if (!d.nachname && !d.firma) throw new BusinessError('Für einen Kunden bitte mindestens den Nachnamen oder den Verein/die Firma angeben.');
  return d;
}

/** Kunde im Portal anlegen (ohne Benutzer) – Nummernkreis wie bei Registrierungen (ab 90.000.000) */
export async function kundeAnlegen(tx: Db, n: NeuerKunde): Promise<Kandidat> {
  const d = kundeBereinigen(n);
  const [{ nr }] = await tx`select core.next_number('TCO_KUNDE', 0)::bigint as nr`;
  const zuid = String(90_000_000 + Number(nr));
  await tx`insert into tco.kunden (zuid, zalias, status, email, firma, vorname, nachname, strasse, plz, wohnort, telefonnummer)
           values (${zuid}, ${`portal-${zuid}`}, 'portal', ${d.email}, ${d.firma}, ${d.vorname}, ${d.nachname},
                   ${d.strasse}, ${d.plz}, ${d.ort}, ${d.telefon})`;
  const name = kundenName(d);
  return { key: `K:${zuid}`, art: 'K', adrnr: adrnrAusZuid(zuid), name, kunde: name.toUpperCase(), vorname: d.vorname ?? '', nachname: d.nachname ?? '', info: 'Kunde (Portal)' };
}

/**
 * Anschrift eines im Portal angelegten Kunden (Nummernkreis ab 90.000.000, z. B. Einmalkunde) ändern – EP3-Kunden kommen aus
 * dem Buchungssystem und Mitglieder aus der Mitgliederverwaltung, sie werden dort gepflegt. Der Name, unter dem die Person in
 * der App „Rechnungen verwalten“ geführt wird (Rechnungen), bleibt; Rechnungen lesen die Anschrift beim Druck.
 */
export async function kundeAendern(tx: Db, adrnr: string, n: NeuerKunde) {
  if (!/^99\d{8}$/.test(adrnr) || Number(adrnr.slice(2)) < 90_000_000) {
    throw new BusinessError('Die Anschrift lässt sich hier nur für Kunden ändern, die im Portal angelegt wurden. Mitglieder bitte in der Mitgliederverwaltung pflegen.');
  }
  const d = kundeBereinigen(n);
  const zuid = String(Number(adrnr.slice(2)));
  const r = await tx`update tco.kunden set firma = ${d.firma}, vorname = ${d.vorname}, nachname = ${d.nachname}, strasse = ${d.strasse}, plz = ${d.plz},
                                           wohnort = ${d.ort}, email = ${d.email}, telefonnummer = ${d.telefon}
                      where zuid = ${zuid} returning zuid`;
  if (!r.length) throw new BusinessError(`Kunde ${zuid} nicht gefunden.`, 404);
}

export async function kandidatLesen(tx: Db, key: string): Promise<Kandidat> {
  const [art, id] = key.split(':');
  if (art === 'M') {
    const [m] = await tx`select adrnr, vorname, nachname from tco.mitglieder where adrnr = ${id}`;
    if (!m) throw new BusinessError(`Mitglied ${id} nicht gefunden.`);
    const name = condense(`${m.vorname ?? ''} ${m.nachname ?? ''}`);
    return { key, art: 'M', adrnr: m.adrnr, name, kunde: name.toUpperCase(), vorname: m.vorname ?? '', nachname: m.nachname ?? '', info: 'Mitglied' };
  }
  if (art === 'K') {
    const [k] = await tx`select zuid, vorname, nachname, firma from tco.kunden where zuid = ${id} order by zalias limit 1`;
    if (!k) throw new BusinessError(`Kunde ${id} nicht gefunden.`);
    const name = kundenName(k);
    return { key, art: 'K', adrnr: adrnrAusZuid(k.zuid), name, kunde: name.toUpperCase(), vorname: k.vorname ?? '', nachname: k.nachname ?? '', info: 'Kunde' };
  }
  throw new BusinessError(`Ungültige Auswahl ${key}.`);
}

/**
 * Je Empfänger eine Rechnung mit der Position anlegen – oder an eine noch offene Rechnung
 * („In Bearbeitung“) derselben Person anhängen. Die Rechnung trägt die Adressnummer direkt.
 */
/** Rechnungen einer Person, denen eine Position zugeordnet werden könnte (änderbar) bzw. die schon existieren */
export interface PersonRechnung { rgnr: string; status: string; betrag: number; angelegt_am: string | null; versendet: string | null; aenderbar: boolean }

export async function rechnungenZuPersonen(db: Db, keys: string[]): Promise<Record<string, PersonRechnung[]>> {
  const out: Record<string, PersonRechnung[]> = {};
  for (const key of [...new Set(keys)].slice(0, 300)) {
    const k = await kandidatLesen(db, key).catch(() => null);
    if (!k) { out[key] = []; continue; }
    const rows = await db`select rgnr_txt, status, betrag::float8 as betrag, angelegt_am::text as angelegt_am, versendet::text as versendet
                            from tco.rgkopf
                           where (adrnr = ${k.adrnr} or (adrnr is null and upper(trim(kunde)) = ${k.kunde}))
                             and status not in ('4', '6', '7')
                           order by rgnr_txt desc limit 20`;
    out[key] = rows.map((r) => ({
      rgnr: r.rgnr_txt as string, status: r.status as string, betrag: Number(r.betrag), angelegt_am: r.angelegt_am as string | null,
      versendet: r.versendet as string | null, aenderbar: rgAenderbar({ status: r.status as string, versendet: r.versendet as string | null }),
    }));
  }
  return out;
}

/**
 * Je Empfänger die Position anlegen – auf eine gewählte bestehende Rechnung der Person (`rgnr`),
 * auf eine neue Rechnung (`rgnr: 'NEU'`) oder (ohne Angabe) wie bisher je nach `anhaengen`.
 * `preis` je Empfänger überschreibt den Einzelpreis (Splitbuchung: Gesamtbetrag auf Personen verteilt).
 */
export async function sammelRechnungen(tx: Db, d: {
  /** zahler: Hauptzahler (Schlüssel M:/K:) – die Position kommt mit „für <Person>“ auf dessen Rechnung; rgnr meint dann dessen Rechnung */
  empfaenger: (Empfaenger & { rgnr?: string | null; preis?: number | null; zahler?: string | null; spieler?: string | null; spielerName?: string | null })[];
  position: { prod_key: string; beschreibung?: string | null; menge: number; preis?: number | null }; anhaengen: boolean;
  belegDocId?: number | null;
  /** Personen aus diesem Spielbericht übernommen: Spieltag als verrechnet kennzeichnen (wird nicht erneut angeboten) */
  spieltagId?: number | null;
  /** Spieler des Spieltags, die bewusst nicht abgerechnet werden (mit Grund) – erscheinen in der Kontrolle als „ausgelassen“ */
  ausgelassen?: { spieler: string; spielerName: string; grund?: string | null }[];
  benutzer?: string;
}) {
  if (!d.empfaenger.length) throw new BusinessError('Bitte mindestens eine Person auswählen.');
  const ergebnis: { name: string; rgnr: string; neu: boolean; kundeNeu: boolean; betrag: number; zahler?: string }[] = [];
  const doppelt = new Set<string>();
  /** in diesem Lauf verwendete Rechnung je Rechnungsempfänger – Kinder desselben Hauptzahlers kommen auf EINE Rechnung */
  const jeEmpfaenger = new Map<string, string>();
  for (const e of d.empfaenger) {
    const k = e.key ? await kandidatLesen(tx, e.key) : e.neu ? await kundeAnlegen(tx, e.neu) : null;
    if (!k) continue;
    if (doppelt.has(k.adrnr)) continue;
    doppelt.add(k.adrnr);
    // Rechnungsempfänger: die Person selbst oder ihr Hauptzahler
    const z = e.zahler && e.zahler !== k.key ? await kandidatLesen(tx, e.zahler) : null;
    const an = z ?? k;
    let rgnr: string | null = null;
    if (e.rgnr && e.rgnr !== 'NEU') {
      // gewählte Rechnung muss zum Rechnungsempfänger gehören und noch Positionen aufnehmen
      const [r] = await tx`select rgnr_txt from tco.rgkopf where rgnr_txt = ${e.rgnr} and (adrnr = ${an.adrnr} or (adrnr is null and upper(trim(kunde)) = ${an.kunde}))`;
      if (!r) throw new BusinessError(`Rechnung ${e.rgnr} gehört nicht zu ${an.name}.`);
      if (!rgAenderbar(await kopfLesen(tx, e.rgnr))) throw new BusinessError(`Rechnung ${e.rgnr} (${an.name}) nimmt keine Positionen mehr auf.`);
      rgnr = e.rgnr;
      await tx`update tco.rgkopf set adrnr = ${an.adrnr} where rgnr_txt = ${rgnr} and adrnr is null`;
    } else if (jeEmpfaenger.has(an.adrnr)) {
      // der Rechnungsempfänger hat in diesem Lauf schon eine Rechnung (eigene Position oder die eines Kindes): dieselbe verwenden
      rgnr = jeEmpfaenger.get(an.adrnr)!;
    } else if (!e.rgnr && d.anhaengen) {
      const [r] = await tx`select rgnr_txt from tco.rgkopf where adrnr = ${an.adrnr} and status = '1' order by rgnr_txt desc limit 1`;
      if (r && rgAenderbar(await kopfLesen(tx, r.rgnr_txt))) rgnr = r.rgnr_txt;
    }
    const neu = !rgnr;
    if (!rgnr) {
      rgnr = await rechnungAnlegen(tx, an.kunde);
      await tx`update tco.rgkopf set adrnr = ${an.adrnr} where rgnr_txt = ${rgnr}`;
    }
    jeEmpfaenger.set(an.adrnr, rgnr);
    const preisJe = e.preis ?? null;
    const p = await manuellePosition(tx, rgnr, preisJe !== null ? { ...d.position, preis: preisJe } : d.position, { preisVorgabe: preisJe !== null });
    // auf der Rechnung des Hauptzahlers steht, für wen die Position ist (wie „für <Spieler>“ bei der Platzbuchung)
    if (z) await tx`update tco.rgpos set description = left(${`für ${k.name} – `} || coalesce(description, ''), 80) where rgnr_txt = ${rgnr} and rgpos = ${p.rgpos}`;
    if (d.belegDocId) await tx`update tco.rgpos set beleg_doc_id = ${d.belegDocId} where rgnr_txt = ${rgnr} and rgpos = ${p.rgpos}`;
    ergebnis.push({ name: k.name, rgnr, neu, kundeNeu: !e.key, betrag: p.betrag, ...(z ? { zahler: z.name } : {}) });
    // Kontrolle Winterhallenrunde: festhalten, auf welcher Position der Einsatz dieses Spielers abgerechnet ist
    if (d.spieltagId && e.spieler) {
      await tx`insert into tco.sb_verrechnung (spieltag_id, spieler_key, spieler, stand, adrnr, zahler_adrnr, rgnr_txt, rgpos, betrag, angelegt_von)
               values (${d.spieltagId}, ${e.spieler}, ${e.spielerName || k.name}, 'A', ${k.adrnr}, ${z?.adrnr ?? null}, ${rgnr}, ${p.rgpos}, ${p.betrag}, ${d.benutzer ?? null})
               on conflict (spieltag_id, spieler_key) do nothing`;
    }
  }
  if (d.spieltagId && ergebnis.length) {
    for (const a of d.ausgelassen ?? []) {
      await tx`insert into tco.sb_verrechnung (spieltag_id, spieler_key, spieler, stand, grund, angelegt_von)
               values (${d.spieltagId}, ${a.spieler}, ${a.spielerName}, 'X', ${a.grund?.trim() || null}, ${d.benutzer ?? null})
               on conflict (spieltag_id, spieler_key) do nothing`;
    }
  }
  if (d.spieltagId && ergebnis.length) {
    const rgnr = [...new Set(ergebnis.map((e) => e.rgnr))].sort();
    const [ok] = await tx`update tco.sb_spieltage set verrechnet_am = now(), verrechnet_von = ${d.benutzer ?? null}, verrechnet_rgnr = ${rgnr}
                           where id = ${d.spieltagId} and verrechnet_am is null returning id`;
    if (!ok) throw new BusinessError('Dieser Spieltag ist bereits verrechnet – bitte den Dialog neu öffnen.');
  }
  return ergebnis;
}
