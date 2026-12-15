import type { Tx } from './db.js';
import type { MailFolge, WiederholHooks, Wiederholung } from './lib/mail.js';
import { activeModules } from './modules.js';

/**
 * Wiederholung mit neuem Link bzw. Nachziehen nach erneutem Senden: das erste zuständige Modul antwortet.
 * Gemeinsam für „Erneut senden“ (routes/mail.ts) und die automatische Wiederholung (Job „core.mail.wiederholen“).
 */
export const MAIL_HOOKS: WiederholHooks = {
  async wiederholen(tx: Tx, w: Wiederholung, wer: string, cc?: string): Promise<string | null> {
    for (const m of activeModules()) {
      const t = await m.mailWiederholen?.(tx, w, wer, cc);
      if (t != null) return t;
    }
    return null;
  },
  async folge(tx: Tx, f: MailFolge): Promise<string[] | null> {
    for (const m of activeModules()) {
      const t = await m.mailFolge?.(tx, f);
      if (t != null) return t;
    }
    return null;
  },
};
