// Systemlandschaft als Architekturbild: Benutzer → Portal (Fachbereiche nutzen Bausteine) → Rechner im Heimnetz → Dienste im Internet.
// Darstellung und Logik wie eine Referenzarchitektur (Kästen, Beschriftung auf den Pfeilen, Netzgrenze, Anmeldung),
// Inhalt 1:1 die Landschaft des TC Oberthal. Das Bild wird von Hand gepflegt: Kästen und Pfeile stehen unten mit festen Koordinaten.
// Quelle der Adressen: Administration → Schnittstellen → Anbindungen im Live-Portal (Stand siehe STAND). Keine Zugangsdaten eintragen.
// Aufruf: node scripts/systemlandschaft.mjs          -> docs/architektur/systemlandschaft.html
//         node scripts/systemlandschaft.mjs --bild   -> zusätzlich systemlandschaft.png (braucht Playwright)
// Wann anpassen: siehe docs/architektur/README.md.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORDNER = path.join(WURZEL, 'docs', 'architektur');
const STAND = '23.12.2026';
const BREITE = 1840;
const HOEHE = 1930;

// ---------- Inhalt ----------
/** wiederverwendete Bausteine des Kerns: Nummer, Name, Inhalt */
const BAUSTEINE = [
  ['Anlagen-Rahmen', 'Drag & Drop, Strg+V, Scannen, Link'],
  ['Paperless-Suche', 'Volltext, Suchbereiche je Recht'],
  ['Immich-Bilder', 'Album je Termin, Fotos wählen'],
  ['Mailversand', 'Vorlagen, Protokoll, Wiederholung'],
  ['Jobs & Zeitpläne', 'Mahnlauf, Sammelversand, Importe'],
  ['PDF-Druck', 'TCO-Layout über Gotenberg'],
  ['Tabellen & Varianten', 'Filter, Sichten, CSV-Import'],
  ['Push & Arbeitsvorrat', 'Web-Push, Störungen, Hinweise'],
];
/** Fachbereiche der Startseite: Name, Apps (Auszug), genutzte Bausteine, eigene externe Systeme */
const BEREICHE = [
  ['Vorstand', 'Sitzungen, Umlaufbeschluss, Projekte, Checklisten', [1, 2, 3, 4, 5, 6, 7], ''],
  ['Mein Bereich', 'Platz buchen, Meine Aufgaben, Gutscheine', [1, 4, 6, 8], 'SumUp'],
  ['Mitglieder', 'Stammdaten, Beiträge, Rundschreiben, Umfragen', [3, 4, 5, 6, 7, 8], ''],
  ['Sport', 'Spielberichte, Turniere, Rückmeldungen, LSVS', [4, 5, 6, 7], 'nuLiga, Claude, LSVSnet'],
  ['Jugend', 'Teilnehmer, Trainingsplan, Abrechnung', [4, 6, 7], 'Nextcloud'],
  ['Tennishalle', 'Rechnungen verwalten, Platzverwaltung, Abos', [4, 5, 6, 7], 'SumUp'],
  ['Clubhaus', 'Theke, Verzehrbuch, Fundsachen', [3, 4, 6, 7], 'SumUp'],
  ['Finanzen', 'FI-Belege, SEPA, Mahnwesen, Abschluss', [4, 5, 6, 7], 'Bank (FinTS), Claude'],
  ['Instandhaltung', 'Schäden, Zählerstände, Inventar', [2, 4, 6, 7, 8], ''],
  ['Dokumente', 'Dokumenteneingang, Upload, Suche', [1, 2, 5], 'Mail über n8n'],
];

// ---------- Zeichenhilfen ----------
const B = [];
const A = [];
const P = [];
const FARBE = { g: '#4a5560', gr: '#3f8f3f', m: '#c026d3', t: '#2a9d8f' };
const box = (x, y, w, h, cls, html, st = '') =>
  B.push(`<div class="b ${cls}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;${st}">${html}</div>`);
const chip = (x, y, w, h, t, sub, cls = 'chip') => box(x, y, w, h, cls, `<div><b>${t}</b>${sub ? `<i>${sub}</i>` : ''}</div>`);
const linie = (pts, c, o = {}) =>
  A.push(`<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${FARBE[c]}" stroke-width="1.8"`
    + `${o.dash ? ' stroke-dasharray="6 4"' : ''}${o.start ? ` marker-start="url(#s${c})"` : ''}${o.ohneEnde ? '' : ` marker-end="url(#e${c})"`}/>`);
const pille = (x, y, t, c) => P.push(`<div class="pill" style="left:${x}px;top:${y}px;border-color:${FARBE[c]};color:${FARBE[c]}">${t}</div>`);
const nr = (n) => `<span class="nr">${n}</span>`;
const logo = '<span class="tco">TCO</span>';

// ---------- Benutzer und Geräte ----------
box(15, 235, 190, 120, 'plain', `<svg width="54" height="54" viewBox="0 0 54 54"><circle cx="27" cy="27" r="24" fill="none" stroke="#111" stroke-width="4"/><circle cx="27" cy="21" r="8" fill="none" stroke="#111" stroke-width="4"/><path d="M11 43c4-9 28-9 32 0" fill="none" stroke="#111" stroke-width="4"/></svg><div class="s"><b>Mitglied · Vorstand</b><br>Trainer · Kassenwart · Gast</div>`);
box(15, 380, 190, 148, 'client', `<svg width="56" height="40" viewBox="0 0 56 40"><rect x="3" y="3" width="36" height="24" rx="3" fill="none" stroke="#111" stroke-width="4"/><path d="M14 36h16M22 27v9" stroke="#111" stroke-width="4"/><rect x="38" y="12" width="15" height="25" rx="3" fill="#fff" stroke="#111" stroke-width="4"/></svg><div class="s">Handy · Tablet · PC</div><div class="big">Browser / Portal-App</div><div class="s"><i>öffentliche Seiten ohne Anmeldung: Beitritt, Turnier, Umfrage, Notfall</i></div>`);

// ---------- Pangolin (vorgelagert, Internet) und Netzgrenze links ----------
box(15, 558, 190, 234, 'pango', `<h4>Pangolin <small>Hetzner</small></h4><div class="it" style="padding:0 8px">Reverse Proxy vor dem Heimnetz:<br>HTTPS-Zertifikate, Zugriffsschutz, leitet um</div><div class="adr" style="margin:6px 4px">portal.tc-oberthal.de<br>→ Portal-Server<br>ngx.tc-oberthal.de<br>→ Paperless</div><div class="it" style="padding:0 8px">WireGuard-Tunnel ins Heimnetz</div>`);
B.push(`<div class="net" style="left:218px;top:100px;height:1060px"></div><div class="s" style="position:absolute;left:150px;top:80px;width:140px;text-align:center"><b>Internet | Heimnetz</b></div>`);

// ---------- Portal-Server ----------
box(235, 112, 805, 888, 'plat', `<h2>${logo} Portal-Server <small>Docker-Stack in Portainer · https://portal.tc-oberthal.de</small></h2>`);
box(252, 152, 450, 102, 'band', `<h3>${logo} Allgemein</h3>`);
chip(264, 190, 138, 54, 'Vereinsübersicht', `Cockpits, Kennzahlen<br>${nr(6)}${nr(7)}`);
chip(408, 190, 138, 54, 'Vereinskalender', `Fahrten, Bilder<br>${nr(1)}${nr(3)}${nr(4)}${nr(6)} · OSRM`);
chip(552, 190, 138, 54, 'Vereinshandbuch', `Notfallplan<br>${nr(6)}`);

box(252, 270, 450, 510, 'work', `<h3>${logo} Fachbereiche <small>Modul tco · Apps je Rolle</small></h3>`);
BEREICHE.forEach(([name, apps, nutzt, ext], i) => {
  const x = 264 + (i % 2) * 220;
  const y = 306 + Math.floor(i / 2) * 94;
  box(x, y, 208, 86, 'chip pur bereich', `<div><b>${name}</b><i>${apps}</i><span class="nrs">${nutzt.map(nr).join('')}</span>${ext ? `<em>→ ${ext}</em>` : ''}</div>`);
});

box(722, 152, 300, 628, 'band', `<h3>${logo} Wiederverwendete Bausteine</h3>`);
B.push(`<div class="it" style="position:absolute;left:722px;top:762px;width:300px;font-size:10.5px">die Fachbereiche nutzen sie, siehe ${nr(1)}–${nr(8)}</div>`);
BAUSTEINE.forEach(([name, inhalt], i) => {
  const y = 192 + i * 72;
  box(736, y, 272, 62, 'chip baustein', `<div>${nr(i + 1)}<b>${name}</b><i>${inhalt}</i></div>`);
});

box(252, 796, 210, 92, 'idp', `<div><b>Anmeldung &amp; Rollen</b><i>Benutzer, Sitzungen, 2FA (TOTP), Berechtigung je App</i></div>`);
box(478, 796, 224, 92, 'chip', `<div><b>Sicherung (Kopia)</b><i>pg_dump, nur Änderungen, verschlüsselt, Prüflauf sonntags</i></div>`);
box(722, 796, 300, 92, 'chip gw', `<div><b>Anbindungen</b><i>Administration → Schnittstellen: Adresse, Anmeldeart, Verbindungstest, Störungen</i></div>`);
box(252, 904, 450, 80, 'chip gw', `<div><b>MCP-Server für Claude · /api/mcp</b><i>uebersicht, abfragen_suchen, lesen, handbuch · schreiben nur über OAuth mit Freigabe je Funktion · jeder Aufruf im Protokoll</i></div>`);
box(722, 904, 300, 80, 'chip run', `<div><b>Laufzeit-Container</b><i>app (Node, Fastify, React) · db PostgreSQL 16 · gotenberg (PDF) · caddy (HTTPS) · backup (pg_dump)</i></div>`);

// ---------- weitere Rechner im Heimnetz ----------
box(1058, 112, 352, 660, 'acct', `<h3>Weitere Rechner <small>Heimnetz 192.168.178.x</small></h3>`);
box(1072, 152, 324, 172, 'band', `<h4>Paperless-ngx TCO <small>eigener Rechner</small></h4><div class="adr">intern http://192.168.178.105:8010<br>extern https://ngx.tc-oberthal.de</div><div class="it">Archiv aller Belege und Anlagen, Volltext,<br>Freigabelinks in E-Mails (externe Adresse)</div>`);
box(1072, 340, 296, 62, 'inner dash', `<h4>Immich <small>Fotoverwaltung des Vereins</small></h4><div class="it">je Veranstaltung ein Album, Portal lädt hoch<br>Zugang im Portal noch einzutragen</div>`);
box(1072, 418, 324, 340, 'n8n', `<h4>n8n <small>eigener Rechner</small></h4><div class="adr w">http://192.168.178.106:5678</div>`);
const wf = [
  ['Mailversand', '/webhook/tco-mailversand'],
  ['Maileingang · alle 5 Min.', '/webhook/tco-dokumenteneingang-alle'],
  ['Stunden-Rückmeldung', '/webhook/TCO_N8N_STUNDEN'],
  ['Schulferien Saarland', '/webhook/ferien-saarland'],
  ['Paperless-Qualifizierung · alle 30 Min.', 'Portal-Anbindung nicht eingetragen'],
];
wf.forEach(([t, s], i) => chip(1086, 486 + i * 53, 282, 46, t, s, 'chip w'));

// ---------- Netzgrenze ----------
B.push(`<div class="net" style="left:1428px;top:100px;height:1060px"></div><div class="s" style="position:absolute;left:1360px;top:80px;width:140px;text-align:center"><b>Heimnetz | Internet</b></div>`);

// ---------- Dienste im Internet ----------
box(1468, 112, 352, 960, 'ext', `<h2 style="text-align:center">Dienste im Internet</h2>`);
const grp = (y, h, t) => box(1484, y, 320, h, 'inner', `<h4>${t}</h4>`);
grp(152, 92, 'Verband &amp; Sport');
chip(1496, 184, 146, 50, 'nuLiga', 'stb.liga.nu · Spielplan');
chip(1648, 184, 146, 50, 'LSVSnet', 'XML-Datei, von Hand');
grp(258, 148, 'Zahlung &amp; Bank');
chip(1496, 290, 146, 50, 'SumUp', 'api.sumup.com · eingerichtet');
chip(1648, 290, 146, 50, 'PayPal', 'nicht eingerichtet', 'chip dash');
chip(1496, 346, 298, 50, 'Bank (FinTS 3.0, PIN/TAN)', 'Umsätze, PDF-Auszüge · Sammelaufträge mit TAN');
grp(420, 98, 'E-Mail');
chip(1496, 452, 298, 56, 'Mailserver', '78.46.5.205 · SMTP 587 · IMAP');
grp(532, 108, 'Ablage &amp; Sicherung');
chip(1496, 564, 298, 66, 'Nextcloud', 'https://cloud.tc-oberthal.de · WebDAV<br>Kopia-Stände, XML-Export, Jugendtraining-Import');
grp(654, 140, 'KI-Dienste');
chip(1496, 686, 298, 46, 'OpenAI API', 'Belege qualifizieren (n8n) · Kosten (Portal)');
chip(1496, 738, 298, 46, 'Claude API', 'Spielberichte und Auslagenzettel lesen (Portal)');
grp(808, 140, 'Karten &amp; Öffentlichkeit');
chip(1496, 840, 298, 46, 'OSRM · Nominatim', 'routing.openstreetmap.de · Fahrgemeinschaft');
chip(1496, 892, 146, 46, 'Homepage', 'WordPress · Detail unten');
chip(1648, 892, 146, 46, 'Instagram, Facebook', 'nicht eingerichtet', 'chip dash');
box(1484, 962, 320, 96, 'inner dash', `<h4>Geplant</h4><div class="it">Hallenzutritt: Türcode (2N) und Platzlicht<br>(Shelly) aus den Buchungen</div>`);

// Postfach des Mitglieds
box(1070, 1005, 340, 140, 'plain', `<svg width="64" height="50" viewBox="0 0 70 56"><rect x="4" y="8" width="62" height="42" rx="5" fill="none" stroke="#555" stroke-width="4"/><path d="M6 12l29 22 29-22" fill="none" stroke="#555" stroke-width="4"/></svg><div class="s" style="color:#555"><b>Postfach und Handy des Mitglieds</b><br>Rechnung, Einladung, Bestätigungslink,<br>Freigabelink auf Paperless, Push</div>`);

// ---------- Pfeile ----------
linie([[100, 357], [100, 378]], 'g');
linie([[110, 528], [110, 556]], 'g'); pille(118, 532, 'HTTPS', 'g');
linie([[205, 650], [233, 650]], 'g');
linie([[110, 792], [110, 842], [250, 842]], 'gr'); pille(122, 808, 'Anmelden', 'gr');
// Claude als Konnektor (MCP-Server des Portals, Anmeldung über OAuth mit Freigabe je Funktion)
box(15, 858, 190, 62, 'client', `<div class="big">Claude · Konnektor</div><div class="s">fragt das Portal über MCP ab</div>`);
linie([[60, 858], [60, 794]], 'g'); pille(18, 818, 'MCP', 'g');
linie([[205, 770], [228, 770], [228, 944], [250, 944]], 'g');
linie([[357, 904], [357, 890]], 'gr');
linie([[357, 794], [357, 782]], 'gr');
pille(372, 785, 'prüft Rechte', 'gr');
// Fachbereiche nutzen Bausteine
linie([[702, 525], [720, 525]], 'g');
// Bausteine → Rechner im Heimnetz
linie([[1008, 222], [1070, 222]], 't', { dash: 1 }); pille(1012, 204, 'REST · Upload', 't');
linie([[1008, 294], [1070, 294]], 't', { dash: 1 }); pille(1012, 276, 'REST · Suche', 't');
linie([[1008, 366], [1070, 366]], 't', { dash: 1 }); pille(1012, 348, 'REST', 't');
linie([[1008, 438], [1040, 438], [1040, 509], [1084, 509]], 'm', { dash: 1 }); pille(1012, 420, 'Webhook', 'm');
linie([[1008, 510], [1030, 510], [1030, 616], [1084, 616]], 'm', { dash: 1, start: 1 }); pille(1010, 528, 'HTTP ↔', 'm');
// n8n → Paperless (Qualifizierung) und OpenAI
linie([[1384, 706], [1384, 326]], 't', { dash: 1 });
pille(1290, 400, 'Qualifizierung', 't');
linie([[1396, 709], [1494, 709]], 'g');
// n8n → Mailserver
linie([[1396, 520], [1440, 520], [1440, 480], [1494, 480]], 'm', { dash: 1, start: 1 }); pille(1398, 540, 'SMTP · IMAP', 'm');
// Anbindungen → Dienste im Internet (Bus)
linie([[1022, 842], [1450, 842], [1450, 209], [1494, 209]], 'g');
linie([[1450, 315], [1494, 315]], 'g');
linie([[1450, 371], [1494, 371]], 'g');
linie([[1450, 761], [1494, 761]], 'g');
linie([[1450, 863], [1494, 863]], 'g');
pille(1170, 831, 'REST über Anbindungen', 'g');
// Paperless extern für Freigabelinks
linie([[1396, 238], [1416, 238], [1416, 1000]], 'gr', { ohneEnde: 1 });
// Kopia → Nextcloud
linie([[702, 870], [722, 870], [722, 892], [1460, 892], [1460, 597], [1494, 597]], 't', { dash: 1 }); pille(1150, 881, 'WebDAV · Sicherung', 't');
// Mailserver → Postfach
linie([[1794, 480], [1830, 480], [1830, 1172], [1240, 1172], [1240, 1152]], 'm', { dash: 1 }); pille(1600, 1161, 'E-Mail', 'm');
linie([[1416, 1000], [1416, 1040], [1290, 1040]], 'gr'); pille(1236, 992, 'Freigabelink über Pangolin', 'gr');

// ---------- Detail: Homepage, Instagram und Claude ----------
// Nummern und Stand der Wege stehen gleichlautend in docs/tco/homepage-datenaustausch.md.
const weg = (x, y, n, t, c = 'g') => pille(x, y, `<span class="wn" style="background:${FARBE[c]}">${n}</span>${t}`, c);
B.push(`<div style="position:absolute;left:15px;top:1204px;width:1810px;border-top:2px solid #4a5560"></div><h2 class="dt">Homepage, Instagram und Claude <span>(Datenaustausch im Detail)</span></h2>`);
// Claude steht zwischen Portal und Homepage: links liest es (1), rechts ändert es (3, 2). Die direkten Wege 4 bis 6 laufen darunter.
box(15, 1290, 340, 512, 'plat', `<h3>${logo} Portal <small>führend für Vereinsdaten</small></h3>`);
chip(31, 1336, 308, 138, 'MCP-Server', '/api/mcp · Rechte des Benutzers, Protokoll', 'chip gw');
chip(31, 1500, 308, 62, 'Öffentliche Seiten und Platzbuchung', '/beitritt · /schnuppertraining<br>/tco/platz-buchen · /tco/kalender');
chip(31, 1576, 308, 76, 'Homepage-Bausteine', '/api/m/tco/homepage/… · Termine, Mitmachen,<br>Ergebnisse, Sponsoren · Schalter zurzeit aus', 'chip dash');
chip(31, 1666, 308, 120, 'App „Veröffentlichen“', 'Fotos aus Immich-Alben auswählen,<br>Bildrechte prüfen, zweite Person gibt frei<br><br>WordPress: eingerichtet, noch kein Beitrag<br>Meta: Zugang nicht eingerichtet', 'chip dash');
box(515, 1290, 370, 202, 'client', '<div class="big">Claude</div><div class="s">Konnektoren und Chrome</div>');
chip(527, 1336, 168, 62, 'Konnektor Portal', 'zurzeit nur lesend');
chip(705, 1336, 168, 62, 'Konnektor Homepage', 'liest und ändert, Schlüssel aus WordPress');
chip(527, 1412, 168, 62, 'Automatischer Lauf', 'montags 14 Uhr · nutzt<br>1 und 3, ohne Instagram', 'chip gw');
chip(705, 1412, 168, 62, 'Claude in Chrome', 'Instagram lesen,<br>sonst Ersatzweg');
box(1040, 1290, 340, 512, 'acct', `<h3>Homepage <small>WordPress · www.tc-oberthal.de</small></h3>`);
chip(1056, 1336, 308, 62, 'MCP Adapter + „TCO Claude Seiten“', '/wp-json/tco-claude/mcp · kein Löschen', 'chip gw');
chip(1056, 1412, 308, 150, 'Seiten, Vorlagen und Menüs', 'Preise, Beiträge, Termine, Ergebnisse, Mitgliederzahl');
chip(1056, 1576, 308, 76, 'Plugin „TCO Portal“', 'holt alle 15 Min. · bei Ausfall gilt der letzte Stand', 'chip dash');
chip(1056, 1666, 308, 120, 'Beiträge und Mediathek', '/wp-json/wp/v2/posts · /media');
box(1580, 1290, 245, 512, 'ext', '<h3 style="text-align:center">Meta und n8n</h3>');
chip(1594, 1336, 217, 76, 'Instagram', 'Beiträge entstehen heute hier');
chip(1594, 1576, 217, 76, 'n8n · Import', 'stündlich, zuerst als Entwurf', 'chip dash');
chip(1594, 1710, 217, 76, 'Facebook-Seite', 'gleicher Zugang wie Instagram', 'chip dash');
// 1 Claude liest das Portal
linie([[527, 1367], [341, 1367]], 'g'); weg(366, 1356, 1, 'MCP: Daten lesen');
// 2 Ersatzweg, Claude pflegt Seiten im Browser
linie([[873, 1443], [1054, 1443]], 'g'); weg(893, 1432, 2, 'Ersatzweg: Editor');
// 3 Standardweg, Claude pflegt die Homepage über MCP
linie([[873, 1367], [1054, 1367]], 'g'); weg(893, 1356, 3, 'MCP: ändern');
// 4 Homepage verlinkt ins Portal
linie([[1056, 1531], [341, 1531]], 'g'); weg(560, 1520, 4, 'Links ins Portal: Buchung, Beitritt, Schnuppern, Termine');
// 5 Homepage holt Bausteine
linie([[1056, 1614], [341, 1614]], 't', { dash: 1 }); weg(610, 1603, 5, 'Homepage holt JSON aus dem Portal', 't');
// 6 Portal überträgt Beiträge an die Homepage
linie([[339, 1710], [1054, 1710]], 'm', { dash: 1 }); weg(610, 1699, 6, 'REST: freigegebene Beiträge', 'm');
// 7 Portal überträgt an Instagram und Facebook: unter der Homepage vorbei
linie([[339, 1760], [450, 1760], [450, 1827], [1550, 1827], [1550, 1748], [1592, 1748]], 'm', { dash: 1 });
linie([[1550, 1748], [1550, 1374], [1592, 1374]], 'm', { dash: 1 }); weg(610, 1816, 7, 'Graph-Schnittstelle, Instagram lädt Bilder im Portal', 'm');
// 8 Übergang: Instagram → n8n → Homepage
linie([[1702, 1412], [1702, 1574]], 't', { dash: 1 }); weg(1645, 1482, 8, 'neue Beiträge', 't');
linie([[1594, 1614], [1480, 1614], [1480, 1720], [1366, 1720]], 't', { dash: 1 }); weg(1396, 1709, 8, 'Beitrag + Bilder', 't');
// 9 heute: Claude überträgt Instagram-Beiträge, gelesen im Browser
linie([[1594, 1350], [1450, 1350], [1450, 1690], [1366, 1690]], 'g'); weg(1388, 1482, 9, 'über Claude in Chrome');
B.push(`<div class="fuss"><b>Durchgezogen</b> = in Betrieb (1, 2, 3, 4, 9) · <b>gestrichelt</b> = gebaut, aber noch nicht genutzt (5, 6, 7) oder Konzept (8) · Farben wie oben<br><b>Instagram zur Homepage (8, 9) und Portal zu beiden (6, 7) nie gleichzeitig:</b> Sonst stehen Beiträge doppelt auf der Homepage. Beim Umstieg zuerst die Übernahme aus Instagram beenden.</div>`);

// ---------- Ausgabe ----------
const marker = Object.entries(FARBE).map(([k, c]) => `<marker id="e${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker><marker id="s${k}" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M10 0L0 5L10 10z" fill="${c}"/></marker>`).join('');
const html = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>TCO Portal – System- und Funktionslandschaft</title><style>
body{margin:0;background:#fff;font-family:Arial,Helvetica,sans-serif;color:#111}
#c{position:relative;width:${BREITE}px;height:${HOEHE}px;margin:0 auto;overflow:hidden}
h1{margin:0;text-align:center;font-size:46px;line-height:1;padding-top:8px}h1 span{color:#2f5fe3}
.subt{text-align:center;font-size:26px;font-weight:bold}
.b{position:absolute;box-sizing:border-box;border-radius:10px}
.b h2{margin:10px 14px;font-size:18px}.b h2 small,.b h3 small,.b h4 small{font-size:12px;font-weight:normal;color:#555;margin-left:6px}
.b h3{margin:9px 12px;font-size:15.5px}.b h4{margin:7px 0 3px;font-size:13.5px;text-align:center}
.n8n h4 small{color:#dbe6ff}
.tco{display:inline-block;background:#1f5fa8;color:#fff;font-size:11px;font-weight:bold;padding:2px 5px;border-radius:3px;vertical-align:2px;margin-right:4px;letter-spacing:.5px}
.plat{border:2px solid #8a6fe0;background:#fff}
.band{border:2px solid #5aa3cf;background:#eaf4fb}
.work{border:2px solid #8a6fe0;background:#f0ecfc}
.acct{border:2px solid #5aa3cf;background:#fff}
.inner{border:1.5px solid #8b8f96;background:#fff}.dash{border-style:dashed!important}
.ext{border:2px solid #8b8f96;background:#eef1f5}
.client{border:2px solid #8b8f96;background:#f2f3f5;text-align:center;padding:8px 6px 0}
.plain{text-align:center}
.n8n{background:#0b4fd6;border:2px solid #083a9e;color:#fff}
.chip{border:1.5px solid #6b7280;background:#fff;display:flex;align-items:center;justify-content:center;text-align:center;font-size:12.5px;line-height:1.22;border-radius:8px;padding:0 6px}
.chip b{display:block}.chip i{display:block;font-size:11px;color:#333}
.chip.pur{border-color:#8a6fe0}.chip.w{color:#111;border-color:#083a9e}.chip.w i{font-family:Consolas,monospace;font-size:10.5px}
.bereich em{display:block;font-size:10.5px;color:#1d6f66;font-style:normal;font-weight:bold;margin-top:1px}
.baustein{justify-content:flex-start;text-align:left;padding-left:10px}.baustein div{position:relative;padding-left:30px}.baustein .nr{position:absolute;left:0;top:50%;transform:translateY(-50%);width:22px;height:22px;line-height:22px;font-size:12px}
.nrs{display:block;margin-top:3px}
.nr{display:inline-block;width:17px;height:17px;line-height:17px;border-radius:50%;background:#1f5fa8;color:#fff;font-size:10.5px;font-weight:bold;text-align:center;margin:0 1.5px;font-style:normal}
.pango{border:2px solid #d4731b;background:#fff4ea}.pango small{font-weight:normal;color:#555}
.gw{border:2px solid #1f5fa8;background:#e8f0fb}
.idp{border:2px solid #3f8f3f;background:#eef7ee;display:flex;align-items:center;justify-content:center;text-align:center;font-size:12.5px;line-height:1.25;padding:0 8px}.idp b{display:block}.idp i{display:block;font-size:11px}
.run{background:#f6f7f9}
.adr{font-family:Consolas,monospace;font-size:11.5px;text-align:center;line-height:1.45;margin:2px 0 6px;color:#0b3d78}.adr.w{color:#fff}
.it{font-style:italic;font-size:11.5px;text-align:center;line-height:1.3}
.s{font-size:11.5px;line-height:1.3}.big{font-size:14.5px;font-weight:bold}
.pill{position:absolute;background:#fff;border:1.8px solid;border-radius:10px;font-size:10.5px;font-weight:bold;padding:2px 8px;white-space:nowrap;line-height:1.3}
.net{position:absolute;width:4px;background:#4a5560}
svg.a{position:absolute;left:0;top:0;pointer-events:none}
.leg{position:absolute;left:15px;top:930px;font-size:11px;line-height:1.9}.leg span{display:inline-block;width:34px;border-top:2.5px solid;vertical-align:middle;margin-right:6px}
.dt{position:absolute;left:15px;top:1214px;margin:0;font-size:26px}.dt span{font-size:17px;color:#555}
.wn{display:inline-block;min-width:15px;height:15px;line-height:15px;border-radius:8px;color:#fff;text-align:center;margin-right:5px}
.fuss{position:absolute;left:15px;top:1858px;width:1810px;font-size:13.5px;line-height:1.6}
.foot{position:absolute;left:1484px;top:1086px;width:320px;text-align:right;font-size:11.5px;font-weight:bold;line-height:1.5}
</style></head><body><div id="c">
<h1>TCO Portal + <span>Umsysteme</span></h1><div class="subt">(System- und Funktionslandschaft)</div>
${B.join('\n')}
<svg class="a" width="${BREITE}" height="${HOEHE}"><defs>${marker}</defs>${A.join('')}</svg>${P.join('')}
<div class="leg"><b>Legende</b><br><span style="border-color:#4a5560"></span>Aufruf, Daten<br><span style="border-color:#3f8f3f"></span>Anmeldung, Freigabe<br><span style="border-color:#c026d3;border-top-style:dashed"></span>Webhook, E-Mail<br><span style="border-color:#2a9d8f;border-top-style:dashed"></span>Ablage (REST, WebDAV)<br>${nr(1)} genutzter Baustein<br>gestrichelter Kasten: nicht eingerichtet</div>
<div class="foot">Adressen aus Administration → Schnittstellen<br>Stand ${STAND} · TC Oberthal</div>
</div></body></html>`;

const ziel = path.join(ORDNER, 'systemlandschaft.html');
fs.mkdirSync(ORDNER, { recursive: true });
fs.writeFileSync(ziel, html);
console.log('geschrieben:', path.relative(process.cwd(), ziel));
if (process.argv.includes('--bild')) {
  // Playwright kommt aus e2e/ (npm ci in e2e) oder ist global installiert.
  const req = createRequire(path.join(WURZEL, 'e2e', 'package.json'));
  let chromium;
  try { ({ chromium } = req('playwright')); } catch {
    try { ({ chromium } = req('@playwright/test')); } catch { ({ chromium } = createRequire(import.meta.url)('playwright')); }
  }
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: BREITE, height: HOEHE }, deviceScaleFactor: 2 });
  await p.goto('file://' + ziel);
  const png = path.join(ORDNER, 'systemlandschaft.png');
  await p.screenshot({ path: png });
  await b.close();
  console.log('geschrieben:', path.relative(process.cwd(), png));
}
