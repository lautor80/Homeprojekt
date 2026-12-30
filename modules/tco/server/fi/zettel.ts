/**
 * Handschriftliche Auslagenzettel lesen (28.12.2026): Das Dokument liegt in Paperless (Foto, Scan oder vorhandener Beleg), die KI
 * schreibt es ab, geprüft und zugeordnet wird in `zettel-logik.ts`. Gebucht wird hier nichts – die Oberfläche zeigt den Vorschlag und
 * füllt damit nur den Dialog „Manuelle Buchung“.
 *
 * An die Anthropic-API gehen das Dokument und die Liste der an der Kasse üblichen Gegenkonten (Nummer und Name) – keine Buchungstexte,
 * keine Namen aus dem Mitgliederstamm, keine Preise. Zeilen ohne Betrag rechnet das Portal selbst aus (Anzahl × Preis vom Zettel oder
 * aus der Clubhaus-Preisliste `tco.produkte`). Die Anweisung an die KI steht in `prompts/zettel.md`. Modell über `ZETTEL_KI_MODELL`.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../../../../server/src/auth.js';
import { APP_ROOT } from '../../../../server/src/config.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { funktionAktiv, funktionAusText } from '../../../../server/src/funktionsschalter.js';
import { heute } from '../../../../server/src/datum.js';
import { fiDokumentPruefen } from '../dokumentfreigabe.js';
import { F_MANUELL, TCO_FUNKTIONEN } from '../funktionen.js';
import { kiFragen, kiVerfuegbar, type KiInhalt } from '../ki.js';
import { DB, liste, paperless, plAktiv, vereinLesen, type Db } from '../verein.js';
import { kontenLesen } from './daten.js';
import { zettelBereinigen, type Preis, type Vorbild } from './zettel-logik.js';

export const ZETTEL_MODELL_STANDARD = 'claude-sonnet-5-6';
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_BILD = 5 * 1024 * 1024;
const BILDER = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const AUSWEG = '„Text einfügen“ verwenden';

const oderNull = (typ: string) => ({ anyOf: [{ type: typ }, { type: 'null' }] });
const objekt = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
export const ZETTEL_SCHEMA = objekt({
  zettel: { type: 'array', items: objekt({
    dokument: { type: 'integer' }, seite: { type: 'integer' }, art: { type: 'string', enum: ['einzel', 'summe'] }, titel: { type: 'string' }, summe: oderNull('number'),
    zeilen: { type: 'array', items: objekt({
      text: { type: 'string' }, datum: oderNull('string'), betrag: oderNull('number'),
      status: { type: 'string', enum: ['ok', 'unsicher', 'gestrichen', 'ohne_betrag', 'zwischensumme'] },
      alternativen: { type: 'array', items: { type: 'number' } }, hinweis: { type: 'string' }, konto: oderNull('string'),
      anzahl: oderNull('number'), einzelpreis: oderNull('number'),
    }) },
  }) },
});

const ANWEISUNG_DATEI = path.join(APP_ROOT, 'modules', 'tco', 'server', 'fi', 'prompts', 'zettel.md');

/** Anweisung an die KI aus `prompts/zettel.md`: Kommentare entfernen, Platzhalter füllen */
export function zettelAnweisung(konten: { konto: string; name: string }[], dokumente: number): string {
  const werte: Record<string, string> = {
    dokumente: dokumente === 1 ? 'ist ein Dokument' : `sind ${dokumente} Dokumente`,
    konten: konten.map((k) => `${k.konto} ${k.name}`).join('\n') || '(keine Konten)',
  };
  return fs.readFileSync(ANWEISUNG_DATEI, 'utf8').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '').trim()
    .replace(/\{\{(\w+)\}\}/g, (ganz, name: string) => werte[name] ?? ganz);
}

/** frühere Auslagen an diesem Geldkonto (24 Monate, ohne Storno): Text und Gegenkonto für den Vorschlag */
export async function vorbilderLesen(db: Db, konto: string): Promise<Vorbild[]> {
  const z = await db`
    select g.konto, coalesce(nullif(g.text, ''), k.text, '') as text
      from tco.fibuchungen k join tco.fibuchungen g on g.internenr = k.internenr and g.konto <> k.konto
      left join tco.fikonten s on s.konto = g.konto
     where k.konto = ${konto} and k.haben > 0 and coalesce(g.soll, 0) > 0 and coalesce(s.kennzahl, '') not in ('BA', 'BK')
       and k.datum >= current_date - interval '24 months' and k.storno_zu is null
       and not exists (select 1 from tco.fibuchungen x where x.storno_zu = k.internenr)
     order by k.datum desc, k.internenr desc, g.posnr limit 1500`;
  return z.map((r) => ({ konto: String(r.konto), text: String(r.text) }));
}

/** Clubhaus-Preisliste mit allen Preisständen (Getränke, Speisen, Sonstiges) – für Zeilen, auf denen nur gezählt wurde */
export async function preiseLesen(db: Db): Promise<Preis[]> {
  const z = await db`select text, preis::float8 as preis, to_char(valid_from, 'YYYY-MM-DD') as ab, to_char(valid_to, 'YYYY-MM-DD') as bis
                       from tco.produkte where length(prod_key) = 3 and prod_key >= '100' and prod_key <= '399' and coalesce(preis, 0) > 0 and coalesce(text, '') <> ''
                      order by prod_key, valid_from`;
  return z.map((r) => ({ text: String(r.text).replace(/\s+/g, ' ').trim(), preis: Number(r.preis), ab: String(r.ab), bis: String(r.bis) }));
}

const schutz = () => {
  const f = TCO_FUNKTIONEN.find((x) => x.id === F_MANUELL)!;
  if (!funktionAktiv(f.id)) throw new BusinessError(funktionAusText(f.text), 403);
};
const kontoSchema = z.string().regex(/^\d{1,10}$/, 'Konto fehlt');

export function zettelRoutes(app: FastifyInstance, recht: string) {
  /** Vorgaben des Dialogs: KI eingerichtet?, Konto der Clubhauseinnahme, frühere Auslagen für den Kontovorschlag */
  app.get('/fi/zettel', { preHandler: requireAuth(recht) }, async (req) => {
    schutz();
    const { konto } = z.object({ konto: kontoSchema }).parse(req.query);
    const v = await vereinLesen();
    return { ki: kiVerfuegbar(), paperless: plAktiv(v), einnahmenKonto: v.ch_konto_einnahmen, vorbilder: await vorbilderLesen(DB, konto) };
  });

  app.post('/fi/zettel/lesen', { preHandler: requireAuth(recht) }, async (req) => {
    schutz();
    const b = z.object({
      konto: kontoSchema, doks: z.array(z.coerce.number().int().positive().max(999999)).min(1, 'Bitte ein Dokument wählen').max(10, 'Höchstens 10 Dokumente auf einmal'),
    }).parse(req.body);
    if (!kiVerfuegbar()) throw new BusinessError(`Die KI-Erkennung ist nicht eingerichtet (ANTHROPIC_API_KEY fehlt) – bitte ${AUSWEG}.`);
    const v = await vereinLesen();
    if (!plAktiv(v)) throw new BusinessError('Paperless ist nicht eingerichtet (TC Oberthal → Stammdaten).');
    if (!liste(v.fi_manuell_konten).includes(b.konto)) throw new BusinessError(`Konto ${b.konto} ist nicht für manuelle Buchungen hinterlegt.`);
    const doks = [...new Set(b.doks)];
    const inhalt: KiInhalt[] = [];
    let bytes = 0;
    for (const [i, id] of doks.entries()) {
      await fiDokumentPruefen(DB, v, id);
      const d = await paperless(v).download(id);
      const typ = d.contentType.split(';')[0].trim().toLowerCase();
      const pdf = d.data.subarray(0, 5).toString('latin1') === '%PDF-';
      if (!pdf && !BILDER.includes(typ)) throw new BusinessError(`Dokument ${id} ist weder PDF noch Bild und kann nicht gelesen werden.`);
      if (!pdf && d.data.length > MAX_BILD) throw new BusinessError(`Das Bild in Dokument ${id} ist zu groß (höchstens 5 MB) – bitte als PDF ablegen, z. B. mit „Scannen“.`);
      bytes += d.data.length;
      if (bytes > MAX_BYTES) throw new BusinessError('Die Dokumente sind zusammen zu groß (höchstens 20 MB) – bitte in mehreren Durchgängen übernehmen.');
      if (doks.length > 1) inhalt.push({ type: 'text', text: `Dokument ${i + 1}:` });
      inhalt.push({ type: pdf ? 'document' : 'image', source: { type: 'base64', media_type: pdf ? 'application/pdf' : typ, data: d.data.toString('base64') } });
    }
    const h = heute();
    const vorbilder = await vorbilderLesen(DB, b.konto);
    const konten = (await kontenLesen(DB, Number(h.slice(0, 4)))).filter((k) => k.aktiv && k.konto !== b.konto && !['BA', 'BK'].includes(k.kennzahl ?? ''));
    // der KI nur die an der Kasse üblichen Konten nennen; ohne Verlauf die Aufwandskonten
    const ueblich = new Set(vorbilder.map((x) => x.konto));
    const angebot = konten.filter((k) => (ueblich.size ? ueblich.has(k.konto) : k.konto.startsWith('4')));
    inhalt.push({ type: 'text', text: zettelAnweisung(angebot, doks.length) });
    const antwort = await kiFragen({
      modell: process.env.ZETTEL_KI_MODELL?.trim() || ZETTEL_MODELL_STANDARD, maxTokens: 16_000, schema: ZETTEL_SCHEMA, inhalt, ausweg: AUSWEG, timeoutMs: 180_000,
    });
    let roh: unknown;
    try { roh = JSON.parse(antwort); } catch { throw new BusinessError(`Die Antwort der KI war nicht lesbar – bitte noch einmal versuchen oder ${AUSWEG}.`); }
    const aktiv = new Set(konten.map((k) => k.konto));
    const zettel = zettelBereinigen(roh, { heute: h, konten: aktiv, vorbilder: vorbilder.filter((x) => aktiv.has(x.konto)), dokumente: doks.length, preise: await preiseLesen(DB) });
    if (!zettel.length) throw new BusinessError(`Auf dem Dokument wurden keine Auslagen gefunden – bitte Foto prüfen oder ${AUSWEG}.`);
    const zu = await DB`select ltrim(doknr, '0') as dok, array_agg(distinct internenr order by internenr) as nrn from tco.fipapermap where ltrim(doknr, '0') in ${DB(doks.map(String))} group by 1 order by 1`;
    return { zettel, schonGebucht: zu.map((r) => ({ dok: Number(r.dok), buchungen: (r.nrn as string[]).map((n) => String(Number(n))) })) };
  });
}
