import { allesVerschluesseln } from './geheimnis.js';
import { buildApp } from './app.js';
import { config } from './config.js';
import { migrate } from './migrate.js';
import { activeModuleIds, activeModules } from './modules.js';
import { sql } from './db.js';
import { jobsBeenden, planerStarten } from './jobs.js';
import { abbruchBeimStart } from './backup-export.js';
import { kopiaAbbruchBeimStart } from './kopia-sicherung.js';

async function waitForDb(retries = 30) {
  for (let i = 1; i <= retries; i++) {
    try {
      await sql`select 1`;
      return;
    } catch (e) {
      if (i === retries) throw e;
      console.log(`Warte auf Datenbank (${i}/${retries}) ...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function main() {
  await waitForDb();
  await migrate(activeModules(), (m) => console.log(m));
  // Zugangsdaten verschlüsseln, die noch im Klartext stehen (geheimnis.ts – nur mit PORTAL_SCHLUESSEL)
  const umgestellt = await allesVerschluesseln().catch((e) => { console.error('Zugangsdaten verschlüsseln:', e); return 0; });
  if (umgestellt) console.log(`Zugangsdaten verschlüsselt: ${umgestellt}`);
  const app = await buildApp();
  // ein Nextcloud-Export, der beim letzten Neustart mitten im Lauf war, bliebe ohne eingeplanten Job für immer auf „läuft …“
  if (await abbruchBeimStart().catch(() => false)) app.log.warn('Nextcloud-Export: abgebrochenen Lauf vermerkt (Job nicht eingeplant).');
  if (await kopiaAbbruchBeimStart().catch(() => 0)) app.log.warn('Sicherung (Kopia): abgebrochenen Lauf vermerkt.');
  await app.listen({ port: config.port, host: config.host });
  // Jobs nach Plan (Administration → System → Jobs), u. a. der tägliche Nextcloud-Export
  planerStarten(app.log);
  app.log.info(`Aktive Module: ${activeModuleIds().join(', ') || '(keine)'} (PORTAL_MODULES=${config.modules.join(',')})`);

  const stop = async () => {
    await jobsBeenden();
    await app.close();
    await sql.end({ timeout: 5 });
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
