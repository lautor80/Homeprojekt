/**
 * „Bitte zum Jahresabschluss“ (Mahnwesen): freundliche E-Mail an alle Personen mit offenen Rechnungen – auch noch nicht fälligen –
 * mit der Bitte, sie bis zum 31.12. zu begleichen. Je Person eine E-Mail mit allen offenen Rechnungen, je Rechnung ein Link.
 *
 *  - Es sind dieselben Posten wie im Mahnlauf (offenePostenLesen): keine Lastschriften, nichts Bezahltes, nichts „In Bearbeitung“.
 *    Mahnsperren gelten; der Mindestbetrag des Mahnwesens gilt nicht (für den Abschluss zählt jeder offene Betrag).
 *  - Keine Mahnstufe, keine Gebühr, keine Buchungssperre: Der Lauf hat die Art ABSCHLUSS, seine Posten tragen Stufe 0.
 *  - Nur von Hand aus der App, nie automatisch. Der Versand läuft im Hintergrund weiter (je Person einige Sekunden wegen Paperless);
 *    die Oberfläche fragt den Lauf ab. Unmittelbar vor jeder E-Mail wird der Zahlungsstand erneut geprüft.
 *  - Link je Rechnung: der vorhandene Freigabelink des Paperless-Dokuments (aus dem Rechnungsversand, ohne Anmeldung), wenn er bis zur
 *    Frist gilt; nur sonst ein neuer (30 Tage). Ohne Dokument liegt die Rechnung als PDF bei.
 */
import { withChange } from '../../../../server/src/db.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import { mailVerfuegbar } from '../../../../server/src/lib/mail.js';
import { DB, paperless, plAktiv, vereinLesen, type Db, type Verein } from '../verein.js';
import { heute as heuteIso, runden } from '../format.js';
import { kontaktLesen, mailSenden, zuidAusAdrnr, type Kontakt, type MailAnhang } from '../kommunikation.js';
import { fuellen, mailtextPruefen, mailtextVorlage, type MailVorlage } from '../mailtexte.js';
import { angebot } from '../zahlung/logik.js';
import {
  ABSCHLUSS_NAME, ABSCHLUSS_PLATZHALTER, ABSCHLUSS_TEXT, abschlussFrist, abschlussWerte, ART_TEXT, notizText, sperreFuer, type OffenerPosten, type PostenArt, type SperreZeile,
} from './logik.js';
import { anhang, aufraeumen, cfgLesen, dokumentId, istDoppelt, jetztText, mahnNotiz, MAX_ANHAENGE, offenePostenLesen, sperrenLesen, type Wer } from './lauf.js';

const PFAD_RECHNUNGEN = '/tco/platz-buchen?ansicht=meine&art=rechnung';
const LINK_TAGE = 30;

interface Person { schuldner: string; name: string; posten: OffenerPosten[]; gesperrt: { nr: string; grund: string }[] }

/** offene Posten je Person; gesperrte Posten (Mahnsperre) stehen getrennt und gehen nie in die E-Mail */
async function personenLesen(db: Db, v: Verein, heute: string, nur?: { art: PostenArt; nr: string }[]): Promise<Person[]> {
  const posten = await offenePostenLesen(db, v, await cfgLesen(db), nur);
  const sperren: SperreZeile[] = await sperrenLesen(db, true, heute);
  const je = new Map<string, Person>();
  for (const p of posten) {
    if (!je.has(p.schuldner)) je.set(p.schuldner, { schuldner: p.schuldner, name: p.name, posten: [], gesperrt: [] });
    const s = sperreFuer(p, sperren, heute);
    if (s) je.get(p.schuldner)!.gesperrt.push({ nr: p.nr, grund: s.grund });
    else je.get(p.schuldner)!.posten.push(p);
  }
  for (const x of je.values()) x.posten.sort((a, b) => a.datum.localeCompare(b.datum) || a.nr.localeCompare(b.nr));
  return [...je.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

const kontaktVon = (db: Db, schuldner: string): Promise<Kontakt | null> => (schuldner.startsWith('K:') ? Promise.resolve(null) : kontaktLesen(db, schuldner));

/** Link zum Online-Bezahlen – nur wenn es für diese Person dort auch geht: Hallenrechnung, Anbieter bereit, aktiver Portalzugang */
async function onlineLink(db: Db, schuldner: string, posten: OffenerPosten[]): Promise<string | null> {
  if (!posten.some((p) => p.art === 'HALLE')) return null;
  const url = await portalUrl().catch(() => null);
  if (!url || !(await angebot(db)).RECHNUNG.length) return null;
  // wie platz/logik.ts ichLesen: Mitglied mit Benutzer, sonst registrierter Hallennutzer (Adressnummer 99 + ZUID)
  const [z] = schuldner.startsWith('99')
    ? await db`select 1 from tco.kunden k join core.users u on u.id = k.benutzer_id where k.zuid = ${zuidAusAdrnr(schuldner)} and u.active limit 1`
    : await db`select 1 from tco.mitglied_benutzer b join core.users u on u.id = b.benutzer_id where b.adrnr = ${schuldner} and u.active limit 1`;
  return z ? `${url}${PFAD_RECHNUNGEN}` : null;
}

/**
 * Vorhandener Freigabelink auf die jüngste Fassung in Paperless, der mindestens bis zur Frist gilt; fehlt er, legt `anlegen` einen neuen an.
 * null ohne Dokument, ohne externe Adresse, ohne passenden Link (nur ohne `anlegen`) oder bei Störung.
 */
async function dokumentLink(v: Verein, p: Pick<OffenerPosten, 'art' | 'nr'>, frist: string, anlegen: boolean): Promise<string | null> {
  if (!plAktiv(v)) return null;
  try {
    const pl = paperless(v);
    const id = await dokumentId(DB, p.art, p.nr);
    if (!id || !pl.freigabeExtern()) return null;
    const fassung = await pl.neuesteVersion(id);
    return (await pl.freigabelinks(fassung, frist))[0] ?? (anlegen ? await pl.freigabelinkAnlegen(fassung, LINK_TAGE) : null);
  } catch { return null; }
}

export interface AbschlussEmpfaenger {
  schuldner: string; name: string; email: string; telefon: string; summe: number;
  posten: { art_txt: string; nr: string; datum: string; faellig: string; betrag: number }[];
  /** Grund, weshalb keine E-Mail möglich ist – null = wählbar */
  hinweis: string | null;
  /** Tag der letzten Bitte zu einem dieser Posten */
  zuletzt: string | null;
}

/** Empfängerliste und Vorbelegung für den Dialog – nur lesend */
export async function abschlussLesen(db: Db = DB, heute = heuteIso()) {
  const v = await vereinLesen(db);
  const vorlage = await mailtextVorlage(db, v, ABSCHLUSS_TEXT);
  const zuletzt = new Map((await db`select art, nr, to_char(max(erledigt_am) at time zone 'Europe/Berlin', 'YYYY-MM-DD') as tag from tco.mahn_posten
                                     where stufe = 0 and status = 'GESENDET' group by art, nr`).map((r) => [`${r.art}:${r.nr}`, r.tag as string]));
  const empfaenger: AbschlussEmpfaenger[] = [];
  for (const p of await personenLesen(db, v, heute)) {
    const k = await kontaktVon(db, p.schuldner);
    const email = (k?.email ?? '').trim();
    empfaenger.push({
      schuldner: p.schuldner, name: p.name, email, telefon: k?.telefon ?? '', summe: runden(p.posten.reduce((s, x) => s + x.betrag, 0)),
      posten: p.posten.map((x) => ({ art_txt: ART_TEXT[x.art], nr: x.nr, datum: x.datum, faellig: x.faellig, betrag: x.betrag })),
      hinweis: !p.posten.length ? `Mahnsperre: ${p.gesperrt.map((s) => s.grund)[0]}`
        : !k ? 'kein Mitglied bzw. Kunde zum Namen gefunden' : !email ? 'keine E-Mail-Adresse hinterlegt' : null,
      zuletzt: p.posten.map((x) => zuletzt.get(`${x.art}:${x.nr}`) ?? '').sort().at(-1) || null,
    });
  }
  // Hallenrechnungen, die der Kunde womöglich noch gar nicht hat: gehören nicht in die Bitte, sollten zum Abschluss aber versendet sein
  const status = (await cfgLesen(db)).halle_gedruckt ? ['1'] : ['1', '2'];
  const [n] = await db`select count(*)::int as anzahl, coalesce(sum(k.betrag), 0)::float8 as betrag from tco.rgkopf k
                        where k.status = any(${status}) and k.betrag > 0 and coalesce(k.zahlart, '') <> 'LASTSCHRIFT'
                          and not exists (select 1 from tco.gs_gutscheine g where g.rgnr_txt = k.rgnr_txt and g.status = 'BESTELLT')`;
  return {
    frist: abschlussFrist(heute), betreff: vorlage.betreff, text: vorlage.text, platzhalter: Object.keys(ABSCHLUSS_PLATZHALTER), empfaenger,
    nicht_versendet: { anzahl: n.anzahl as number, betrag: Number(n.betrag) }, mail: await mailVerfuegbar(),
  };
}

export interface AbschlussText extends MailVorlage { frist: string }

function pruefen(t: AbschlussText, heute: string) {
  if (t.frist < heute) throw new BusinessError('Das Datum „Bitte bezahlen bis“ liegt in der Vergangenheit.');
  mailtextPruefen(ABSCHLUSS_TEXT, t);
}

/** E-Mail an eine Person, wie sie hinausginge – mit den vorhandenen Links; fehlende entstehen erst beim Senden */
export async function abschlussVorschau(t: AbschlussText & { schuldner: string }, heute = heuteIso()): Promise<MailVorlage> {
  pruefen(t, heute);
  const v = await vereinLesen(DB);
  const p = (await personenLesen(DB, v, heute)).find((x) => x.schuldner === t.schuldner);
  if (!p?.posten.length) throw new BusinessError('Diese Person hat keine offenen Rechnungen mehr.', 404);
  const mitDokument = new Set<string>();
  const links = new Map<string, string>();
  for (const x of p.posten) { const l = await dokumentLink(v, x, t.frist, false); if (l) links.set(x.nr, l); }
  if (plAktiv(v) && paperless(v).freigabeExtern()) for (const x of p.posten) if (await dokumentId(DB, x.art, x.nr)) mitDokument.add(x.nr);
  const w = abschlussWerte(v, (await kontaktVon(DB, p.schuldner))?.vorname ?? '', p.posten, t.frist, {
    links, ohneLink: (nr) => (mitDokument.has(nr) ? '[Link zur Rechnung – wird beim Senden erzeugt]' : '(liegt als PDF bei)'), online: await onlineLink(DB, p.schuldner, p.posten),
  });
  return { betreff: fuellen(t.betreff, w), text: fuellen(t.text, w) };
}

/**
 * Versand starten: hält die Posten der gewählten Personen als Lauf fest und sendet im Hintergrund. `fertig` löst sich mit dem Ende
 * des Versands (Tests); die Route wartet nicht darauf.
 */
export async function abschlussStarten(o: AbschlussText & { schuldner: string[]; wer: Wer }, heute = heuteIso()): Promise<{ id: number; personen: number; fertig: Promise<void> }> {
  pruefen(o, heute);
  if (!(await mailVerfuegbar())) throw new BusinessError('Der E-Mail-Versand ist nicht eingerichtet (Administration → Schnittstellen) – es wurde nichts gesendet.');
  const v = await vereinLesen(DB);
  const wahl = new Set(o.schuldner);
  const personen = (await personenLesen(DB, v, heute)).filter((p) => wahl.has(p.schuldner) && p.posten.length);
  if (!personen.length) throw new BusinessError('Die gewählten Personen haben keine offenen Rechnungen mehr – es wurde nichts gesendet.');
  await aufraeumen();
  const ctx = { userId: o.wer.id, username: o.wer.name, action: 'MAHN_ABSCHLUSS' };
  let id: number;
  try {
    id = await withChange(ctx, async (tx) => {
      // Reste eines abgebrochenen Laufs (Neustart des Portals): nicht als „vorgeschlagen“ stehen lassen
      await tx`update tco.mahn_posten p set status = 'FEHLER', meldung = 'Versand abgebrochen – nicht gesendet', erledigt_am = now()
                 from tco.mahn_lauf l where l.id = p.lauf_id and l.art = 'ABSCHLUSS' and l.status <> 'LAEUFT' and p.status = 'VORSCHLAG'`;
      const [l] = await tx`insert into tco.mahn_lauf (art, modus, status, stichtag, gestartet_von) values ('ABSCHLUSS', 'SENDEN', 'LAEUFT', ${heute}, ${o.wer.name}) returning id`;
      for (const p of personen) {
        for (const x of p.posten) {
          await tx`insert into tco.mahn_posten (lauf_id, art, nr, schuldner, name, betrag, faellig, stufe, stufe_name, frist)
                   values (${l.id}, ${x.art}, ${x.nr}, ${x.schuldner}, ${x.name}, ${x.betrag}, ${x.faellig}, 0, ${ABSCHLUSS_NAME}, ${o.frist})`;
        }
      }
      return l.id as number;
    });
  } catch (e) {
    if (istDoppelt(e)) throw new BusinessError('Es läuft bereits ein Versand im Mahnwesen – bitte dessen Ende abwarten.', 409);
    throw e;
  }
  const fertig = (async () => {
    try {
      for (const p of personen) await personSenden(id, p, o, heute);
      await DB`update tco.mahn_lauf set status = 'FERTIG', beendet_am = now() where id = ${id}`;
    } catch (e) {
      const m = String((e as Error).message).slice(0, 500);
      await DB`update tco.mahn_posten set status = 'FEHLER', meldung = 'Versand abgebrochen – nicht gesendet', erledigt_am = now() where lauf_id = ${id} and status = 'VORSCHLAG'`.catch(() => null);
      await DB`update tco.mahn_lauf set status = 'FEHLER', beendet_am = now(), meldung = ${m} where id = ${id}`.catch(() => null);
    }
  })();
  return { id, personen: personen.length, fertig };
}

async function personSenden(laufId: number, person: Person, o: AbschlussText & { wer: Wer }, heute: string): Promise<void> {
  const ctx = { userId: o.wer.id, username: o.wer.name, action: 'MAHN_ABSCHLUSS' };
  const setzen = (status: 'GESENDET' | 'NICHT_ERREICHBAR' | 'FEHLER' | 'ENTFALLEN', posten: { art: PostenArt; nr: string; betrag: number }[], an: string, meldung: string | null) =>
    withChange(ctx, async (tx) => {
      for (const p of posten) {
        await tx`update tco.mahn_posten set status = ${status}, weg = ${status === 'GESENDET' ? 'MAIL' : null}, an = ${an}, meldung = ${meldung?.slice(0, 500) ?? null}, betrag = ${p.betrag},
                        erledigt_am = now(), erledigt_von = ${o.wer.name} where lauf_id = ${laufId} and art = ${p.art} and nr = ${p.nr} and status = 'VORSCHLAG'`;
      }
    });
  let an = '';
  let offen: OffenerPosten[] = person.posten;
  let gesendet = false;
  try {
    // der Lauf lebt noch (aufraeumen gibt Läufe nach 30 Minuten frei)
    await DB`update tco.mahn_lauf set gestartet_am = now() where id = ${laufId} and gestartet_am < now() - interval '10 minutes'`;
    const v = await vereinLesen(DB);
    offen = (await personenLesen(DB, v, heute, person.posten.map((p) => ({ art: p.art, nr: p.nr })))).flatMap((p) => p.posten);
    const weg = person.posten.filter((p) => !offen.some((x) => x.art === p.art && x.nr === p.nr));
    if (weg.length) await setzen('ENTFALLEN', weg, '', 'inzwischen bezahlt bzw. gesperrt');
    if (!offen.length) return;
    const kontakt = await kontaktVon(DB, person.schuldner);
    an = (kontakt?.email ?? '').trim();
    if (!an) return await setzen('NICHT_ERREICHBAR', offen, '', 'keine E-Mail-Adresse hinterlegt');

    const cfg = await cfgLesen(DB);
    const links = new Map<string, string>();
    for (const p of offen) { const l = await dokumentLink(v, p, o.frist, true); if (l) links.set(p.nr, l); }
    // Rechnungen ohne Link liegen immer bei, die übrigen nach der Einstellung „als PDF beilegen“
    const anhaenge: MailAnhang[] = [];
    const beigelegt = new Set<string>();
    const ohne = offen.filter((p) => !links.has(p.nr));
    for (const p of [...ohne, ...(cfg.anhang ? offen.filter((x) => links.has(x.nr)).slice(0, Math.max(0, MAX_ANHAENGE - ohne.length)) : [])]) {
      const a = await anhang(v, p);
      if (a) { anhaenge.push(a); beigelegt.add(p.nr); }
    }
    const werte = abschlussWerte(v, kontakt?.vorname ?? '', offen, o.frist, {
      links, ohneLink: (nr) => (beigelegt.has(nr) ? '(liegt als PDF bei)' : ''), online: await onlineLink(DB, person.schuldner, offen),
    });
    const r = await mailSenden(v, {
      modus: 'senden', anwendung: 'MAHNUNG', objekt: offen.map((p) => p.nr).join(',').slice(0, 200), an, bcc: cfg.kopie_an || undefined,
      betreff: fuellen(o.betreff, werte), text: fuellen(o.text, werte), benutzer: o.wer.name, anhaenge, persoenlich: false,
      absender: cfg.absender || undefined, absender_name: cfg.absender ? cfg.absender_name || v.name : undefined, antwort_an: cfg.antwort_an || undefined,
      wiederholung: { art: 'NEU_AUSLOESEN', hinweis: 'Diese Bitte wird nicht unverändert wiederholt – die Rechnung könnte inzwischen bezahlt sein. Im Mahnwesen „Bitte zum Jahresabschluss“ erneut senden; dort wird der Zahlungsstand geprüft.' },
    });
    if (r.status !== 'gesendet') return await setzen('NICHT_ERREICHBAR', offen, an, r.fehler || r.hinweis || `Versand nicht bestätigt (Status ${r.status})`);
    gesendet = true;
    await setzen('GESENDET', offen, an, null);
    for (const p of offen) {
      await mahnNotiz(v, p.art, p.nr, notizText({
        stufe_name: ABSCHLUSS_NAME, ergebnis: 'GESENDET', zeitpunkt: jetztText(), wer: o.wer.name, lauf_id: laufId, an, betrag: p.betrag, frist: o.frist, anhaenge: anhaenge.map((a) => a.dateiname),
      }));
    }
  } catch (e) {
    // eine gescheiterte Person hält die übrigen nicht auf; ging die E-Mail schon hinaus, ist der Vermerk das Problem, nicht der Versand
    if (gesendet) throw e;
    await setzen('FEHLER', offen, an, (e as Error).message);
  }
}
