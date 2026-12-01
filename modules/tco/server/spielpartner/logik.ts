/**
 * Spielpartner finden – Daten: Gesuche, Zusagen, Spielerprofile, Anfragen. Die Regeln ohne Datenbank stehen in regeln.ts.
 * Tabellen: tco.sp_gesuche, tco.sp_zusagen, tco.sp_profile, tco.sp_anfragen (Migration 123_spielpartner.sql).
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { addTage, dat } from '../format.js';
import { kontaktLesen } from '../kommunikation.js';
import { ichLesen, jetzt, tagLesen, type Ich } from '../platz/logik.js';
import type { Db } from '../verein.js';
import {
  abgelaufen, darfOrt, gemeinsameZeiten, gesuchtBegrenzen, kurzName, ORT_TEXT, SPIELFORM_TEXT, terminFehler, uhrzeit, verfuegbar, verfuegbarText, wesentlichGeaendert,
  tagBuchbar, zeitenAusText, zeitenOrdnen, zeitenText, type Ort, type Spielform, type Verfuegbar,
} from './regeln.js';

/** SQL-Baustein (Bedingung) für die Lesefunktionen */
type Teil = ReturnType<Db['unsafe']>;

export const MAX_OFFEN = 5;
export const FLEX_TAGE = 14;
export const FLEX_MAX = 60;

export interface Wer { benutzerId: string; adrnr: string; name: string; mitglied: boolean; lk: number | null; ich: Ich }
/** Nachricht an einen Benutzer (Push und E-Mail) – verschickt wird nach der Transaktion */
export interface Nachricht { benutzerId: string; adrnr: string; betreff: string; text: string }
export interface Kontakt { telefon: string; email: string }
export interface Schalter { extern: boolean; pruefung: boolean }

export async function werLesen(db: Db, benutzerId: string | undefined): Promise<Wer> {
  const ich = benutzerId ? await ichLesen(db, benutzerId) : null;
  if (!ich) throw new BusinessError('Ihr Benutzer ist weder einem Mitglied noch einem Hallennutzer zugeordnet – „Spielpartner finden“ ist damit nicht möglich.', 403);
  const [m] = await db`select m.vorname, m.nachname, e.lk::float8 as lk
                         from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr
                         left join tco.mitgliedera e on e.adrnr = a.adrnr
                        where a.benutzer_id = ${ich.benutzerId}`;
  if (m) return { benutzerId: ich.benutzerId, adrnr: ich.adrnr, name: kurzName(m.vorname, m.nachname), mitglied: true, lk: m.lk == null ? null : Number(m.lk), ich };
  const teile = ich.name.split(' ');
  return { benutzerId: ich.benutzerId, adrnr: ich.adrnr, name: kurzName(teile.slice(0, -1).join(' ') || ich.name, teile.length > 1 ? teile[teile.length - 1] : ''), mitglied: false, lk: null, ich };
}

async function kontakt(db: Db, adrnr: string): Promise<Kontakt> {
  const k = await kontaktLesen(db, adrnr);
  return { telefon: k?.telefon || k?.mobil || '', email: k?.email || '' };
}

const terminText = (g: { datum: string | null; von: number | null; bis: number | null; zeit_text: string }) =>
  (g.datum ? `${dat(g.datum)}, ${uhrzeit(g.von ?? 0)}–${uhrzeit(g.bis ?? 0)} Uhr` : `flexibel (${g.zeit_text})`);
const gesuchText = (g: GesuchZeile) => `${SPIELFORM_TEXT[g.spielform]}, ${terminText(g)}, ${ORT_TEXT[g.ort]}`;

interface GesuchZeile {
  id: number; benutzer_id: string; adrnr: string; name: string; mitglied: boolean; spielform: Spielform; gesucht: number;
  datum: string | null; von: number | null; bis: number | null; zeit_text: string; gueltig_bis: string; ort: Ort;
  lk_von: number | null; lk_bis: number | null; nachricht: string; kontakt_zeigen: boolean; status: 'OFFEN' | 'VERGEBEN' | 'ZURUECK';
  lk: number | null; angenommen: number;
}
interface ZusageZeile {
  id: number; gesuch_id: number; benutzer_id: string; adrnr: string; name: string; mitglied: boolean; nachricht: string;
  kontakt_zeigen: boolean; status: 'OFFEN' | 'ANGENOMMEN' | 'ABGELEHNT' | 'ZURUECK'; lk: number | null;
}

const gesucheLesen = (db: Db, wo: Teil) => db<GesuchZeile[]>`
  select g.id::int as id, g.benutzer_id, g.adrnr, g.name, g.mitglied, g.spielform, g.gesucht, g.datum::text as datum, g.von, g.bis, g.zeit_text,
         g.gueltig_bis::text as gueltig_bis, g.ort, g.lk_von::float8 as lk_von, g.lk_bis::float8 as lk_bis, g.nachricht, g.kontakt_zeigen, g.status,
         case when g.mitglied then e.lk::float8 end as lk,
         (select count(*)::int from tco.sp_zusagen z where z.gesuch_id = g.id and z.status = 'ANGENOMMEN') as angenommen
    from tco.sp_gesuche g left join tco.mitgliedera e on e.adrnr = g.adrnr
   where ${wo}
   order by g.datum nulls last, g.von, g.id`;

const zusagenLesen = (db: Db, wo: Teil) => db<ZusageZeile[]>`
  select z.id::int as id, z.gesuch_id::int as gesuch_id, z.benutzer_id, z.adrnr, z.name, z.mitglied, z.nachricht, z.kontakt_zeigen, z.status,
         case when z.mitglied then e.lk::float8 end as lk
    from tco.sp_zusagen z left join tco.mitgliedera e on e.adrnr = z.adrnr
   where ${wo}
   order by z.id`;

/** öffentliche Sicht auf ein Gesuch – ohne Adressnummer und Benutzer */
const sicht = (g: GesuchZeile) => ({
  id: g.id, name: g.name, lk: g.lk, mitglied: g.mitglied, spielform: g.spielform, gesucht: g.gesucht, angenommen: g.angenommen,
  datum: g.datum, von: g.von == null ? null : uhrzeit(g.von), bis: g.bis == null ? null : uhrzeit(g.bis), zeit_text: g.zeit_text,
  gueltig_bis: g.gueltig_bis, ort: g.ort, lk_von: g.lk_von, lk_bis: g.lk_bis, nachricht: g.nachricht, status: g.status,
});

// ---------------------------------------------------------------- Übersicht
export async function uebersicht(db: Db, wer: Wer, s: Schalter) {
  const j = jetzt();
  const gestern = addTage(j.datum, -1);
  const alle = await gesucheLesen(db, db`g.status in ('OFFEN', 'VERGEBEN') and g.gueltig_bis >= ${gestern}`);
  const ids = alle.map((g) => g.id);
  const zus = ids.length ? await zusagenLesen(db, db`z.gesuch_id = any(${ids}::bigint[]) and z.status <> 'ZURUECK'`) : [];
  const meineZusage = new Map(zus.filter((z) => z.benutzer_id === wer.benutzerId).map((z) => [z.gesuch_id, z]));

  const offen = alle
    .filter((g) => g.benutzer_id !== wer.benutzerId && g.status === 'OFFEN' && !abgelaufen(g, j.datum, j.min))
    .filter((g) => darfOrt(g.ort, wer.mitglied, s.extern) && (g.mitglied || s.extern))
    .map((g) => ({ ...sicht(g), meine_zusage: meineZusage.get(g.id)?.status ?? null }));

  const meine = [];
  for (const g of alle.filter((x) => x.benutzer_id === wer.benutzerId)) {
    const liste = [];
    for (const z of zus.filter((x) => x.gesuch_id === g.id)) {
      liste.push({
        id: z.id, name: z.name, lk: z.lk, mitglied: z.mitglied, nachricht: z.nachricht, status: z.status,
        kontakt: z.status === 'ANGENOMMEN' && z.kontakt_zeigen ? await kontakt(db, z.adrnr) : null,
      });
    }
    meine.push({ ...sicht(g), abgelaufen: abgelaufen(g, j.datum, j.min), kontakt_zeigen: g.kontakt_zeigen, zusagen: liste });
  }

  const zugesagt = [];
  for (const z of meineZusage.values()) {
    const g = alle.find((x) => x.id === z.gesuch_id);
    if (!g) continue;
    zugesagt.push({
      id: z.id, status: z.status, nachricht: z.nachricht, gesuch: sicht(g),
      kontakt: z.status === 'ANGENOMMEN' && g.kontakt_zeigen ? await kontakt(db, g.adrnr) : null,
    });
  }
  return { ich: { name: wer.name, lk: wer.lk, mitglied: wer.mitglied }, gesuche: offen, meine, zugesagt };
}

// ---------------------------------------------------------------- Verfügbarkeit (keine Reservierung)
export async function verfuegbarLesen(db: Db, wer: Wer, datum: string, von: number, bis: number, ort: Ort): Promise<Verfuegbar & { text: string }> {
  const j = jetzt();
  const v = verfuegbar(await tagLesen(db, datum, wer.ich), ort, von, bis, { datum, heute: j.datum, jetztMin: j.min });
  return { ...v, text: verfuegbarText(v, ort) };
}

/**
 * Tageskalender für das Gesuch (wie „Platz buchen“): nur Plätze, die an diesem Tag buchbar sind – geöffnet, im
 * Buchungsvorlauf – und die die Person nutzen darf (Hallennutzer: nur Halle). Fremde Buchungen ohne Namen.
 */
export async function tagFuerGesuch(db: Db, wer: Wer, datum: string, s: Schalter) {
  const j = jetzt();
  const alle = (await tagLesen(db, datum, wer.ich)).filter((p) => darfOrt(p.art as Ort, wer.mitglied, s.extern));
  const plaetze = alle.filter((p) => tagBuchbar(p, { datum, heute: j.datum }));
  const hinweis = plaetze.length ? null
    : datum < j.datum ? 'Der Tag liegt in der Vergangenheit.'
      : alle.length ? `An diesem Tag ist noch kein Platz buchbar – Buchungen sind höchstens ${Math.max(...alle.map((p) => p.vorlauf_max))} Tage im Voraus möglich.`
        : 'An diesem Tag ist kein Platz buchbar.';
  return { datum, heute: j.datum, jetzt: uhrzeit(j.min), plaetze, hinweis };
}

// ---------------------------------------------------------------- Gesuch
export interface GesuchEingabe {
  spielform: Spielform; gesucht?: number; datum: string | null; von: string | null; bis: string | null; zeit_text: string;
  gueltig_bis: string | null; ort: Ort; lk_von: number | null; lk_bis: number | null; nachricht: string; kontakt_zeigen: boolean;
}
const min = (hhmm: string | null) => { const [h, m] = (hhmm ?? '').split(':'); return Number(h) * 60 + Number(m); };

interface Geprueft { datum: string | null; von: number | null; bis: number | null; gueltig: string; hinweis: string }

/** Eingabe eines Gesuchs prüfen: Ort, LK, Termin – und bei festem Termin (sofern verlangt), ob noch ein Platz frei ist */
async function gesuchPruefen(tx: Db, wer: Wer, e: GesuchEingabe, s: Schalter, platzPruefen: boolean): Promise<Geprueft> {
  if (!darfOrt(e.ort, wer.mitglied, s.extern)) {
    throw new BusinessError(wer.mitglied ? 'Dieser Ort ist nicht möglich.' : 'Als Hallennutzer ohne Mitgliedschaft sind nur Gesuche für die Halle möglich – die Freiplätze sind den Mitgliedern vorbehalten.', 403);
  }
  if (e.lk_von != null && e.lk_bis != null && e.lk_von > e.lk_bis) throw new BusinessError('„LK von“ darf nicht größer sein als „LK bis“.');
  const j = jetzt();
  if (e.datum) {
    const von = min(e.von), bis = min(e.bis);
    const fehler = terminFehler(e.datum, von, bis, j.datum, j.min);
    if (fehler) throw new BusinessError(fehler);
    let hinweis = '';
    if (s.pruefung && platzPruefen) {
      const v = await verfuegbarLesen(tx, wer, e.datum, von, bis, e.ort);
      if (!v.frei.length && !v.eigen.length) throw new BusinessError(`${v.text} Bitte eine andere Zeit oder einen anderen Ort wählen.`);
      hinweis = ` ${v.text}`;
    }
    return { datum: e.datum, von, bis, gueltig: e.datum, hinweis };
  }
  if (!e.zeit_text.trim()) throw new BusinessError('Bitte angeben, wann es ungefähr passt (z. B. „abends unter der Woche“).');
  const gueltig = e.gueltig_bis ?? addTage(j.datum, FLEX_TAGE);
  if (gueltig < j.datum) throw new BusinessError('„Gültig bis“ liegt in der Vergangenheit.');
  if (gueltig > addTage(j.datum, FLEX_MAX)) throw new BusinessError(`Ein Gesuch ohne festen Termin bleibt höchstens ${FLEX_MAX} Tage sichtbar.`);
  return { datum: null, von: null, bis: null, gueltig, hinweis: '' };
}

export async function gesuchAnlegen(tx: Db, wer: Wer, e: GesuchEingabe, s: Schalter): Promise<{ id: number; text: string }> {
  const j = jetzt();
  const [{ n }] = await tx`select count(*)::int as n from tco.sp_gesuche where benutzer_id = ${wer.benutzerId} and status = 'OFFEN' and gueltig_bis >= ${j.datum}`;
  if (n >= MAX_OFFEN) throw new BusinessError(`Es sind höchstens ${MAX_OFFEN} offene Gesuche gleichzeitig möglich – bitte erst eines zurückziehen.`);
  const p = await gesuchPruefen(tx, wer, e, s, true);
  const [r] = await tx`
    insert into tco.sp_gesuche (benutzer_id, adrnr, name, mitglied, spielform, gesucht, datum, von, bis, zeit_text, gueltig_bis, ort, lk_von, lk_bis, nachricht, kontakt_zeigen)
    values (${wer.benutzerId}, ${wer.adrnr}, ${wer.name}, ${wer.mitglied}, ${e.spielform}, ${gesuchtBegrenzen(e.spielform, e.gesucht)}, ${p.datum}, ${p.von}, ${p.bis},
            ${p.datum ? '' : e.zeit_text.trim()}, ${p.gueltig}, ${e.ort}, ${e.lk_von}, ${e.lk_bis}, ${e.nachricht.trim()}, ${e.kontakt_zeigen})
    returning id::int as id`;
  return { id: r.id, text: `Gesuch veröffentlicht.${p.hinweis}` };
}

/**
 * Eigenes Gesuch ändern. Nachricht, LK-Wunsch und Kontaktfreigabe jederzeit; ändern sich Termin, Ort oder Spielform
 * (samt Zahl der gesuchten Mitspieler), wird der Platz neu geprüft, und offene wie angenommene Zusagen sind zurückgesetzt –
 * die Betroffenen bekommen Bescheid und sagen neu zu. Abgelehnte Zusagen bleiben abgelehnt.
 */
export async function gesuchAendern(tx: Db, wer: Wer, id: number, e: GesuchEingabe, s: Schalter): Promise<{ text: string; nachrichten: Nachricht[] }> {
  const g = await gesuchSperren(tx, id);
  const j = jetzt();
  if (g.benutzer_id !== wer.benutzerId) throw new BusinessError('Das ist nicht Ihr Gesuch.', 403);
  if (g.status === 'ZURUECK' || abgelaufen(g, j.datum, j.min)) throw new BusinessError('Das Gesuch ist zurückgezogen oder abgelaufen – bitte ein neues aufgeben.');
  const gesucht = gesuchtBegrenzen(e.spielform, e.gesucht);
  const zeitText = e.datum ? '' : e.zeit_text.trim();
  const terminNeu = (e.datum ?? null) !== g.datum || (e.datum ? min(e.von) !== g.von || min(e.bis) !== g.bis : zeitText !== g.zeit_text);
  const wesentlich = wesentlichGeaendert(
    { spielform: g.spielform, gesucht: g.gesucht, ort: g.ort, termin: false },
    { spielform: e.spielform, gesucht, ort: e.ort, termin: terminNeu },
  );
  // unveränderter Termin und Ort: keine neue Platzprüfung (der Platz kann inzwischen von den Mitspielern gebucht sein)
  const p = await gesuchPruefen(tx, wer, e.datum || terminNeu ? e : { ...e, gueltig_bis: e.gueltig_bis ?? g.gueltig_bis }, s, terminNeu || e.ort !== g.ort);
  const betroffen = wesentlich ? await zusagenLesen(tx, tx`z.gesuch_id = ${id} and z.status in ('OFFEN', 'ANGENOMMEN')`) : [];
  if (betroffen.length) await tx`update tco.sp_zusagen set status = 'ZURUECK' where gesuch_id = ${id} and status in ('OFFEN', 'ANGENOMMEN')`;
  await tx`
    update tco.sp_gesuche
       set spielform = ${e.spielform}, gesucht = ${gesucht}, datum = ${p.datum}, von = ${p.von}, bis = ${p.bis}, zeit_text = ${zeitText}, gueltig_bis = ${p.gueltig},
           ort = ${e.ort}, lk_von = ${e.lk_von}, lk_bis = ${e.lk_bis}, nachricht = ${e.nachricht.trim()}, kontakt_zeigen = ${e.kontakt_zeigen},
           status = ${wesentlich ? 'OFFEN' : g.status}
     where id = ${id}`;
  const [neu] = await gesucheLesen(tx, tx`g.id = ${id}`);
  const zurueck = betroffen.length ? ` ${betroffen.length === 1 ? 'Die Zusage wurde' : `${betroffen.length} Zusagen wurden`} zurückgesetzt und ${betroffen.length === 1 ? 'muss' : 'müssen'} neu gegeben werden.` : '';
  return {
    text: `Gesuch geändert.${zurueck}${p.hinweis}`,
    nachrichten: betroffen.map((z) => ({
      benutzerId: z.benutzer_id, adrnr: z.adrnr, betreff: 'Spielpartner: Gesuch geändert',
      text: `${g.name} hat das Gesuch geändert – neu: ${gesuchText(neu)} (bisher: ${gesuchText(g)}). Deine Zusage gilt dafür nicht mehr. Wenn es weiterhin passt, bitte im Portal neu zusagen.`,
    })),
  };
}

async function gesuchSperren(tx: Db, id: number): Promise<GesuchZeile> {
  await tx`select 1 from tco.sp_gesuche where id = ${id} for update`;
  const [g] = await gesucheLesen(tx, tx`g.id = ${id}`);
  if (!g) throw new BusinessError('Gesuch nicht gefunden.', 404);
  return g;
}

/** zurückziehen: der Inserent selbst oder die Verwaltung (Recht tco.spielpartner:verwalten) */
export async function gesuchZurueck(tx: Db, wer: Wer | null, id: number, verwaltung: boolean): Promise<{ text: string; nachrichten: Nachricht[] }> {
  const g = await gesuchSperren(tx, id);
  const eigen = !!wer && g.benutzer_id === wer.benutzerId;
  if (!eigen && !verwaltung) throw new BusinessError('Das ist nicht Ihr Gesuch.', 403);
  if (g.status === 'ZURUECK') return { text: 'Das Gesuch war bereits zurückgezogen.', nachrichten: [] };
  await tx`update tco.sp_gesuche set status = 'ZURUECK' where id = ${id}`;
  const betroffen = await zusagenLesen(tx, tx`z.gesuch_id = ${id} and z.status in ('OFFEN', 'ANGENOMMEN')`);
  await tx`update tco.sp_zusagen set status = 'ABGELEHNT' where gesuch_id = ${id} and status in ('OFFEN', 'ANGENOMMEN')`;
  return {
    text: eigen ? 'Gesuch zurückgezogen.' : 'Gesuch entfernt.',
    nachrichten: betroffen.map((z) => ({
      benutzerId: z.benutzer_id, adrnr: z.adrnr, betreff: 'Spielpartner: Gesuch zurückgezogen',
      text: `${g.name} hat das Gesuch zurückgezogen (${gesuchText(g)}). Deine Zusage ist damit erledigt.`,
    })),
  };
}

// ---------------------------------------------------------------- Zusage
export async function zusageAnlegen(tx: Db, wer: Wer, gesuchId: number, e: { nachricht: string; kontakt_zeigen: boolean }, s: Schalter): Promise<{ text: string; nachrichten: Nachricht[] }> {
  const g = await gesuchSperren(tx, gesuchId);
  const j = jetzt();
  if (g.benutzer_id === wer.benutzerId) throw new BusinessError('Auf das eigene Gesuch kann man nicht zusagen.');
  if (!darfOrt(g.ort, wer.mitglied, s.extern) || (!g.mitglied && !s.extern)) throw new BusinessError('Dieses Gesuch ist nur für Mitglieder untereinander.', 403);
  if (g.status !== 'OFFEN' || abgelaufen(g, j.datum, j.min)) throw new BusinessError('Das Gesuch ist nicht mehr offen.');
  const [alt] = await tx`select status from tco.sp_zusagen where gesuch_id = ${gesuchId} and benutzer_id = ${wer.benutzerId}`;
  if (alt && alt.status !== 'ZURUECK') throw new BusinessError(alt.status === 'ABGELEHNT' ? 'Deine Zusage wurde bereits abgelehnt.' : 'Du hast hier bereits zugesagt.');
  await tx`
    insert into tco.sp_zusagen (gesuch_id, benutzer_id, adrnr, name, mitglied, nachricht, kontakt_zeigen)
    values (${gesuchId}, ${wer.benutzerId}, ${wer.adrnr}, ${wer.name}, ${wer.mitglied}, ${e.nachricht.trim()}, ${e.kontakt_zeigen})
    on conflict (gesuch_id, benutzer_id) do update
      set status = 'OFFEN', nachricht = excluded.nachricht, kontakt_zeigen = excluded.kontakt_zeigen, name = excluded.name, created_at = now()`;
  return {
    text: `Zusage an ${g.name} geschickt. Du bekommst Bescheid, sobald sie angenommen oder abgelehnt ist.`,
    nachrichten: [{
      benutzerId: g.benutzer_id, adrnr: g.adrnr, betreff: `Spielpartner: ${wer.name} möchte mitspielen`,
      text: `${wer.name}${wer.lk != null ? ` (LK ${String(wer.lk).replace('.', ',')})` : ''} hat auf dein Gesuch zugesagt (${gesuchText(g)}).${e.nachricht.trim() ? `\nNachricht: ${e.nachricht.trim()}` : ''}\nBitte im Portal annehmen oder ablehnen.`,
    }],
  };
}

async function zusageSperren(tx: Db, id: number): Promise<{ z: ZusageZeile; g: GesuchZeile }> {
  const [x] = await tx`select gesuch_id::int as gesuch_id from tco.sp_zusagen where id = ${id}`;
  if (!x) throw new BusinessError('Zusage nicht gefunden.', 404);
  const g = await gesuchSperren(tx, x.gesuch_id);
  const [z] = await zusagenLesen(tx, tx`z.id = ${id}`);
  return { z, g };
}

/** der Inserent nimmt eine Zusage an oder lehnt sie ab; sind alle gesuchten Mitspieler gefunden, ist das Gesuch vergeben */
export async function zusageBeantworten(tx: Db, wer: Wer, id: number, annehmen: boolean): Promise<{ text: string; nachrichten: Nachricht[] }> {
  const { z, g } = await zusageSperren(tx, id);
  if (g.benutzer_id !== wer.benutzerId) throw new BusinessError('Das ist nicht Ihr Gesuch.', 403);
  if (z.status !== 'OFFEN') throw new BusinessError('Diese Zusage ist bereits beantwortet oder zurückgezogen.');
  const an = (zz: ZusageZeile, betreff: string, text: string): Nachricht => ({ benutzerId: zz.benutzer_id, adrnr: zz.adrnr, betreff, text });
  if (!annehmen) {
    await tx`update tco.sp_zusagen set status = 'ABGELEHNT' where id = ${id}`;
    return { text: `Zusage von ${z.name} abgelehnt.`, nachrichten: [an(z, 'Spielpartner: Zusage abgelehnt', `${g.name} hat deine Zusage leider abgelehnt (${gesuchText(g)}).`)] };
  }
  if (g.status !== 'OFFEN') throw new BusinessError('Das Gesuch ist nicht mehr offen.');
  await tx`update tco.sp_zusagen set status = 'ANGENOMMEN' where id = ${id}`;
  const nachrichten = [an(z, 'Spielpartner: Zusage angenommen',
    `${g.name} hat deine Zusage angenommen (${gesuchText(g)}).${g.kontakt_zeigen ? ' Die Kontaktdaten stehen im Portal unter Mein Bereich → Spielpartner finden → Meine.' : ''}\nEin Platz ist noch nicht reserviert – bitte untereinander klären, wer bucht.`)];
  let text = `Zusage von ${z.name} angenommen.`;
  if (g.angenommen + 1 >= g.gesucht) {
    await tx`update tco.sp_gesuche set status = 'VERGEBEN' where id = ${g.id}`;
    const rest = await zusagenLesen(tx, tx`z.gesuch_id = ${g.id} and z.status = 'OFFEN'`);
    await tx`update tco.sp_zusagen set status = 'ABGELEHNT' where gesuch_id = ${g.id} and status = 'OFFEN'`;
    for (const r of rest) nachrichten.push(an(r, 'Spielpartner: Gesuch vergeben', `Das Gesuch von ${g.name} ist inzwischen vergeben (${gesuchText(g)}).`));
    text += ' Das Gesuch ist damit vergeben. Ein Platz ist noch nicht reserviert – jetzt in „Platz buchen“ buchen.';
  }
  return { text, nachrichten };
}

/** eigene Zusage zurückziehen; war sie angenommen, ist das Gesuch wieder offen */
export async function zusageZurueck(tx: Db, wer: Wer, id: number): Promise<{ text: string; nachrichten: Nachricht[] }> {
  const { z, g } = await zusageSperren(tx, id);
  if (z.benutzer_id !== wer.benutzerId) throw new BusinessError('Das ist nicht Ihre Zusage.', 403);
  if (z.status === 'ZURUECK' || z.status === 'ABGELEHNT') return { text: 'Die Zusage war bereits erledigt.', nachrichten: [] };
  await tx`update tco.sp_zusagen set status = 'ZURUECK' where id = ${id}`;
  const j = jetzt();
  if (z.status === 'ANGENOMMEN' && g.status === 'VERGEBEN' && !abgelaufen(g, j.datum, j.min)) await tx`update tco.sp_gesuche set status = 'OFFEN' where id = ${g.id}`;
  return {
    text: 'Zusage zurückgezogen.',
    nachrichten: [{ benutzerId: g.benutzer_id, adrnr: g.adrnr, betreff: `Spielpartner: ${z.name} hat abgesagt`, text: `${z.name} hat die Zusage zurückgezogen (${gesuchText(g)}).${z.status === 'ANGENOMMEN' ? ' Dein Gesuch ist wieder offen.' : ''}` }],
  };
}

// ---------------------------------------------------------------- Spielerprofile
export interface Profil { aktiv: boolean; zeiten: string[]; einzel: boolean; doppel: boolean; halle: boolean; frei: boolean }
const LEER: Profil = { aktiv: false, zeiten: [], einzel: true, doppel: true, halle: true, frei: true };

export async function profilLesen(db: Db, wer: Wer): Promise<Profil> {
  const [p] = await db`select aktiv, zeiten, einzel, doppel, halle, frei from tco.sp_profile where benutzer_id = ${wer.benutzerId}`;
  if (!p) return { ...LEER, frei: wer.mitglied };
  return { aktiv: p.aktiv, zeiten: zeitenAusText(p.zeiten), einzel: p.einzel, doppel: p.doppel, halle: p.halle, frei: p.frei && wer.mitglied };
}

export async function profilSichern(tx: Db, wer: Wer, p: Profil): Promise<string> {
  const zeiten = zeitenOrdnen(p.zeiten);
  const frei = p.frei && wer.mitglied;
  if (p.aktiv && !zeiten.length) throw new BusinessError('Bitte mindestens eine Zeit wählen, zu der du spielen möchtest.');
  if (p.aktiv && !p.einzel && !p.doppel) throw new BusinessError('Bitte Einzel oder Doppel wählen.');
  if (p.aktiv && !p.halle && !frei) throw new BusinessError('Bitte Halle oder Freiplatz wählen.');
  await tx`
    insert into tco.sp_profile (benutzer_id, adrnr, name, mitglied, aktiv, zeiten, einzel, doppel, halle, frei)
    values (${wer.benutzerId}, ${wer.adrnr}, ${wer.name}, ${wer.mitglied}, ${p.aktiv}, ${zeiten.join(',')}, ${p.einzel}, ${p.doppel}, ${p.halle}, ${frei})
    on conflict (benutzer_id) do update
      set adrnr = excluded.adrnr, name = excluded.name, mitglied = excluded.mitglied, aktiv = excluded.aktiv, zeiten = excluded.zeiten,
          einzel = excluded.einzel, doppel = excluded.doppel, halle = excluded.halle, frei = excluded.frei, updated_at = now()`;
  return p.aktiv ? 'Profil gesichert – du erscheinst in der Spielerliste.' : 'Profil gesichert – du erscheinst nicht in der Spielerliste.';
}

interface ProfilZeile { benutzer_id: string; adrnr: string; name: string; mitglied: boolean; zeiten: string; einzel: boolean; doppel: boolean; halle: boolean; frei: boolean; lk: number | null }
const profileLesen = (db: Db, wo: Teil) => db<ProfilZeile[]>`
  select p.benutzer_id, p.adrnr, p.name, p.mitglied, p.zeiten, p.einzel, p.doppel, p.halle, p.frei, case when p.mitglied then e.lk::float8 end as lk
    from tco.sp_profile p left join tco.mitgliedera e on e.adrnr = p.adrnr
   where p.aktiv and ${wo}`;

/** gemeinsamer Ort: Halle für alle, Freiplatz nur Mitglieder untereinander */
const ortGemeinsam = (ich: Profil, wer: Wer, p: ProfilZeile, extern: boolean) =>
  (ich.halle && p.halle && ((wer.mitglied && p.mitglied) || extern)) || (ich.frei && p.frei && wer.mitglied && p.mitglied);

/** Spielerliste – nur für Leute, die selbst sichtbar sind; sortiert nach gemeinsamen Zeiten und Nähe der LK */
export async function spielerLesen(db: Db, wer: Wer, ich: Profil, s: Schalter) {
  if (!ich.aktiv) return [];
  const alle = await profileLesen(db, db`p.benutzer_id <> ${wer.benutzerId}`);
  return alle
    .filter((p) => ortGemeinsam(ich, wer, p, s.extern) && ((ich.einzel && p.einzel) || (ich.doppel && p.doppel)))
    .map((p) => {
      const gemeinsam = gemeinsameZeiten(ich.zeiten, zeitenAusText(p.zeiten));
      return {
        benutzer: p.benutzer_id, name: p.name, lk: p.lk, mitglied: p.mitglied, gemeinsam: zeitenText(gemeinsam), anzahl: gemeinsam.length,
        zeiten: zeitenText(zeitenAusText(p.zeiten)), einzel: p.einzel, doppel: p.doppel, halle: p.halle, frei: p.frei && wer.mitglied,
      };
    })
    .sort((a, b) => b.anzahl - a.anzahl
      || Math.abs((a.lk ?? 99) - (wer.lk ?? 99)) - Math.abs((b.lk ?? 99) - (wer.lk ?? 99)) || a.name.localeCompare(b.name, 'de'));
}

/** Anfrage an einen Spieler aus der Liste: geht mit den eigenen Kontaktdaten per Push und E-Mail raus – höchstens eine je Tag und Person */
export async function anfrage(tx: Db, wer: Wer, anBenutzer: string, text: string, s: Schalter): Promise<{ text: string; nachrichten: Nachricht[] }> {
  const ich = await profilLesen(tx, wer);
  if (!ich.aktiv) throw new BusinessError('Anfragen kann nur, wer selbst in der Spielerliste sichtbar ist.');
  const [p] = await profileLesen(tx, tx`p.benutzer_id = ${anBenutzer}`);
  if (!p || p.benutzer_id === wer.benutzerId || !ortGemeinsam(ich, wer, p, s.extern)) throw new BusinessError('Spieler nicht gefunden.', 404);
  const [schon] = await tx`select 1 from tco.sp_anfragen where von_benutzer = ${wer.benutzerId} and an_benutzer = ${anBenutzer} and created_at > now() - interval '24 hours'`;
  if (schon) throw new BusinessError(`Du hast ${p.name} heute schon angefragt.`);
  await tx`insert into tco.sp_anfragen (von_benutzer, an_benutzer, nachricht) values (${wer.benutzerId}, ${anBenutzer}, ${text.trim()})`;
  const k = await kontakt(tx, wer.adrnr);
  const erreichbar = [k.telefon && `Telefon ${k.telefon}`, k.email && `E-Mail ${k.email}`].filter(Boolean).join(', ');
  return {
    text: `Anfrage an ${p.name} geschickt.`,
    nachrichten: [{
      benutzerId: p.benutzer_id, adrnr: p.adrnr, betreff: `Spielpartner: ${wer.name} fragt an`,
      text: `${wer.name}${wer.lk != null ? ` (LK ${String(wer.lk).replace('.', ',')})` : ''} möchte mit dir spielen.${text.trim() ? `\nNachricht: ${text.trim()}` : ''}${erreichbar ? `\nErreichbar unter: ${erreichbar}` : ''}`,
    }],
  };
}
