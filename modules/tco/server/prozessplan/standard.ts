/**
 * Standardplan der Prozesslandschaft (U-Bahnplan): die zehn Kernprozesse P1–P10 aus docs/landschaft/prozesse.json als Linien.
 * Er gilt, solange im Portal kein eigener Plan gespeichert ist, und nach „Auf Standard zurücksetzen“.
 *
 * Umsteigeknoten: „Mitgliederstamm“ (P1 endet dort, P2 beginnt dort, P7 fährt hindurch) und „FI-Belege“ (P2, P3 und P6 enden
 * dort, P8 beginnt dort). Sonst kreuzen sich keine Linien – geprüft in server/test/tco_prozessplan.test.ts.
 */
import { FARBEN, type LabelLage, type PpKnoten, type PpLinie, type Prozessplan } from './plan.js';

export const AKTEURE: Record<string, string> = {
  OEF: 'Öffentlichkeit (ohne Anmeldung)', MG: 'Mitglied', HN: 'Hallennutzer', TR: 'Trainer', TD: 'Thekendienst', KW: 'Kassenwart',
  VS: 'Vorstand / Fachverantwortliche', HW: 'Hallenwart', SYS: 'System / zeitgesteuerter Job',
};
export const SYSTEME: Record<string, string> = {
  portal: 'Vereinsportal (Modul tco)', n8n: 'n8n-Workflow', paperless: 'Paperless-ngx', mailserver: 'Mailserver (IMAP/SMTP)',
  nextcloud: 'Nextcloud (WebDAV)', bank: 'Bank (Dateiaustausch)', openai: 'OpenAI API', liganu: 'liga.nu', person: 'manuell / außerhalb des Portals',
};

type Zeile = [id: string, x: number, y: number, name: string, akteur: string, system: string, route: string, app: string, label?: LabelLage];
const K: Zeile[] = [
  // Umsteigeknoten
  ['mg', 5, 2, 'Mitgliederstamm', 'KW', 'portal', '', '/tco/mitglieder', 'or'],
  ['fi', 11, 2, 'FI-Belege · Bankimport & Buchen', 'KW', 'portal', 'POST /fi/buchen', '/tco/fi', 'ol'],
  // P9 Schäden melden und beheben
  ['d1', 4, 0, 'Schaden melden', 'MG', 'portal', 'POST /schaden', '/tco/schaden'],
  ['d2', 5, 0, 'Zuständige informieren', 'SYS', 'mailserver', 'POST /schaden', ''],
  ['d3', 6, 0, 'Arbeitsvorrat', 'VS', 'portal', 'GET /dashboard/arbeitsvorrat', '/tco/uebersicht'],
  ['d4', 7, 0, 'Platz sperren', 'HW', 'portal', 'POST /instandhaltung/:id/sperre', '/tco/instandhaltung', 'o'],
  ['d5', 8, 0, 'Bearbeiten', 'HW', 'portal', 'PUT /instandhaltung/:id', '/tco/instandhaltung'],
  ['d6', 9, 0, 'Sperre aufheben', 'HW', 'portal', 'DELETE /instandhaltung/:id/sperre', ''],
  ['d7', 10, 0, 'Formular nach Paperless', 'HW', 'paperless', 'POST /instandhaltung/:id/formular', '/tco/instandhaltung'],
  // P7 Vereinsleben (Kalender)
  ['k1', 1, 1, 'Spielplan aus liga.nu', 'VS', 'liganu', '', ''],
  ['k2', 2, 1, 'Vorschau Massenanlage', 'VS', 'portal', 'POST /kalender/masse/vorschau', '/tco/kalender'],
  ['k3', 3, 1, 'Termine anlegen', 'VS', 'portal', 'POST /kalender/masse', ''],
  ['k4', 4, 1, 'Gruppen per Regel', 'VS', 'portal', 'POST /kalender/regeln/anwenden', ''],
  ['k5', 5, 3, 'An- und Abmelden', 'MG', 'portal', 'POST /kalender/:id/rueckmeldung', '/tco/kalender'],
  // P3 Halle buchen und abrechnen
  ['h0', 6, 1, 'Verfügbarkeit prüfen', 'HN', 'portal', 'POST /platz/pruefen', '/tco/platz-buchen'],
  ['h1', 7, 1, 'Platz buchen', 'HN', 'portal', 'POST /platz/buchungen', '/tco/platz-buchen'],
  ['h2', 8, 1, 'Preisfindung & Zuordnung', 'KW', 'portal', 'POST /halle/zuordnen', '/tco/halle'],
  ['h3', 9, 1, 'Rechnung mit GiroCode', 'KW', 'portal', 'POST /halle/rechnungen/:rgnr/drucken', ''],
  ['h4', 10, 1, 'Sammelversand', 'KW', 'n8n', 'POST /halle/sammelversand', ''],
  // P1 Mitglied werden
  ['m1', 0, 2, 'Schnuppertraining', 'OEF', 'portal', 'POST /schnupper', '/schnuppertraining'],
  ['m2', 1, 2, 'Online-Antrag + SEPA', 'OEF', 'portal', 'POST /antrag', '/beitritt'],
  ['m3', 2, 2, 'Prüfen & übernehmen', 'KW', 'portal', 'POST /mitgliedsantraege/:id/uebernehmen', '/tco/mitgliedsantraege'],
  ['m4', 3, 2, 'Gruppen zuordnen', 'SYS', 'portal', 'POST /gruppen/regeln/anwenden', '/tco/gruppen'],
  ['m5', 4, 2, 'Einladung · Meine Daten', 'MG', 'portal', 'POST /einladung', '/tco/meine-daten'],
  // P2 Beiträge einziehen
  ['b1', 6, 2, 'Beitragsstamm', 'KW', 'portal', 'POST /beitraege', '/tco/beitraege'],
  ['b2', 7, 2, 'Vorschlag je Sollmonat', 'KW', 'portal', 'POST /soll/vorschlag', '/tco/sollstellung'],
  ['b3', 8, 2, 'SEPA-Lauf pain.008', 'KW', 'portal', 'POST /soll/laeufe', ''],
  ['b4', 9, 2, 'Protokoll nach Paperless', 'KW', 'paperless', 'POST /soll/laeufe/:id/paperless', ''],
  ['b5', 10, 2, 'Bank: Datei einreichen', 'KW', 'bank', '', ''],
  // P8 Abschluss und Steuerung
  ['e1', 12, 2, 'Einnahmen & Ausgaben', 'VS', 'portal', '', '/tco/finanz', 'r'],
  ['e2', 12, 3, 'Anlagevermögen', 'KW', 'portal', 'POST /abschluss/anlagen', '/tco/abschluss', 'r'],
  ['e3', 12, 4, 'Jahresabschluss nach Paperless', 'KW', 'paperless', 'POST /abschluss/paperless', '', 'r'],
  ['e4', 12, 5, 'Vereinsübersicht & Forecast', 'VS', 'portal', 'GET /dashboard', '/tco/uebersicht', 'r'],
  // P4 Jugendtraining abrechnen
  ['j1', 0, 3, 'Trainer meldet Zeiten', 'TR', 'portal', 'POST /jt/meine/zeiten', '/tco/meine-zeiten'],
  ['j2', 1, 3, 'Schulferien übernehmen', 'KW', 'n8n', 'POST /jt/ferien', ''],
  ['j3', 2, 3, 'Zeitnachweis freigeben', 'KW', 'portal', 'POST /jt/nachweis/freigeben', '/tco/jugendtraining'],
  ['j4', 3, 3, 'Nachweis nach Paperless', 'KW', 'paperless', 'POST /jt/nachweis/ablegen', ''],
  ['j5', 4, 3, 'Bezahlt kennzeichnen', 'KW', 'portal', 'POST /jt/nachweis/bezahlt', ''],
  // P10 Hallenschlüssel
  ['s1', 6, 3, 'Ausgabe · Pfand', 'HW', 'portal', 'POST /schluessel/ausgabe', '/tco/hallenschluessel'],
  ['s2', 7, 3, 'Beleg & Quittungslink', 'SYS', 'paperless', 'POST /schluessel/ausgabe', ''],
  ['s3', 8, 3, 'Online quittieren', 'MG', 'portal', 'POST /schluessel/quittung', ''],
  ['s4', 9, 3, 'Rückgabe · Gutschrift', 'HW', 'portal', 'POST /schluessel/rueckgabe', '/tco/hallenschluessel'],
  ['s5', 10, 3, 'Empfang bestätigen', 'HW', 'paperless', 'POST /schluessel/:id/empfang', ''],
  // P6 Dokumenteneingang
  ['p1', 5, 4, 'Postfach lesen', 'SYS', 'mailserver', '', ''],
  ['p2', 6, 4, 'Mail ans Portal', 'SYS', 'n8n', 'POST /eingang/mail', ''],
  ['p3', 7, 4, 'Regelwerk entscheidet', 'SYS', 'portal', '', '/tco/dokumenteneingang'],
  ['p4', 8, 4, 'Prüfliste', 'KW', 'portal', 'POST /eingang/dokumente/:id/ablegen', ''],
  ['p5', 9, 4, 'Paperless qualifiziert', 'SYS', 'openai', '', ''],
  ['p6', 10, 4, 'Mailaktion ausführen', 'SYS', 'n8n', 'GET /eingang/mailaktionen', ''],
  // P5 Clubhaus und Verzehr
  ['c1', 0, 5, 'Theke: kassieren / anschreiben', 'TD', 'portal', 'POST /verzehr/theke/mitglied', '/tco/theke'],
  ['c2', 1, 5, 'Selbst anschreiben', 'MG', 'portal', 'POST /verzehr/meine/buchen', '/tco/verzehr'],
  ['c3', 2, 5, 'Monatsabschluss', 'KW', 'portal', 'POST /verzehr/abschluss', '/tco/verzehrbuch'],
  ['c4', 3, 5, 'Beleg per Mail', 'KW', 'n8n', 'POST /verzehr/belege/:rgnr/mail', ''],
  ['c5', 4, 5, 'Getränke & Forderungen', 'KW', 'portal', 'POST /clubhaus/rechnen', '/tco/clubhaus'],
  ['c6', 5, 5, 'Bezahlt kennzeichnen', 'KW', 'portal', 'POST /verzehr/belege/:rgnr/bezahlt', ''],
];

const knoten: PpKnoten[] = K.map(([id, x, y, name, akteur, system, route, app, label]) => ({ id, name, x, y, akteur, system, app, route, label: label ?? 'u' }));
const linie = (nr: number, name: string, ausloeser: string, ergebnis: string, halte: string[]): PpLinie => (
  { id: `P${nr}`, name, farbe: FARBEN[nr - 1], ausloeser, ergebnis, halte, senkrecht: [] });

export const STANDARDPLAN: Prozessplan = {
  knoten,
  linien: [
    linie(1, 'Mitglied werden', 'Online-Antrag oder Schnuppertraining', 'aktives Mitglied mit Vertrag, SEPA-Mandat und Portalzugang', ['m1', 'm2', 'm3', 'm4', 'm5', 'mg']),
    linie(2, 'Beiträge einziehen', 'Sollmonat (Turnus der Verträge)', 'Beiträge auf den Erlöskonten gebucht', ['mg', 'b1', 'b2', 'b3', 'b4', 'b5', 'fi']),
    linie(3, 'Halle buchen und abrechnen', 'Buchung im Portal', 'bezahlte Hallenrechnung, Beleg in Paperless', ['h0', 'h1', 'h2', 'h3', 'h4', 'fi']),
    linie(4, 'Jugendtraining abrechnen', 'Monatsende', 'Zeitnachweis in Paperless, Trainerentgelt bezahlt', ['j1', 'j2', 'j3', 'j4', 'j5']),
    linie(5, 'Clubhaus und Verzehr', 'Verzehr an der Theke', 'Sammelabrechnung je Mitglied, Zahlung gebucht', ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']),
    linie(6, 'Dokumenteneingang', 'E-Mail im Postfach (alle 5 Minuten)', 'Dokument abgelegt und qualifiziert, Mail behandelt', ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'fi']),
    linie(7, 'Vereinsleben (Kalender)', 'Spielplan oder Veranstaltung', 'Termine mit Rückmeldungen je Gruppe', ['k1', 'k2', 'k3', 'k4', 'mg', 'k5']),
    linie(8, 'Abschluss und Steuerung', 'Monats- und Jahresende', 'Jahresabschluss in Paperless, Kennzahlen aktuell', ['fi', 'e1', 'e2', 'e3', 'e4']),
    linie(9, 'Schäden melden und beheben', 'Mitglied entdeckt einen Schaden (QR-Code an der Anlage)', 'Schaden behoben, Platz wieder freigegeben, Melder informiert', ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7']),
    linie(10, 'Hallenschlüssel', 'Mitglied oder Kunde braucht einen Hallenschlüssel', 'Schlüssel quittiert, Pfand berechnet bzw. gutgeschrieben, Belege in Paperless', ['s1', 's2', 's3', 's4', 's5']),
  ],
  verbindungen: [
    { von: 'd4', nach: 'h1', text: 'Sperre wirkt in der Platzbuchung' },
  ],
};
