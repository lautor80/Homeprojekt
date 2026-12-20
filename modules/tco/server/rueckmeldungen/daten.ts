/**
 * Rückmeldungen (Sport, 20.12.2026): liest die Rückmeldungen des Vereinskalenders für die Auswertung – je Termin wer
 * eingeladen ist, wer wie geantwortet hat, Bedarf und Quote, bei Medenspielen die LK aus der Meldeliste und wer laut
 * Spielbericht gespielt hat. Dazu Erinnern (Knopf und Job), Ersatz vorschlagen und anfragen.
 *
 * Eingeladen sind bei Terminen mit Gruppen die Mitglieder der Gruppen samt Untergruppen (Medenspiel: nur die in nuLiga
 * gemeldeten) und wer als Ersatz angefragt wurde; bei Terminen ohne Gruppe alle aktiven Mitglieder – dort zählt die
 * Auswertung nur die Zahl, Namen gibt es nur von denen, die geantwortet haben.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { portalUrl } from '../../../../server/src/kennwort.js';
import type { Db, Verein } from '../verein.js';
import { condense } from '../format.js';
import { gruppenLesen, mitUntergruppen } from '../gruppen/logik.js';
import { mailSenden } from '../kommunikation.js';
import { fuellen, mailtextVorlage } from '../mailtexte.js';
import { medenSpieler } from '../kalender/logik.js';
import { eingeladene, jeAdresse, terminText, veranstaltungLink, ZUGANG_HINWEIS } from '../kalender/einladung.js';
import { spieltagZumTermin } from '../kalender/routes.js';
import type { SbDaten } from '../sport/spielbericht-logik.js';
import {
  rmBedarf, rmBereich, rmErinnerungFaellig, rmErsatzReihenfolge, rmIstJugend, rmQuote, rmSichtbar, rmZuWenig,
  type RmBereich, type RmSicht, type RmStatus,
} from './regeln.js';

export interface RmPerson {
  adrnr: string; name: string; status: RmStatus | null; kommentar: string | null; geaendert_am: string | null; geaendert_von: string | null;
  begleitung: number; lk: number | null; gespielt: boolean; angefragt: boolean;
}
export interface RmTermin {
  id: number; titel: string; beginn: string; ende: string | null; ganztags: boolean; kategorie: string; bereich: RmBereich; jugend: boolean;
  medenspiel: boolean; abgesagt: boolean; vorbei: boolean; anmeldeschluss: string | null;
  /** Mannschaft: Medenspiel = Konkurrenz und Nummer, sonst die Gruppen; null bei anderen Terminen */
  team: { key: string; text: string } | null;
  gruppen: number[]; gruppen_namen: string[];
  bedarf: number | null; ziel_teilnehmer: number | null;
  eingeladen: number; zusagen: number; begleitung: number; ersatz: number; vielleicht: number; absagen: number; warteliste: number;
  /** ohne Rückmeldung (bei Terminen ohne Gruppe: aktive Mitglieder ohne Rückmeldung) */
  offen: number;
  /** Anteil, der geantwortet hat; null ohne Eingeladene */
  quote: number | null;
  zuWenig: boolean;
  /** alle Personen mit Rückmeldung – bei Terminen mit Gruppe auch die ohne */
  personen: RmPerson[];
  /** ohne Gruppe: Namen der Offenen sind nicht gelistet */
  alleMitglieder: boolean;
  erinnert: { am: string; automatisch: boolean; personen: number } | null;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const nameAus = (r: Record<string, unknown>) => condense(`${r.vorname ?? ''} ${r.nachname ?? ''}`) || String(r.adrnr);

/** Gruppen, in denen das Mitglied des Benutzers Mannschaftsführer ist, samt Untergruppen */
export async function mfGruppen(db: Db, benutzerId: string | null): Promise<number[]> {
  if (!benutzerId) return [];
  const ids = (await db`select g.gruppe_id from tco.kal_gruppe_mitglieder g join tco.mitglied_benutzer b on b.adrnr = g.adrnr
                         where b.benutzer_id = ${benutzerId} and g.rolle ilike '%mannschaftsf%'`).map((r) => Number(r.gruppe_id));
  return mitUntergruppen(db, ids);
}

interface EvRow {
  id: number; titel: string; kategorie: string; beginn: string; ende: string | null; ganztags: boolean; anmeldung: boolean; anmeldeschluss: string | null;
  max_teilnehmer: number | null; ziel_teilnehmer: number | null; gruppen: number[]; abgesagt: boolean; medenspiel: boolean;
  konkurrenz: string | null; nr: number | null; saison: string | null;
}
const EV_FELDER = (db: Db) => db`e.id, e.titel, e.kategorie, e.beginn, e.ende, e.ganztags, e.anmeldung, e.anmeldeschluss, e.max_teilnehmer,
  e.ziel_teilnehmer, e.gruppen, e.abgesagt, (e.nuliga_id is not null) as medenspiel, e.nuliga_konkurrenz as konkurrenz, e.nuliga_nr as nr, e.nuliga_saison as saison`;
const evAus = (r: Record<string, unknown>): EvRow => ({
  ...(r as unknown as EvRow), id: Number(r.id), beginn: iso(r.beginn)!, ende: iso(r.ende), anmeldeschluss: iso(r.anmeldeschluss),
  gruppen: ((r.gruppen as number[]) ?? []).map(Number), nr: r.nr == null ? null : Number(r.nr),
  max_teilnehmer: r.max_teilnehmer == null ? null : Number(r.max_teilnehmer), ziel_teilnehmer: r.ziel_teilnehmer == null ? null : Number(r.ziel_teilnehmer),
});

type Pfade = Map<number, { name: string; pfad: string }>;
async function pfadeLesen(db: Db): Promise<Pfade> {
  return new Map((await gruppenLesen(db)).map((g) => [g.id, { name: g.name, pfad: g.pfad }]));
}
function einordnen(e: EvRow, pfade: Pfade) {
  const t = { kategorie: e.kategorie, medenspiel: e.medenspiel, titel: e.titel, konkurrenz: e.konkurrenz, gruppenPfade: e.gruppen.map((g) => pfade.get(g)?.pfad ?? '') };
  return { bereich: rmBereich(t), jugend: rmIstJugend(t) };
}
function teamVon(e: EvRow, bereich: RmBereich, pfade: Pfade): RmTermin['team'] {
  if (bereich !== 'MANNSCHAFT') return null;
  if (e.medenspiel && e.konkurrenz) {
    return { key: `M:${e.konkurrenz}|${e.nr ?? 1}|${e.saison ?? ''}`, text: `${e.konkurrenz}${e.nr && e.nr > 1 ? ` ${e.nr}` : ''}${e.saison ? ` · ${e.saison}` : ''}` };
  }
  if (!e.gruppen.length) return { key: `T:${e.titel}`, text: e.titel };
  const g = [...e.gruppen].sort((a, b) => a - b);
  return { key: `G:${g.join(',')}`, text: g.map((x) => pfade.get(x)?.name ?? `Gruppe ${x}`).join(', ') };
}

/** ein Termin mit Einordnung, falls die Sicht ihn sehen darf – sonst 404 */
export async function rmTerminPruefen(db: Db, id: number, sicht: RmSicht) {
  const [r] = await db`select ${EV_FELDER(db)} from tco.kal_events e where e.id = ${id}`;
  if (!r) throw new BusinessError('Termin nicht gefunden.', 404);
  const e = evAus(r);
  const pfade = await pfadeLesen(db);
  const { bereich, jugend } = einordnen(e, pfade);
  if (!rmSichtbar(sicht, bereich, e.gruppen)) throw new BusinessError('Termin nicht gefunden.', 404);
  return { e, bereich, jugend, pfade };
}

/** Mannschaftsgröße aus dem Spieltag (4er/6er) und wer laut Spielbericht gespielt hat (Adressnummern) */
async function spieltagInfo(db: Db, eventId: number): Promise<{ format: string | null; gespielt: Set<string> }> {
  const st = await spieltagZumTermin(db, eventId);
  if (!st) return { format: null, gespielt: new Set() };
  const [s] = await db`select s.format, b.daten from tco.sb_spieltage s left join tco.sb_berichte b on b.spieltag_id = s.id where s.id = ${st}`;
  const d = s?.daten as SbDaten | null | undefined;
  const ids = new Set<string>();
  for (const m of [...(d?.einzel ?? []), ...(d?.doppel ?? [])]) for (const p of [...m.a, ...m.b]) if (p?.id_nr) ids.add(String(p.id_nr));
  const gespielt = ids.size
    ? new Set((await db`select adrnr from tco.mitgliedera where id_nr = any(${[...ids]}::text[])`).map((r) => String(r.adrnr)))
    : new Set<string>();
  return { format: (s?.format as string | null) ?? null, gespielt };
}

/** aktive Mitglieder der Gruppen (samt Untergruppen) – je Gruppensatz einmal gelesen */
function gruppenCache(db: Db) {
  const cache = new Map<string, Promise<string[]>>();
  return (gruppen: number[]) => {
    const k = [...gruppen].sort((a, b) => a - b).join(',');
    if (!cache.has(k)) {
      cache.set(k, (async () => {
        const ids = await mitUntergruppen(db, gruppen);
        return (await db`select distinct gm.adrnr from tco.kal_gruppe_mitglieder gm join tco.mitglieder m on m.adrnr = gm.adrnr
                          where gm.gruppe_id = any(${ids}) and (m.austritt is null or m.austritt >= current_date)`).map((r) => String(r.adrnr));
      })());
    }
    return cache.get(k)!;
  };
}

/**
 * Termine mit Anmeldung im Zeitraum, die die Sicht sehen darf, mit allen Zahlen und Personen.
 * `ids` grenzt auf einzelne Termine ein (Erinnern, Ersatz).
 */
export async function rmTermineLesen(db: Db, o: { von: string; bis: string; sicht: RmSicht; ids?: number[]; jetzt?: Date }): Promise<RmTermin[]> {
  const jetzt = o.jetzt ?? new Date();
  const rows = (await db`select ${EV_FELDER(db)} from tco.kal_events e
                          where e.anmeldung and coalesce(e.ende, e.beginn) >= ${o.von}::date and e.beginn < (${o.bis}::date + 1)
                            ${o.ids ? db`and e.id = any(${o.ids}::int[])` : db``}
                          order by e.beginn, e.id`).map(evAus);
  const pfade = await pfadeLesen(db);
  const sichtbar = rows.map((e) => ({ e, ...einordnen(e, pfade) })).filter((x) => rmSichtbar(o.sicht, x.bereich, x.e.gruppen));
  if (!sichtbar.length) return [];
  const ids = sichtbar.map((x) => x.e.id);
  const antworten = await db`select a.event_id, a.adrnr, a.status, a.begleitung, a.kommentar, a.geaendert_am, a.geaendert_von, m.vorname, m.nachname
                               from tco.kal_anmeldungen a left join tco.mitglieder m on m.adrnr = a.adrnr where a.event_id = any(${ids}::int[])`;
  const ersatz = await db`select event_id, adrnr from tco.kal_ersatz where event_id = any(${ids}::int[])`;
  const erinnert = await db`select distinct on (event_id) event_id, am, automatisch, personen from tco.kal_erinnerungen
                             where event_id = any(${ids}::int[]) order by event_id, am desc`;
  const [{ n: aktive }] = await db`select count(*)::int as n from tco.mitglieder where eintritt is not null and (austritt is null or austritt >= current_date)`;
  const mitglieder = gruppenCache(db);
  const namen = new Map<string, string>();
  const fehlendeNamen = new Set<string>();

  const termine: RmTermin[] = [];
  for (const { e, bereich, jugend } of sichtbar) {
    const ms = e.medenspiel ? await medenSpieler(db, e.id) : null;
    const st = e.medenspiel ? await spieltagInfo(db, e.id) : { format: null, gespielt: new Set<string>() };
    const angefragt = new Set(ersatz.filter((x) => Number(x.event_id) === e.id).map((x) => String(x.adrnr)));
    const meine = antworten.filter((a) => Number(a.event_id) === e.id);
    for (const a of meine) namen.set(String(a.adrnr), nameAus(a));
    const eingeladen = new Set<string>();
    if (e.gruppen.length) {
      for (const a of await mitglieder(e.gruppen)) if (!ms || ms.has(a)) eingeladen.add(a);
      for (const a of angefragt) eingeladen.add(a);
    }
    for (const a of meine) eingeladen.add(String(a.adrnr));
    const personen: RmPerson[] = [...eingeladen].map((adrnr) => {
      const a = meine.find((x) => String(x.adrnr) === adrnr);
      if (!namen.has(adrnr)) fehlendeNamen.add(adrnr);
      return {
        adrnr, name: '', status: (a?.status as RmStatus | undefined) ?? null, kommentar: (a?.kommentar as string | null) ?? null,
        geaendert_am: iso(a?.geaendert_am), geaendert_von: (a?.geaendert_von as string | null) ?? null, begleitung: Number(a?.begleitung ?? 0),
        lk: ms?.get(adrnr) ?? null, gespielt: st.gespielt.has(adrnr), angefragt: angefragt.has(adrnr),
      };
    });
    const zahl = (s: RmStatus) => meine.filter((a) => a.status === s).length;
    const zusagen = zahl('ZUSAGE');
    const begleitung = meine.filter((a) => a.status === 'ZUSAGE').reduce((s, a) => s + Number(a.begleitung ?? 0), 0);
    const gesamt = e.gruppen.length ? eingeladen.size : Math.max(Number(aktive), meine.length);
    const bedarf = rmBedarf({ ziel_teilnehmer: e.ziel_teilnehmer, medenspiel: e.medenspiel, format: st.format, max_teilnehmer: e.max_teilnehmer });
    const er = erinnert.find((x) => Number(x.event_id) === e.id);
    termine.push({
      id: e.id, titel: e.titel, beginn: e.beginn, ende: e.ende, ganztags: e.ganztags, kategorie: e.kategorie, bereich, jugend, medenspiel: e.medenspiel,
      abgesagt: e.abgesagt, vorbei: new Date(e.ende ?? e.beginn) < jetzt, anmeldeschluss: e.anmeldeschluss,
      team: teamVon(e, bereich, pfade), gruppen: e.gruppen, gruppen_namen: e.gruppen.map((g) => pfade.get(g)?.name ?? `Gruppe ${g}`),
      bedarf, ziel_teilnehmer: e.ziel_teilnehmer,
      eingeladen: gesamt, zusagen, begleitung, ersatz: zahl('ERSATZ'), vielleicht: zahl('VIELLEICHT'), absagen: zahl('ABSAGE'), warteliste: zahl('WARTELISTE'),
      offen: Math.max(0, gesamt - meine.length), quote: rmQuote(meine.length, gesamt), zuWenig: rmZuWenig({ bedarf, zusagen, begleitung, abgesagt: e.abgesagt }),
      personen, alleMitglieder: !e.gruppen.length,
      erinnert: er ? { am: iso(er.am)!, automatisch: !!er.automatisch, personen: Number(er.personen) } : null,
    });
  }
  if (fehlendeNamen.size) {
    for (const r of await db`select adrnr, vorname, nachname from tco.mitglieder where adrnr = any(${[...fehlendeNamen]}::text[])`) namen.set(String(r.adrnr), nameAus(r));
  }
  for (const t of termine) {
    for (const p of t.personen) p.name = namen.get(p.adrnr) ?? p.adrnr;
    t.personen.sort((a, b) => (a.lk ?? 99) - (b.lk ?? 99) || a.name.localeCompare(b.name, 'de'));
  }
  return termine;
}

// ---------------------------------------------------------------- Erinnern

/** Adressnummern ohne Rückmeldung (bei Terminen ohne Gruppe: alle aktiven Mitglieder ohne Rückmeldung) */
async function offeneLesen(db: Db, t: RmTermin): Promise<string[]> {
  if (!t.alleMitglieder) return t.personen.filter((p) => !p.status).map((p) => p.adrnr);
  return (await db`select m.adrnr from tco.mitglieder m
                    where m.eintritt is not null and (m.austritt is null or m.austritt >= current_date)
                      and not exists (select 1 from tco.kal_anmeldungen a where a.event_id = ${t.id} and a.adrnr = m.adrnr)`).map((r) => String(r.adrnr));
}

export interface RmErinnerung { event_id: number; titel: string; adrnrs: string[]; mails: number; ohneMail: number; fehler: string[]; text: string }

/**
 * Erinnerung an alle ohne Rückmeldung: Push (die App schickt sie nach dem Speichern) und – wenn der Mailversand eingerichtet ist –
 * eine E-Mail je Adresse mit dem Link zum Termin (Text wie die Einladung, Betreff mit „Erinnerung:“ davor).
 */
export async function rmErinnern(db: Db, v: Verein, t: RmTermin, o: { wer: string; automatisch: boolean }): Promise<RmErinnerung> {
  if (t.abgesagt) throw new BusinessError('Der Termin ist abgesagt.');
  if (t.vorbei) throw new BusinessError('Der Termin ist vorbei.');
  const adrnrs = await offeneLesen(db, t);
  if (!adrnrs.length) throw new BusinessError('Alle haben sich schon zurückgemeldet.');
  const r: RmErinnerung = { event_id: t.id, titel: t.titel, adrnrs, mails: 0, ohneMail: 0, fehler: [], text: '' };
  const url = await portalUrl();
  if (url && v.n8n_mail_url) {
    const link = veranstaltungLink(url, t.id);
    const vorlage = await mailtextVorlage(db, v, 'kalender.einladung');
    const werte = {
      Titel: t.titel, Termin: terminText(t), Ort: '', Link: link,
      Anmeldeschluss: t.anmeldeschluss ? `Bitte melden Sie sich bis ${new Date(t.anmeldeschluss).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} Uhr an oder ab.` : '',
    };
    const betreff = `Erinnerung: ${fuellen(vorlage.betreff, werte)}`, text = fuellen(vorlage.text, werte);
    const set = new Set(adrnrs);
    const personen = (await eingeladene(db, { id: t.id, gruppen: [] })).filter((p) => set.has(p.adrnr));
    // als Ersatz Angefragte oder Mitglieder ohne Eintritt stehen nicht in „eingeladene“ ohne Gruppe – die bekommen nur den Push
    r.ohneMail = adrnrs.length - personen.filter((p) => p.email).length;
    for (const p of jeAdresse(personen)) {
      try {
        const m = await mailSenden(v, {
          modus: 'senden', anwendung: 'Vereinskalender', objekt: p.adrnr, an: p.an, benutzer: o.wer, anhaenge: [],
          betreff: fuellen(betreff, { Vorname: p.vorname, Zugang: p.zugang ? '' : ZUGANG_HINWEIS }), text: fuellen(text, { Vorname: p.vorname, Zugang: p.zugang ? '' : ZUGANG_HINWEIS }),
        });
        if (m.status === 'fehler') throw new Error(m.fehler ?? 'Versand fehlgeschlagen');
        r.mails++;
      } catch (err) { r.fehler.push(`${p.an}: ${(err as Error).message}`); }
    }
  }
  await db`insert into tco.kal_erinnerungen (event_id, automatisch, personen, mails, von) values (${t.id}, ${o.automatisch}, ${adrnrs.length}, ${r.mails}, ${o.wer})`;
  const teile = [`${adrnrs.length} ${adrnrs.length === 1 ? 'Person' : 'Personen'} ohne Rückmeldung erinnert (Push)`];
  if (r.mails) teile.push(`${r.mails} E-Mail${r.mails === 1 ? '' : 's'}`);
  if (!v.n8n_mail_url || !url) teile.push('keine E-Mails – Mailversand nicht eingerichtet');
  if (r.fehler.length) teile.push(`${r.fehler.length} nicht zugestellt`);
  r.text = `„${t.titel}“: ${teile.join(', ')}.`;
  return r;
}

export interface RmCfg { auto: boolean; tage: number; nur_gruppen: boolean }
export async function rmCfgLesen(db: Db): Promise<RmCfg> {
  const [c] = await db`select auto, tage, nur_gruppen from tco.kal_rm_cfg where id = 1`;
  return { auto: !!c?.auto, tage: Number(c?.tage ?? 3), nur_gruppen: c ? !!c.nur_gruppen : true };
}
export async function rmCfgSichern(tx: Db, c: RmCfg): Promise<void> {
  await tx`insert into tco.kal_rm_cfg (id, auto, tage, nur_gruppen) values (1, ${c.auto}, ${c.tage}, ${c.nur_gruppen})
           on conflict (id) do update set auto = excluded.auto, tage = excluded.tage, nur_gruppen = excluded.nur_gruppen`;
}

/** Job: fällige automatische Erinnerungen (jeder Termin einmal) – liefert die Versände für den Push */
export async function rmErinnerungLauf(db: Db, v: Verein, jetzt = new Date()): Promise<RmErinnerung[]> {
  const cfg = await rmCfgLesen(db);
  if (!cfg.auto) return [];
  const von = jetzt.toISOString().slice(0, 10);
  const bis = new Date(jetzt.getTime() + (cfg.tage + 1) * 86_400_000).toISOString().slice(0, 10);
  const schon = new Set((await db`select distinct event_id from tco.kal_erinnerungen where automatisch`).map((r) => Number(r.event_id)));
  const alle: RmSicht = { alle: true, mannschaften: true, jugend: true, mfGruppen: [] };
  const out: RmErinnerung[] = [];
  for (const t of await rmTermineLesen(db, { von, bis, sicht: alle, jetzt })) {
    if (!rmErinnerungFaellig(cfg, { ...t, anmeldung: true, gruppen: t.gruppen, schonAuto: schon.has(t.id) }, jetzt)) continue;
    if (!t.offen) continue;
    try { out.push(await rmErinnern(db, v, t, { wer: 'Automatische Erinnerung', automatisch: true })); }
    catch { /* niemand offen oder Termin inzwischen geschlossen */ }
  }
  return out;
}

// ---------------------------------------------------------------- Ersatz

export interface RmKandidat {
  adrnr: string; name: string; status: RmStatus | null; lk: number | null; rang: number | null; mannschaft: number | null;
  /** gleicher Tag schon anderswo zugesagt (Titel) */
  amTag: string[]; angefragt: boolean;
}

/**
 * Ersatzvorschlag für einen Mannschaftstermin: Medenspiel – alle in nuLiga für die Konkurrenz gemeldeten Mitglieder (auch aus den
 * anderen Mannschaften), sonst die Mitglieder der Gruppen. Ohne Zusage/Absage; „Als Ersatz“ zuerst, dann „Vielleicht“, dann ohne Antwort.
 */
export async function rmErsatzVorschlag(db: Db, t: RmTermin): Promise<RmKandidat[]> {
  if (t.bereich !== 'MANNSCHAFT') throw new BusinessError('Ersatz gibt es nur bei Mannschaftsterminen.');
  const [e] = await db`select nuliga_konkurrenz as k, nuliga_verein as v, nuliga_saison as s, (beginn at time zone 'Europe/Berlin')::date::text as tag from tco.kal_events where id = ${t.id}`;
  let kandidaten: { adrnr: string; name: string; lk: number | null; rang: number | null; mannschaft: number | null }[];
  if (t.medenspiel && e?.k && e.v) {
    const rows = await db`
      select m.adrnr, m.vorname, m.nachname, min(s.lk)::float8 as lk, min(s.rang)::int as rang, min(s.mannschaft)::int as mannschaft
        from tco.sb_meldelisten l join tco.sb_meldespieler s on s.liste_id = l.id
        join tco.mitgliedera a on a.id_nr = s.id_nr join tco.mitglieder m on m.adrnr = a.adrnr
       where lower(l.verein) = lower(${e.v}) and lower(l.konkurrenz) = lower(${e.k}) and (${e.s}::text is null or l.saison = ${e.s})
         and m.eintritt is not null and (m.austritt is null or m.austritt >= current_date)
       group by m.adrnr, m.vorname, m.nachname`;
    kandidaten = rows.map((r) => ({ adrnr: String(r.adrnr), name: nameAus(r), lk: r.lk == null ? null : Number(r.lk), rang: r.rang == null ? null : Number(r.rang), mannschaft: r.mannschaft == null ? null : Number(r.mannschaft) }));
  } else {
    kandidaten = t.personen.map((p) => ({ adrnr: p.adrnr, name: p.name, lk: p.lk, rang: null, mannschaft: null }));
  }
  const status = new Map(t.personen.map((p) => [p.adrnr, p]));
  const amTag = await db`select a.adrnr, e.titel from tco.kal_anmeldungen a join tco.kal_events e on e.id = a.event_id
                          where a.status = 'ZUSAGE' and a.event_id <> ${t.id} and not e.abgesagt
                            and (e.beginn at time zone 'Europe/Berlin')::date = ${e?.tag ?? t.beginn.slice(0, 10)}::date
                            and a.adrnr = any(${kandidaten.map((k) => k.adrnr)}::text[])`;
  return rmErsatzReihenfolge(kandidaten.map((k) => ({
    ...k, status: status.get(k.adrnr)?.status ?? null, angefragt: !!status.get(k.adrnr)?.angefragt,
    amTag: amTag.filter((x) => String(x.adrnr) === k.adrnr).map((x) => String(x.titel)),
  })));
}

/** als Ersatz anfragen: vermerken (die Person sieht den Termin danach und darf antworten) – den Push schickt die Route */
export async function rmErsatzAnfragen(tx: Db, t: RmTermin, adrnrs: string[], vorschlag: RmKandidat[], wer: string): Promise<string[]> {
  if (t.abgesagt || t.vorbei) throw new BusinessError(t.abgesagt ? 'Der Termin ist abgesagt.' : 'Der Termin ist vorbei.');
  const erlaubt = new Set(vorschlag.map((k) => k.adrnr));
  const fremd = adrnrs.filter((a) => !erlaubt.has(a));
  if (fremd.length) throw new BusinessError('Angefragt werden können nur Personen aus dem Ersatzvorschlag.');
  for (const a of adrnrs) {
    await tx`insert into tco.kal_ersatz (event_id, adrnr, angefragt_von) values (${t.id}, ${a}, ${wer})
             on conflict (event_id, adrnr) do update set angefragt_am = now(), angefragt_von = excluded.angefragt_von`;
  }
  return adrnrs;
}
