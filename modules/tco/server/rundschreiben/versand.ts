/**
 * Rundschreiben: Versand im Hintergrund.
 *
 * Mit dem Senden wird die Empfängerliste festgeschrieben (tco.rundschreiben_empfaenger, je E-Mail-Adresse eine Zeile);
 * danach arbeitet ein Lauf im Serverprozess die Zeilen einzeln ab – jede Person bekommt ihre eigene E-Mail, nie stehen
 * mehrere Adressen in An/CC. Zwischen zwei E-Mails liegt eine Pause (Drosselung für den Mailserver).
 *
 * Kein Doppelversand: Eine Zeile wird vor dem Senden in einem Schritt von OFFEN auf SENDET gesetzt (nur wer sie so
 * bekommt, sendet) und danach auf GESENDET oder FEHLER. Bricht der Server mittendrin ab, ist für eine Zeile im Stand
 * SENDET ungewiss, ob die E-Mail hinausging: sie wird beim Wiederaufnehmen als Fehler gezeigt und nicht von selbst
 * wiederholt – lieber eine E-Mail zu wenig (sichtbar im Protokoll) als eine doppelt. Alle noch offenen Zeilen gehen
 * nach einem Neustart von selbst weiter.
 *
 * Push: Ist am Rundschreiben „push“ gesetzt, bekommen nach dem Abschluss alle erreichten Empfänger mit Portal-Zugang einen
 * kurzen Hinweis aufs Handy (pushNachVersand) – ergänzend, die E-Mail bleibt der verlässliche Kanal.
 *
 * Unzustellbare Adressen (emailsperre.ts) werden übersprungen (Stand UNZUSTELLBAR) – beim Auslösen, vor jeder einzelnen
 * E-Mail und beim erneuten Senden –, bis die Adresse geändert oder die Sperre aufgehoben ist. Jedes andere Ergebnis des
 * zentralen Versands, das nicht „gesendet“ lautet, gilt als „nicht erreicht“ – mit dem gelieferten Grund.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { withChange } from '../../../../server/src/db.js';
import { appAktiv, funktionAktiv, modulId } from '../../../../server/src/funktionsschalter.js';
import { DB, plAktiv, vereinLesen, type Db } from '../verein.js';
import { mailSenden, type MailAnhang } from '../kommunikation.js';
import { rundschreibenGesperrt, type RundschreibenSperre } from '../emailsperre.js';
import { adressenLesen, auswahlAus, benutzerAdressenLesen, einsetzen, empfaengerLesen, type Auswahl, type Empfaenger, type Ergebnis } from './empfaenger.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { bildIds, bildIdsErsetzen } from '../vorstand/format.js';
import { rundschreibenHtml, veranstaltungenAnhaengen, type Bild } from './html.js';
import { idsAus, kartenLesen, type Karte } from './veranstaltungen.js';
import { htmlEinsetzen } from './eigenes-html.js';
import { pushAnBenutzer, pushStill } from '../../../../server/src/lib/push.js';
import { condense } from '../format.js';
import { PUSH } from '../push.js';

// ---------------------------------------------------------------- Inhalt der Mail
/**
 * Anhänge und Bilder eines Rundschreibens für den Versand: Bilder, die im Text stehen, erscheinen in der HTML-Mail an
 * ihrer Stelle (verlinkt über die Portal-Adresse) und gehen nicht zusätzlich als Anhang mit. Ist keine Portal-Adresse
 * eingerichtet, kann der Mailclient sie nicht laden – dann gehen sie doch als Anhang mit.
 */
export interface MailTeile { anhaenge: MailAnhang[]; bilder: Map<number, Bild>; portal: string | null; veranstaltungen: Karte[] }
export async function mailTeileLesen(db: Db, id: number, text: string): Promise<MailTeile> {
  const imText = new Set(bildIds(text));
  const portal = await portalUrl();
  const zeilen = await db`select id, dateiname, mime, inhalt, schluessel from tco.rundschreiben_anhaenge where rundschreiben_id = ${id} order by id`;
  const bilder = new Map<number, Bild>();
  const anhaenge: MailAnhang[] = [];
  for (const a of zeilen) {
    const bild = imText.has(Number(a.id)) && String(a.mime).startsWith('image/');
    if (bild) bilder.set(Number(a.id), { schluessel: a.schluessel as string, dateiname: a.dateiname as string });
    if (!bild || !portal) anhaenge.push({ dateiname: a.dateiname as string, mime: a.mime as string, inhalt: Buffer.from(a.inhalt as Uint8Array), objekt: `RS-${id}` });
  }
  // verlinkte Veranstaltungen frisch aus dem Kalender (Termin verschoben → die Mail stimmt trotzdem)
  const [rs] = await db`select veranstaltungen from tco.rundschreiben where id = ${id}`;
  const veranstaltungen = await kartenLesen(db, idsAus(rs?.veranstaltungen), portal);
  return { anhaenge, bilder, portal, veranstaltungen };
}
/** HTML-Mail für einen Empfänger (Platzhalter eingesetzt) */
export const mailHtml = (betreff: string, text: string, t: MailTeile, verein: string) =>
  rundschreibenHtml(betreff, text, { verein, portal: t.portal, bilder: t.bilder, veranstaltungen: t.veranstaltungen });
/**
 * Inhalt der Mail für einen Empfänger: eigenes HTML (nur Platzhalter ersetzt) oder der Editor-Text im Vereinslayout.
 * Beim eigenen HTML gibt es keine Bilder im Text – alle Anhänge gehen als Anhang mit (mailTeileLesen mit leerem Text);
 * verlinkte Veranstaltungen kommen als eigener Block vor das Ende des HTML.
 */
export function mailInhalt(rs: { betreff: string; text: string; html: string | null }, werte: Pick<Empfaenger, 'anrede' | 'vorname' | 'nachname'>, t: MailTeile, verein: string, betreff = einsetzen(rs.betreff, werte, verein)): string {
  return rs.html ? veranstaltungenAnhaengen(htmlEinsetzen(rs.html, werte, verein), t.veranstaltungen) : mailHtml(betreff, einsetzen(rs.text, werte, verein), t, verein);
}

/**
 * Empfänger eines Rundschreibens ohne die unzustellbaren Adressen: „empfaenger“ bekommen eine E-Mail, „gesperrt“ werden
 * übersprungen, bis die Adresse geändert oder die Sperre aufgehoben ist.
 */
export async function empfaengerOhneGesperrte(db: Db, auswahl: Auswahl): Promise<Ergebnis & { gesperrt: (Empfaenger & RundschreibenSperre)[] }> {
  const erg = await empfaengerLesen(db, auswahl);
  const sperren = await rundschreibenGesperrt(db, erg.empfaenger.map((e) => e.email));
  const sperre = (e: Empfaenger) => sperren.get(e.email.toLowerCase());
  return {
    ...erg, empfaenger: erg.empfaenger.filter((e) => !sperre(e)),
    gesperrt: erg.empfaenger.flatMap((e) => { const s = sperre(e); return s ? [{ ...e, ...s }] : []; }),
  };
}

export const F_VERSAND = 'tco.rundschreiben.versand';
export const ANWENDUNG = 'Rundschreiben';
/** so viele Fehlschläge in Folge halten den Versand an (Mailversand gestört) – die übrigen Empfänger bleiben offen */
export const ABBRUCH_NACH = 5;
export const UNTERBROCHEN = 'Versand unterbrochen (Neustart des Portals): Ob diese E-Mail hinausging, ist ungewiss – bitte im E-Mail-Protokoll prüfen und nur bei Bedarf erneut senden.';
const NEU_AUSLOESEN = 'Rundschreiben werden in der App „Rundschreiben“ erneut gesendet (Protokoll → „Fehlgeschlagene erneut senden“).';

export type Status = 'ENTWURF' | 'VERSAND' | 'ANGEHALTEN' | 'FERTIG';
const SYSTEM = { userId: null, username: 'system', action: 'RUNDSCHREIBEN_VERSAND' };

/** Pause zwischen zwei E-Mails in Millisekunden (RUNDSCHREIBEN_PAUSE_MS; Standard 1,5 s, in Tests keine) */
export function versandPause(): number {
  const n = Number(process.env.RUNDSCHREIBEN_PAUSE_MS ?? '');
  if (process.env.RUNDSCHREIBEN_PAUSE_MS && Number.isFinite(n) && n >= 0) return n;
  return process.env.TEST_DATABASE_URL ? 0 : 1500;
}

const versandErlaubt = () => funktionAktiv(F_VERSAND) && appAktiv('tco', ANWENDUNG) && funktionAktiv(modulId('tco'));

// ---------------------------------------------------------------- Lauf
const laeufe = new Map<number, Promise<void>>();

/** Lauf für ein Rundschreiben starten – läuft schon einer, bleibt es bei dem */
export function versandStarten(id: number, log?: { warn: (o: unknown, t: string) => void }): Promise<void> {
  const vorhanden = laeufe.get(id);
  if (vorhanden) return vorhanden;
  const p = versandLauf(id).catch((e) => { log?.warn(e, `Rundschreiben ${id}: Versand abgebrochen`); }).finally(() => { laeufe.delete(id); });
  laeufe.set(id, p);
  return p;
}
/** wartet, bis der laufende Versand eines Rundschreibens zu Ende ist (Tests) */
export const versandWarten = (id: number): Promise<void> => laeufe.get(id) ?? Promise.resolve();

async function anhalten(id: number, hinweis: string): Promise<void> {
  await withChange(SYSTEM, (tx) => tx`update tco.rundschreiben set status = 'ANGEHALTEN', hinweis = ${hinweis}, geaendert_am = now() where id = ${id} and status = 'VERSAND'`);
}

/** Zeilen eines Rundschreibens abarbeiten, bis nichts mehr offen ist oder der Versand angehalten wird */
export async function versandLauf(id: number): Promise<void> {
  const [rs] = await DB`select betreff, text, html, antwort_an, status, gesendet_von, absender, absender_name from tco.rundschreiben where id = ${id}`;
  if (!rs || rs.status !== 'VERSAND') return;
  const v = await vereinLesen();
  const teile = await mailTeileLesen(DB, id, rs.html ? '' : rs.text as string);
  const anhaenge = teile.anhaenge;
  let reihe = 0;
  for (;;) {
    const [stand] = await DB`select status from tco.rundschreiben where id = ${id}`;
    if (stand?.status !== 'VERSAND') return;
    if (!versandErlaubt()) {
      await anhalten(id, 'Versand angehalten: Die Funktion „Rundschreiben senden“ ist abgeschaltet (Administration → Einstellungen → Funktionen).');
      return;
    }
    // Zeile übernehmen: nur wer sie von OFFEN auf SENDET setzt, sendet
    const [e] = await DB`
      update tco.rundschreiben_empfaenger set status = 'SENDET', versuche = versuche + 1, begonnen_am = now(), fehler = null
       where id = (select id from tco.rundschreiben_empfaenger where rundschreiben_id = ${id} and status = 'OFFEN' order by id limit 1 for update skip locked)
         and status = 'OFFEN'
      returning id, email, anrede, vorname, nachname`;
    if (!e) {
      await abschliessen(id);
      return;
    }
    // seit dem Auslösen als unzustellbar vermerkt (Rückläufer, von Hand): überspringen
    const sperre = (await rundschreibenGesperrt(DB, [e.email as string])).get((e.email as string).toLowerCase());
    if (sperre) {
      await DB`update tco.rundschreiben_empfaenger set status = 'UNZUSTELLBAR', versuche = versuche - 1, fehler = ${sperre.grund} where id = ${e.id} and status = 'SENDET'`;
      continue;
    }
    let fehler: string | null = null;
    // eine als unzustellbar vermerkte Adresse ist kein Zeichen für einen gestörten Mailversand
    let stoerung = true;
    try {
      const werte = e as unknown as Pick<Empfaenger, 'anrede' | 'vorname' | 'nachname'>;
      const r = await mailSenden(v, {
        modus: 'senden', anwendung: ANWENDUNG, objekt: `RS-${id}`, an: e.email as string, benutzer: (rs.gesendet_von as string | null) ?? 'system', anhaenge,
        betreff: einsetzen(rs.betreff as string, werte, v.name), html: true,
        text: mailInhalt(rs as unknown as { betreff: string; text: string; html: string | null }, werte, teile, v.name),
        // Absender ist, wer den Versand ausgelöst hat (auch nach einem Neustart); ohne eigene Adresse der Ersatzabsender der Anwendung
        ...(rs.absender
          ? { absender: rs.absender as string, absender_name: (rs.absender_name as string | null) ?? '', antwort_an: (rs.antwort_an as string | null) || (rs.absender as string) }
          : { persoenlich: false, antwort_an: (rs.antwort_an as string | null) || undefined }),
        // Inhalt und Anhänge nicht je Empfänger im Mailprotokoll speichern; wiederholt wird hier, mit Status je Empfänger
        wiederholung: { art: 'NEU_AUSLOESEN', hinweis: NEU_AUSLOESEN },
      });
      if (r.status !== 'gesendet') {
        fehler = r.fehler || r.hinweis || `Der Versand meldet „${r.status}“.`;
        // (Adressen ohne Mitglied meldet der zentrale Versand nicht – sie stehen nach dem Fehler in der Sperrliste)
        stoerung = !(r as { unzustellbar?: string[] }).unzustellbar?.length && !(await rundschreibenGesperrt(DB, [e.email as string])).size;
      }
    } catch (err) {
      fehler = (err as Error).message || 'Versand fehlgeschlagen';
    }
    await DB`update tco.rundschreiben_empfaenger
                set status = ${fehler ? 'FEHLER' : 'GESENDET'}, fehler = ${fehler ? fehler.slice(0, 1000) : null}, gesendet_am = ${fehler ? null : new Date()}
              where id = ${e.id} and status = 'SENDET'`;
    if (!fehler) reihe = 0;
    else if (stoerung) reihe++;
    if (reihe >= ABBRUCH_NACH) {
      await anhalten(id, `Versand angehalten: ${ABBRUCH_NACH} E-Mails in Folge sind fehlgeschlagen (zuletzt: ${fehler}). `
        + 'Bitte die Ursache beheben und den Versand fortsetzen – die übrigen Empfänger sind noch offen.');
      return;
    }
    const pause = versandPause();
    if (pause) await new Promise((ok) => setTimeout(ok, pause));
  }
}

/** nichts mehr offen: Rundschreiben abschließen und – soweit eingerichtet – in Paperless ablegen */
async function abschliessen(id: number): Promise<void> {
  const fertig = await withChange(SYSTEM, (tx) => tx`
    update tco.rundschreiben set status = 'FERTIG', hinweis = null, fertig_am = now(), geaendert_am = now()
     where id = ${id} and status = 'VERSAND'
       and not exists (select 1 from tco.rundschreiben_empfaenger e where e.rundschreiben_id = ${id} and e.status in ('OFFEN', 'SENDET'))
    returning id, paperless_id, gesendet_von, push`);
  if (!fertig.length) return;
  if (fertig[0].push) pushStill(() => pushNachVersand(id));
  if (fertig[0].paperless_id) return;
  try {
    if (!plAktiv(await vereinLesen())) return;
    const { rundschreibenAblegen } = await import('./pdf.js');
    await rundschreibenAblegen(id, (fertig[0].gesendet_von as string | null) ?? 'system');
  } catch { /* Ablage lässt sich in der App nachholen („In Paperless ablegen“) */ }
}

/**
 * Benutzer, die ein abgeschlossenes Rundschreiben per E-Mail erreicht hat: Benutzer der erreichten Mitglieder, bei
 * Minderjährigen auch die des Zahlers (die E-Mail ging an die Eltern), und die per Rolle gewählten Benutzer. Aktive
 * Benutzer, jeder nur einmal.
 */
export async function pushEmpfaenger(db: Db, id: number): Promise<string[]> {
  const rows = await db`
    with erreicht as (
      select unnest(adrnrs) as adrnr, null::uuid as benutzer from tco.rundschreiben_empfaenger where rundschreiben_id = ${id} and status = 'GESENDET'
      union all
      select null, unnest(benutzer_ids) from tco.rundschreiben_empfaenger where rundschreiben_id = ${id} and status = 'GESENDET'
    ), personen as (
      select e.adrnr from erreicht e where e.adrnr is not null
      union
      select m.adrnrkih from erreicht e join tco.mitglieder m on m.adrnr = e.adrnr
       where m.geburtsdatum > current_date - interval '18 years' and ltrim(trim(coalesce(m.adrnrkih, '')), '0') <> '' and m.adrnrkih <> m.adrnr
    )
    select distinct u.id::text as id from core.users u
     where u.active and (u.id in (select mb.benutzer_id from tco.mitglied_benutzer mb join personen p on p.adrnr = mb.adrnr)
                         or u.id in (select benutzer from erreicht where benutzer is not null))`;
  return rows.map((r) => r.id as string);
}

/** kurzer Hinweis aufs Handy nach dem Versand: Betreff ohne Platzhalter; mit verlinkter Veranstaltung öffnet das Antippen sie im Kalender */
export async function pushNachVersand(id: number): Promise<number> {
  const [rs] = await DB`select betreff, veranstaltungen from tco.rundschreiben where id = ${id}`;
  if (!rs) return 0;
  const v = await vereinLesen();
  const betreff = condense(einsetzen(rs.betreff as string, { anrede: '', vorname: '', nachname: '' }, v.name).replace(/^[\s,–-]+|[\s,–-]+$/g, ''));
  const erste = idsAus(rs.veranstaltungen)[0];
  return pushAnBenutzer(await pushEmpfaenger(DB, id), PUSH.rundschreiben, {
    titel: `Rundschreiben: ${betreff || v.name}`,
    text: `Neue Information vom ${v.name} – die E-Mail ist in deinem Postfach.`,
    pfad: erste ? `/tco/kalender?veranstaltung=${erste}` : '/',
  });
}

/**
 * Nach einem Neustart: Rundschreiben im Versand weiterführen. Zeilen, die beim Abbruch gerade in Arbeit waren, werden
 * als Fehler gezeigt (Zustellung ungewiss) – nicht erneut gesendet.
 *
 * `ruheMinuten` (Job „tco.rundschreiben.wiederaufnahme“, regelmäßig): nur Rundschreiben, an denen seit so vielen Minuten
 * niemand mehr arbeitet (kein Empfänger begonnen, nicht ausgelöst oder fortgesetzt) – ein Versand, den gerade eine andere
 * Instanz des Portals abarbeitet, bleibt unberührt. Ohne Angabe: alle, die in diesem Prozess nicht laufen.
 */
export async function versandWiederaufnehmen(
  log?: { warn: (o: unknown, t: string) => void; info: (o: unknown, t: string) => void },
  o: { ruheMinuten?: number } = {},
): Promise<number[]> {
  const ruhe = Math.max(0, o.ruheMinuten ?? 0);
  const kandidaten = ruhe
    ? await DB`select r.id from tco.rundschreiben r
                where r.status = 'VERSAND'
                  and greatest(r.gesendet_am, r.geaendert_am,
                               (select max(e.begonnen_am) from tco.rundschreiben_empfaenger e where e.rundschreiben_id = r.id))
                      < now() - make_interval(mins => ${ruhe}::int)
                order by r.id`
    : await DB`select id from tco.rundschreiben where status = 'VERSAND' order by id`;
  const offen = kandidaten.map((r) => Number(r.id)).filter((id) => !laeufe.has(id));
  for (const id of offen) {
    await DB`update tco.rundschreiben_empfaenger set status = 'FEHLER', fehler = ${UNTERBROCHEN} where rundschreiben_id = ${id} and status = 'SENDET'`;
    log?.info({ rundschreiben: id }, 'Rundschreiben: Versand wird fortgesetzt');
    void versandStarten(id, log);
  }
  return offen;
}

// ---------------------------------------------------------------- Terminierter Versand
/** höchstens so viele offene Sendetermine je Rundschreiben */
export const TERMINE_MAX = 20;

export interface Termin { id: number; zeitpunkt: string; geplant_von: string | null }

/** offene Sendetermine eines Rundschreibens, frühester zuerst */
export async function termineLesen(db: Db, id: number): Promise<Termin[]> {
  const rows = await db`select id, zeitpunkt, geplant_von from tco.rundschreiben_termine where rundschreiben_id = ${id} order by zeitpunkt, id`;
  return rows.map((r) => ({ id: Number(r.id), zeitpunkt: new Date(r.zeitpunkt as string).toISOString(), geplant_von: (r.geplant_von as string | null) ?? null }));
}

/** geplant_am/geplant_von/geplant_email am Rundschreiben = nächster offener Termin (Liste, Generalversammlung) */
async function naechsterTerminSetzen(tx: Db, id: number): Promise<void> {
  // liefert die Unterabfrage keine Zeile (kein Termin mehr), werden die Spalten leer
  await tx`update tco.rundschreiben set (geplant_am, geplant_von, geplant_email) =
             (select zeitpunkt, geplant_von, geplant_email from tco.rundschreiben_termine where rundschreiben_id = ${id} order by zeitpunkt, id limit 1)
            where id = ${id}`;
}

/**
 * Rundschreiben als Entwurf kopieren: Betreff, Text bzw. eigenes HTML, Antwortadresse, Empfängerauswahl, verlinkte
 * Veranstaltungen, Push-Schalter und Anhänge.
 * Bilder im Text verweisen danach auf die kopierten Anhänge (neue Id, neuer Schlüssel).
 * `terminAus`: Kopie für einen Sendetermin dieses Entwurfs (sonst eine von Hand angelegte Vorlage, kopie_von).
 */
export async function rundschreibenKopieren(tx: Db, id: number, wer: string, o: { terminAus?: boolean } = {}): Promise<number> {
  const [k] = await tx`select betreff, text, html, antwort_an, auswahl, veranstaltungen, push from tco.rundschreiben where id = ${id}`;
  if (!k) throw new BusinessError('Das Rundschreiben gibt es nicht (mehr).', 404);
  const [r] = await tx`insert into tco.rundschreiben (betreff, text, html, antwort_an, auswahl, veranstaltungen, push, kopie_von, termin_aus, erstellt_von, geaendert_von)
                       values (${k.betreff as string}, ${k.text as string}, ${(k.html as string | null) ?? null}, ${(k.antwort_an as string | null) ?? null},
                               ${tx.json(auswahlAus(k.auswahl) as never)}, ${idsAus(k.veranstaltungen)}::int[], ${k.push !== false}, ${o.terminAus ? null : id}, ${o.terminAus ? id : null}, ${wer}, ${wer}) returning id`;
  const neueIds = new Map<number, number>();
  for (const a of await tx`select id from tco.rundschreiben_anhaenge where rundschreiben_id = ${id} order by id`) {
    const [n] = await tx`insert into tco.rundschreiben_anhaenge (rundschreiben_id, dateiname, mime, groesse, inhalt)
                         select ${r.id}, dateiname, mime, groesse, inhalt from tco.rundschreiben_anhaenge where id = ${a.id} returning id`;
    neueIds.set(Number(a.id), Number(n.id));
  }
  if (neueIds.size) await tx`update tco.rundschreiben set text = ${bildIdsErsetzen(k.text as string, neueIds)} where id = ${r.id}`;
  return Number(r.id);
}

/**
 * Fällige Sendetermine (Job „tco.rundschreiben.wiederaufnahme“, regelmäßig): Je Entwurf mit erreichtem Termin wird
 * der Versand ausgelöst – mit dem Stand und der Empfängerliste dieses Augenblicks und dem, der den Termin geplant hat,
 * als Absender. Ist danach noch ein Termin offen, geht eine Kopie hinaus (termin_aus = der Entwurf) und der Entwurf
 * bleibt für die übrigen Termine stehen; der letzte Termin sendet den Entwurf selbst. Sind mehrere Termine zugleich
 * fällig (z. B. nach einer Unterbrechung), geht die E-Mail nur einmal hinaus. Gelingt der Versand nicht (z. B. kein
 * Empfänger, Mailversand nicht eingerichtet), entfallen die fälligen Termine und der Grund steht als Hinweis am Entwurf.
 * Rückgabe: Ids der gesendeten Rundschreiben (Entwurf oder Kopie).
 */
export async function geplanteAusloesen(log?: { warn: (o: unknown, t: string) => void; info: (o: unknown, t: string) => void }): Promise<{ ids: number[]; fehler: string[] }> {
  const faellig = await DB`select r.id, r.betreff,
                                  (select t.geplant_von from tco.rundschreiben_termine t where t.rundschreiben_id = r.id and t.zeitpunkt <= now()
                                    order by t.zeitpunkt desc, t.id desc limit 1) as geplant_von
                             from tco.rundschreiben r
                            where r.status = 'ENTWURF'
                              and exists (select 1 from tco.rundschreiben_termine t where t.rundschreiben_id = r.id and t.zeitpunkt <= now())
                            order by (select min(t.zeitpunkt) from tco.rundschreiben_termine t where t.rundschreiben_id = r.id), r.id`;
  const ids: number[] = [];
  const fehler: string[] = [];
  for (const r of faellig) {
    const id = Number(r.id);
    try {
      const gesendet = await withChange({ ...SYSTEM, username: (r.geplant_von as string) || 'system', action: 'RUNDSCHREIBEN_GEPLANT' }, async (tx) => {
        const [rs] = await tx`select status from tco.rundschreiben where id = ${id} for update`;
        if (rs?.status !== 'ENTWURF') return null;
        // fällige Termine dieses Entwurfs verbrauchen – der späteste fällige bestimmt den Absender
        const due = await tx`delete from tco.rundschreiben_termine where rundschreiben_id = ${id} and zeitpunkt <= now()
                             returning zeitpunkt, geplant_von, geplant_email`;
        if (!due.length) return null;
        const letzter = [...due].sort((a, b) => Date.parse(String(b.zeitpunkt)) - Date.parse(String(a.zeitpunkt)))[0];
        const wer = { name: (letzter.geplant_von as string) || 'system', email: (letzter.geplant_email as string) || null };
        const [rest] = await tx`select count(*)::int as n from tco.rundschreiben_termine where rundschreiben_id = ${id}`;
        const ziel = rest.n > 0 ? await rundschreibenKopieren(tx, id, wer.name, { terminAus: true }) : id;
        const erg = await empfaengerOhneGesperrte(tx, auswahlAus((await tx`select auswahl from tco.rundschreiben where id = ${ziel}`)[0]?.auswahl));
        await versandAusloesen(tx, ziel, wer, erg.empfaenger.length);
        if (ziel === id) await tx`update tco.rundschreiben set geplant_am = null, geplant_von = null, geplant_email = null where id = ${id}`;
        else await naechsterTerminSetzen(tx, id);
        return ziel;
      });
      if (gesendet == null) continue;
      ids.push(gesendet);
      log?.info({ rundschreiben: id, gesendet }, 'Rundschreiben: terminierter Versand ausgelöst');
      void versandStarten(gesendet, log);
    } catch (e) {
      const grund = (e as Error).message;
      fehler.push(`Rundschreiben ${id} („${r.betreff as string}“): ${grund}`);
      await withChange({ ...SYSTEM, action: 'RUNDSCHREIBEN_GEPLANT' }, async (tx) => {
        await tx`delete from tco.rundschreiben_termine where rundschreiben_id = ${id} and zeitpunkt <= now()`;
        await tx`update tco.rundschreiben set hinweis = ${`Terminierter Versand nicht ausgelöst: ${grund}`}, geaendert_am = now()
                  where id = ${id} and status = 'ENTWURF'`;
        await naechsterTerminSetzen(tx, id);
      });
      log?.warn({ rundschreiben: id, err: grund }, 'Rundschreiben: terminierter Versand nicht ausgelöst');
    }
  }
  return { ids, fehler };
}

async function planbar(tx: Db, id: number): Promise<void> {
  const [rs] = await tx`select status from tco.rundschreiben where id = ${id} for update`;
  if (!rs) throw new BusinessError('Das Rundschreiben gibt es nicht (mehr).', 404);
  if (rs.status !== 'ENTWURF') throw new BusinessError('Dieses Rundschreiben wurde bereits gesendet.', 409);
}

/** einen weiteren Sendetermin hinzufügen – nur für Entwürfe */
export async function terminHinzufuegen(tx: Db, id: number, zeitpunkt: string, wer: Ausloeser): Promise<void> {
  await planbar(tx, id);
  if (Date.parse(zeitpunkt) <= Date.now()) throw new BusinessError('Der Versandzeitpunkt liegt in der Vergangenheit.');
  const [s] = await tx`select count(*)::int as n, count(*) filter (where zeitpunkt = ${zeitpunkt}::timestamptz)::int as gleich
                         from tco.rundschreiben_termine where rundschreiben_id = ${id}`;
  if (s.gleich) throw new BusinessError('Zu diesem Zeitpunkt ist das Rundschreiben schon terminiert.', 409);
  if (s.n >= TERMINE_MAX) throw new BusinessError(`Höchstens ${TERMINE_MAX} Sendetermine je Rundschreiben.`);
  await tx`insert into tco.rundschreiben_termine (rundschreiben_id, zeitpunkt, geplant_von, geplant_email) values (${id}, ${zeitpunkt}, ${wer.name}, ${wer.email})`;
  await tx`update tco.rundschreiben set hinweis = null, geaendert_am = now(), geaendert_von = ${wer.name} where id = ${id}`;
  await naechsterTerminSetzen(tx, id);
}

/** einen Sendetermin entfernen */
export async function terminEntfernen(tx: Db, id: number, terminId: number, wer: Ausloeser): Promise<void> {
  await planbar(tx, id);
  const r = await tx`delete from tco.rundschreiben_termine where id = ${terminId} and rundschreiben_id = ${id} returning id`;
  if (!r.length) throw new BusinessError('Diesen Sendetermin gibt es nicht (mehr).', 404);
  await tx`update tco.rundschreiben set geaendert_am = now(), geaendert_von = ${wer.name} where id = ${id}`;
  await naechsterTerminSetzen(tx, id);
}

/**
 * Versand zu genau einem Zeitpunkt planen (ersetzt alle Sendetermine, z. B. Einladung aus den Vorstandssitzungen)
 * bzw. mit zeitpunkt null alle Termine aufheben – nur für Entwürfe
 */
export async function versandPlanen(tx: Db, id: number, zeitpunkt: string | null, wer: Ausloeser): Promise<void> {
  await planbar(tx, id);
  if (zeitpunkt && Date.parse(zeitpunkt) <= Date.now()) throw new BusinessError('Der Versandzeitpunkt liegt in der Vergangenheit.');
  await tx`delete from tco.rundschreiben_termine where rundschreiben_id = ${id}`;
  if (zeitpunkt) await tx`insert into tco.rundschreiben_termine (rundschreiben_id, zeitpunkt, geplant_von, geplant_email) values (${id}, ${zeitpunkt}, ${wer.name}, ${wer.email})`;
  await tx`update tco.rundschreiben set hinweis = null, geaendert_am = now(), geaendert_von = ${wer.name} where id = ${id}`;
  await naechsterTerminSetzen(tx, id);
}

// ---------------------------------------------------------------- Auslösen, Fortsetzen, Wiederholen
export interface Ausloeser { name: string; email: string | null }

/** Empfängerliste festschreiben und das Rundschreiben in den Versand geben; erwartet = Zahl der E-Mails aus der bestätigten Vorschau */
export async function versandAusloesen(tx: Db, id: number, wer: Ausloeser, erwartet: number): Promise<{ mails: number; ohneMail: number; unzustellbar: number }> {
  const [rs] = await tx`select betreff, text, html, auswahl, status from tco.rundschreiben where id = ${id} for update`;
  if (!rs) throw new BusinessError('Das Rundschreiben gibt es nicht (mehr).', 404);
  if (rs.status !== 'ENTWURF') throw new BusinessError('Dieses Rundschreiben wurde bereits gesendet.', 409);
  if (!String(rs.betreff).trim()) throw new BusinessError('Bitte einen Betreff angeben.');
  if (!rs.html && !String(rs.text).trim()) throw new BusinessError('Bitte einen Text eingeben.');
  const v = await vereinLesen(tx);
  if (!v.n8n_mail_url) throw new BusinessError('Der Mailversand ist nicht eingerichtet (Administration → Schnittstellen → E-Mail).');
  const erg = await empfaengerOhneGesperrte(tx, auswahlAus(rs.auswahl));
  if (!erg.empfaenger.length && erg.gesperrt.length) throw new BusinessError('Alle gewählten E-Mail-Adressen sind als unzustellbar vermerkt – bitte zuerst die Adressen berichtigen.');
  if (!erg.empfaenger.length) throw new BusinessError('Kein Empfänger mit E-Mail-Adresse – bitte die Empfängerauswahl prüfen.');
  if (erg.empfaenger.length !== erwartet) {
    throw new BusinessError(`Die Empfängerliste hat sich geändert (jetzt ${erg.empfaenger.length} statt ${erwartet} E-Mails) – bitte die Empfänger noch einmal prüfen.`, 409);
  }
  const zeile = (e: Empfaenger, status: string, fehler: string | null) => ({ email: e.email, adrnrs: e.adrnrs, benutzer: e.benutzer, namen: e.namen, anrede: e.anrede, vorname: e.vorname, nachname: e.nachname, weg: e.weg as string, status, fehler });
  const zeilen = [
    ...erg.empfaenger.map((e) => zeile(e, 'OFFEN', null)),
    ...erg.gesperrt.map((e) => zeile(e, 'UNZUSTELLBAR', e.grund)),
    ...erg.ohneMail.map((o) => {
      const [vorname, ...rest] = o.name.split(' ');
      return { email: null, adrnrs: o.adrnr ? [o.adrnr] : [], benutzer: o.benutzer ? [o.benutzer] : [], namen: o.name, anrede: `Hallo ${vorname}`, vorname, nachname: rest.join(' '), weg: '', status: 'OHNE_MAIL', fehler: o.grund };
    }),
  ];
  await tx`
    insert into tco.rundschreiben_empfaenger (rundschreiben_id, email, adrnrs, benutzer_ids, namen, anrede, vorname, nachname, weg, status, fehler)
    select ${id}, x.email, array(select jsonb_array_elements_text(x.adrnrs)), array(select jsonb_array_elements_text(x.benutzer))::uuid[],
           x.namen, x.anrede, x.vorname, x.nachname, x.weg, x.status, x.fehler
      from jsonb_to_recordset(${tx.json(zeilen as never)})
           as x(email text, adrnrs jsonb, benutzer jsonb, namen text, anrede text, vorname text, nachname text, weg text, status text, fehler text)`;
  await tx`update tco.rundschreiben
              set status = 'VERSAND', hinweis = null, gesendet_am = now(), gesendet_von = ${wer.name}, absender = ${wer.email},
                  absender_name = ${wer.email ? `${wer.name} | ${v.name}` : null}, geaendert_am = now(), geaendert_von = ${wer.name}
            where id = ${id}`;
  return { mails: erg.empfaenger.length, ohneMail: erg.ohneMail.length, unzustellbar: erg.gesperrt.length };
}

/** angehaltenen Versand fortsetzen */
export async function versandFortsetzen(tx: Db, id: number): Promise<void> {
  const r = await tx`update tco.rundschreiben set status = 'VERSAND', hinweis = null, geaendert_am = now() where id = ${id} and status = 'ANGEHALTEN' returning id`;
  if (!r.length) throw new BusinessError('Der Versand ist nicht angehalten.', 409);
}

/** laufenden Versand anhalten – die gerade bearbeitete E-Mail geht noch hinaus */
export async function versandAnhalten(tx: Db, id: number, wer: string): Promise<void> {
  const r = await tx`update tco.rundschreiben set status = 'ANGEHALTEN', hinweis = ${`Versand angehalten von ${wer}.`}, geaendert_am = now()
                      where id = ${id} and status = 'VERSAND' returning id`;
  if (!r.length) throw new BusinessError('Der Versand läuft nicht.', 409);
}

/**
 * Fehlgeschlagene Empfänger erneut zum Versand vormerken. Wurde die Adresse im Mitgliederstamm inzwischen berichtigt
 * oder nachgetragen, gilt die neue – auch für Personen, die beim ersten Versand keine Adresse hatten. Eine Adresse, die
 * in diesem Rundschreiben schon eine Zeile hat, bekommt keine zweite E-Mail; wessen Adresse unzustellbar bleibt, wird übersprungen.
 */
export async function erneutVormerken(tx: Db, id: number, nur?: number[]): Promise<{ vorgemerkt: number; nachgetragen: number }> {
  const [rs] = await tx`select status from tco.rundschreiben where id = ${id} for update`;
  if (!rs) throw new BusinessError('Das Rundschreiben gibt es nicht (mehr).', 404);
  if (rs.status !== 'FERTIG' && rs.status !== 'ANGEHALTEN') throw new BusinessError('Erneut senden geht erst, wenn der Versand abgeschlossen oder angehalten ist.', 409);
  const alle = await tx`select id, email, adrnrs, benutzer_ids::text[] as benutzer, status from tco.rundschreiben_empfaenger where rundschreiben_id = ${id} order by id for update`;
  const vergeben = new Set(alle.filter((z) => z.email).map((z) => String(z.email).toLowerCase()));
  const offen = alle.filter((z) => ['FEHLER', 'OHNE_MAIL', 'UNZUSTELLBAR'].includes(z.status as string) && (!nur || nur.includes(Number(z.id))));
  const aktuell = await adressenLesen(tx, [...new Set(offen.flatMap((z) => z.adrnrs as string[]))]);
  const konten = await benutzerAdressenLesen(tx, [...new Set(offen.flatMap((z) => (z.benutzer as string[] | null) ?? []))]);
  const sperren = await rundschreibenGesperrt(tx, [...offen.map((z) => (z.email as string | null) ?? ''), ...[...aktuell.values(), ...konten.values()].map((a) => a ?? '')]);
  let vorgemerkt = 0, nachgetragen = 0, gesperrt = 0;
  for (const z of offen) {
    const neu = [...new Set([...(z.adrnrs as string[]).map((a) => aktuell.get(a) ?? ''), ...((z.benutzer as string[] | null) ?? []).map((b) => konten.get(b) ?? '')])];
    // nur übernehmen, wenn alle Personen der Zeile jetzt dieselbe, in diesem Rundschreiben noch nicht verwendete Adresse haben
    const adresse = neu.length === 1 && neu[0] && !vergeben.has(neu[0].toLowerCase()) ? neu[0] : null;
    const ziel = adresse ?? (z.email as string | null);
    const sperre = ziel ? sperren.get(ziel.toLowerCase()) : undefined;
    if (sperre) {
      gesperrt++;
      if (z.email) await tx`update tco.rundschreiben_empfaenger set status = 'UNZUSTELLBAR', email = ${ziel}, fehler = ${sperre.grund} where id = ${z.id}`;
      continue;
    }
    if (z.status === 'OHNE_MAIL') {
      if (!adresse) continue;
      await tx`update tco.rundschreiben_empfaenger set email = ${adresse}, weg = ${(z.adrnrs as string[]).length ? 'EIGEN' : 'BENUTZER'}, status = 'OFFEN', fehler = null where id = ${z.id}`;
      vergeben.add(adresse.toLowerCase());
      nachgetragen++;
    } else {
      if (adresse) vergeben.add(adresse.toLowerCase());
      await tx`update tco.rundschreiben_empfaenger set email = ${adresse ?? (z.email as string)}, status = 'OFFEN', fehler = null where id = ${z.id}`;
    }
    vorgemerkt++;
  }
  if (!vorgemerkt && gesperrt) throw new BusinessError('Die Adressen der nicht Erreichten sind weiterhin als unzustellbar vermerkt – bitte zuerst die E-Mail-Adressen berichtigen.');
  if (!vorgemerkt) throw new BusinessError('Es gibt keinen fehlgeschlagenen Empfänger zum erneuten Senden.');
  await tx`update tco.rundschreiben set status = 'VERSAND', hinweis = null, geaendert_am = now() where id = ${id}`;
  return { vorgemerkt, nachgetragen };
}

// ---------------------------------------------------------------- Protokoll
export interface Zaehler { gesamt: number; offen: number; gesendet: number; fehler: number; ohne_mail: number; unzustellbar: number }

export async function zaehlerLesen(db: Db, ids: number[]): Promise<Map<number, Zaehler>> {
  const out = new Map<number, Zaehler>();
  if (!ids.length) return out;
  for (const r of await db`
    select rundschreiben_id as id, count(*) filter (where status not in ('OHNE_MAIL', 'UNZUSTELLBAR'))::int as gesamt, count(*) filter (where status in ('OFFEN', 'SENDET'))::int as offen,
           count(*) filter (where status = 'GESENDET')::int as gesendet, count(*) filter (where status = 'FEHLER')::int as fehler,
           count(*) filter (where status = 'OHNE_MAIL')::int as ohne_mail, count(*) filter (where status = 'UNZUSTELLBAR')::int as unzustellbar
      from tco.rundschreiben_empfaenger where rundschreiben_id = any(${ids}) group by rundschreiben_id`) {
    out.set(Number(r.id), { gesamt: r.gesamt, offen: r.offen, gesendet: r.gesendet, fehler: r.fehler, ohne_mail: r.ohne_mail, unzustellbar: r.unzustellbar });
  }
  return out;
}
export const ZAEHLER_LEER: Zaehler = { gesamt: 0, offen: 0, gesendet: 0, fehler: 0, ohne_mail: 0, unzustellbar: 0 };

export interface NichtErreicht { name: string; strasse: string; plz: string; ort: string; email: string; grund: string }

/** Personen, die das Rundschreiben nicht per E-Mail erreicht hat (Fehler, unzustellbare oder keine Adresse) – mit Anschrift für Brief oder Aushang */
export async function nichtErreichtLesen(db: Db, id: number): Promise<NichtErreicht[]> {
  // Mitglieder mit Anschrift aus dem Mitgliederstamm, Benutzer ohne Mitgliedschaft mit der aus dem Kundenstamm
  const rows = await db`
    select name, strasse, plz, ort, email, grund from (
      select coalesce(nullif(trim(concat_ws(' ', m.vorname, m.nachname)), ''), a.adrnr) as name, coalesce(m.strasse, '') as strasse, coalesce(m.plz, '') as plz,
             coalesce(m.ort, '') as ort, coalesce(e.email, '') as email,
             case when e.status = 'OHNE_MAIL' then coalesce(e.fehler, 'keine E-Mail-Adresse') else coalesce(e.fehler, 'nicht gesendet') end as grund,
             lower(coalesce(m.nachname, '')) as s1, lower(coalesce(m.vorname, '')) as s2, a.adrnr as s3
        from tco.rundschreiben_empfaenger e cross join lateral unnest(e.adrnrs) as a(adrnr) left join tco.mitglieder m on m.adrnr = a.adrnr
       where e.rundschreiben_id = ${id} and e.status in ('FEHLER', 'OHNE_MAIL', 'UNZUSTELLBAR')
      union all
      select coalesce(nullif(trim(concat_ws(' ', k.vorname, k.nachname)), ''), u.display_name, b.id::text), coalesce(k.strasse, ''), coalesce(k.plz, ''),
             coalesce(k.wohnort, ''), coalesce(e.email, ''),
             case when e.status = 'OHNE_MAIL' then coalesce(e.fehler, 'keine E-Mail-Adresse') else coalesce(e.fehler, 'nicht gesendet') end,
             lower(coalesce(k.nachname, u.display_name, '')), lower(coalesce(k.vorname, '')), b.id::text
        from tco.rundschreiben_empfaenger e cross join lateral unnest(e.benutzer_ids) as b(id)
        left join core.users u on u.id = b.id left join tco.kunden k on k.benutzer_id = b.id
       where e.rundschreiben_id = ${id} and e.status in ('FEHLER', 'OHNE_MAIL', 'UNZUSTELLBAR')
    ) x order by s1, s2, s3`;
  return rows.map((r) => ({ name: r.name as string, strasse: (r.strasse as string).trim(), plz: (r.plz as string).trim(), ort: (r.ort as string).trim(), email: r.email as string, grund: r.grund as string }));
}
