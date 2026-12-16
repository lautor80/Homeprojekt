import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { DAUER_MAX } from './zeitplan.js';
import { can } from '../../../../server/src/auth.js';
import { BusinessError } from '../../../../server/src/errors.js';
import { dateityp } from '../../../../server/src/lib/dateityp.js';
import { entpacken, istZip } from '../../../../server/src/lib/zip.js';
import type { Db } from '../verein.js';
import { P_VS } from './logik.js';
import { ARTEN } from './regeln.js';
import { FESTWERTE_MAX } from '../praesentation/layouts.js';

/** Gemeinsame Bausteine der Routen der Vorstandssitzungen (Schemas, Rechte, Hilfen) – routes.ts, themen-routes.ts, folien-routes.ts */

/** Folien anlegen und ändern: zusätzlich das Recht „Folien“ (abschaltbar als Funktion „Folien in Sitzungen“) */
export function folieRecht(req: FastifyRequest, art: string) {
  if (art === 'FOLIE' && !can(req, P_VS.folie)) throw new BusinessError('Für Folien fehlt die Berechtigung (tco.vorstand:folie).', 403);
}
export const wer = (req: FastifyRequest) => req.user?.displayName || req.user?.username || 'unbekannt';
export const nr = z.coerce.number().int().positive();
export const pId = z.object({ id: nr });
export const datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT');
export const uhr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Uhrzeit im Format HH:MM').nullish().or(z.literal('').transform(() => null));
export const text = (max: number) => z.string().max(max).nullish();
export const teilnahme = z.enum(['OFFEN', 'ANWESEND', 'ENTSCHULDIGT', 'FEHLT']);
export const anzahl = z.coerce.number().int().min(0).max(999).nullish();

/** geplante Dauer in Minuten (1–600); leer/0 = keine, fehlt = unverändert */
export const dauer = z.preprocess((v) => (v === '' || v === 0 ? null : v), z.coerce.number().int('Die Dauer bitte in ganzen Minuten.').min(1).max(DAUER_MAX, 'Höchstens 600 Minuten je Punkt.').nullish());
export const kopfSchema = z.object({
  titel: z.string().trim().min(1, 'Bitte einen Titel angeben.').max(160), art: z.enum(ARTEN).default('VORSTAND'),
  datum, beginn: uhr, ende: uhr, ort: text(120), leitung: text(120), protokoll_von: text(120), bemerkung: text(20_000),
  online_link: z.string().max(2000).nullish(),
});
export const topSchema = z.object({
  titel: z.string().trim().min(1, 'Bitte den Tagesordnungspunkt benennen.').max(200), verantwortlich: text(120), text: text(100_000),
  status: z.enum(['OFFEN', 'ERLEDIGT', 'VERTAGT']).default('OFFEN'),
  /** geplante Dauer in Minuten; fehlt = unverändert, null = keine */
  dauer_min: dauer,
});
/** Festwerte eines Diagramms, das nicht im Katalog steht (praesentation/layouts.ts FolieDiagrammDaten, Grenzen FESTWERTE_MAX) */
export const festwerteSchema = z.object({
  titel: z.string().max(FESTWERTE_MAX.titel).default(''), art: z.enum(['LINIE', 'SAEULEN', 'KOMBI']).default('LINIE'),
  kategorien: z.array(z.coerce.string().max(FESTWERTE_MAX.kategorie)).max(FESTWERTE_MAX.kategorien, `Höchstens ${FESTWERTE_MAX.kategorien} Kategorien.`),
  serien: z.array(z.object({
    name: z.string().max(FESTWERTE_MAX.name).default(''), werte: z.array(z.number().finite()).max(FESTWERTE_MAX.kategorien),
    typ: z.enum(['linie', 'saeulen']).nullish().transform((x) => x ?? undefined),
    farbe: z.string().regex(/^#?[0-9a-fA-F]{6}$/, 'Farbe als #RRGGBB').nullish().transform((x) => x ?? undefined),
    gestrichelt: z.boolean().nullish().transform((x) => x ?? undefined),
  })).max(FESTWERTE_MAX.serien, `Höchstens ${FESTWERTE_MAX.serien} Reihen.`),
  stand: z.string().max(FESTWERTE_MAX.stand).nullish(), quelle: z.string().max(FESTWERTE_MAX.quelle).nullish(),
  gestapelt: z.boolean().nullish().transform((x) => x ?? undefined),
});
/** Folie (Eintragsart FOLIE): Layout und Inhalt je Bereich (praesentation/layouts.ts) */
/** eigene Aufteilung einer Folie bzw. eines gesicherten eigenen Layouts (praesentation/layouts.ts EigeneAufteilung) */
export const aufteilungSchema = z.object({
  name: z.string().max(80).nullish(),
  bereiche: z.array(z.object({
    z: z.string().max(2), x: z.coerce.number().min(0).max(100), y: z.coerce.number().min(0).max(100),
    w: z.coerce.number().min(1).max(100), h: z.coerce.number().min(1).max(100),
    vorgabe: z.enum(['KENNZAHL', 'DIAGRAMM', 'TABELLE', 'TEXT', 'BILD', 'ZAHL', 'AGENDA', 'AUFGABEN', 'BESCHLUSS', 'PERSONEN', 'ZEITSTRAHL']).default('TEXT'),
  })).min(1, 'Bitte mindestens einen Bereich anlegen.').max(12, 'Höchstens 12 Bereiche.'),
});
export const folieSchema = z.object({
  layout: z.string().max(10), titel: z.string().max(200).default(''), kopf: z.string().max(200).nullish(),
  jahr: z.coerce.number().int().min(2000).max(2100).nullish(), notizen: z.string().max(10_000).nullish(),
  bereiche: z.array(z.object({
    z: z.string().max(2), typ: z.enum(['KENNZAHL', 'DIAGRAMM', 'TABELLE', 'TEXT', 'BILD', 'ZAHL', 'AGENDA', 'AUFGABEN', 'BESCHLUSS', 'PERSONEN', 'ZEITSTRAHL']),
    schluessel: z.string().max(60).nullish(), daten: festwerteSchema.nullish(),
    text: z.string().max(10_000).nullish(), anlage_id: z.coerce.number().int().positive().nullish(),
    // Vorjahr (Katalog-Typen), Beschluss-Eintrag des TOP, Quelle automatischer Inhalte (praesentation/layouts.ts QUELLEN)
    versatz: z.union([z.literal(0), z.literal(-1)]).nullish().transform((x) => x ?? undefined),
    eintrag_id: z.coerce.number().int().positive().nullish(),
    quelle: z.enum(['JUBILARE', 'VORSTAND', 'TEXT', 'KALENDER', 'TOP', 'SITZUNG']).nullish(),
  })).max(12).default([]),
  /** eigene Aufteilung (Layout FREI, #655); geprüft und begrenzt von folieNormalisieren (eigeneNormalisieren) */
  eigen: aufteilungSchema.nullish(),
});
export const eintragSchema = z.object({
  art: z.enum(['BESCHLUSS', 'AUFGABE', 'INFO', 'FOLIE']), folie: folieSchema.nullish(), text: z.string().trim().min(1, 'Bitte einen Text angeben.').max(20_000),
  ja: anzahl, nein: anzahl, enthaltung: anzahl, ergebnis: z.enum(['ANGENOMMEN', 'ABGELEHNT']).nullish(),
  verantwortlich: text(120), faellig: datum.nullish().or(z.literal('').transform(() => null)), erledigt: z.boolean().optional(),
  /** Code der Abstimmung per QR-Code aus dem Dialog – beim Sichern schließen und die Stimmen übernehmen (beschluss-qr.ts) */
  abstimmung: z.string().min(12).max(64).nullish(),
});
export const themaSchema = z.object({
  titel: z.string().trim().min(1, 'Bitte das Thema benennen.').max(200), beschreibung: text(100_000),
  prioritaet: z.coerce.number().int().min(1).max(3).default(2).transform((p) => p as 1 | 2 | 3), einreicher: text(120),
  von: datum, bis: datum, helfer_info: text(2000), dauer_min: dauer, projekt_id: nr.nullish(),
  // Zuständigkeiten (Issue 687): Ressort und voraussichtlicher Betrag (fehlt = unverändert, leer = keiner)
  ressort_id: nr.nullish(), betrag: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).max(10_000_000).nullish()),
});
export const linkSchema = z.object({ url: z.string().trim().min(1, 'Bitte die Adresse angeben.').max(2000), bezeichnung: z.string().max(200).nullish() });
export const dateienSchema = z.array(z.object({ name: z.string().trim().min(1).max(250), data: z.string() })).min(1, 'Bitte mindestens eine Datei wählen.').max(500);

/** base64 (auch als data:-URL) dekodieren; ZIP-Archive werden entpackt */
export function dekodiert(d: { name: string; data: string }[]) {
  return d.flatMap((x) => {
    const inhalt = Buffer.from(x.data.replace(/^data:[^,]*,/, ''), 'base64');
    if (!istZip(inhalt)) return [{ name: x.name, inhalt }];
    try {
      return entpacken(inhalt).filter((e) => !/(^|\/)(__MACOSX|\.)/.test(e.name));
    } catch (e) {
      throw new BusinessError(`${x.name}: ${(e as Error).message}`);
    }
  });
}
/** Rechte für die Oberfläche: pflegen und freigeben */
export const rechte = (req: FastifyRequest) => ({ pflege: can(req, P_VS.edit), freigabe: can(req, P_VS.approve) });

/** Person der Anfrage für Themen und Schritte: Name, Benutzer, darf alles (Pflege) */
export const person = (req: FastifyRequest) => ({ name: wer(req), userId: req.user?.id ?? null, alle: can(req, P_VS.edit) });
/** Datei aus der Anfrage (base64, auch data:-URL) mit erkanntem Typ */
export const datei = (d: { name: string; data: string }) => {
  const inhalt = Buffer.from(d.data.replace(/^data:[^,]*,/, ''), 'base64');
  return { dateiname: d.name, mime: dateityp(d.name, null, inhalt), inhalt };
};

/** Mitglied des angemeldeten Benutzers: name „Nachname, Vorname“, anzeige „Vorname Nachname“ (wie Verantwortliche in Protokollen) */
export async function meinMitglied(db: Db, userId: string | null | undefined): Promise<{ adrnr: string; name: string; anzeige: string } | null> {
  if (!userId) return null;
  const [m] = await db`select m.adrnr, m.vorname, m.nachname from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr where a.benutzer_id = ${userId}`;
  return m ? { adrnr: m.adrnr as string, name: [m.nachname, m.vorname].filter(Boolean).join(', '), anzeige: [m.vorname, m.nachname].filter(Boolean).join(' ') } : null;
}
