import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { can, requireAuth } from '../../../../server/src/auth.js';
import { sql } from '../../../../server/src/db.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { dateityp } from '../../../../server/src/lib/dateityp.js';
import { P_MW, workflowEinstellungen } from '../mailworkflows.js';
import { postfachListe, type Grund, type Kandidat } from './logik.js';
import { ZUGEORDNET_ERLEDIGT } from './aufbewahrung.js';
import { dokumentInhalt, type InhaltQuelle } from './inhalt.js';
import { aufteilungZuruecknehmen, seitenVorschlag, vonHandAufteilen } from './aufteilen.js';
import { reklamationEntwurf } from './rechnung.js';
import {
  abrufAnstossen, auftragAendern, firmierungMelden, jetztAufraeumen, letzterAbrufLesen, mailVerarbeiten, neuBewerten, offeneNeuBewerten, sammelUebergabe, speicherStand, uebernommen, vonHandAblegen,
  vorgangIgnorieren, vormerken, vormerkungAufheben,
} from './verarbeitung.js';

/**
 * Euroflex Posteingang (Outlook 365 → n8n → Portal): Schnittstelle für n8n und Prüfliste.
 * Vertrag: docs/euroflex-mailworkflows.md, Abschnitt „Eingang“.
 *  - transport.eingang:display  Prüfliste und Speicherbelegung ansehen
 *  - transport.eingang:edit     ablegen, ignorieren, neu bewerten, „Jetzt abrufen“
 *  - transport.eingang:execute  nur für den API-Schlüssel von n8n: E-Mails liefern
 *  - Aufträge: Eingangsdokumente am Auftrag (anzeigen) und Übernahme in den Ablageordner melden (ändern)
 */
const P_AUFTRAG = { display: 'transport.auftraege:display', edit: 'transport.auftraege:edit' };

const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
const idParam = z.object({ id: z.coerce.number().int().positive() });
const leer = (max: number) => z.string().max(max).nullish().transform((x) => x ?? '');
const optional = (max: number) => z.string().max(max).nullish().transform((x) => x || null);

const eingang = z.object({
  postfach: leer(300),
  graph_id: optional(1000),
  message_id: leer(1000),
  in_reply_to: optional(2000),
  references: optional(20_000),
  auto: optional(200),
  von: leer(1000), an: leer(4000), betreff: leer(2000),
  datum: optional(100),
  text: z.string().nullish().transform((x) => (x ?? '').slice(0, 200_000)),
  html: z.string().nullish().transform((x) => (x ?? '').slice(0, 500_000)),
  anhaenge: z.array(z.object({
    name: z.string().min(1).max(500),
    mime: optional(200),
    inhalt: z.string(),
  })).max(40, 'Höchstens 40 Anhänge je E-Mail.').default([]),
});

/** Dateitypen, die der Browser gefahrlos anzeigen darf – alles andere wird als Download geliefert */
const ANZEIGBAR = /^(application\/pdf|image\/(png|jpeg|gif|webp)|text\/plain)$/i;

export async function eingangRoutes(app: FastifyInstance) {
  const sehen = { preHandler: requireAuth(P_MW.eingangDisplay) };
  const pflegen = { preHandler: requireAuth(P_MW.eingangEdit) };
  const melden = { preHandler: requireAuth(P_MW.eingangMelden) };

  // ---------------------------------------------------------------- Schnittstelle für n8n
  /** E-Mail samt Anhängen liefern; Antwort: Vorgang, Status, Auftrag und der Outlook-Ordner, in den n8n die Mail verschiebt */
  app.post('/eingang/mail', { ...melden, bodyLimit: 80 * 1024 * 1024 }, async (req) => mailVerarbeiten(eingang.parse(req.body)));

  // ---------------------------------------------------------------- Prüfliste
  app.get('/eingang/vorgaenge', sehen, async (req) => {
    const q = z.object({
      status: z.enum(['pruefen', 'fehler', 'abgelegt', 'ignoriert']).or(z.literal('')).optional().transform((x) => x || null),
      // Eingangspostfach (z. B. info@ oder buchhaltung@), leer = alle
      postfach: z.string().trim().toLowerCase().max(300).optional().transform((x) => x || null),
      // 1 = „Zu prüfen“ ohne die E-Mails, deren Absender laut Einstellung des Postfachs („Nur diese Absender anzeigen“) nicht dazugehören
      haupt: z.string().optional().transform((x) => x === '1'),
    }).parse(req.query);
    const e = await workflowEinstellungen();
    const regeln = e.eingang.postfaecher.flatMap((p) => p.nurAbsender.map((absender) => ({ postfach: p.adresse, absender })));
    // Vorgemerkte bleiben immer sichtbar: sie gehen mit der gesammelten Übergabe hinaus
    const weiterer = regeln.length && q.status === 'pruefen' ? sql`(v.vorgemerkt_am is null
      and exists (select 1 from jsonb_to_recordset(${sql.json(regeln)}) r(postfach text, absender text) where r.postfach = v.postfach)
      and not exists (select 1 from jsonb_to_recordset(${sql.json(regeln)}) r(postfach text, absender text)
                       where r.postfach = v.postfach and (lower(v.von) = r.absender
                         or right(lower(v.von), length(r.absender) + 1) in ('@' || r.absender, '.' || r.absender))))` : null;
    const rows = await sql`
      select v.id::int as id, v.postfach, v.von, v.von_name, v.betreff, to_char(v.datum at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as datum, to_char(v.eingang_am at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as eingang_am,
             case when v.status = 'neu' then 'pruefen' else v.status end as status, v.hinweis, v.auftragsnr, v.punkte, v.abgelegt_von,
             v.vorgemerkt_am is not null as vorgemerkt, v.vorgemerkt_von,
             jsonb_array_length(v.kandidaten)::int as anzahl_kandidaten,
             (select count(*)::int from transport.eing_dokumente d where d.vorgang_id = v.id) as anzahl_dokumente,
             -- Firmierungsprüfung der Rechnungen dieser E-Mail: alt = an eine frühere Firmierung, unklar = Empfänger nicht sicher
             (select case when bool_or(d.pruefung->>'ergebnis' = 'alt') then 'alt' when bool_or(d.pruefung->>'ergebnis' = 'unklar') then 'unklar' end
                from transport.eing_dokumente d
               where d.vorgang_id = v.id and d.pruefung is not null and d.rolle is distinct from 'original' and d.status <> 'ignoriert') as firmierung
        from transport.eing_vorgaenge v
       where true ${q.status === 'pruefen' ? sql`and v.status in ('neu', 'pruefen')` : q.status ? sql`and v.status = ${q.status}` : sql``}
         ${q.postfach ? sql`and v.postfach = ${q.postfach}` : sql``}
         ${weiterer && q.haupt ? sql`and not ${weiterer}` : sql``}
       order by v.id desc limit 500`;
    const [letzter, gesehen, weitere] = await Promise.all([
      letzterAbrufLesen(),
      sql`select distinct postfach from transport.eing_vorgaenge where postfach <> '' order by postfach`,
      weiterer ? sql`
        select count(*)::int as anzahl, count(v.auftragsnr)::int as mit_vorschlag from transport.eing_vorgaenge v
         where v.status in ('neu', 'pruefen') and ${weiterer} ${q.postfach ? sql`and v.postfach = ${q.postfach}` : sql``}` : [],
    ]);
    return {
      vorgaenge: rows, letzter_abruf: letzter, schwelle: e.eingang.schwelle, ablageziel: e.eingang.ablageziel,
      postfaecher: postfachListe(e.eingang.postfaecher, gesehen.map((r) => r.postfach as string)),
      // E-Mails weiterer Absender (ausgeblendet mit haupt=1), davon mit Auftragsvorschlag
      weitere: { anzahl: (weitere[0]?.anzahl as number | undefined) ?? 0, mit_vorschlag: (weitere[0]?.mit_vorschlag as number | undefined) ?? 0 },
    };
  });

  /**
   * Sichere Zuordnungsvorschläge für die Auftragsliste: offene E-Mails (zu prüfen), deren bester Auftrag eindeutig ist und die Schwelle
   * erreicht – dieselbe Bewertung wie in der Prüfliste (logik.ts entscheiden), keine eigene Regel. Schlank (nur Kopfdaten, ohne Text
   * und Dateien) und über den Index auf status; die Auftragsliste lädt das getrennt von ihren Zeilen, damit sie nie wartet.
   */
  app.get('/eingang/vorschlaege', sehen, async (req, reply) => {
    if (!can(req, P_AUFTRAG.display)) return reply.code(403).send({ message: `Keine Berechtigung (${P_AUFTRAG.display}).` });
    const e = await workflowEinstellungen();
    const schwelle = e.eingang.schwelle;
    const vorschlaege = await sql`
      select v.id::int as id, v.auftragsnr, v.punkte::int as punkte, v.von, v.von_name, v.betreff,
             to_char(v.datum at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as datum,
             v.vorgemerkt_am is not null as vorgemerkt,
             (select count(*)::int from transport.eing_dokumente d where d.vorgang_id = v.id and d.status not in ('ignoriert', 'abgelegt', 'uebernommen', 'dublette', 'wartet')) as anzahl_dokumente,
             (select case when bool_or(d.pruefung->>'ergebnis' = 'alt') then 'alt' when bool_or(d.pruefung->>'ergebnis' = 'unklar') then 'unklar' end
                from transport.eing_dokumente d
               where d.vorgang_id = v.id and d.pruefung is not null and d.rolle is distinct from 'original' and d.status <> 'ignoriert') as firmierung
        from transport.eing_vorgaenge v
       where v.status in ('neu', 'pruefen') and v.auftragsnr is not null and v.punkte >= ${schwelle}
       order by v.auftragsnr, v.id
       limit 500`;
    return { vorschlaege, schwelle, ablageziel: e.eingang.ablageziel };
  });

  app.get('/eingang/vorgaenge/:id', sehen, async (req) => {
    const { id } = idParam.parse(req.params);
    const [v] = await sql`
      select id::int as id, postfach, von, von_name, an, betreff, to_char(datum at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as datum, to_char(eingang_am at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as eingang_am,
             case when status = 'neu' then 'pruefen' else status end as status, hinweis, text, auftragsnr, punkte, begruendung, kandidaten,
             mail_aktion, to_char(abgeschlossen_am at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as abgeschlossen_am, bearbeitet_von, abgelegt_von,
             vorgemerkt_am is not null as vorgemerkt, vorgemerkt_von, vorgemerkt_dokumente,
             to_char(reklamation_am at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as reklamation_am, reklamation_von
        from transport.eing_vorgaenge where id = ${id}`;
    if (!v) throw new BusinessError('Den Vorgang gibt es nicht (mehr).', 404);
    const kand = (v.kandidaten ?? []) as Kandidat[];
    const info: Record<string, unknown>[] = kand.length ? [...await sql`
      select a.auftragsnr, a.anlagedatum, a.ordernummer, a.faktura, nullif(btrim(concat_ws(' ', k.kundenname, k.kundenname2)), '') as kunde
        from transport.auftraege a left join transport.adressen k on k.adrnr = a.kunde
       where a.auftragsnr = any(${kand.map((k) => k.auftragsnr)})`] : [];
    const je = new Map(info.map((r): [string, Record<string, unknown>] => [r.auftragsnr as string, r]));
    const dokumente = await sql`
      select id::int as id, art, datei, mime, groesse, status, ziel, paperless_id, hinweis, inhalt is not null as vorhanden,
             left(coalesce(ocr_text, ''), 500) as ocr_auszug, teil_von::int as teil_von, rolle, pruefung,
             case when jsonb_typeof(seiten) = 'array' then jsonb_array_length(seiten) end as seitenzahl
        from transport.eing_dokumente where vorgang_id = ${id} order by id`;
    const e = await workflowEinstellungen();
    return {
      ...v,
      schwelle: e.eingang.schwelle,
      ablageziel: e.eingang.ablageziel,
      kandidaten: kand.map((k) => {
        const a = je.get(k.auftragsnr);
        const gruende: Grund[] = k.gruende ?? [];
        return {
          auftragsnr: k.auftragsnr, punkte: k.punkte, begruendung: gruende, gruende,
          kunde: (a?.kunde as string | null) ?? null, datum: (a?.anlagedatum as string | null) ?? null,
          ordernummer: (a?.ordernummer as string | null) ?? null, faktura: (a?.faktura as string | null) ?? null, vorhanden: !!a,
        };
      }),
      dokumente,
    };
  });

  /**
   * Datei eines Dokuments, solange der Inhalt im Portal liegt (zugeordnete standardmäßig dauerhaft) – in Paperless abgelegte
   * ohne Inhalt im Portal werden aus Paperless geladen. Posteingang bearbeiten –
   * oder Aufträge ansehen, wenn das Dokument einem Auftrag zugeordnet ist (wartet, übernommen, in Paperless abgelegt, Dublette):
   * Herunterladen am Auftrag, Übernahme in den Ablageordner und „Erneut ablegen“.
   */
  app.get('/eingang/dokumente/:id/datei', { preHandler: requireAuth() }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const [d] = await sql`select datei, mime, status, ziel, paperless_id, inhalt from transport.eing_dokumente where id = ${id}`;
    // zugeordnete Inhalte darf auch laden, wer Aufträge ansehen darf
    const zugeordnet = d?.status === 'wartet' || (ZUGEORDNET_ERLEDIGT as readonly string[]).includes(d?.status as string);
    const darf = can(req, P_MW.eingangEdit) || (zugeordnet && can(req, P_AUFTRAG.display));
    if (!darf) return reply.code(403).send({ message: `Keine Berechtigung (${P_MW.eingangEdit}).` });
    // Inhalt im Portal gelöscht, weil die Datei in Paperless liegt („paperlessLoeschen“): das Original von dort
    const inhalt = d ? await dokumentInhalt(d as unknown as InhaltQuelle) : null;
    if (!inhalt) throw new BusinessError('Die Datei liegt nicht (mehr) im Portal.', 404);
    const daten = inhalt.daten;
    // Typ aus dem Inhalt: auch ältere Dokumente mit „application/octet-stream“ werden als PDF/Bild angezeigt
    const mime = dateityp(d.datei as string, d.mime as string | null, daten);
    const anzeigen = ANZEIGBAR.test(mime);
    return reply
      .type(anzeigen ? mime : 'application/octet-stream')
      .header('content-disposition', `${anzeigen ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(d.datei as string)}`)
      .header('content-security-policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:")
      .header('x-content-type-options', 'nosniff')
      .send(daten);
  });

  app.post('/eingang/vorgaenge/:id/ablegen', pflegen, async (req, reply) => {
    if (!can(req, P_AUFTRAG.display)) return reply.code(403).send({ message: `Keine Berechtigung (${P_AUFTRAG.display}).` });
    const { id } = idParam.parse(req.params);
    const b = z.object({
      auftragsnr: z.string().trim().min(1, 'Bitte einen Auftrag wählen.').max(40),
      // ohne Auswahl: alle offenen Dokumente (Vorschlag bestätigen)
      dokumente: z.array(z.coerce.number().int().positive()).min(1, 'Bitte mindestens ein Dokument wählen.').max(100).optional(),
      // „E-Mail danach löschen“: nicht gewählte Dateien verwerfen, die E-Mail verlässt die Prüfliste
      restVerwerfen: z.boolean().optional(),
    }).parse(req.body);
    return vonHandAblegen(id, b.auftragsnr, b.dokumente ?? null, wer(req), b.restVerwerfen ?? false);
  });

  /** E-Mail bearbeiten, ohne abzulegen: Auftrag und Dateien vormerken (Reiter „Posteingang“) */
  app.post('/eingang/vorgaenge/:id/vormerken', pflegen, async (req, reply) => {
    if (!can(req, P_AUFTRAG.display)) return reply.code(403).send({ message: `Keine Berechtigung (${P_AUFTRAG.display}).` });
    const { id } = idParam.parse(req.params);
    const b = z.object({
      auftragsnr: z.string().trim().min(1, 'Bitte einen Auftrag wählen.').max(40),
      dokumente: z.array(z.coerce.number().int().positive()).min(1, 'Bitte mindestens ein Dokument wählen.').max(100).optional(),
    }).parse(req.body);
    return vormerken(id, b.auftragsnr, b.dokumente ?? null, wer(req));
  });
  app.delete('/eingang/vorgaenge/:id/vormerken', pflegen, async (req) => vormerkungAufheben(idParam.parse(req.params).id, wer(req)));

  /** Gesammelte Übergabe aller vorgemerkten E-Mails (oder der genannten) an Paperless bzw. den Ablageordner */
  app.post('/eingang/uebergabe', pflegen, async (req, reply) => {
    if (!can(req, P_AUFTRAG.display)) return reply.code(403).send({ message: `Keine Berechtigung (${P_AUFTRAG.display}).` });
    const b = z.object({ vorgaenge: z.array(z.coerce.number().int().positive()).min(1).max(500).optional() }).parse(req.body ?? {});
    return sammelUebergabe(b.vorgaenge ?? null, wer(req));
  });

  /** Auftrag einer abgelegten E-Mail ändern (umhängen) */
  app.post('/eingang/vorgaenge/:id/auftrag', pflegen, async (req, reply) => {
    if (!can(req, P_AUFTRAG.display)) return reply.code(403).send({ message: `Keine Berechtigung (${P_AUFTRAG.display}).` });
    const { id } = idParam.parse(req.params);
    const b = z.object({ auftragsnr: z.string().trim().min(1, 'Bitte einen Auftrag wählen.').max(40) }).parse(req.body);
    return auftragAendern(id, b.auftragsnr, wer(req));
  });

  // ---------------------------------------------------------------- Eingangsrechnungen: aufteilen, Firmierung reklamieren
  /** Einordnung je Seite (Rechnung, Ablieferbeleg, eigener Transportauftrag) als Vorschlag für „Aufteilen…“ */
  app.get('/eingang/dokumente/:id/seiten', pflegen, async (req) => seitenVorschlag(idParam.parse(req.params).id));
  /** PDF nach der Einordnung des Benutzers aufteilen: R = Rechnung, A = Ablieferbeleg, T = eigener Transportauftrag (entfällt) */
  app.post('/eingang/dokumente/:id/aufteilen', pflegen, async (req) => {
    const b = z.object({ arten: z.array(z.enum(['R', 'A', 'T'])).min(2, 'Ein PDF mit einer Seite lässt sich nicht aufteilen.').max(40) }).parse(req.body);
    return vonHandAufteilen(idParam.parse(req.params).id, b.arten, wer(req));
  });
  app.delete('/eingang/dokumente/:id/aufteilen', pflegen, async (req) => aufteilungZuruecknehmen(idParam.parse(req.params).id, wer(req)));
  /** Rechnung an eine frühere Firmierung: Bitte um Korrektur als Entwurf im Postfach ablegen (gesendet wird von Hand) */
  app.post('/eingang/vorgaenge/:id/reklamation', pflegen, async (req) => {
    const { id } = idParam.parse(req.params);
    const r = await reklamationEntwurf(id, wer(req));
    await firmierungMelden(id, false);
    return r;
  });

  app.post('/eingang/vorgaenge/:id/ignorieren', pflegen, async (req) => vorgangIgnorieren(idParam.parse(req.params).id, wer(req)));
  app.post('/eingang/vorgaenge/:id/neu-bewerten', pflegen, async (req) => neuBewerten(idParam.parse(req.params).id, wer(req)));

  /** „Jetzt abrufen“: offene Vorgänge neu bewerten und – falls eingerichtet – den n8n-Workflow anstoßen */
  app.post('/eingang/abruf', pflegen, async (req) => {
    const b = await offeneNeuBewerten(wer(req));
    const bewertet = b.vorgaenge
      ? `${b.vorgaenge} offene${b.vorgaenge === 1 ? 'r Vorgang' : ' Vorgänge'} neu bewertet${b.abgelegt ? `, ${b.abgelegt} abgelegt` : ''}.`
      : 'Keine offenen Vorgänge.';
    let abruf: string | null;
    try {
      abruf = await abrufAnstossen(`Portal (${wer(req)})`);
    } catch (e) {
      throw new BusinessError(`${bewertet} Abruf aus dem Postfach fehlgeschlagen: ${(e as Error).message}`, 502);
    }
    if (!abruf) {
      return { abruf: false, ...b, text: `${bewertet} Kein Abruf aus dem Postfach: Die Anbindung „Euroflex Maileingang jetzt abrufen (n8n)“ ist nicht eingerichtet (Administration → Schnittstellen).` };
    }
    return { abruf: true, ...b, text: `${bewertet} ${abruf}` };
  });

  /** Belegung durch noch nicht übernommene Inhalte */
  app.get('/eingang/speicher', sehen, async () => speicherStand());
  /**
   * Aufbewahrung sofort anwenden (Einstellungen → Mail-Workflows, nach dem Sichern): mit „In Paperless abgelegte Dateien im
   * Portal löschen“ den Bestand prüfen und löschen, was Paperless bestätigt. Sonst läuft das mit der nächsten E-Mail bzw. Ablage.
   */
  app.post('/eingang/speicher/aufraeumen', pflegen, async () => ({ ...(await jetztAufraeumen()), speicher: await speicherStand() }));

  // ---------------------------------------------------------------- am Auftrag (Ablageordner)
  app.get('/auftraege/:nr/eingang', { preHandler: requireAuth(P_AUFTRAG.display) }, async (req) => {
    const { nr } = z.object({ nr: z.string().max(40) }).parse(req.params);
    return sql`
      select d.id::int as id, d.vorgang_id::int as vorgang_id, d.datei, d.ablage_name, d.inhalt is not null as vorhanden, d.mime, d.groesse, d.status, d.ziel, d.paperless_id, v.von, v.von_name, v.betreff, to_char(v.datum at time zone 'Europe/Berlin', 'YYYY-MM-DD HH24:MI') as datum
        from transport.eing_dokumente d join transport.eing_vorgaenge v on v.id = d.vorgang_id
       where v.auftragsnr = ${nr} and d.status in ('wartet', 'uebernommen', 'abgelegt')
       order by d.id`;
  });

  /** Browser hat die Datei in den Ablageordner (Unterordner Eingang/) geschrieben → Inhalt löschen, Status „uebernommen“ */
  app.post('/eingang/dokumente/:id/uebernommen', { preHandler: requireAuth(P_AUFTRAG.edit) }, async (req) => {
    // ablage_name: tatsächlicher Dateiname im Ordner (ohne Pfad), damit die Datei am Auftrag direkt geöffnet werden kann
    const b = z.object({ ablage_name: z.string().trim().min(1).max(255).regex(/^[^\\/:*?"<>|]+$/, 'Ungültiger Dateiname.').nullish() }).parse(req.body ?? {});
    return uebernommen(idParam.parse(req.params).id, wer(req), b.ablage_name);
  });
}
