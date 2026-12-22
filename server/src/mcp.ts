/**
 * MCP-Server (Model Context Protocol) – nur lesend (21.12.2026).
 *
 * Damit kann ein KI-Assistent (z. B. Claude) die Daten des Portals abfragen, auch während eines Gesprächs.
 *  - je Modul:      POST /api/m/<modul>/mcp            – ein API-Schlüssel dieses Moduls
 *  - ganzes Portal: POST /api/mcp                       – ein oder mehrere API-Schlüssel (je Modul einer), durch Komma getrennt;
 *                   die Werkzeuge haben dann den Parameter „modul“. So reicht EIN Konnektor in Claude für Euroflex und TC Oberthal.
 * Anmeldung: Authorization: Bearer <schlüssel>[,<schlüssel>…] oder – für Clients ohne eigene Kopfzeilen – Schlüssel im Pfad
 * (…/mcp/<schlüssel>[,<schlüssel>…]); im Server-Log wird er unkenntlich gemacht. Protokoll: Streamable HTTP, zustandslos, JSON.
 *
 * Nur lesend, auf drei Ebenen:
 *  1. Werkzeuge: kein schreibendes Werkzeug. „lesen“ ruft ausschließlich GET-Schnittstellen der Module auf.
 *  2. Rechte: Jeder Aufruf läuft mit den Rechten des Schlüssels durch die normale Berechtigungsprüfung.
 *  3. Protokoll: Jeder Werkzeugaufruf steht in core.mcp_protokoll (Modul, Schlüssel, Werkzeug, Pfad, Parameter, Ergebnis, Dauer) –
 *     anzuzeigen unter Administration → Schnittstellen → Claude-Zugriff (GET /api/mcp-protokoll) – und im Server-Log („MCP-Aufruf“).
 * Notschalter: MCP=false in der Stack-Datei schaltet alle Endpunkte ab (404).
 *
 * Beschreibung: docs/portal/mcp-server.md
 */
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from 'fastify';
import { hasPermission } from './permissions.js';
import { requireAuth } from './auth.js';
import { ACCESS_PRAEFIX, basisUrl, oauthBenutzer, oauthErlaubt, oauthModule, type Rechte } from './oauth.js';
import { sql } from './db.js';
import type { ServerModule } from './module.js';

const SCHLUESSEL = 'pk_[a-z0-9_]+?_[A-Za-z0-9_-]{32,}';
/** Schlüssel im Pfad des Modul-Endpunkts (für Clients, die keine Kopfzeile setzen können) */
export const MCP_SCHLUESSEL_PFAD = new RegExp(`^/api/m/([a-z0-9_]+)/mcp/(${SCHLUESSEL})$`);
/** gemeinsamer Endpunkt: prüft seine Schlüssel selbst (über GET /api/key), darum ohne Sitzung und CSRF-Header */
export const MCP_PORTAL_PFAD = /^\/api\/mcp(\/[^/?]*)?$/;
/** macht API-Schlüssel in URLs für das Log unkenntlich */
export const schluesselVerbergen = (url: string) => url.replace(new RegExp(SCHLUESSEL, 'g'), 'pk_***');

const PROTOKOLL = '2025-06-18';
const MAX_ZEICHEN = 60_000;

/** Schnittstelle eines Moduls – gesammelt beim Registrieren der Routen (GET = lesend, sonst schreibend) */
export interface LeseRoute { pfad: string; recht: string | null; bereich: string; muster: RegExp; methode: string }
const SCHREIBEND = ['POST', 'PUT', 'PATCH', 'DELETE'];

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
    const methoden = (Array.isArray(r.method) ? r.method : [r.method]).filter((x) => x === 'GET' || SCHREIBEND.includes(x));
    if (!methoden.length) return;
    const m = /^\/api\/m\/([a-z0-9_]+)(\/.*)$/.exec(r.url);
    if (!m || /\/webhook\//.test(m[2]) || /\/mcp(\/|$)/.test(m[2])) return;
    const rel = m[2];
    const muster = new RegExp('^' + rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:[A-Za-z0-9_]+/g, '[^/]+') + '$');
    const liste = je.get(m[1]) ?? [];
    for (const methode of methoden) {
      if (!liste.some((x) => x.pfad === rel && x.methode === methode)) liste.push({ pfad: rel, recht: rechtDerRoute(r), bereich: rel.split('/')[1] || '', muster, methode });
    }
    je.set(m[1], liste);
  });
  return je;
}

// ---------------------------------------------------------------------------
// Auswerten von Listen im Server (filter, felder, gruppieren, anzahl, grenze)
// Damit muss Claude lange Listen nicht ganz lesen – z. B. „Wie viele Aufträge sind offen?“ über alle Jahre.
// ---------------------------------------------------------------------------
const WERT = { type: ['string', 'number', 'boolean', 'null'] };
export const AUSWERTEN_PARAMETER = {
  filter: {
    type: 'object',
    description: 'nur bei Listen: Einträge, deren Feld passt. Wert oder Liste von Werten (eins davon); null = leer; "!Wert" = ungleich; '
      + '"~Text" = enthält (ohne Groß/klein); verschachtelte Felder mit Punkt, z. B. {"status": "Offen", "abrechnung.status": "!bezahlt"}',
    additionalProperties: { anyOf: [WERT, { type: 'array', items: WERT }] },
  },
  felder: { type: 'array', items: { type: 'string' }, description: 'nur diese Felder je Eintrag zurückgeben, z. B. ["auftragsnr", "kunde", "vk"]' },
  gruppieren: { type: 'string', description: 'Feld, nach dem gezählt wird, z. B. "status" – liefert Anzahl (und Summe) je Wert' },
  summe: { type: 'array', items: { type: 'string' }, description: 'Zahlenfelder, die summiert werden (gesamt und je Gruppe), z. B. ["vk"]' },
  anzahl: { type: 'boolean', description: 'true: nur Anzahl (und Gruppen/Summen), keine Einträge' },
  grenze: { type: 'integer', minimum: 1, description: 'höchstens so viele Einträge zurückgeben' },
};
const AUSWERTEN_SCHLUESSEL = ['filter', 'felder', 'gruppieren', 'summe', 'anzahl', 'grenze'] as const;

/** Feld eines Eintrags, auch verschachtelt („abrechnung.status“) */
function feldWert(e: unknown, feld: string): unknown {
  let w: unknown = e;
  for (const teil of feld.split('.')) {
    if (w === null || typeof w !== 'object') return undefined;
    w = (w as Record<string, unknown>)[teil];
  }
  return w;
}
const leer = (w: unknown) => w === null || w === undefined || w === '';
const gleich = (w: unknown, soll: unknown) => (soll === null ? leer(w) : String(w ?? '').toLowerCase() === String(soll).toLowerCase());
function passt(w: unknown, soll: unknown): boolean {
  if (Array.isArray(soll)) return soll.some((s) => passt(w, s));
  if (typeof soll === 'string' && soll.startsWith('!')) return !passt(w, soll.slice(1) === '' ? null : soll.slice(1));
  if (typeof soll === 'string' && soll.startsWith('~')) return String(w ?? '').toLowerCase().includes(soll.slice(1).toLowerCase());
  return gleich(w, soll);
}
const zahl = (w: unknown) => { const n = typeof w === 'number' ? w : Number(w); return Number.isFinite(n) ? n : 0; };
const runden = (n: number) => Math.round(n * 100) / 100;

/** wertet eine JSON-Antwort aus; ohne Auswerte-Angaben bleibt sie unverändert */
export function auswerten(daten: unknown, a: Record<string, unknown>): { ergebnis: unknown } | { fehler: string } {
  if (!AUSWERTEN_SCHLUESSEL.some((k) => a[k] !== undefined && a[k] !== null)) return { ergebnis: daten };
  if (!Array.isArray(daten)) return { fehler: 'filter, felder, gruppieren, summe, anzahl und grenze gehen nur bei Abfragen, die eine Liste liefern.' };
  const filter = (a.filter && typeof a.filter === 'object' ? a.filter : {}) as Record<string, unknown>;
  const treffer = daten.filter((e) => Object.entries(filter).every(([f, soll]) => passt(feldWert(e, f), soll)));
  const summen = Array.isArray(a.summe) ? a.summe.map(String) : [];
  const summiere = (liste: unknown[]) => Object.fromEntries(summen.map((f) => [f, runden(liste.reduce<number>((s, e) => s + zahl(feldWert(e, f)), 0))]));
  const kopf: Record<string, unknown> = { anzahl: treffer.length, ...(daten.length !== treffer.length ? { von: daten.length } : {}) };
  if (summen.length) kopf.summe = summiere(treffer);
  if (a.gruppieren) {
    const g = new Map<string, unknown[]>();
    for (const e of treffer) {
      const w = feldWert(e, String(a.gruppieren));
      const k = leer(w) ? '(leer)' : typeof w === 'object' ? JSON.stringify(w) : String(w);
      g.set(k, [...(g.get(k) ?? []), e]);
    }
    kopf.gruppen = [...g].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]))
      .map(([wert, l]) => ({ wert, anzahl: l.length, ...(summen.length ? { summe: summiere(l) } : {}) }));
  }
  if (a.anzahl === true) return { ergebnis: kopf };
  const felder = Array.isArray(a.felder) ? a.felder.map(String) : null;
  const grenze = Number(a.grenze) > 0 ? Math.floor(Number(a.grenze)) : null;
  const eintraege = (grenze ? treffer.slice(0, grenze) : treffer)
    .map((e) => (felder ? Object.fromEntries(felder.map((f) => [f, feldWert(e, f) ?? null])) : e));
  return { ergebnis: { ...kopf, ...(grenze && treffer.length > grenze ? { gezeigt: grenze } : {}), eintraege } };
}

/** ein Modul, auf das der Aufrufer Zugriff hat (oauth: Freigabe je Funktion beim Claude-Zugriff über OAuth) */
interface Zugang { modul: ServerModule; schluessel: string; name: string; rechte: Set<string>; oauth?: Rechte }

/** darf der Zugang überhaupt schreiben? Nur über OAuth mit mindestens einer Freigabe außer „Anzeigen“ */
const kannSchreiben = (z: Zugang) => !!z.oauth && Object.values(z.oauth).some((a) => a.some((x) => x !== 'anzeigen'));
const schreibend = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

const nurLesen = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

function werkzeuge(zugaenge: Zugang[]) {
  const mehrere = zugaenge.length > 1;
  const modulParam = mehrere
    ? { modul: { type: 'string', enum: zugaenge.map((z) => z.modul.id), description: `Modul: ${zugaenge.map((z) => `${z.modul.id} = ${z.modul.name}`).join(', ')}` } }
    : {};
  const pflicht = mehrere ? ['modul'] : [];
  const mitHandbuch = zugaenge.filter((z) => handbuchOrdner(z.modul));
  const schreiber = zugaenge.filter(kannSchreiben);
  return [
    {
      name: 'uebersicht', title: 'Übersicht der Bereiche',
      description: 'Listet die Bereiche (z. B. auftraege, kontakte, mitglieder) mit der Zahl der lesbaren Abfragen. '
        + `Erster Schritt, um sich zurechtzufinden.${mehrere ? ' Ohne modul: alle Module.' : ''}`,
      inputSchema: { type: 'object', properties: { ...modulParam }, additionalProperties: false },
      annotations: nurLesen,
    },
    {
      name: 'abfragen_suchen', title: 'Abfragen suchen',
      description: 'Sucht lesbare Abfragen (GET-Pfade) nach Stichwort und/oder Bereich. Liefert Pfad mit Pfadparametern (:name) und das nötige Recht.',
      inputSchema: {
        type: 'object',
        properties: {
          ...modulParam,
          stichwort: { type: 'string', description: 'Teil des Pfades, z. B. "auftrag", "offen", "rechnung"' },
          bereich: { type: 'string', description: 'erster Pfadteil aus der Übersicht, z. B. "auftraege"' },
        },
        required: pflicht, additionalProperties: false,
      },
      annotations: nurLesen,
    },
    {
      name: 'lesen', title: 'Daten lesen',
      description: 'Führt eine lesende Abfrage (GET) aus und gibt das Ergebnis als JSON zurück. pfad relativ zum Modul, Pfadparameter '
        + 'schon eingesetzt (z. B. "/auftraege/2026_0015"); weitere Angaben als parameter (Query-String). Ändert nie Daten. '
        + 'Bei Listen wertet der Server selbst aus: filter, felder, gruppieren, anzahl, grenze – z. B. offene Euroflex-Aufträge zählen: '
        + 'pfad "/auftraege", parameter {"jahr": "ALL"}, filter {"status": "Offen"}, anzahl true.',
      inputSchema: {
        type: 'object',
        properties: {
          ...modulParam,
          pfad: { type: 'string', description: 'z. B. "/auftraege" oder "/auftraege/2026_0015"' },
          parameter: { type: 'object', description: 'Query-Parameter, z. B. {"jahr": "2026"}', additionalProperties: { type: ['string', 'number', 'boolean'] } },
          ...AUSWERTEN_PARAMETER,
        },
        required: [...pflicht, 'pfad'], additionalProperties: false,
      },
      annotations: nurLesen,
    },
    ...(mitHandbuch.length ? [{
      name: 'handbuch', title: 'Anwenderhandbuch',
      description: `Anwenderhandbuch (${mitHandbuch.map((z) => z.modul.name).join(', ')}): ohne Angabe die Kapitelliste, mit suche die Kapitel, `
        + 'in denen der Begriff vorkommt, mit kapitel dessen Text (Markdown). Erklärt, was die Apps fachlich tun.',
      inputSchema: {
        type: 'object',
        properties: { ...(mehrere ? { modul: { type: 'string', enum: mitHandbuch.map((z) => z.modul.id) } } : {}), kapitel: { type: 'string' }, suche: { type: 'string' } },
        additionalProperties: false,
      },
      annotations: nurLesen,
    }] : []),
    ...(schreiber.length ? [{
      name: 'aenderungen_suchen', title: 'Ändernde Aufrufe suchen',
      description: 'Sucht die Aufrufe, mit denen du Daten anlegen (POST), ändern (PUT/PATCH) oder löschen (DELETE) darfst – nur die, die der '
        + 'Benutzer für dich freigegeben hat. Liefert Methode, Pfad und Recht. Das Format der Daten steht meist im Handbuch oder ergibt sich aus „lesen“.',
      inputSchema: {
        type: 'object',
        properties: { ...modulParam, stichwort: { type: 'string', description: 'Teil des Pfades' }, bereich: { type: 'string' } },
        required: pflicht, additionalProperties: false,
      },
      annotations: nurLesen,
    }, {
      name: 'schreiben', title: 'Daten anlegen, ändern oder löschen',
      description: 'Führt einen ändernden Aufruf aus (methode POST, PUT, PATCH oder DELETE, pfad mit eingesetzten Pfadparametern, daten als JSON). '
        + 'Läuft mit den Rechten des Benutzers, eingeschränkt auf seine Freigabe; jede Änderung steht in den Änderungsbelegen als „über Claude“. '
        + 'Vor dem Ausführen dem Benutzer sagen, was geändert wird. Zahlungen kannst du nur vorbereiten – freigeben muss immer ein Mensch.',
      inputSchema: {
        type: 'object',
        properties: {
          ...modulParam,
          methode: { type: 'string', enum: SCHREIBEND },
          pfad: { type: 'string', description: 'z. B. "/zahlungslauf/laeufe"' },
          daten: { type: 'object', description: 'JSON-Inhalt der Anfrage', additionalProperties: true },
        },
        required: [...pflicht, 'methode', 'pfad'], additionalProperties: false,
      },
      annotations: schreibend,
    }] : []),
  ];
}

function handbuchOrdner(m: ServerModule): string | null {
  const d = m.anwenderhandbuch?.verzeichnis;
  return d && fs.existsSync(d) ? d : null;
}

type RpcAnfrage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
type Ergebnis = { content: { type: 'text'; text: string }[]; isError?: boolean };
const text = (t: string, fehler = false): Ergebnis => ({ content: [{ type: 'text', text: t }], ...(fehler ? { isError: true } : {}) });
const kuerzen = (t: string) => (t.length > MAX_ZEICHEN
  ? `${t.slice(0, MAX_ZEICHEN)}\n… (gekürzt, ${t.length} Zeichen insgesamt – bitte mit Parametern eingrenzen)` : t);

/** Schlüssel aus Kopfzeile oder Pfad: mehrere durch Komma (oder Plus) getrennt */
function schluesselLesen(req: FastifyRequest): string[] {
  const roh = (req.params as { schluessel?: string }).schluessel ?? /^bearer\s+(\S+)/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
  return [...new Set(decodeURIComponent(roh).split(/[,+\s]+/).filter(Boolean))].slice(0, 10);
}

export function mcpRoutes(app: FastifyInstance, module: ServerModule[], routen: Map<string, LeseRoute[]>, aktiv: boolean) {
  const nachId = new Map(module.map((m) => [m.id, m]));

  const erlaubteRouten = (z: Zugang) => (routen.get(z.modul.id) ?? [])
    .filter((r) => r.methode === 'GET' && (!r.recht || hasPermission(z.rechte, r.recht)) && (!z.oauth || !oauthErlaubt(z.oauth, 'GET', r.recht ?? undefined)));
  const schreibRouten = (z: Zugang) => (!z.oauth ? [] : (routen.get(z.modul.id) ?? [])
    .filter((r) => r.methode !== 'GET' && !!r.recht && hasPermission(z.rechte, r.recht) && !oauthErlaubt(z.oauth!, r.methode, r.recht)));

  async function werkzeug(req: FastifyRequest, zugaenge: Zugang[], name: string, a: Record<string, unknown>): Promise<Ergebnis> {
    const gewaehlt = a.modul ? zugaenge.filter((z) => z.modul.id === String(a.modul)) : zugaenge.length === 1 ? zugaenge : null;
    if (a.modul && !gewaehlt?.length) return text(`Kein Zugriff auf Modul „${String(a.modul)}“.`, true);

    if (name === 'uebersicht') {
      const teile = (gewaehlt ?? zugaenge).map((z) => {
        const zaehl = new Map<string, number>();
        for (const r of erlaubteRouten(z)) zaehl.set(r.bereich, (zaehl.get(r.bereich) ?? 0) + 1);
        const zeilen = [...zaehl].sort((x, y) => x[0].localeCompare(y[0])).map(([b, n]) => `- ${b || '(Wurzel)'}: ${n}`);
        return `Modul ${z.modul.id} – ${z.modul.name}:\n${zeilen.length ? zeilen.join('\n') : '(keine Leserechte – im Portal unter API-Schlüssel Anzeigerechte vergeben)'}`;
      });
      return text(teile.join('\n\n'));
    }
    if (!gewaehlt) return text('Bitte „modul“ angeben.', true);
    const z = gewaehlt[0];

    if (name === 'abfragen_suchen') {
      const s = String(a.stichwort ?? '').toLowerCase();
      const b = String(a.bereich ?? '').toLowerCase();
      const treffer = erlaubteRouten(z).filter((r) => (!s || r.pfad.toLowerCase().includes(s)) && (!b || r.bereich.toLowerCase() === b));
      return text(treffer.length ? kuerzen(treffer.map((r) => `${r.pfad}${r.recht ? `   [${r.recht}]` : ''}`).join('\n')) : 'Keine passende Abfrage gefunden.');
    }
    if (name === 'lesen') {
      const roh = String(a.pfad ?? '').trim().replace(/^\/api\/m\/[a-z0-9_]+/, '').replace(/\?.*$/, '');
      const rel = roh.startsWith('/') ? roh : `/${roh}`;
      if (/\.\.|\/\/|%2e|%2f/i.test(rel)) return text('Ungültiger Pfad.', true);
      if (!(routen.get(z.modul.id) ?? []).some((r) => r.methode === 'GET' && r.muster.test(rel))) {
        return text(`Keine lesende Abfrage für „${rel}“. Mit „abfragen_suchen“ nachsehen.`, true);
      }
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries((a.parameter ?? {}) as Record<string, unknown>)) if (v !== undefined && v !== null) qs.set(k, String(v));
      const res = await app.inject({
        method: 'GET', url: `/api/m/${z.modul.id}${rel}${qs.size ? `?${qs}` : ''}`, remoteAddress: req.ip,
        headers: { authorization: `Bearer ${z.schluessel}`, 'user-agent': 'portal-mcp' },
      });
      const typ = String(res.headers['content-type'] ?? '');
      if (res.statusCode >= 400) {
        let meldung = res.body;
        try { meldung = JSON.parse(res.body).message ?? res.body; } catch { /* Text bleibt */ }
        return text(`Fehler ${res.statusCode}: ${meldung}`, true);
      }
      if (typ.includes('json')) {
        let daten: unknown;
        try { daten = JSON.parse(res.body); } catch { return text(kuerzen(res.body)); }
        const aw = auswerten(daten, a);
        if ('fehler' in aw) return text(aw.fehler, true);
        const t = JSON.stringify(aw.ergebnis, null, 1);
        return text(Array.isArray(daten) && t.length > MAX_ZEICHEN
          ? `${kuerzen(t)}\nHinweis: Liste mit ${Array.isArray(aw.ergebnis) ? aw.ergebnis.length : '?'} Einträgen – mit filter, felder, anzahl oder gruppieren eingrenzen.`
          : kuerzen(t));
      }
      if (typ.startsWith('text/') || typ.includes('csv')) return text(kuerzen(res.body));
      return text(`Datei (${typ || 'unbekannter Typ'}, ${res.rawPayload.length} Bytes) – Inhalt wird nicht übertragen.`);
    }
    if (name === 'aenderungen_suchen') {
      const s = String(a.stichwort ?? '').toLowerCase();
      const b = String(a.bereich ?? '').toLowerCase();
      const treffer = schreibRouten(z).filter((r) => (!s || r.pfad.toLowerCase().includes(s)) && (!b || r.bereich.toLowerCase() === b));
      return text(treffer.length ? kuerzen(treffer.map((r) => `${r.methode} ${r.pfad}   [${r.recht}]`).join('\n'))
        : 'Keine ändernden Aufrufe freigegeben bzw. gefunden. Der Benutzer kann die Freigabe in Claude neu verbinden und dabei erweitern.');
    }
    if (name === 'schreiben') {
      if (!z.oauth) return text('Schreiben ist nur über den Claude-Zugriff (OAuth) möglich, nicht mit API-Schlüsseln.', true);
      const methode = String(a.methode ?? '').toUpperCase();
      if (!SCHREIBEND.includes(methode)) return text('methode muss POST, PUT, PATCH oder DELETE sein.', true);
      const roh = String(a.pfad ?? '').trim().replace(/^\/api\/m\/[a-z0-9_]+/, '').replace(/\?.*$/, '');
      const rel = roh.startsWith('/') ? roh : `/${roh}`;
      if (/\.\.|\/\/|%2e|%2f/i.test(rel)) return text('Ungültiger Pfad.', true);
      const route = (routen.get(z.modul.id) ?? []).find((r) => r.methode === methode && r.muster.test(rel));
      if (!route) return text(`Kein ändernder Aufruf ${methode} ${rel}. Mit „aenderungen_suchen“ nachsehen.`, true);
      const res = await app.inject({
        method: methode as 'POST', url: `/api/m/${z.modul.id}${rel}`, remoteAddress: req.ip,
        headers: { authorization: `Bearer ${z.schluessel}`, 'user-agent': 'portal-mcp', ...(a.daten !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(a.daten !== undefined ? { payload: JSON.stringify(a.daten) } : {}),
      });
      let inhalt = res.body;
      try { inhalt = JSON.stringify(JSON.parse(res.body), null, 1); } catch { /* Text bleibt */ }
      if (res.statusCode >= 400) {
        let meldung = res.body;
        try { meldung = JSON.parse(res.body).message ?? res.body; } catch { /* Text bleibt */ }
        return text(`Fehler ${res.statusCode}: ${meldung}`, true);
      }
      return text(kuerzen(inhalt || `OK (${res.statusCode})`));
    }
    if (name === 'handbuch') {
      const dir = handbuchOrdner(z.modul);
      if (!dir) return text(`Modul „${z.modul.id}“ hat kein Anwenderhandbuch.`, true);
      const kap = fs.readdirSync(dir).filter((d) => d.endsWith('.md')).sort().map((d) => {
        const inhalt = fs.readFileSync(path.join(dir, d), 'utf8');
        return { kapitel: d.replace(/\.md$/, ''), titel: /^#\s+(.+)$/m.exec(inhalt)?.[1]?.trim() ?? d, inhalt };
      });
      if (a.kapitel) {
        const k = kap.find((x) => x.kapitel === String(a.kapitel));
        return k ? text(kuerzen(k.inhalt)) : text(`Kapitel „${String(a.kapitel)}“ gibt es nicht.`, true);
      }
      const s = String(a.suche ?? '').toLowerCase();
      const liste = s ? kap.filter((k) => k.inhalt.toLowerCase().includes(s)) : kap;
      return text(liste.length ? liste.map((k) => `${k.kapitel}: ${k.titel}`).join('\n') : 'Kein Kapitel gefunden.');
    }
    return text(`Unbekanntes Werkzeug „${name}“.`, true);
  }

  async function rpc(req: FastifyRequest, reply: FastifyReply, zugaenge: Zugang[]) {
    const titel = zugaenge.map((z) => z.modul.name).join(' + ');
    const mitSchreiben = zugaenge.some(kannSchreiben);
    const ausfuehren = async (methode: string, p: Record<string, unknown>) => {
      switch (methode) {
        case 'initialize':
          return {
            protocolVersion: typeof p.protocolVersion === 'string' ? p.protocolVersion : PROTOKOLL,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: zugaenge.length > 1 ? 'portal' : `portal-${zugaenge[0].modul.id}`, title: `${titel}${mitSchreiben ? '' : ' (nur lesend)'}`, version: '0.3.0' },
            instructions: `${mitSchreiben ? 'Zugriff' : 'Lesender Zugriff'} auf das Portal: ${titel}. Vorgehen: „uebersicht“ → „abfragen_suchen“ → „lesen“.`
              + ' Fachliche Bedeutung der Apps steht – wo vorhanden – im „handbuch“.'
              + (mitSchreiben ? ' Ändern nur, was der Benutzer freigegeben hat: „aenderungen_suchen“ → „schreiben“. Vor jeder Änderung kurz sagen, was passiert.'
                + ' Zahlungen gibt immer ein Mensch frei.' : ' Es gibt keine schreibenden Werkzeuge.'),
          };
        case 'ping': return {};
        case 'tools/list': return { tools: werkzeuge(zugaenge) };
        case 'tools/call': {
          const name = String(p.name ?? '');
          const args = (p.arguments ?? {}) as Record<string, unknown>;
          const start = Date.now();
          const e = await werkzeug(req, zugaenge, name, args);
          void protokollieren(req, zugaenge, name, args, e, Date.now() - start);
          req.log.info({ mcp: { modul: args.modul ?? zugaenge[0].modul.id, schluessel: zugaenge.map((z) => z.name).join(','), werkzeug: name, pfad: args.pfad ?? null, fehler: !!e.isError } }, 'MCP-Aufruf');
          return e;
        }
        default: throw Object.assign(new Error(`Methode „${methode}“ wird nicht unterstützt.`), { code: -32601 });
      }
    };
    const einzeln = async (a: RpcAnfrage) => {
      const id = a?.id ?? null;
      if (!a || typeof a.method !== 'string') return { jsonrpc: '2.0', id, error: { code: -32600, message: 'Ungültige Anfrage' } };
      if (a.id === undefined) return null; // Benachrichtigung (z. B. notifications/initialized): keine Antwort
      try {
        return { jsonrpc: '2.0', id, result: await ausfuehren(a.method, a.params ?? {}) };
      } catch (e) {
        return { jsonrpc: '2.0', id, error: { code: (e as { code?: number }).code ?? -32603, message: (e as Error).message } };
      }
    };
    const body = req.body as RpcAnfrage | RpcAnfrage[] | undefined;
    const antworten = (Array.isArray(body) ? await Promise.all(body.map(einzeln)) : [await einzeln(body ?? {})]).filter(Boolean);
    if (!antworten.length) return reply.code(202).send();
    return reply.header('content-type', 'application/json').send(Array.isArray(body) ? antworten : antworten[0]);
  }

  /** Werkzeugaufruf in core.mcp_protokoll – ein Fehler beim Schreiben darf den Aufruf nicht scheitern lassen (nur Log) */
  async function protokollieren(req: FastifyRequest, zugaenge: Zugang[], werkzeugName: string, args: Record<string, unknown>, e: Ergebnis, dauer: number) {
    try {
      const modul = args.modul ? String(args.modul) : zugaenge.length === 1 ? zugaenge[0].modul.id : null;
      const parameter = { ...args };
      delete parameter.modul;
      delete parameter.pfad;
      const meldung = e.isError ? String(e.content?.[0]?.text ?? '').slice(0, 500) : null;
      await sql`insert into core.mcp_protokoll (modul, zugriff, werkzeug, pfad, parameter, ergebnis, meldung, dauer_ms, ip)
                values (${modul}, ${zugaenge.map((z) => z.name).join(', ')}, ${werkzeugName.slice(0, 100)}, ${args.pfad ? String(args.pfad).slice(0, 500) : null},
                        ${Object.keys(parameter).length ? sql.json(parameter as never) : null}, ${e.isError ? 'FEHLER' : 'OK'}, ${meldung}, ${dauer}, ${req.ip ?? null})`;
      // Aufbewahrung 12 Monate: gelegentlich aufräumen (etwa jeder 200. Aufruf)
      if (Math.random() < 0.005) await sql`delete from core.mcp_protokoll where zeit < now() - interval '12 months'`;
    } catch (x) {
      req.log.warn({ err: x }, 'MCP-Protokoll nicht geschrieben');
    }
  }

  // Protokoll ansehen (Recht wie die API-Schlüssel): neueste zuerst, Filter Werkzeug/Ergebnis/Zeitraum, höchstens 500 Zeilen
  app.get('/api/mcp-protokoll', { preHandler: requireAuth('core.apikeys:display') }, async (req) => {
    const q = req.query as { von?: string; bis?: string; werkzeug?: string; ergebnis?: string; limit?: string };
    const datum = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
    const von = datum(q.von);
    const bis = datum(q.bis);
    const limit = Math.min(Math.max(Number(q.limit) || 200, 1), 500);
    const zeilen = await sql`select id, zeit, modul, zugriff, werkzeug, pfad, parameter, ergebnis, meldung, dauer_ms, ip from core.mcp_protokoll
      where (${von}::date is null or zeit >= ${von}::date)
        and (${bis}::date is null or zeit < ${bis}::date + 1)
        and (${q.werkzeug ?? null}::text is null or werkzeug = ${q.werkzeug ?? null})
        and (${q.ergebnis ?? null}::text is null or ergebnis = ${q.ergebnis ?? null})
      order by zeit desc, id desc limit ${limit}`;
    return { zeilen, aktiv };
  });

  const aus = async (_req: FastifyRequest, reply: FastifyReply) => reply.code(404).send({ message: 'MCP-Server ist abgeschaltet (MCP=false).' });
  const nurPost = async (_req: FastifyRequest, reply: FastifyReply) => reply.code(405).header('allow', 'POST').send({ message: 'Nur POST.' });

  // je Modul: Anmeldung über den normalen Schlüssel-Weg (auth.ts)
  for (const m of module) {
    const basis = `/api/m/${m.id}/mcp`;
    const handler = async (req: FastifyRequest, reply: FastifyReply) => {
      if (!aktiv) return aus(req, reply);
      const k = req.user?.apiKey;
      if (!k || k.module !== m.id) {
        return reply.code(401).header('www-authenticate', 'Bearer').send({ message: `MCP nur mit einem API-Schlüssel des Moduls „${m.id}“.` });
      }
      return rpc(req, reply, [{ modul: m, schluessel: schluesselLesen(req)[0], name: k.name, rechte: req.user!.permissions }]);
    };
    app.post(basis, handler);
    app.post(`${basis}/:schluessel`, handler);
    for (const url of [basis, `${basis}/:schluessel`]) app.route({ method: ['GET', 'DELETE'], url, handler: nurPost });
  }

  // ganzes Portal: jeden Schlüssel über GET /api/key prüfen (zählt Fehlversuche je IP wie jeder andere Aufruf)
  /** ohne Anmeldung: Claude findet über resource_metadata die OAuth-Anmeldung (oauth.ts) */
  const anmelden = (req: FastifyRequest, reply: FastifyReply, meldung: string) => reply.code(401)
    .header('www-authenticate', `Bearer resource_metadata="${basisUrl(req)}/.well-known/oauth-protected-resource"`).send({ message: meldung });

  const portal = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!aktiv) return aus(req, reply);
    const schluessel = schluesselLesen(req);
    // Claude-Zugriff über OAuth: ein Zugriffstoken, Module nach den Rechten des Benutzers und seiner Freigabe
    if (schluessel[0]?.startsWith(ACCESS_PRAEFIX)) {
      const u = await oauthBenutzer(schluessel[0], req.ip);
      if (!u?.oauth) return reply.code(401).header('www-authenticate', 'Bearer error="invalid_token"').send({ message: 'Zugriffstoken ungültig, abgelaufen oder entzogen.' });
      const zugaenge: Zugang[] = (await oauthModule(u)).map((m) => ({
        modul: m, schluessel: schluessel[0], name: `${u.oauth!.client} für ${u.username}`,
        rechte: new Set([...u.permissions].filter((p) => p.startsWith(`${m.id}.`))), oauth: u.oauth!.rechte,
      }));
      if (!zugaenge.length) return reply.code(403).send({ message: 'Für keine Funktion freigegeben. Bitte in Claude neu verbinden und Funktionen freigeben.' });
      return rpc(req, reply, zugaenge);
    }
    const zugaenge: Zugang[] = [];
    for (const s of schluessel) {
      const r = await app.inject({ method: 'GET', url: '/api/key', remoteAddress: req.ip, headers: { authorization: `Bearer ${s}` } });
      if (r.statusCode === 429) return reply.code(429).send(JSON.parse(r.body));
      if (r.statusCode !== 200) return reply.code(401).header('www-authenticate', 'Bearer').send({ message: 'Ungültiger, gesperrter oder abgelaufener API-Schlüssel.' });
      const k = JSON.parse(r.body) as { module: string; name: string; permissions: string[] };
      const m = nachId.get(k.module);
      if (!m || zugaenge.some((z) => z.modul.id === m.id)) continue; // Basis-Schlüssel oder zweiter Schlüssel desselben Moduls
      zugaenge.push({ modul: m, schluessel: s, name: k.name, rechte: new Set(k.permissions.filter((p) => p.startsWith(`${m.id}.`))) });
    }
    if (!zugaenge.length) {
      return anmelden(req, reply, 'MCP: bitte über OAuth anmelden oder einen oder mehrere API-Schlüssel der Module mitgeben (durch Komma getrennt).');
    }
    return rpc(req, reply, zugaenge);
  };
  app.post('/api/mcp', portal);
  app.post('/api/mcp/:schluessel', portal);
  for (const url of ['/api/mcp', '/api/mcp/:schluessel']) app.route({ method: ['GET', 'DELETE'], url, handler: nurPost });
}
