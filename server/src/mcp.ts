/**
 * MCP-Server (Model Context Protocol) je Modul – nur lesend (21.12.2026).
 *
 * Damit kann ein KI-Assistent (z. B. Claude) die Daten eines Moduls abfragen, auch während eines Gesprächs.
 * Endpunkt: POST /api/m/<modul>/mcp (Streamable HTTP, zustandslos, Antworten als JSON) – Anmeldung mit einem API-Schlüssel
 * des Moduls (Authorization: Bearer pk_<modul>_…) oder, für Clients ohne eigene Kopfzeilen, mit dem Schlüssel im Pfad
 * (POST /api/m/<modul>/mcp/<schluessel>; im Server-Log wird er unkenntlich gemacht).
 *
 * Nur lesend, auf drei Ebenen:
 *  1. Werkzeuge: Es gibt kein schreibendes Werkzeug. „lesen“ ruft ausschließlich GET-Schnittstellen des Moduls auf.
 *  2. Rechte: Jeder Aufruf läuft mit den Rechten des Schlüssels durch die normale Berechtigungsprüfung – vergibt man nur
 *     Anzeigerechte (…:display), sieht der Assistent nur, was diese Rechte zeigen.
 *  3. Protokoll: Jeder Werkzeugaufruf steht im Server-Log (Schlüssel, Werkzeug, Pfad, Status).
 *
 * Beschreibung: docs/portal/mcp-server.md
 */
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest, RouteOptions } from 'fastify';
import { hasPermission } from './permissions.js';
import type { ServerModule } from './module.js';

/** Schlüssel im Pfad des MCP-Endpunkts (für Clients, die keine Kopfzeile setzen können) */
export const MCP_SCHLUESSEL_PFAD = /^\/api\/m\/([a-z0-9_]+)\/mcp\/(pk_[a-z0-9_]+?_[A-Za-z0-9_-]{32,})$/;
/** macht API-Schlüssel in URLs für das Log unkenntlich */
export const schluesselVerbergen = (url: string) => url.replace(/pk_[a-z0-9_]+?_[A-Za-z0-9_-]{32,}/g, 'pk_***');

const PROTOKOLL = '2025-06-18';
const MAX_ZEICHEN = 60_000;

/** GET-Schnittstelle eines Moduls – gesammelt beim Registrieren der Routen */
export interface LeseRoute { pfad: string; recht: string | null; bereich: string; muster: RegExp; parameter: string[] }

/** merkt sich für requireAuth(), welches Recht eine Route verlangt (für Liste und Filter der MCP-Werkzeuge) */
export const RECHT_MARKE = Symbol('recht');

function rechtDerRoute(r: RouteOptions): string | null {
  const ph = r.preHandler;
  const liste = Array.isArray(ph) ? ph : ph ? [ph] : [];
  for (const f of liste) {
    const recht = (f as unknown as Record<symbol, string | undefined>)[RECHT_MARKE];
    if (recht !== undefined) return recht || null;
  }
  return null;
}

/** sammelt alle GET-Routen unter /api/m/<modul>/ – muss vor dem Registrieren der Modulrouten aufgerufen werden */
export function leseRoutenSammeln(app: FastifyInstance): Map<string, LeseRoute[]> {
  const je = new Map<string, LeseRoute[]>();
  app.addHook('onRoute', (r) => {
    const methoden = Array.isArray(r.method) ? r.method : [r.method];
    if (!methoden.includes('GET')) return;
    const m = /^\/api\/m\/([a-z0-9_]+)(\/.*)$/.exec(r.url);
    if (!m || /\/webhook\//.test(m[2]) || /\/mcp(\/|$)/.test(m[2])) return;
    const rel = m[2];
    const parameter = [...rel.matchAll(/:([A-Za-z0-9_]+)/g)].map((x) => x[1]);
    const muster = new RegExp('^' + rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:[A-Za-z0-9_]+/g, '[^/]+') + '$');
    const liste = je.get(m[1]) ?? [];
    if (!liste.some((x) => x.pfad === rel)) {
      liste.push({ pfad: rel, recht: rechtDerRoute(r), bereich: rel.split('/')[1] || '', muster, parameter });
    }
    je.set(m[1], liste);
  });
  return je;
}

const werkzeuge = (handbuch: boolean) => [
  {
    name: 'uebersicht',
    title: 'Übersicht der Bereiche',
    description: 'Listet die Bereiche des Moduls (z. B. auftraege, kontakte, rechnungen) mit der Zahl der lesbaren Abfragen. '
      + 'Erster Schritt, um sich zurechtzufinden.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'abfragen_suchen',
    title: 'Abfragen suchen',
    description: 'Sucht lesbare Abfragen (GET-Pfade) des Moduls nach Stichwort und/oder Bereich. Liefert Pfad, Pfadparameter '
      + '(:name) und das nötige Recht. Nur Abfragen, für die der Schlüssel das Recht hat.',
    inputSchema: {
      type: 'object',
      properties: {
        stichwort: { type: 'string', description: 'Teil des Pfades, z. B. "auftrag", "offen", "rechnung"' },
        bereich: { type: 'string', description: 'erster Pfadteil aus der Übersicht, z. B. "auftraege"' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'lesen',
    title: 'Daten lesen',
    description: 'Führt eine lesende Abfrage (GET) des Moduls aus und gibt das Ergebnis als JSON zurück. pfad relativ zum Modul, '
      + 'Pfadparameter schon eingesetzt (z. B. "/auftraege/2026_0015"); weitere Angaben als parameter (Query-String). '
      + 'Ändert nie Daten.',
    inputSchema: {
      type: 'object',
      properties: {
        pfad: { type: 'string', description: 'z. B. "/auftraege" oder "/auftraege/2026_0015"' },
        parameter: { type: 'object', description: 'Query-Parameter, z. B. {"jahr": "2026"}', additionalProperties: { type: ['string', 'number', 'boolean'] } },
      },
      required: ['pfad'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  ...(handbuch ? [{
    name: 'handbuch',
    title: 'Anwenderhandbuch',
    description: 'Ohne Angabe: Liste der Kapitel des Anwenderhandbuchs. Mit kapitel: Text des Kapitels (Markdown). '
      + 'Mit suche: Kapitel, in denen der Begriff vorkommt. Erklärt, was die Apps fachlich tun.',
    inputSchema: {
      type: 'object',
      properties: { kapitel: { type: 'string', description: 'Kapitel-Kennung aus der Liste' }, suche: { type: 'string' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }] : []),
];

type RpcAnfrage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const text = (t: string, fehler = false) => ({ content: [{ type: 'text', text: t }], ...(fehler ? { isError: true } : {}) });
const kuerzen = (t: string) => (t.length > MAX_ZEICHEN
  ? `${t.slice(0, MAX_ZEICHEN)}\n… (gekürzt, ${t.length} Zeichen insgesamt – bitte mit Parametern eingrenzen)` : t);

function kapitelListe(verzeichnis: string) {
  return fs.readdirSync(verzeichnis).filter((d) => d.endsWith('.md')).sort().map((d) => {
    const inhalt = fs.readFileSync(path.join(verzeichnis, d), 'utf8');
    const titel = /^#\s+(.+)$/m.exec(inhalt)?.[1]?.trim() ?? d;
    return { kapitel: d.replace(/\.md$/, ''), titel, inhalt };
  });
}

/** registriert POST /api/m/<modul>/mcp (und /mcp/<schluessel>) für jedes aktive Modul */
export function mcpRoutes(app: FastifyInstance, module: ServerModule[], routen: Map<string, LeseRoute[]>) {
  for (const m of module) {
    const basis = `/api/m/${m.id}/mcp`;
    const handbuchDir = m.anwenderhandbuch?.verzeichnis && fs.existsSync(m.anwenderhandbuch.verzeichnis)
      ? m.anwenderhandbuch.verzeichnis : null;

    const behandeln = async (req: FastifyRequest, reply: import('fastify').FastifyReply) => {
      if (!req.user?.apiKey || req.user.apiKey.module !== m.id) {
        return reply.code(401).header('www-authenticate', 'Bearer').send({ message: `MCP nur mit einem API-Schlüssel des Moduls „${m.id}“.` });
      }
      const schluessel = (req.params as { schluessel?: string }).schluessel
        ?? /^bearer\s+(\S+)/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
      const body = req.body as RpcAnfrage | RpcAnfrage[] | undefined;
      const einzeln = async (a: RpcAnfrage) => {
        const id = a?.id ?? null;
        if (!a || typeof a.method !== 'string') return { jsonrpc: '2.0', id, error: { code: -32600, message: 'Ungültige Anfrage' } };
        if (a.id === undefined) return null; // Benachrichtigung (z. B. notifications/initialized): keine Antwort
        try {
          return { jsonrpc: '2.0', id, result: await ausfuehren(req, schluessel, a.method, a.params ?? {}) };
        } catch (e) {
          return { jsonrpc: '2.0', id, error: { code: (e as { code?: number }).code ?? -32603, message: (e as Error).message } };
        }
      };
      const antworten = Array.isArray(body) ? (await Promise.all(body.map(einzeln))).filter(Boolean) : [await einzeln(body ?? {})].filter(Boolean);
      if (!antworten.length) return reply.code(202).send();
      return reply.header('content-type', 'application/json').send(Array.isArray(body) ? antworten : antworten[0]);
    };

    const ausfuehren = async (req: FastifyRequest, schluessel: string, methode: string, p: Record<string, unknown>) => {
      switch (methode) {
        case 'initialize':
          return {
            protocolVersion: typeof p.protocolVersion === 'string' ? p.protocolVersion : PROTOKOLL,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: `portal-${m.id}`, title: `${m.name} (nur lesend)`, version: '0.1.0' },
            instructions: `Lesender Zugriff auf das Modul „${m.name}“ des Portals. Vorgehen: „uebersicht“ → „abfragen_suchen“ → „lesen“.`
              + (handbuchDir ? ' Fachliche Bedeutung der Apps steht im „handbuch“.' : '') + ' Es gibt keine schreibenden Werkzeuge.',
          };
        case 'ping': return {};
        case 'tools/list': return { tools: werkzeuge(!!handbuchDir) };
        case 'tools/call': {
          const name = String(p.name ?? '');
          const args = (p.arguments ?? {}) as Record<string, unknown>;
          const ergebnis = await werkzeug(req, schluessel, name, args);
          req.log.info({ mcp: { modul: m.id, schluessel: req.user!.apiKey!.name, werkzeug: name, pfad: args.pfad ?? null, fehler: !!ergebnis.isError } }, 'MCP-Aufruf');
          return ergebnis;
        }
        default: throw Object.assign(new Error(`Methode „${methode}“ wird nicht unterstützt.`), { code: -32601 });
      }
    };

    const erlaubt = (req: FastifyRequest) => (routen.get(m.id) ?? [])
      .filter((r) => !r.recht || hasPermission(req.user!.permissions, r.recht));

    const werkzeug = async (req: FastifyRequest, schluessel: string, name: string, a: Record<string, unknown>) => {
      if (name === 'uebersicht') {
        const zaehl = new Map<string, number>();
        for (const r of erlaubt(req)) zaehl.set(r.bereich, (zaehl.get(r.bereich) ?? 0) + 1);
        const zeilen = [...zaehl].sort((x, y) => x[0].localeCompare(y[0])).map(([b, n]) => `- ${b || '(Wurzel)'}: ${n} Abfragen`);
        return text(zeilen.length
          ? `Modul „${m.name}“ – lesbare Bereiche:\n${zeilen.join('\n')}`
          : 'Der Schlüssel hat keine Leserechte in diesem Modul. Bitte im Portal unter API-Schlüssel Anzeigerechte vergeben.');
      }
      if (name === 'abfragen_suchen') {
        const s = String(a.stichwort ?? '').toLowerCase();
        const b = String(a.bereich ?? '').toLowerCase();
        const treffer = erlaubt(req).filter((r) => (!s || r.pfad.toLowerCase().includes(s)) && (!b || r.bereich.toLowerCase() === b));
        if (!treffer.length) return text('Keine passende Abfrage gefunden.');
        return text(kuerzen(treffer.map((r) => `${r.pfad}${r.recht ? `   [${r.recht}]` : ''}`).join('\n')));
      }
      if (name === 'lesen') {
        const pfad = String(a.pfad ?? '').trim().replace(/^\/api\/m\/[a-z0-9_]+/, '').replace(/\?.*$/, '');
        const rel = pfad.startsWith('/') ? pfad : `/${pfad}`;
        if (/\.\.|\/\//.test(rel)) return text('Ungültiger Pfad.', true);
        const route = (routen.get(m.id) ?? []).find((r) => r.muster.test(rel));
        if (!route) return text(`Keine lesende Abfrage für „${rel}“. Mit „abfragen_suchen“ nachsehen.`, true);
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries((a.parameter ?? {}) as Record<string, unknown>)) if (v !== undefined && v !== null) qs.set(k, String(v));
        const res = await app.inject({
          method: 'GET',
          url: `/api/m/${m.id}${rel}${qs.size ? `?${qs}` : ''}`,
          headers: { authorization: `Bearer ${schluessel}`, 'user-agent': 'portal-mcp' },
        });
        const typ = String(res.headers['content-type'] ?? '');
        if (res.statusCode >= 400) {
          let meldung = res.body;
          try { meldung = JSON.parse(res.body).message ?? res.body; } catch { /* Text bleibt */ }
          return text(`Fehler ${res.statusCode}: ${meldung}`, true);
        }
        if (typ.includes('json')) {
          let schoen = res.body;
          try { schoen = JSON.stringify(JSON.parse(res.body), null, 1); } catch { /* unverändert */ }
          return text(kuerzen(schoen));
        }
        if (typ.startsWith('text/') || typ.includes('csv')) return text(kuerzen(res.body));
        return text(`Datei (${typ || 'unbekannter Typ'}, ${res.rawPayload.length} Bytes) – Inhalt wird nicht übertragen.`);
      }
      if (name === 'handbuch' && handbuchDir) {
        const kap = kapitelListe(handbuchDir);
        if (a.kapitel) {
          const k = kap.find((x) => x.kapitel === String(a.kapitel));
          return k ? text(kuerzen(k.inhalt)) : text(`Kapitel „${String(a.kapitel)}“ gibt es nicht.`, true);
        }
        const s = String(a.suche ?? '').toLowerCase();
        const liste = s ? kap.filter((k) => k.inhalt.toLowerCase().includes(s)) : kap;
        return text(liste.length ? liste.map((k) => `${k.kapitel}: ${k.titel}`).join('\n') : 'Kein Kapitel gefunden.');
      }
      return text(`Unbekanntes Werkzeug „${name}“.`, true);
    };

    app.post(basis, behandeln);
    app.post(`${basis}/:schluessel`, behandeln);
    // Streamable HTTP: GET (Ereignisstrom) und DELETE (Sitzung beenden) gibt es bei diesem zustandslosen Server nicht
    for (const url of [basis, `${basis}/:schluessel`]) {
      app.route({ method: ['GET', 'DELETE'], url, handler: async (_req, reply) => reply.code(405).header('allow', 'POST').send({ message: 'Nur POST.' }) });
    }
  }
}
