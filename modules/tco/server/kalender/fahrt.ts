/**
 * Vereinskalender: Fahrgemeinschaften zu Auswärtsspielen (Issue #807).
 *
 * - Aktiv bei Auswärtsspielen (Titel „… (auswärts) …“ aus dem nuLiga-Spielplan) und bei Veranstaltungen, für die der Schalter
 *   gesetzt ist (kal_events.fahrgemeinschaft; null = automatisch).
 * - Fahrer bieten Plätze an (Abfahrt, Treffpunkt, Notiz), Mitfahrer tragen sich bei einem Fahrer ein, solange Plätze frei sind
 *   (je Veranstaltung höchstens eine Mitfahrt). Eintragen können sich Mitglieder der Gruppen der Veranstaltung bzw. – ohne
 *   Gruppen – alle, die die Veranstaltung sehen.
 * - Mannschaftsführer (Rolle „Mannschaftsführer“ in einer Gruppe der Veranstaltung) und die Kalenderpflege sehen, wer
 *   zugesagt hat und noch keine Mitfahrt hat, und ordnen Mitfahrer zu bzw. setzen sie um.
 * - Job: Hinweis an Zugesagte ohne Mitfahrt (wenn noch Plätze frei sind) und Push an Fahrer und Mitfahrer vor der Abfahrt.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import type { Db } from '../verein.js';
import { condense, dat } from '../format.js';
import { meineGruppen, type Event } from './logik.js';

/** Fahrgemeinschaft für die Veranstaltung? Schalter gesetzt, sonst automatisch bei Auswärtsspielen */
export const fahrtAktiv = (e: { titel: string; fahrgemeinschaft?: boolean | null }) =>
  e.fahrgemeinschaft ?? /\(auswärts\)/i.test(e.titel);

/** freie Plätze eines Fahrers */
export const frei = (plaetze: number, belegt: number) => Math.max(0, plaetze - belegt);

const name = (r: { vorname?: unknown; nachname?: unknown; adrnr?: unknown }) =>
  [r.vorname, r.nachname].filter((x) => typeof x === 'string' && x.trim()).join(' ') || String(r.adrnr ?? '');

export interface Fahrt {
  id: number; fahrer_adrnr: string; fahrer: string; plaetze: number; frei: number; abfahrt: string | null; treffpunkt: string; notiz: string | null;
  mitfahrer: { adrnr: string; name: string }[]; eigen: boolean;
}
export interface FahrtDaten {
  aktiv: boolean; automatisch: boolean; fahrten: Fahrt[];
  /** zugesagt, aber weder Fahrer noch Mitfahrer noch „komme selbst“ (für alle, wenn die Teilnehmerliste sichtbar ist) */
  ohne: { adrnr: string; name: string }[];
  /** zugesagt und reist selbst an („Komme selbst“) */
  selbst: { adrnr: string; name: string }[];
  ich: { adrnr: string | null; fahrer: boolean; mitfahrt: number | null; selbst: boolean };
  /** Mannschaftsführer bzw. Pflege: darf zuordnen und umsetzen */
  verwalten: boolean;
}

async function eventFahrtLesen(db: Db, eid: number) {
  const [r] = await db`select titel, fahrgemeinschaft from tco.kal_events where id = ${eid}`;
  return { titel: String(r?.titel ?? ''), fahrgemeinschaft: (r?.fahrgemeinschaft ?? null) as boolean | null };
}

/** Mannschaftsführer einer der Gruppen der Veranstaltung (Rolle in der Gruppe) */
export async function istMannschaftsfuehrer(db: Db, adrnr: string | null, gruppen: number[]): Promise<boolean> {
  if (!adrnr || !gruppen.length) return false;
  const [r] = await db`select 1 from tco.kal_gruppe_mitglieder where adrnr = ${adrnr} and gruppe_id = any(${gruppen}::int[])
                        and lower(coalesce(rolle, '')) like 'mannschaftsf%' limit 1`;
  return !!r;
}

export async function fahrtenLesen(db: Db, e: Event, o: { adrnr: string | null; alles: boolean }): Promise<FahrtDaten> {
  const f = await eventFahrtLesen(db, e.id);
  const verwalten = o.alles || await istMannschaftsfuehrer(db, o.adrnr, e.gruppen);
  const rows = await db`
    select f.id, f.fahrer_adrnr, f.plaetze, f.abfahrt, f.treffpunkt, f.notiz, m.vorname, m.nachname
      from tco.kal_fahrt f left join tco.mitglieder m on m.adrnr = f.fahrer_adrnr
     where f.event_id = ${e.id} order by f.abfahrt nulls last, f.id`;
  const mit = await db`
    select x.fahrt_id, x.adrnr, m.vorname, m.nachname from tco.kal_mitfahrt x left join tco.mitglieder m on m.adrnr = x.adrnr
     where x.event_id = ${e.id} order by x.am`;
  const fahrten: Fahrt[] = rows.map((r) => {
    const mf = mit.filter((x) => Number(x.fahrt_id) === Number(r.id)).map((x) => ({ adrnr: x.adrnr as string, name: name(x) }));
    return {
      id: Number(r.id), fahrer_adrnr: r.fahrer_adrnr, fahrer: name({ ...r, adrnr: r.fahrer_adrnr }), plaetze: Number(r.plaetze), frei: frei(Number(r.plaetze), mf.length),
      abfahrt: r.abfahrt ?? null, treffpunkt: r.treffpunkt, notiz: r.notiz ?? null, mitfahrer: mf, eigen: !!o.adrnr && r.fahrer_adrnr === o.adrnr,
    };
  });
  const dabei = new Set([...fahrten.map((x) => x.fahrer_adrnr), ...mit.map((x) => x.adrnr as string)]);
  const selbstSet = new Set((await db`select adrnr from tco.kal_fahrt_selbst where event_id = ${e.id}`).map((r) => r.adrnr as string));
  // Namen der Zugesagten sieht jeder, der die Teilnehmerliste sehen darf – also auch, wer noch ohne Fahrt ist
  const zugesagt = verwalten || e.teilnehmer_sichtbar ? (await db`
    select a.adrnr, m.vorname, m.nachname from tco.kal_anmeldungen a left join tco.mitglieder m on m.adrnr = a.adrnr
     where a.event_id = ${e.id} and a.status = 'ZUSAGE' order by m.nachname, m.vorname`).filter((r) => !dabei.has(r.adrnr)).map((r) => ({ adrnr: r.adrnr as string, name: name(r) })) : [];
  return {
    aktiv: fahrtAktiv(f), automatisch: f.fahrgemeinschaft === null, fahrten, verwalten,
    ohne: zugesagt.filter((x) => !selbstSet.has(x.adrnr)), selbst: zugesagt.filter((x) => selbstSet.has(x.adrnr)),
    ich: {
      adrnr: o.adrnr, fahrer: fahrten.some((x) => x.eigen), selbst: !!o.adrnr && selbstSet.has(o.adrnr),
      mitfahrt: o.adrnr ? fahrten.find((x) => x.mitfahrer.some((m) => m.adrnr === o.adrnr))?.id ?? null : null,
    },
  };
}

async function darfTeilnehmen(db: Db, e: Event, adrnr: string) {
  if (e.abgesagt) throw new BusinessError('Die Veranstaltung ist abgesagt.');
  if (new Date(e.ende ?? e.beginn) < new Date()) throw new BusinessError('Die Veranstaltung ist vorbei.');
  if (e.gruppen.length && !(await meineGruppen(db, adrnr)).some((g) => e.gruppen.includes(g))) {
    throw new BusinessError('Mitfahren und Fahren können nur Mitglieder der Mannschaft bzw. Gruppen der Veranstaltung.', 403);
  }
}

/** als Fahrer anbieten oder Angaben ändern */
export async function fahrerSichern(tx: Db, e: Event, adrnr: string, d: { plaetze: number; abfahrt: string | null; treffpunkt: string; notiz: string | null }, wer: string): Promise<string> {
  if (!fahrtAktiv(await eventFahrtLesen(tx, e.id))) throw new BusinessError('Für diese Veranstaltung gibt es keine Fahrgemeinschaft.');
  await darfTeilnehmen(tx, e, adrnr);
  if (!Number.isInteger(d.plaetze) || d.plaetze < 1 || d.plaetze > 8) throw new BusinessError('Bitte 1 bis 8 freie Plätze angeben.');
  if (d.abfahrt && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.abfahrt)) throw new BusinessError('Bitte die Abfahrt als Uhrzeit angeben (HH:MM).');
  const treffpunkt = condense(d.treffpunkt) || 'Clubhaus';
  const [alt] = await tx`select id from tco.kal_fahrt where event_id = ${e.id} and fahrer_adrnr = ${adrnr} for update`;
  if (alt) {
    const [n] = await tx`select count(*)::int as n from tco.kal_mitfahrt where fahrt_id = ${alt.id}`;
    if (Number(n.n) > d.plaetze) throw new BusinessError(`Es fahren schon ${n.n} mit – bitte nicht weniger Plätze angeben.`);
    await tx`update tco.kal_fahrt set plaetze = ${d.plaetze}, abfahrt = ${d.abfahrt}, treffpunkt = ${treffpunkt}, notiz = ${condense(d.notiz ?? '') || null} where id = ${alt.id}`;
    return 'Fahrt geändert.';
  }
  // wer fährt, fährt nicht woanders mit und kommt nicht „selbst“
  await tx`delete from tco.kal_mitfahrt where event_id = ${e.id} and adrnr = ${adrnr}`;
  await tx`delete from tco.kal_fahrt_selbst where event_id = ${e.id} and adrnr = ${adrnr}`;
  await tx`insert into tco.kal_fahrt (event_id, fahrer_adrnr, plaetze, abfahrt, treffpunkt, notiz, angelegt_von)
           values (${e.id}, ${adrnr}, ${d.plaetze}, ${d.abfahrt}, ${treffpunkt}, ${condense(d.notiz ?? '') || null}, ${wer})`;
  return `Danke! Du fährst mit ${d.plaetze} freien Plätzen${d.abfahrt ? ` um ${d.abfahrt} Uhr` : ''} ab ${treffpunkt}.`;
}

/** Fahrt zurückziehen: Mitfahrer verlieren ihren Platz (Ergebnis: wer zu benachrichtigen ist) */
export async function fahrerZurueck(tx: Db, e: Event, fahrtId: number, adrnr: string | null, verwalten: boolean): Promise<{ text: string; mitfahrer: string[] }> {
  const [f] = await tx`select id, fahrer_adrnr from tco.kal_fahrt where id = ${fahrtId} and event_id = ${e.id} for update`;
  if (!f) throw new BusinessError('Fahrt nicht gefunden.', 404);
  if (f.fahrer_adrnr !== adrnr && !verwalten) throw new BusinessError('Nur der Fahrer bzw. der Mannschaftsführer kann die Fahrt zurückziehen.', 403);
  const mf = (await tx`delete from tco.kal_mitfahrt where fahrt_id = ${fahrtId} returning adrnr`).map((r) => r.adrnr as string);
  await tx`delete from tco.kal_fahrt where id = ${fahrtId}`;
  return { text: `Fahrt zurückgezogen${mf.length ? ` – ${mf.length} Mitfahrer werden benachrichtigt` : ''}.`, mitfahrer: mf };
}

/** bei einem Fahrer mitfahren bzw. austragen; Mannschaftsführer/Pflege auch für andere (umsetzen) */
export async function mitfahren(tx: Db, e: Event, fahrtId: number, adrnr: string, dabei: boolean, wer: string, fremd: boolean): Promise<string> {
  const [f] = await tx`select f.id, f.plaetze, f.fahrer_adrnr, m.vorname, m.nachname from tco.kal_fahrt f left join tco.mitglieder m on m.adrnr = f.fahrer_adrnr
                        where f.id = ${fahrtId} and f.event_id = ${e.id} for update of f`;
  if (!f) throw new BusinessError('Fahrt nicht gefunden.', 404);
  const fahrer = name({ ...f, adrnr: f.fahrer_adrnr });
  if (!dabei) {
    await tx`delete from tco.kal_mitfahrt where fahrt_id = ${fahrtId} and adrnr = ${adrnr}`;
    return `Bei ${fahrer} ausgetragen.`;
  }
  if (!fremd) await darfTeilnehmen(tx, e, adrnr);
  if (f.fahrer_adrnr === adrnr) throw new BusinessError('Der Fahrer fährt schon mit.');
  const [ist] = await tx`select 1 from tco.kal_fahrt where event_id = ${e.id} and fahrer_adrnr = ${adrnr}`;
  if (ist) throw new BusinessError('Wer selbst fährt, kann nicht woanders mitfahren – bitte zuerst die eigene Fahrt zurückziehen.');
  const [n] = await tx`select count(*)::int as n from tco.kal_mitfahrt where fahrt_id = ${fahrtId} and adrnr <> ${adrnr}`;
  if (Number(n.n) >= Number(f.plaetze)) throw new BusinessError(`Bei ${fahrer} ist kein Platz mehr frei.`);
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.');
  // höchstens eine Mitfahrt je Veranstaltung: umsetzen
  await tx`delete from tco.kal_mitfahrt where event_id = ${e.id} and adrnr = ${adrnr} and fahrt_id <> ${fahrtId}`;
  await tx`insert into tco.kal_mitfahrt (fahrt_id, event_id, adrnr, von) values (${fahrtId}, ${e.id}, ${adrnr}, ${wer}) on conflict do nothing`;
  await tx`delete from tco.kal_fahrt_selbst where event_id = ${e.id} and adrnr = ${adrnr}`;
  return `Bei ${fahrer} eingetragen${fremd ? '' : ' – gute Fahrt!'}`;
}

/** „Komme selbst“ setzen bzw. zurücknehmen; eine Mitfahrt entfällt dabei. Mannschaftsführer/Pflege auch für andere. */
export async function selbstAnreise(tx: Db, e: Event, adrnr: string, an: boolean, wer: string, fremd: boolean): Promise<string> {
  if (!fahrtAktiv(await eventFahrtLesen(tx, e.id))) throw new BusinessError('Für diese Veranstaltung gibt es keine Fahrgemeinschaft.');
  if (!an) {
    await tx`delete from tco.kal_fahrt_selbst where event_id = ${e.id} and adrnr = ${adrnr}`;
    return 'Wieder offen – du kannst fahren oder mitfahren.';
  }
  if (!fremd) await darfTeilnehmen(tx, e, adrnr);
  const [ist] = await tx`select 1 from tco.kal_fahrt where event_id = ${e.id} and fahrer_adrnr = ${adrnr}`;
  if (ist) throw new BusinessError('Wer Plätze anbietet, fährt schon selbst – bitte zuerst die eigene Fahrt zurückziehen.');
  const [m] = await tx`select 1 from tco.mitglieder where adrnr = ${adrnr}`;
  if (!m) throw new BusinessError('Mitglied nicht gefunden.');
  await tx`delete from tco.kal_mitfahrt where event_id = ${e.id} and adrnr = ${adrnr}`;
  await tx`insert into tco.kal_fahrt_selbst (event_id, adrnr, von) values (${e.id}, ${adrnr}, ${wer}) on conflict do nothing`;
  return fremd ? 'Als „kommt selbst“ eingetragen.' : 'Eingetragen: du kommst selbst.';
}

/** Schalter je Veranstaltung: an, aus oder automatisch (null) */
export async function fahrtSchalter(tx: Db, eid: number, an: boolean | null): Promise<string> {
  await tx`update tco.kal_events set fahrgemeinschaft = ${an} where id = ${eid}`;
  return an === null ? 'Fahrgemeinschaft automatisch (bei Auswärtsspielen).' : an ? 'Fahrgemeinschaft eingeschaltet.' : 'Fahrgemeinschaft ausgeschaltet.';
}

export async function fahrtCfgLesen(db: Db) {
  const [c] = await db`select hinweis_stunden, erinnerung_minuten, vorlauf_minuten from tco.kal_fahrt_cfg where id = 1`;
  return { hinweis_stunden: Number(c?.hinweis_stunden ?? 48), erinnerung_minuten: Number(c?.erinnerung_minuten ?? 60), vorlauf_minuten: Number(c?.vorlauf_minuten ?? 30) };
}
export async function fahrtCfgSichern(tx: Db, c: { hinweis_stunden: number; erinnerung_minuten: number; vorlauf_minuten?: number }): Promise<string> {
  await tx`update tco.kal_fahrt_cfg set hinweis_stunden = ${c.hinweis_stunden}, erinnerung_minuten = ${c.erinnerung_minuten},
                  vorlauf_minuten = coalesce(${c.vorlauf_minuten ?? null}::int, vorlauf_minuten) where id = 1`;
  return 'Zeitpunkte der Hinweise gesichert.';
}

export interface FahrtHinweis { adrnr: string; titel: string; text: string; event_id: number }

/**
 * Job (stündlich): Zugesagte ohne Mitfahrt erhalten einmal einen Hinweis, wenn der Termin näher als `hinweis_stunden` ist und
 * noch Plätze frei sind; Fahrer und Mitfahrer erhalten einmal den Treffpunkt, wenn die Abfahrt näher als `erinnerung_minuten` ist.
 */
export async function fahrtHinweiseLauf(tx: Db, jetzt = new Date()): Promise<FahrtHinweis[]> {
  const cfg = await fahrtCfgLesen(tx);
  const bis = new Date(jetzt.getTime() + cfg.hinweis_stunden * 3_600_000);
  const events = await tx`select id, titel, beginn, ort, fahrgemeinschaft, spielort_id from tco.kal_events
                           where not abgesagt and beginn > ${jetzt} and beginn <= ${bis}`;
  const out: FahrtHinweis[] = [];
  for (const e of events) {
    if (!fahrtAktiv({ titel: e.titel, fahrgemeinschaft: e.fahrgemeinschaft })) continue;
    const fahrten = await tx`select f.id, f.fahrer_adrnr, f.plaetze, f.abfahrt, f.treffpunkt,
                                    (select count(*)::int from tco.kal_mitfahrt x where x.fahrt_id = f.id) as belegt
                               from tco.kal_fahrt f where f.event_id = ${e.id}`;
    const tag = new Date(e.beginn).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
    // 1) noch keine Mitfahrt – nur, wenn irgendwo ein Platz frei ist
    if (fahrten.some((f) => Number(f.belegt) < Number(f.plaetze))) {
      const ohne = await tx`
        select a.adrnr from tco.kal_anmeldungen a
         where a.event_id = ${e.id} and a.status = 'ZUSAGE'
           and not exists (select 1 from tco.kal_fahrt f where f.event_id = a.event_id and f.fahrer_adrnr = a.adrnr)
           and not exists (select 1 from tco.kal_mitfahrt x where x.event_id = a.event_id and x.adrnr = a.adrnr)
           and not exists (select 1 from tco.kal_fahrt_selbst s where s.event_id = a.event_id and s.adrnr = a.adrnr)
           and not exists (select 1 from tco.kal_fahrt_hinweis h where h.event_id = a.event_id and h.art = 'OHNE' and h.adrnr = a.adrnr)`;
      for (const o of ohne) {
        await tx`insert into tco.kal_fahrt_hinweis (event_id, art, adrnr) values (${e.id}, 'OHNE', ${o.adrnr}) on conflict do nothing`;
        out.push({ adrnr: o.adrnr, event_id: e.id, titel: `Noch keine Mitfahrt: ${e.titel}`, text: `Am ${dat(tag)} sind bei den Fahrgemeinschaften noch Plätze frei – trag dich bei einem Fahrer ein.` });
      }
    }
    // 2) Treffpunkt vor der Abfahrt
    for (const f of fahrten) {
      const abfahrt = f.abfahrt ? new Date(`${tag}T${f.abfahrt}:00${offset(tag)}`) : new Date(e.beginn);
      const ab = abfahrt.getTime() - jetzt.getTime();
      if (ab <= 0 || ab > cfg.erinnerung_minuten * 60_000) continue;
      const leute = [f.fahrer_adrnr as string, ...(await tx`select adrnr from tco.kal_mitfahrt where fahrt_id = ${f.id}`).map((r) => r.adrnr as string)];
      const [fn] = await tx`select vorname, nachname from tco.mitglieder where adrnr = ${f.fahrer_adrnr}`;
      const fahrzeit = await fahrzeitText(tx, e.spielort_id as number | null, e.beginn);
      for (const a of leute) {
        const neu = await tx`insert into tco.kal_fahrt_hinweis (event_id, art, adrnr) values (${e.id}, 'ABFAHRT', ${a}) on conflict do nothing returning adrnr`;
        if (!neu.length) continue;
        out.push({ adrnr: a, event_id: e.id, titel: `Abfahrt ${f.abfahrt ?? ''} ${f.treffpunkt}`.trim(),
          text: `${e.titel}: Abfahrt ${f.abfahrt ? `um ${f.abfahrt} Uhr ` : ''}ab ${f.treffpunkt} (Fahrer ${name({ ...fn, adrnr: f.fahrer_adrnr })}).${fahrzeit || (e.ort ? ` Ziel: ${e.ort}` : '')}` });
      }
    }
  }
  return out;
}

/** „ Ziel: Tennishalle Tholey, ca. 22 Min. Fahrt.“ – aus der gespeicherten bzw. berechneten Route; leer, wenn es keine gibt */
async function fahrzeitText(tx: Db, spielortId: number | null, beginn: unknown): Promise<string> {
  if (!spielortId) return '';
  try {
    const [o] = await tx`select id, name, strasse, plz, ort, lat::float8 as lat, lng::float8 as lng, eigen, hinweis from tco.spielorte where id = ${spielortId}`;
    if (!o) return '';
    const { routeLesen } = await import('./route.js');
    const r = await routeLesen(tx, { beginn: new Date(beginn as string).toISOString(), spielort: o as never });
    return r ? ` Ziel: ${r.ziel.name}, ${r.quelle === 'OSRM' ? '' : 'ca. '}${r.minuten} Min. Fahrt.` : '';
  } catch { return ''; }
}

/** Zeitzonenversatz Europe/Berlin an einem Tag (+01:00 / +02:00) */
function offset(tag: string): string {
  const d = new Date(`${tag}T12:00:00Z`);
  const lokal = new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Berlin' }));
  const utc = new Date(d.toLocaleString('en-US', { timeZone: 'UTC' }));
  const h = Math.round((lokal.getTime() - utc.getTime()) / 3_600_000);
  return `+${String(h).padStart(2, '0')}:00`;
}
