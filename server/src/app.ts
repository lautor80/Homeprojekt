import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { config } from './config.js';
import { sql } from './db.js';
import { registerAuth } from './auth.js';
import { registerKontext } from './kontext.js';
import { apiKeyRoutes } from './routes/apikeys.js';
import { leseRoutenSammeln, mcpRoutes, schluesselVerbergen } from './mcp.js';
import { oauthRoutes } from './oauth.js';
import { BusinessError } from './errors.js';
import { activeModules } from './modules.js';
import { setupRoutes } from './routes/setup.js';
import { authRoutes } from './routes/auth.js';
import { zweiFaktorRoutes } from './routes/zweifaktor.js';
import { weltenwandlerRoutes } from './routes/weltenwandler.js';
import { sicherheitRoutes } from './routes/sicherheit.js';
import { adminRoutes } from './routes/admin.js';
import { auditRoutes } from './routes/audit.js';
import { settingsRoutes } from './routes/settings.js';
import { paperlessMappingRoutes } from './routes/paperless.js';
import { verbindungenRoutes } from './routes/verbindungen.js';
import { mailRoutes } from './routes/mail.js';
import { IM_WARTUNGSMODUS_ERLAUBT, wartung } from './wartung.js';
import { backupRoutes } from './routes/backup.js';
import { kopiaRoutes } from './routes/kopia.js';
import { registerFunktionsNutzung, statistikRoutes } from './routes/statistik.js';
import { sperrRoutes } from './routes/sperren.js';
import { tabellenRoutes } from './routes/tabellen.js';
import { tabellenFlussRoutes } from './routes/tabellen-fluss.js';
import { variantenRoutes } from './routes/varianten.js';
import { funktionenRoutes, registerFunktionen } from './routes/funktionen.js';
import { arbeitsvorratRoutes } from './routes/arbeitsvorrat.js';
import { sucheRoutes } from './routes/suche.js';
import { hilfeRoutes } from './routes/hilfe.js';
import { handbuchRoutes } from './routes/handbuch.js';
import { pushRoutes } from './routes/push.js';
import { jobRoutes } from './routes/jobs.js';
import { kiVerbrauchRoutes } from './routes/kiverbrauch.js';
import { jobsAnlegen } from './jobs.js';
import { laeuft, stoerungMelden } from './lib/hinweise.js';
import { paperlessMelder } from './lib/paperless.js';
import { schalterLaden } from './lib/funktionen.js';
import { GesperrtError } from './sperren.js';
import { F_CSP, perHttps, proxyEinstellung, sicherheitsHeader } from './sicherheit.js';
import { funktionAktiv } from './funktionsschalter.js';
import { registerKompression } from './kompression.js';

export async function buildApp(opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger === false ? false : {
      level: config.logLevel,
      // API-Schlüssel im Pfad (MCP-Endpunkt) nie ins Log schreiben
      serializers: { req: (r) => ({ method: r.method, url: schluesselVerbergen(r.url), host: r.host, remoteAddress: r.ip }) },
    },
    trustProxy: proxyEinstellung(config.trustProxy),
    bodyLimit: 5 * 1024 * 1024,
    // MCP-Endpunkt mit mehreren API-Schlüsseln im Pfad (mcp.ts) – Vorgabe von Fastify wären 100 Zeichen
    routerOptions: { maxParamLength: 1000 },
  });

  await app.register(cookie);

  // gepackte Auslieferung (kompression.ts): vorab gepackte Dateien der Oberfläche, API-Antworten ab 1 KB
  registerKompression(app, { aktiv: config.kompression, webDist: fs.existsSync(config.webDist) ? config.webDist : undefined });

  // Wartungsmodus (Rücksicherung der ganzen Datenbank, server/src/wartung.ts): keine Anfragen an die API außer dem Status
  app.addHook('onRequest', async (req, reply) => {
    if (wartung.grund && !IM_WARTUNGSMODUS_ERLAUBT(req.url)) {
      return reply.code(503).header('retry-after', '60').send({ message: `Wartung: ${wartung.grund} Bitte in einigen Minuten neu laden.`, code: 'WARTUNG' });
    }
  });
  // Sicherheits-Header für jede Antwort (sicherheit.ts): HSTS nur über HTTPS, CSP nur für HTML-Seiten und nur,
  // wenn der Schalter „Content-Security-Policy“ an ist (Administration → Einstellungen → Funktionen)
  app.addHook('onSend', async (req, reply, payload) => {
    const typ = String(reply.getHeader('content-type') ?? '');
    const kopf = sicherheitsHeader({
      https: config.secureCookies === true || perHttps(req), html: typ.startsWith('text/html'),
      csp: config.csp && funktionAktiv(F_CSP), vorhanden: reply.hasHeader('content-security-policy'),
    });
    for (const [name, wert] of Object.entries(kopf)) if (!reply.hasHeader(name)) reply.header(name, wert);
    return payload;
  });
  registerKontext(app);
  registerAuth(app);
  registerFunktionen(app);
  // Nutzungsstatistik je Funktion: erfolgreiche Anfragen mit Recht zählen (statistik.ts)
  registerFunktionsNutzung(app);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      const msg = err.issues.map((i) => `${i.path.join('.') || 'Eingabe'}: ${i.message}`).join('; ');
      return reply.code(400).send({ message: msg });
    }
    if (err instanceof GesperrtError) return reply.code(423).send({ message: err.message, code: 'GESPERRT', inhaber: err.inhaber });
    if (err instanceof BusinessError) return reply.code(err.statusCode).send({ message: err.message });
    const pgCode = (err as { code?: string }).code;
    if (pgCode === 'LK423') return reply.code(423).send({ message: (err as Error).message, code: 'GESPERRT' });
    // fachliche Sperre aus einem Datenbank-Trigger (z. B. abgeschlossene FI-Periode, #3): Meldung des Triggers anzeigen
    if (pgCode === 'FP409') return reply.code(409).send({ message: (err as Error).message });
    if (pgCode === '23505') return reply.code(409).send({ message: 'Eintrag existiert bereits.' });
    if (pgCode === '23503') return reply.code(409).send({ message: 'Eintrag wird noch verwendet.' });
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ message: e.message });
    req.log.error(err);
    return reply.code(500).send({ message: 'Interner Fehler. Details stehen im Server-Log.' });
  });

  app.get('/api/health', async () => {
    await sql`select 1`;
    // aktive Version (Uhrzeit und Kurzkennung des Commits) – zum Prüfen nach einem Update, auch ohne Anmeldung
    return { status: 'ok', version: { zeit: process.env.PORTAL_VERSION_ZEIT || null, sha: (process.env.PORTAL_VERSION_SHA || '').slice(0, 7) || null } };
  });

  await app.register(setupRoutes);
  await app.register(authRoutes);
  await app.register(zweiFaktorRoutes);
  await app.register(weltenwandlerRoutes);
  await app.register(sicherheitRoutes);
  await app.register(settingsRoutes);
  await app.register(paperlessMappingRoutes);
  await app.register(verbindungenRoutes);
  await app.register(mailRoutes);
  await app.register(backupRoutes);
  await app.register(kopiaRoutes);
  await app.register(statistikRoutes);
  await app.register(sperrRoutes);
  await app.register(tabellenRoutes);
  await app.register(tabellenFlussRoutes);
  await app.register(variantenRoutes);
  await app.register(funktionenRoutes);
  await app.register(arbeitsvorratRoutes);
  await app.register(sucheRoutes);
  await app.register(hilfeRoutes);
  await app.register(handbuchRoutes);
  await app.register(pushRoutes);
  await app.register(jobRoutes);
  await app.register(kiVerbrauchRoutes);
  // Arbeitsvorrat (#232, V1): Störungen von Paperless melden – je Zugang (Rechnername) ein Hinweis, der sich nach dem nächsten Erfolg schließt
  paperlessMelder({
    stoerung: (wo, text) => stoerungMelden({
      modul: 'core', quelle: 'PAPERLESS', objekt: wo, bereich: 'Administration', recht: 'core.settings:edit', art: 'Paperless gestört',
      titel: wo, text: text.replace(/\s+/g, ' ').slice(0, 300), pfad: '/admin/schnittstellen',
    }, { warn: (e, t) => app.log.warn(e as Error, t) }),
    laeuft: (wo) => laeuft('core', 'PAPERLESS', wo),
  });
  await app.register(adminRoutes);
  await app.register(auditRoutes);
  await app.register(apiKeyRoutes);

  // MCP-Server je Modul (nur lesend, mcp.ts): GET-Schnittstellen der Module sammeln, dann den Endpunkt anlegen
  const leseRouten = leseRoutenSammeln(app);
  for (const m of activeModules()) {
    if (m.routes) await app.register(async (scope) => m.routes!(scope), { prefix: `/api/m/${m.id}` });
  }
  mcpRoutes(app, activeModules(), leseRouten, config.mcp);
  oauthRoutes(app, config.mcp);

  // Oberfläche ausliefern (gebaute React-App), alle Nicht-API-Pfade -> index.html
  if (fs.existsSync(config.webDist)) {
    // index.html nie aus dem Zwischenspeicher (sonst bliebe nach einem Update die alte Oberfläche, auch nach „Neu laden“);
    // die übrigen Dateien tragen eine Prüfsumme im Namen und dürfen lange gespeichert werden
    const ohneCache = (p: string) => p.endsWith('index.html') || p.endsWith('sw.js');
    await app.register(fastifyStatic, {
      // cacheControl: false – sonst überschreibt die Vorgabe des Plugins („public, max-age=0“) die Kopfzeilen aus setHeaders:
      // die Dateien mit Prüfsumme wurden deshalb bei jedem Aufruf neu angefragt, index.html trug nicht „no-cache“
      root: config.webDist, wildcard: false, cacheControl: false,
      setHeaders: (res, p) => {
        if (ohneCache(p)) res.header('Cache-Control', 'no-cache, must-revalidate');
        else if (p.includes(`${path.sep}assets${path.sep}`)) res.header('Cache-Control', 'public, max-age=31536000, immutable');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ message: 'Nicht gefunden.' });
      // fehlende Datei der Oberfläche (nach einem Update fragt eine noch geöffnete Seite nach Dateien der alten Fassung): 404 statt
      // index.html – sonst bekäme der Browser HTML als Skript und die Seite bliebe weiß, statt einmal neu zu laden (web/src/nachladen.ts)
      if (req.url.split('?')[0].startsWith('/assets/')) return reply.code(404).header('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send('Nicht gefunden.');
      reply.header('Cache-Control', 'no-cache, must-revalidate');
      return reply.sendFile('index.html');
    });
  }

  // Funktionsschalter (#232, F1) schon beim Start laden – automatische Läufe fragen den Stand ab, bevor die erste Anfrage kommt
  await schalterLaden().catch((e) => app.log.warn(e, 'Funktionsschalter beim Start nicht ladbar'));
  // Jobs (Administration → System → Jobs): Zeilen mit Standardplan anlegen – den Planer startet server/src/index.ts
  await jobsAnlegen().catch((e) => app.log.warn(e, 'Jobs beim Start nicht angelegt'));

  return app;
}
