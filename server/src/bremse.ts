import { config } from './config.js';
import { BusinessError } from './errors.js';
import { proxyOhneVertrauen, Zaehler, type ProxyVertrauen } from './sicherheit.js';

/**
 * Bremse für öffentliche Aufrufe ohne Anmeldung (Formulare, persönliche Links): höchstens `max` Aufrufe je Verbindung
 * und Zweck im Zeitfenster, sonst 429 mit verständlicher Meldung.
 *
 * Eine Stelle statt eigener Zähler je App (Prüfung 08.12.2026): Der Speicher ist gedeckelt (`Zaehler`), und hinter einem
 * Reverse Proxy ohne TRUST_PROXY wird nicht gebremst – dort haben alle Besucher dieselbe Adresse, eine Sperre träfe also
 * jeden (wie bei der Anmeldung, siehe routes/auth.ts; der Server meldet die fehlende Einstellung im Protokoll).
 *
 *   const bremse = new Bremse();
 *   // in der Route: bremse.pruefen(req, 10, 'anmelden');
 *
 * Der Zweck trennt die Kontingente: Wer eine Seite oft lädt, verbraucht nicht das Kontingent für das Absenden.
 */
export class Bremse {
  private readonly zaehler: Zaehler;
  private readonly text: string;
  private readonly trustProxy: () => ProxyVertrauen;

  constructor(o: { fensterMs?: number; text?: string; maxEintraege?: number; jetzt?: () => number; trustProxy?: () => ProxyVertrauen } = {}) {
    this.zaehler = new Zaehler(o.fensterMs ?? 60 * 60_000, o.maxEintraege, o.jetzt);
    this.text = o.text ?? 'Zu viele Aufrufe von dieser Verbindung. Bitte später erneut versuchen.';
    this.trustProxy = o.trustProxy ?? (() => config.trustProxy);
  }

  /** zählt den Aufruf; über der Grenze → BusinessError 429 */
  pruefen(req: { ip: string; headers: Record<string, unknown> }, max: number, zweck = ''): void {
    if (proxyOhneVertrauen(this.trustProxy(), req.headers)) return;
    if (this.zaehler.zaehlen(`${zweck}|${req.ip}`) > max) throw new BusinessError(this.text, 429);
  }
}
