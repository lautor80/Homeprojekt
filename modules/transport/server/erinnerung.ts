import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sql, withChange, type Tx } from '../../../server/src/db.js';
import { can, change, requireAuth } from '../../../server/src/auth.js';
import { BusinessError } from '../../../server/src/errors.js';
import { funktionAktiv } from '../../../server/src/funktionsschalter.js';
import type { JobDef, JobKontext } from '../../../server/src/job-typen.js';
import { isoDate } from './data.js';
import { fahrtKennung } from './fahrten.js';
import { hakenVerschieben } from './fahrtrechnung.js';
import { heute as tagHeute } from './format.js';
import { euroflexMailSenden } from './mailversand.js';
import { F_MW, workflowEinstellungen } from './mailworkflows.js';
import { F_ANTWORT, linkErzeugen } from './erinnerung-antwort.js';
import { sprache, type MailtextVorlage } from './sammelversand-logik.js';
import {
  erinnerungenPlanen, fahrtTermine, mailBauen, sicht, type ErinnerungFahrt, type ErinnerungTermin, type FahrtRueckmeldung, type RueckmeldungZeile,
} from './erinnerung-logik.js';

/**
 * Erinnerung an die Frachtführer: täglicher Job, Rückmeldungen je Fahrt und „Nochmal erinnern“.
 * Regeln: erinnerung-logik.ts · Doku: docs/transport/erinnerung-an-frachtfuehrer.md
 */
export const F_ERINNERUNG = 'transport.erinnerung';
export const JOB_ERINNERUNG = 'transport.erinnerung';

type Db = Tx;
const DB = sql as unknown as Tx;
const zeit = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

/** alle Fahrten der Aufträge mit Terminen, Empfänger und gespeicherten Rückmeldungen */
export async function fahrtenLesen(nrs: string[], db: Db = DB): Promise<ErinnerungFahrt[]> {
  if (!nrs.length) return [];
  const rows = await db`
    select f.*, a.faktura, a.abgeschlossen_am, a.nicht_erinnern, count(*) over (partition by f.auftragsnr)::int as anzahl,
           ad.adrnr, ad.kundenname, ad.email, ad.land, ad.anrede, ad.vorname, ad.name
      from (select auftragsnr, 1 as pos, unternehmer, kennzeichen, null::date as ladedatum, null::date as entladedatum
              from transport.auftraege where auftragsnr = any(${nrs})
            union all
            select auftragsnr, pos, unternehmer, kennzeichen, ladedatum, entladedatum from transport.fahrten where auftragsnr = any(${nrs})) f
      join transport.auftraege a on a.auftragsnr = f.auftragsnr
      left join transport.adressen ad on ad.adrnr = f.unternehmer
     order by f.auftragsnr, f.pos`;
  const stops = await db`select auftragsnr, pos, plzort, datum, zeit, plzort_e, datum_e, zeit_e from transport.stops where auftragsnr = any(${nrs}) and pos in (1, 2)`;
  const rm = await db`select * from transport.rueckmeldungen where auftragsnr = any(${nrs})`;
  const stop = (nr: string, pos: number) => {
    const s = stops.find((x) => x.auftragsnr === nr && Number(x.pos) === pos);
    return { plzort: s?.plzort ?? null, datum: isoDate(s?.datum), zeit: s?.zeit ?? null, plzort_e: s?.plzort_e ?? null, datum_e: isoDate(s?.datum_e), zeit_e: s?.zeit_e ?? null };
  };
  return rows.map((r) => ({
    auftragsnr: r.auftragsnr as string, pos: Number(r.pos), kennung: fahrtKennung(r.auftragsnr as string, Number(r.pos), r.anzahl as number), kennzeichen: r.kennzeichen as string | null,
    offen: !r.faktura && !r.abgeschlossen_am, nichtErinnern: !!r.nicht_erinnern,
    empfaenger: r.adrnr ? { adrnr: r.adrnr, kundenname: r.kundenname, email: r.email, land: r.land, anrede: r.anrede, vorname: r.vorname, name: r.name } : null,
    ...fahrtTermine([stop(r.auftragsnr as string, 1), stop(r.auftragsnr as string, 2)], { ladedatum: isoDate(r.ladedatum), entladedatum: isoDate(r.entladedatum) }),
    zeilen: rm.filter((x) => x.auftragsnr === r.auftragsnr && Number(x.pos) === Number(r.pos)).map((x): RueckmeldungZeile => ({
      pos: Number(x.pos), art: x.art, datum: isoDate(x.datum), status: x.status, notiz: x.notiz, gemeldetAm: zeit(x.gemeldet_am), gemeldetVon: x.gemeldet_von,
      erinnertAm: zeit(x.erinnert_am), erinnertModus: x.erinnert_modus, fehler: x.fehler, quelle: x.quelle, antwort: x.antwort,
    })),
  }));
}

/** offene Aufträge, bei denen an diesem Tag eine Fahrt laden oder entladen kann (die genaue Regel steht in fahrtTermine) */
async function auftraegeAm(tag: string, nur?: string[]): Promise<string[]> {
  const rows = await sql`
    select a.auftragsnr from transport.auftraege a
     where a.faktura is null and a.abgeschlossen_am is null ${nur ? sql`and a.auftragsnr = any(${nur})` : sql``}
       and (exists (select 1 from transport.stops s where s.auftragsnr = a.auftragsnr and (s.datum = ${tag} or s.datum_e = ${tag}))
         or exists (select 1 from transport.fahrten f where f.auftragsnr = a.auftragsnr and (f.ladedatum = ${tag} or f.entladedatum = ${tag})))
     order by a.auftragsnr`;
  return rows.map((r) => r.auftragsnr as string);
}

/** Rückmeldungen je Auftrag für die Liste: nur Aufträge, die heute fällig sind oder schon eine Rückmeldung bzw. Erinnerung haben */
export async function rueckmeldungenListe(): Promise<Map<string, FahrtRueckmeldung[]>> {
  const tag = tagHeute();
  const mit = (await sql`select distinct auftragsnr from transport.rueckmeldungen`).map((r) => r.auftragsnr as string);
  const je = new Map<string, FahrtRueckmeldung[]>();
  for (const f of await fahrtenLesen([...new Set([...mit, ...await auftraegeAm(tag)])])) je.set(f.auftragsnr, [...(je.get(f.auftragsnr) ?? []), sicht(f, tag)]);
  for (const [nr, l] of je) if (l.every((f) => !f.laden.status && !f.entladen.status)) je.delete(nr);
  return je;
}

export async function rueckmeldungenAuftrag(nr: string): Promise<FahrtRueckmeldung[]> {
  return (await fahrtenLesen([nr])).map((f) => sicht(f, tagHeute()));
}

/** Rückmeldungen nach dem Speichern bzw. Zusammenführen mit ihrer Fahrt mitnehmen (wie der Haken „Rechnung da“) */
export async function rueckmeldungenNachziehen(tx: Tx, nr: string, herkunft: (number | null)[]): Promise<void> {
  const alt = [...await tx`select * from transport.rueckmeldungen where auftragsnr = ${nr}`] as unknown as (Record<string, unknown> & { pos: number; art: string })[];
  const neu = ['L', 'E'].flatMap((art) => hakenVerschieben(alt.filter((x) => x.art === art), herkunft));
  const schluessel = (l: typeof alt) => l.map((x) => `${x.pos}${x.art}`).sort().join();
  if (schluessel(alt) === schluessel(neu) && neu.every((x) => alt.some((y) => y.pos === x.pos && y.art === x.art && y.datum === x.datum && y.erinnert_am === x.erinnert_am && y.gemeldet_am === x.gemeldet_am))) return;
  await tx`delete from transport.rueckmeldungen where auftragsnr = ${nr}`;
  for (const x of neu) await tx`insert into transport.rueckmeldungen ${tx(x)}`;
}
export async function rueckmeldungenUmziehen(tx: Tx, von: string, nach: string, versatz: number): Promise<void> {
  for (const x of await tx`select * from transport.rueckmeldungen where auftragsnr = ${von}`) {
    await tx`insert into transport.rueckmeldungen ${tx({ ...x, auftragsnr: nach, pos: Number(x.pos) + versatz } as Record<string, unknown>)}`;
  }
}

/** Ergebnis einer E-Mail an ihren Terminen festhalten; ein Status zu einem früheren Termin wird dabei verworfen */
async function festhalten(tx: Tx, termine: ErinnerungTermin[], r: { an: string; modus: 'entwurf' | 'senden'; fehler: string | null }) {
  for (const t of termine) {
    const erinnert = r.fehler ? null : new Date();
    await tx`
      insert into transport.rueckmeldungen as r (auftragsnr, pos, art, datum, erinnert_am, erinnert_an, erinnert_modus, fehler)
      values (${t.fahrt.auftragsnr}, ${t.fahrt.pos}, ${t.art}, ${t.termin.datum}, ${erinnert}, ${r.fehler ? null : r.an}, ${r.fehler ? null : r.modus}, ${r.fehler})
      on conflict (auftragsnr, pos, art) do update set datum = excluded.datum, fehler = excluded.fehler,
        status = case when r.datum = excluded.datum then r.status else 'offen' end,
        notiz = case when r.datum = excluded.datum then r.notiz end,
        gemeldet_am = case when r.datum = excluded.datum then r.gemeldet_am end,
        gemeldet_von = case when r.datum = excluded.datum then r.gemeldet_von end,
        quelle = case when r.datum = excluded.datum then r.quelle end,
        antwort = case when r.datum = excluded.datum then r.antwort end,
        erinnert_am = coalesce(excluded.erinnert_am, case when r.datum = excluded.datum then r.erinnert_am end),
        erinnert_an = coalesce(excluded.erinnert_an, case when r.datum = excluded.datum then r.erinnert_an end),
        erinnert_modus = coalesce(excluded.erinnert_modus, case when r.datum = excluded.datum then r.erinnert_modus end)`;
  }
}

interface Lauf { gut: number; fehler: string[]; ohneAdresse: string[]; modus: 'entwurf' | 'senden'; geplant: number }
const anzahlMails = (n: number) => (n === 1 ? '1 E-Mail' : `${n} E-Mails`);

async function erinnern(o: { nur?: string[]; nochmal?: boolean; sendenErlaubt: boolean; benutzer: { id: string | null; name: string }; log?: JobKontext['log']; signal?: AbortSignal }): Promise<Lauf> {
  const { erinnerung: e } = await workflowEinstellungen();
  if (!e.absender) throw new BusinessError('Für die Erinnerung an die Frachtführer fehlt das Absender-Postfach (Administration → Einstellungen → Euroflex → Mail-Workflows).');
  const tag = tagHeute();
  const vorlagen = await sql`select art, sprache, text from transport.mailtexte where art = 'U'` as unknown as MailtextVorlage[];
  const plan = erinnerungenPlanen(await fahrtenLesen(await auftraegeAm(tag, o.nur)), tag, { laden: e.laden, entladen: e.entladen, nochmal: o.nochmal }, vorlagen);
  const modus = e.modus === 'senden' && o.sendenErlaubt && funktionAktiv(F_MW.versandAutomatisch) ? 'senden' : 'entwurf';
  const lauf: Lauf = { gut: 0, fehler: [], ohneAdresse: [...new Set(plan.ohneAdresse.map((t) => t.fahrt.kennung))], modus, geplant: plan.mails.length };
  for (const k of lauf.ohneAdresse) o.log?.(`${k}: kein Unternehmer oder keine E-Mail-Adresse am Kontakt – nicht erinnert.`, 'warnung');
  for (const m of plan.mails) {
    if (o.signal?.aborted) break;
    let fehler: string | null = null;
    try {
      // nur „kunde“ = E-Mail an den Empfänger: keine Kopie an die feste zweite Adresse, sonst läge jede Erinnerung in der Ablage
      // je E-Mail ein eigener Link und eine eigene Referenz für die Antwort
      const antwort = funktionAktiv(F_ANTWORT) ? await linkErzeugen({ an: m.an, sprache: sprache(m.empfaenger), termine: m.termine }) : undefined;
      const inhalt = mailBauen(m.empfaenger, m.termine, tag, vorlagen, antwort);
      await antwort?.speichern(inhalt.text);
      const r = await euroflexMailSenden({ nr: m.objekt, modus, an: m.an, cc: '', betreff: inhalt.betreff, text: inhalt.text, dateien: [], nur: ['kunde'], benutzer: o.benutzer.name, absender: e.absender });
      if (r.status === 'fehler') fehler = r.mails[0]?.fehler ?? r.text;
    } catch (x) { fehler = (x as Error).message; }
    await withChange({ userId: o.benutzer.id, username: o.benutzer.name, action: 'FRACHTFUEHRER_ERINNERT' }, (tx) => festhalten(tx, m.termine, { an: m.an, modus, fehler }));
    if (fehler) lauf.fehler.push(`${m.objekt}: ${fehler}`); else lauf.gut++;
    o.log?.(fehler ? `${m.objekt}: nicht ${modus === 'senden' ? 'gesendet' : 'abgelegt'} – ${fehler}` : `${m.objekt}: ${modus === 'senden' ? 'gesendet' : 'Entwurf abgelegt'} (${m.termine.length} Termin(e)).`, fehler ? 'warnung' : 'info');
  }
  return lauf;
}

const laufText = (l: Lauf) => [
  l.gut ? `${anzahlMails(l.gut)} ${l.modus === 'senden' ? 'an Frachtführer gesendet' : 'an Frachtführer als Entwurf in Outlook abgelegt'}` : '',
  l.fehler.length ? `${l.fehler.length} fehlgeschlagen` : '',
  l.ohneAdresse.length ? `ohne E-Mail-Adresse: ${l.ohneAdresse.join(', ')}` : '',
].filter(Boolean).join(' · ');

export const ERINNERUNG_JOBS: JobDef[] = [{
  id: JOB_ERINNERUNG,
  text: 'Frachtführer an Update erinnern',
  beschreibung: 'Bittet jeden Frachtführer, der heute lädt oder entlädt, per E-Mail um ein kurzes Update – eine E-Mail je Frachtführer mit allen seinen Fahrten. '
    + 'Wer schon „in Ordnung“ gemeldet hat oder für den Termin schon erinnert wurde, bekommt keine weitere. Läuft erst, wenn unter Einstellungen → Euroflex → Mail-Workflows ein Absender-Postfach steht.',
  bereich: 'Euroflex → Aufträge',
  standardPlan: { art: 'taeglich', uhrzeit: '11:30', wochentage: [] },
  recht: 'transport.versand:execute',
  ausfuehren: async (ctx) => {
    const { erinnerung: e } = await workflowEinstellungen();
    if (!funktionAktiv(F_ERINNERUNG)) { ctx.leer(); return 'Die Funktion „Erinnerung an Frachtführer“ ist abgeschaltet.'; }
    if (!ctx.manuell && !e.absender) { ctx.leer(); return 'Kein Absender-Postfach eingetragen.'; }
    const l = await erinnern({ sendenErlaubt: true, benutzer: ctx.von, log: ctx.log, signal: ctx.signal });
    if (l.geplant && l.fehler.length === l.geplant) throw new BusinessError(`Keine Erinnerung hinausgegangen: ${l.fehler[0]}`);
    if (!l.geplant && !l.ohneAdresse.length) { if (!ctx.manuell) ctx.leer(); return 'Heute ist niemand zu erinnern.'; }
    return laufText(l);
  },
}];

export async function erinnerungRoutes(app: FastifyInstance, p: { display: string; edit: string; versand: string; versandSenden: string }) {
  const aktiv = () => { if (!funktionAktiv(F_ERINNERUNG)) throw new BusinessError('Die Funktion „Erinnerung an Frachtführer“ ist abgeschaltet.', 403); };

  /** Rückmeldung einer Fahrt setzen – sofort gespeichert, auch bei fakturierten Aufträgen */
  app.put('/auftraege/:nr/fahrten/:pos/rueckmeldung/:art', { preHandler: requireAuth(p.edit) }, async (req) => {
    aktiv();
    const { nr, pos, art } = z.object({ nr: z.string(), pos: z.coerce.number().int().min(1).max(99), art: z.enum(['L', 'E']) }).parse(req.params);
    const b = z.object({ status: z.enum(['offen', 'ok', 'problem']), notiz: z.string().trim().max(300).default('') }).parse(req.body);
    await change(req, async (tx) => {
      const [a] = await tx`select 1 from transport.auftraege where auftragsnr = ${nr} for update`;
      if (!a) throw new BusinessError(`Auftrag ${nr} nicht gefunden.`, 404);
      const f = (await fahrtenLesen([nr], tx)).find((x) => x.pos === pos);
      if (!f) throw new BusinessError(`Auftrag ${nr} hat keine Fahrt ${pos}.`, 404);
      const datum = (art === 'L' ? f.laden : f.entladen).datum;
      const gemeldet = b.status !== 'offen';
      const werte = { status: b.status, notiz: b.notiz || null, gemeldet_am: gemeldet ? new Date() : null, gemeldet_von: gemeldet ? req.user?.username ?? null : null, quelle: gemeldet ? 'hand' : null, antwort: null };
      await tx`
        insert into transport.rueckmeldungen as r ${tx({ auftragsnr: nr, pos, art, datum, ...werte })}
        on conflict (auftragsnr, pos, art) do update set ${tx(werte)}, datum = excluded.datum,
          erinnert_am = case when r.datum is not distinct from excluded.datum then r.erinnert_am end,
          erinnert_an = case when r.datum is not distinct from excluded.datum then r.erinnert_an end,
          erinnert_modus = case when r.datum is not distinct from excluded.datum then r.erinnert_modus end,
          fehler = case when r.datum is not distinct from excluded.datum then r.fehler end`;
    }, { action: 'RUECKMELDUNG_FRACHTFUEHRER' });
    return { rueckmeldungen: await rueckmeldungenAuftrag(nr) };
  });

  /** Hinweis über der Auftragsliste: was heute noch fehlt */
  app.get('/erinnerungen/heute', { preHandler: requireAuth(p.display) }, async () => {
    const tag = tagHeute();
    const l = funktionAktiv(F_ERINNERUNG) ? (await fahrtenLesen(await auftraegeAm(tag))).map((f) => sicht(f, tag)).flatMap((f) => [f.laden, f.entladen]).filter((s) => s.faellig) : [];
    return { fehlt: l.filter((s) => s.status === 'offen').length, problem: l.filter((s) => s.status === 'problem').length, antworten: l.filter((s) => s.antwort).length };
  });

  /** „Nochmal erinnern“: ausgewählte Aufträge, die heute laden oder entladen und noch nicht in Ordnung sind */
  app.post('/erinnerungen', { preHandler: requireAuth(p.versand) }, async (req) => {
    aktiv();
    const { auftraege } = z.object({ auftraege: z.array(z.string()).min(1).max(200) }).parse(req.body);
    const l = await erinnern({ nur: auftraege, nochmal: true, sendenErlaubt: can(req, p.versandSenden), benutzer: { id: req.user?.id ?? null, name: req.user?.username ?? 'unbekannt' } });
    if (!l.geplant && !l.ohneAdresse.length) throw new BusinessError('In der Auswahl ist heute niemand zu erinnern: kein Lade- oder Entladetermin heute, oder alles ist schon in Ordnung.');
    return { text: laufText(l), fehler: l.fehler };
  });
}
