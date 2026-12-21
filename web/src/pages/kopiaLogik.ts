/**
 * Sicherung mit Delta-Load (Kopia): reine Anzeige-Logik ohne Oberfläche – Texte für Größe, Zeit, Art und Aufbewahrung,
 * Passwort-Vorschlag und das Notfallblatt zum Drucken. Geprüft in server/test/kopia_logik.test.ts.
 */

export const ART_TEXT: Record<string, string> = { taeglich: 'täglich', 'von-hand': 'von Hand', 'vor-ruecksicherung': 'vor Rücksicherung' };

/** Bytes lesbar: unter 1 MB in KB, ab 1 GB in GB */
export function mbText(n: number | null | undefined): string {
  if (n == null) return '–';
  const zahl = (x: number, stellen: number) => x.toLocaleString('de-DE', { maximumFractionDigits: stellen, minimumFractionDigits: 0 });
  if (n < 1024 * 1024) return `${zahl(n / 1024, 0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${zahl(n / 1024 / 1024, 1)} MB`;
  return `${zahl(n / 1024 / 1024 / 1024, 2)} GB`;
}

export interface VerbindungsLauf { art: string; ok: boolean | null; beendet_am: string | null; gestartet_am: string; meldung: string | null }
export interface Verbindung { state: 'Positive' | 'Negative' | 'None'; wert: string; text: string }

/**
 * Ist die Sicherung mit der Nextcloud verbunden? Beleg ist der jüngste Verbindungstest oder die jüngste gelungene Sicherung
 * bzw. Prüfung (beide brauchen die Verbindung). Gescheitert ist sie, wenn der jüngste Test scheiterte oder die Stände
 * gerade nicht lesbar sind. Nach geändertem Ordner/Passwort (angelegt = false) gilt sie als noch nicht geprüft.
 */
export function verbindungsStatus(o: { eingerichtet: boolean; angelegt: boolean; staendeFehler: string | null; laeufe: VerbindungsLauf[] }): Verbindung {
  if (!o.eingerichtet) return { state: 'None', wert: 'Nicht eingerichtet', text: 'Zugang zur Nextcloud fehlt (Schnittstellen)' };
  if (o.staendeFehler) return { state: 'Negative', wert: 'Keine Verbindung', text: o.staendeFehler };
  const beleg = o.laeufe.find((l) => l.ok !== null && (l.art === 'VERBINDUNG' || (l.ok && ['SICHERUNG', 'PRUEFUNG', 'TEST'].includes(l.art))));
  if (beleg && beleg.art === 'VERBINDUNG' && !beleg.ok) {
    return { state: 'Negative', wert: 'Keine Verbindung', text: `Test am ${zeitText(beleg.beendet_am ?? beleg.gestartet_am)}: ${beleg.meldung ?? 'gescheitert'}` };
  }
  if (!o.angelegt || !beleg) return { state: 'None', wert: 'Noch nicht geprüft', text: '„Einrichten“ → „Verbindung testen“' };
  const wann = zeitText(beleg.beendet_am ?? beleg.gestartet_am);
  return { state: 'Positive', wert: 'Verbunden', text: beleg.art === 'VERBINDUNG' ? `zuletzt getestet am ${wann}` : `zuletzt bestätigt durch die Sicherung am ${wann}` };
}

export function zeitText(iso: string): string {
  return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
}

/** „99,2 % unverändert“ – Anteil des Abzugs, der nicht neu übertragen werden musste */
export function deltaAnteil(neu: number | null, gesamt: number | null): string {
  if (neu == null || !gesamt) return '';
  const p = Math.max(0, Math.min(100, 100 - (neu / gesamt) * 100));
  return `${p.toLocaleString('de-DE', { maximumFractionDigits: 1 })} % unverändert`;
}

/** Gründe von Kopia (latest-1, daily-3, weekly-2, monthly-1) in Worten: „Tag, Woche“ */
export function behaltenText(gruende: string[]): string {
  const art = new Set(gruende.map((g) => g.replace(/-\d+$/, '')));
  const teile = [art.has('daily') && 'Tag', art.has('weekly') && 'Woche', art.has('monthly') && 'Monat'].filter(Boolean);
  if (teile.length) return teile.join(', ');
  return art.has('latest') ? 'jüngster Stand' : 'wird beim nächsten Aufräumen gelöscht';
}

/** Passwort-Vorschlag: 5 Gruppen zu 4 Zeichen, ohne leicht verwechselbare Zeichen (0/O, 1/l/I) – gut abzutippen */
export function passwortVorschlag(zufall: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const zeichen = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const out: string[] = [];
  // Verwerfen statt Modulo, damit jedes Zeichen gleich wahrscheinlich ist
  while (out.length < 20) for (const b of zufall(32)) if (b < zeichen.length * 4 && out.length < 20) out.push(zeichen[b % zeichen.length]);
  return [0, 4, 8, 12, 16].map((i) => out.slice(i, i + 4).join('')).join('-');
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Notfallblatt (eigenes Fenster zum Drucken): Passwort, Ablageort und die Schritte nach einem Totalausfall */
export function notfallblattHtml(o: { passwort: string; url: string; benutzer: string; ordner: string; tage: number; wochen: number; monate: number; portal: string; datum?: Date }): string {
  const datum = (o.datum ?? new Date()).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' });
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Notfallblatt Datensicherung</title><style>
body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:2.2cm 2cm;font-size:11pt;line-height:1.45}
h1{font-size:17pt;margin:0 0 .2cm}h2{font-size:12pt;margin:.7cm 0 .15cm}
.klein{color:#555;font-size:9.5pt}.pw{font-family:Consolas,"Courier New",monospace;font-size:17pt;letter-spacing:1px;border:2px dashed #111;padding:.35cm;text-align:center;margin:.25cm 0;word-break:break-all}
table{border-collapse:collapse;width:100%}td{padding:.12cm .2cm;border-bottom:1px solid #ccc;vertical-align:top}td:first-child{width:4.2cm;color:#555}
ol{margin:.1cm 0 0 0;padding-left:.6cm}li{margin-bottom:.12cm}
</style></head><body>
<h1>Notfallblatt Datensicherung</h1>
<div class="klein">Portal ${esc(o.portal)} · erstellt am ${datum} · bitte im Vereinsordner und im Passwort-Manager ablegen, nicht im Portal oder in der Nextcloud</div>
<h2>Sicherungs-Passwort</h2>
<div class="pw">${esc(o.passwort)}</div>
<div class="klein">Ohne dieses Passwort lässt sich keine Sicherung lesen. Groß- und Kleinschreibung beachten.</div>
<h2>Wo die Sicherung liegt</h2>
<table>
<tr><td>Nextcloud</td><td>${esc(o.url)}</td></tr>
<tr><td>Benutzer</td><td>${esc(o.benutzer)} (App-Passwort im Passwort-Manager)</td></tr>
<tr><td>Ordner</td><td>${esc(o.ordner)}</td></tr>
<tr><td>Verfahren</td><td>Kopia-Repository, verschlüsselt, tägliche Stände der ganzen Portal-Datenbank (nur Änderungen werden übertragen)</td></tr>
<tr><td>Aufbewahrung</td><td>${o.tage} Tagesstände · ${o.wochen} Wochenstände · ${o.monate} Monatsstände</td></tr>
<tr><td>Nicht enthalten</td><td>Dokumente in Paperless, Zugangsdaten von n8n, Variablen des Server-Stacks</td></tr>
</table>
<h2>Wenn das Portal läuft, aber Daten fehlen oder falsch sind</h2>
<ol><li>Administration → System → Sicherung: Stand wählen → „Zurücksichern“. Vorher legt das Portal selbst einen Sicherheitsstand an.</li></ol>
<h2>Wenn der Server komplett ausgefallen ist</h2>
<ol>
<li>Neuen Server einrichten und das Portal neu starten (Notfallhandbuch für Administratoren, Notfall 5; Stack-Datei im GitHub-Repository).</li>
<li>Im leeren Portal einen vorläufigen Administrator anlegen und anmelden.</li>
<li>Administration → Schnittstellen → Nextcloud: Adresse, Benutzer und App-Passwort eintragen.</li>
<li>Administration → System → Sicherung → „Einrichten“: denselben Ordner und <b>dieses Passwort</b> eintragen, speichern, „Verbindung testen“ – die vorhandenen Stände erscheinen.</li>
<li>Jüngsten Stand wählen → „Zurücksichern“. Danach gelten wieder die alten Benutzer und Kennwörter.</li>
</ol>
<h2>Ohne Portal (nur mit einem Rechner)</h2>
<ol>
<li>Programm Kopia installieren (kopia.io), mit „WebDAV“ verbinden: Adresse der Nextcloud + /remote.php/dav/files/&lt;Benutzer&gt;${esc(o.ordner)}, dazu dieses Passwort.</li>
<li>Jüngsten Stand öffnen und die Datei portal.dump speichern. Einspielen mit pg_restore bzw. restore.sh (PostgreSQL 16).</li>
</ol>
</body></html>`;
}
