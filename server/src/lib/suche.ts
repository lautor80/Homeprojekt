/**
 * Suche auf der Startseite (#646): ein Suchfeld für alles, was der Benutzer sehen darf.
 *
 * Apps, Erklärvideos und Vereinsdokumente sucht die Oberfläche selbst (sie kennt Menü und Hilfe des Benutzers).
 * Fachobjekte (Mitglieder, Vorstandssitzungen, Schäden …) liefern die Module über ServerModule.suche – jedes prüft
 * je Quelle das Leserecht seiner App. Eine Quelle, die scheitert, nimmt den anderen nichts weg.
 */
import type { FastifyRequest } from 'fastify';
import { activeModules } from '../modules.js';

export interface Treffer {
  /** eindeutig, z. B. MITGLIED:1234 */
  key: string;
  /** Art des Objekts, nach der die Oberfläche gruppiert: „Mitglied“, „Vorstandssitzung“, „Schaden“ … */
  art: string;
  titel: string;
  text?: string;
  icon: string;
  /** Portalpfad, der das Objekt öffnet */
  pfad: string;
}

/** höchstens so viele Treffer je Quelle – die Startseite ist kein Bericht */
export const TREFFER_JE_QUELLE = 8;
/** kürzere Suchbegriffe finden zu viel und kosten nur Zeit */
export const MIN_ZEICHEN = 2;

/** Suchbegriff für ilike: Platzhalter des Benutzers maskieren, dann „enthält“ */
export const enthaelt = (begriff: string) => `%${begriff.trim().replace(/[\\%_]/g, (z) => `\\${z}`)}%`;

export async function suchen(req: FastifyRequest, begriff: string): Promise<{ treffer: Treffer[]; fehler: string[] }> {
  const b = begriff.trim();
  if (b.length < MIN_ZEICHEN) return { treffer: [], fehler: [] };
  const quellen = activeModules().filter((m) => m.suche);
  const fehler: string[] = [];
  const listen = await Promise.all(quellen.map(async (m) => {
    try { return await m.suche!(req, b); } catch (e) { req.log.error(e, `Suche im Modul ${m.id} gescheitert`); fehler.push(m.name); return []; }
  }));
  return { treffer: listen.flat(), fehler };
}
