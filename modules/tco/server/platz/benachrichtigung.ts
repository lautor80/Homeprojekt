import { z } from 'zod';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { zeitpunkt } from '../../../../server/src/datum.js';
import { icsKalender, type IcsTermin } from '../../../../server/src/lib/ics.js';
import { pushAnBenutzer, pushStill } from '../../../../server/src/lib/push.js';
import { dat } from '../format.js';
import { minuten } from '../halle/preis.js';
import { mailSenden, type MailAnhang } from '../kommunikation.js';
import { mailtextFuellen } from '../mailtexte.js';
import { PUSH } from '../push.js';
import { DB, vereinLesen, type Db, type Verein } from '../verein.js';
import { JUGENDFREI_TEXT } from './jugendfrei.js';
import { jetzt, minutenBis, QUELLE, wochentagText } from './logik.js';
import { FRIST_MINDEST } from './warteliste-regeln.js';

/**
 * Platz buchen → Benachrichtigungen an die Buchenden: Bestätigung (Kalendereintrag im Anhang), Erinnerung vor dem Termin,
 * Absage oder Verlegung durch den Verein (auch Platzsperre). Was wann über welchen Weg geht, legt der Verein fest
 * (Einstellungen → TC Oberthal → Tennishalle → Platzbuchung: Benachrichtigungen, tco.platz_cfg); jedes Mitglied schaltet die Push-Arten
 * zusätzlich unter Benutzermenü → Benachrichtigungen ab.
 *
 * Weg je Anlass: aus, E-Mail, Push, „Push, ohne Push-Gerät E-Mail“ oder Push und E-Mail. Wer Push auf einem Gerät
 * eingeschaltet, die Art aber abgewählt hat, bekommt bei „Push, sonst E-Mail“ nichts – die Abwahl gilt.
 * Der Versand wartet nicht auf die Buchung und scheitert still (E-Mail-Fehler stehen im E-Mail-Protokoll).
 */

export const KANAELE = { aus: 'aus', mail: 'E-Mail', push: 'Push', push_mail: 'Push, ohne Push-Gerät E-Mail', beide: 'Push und E-Mail' } as const;
export type Kanal = keyof typeof KANAELE;
const kanal = z.enum(Object.keys(KANAELE) as [Kanal, ...Kanal[]]);

export const benachrichtigungSchema = z.object({
  /** neue Einzelbuchung durch das Mitglied selbst */
  bestaetigung: kanal,
  /** eigene Änderung oder Stornierung */
  aenderung: kanal,
  /** Erinnerung vor dem Termin */
  erinnerung: kanal,
  erinnerung_stunden: z.coerce.number().int().min(1).max(48),
  /** auch Abo-Termine erinnern (jede Woche) */
  erinnerung_abo: z.boolean(),
  /** Verein storniert, verlegt oder sperrt den Platz */
  absage: kanal,
  /** Warteliste: Zeit ist frei geworden und für den Empfänger reserviert bzw. für alle Wartenden frei (frei.ts); aus = keine Warteliste */
  frei: kanal,
  /** Warteliste: Minuten je Angebot; 0 = alle Wartenden gleichzeitig benachrichtigen, nichts reservieren (warteliste-regeln.ts) */
  warteliste_frist: z.coerce.number().int().min(0).max(1440).refine((n) => n === 0 || n >= FRIST_MINDEST, `Warteliste: Die Frist beträgt mindestens ${FRIST_MINDEST} Minuten.`),
  /** … in den letzten 24 Stunden vor Buchungsschluss */
  warteliste_kurz: z.coerce.number().int().min(FRIST_MINDEST).max(1440),
  /** … in den letzten Stunden vor Buchungsschluss alle gleichzeitig */
  warteliste_alle_stunden: z.coerce.number().int().min(0).max(48),
  /** freie Hallenstunden morgen – nur an Personen, die es selbst eingeschaltet haben (angebot.ts); aus = wird nicht angeboten */
  angebot: kanal,
  /** Vorkasse (#558): reserviert – bitte bezahlen, bezahlt und gebucht, verfallen, Zahlung zu spät (vorkasse-mail.ts) */
  vorkasse: kanal,
});
export type Benachrichtigung = z.infer<typeof benachrichtigungSchema>;

export const VORGABE: Benachrichtigung = {
  bestaetigung: 'mail', aenderung: 'mail', erinnerung: 'push', erinnerung_stunden: 2, erinnerung_abo: false, absage: 'beide', frei: 'push_mail',
  warteliste_frist: 120, warteliste_kurz: 30, warteliste_alle_stunden: 3, angebot: 'push', vorkasse: 'mail',
};

export async function cfgLesen(db: Db = DB): Promise<Benachrichtigung> {
  const [c] = await db`select benachrichtigung from tco.platz_cfg where id = 1`;
  const r = benachrichtigungSchema.partial().safeParse(c?.benachrichtigung ?? {});
  return { ...VORGABE, ...(r.success ? r.data : {}) };
}

export async function cfgSichern(tx: Db, c: Benachrichtigung): Promise<string> {
  const d = benachrichtigungSchema.parse(c);
  await tx`insert into tco.platz_cfg (id, benachrichtigung, updated_at) values (1, ${tx.json(d as never)}, now())
           on conflict (id) do update set benachrichtigung = excluded.benachrichtigung, updated_at = now()`;
  return 'Benachrichtigungen gesichert.';
}

// ---------------------------------------------------------------------------
// Termine und Empfänger
// ---------------------------------------------------------------------------

export interface Termin {
  bid: string; datum: string; von: string; bis: string; platz: string; status: string; text: string | null;
  spieler: string | null; benutzer_id: string | null; kunde: string | null; erstellt_um: string | null;
  /** kostenfreie Ferienstunde eines Trainingskinds (jugendfrei.ts) */
  jugendfrei: boolean;
}

/** Termine (bid + datum) so, wie sie jetzt in tco.bookings stehen – auch stornierte */
export async function termineLesen(db: Db, keys: { bid: string; datum: string }[]): Promise<Termin[]> {
  if (!keys.length) return [];
  const rows = await db`
    select b.bid, b.datum::text as datum, to_char(b.time_start, 'HH24:MI') as von,
           case when b.time_ende = '00:00' then '24:00' else to_char(b.time_ende, 'HH24:MI') end as bis,
           b.platz, coalesce(b.status, '') as status, b.text, b.spieler, b.benutzer_id::text as benutzer_id, b.kunde,
           b.erstellt_um::text as erstellt_um, b.jugend_adrnr is not null as jugendfrei
      from tco.bookings b
      join unnest(${keys.map((k) => k.bid)}::text[], ${keys.map((k) => k.datum)}::date[]) as k(bid, datum) on k.bid = b.bid and k.datum = b.datum
     where b.time_start is not null and b.time_ende is not null
     order by b.datum, b.time_start`;
  return rows as unknown as Termin[];
}

export interface Empfaenger { benutzerId: string | null; email: string | null; name: string }

/**
 * Wer zu einem Termin benachrichtigt wird: der Benutzer, der gebucht hat (Portal) – sonst bei Abos und aus EP3 übernommenen
 * Buchungen das Mitglied gleichen Namens mit Portalzugang. E-Mail: Adresse des Benutzers, sonst die des Mitglieds.
 */
export async function empfaengerVon(db: Db, t: Pick<Termin, 'benutzer_id' | 'kunde'>): Promise<Empfaenger | null> {
  const [r] = await db`
    with b as (
      select coalesce(${t.benutzer_id}::uuid, (
        select mb.benutzer_id from tco.mitglied_benutzer mb join tco.mitglieder m on m.adrnr = mb.adrnr
         where upper(regexp_replace(trim(coalesce(m.vorname, '') || ' ' || coalesce(m.nachname, '')), '\\s+', ' ', 'g'))
               = upper(regexp_replace(trim(${t.kunde ?? ''}), '\\s+', ' ', 'g'))
         order by mb.angelegt_am limit 1)) as id
    )
    select u.id::text as benutzer_id, u.display_name,
           coalesce(nullif(trim(u.email), ''), (select nullif(trim(m.email), '') from tco.mitglied_benutzer mb join tco.mitglieder m on m.adrnr = mb.adrnr
                                                  where mb.benutzer_id = u.id order by mb.angelegt_am limit 1)) as email
      from b join core.users u on u.id = b.id and u.active`;
  if (!r) return null;
  return { benutzerId: r.benutzer_id as string, email: (r.email as string | null) ?? null, name: (r.display_name as string) || '' };
}

export const kurz = (t: Pick<Termin, 'datum' | 'von' | 'bis' | 'platz'>) => `${t.platz}, ${wochentagText(t.datum).slice(0, 2)} ${dat(t.datum)}, ${t.von}–${t.bis} Uhr`;

/** Kalendereintrag eines Termins (gleiche uid für Bestätigung, Änderung und Absage – der Kalender ersetzt den Eintrag) */
export function terminIcs(v: Pick<Verein, 'name' | 'strasse' | 'plz_ort'>, t: Termin, o: { abgesagt?: boolean; url?: string | null } = {}): IcsTermin {
  const ort = [`${v.name} – ${t.platz}`, v.strasse, v.plz_ort].filter(Boolean).join(', ');
  return {
    uid: `platz-${t.bid}-${t.datum}@tco-portal`,
    beginn: zeitpunkt(t.datum, minuten(t.von)), ende: zeitpunkt(t.datum, t.bis === '24:00' ? 1440 : minuten(t.bis)),
    titel: `Tennis: ${t.platz}${t.spieler ? ` (${t.spieler})` : ''}`, ort,
    beschreibung: [t.status === '3' ? 'Abo-Termin' : 'Platzbuchung', t.text].filter(Boolean).join(' – '),
    url: o.url ?? null, abgesagt: o.abgesagt || t.status === '2',
  };
}

// ---------------------------------------------------------------------------
// Versand
// ---------------------------------------------------------------------------

export type Anlass = 'bestaetigung' | 'aenderung' | 'erinnerung' | 'absage' | 'frei' | 'angebot' | 'vorkasse';
export const PUSH_ART: Record<Anlass, string> = {
  bestaetigung: PUSH.platzBuchung, aenderung: PUSH.platzBuchung, erinnerung: PUSH.platzErinnerung, absage: PUSH.platzAbsage, frei: PUSH.platzFrei, angebot: PUSH.platzAngebot,
  vorkasse: PUSH.platzBuchung,
};

export async function hatPushGeraet(db: Db, benutzerId: string): Promise<boolean> {
  const [r] = await db`select exists (select 1 from core.push_geraete where user_id = ${benutzerId}) as ja`;
  return !!r?.ja;
}

export interface Nachricht { betreff: string; text: string; ics?: string | null; pfad?: string; anhaenge?: MailAnhang[];
  /** enthält eine Rechnung: geht auch an als unzustellbar vermerkte Adressen */
  rechnung?: boolean }

/**
 * Nachricht zu einem Anlass an einen Empfänger – auf dem Weg, den der Verein für den Anlass eingestellt hat.
 * Ergebnis zum Prüfen (Tests, Job): was hinausging.
 */
export async function senden(db: Db, anlass: Anlass, an: Empfaenger, n: Nachricht, cfg?: Benachrichtigung): Promise<{ push: number; mail: boolean }> {
  const k = (cfg ?? await cfgLesen(db))[anlass];
  const out = { push: 0, mail: false };
  if (k === 'aus') return out;
  const pfad = n.pfad ?? '/tco/platz-buchen?ansicht=meine';
  if (an.benutzerId && (k === 'push' || k === 'beide' || k === 'push_mail')) {
    out.push = await pushAnBenutzer([an.benutzerId], PUSH_ART[anlass], { titel: n.betreff, text: n.text.split('\n')[0], pfad }).catch(() => 0);
  }
  const mail = k === 'mail' || k === 'beide' || (k === 'push_mail' && !(an.benutzerId && await hatPushGeraet(db, an.benutzerId)));
  if (mail && an.email) {
    try {
      const v = await vereinLesen(db);
      // ohne eingerichteten Mailversand nichts versuchen (sonst je Buchung ein Eintrag „nicht gesendet“ im E-Mail-Protokoll)
      if (!v.n8n_mail_url) return out;
      const url = await portalUrl().catch(() => null);
      const t = await mailtextFuellen(db, v, 'platz.nachricht', {
        Betreff: n.betreff, Name: an.name, Nachricht: n.text, Portal: url ? `Zum Portal: ${url}${pfad}` : '',
      });
      const r = await mailSenden(v, {
        modus: 'senden', anwendung: 'Platz buchen', objekt: anlass.toUpperCase(), an: an.email, benutzer: 'system', persoenlich: false,
        betreff: t.betreff, text: t.text, sperre_ignorieren: n.rechnung,
        anhaenge: [...(n.ics ? [{ dateiname: 'Termin.ics', mime: 'text/calendar; charset=utf-8', inhalt: Buffer.from(n.ics, 'utf8') }] : []), ...(n.anhaenge ?? [])],
      });
      out.mail = r.status !== 'fehler';
    } catch { /* steht im E-Mail-Protokoll; die Buchung selbst ist davon unberührt */ }
  }
  return out;
}

/** im Hintergrund – die Antwort an den Benutzer wartet nicht auf Push und E-Mail */
export const still = (f: () => Promise<unknown>) => pushStill(f);

/** Bestätigung an den Buchenden: neue Buchung, eigene Änderung oder Stornierung (mit Kalendereintrag) */
export async function bestaetigen(db: Db, key: { bid: string; datum?: string }, art: 'neu' | 'geaendert' | 'storniert'): Promise<{ push: number; mail: boolean } | null> {
  // Einzelbuchung ohne Datum: sie hat genau einen Termin
  const datum = key.datum ?? (await db`select datum::text as d from tco.bookings where bid = ${key.bid} order by datum desc limit 1`)[0]?.d as string | undefined;
  if (!datum) return null;
  const [t] = await termineLesen(db, [{ bid: key.bid, datum }]);
  if (!t) return null;
  const an = await empfaengerVon(db, t);
  if (!an) return null;
  const v = await vereinLesen(db);
  const url = await portalUrl().catch(() => null);
  const abgesagt = art === 'storniert';
  const ics = icsKalender([terminIcs(v, t, { abgesagt, url: url ? `${url}/tco/platz-buchen?datum=${t.datum}` : null })], { methode: abgesagt ? 'CANCEL' : 'PUBLISH' });
  const was = { neu: 'gebucht', geaendert: 'geändert', storniert: 'storniert' }[art];
  return senden(db, art === 'neu' ? 'bestaetigung' : 'aenderung', an, {
    betreff: `Platz ${was}: ${kurz(t)}`,
    text: `${kurz(t)} – ${was}.${t.spieler ? `\nGespielt von: ${t.spieler}` : ''}${t.jugendfrei && !abgesagt ? `\n${JUGENDFREI_TEXT}.` : ''}${abgesagt ? '' : '\n\nIm Anhang steht der Termin zum Übernehmen in deinen Kalender.'}`,
    ics, pfad: `/tco/platz-buchen?datum=${t.datum}`,
  });
}

/**
 * Absage bzw. Verlegung durch den Verein (Platzverwaltung, Abo beenden, Platzsperre): je Empfänger eine Nachricht mit allen
 * betroffenen Terminen; nur kommende Termine (vergangene sind Korrekturen der Abrechnung). Ergebnis: Anzahl benachrichtigter Personen.
 */
export async function absageMelden(db: Db, keys: { bid: string; datum: string }[], o: { grund?: string | null; verlegt?: boolean } = {}): Promise<number> {
  const termine = (await termineLesen(db, keys)).filter((t) => minutenBis(t.datum, t.bis === '24:00' ? 1440 : minuten(t.bis)) > 0);
  if (!termine.length) return 0;
  const cfg = await cfgLesen(db);
  if (cfg.absage === 'aus') return 0;
  const v = await vereinLesen(db);
  const je = new Map<string, { an: Empfaenger; t: Termin[] }>();
  for (const t of termine) {
    const an = await empfaengerVon(db, t);
    if (!an?.benutzerId) continue;
    const e = je.get(an.benutzerId) ?? { an, t: [] };
    e.t.push(t);
    je.set(an.benutzerId, e);
  }
  let n = 0;
  for (const { an, t } of je.values()) {
    const ics = icsKalender(t.map((x) => terminIcs(v, x, { abgesagt: !o.verlegt })), { methode: o.verlegt ? 'PUBLISH' : 'CANCEL' });
    const liste = t.map((x) => `• ${kurz(x)}`).join('\n');
    const r = await senden(db, 'absage', an, {
      betreff: o.verlegt ? `Platzbuchung verlegt: ${kurz(t[0])}` : t.length === 1 ? `Platzbuchung abgesagt: ${kurz(t[0])}` : `${t.length} Platzbuchungen abgesagt`,
      text: `${o.verlegt ? 'Der Verein hat deine Buchung verlegt – neuer Termin:' : t.length === 1 ? 'Der Verein hat deine Buchung abgesagt:' : 'Der Verein hat diese Buchungen abgesagt:'}\n${liste}`
        + `${o.grund?.trim() ? `\n\nGrund: ${o.grund.trim()}` : ''}${o.verlegt ? '' : '\n\nAbgesagte Termine werden nicht berechnet.'}`,
      ics, pfad: `/tco/platz-buchen?datum=${t[0].datum}`,
    }, cfg);
    if (r.push || r.mail) n++;
  }
  return n;
}

/**
 * Job „tco.platz.erinnerung“: Termine, die in den nächsten n Stunden beginnen (Einstellung), einmal erinnern. Nicht erinnert
 * wird, wer erst innerhalb dieser Zeit gebucht hat – er weiß es ohnehin. Abo-Termine nur, wenn eingestellt.
 */
export async function erinnerungLauf(db: Db, d = new Date()): Promise<{ erinnert: number; geprueft: number }> {
  const cfg = await cfgLesen(db);
  if (cfg.erinnerung === 'aus') return { erinnert: 0, geprueft: 0 };
  const j = jetzt(d);
  const fenster = cfg.erinnerung_stunden * 60;
  const kandidaten = await db`
    select b.bid, b.datum::text as datum
      from tco.bookings b
     where b.datum between ${j.datum}::date and ${j.datum}::date + 3
       and b.status = any(${cfg.erinnerung_abo ? ['1', '3'] : ['1']}::text[])
       and b.time_start is not null and b.time_ende is not null
       and not exists (select 1 from tco.platz_erinnerung e where e.bid = b.bid and e.datum = b.datum)`;
  const termine = (await termineLesen(db, kandidaten as never)).filter((t) => {
    const bis = minutenBis(t.datum, minuten(t.von), j);
    if (bis <= 0 || bis > fenster) return false;
    // kurzfristig gebucht (innerhalb des Erinnerungsfensters): keine Erinnerung
    if (t.erstellt_um && (zeitpunkt(t.datum, minuten(t.von)).getTime() - Date.parse(t.erstellt_um)) / 60_000 <= fenster) return false;
    return true;
  });
  const v = await vereinLesen(db);
  let erinnert = 0;
  for (const t of termine) {
    // erst vermerken, dann senden: ein zweiter Lauf erinnert nicht doppelt, auch wenn der Versand hängt
    const r = await db`insert into tco.platz_erinnerung (bid, datum) values (${t.bid}, ${t.datum}) on conflict do nothing returning bid`;
    if (!r.length) continue;
    const an = await empfaengerVon(db, t);
    if (!an) continue;
    const ics = icsKalender([terminIcs(v, t)]);
    const s = await senden(db, 'erinnerung', an, {
      betreff: `Erinnerung: ${kurz(t)}`, text: `Gleich geht's los: ${kurz(t)}.${t.spieler ? `\nGespielt von: ${t.spieler}` : ''}\n\nViel Spaß!`,
      ics, pfad: `/tco/platz-buchen?datum=${t.datum}`,
    }, cfg);
    if (s.push || s.mail) erinnert++;
  }
  // alte Vermerke aufräumen
  await db`delete from tco.platz_erinnerung where datum < ${j.datum}::date - 30`;
  return { erinnert, geprueft: termine.length };
}

/** Kalenderdatei mit allen kommenden eigenen Terminen (Einzel und Abo) – „In Kalender übernehmen“ in Meine Buchungen */
export async function meineIcs(db: Db, ich: { benutzerId: string; kunde: string }): Promise<string> {
  const j = jetzt();
  const keys = await db`
    select b.bid, b.datum::text as datum from tco.bookings b
     where b.datum >= ${j.datum}::date and b.status in ('1', '3') and b.time_start is not null and b.time_ende is not null
       and (b.benutzer_id = ${ich.benutzerId} or (coalesce(b.quelle, '') <> ${QUELLE} and ${ich.kunde} <> '' and upper(trim(b.kunde)) = ${ich.kunde}))
     order by b.datum, b.time_start limit 500`;
  const v = await vereinLesen(db);
  const url = await portalUrl().catch(() => null);
  const termine = await termineLesen(db, keys as never);
  return icsKalender(termine.map((t) => terminIcs(v, t, { url: url ? `${url}/tco/platz-buchen?datum=${t.datum}` : null })), { name: `${v.name}: Meine Platzbuchungen` });
}
