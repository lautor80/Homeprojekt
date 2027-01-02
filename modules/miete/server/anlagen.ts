import type { FastifyRequest } from 'fastify';
import { anlagenRoutes as gemeinsam, type AnlagenArt } from '../../../server/src/versorgung/anlagen.js';
import { paperless } from './paperless.js';
import { hausTagSetzen } from './dokumentzugriff.js';
import { paperlessFreiPruefen } from './zugriff.js';

export { dateiBody, dateiInhalt } from '../../../server/src/versorgung/anlagen.js';

/** Anlagen an einem Vertrag der Vermietung (Versorgungsvertrag, wiederkehrende Kosten) – gemeinsamer Baustein mit Haus und Haus-Tag */
export interface HausAnlagen extends Pick<AnlagenArt, 'recht' | 'kontext'> {
  pfad: 'versorgung' | 'dauerkosten';
  /** prüft den Vertrag im gewählten Haus und liefert Haus und Platzhalter für die Ablage */
  kopf: (req: FastifyRequest, id: number) => Promise<{ haus: { id: number; bezeichnung: string }; werte: Record<string, string> }>;
}

/** Portal-Adresse eines Dokuments im Paperless der Vermietung (…/api/m/miete/paperless/<id>/datei) → Paperless-ID, sonst null */
export function paperlessIdAusLink(url: string): number | null {
  let pfad: string;
  try { pfad = new URL(url, 'http://x').pathname; } catch { return null; }
  const m = /^\/api\/m\/miete\/paperless\/(\d{1,8})\/datei$/.exec(pfad);
  return m ? Number(m[1]) : null;
}

export const hausAnlagen = (a: HausAnlagen): AnlagenArt => ({
  ...a, modul: 'miete', paperless,
  kopf: async (req, id) => {
    const { haus, werte } = await a.kopf(req, id);
    return { werte: { ...werte, objekt: haus.bezeichnung }, abgelegt: (pl, dokument) => hausTagSetzen(pl, dokument, haus.id) };
  },
  dokumentAusLink: async (req, url) => {
    const id = paperlessIdAusLink(url);
    if (id) await paperlessFreiPruefen(req);
    return id;
  },
});
export const anlagenRoutes = (app: Parameters<typeof gemeinsam>[0], a: HausAnlagen) => gemeinsam(app, hausAnlagen(a));
