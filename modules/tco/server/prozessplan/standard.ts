/**
 * Standardplan der Prozesslandschaft (U-Bahnplan): die zehn Kernprozesse P1–P10 und der Detailprozess D1 (Registrierung) aus
 * docs/landschaft/prozesse.json als Linien. Er gilt, solange im Portal kein eigener Plan gespeichert ist, und nach
 * „Standardplan“ (zurücksetzen).
 *
 * In der Mitte stehen die Umsteigebahnhöfe „Mitglieder“ (Spalte 4) und „Hallenbucher“ (Spalte 7), an denen sich alles ausrichtet:
 * Jede Linie fährt waagerecht in ihrer eigenen Zeile durch den Bahnhof, zu dem sie gehört – links davon steht, was hinführt,
 * rechts, was folgt. Rechts außen der Bahnhof „FI-Belege“ (Spalte 12), an dem die Geldflüsse enden. Linien treffen sich nur an
 * den Bahnhöfen – geprüft in server/test/tco_prozessplan.test.ts.
 */
import { FARBEN, knotenNeu, type LabelLage, type PpKnoten, type PpLinie, type Prozessplan } from './plan.js';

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
  // P7 Vereinsleben (Kalender) – Zeile 0
  ['k1', 0, 0, 'Spielplan aus liga.nu', 'VS', 'liganu', '', ''],
  ['k2', 1, 0, 'Vorschau Massenanlage', 'VS', 'portal', 'POST /kalender/masse/vorschau', '/tco/kalender'],
  ['k3', 2, 0, 'Termine anlegen', 'VS', 'portal', 'POST /kalender/masse', ''],
  ['k4', 3, 0, 'Gruppen per Regel', 'VS', 'portal', 'POST /kalender/regeln/anwenden', ''],
  ['k5', 5, 0, 'An- und Abmelden', 'MG', 'portal', 'POST /kalender/:id/rueckmeldung', '/tco/kalender'],
  // P1 Mitglied werden – Zeile 1
  ['m1', 1, 1, 'Schnuppertraining', 'OEF', 'portal', 'POST /schnupper', '/schnuppertraining'],
  ['m2', 2, 1, 'Online-Antrag + SEPA', 'OEF', 'portal', 'POST /antrag', '/beitritt'],
  ['m3', 3, 1, 'Prüfen & übernehmen', 'KW', 'portal', 'POST /mitgliedsantraege/:id/uebernehmen', '/tco/mitgliedsantraege'],
  ['m4', 5, 1, 'Gruppen zuordnen', 'SYS', 'portal', 'POST /gruppen/regeln/anwenden', '/tco/gruppen'],
  ['m5', 6, 1, 'Einladung · Meine Daten', 'MG', 'portal', 'POST /einladung', '/tco/meine-daten'],
  // P4 Jugendtraining abrechnen – Zeile 2
  ['j1', 5, 2, 'Trainer meldet Zeiten', 'TR', 'portal', 'POST /jt/meine/zeiten', '/tco/meine-zeiten'],
  ['j2', 6, 2, 'Schulferien übernehmen', 'KW', 'n8n', 'POST /jt/ferien', ''],
  ['j3', 7, 2, 'Zeitnachweis freigeben', 'KW', 'portal', 'POST /jt/nachweis/freigeben', '/tco/jugendtraining'],
  ['j4', 8, 2, 'Nachweis nach Paperless', 'KW', 'paperless', 'POST /jt/nachweis/ablegen', ''],
  ['j5', 9, 2, 'Bezahlt kennzeichnen', 'KW', 'portal', 'POST /jt/nachweis/bezahlt', ''],
  // P6 Dokumenteneingang – Zeile 3
  ['p1', 6, 3, 'Postfach lesen', 'SYS', 'mailserver', '', ''],
  ['p2', 7, 3, 'Mail ans Portal', 'SYS', 'n8n', 'POST /eingang/mail', ''],
  ['p3', 8, 3, 'Regelwerk entscheidet', 'SYS', 'portal', '', '/tco/dokumenteneingang'],
  ['p4', 9, 3, 'Prüfliste', 'KW', 'portal', 'POST /eingang/dokumente/:id/ablegen', ''],
  ['p5', 10, 3, 'Paperless qualifiziert', 'SYS', 'openai', '', ''],
  ['p6', 11, 3, 'Mailaktion ausführen', 'SYS', 'n8n', 'GET /eingang/mailaktionen', ''],
  // P2 Beiträge einziehen – Zeile 4
  ['b1', 5, 4, 'Beitragsstamm', 'KW', 'portal', 'POST /beitraege', '/tco/beitraege'],
  ['b2', 6, 4, 'Vorschlag je Sollmonat', 'KW', 'portal', 'POST /soll/vorschlag', '/tco/sollstellung'],
  ['b3', 8, 4, 'SEPA-Lauf pain.008', 'KW', 'portal', 'POST /soll/laeufe', ''],
  ['b4', 9, 4, 'Protokoll nach Paperless', 'KW', 'paperless', 'POST /soll/laeufe/:id/paperless', ''],
  ['b5', 10, 4, 'Bank: Datei einreichen', 'KW', 'bank', '', ''],
  // P8 Abschluss und Steuerung – ab FI-Belege in Zeile 4, dann abwärts
  ['e1', 13, 4, 'Einnahmen & Ausgaben', 'VS', 'portal', '', '/tco/finanz', 'o'],
  ['e2', 13, 5, 'Anlagevermögen', 'KW', 'portal', 'POST /abschluss/anlagen', '/tco/abschluss', 'r'],
  ['e3', 13, 6, 'Jahresabschluss nach Paperless', 'KW', 'paperless', 'POST /abschluss/paperless', '', 'r'],
  ['e4', 13, 7, 'Vereinsübersicht & Forecast', 'VS', 'portal', 'GET /dashboard', '/tco/uebersicht', 'r'],
  // P9 Schäden melden und beheben – Zeile 5
  ['d1', 5, 5, 'Schaden melden', 'MG', 'portal', 'POST /schaden', '/tco/schaden'],
  ['d2', 6, 5, 'Zuständige & Arbeitsvorrat', 'VS', 'portal', 'GET /dashboard/arbeitsvorrat', '/tco/uebersicht'],
  ['d4', 7, 5, 'Platz sperren', 'HW', 'portal', 'POST /instandhaltung/:id/sperre', '/tco/instandhaltung', 'o'],
  ['d5', 8, 5, 'Bearbeiten', 'HW', 'portal', 'PUT /instandhaltung/:id', '/tco/instandhaltung'],
  ['d6', 9, 5, 'Sperre aufheben', 'HW', 'portal', 'DELETE /instandhaltung/:id/sperre', ''],
  ['d7', 10, 5, 'Formular nach Paperless', 'HW', 'paperless', 'POST /instandhaltung/:id/formular', '/tco/instandhaltung'],
  // P3 Halle buchen und abrechnen – Zeile 6
  ['h1', 8, 6, 'Platz buchen', 'HN', 'portal', 'POST /platz/buchungen', '/tco/platz-buchen'],
  ['h2', 9, 6, 'Preisfindung & Zuordnung', 'KW', 'portal', 'POST /halle/zuordnen', '/tco/halle'],
  ['h3', 10, 6, 'Rechnung mit GiroCode', 'KW', 'portal', 'POST /halle/rechnungen/:rgnr/drucken', ''],
  ['h4', 11, 6, 'Sammelversand', 'KW', 'n8n', 'POST /halle/sammelversand', ''],
  // P10 Hallenschlüssel – Zeile 7
  ['s1', 8, 7, 'Ausgabe · Pfand', 'HW', 'portal', 'POST /schluessel/ausgabe', '/tco/hallenschluessel'],
  ['s2', 9, 7, 'Beleg & Quittungslink', 'SYS', 'paperless', 'POST /schluessel/ausgabe', ''],
  ['s3', 10, 7, 'Online quittieren', 'MG', 'portal', 'POST /schluessel/quittung', ''],
  ['s4', 11, 7, 'Rückgabe & Empfang', 'HW', 'portal', 'POST /schluessel/rueckgabe', '/tco/hallenschluessel'],
  // P5 Clubhaus und Verzehr – Zeile 8
  ['c2', 5, 8, 'Selbst anschreiben', 'MG', 'portal', 'POST /verzehr/meine/buchen', '/tco/verzehr'],
  ['c1', 6, 8, 'Theke: kassieren', 'TD', 'portal', 'POST /verzehr/theke/mitglied', '/tco/theke'],
  ['c3', 8, 8, 'Monatsabschluss', 'KW', 'portal', 'POST /verzehr/abschluss', '/tco/verzehrbuch'],
  ['c4', 9, 8, 'Beleg per Mail', 'KW', 'n8n', 'POST /verzehr/belege/:rgnr/mail', ''],
  ['c5', 10, 8, 'Getränke & Forderungen', 'KW', 'portal', 'POST /clubhaus/rechnen', '/tco/clubhaus'],
  ['c6', 11, 8, 'Bezahlt kennzeichnen', 'KW', 'portal', 'POST /verzehr/belege/:rgnr/bezahlt', ''],
  // D1 Registrierung (Zugang) – Zeile 9, unter dem Bahnhof Mitglieder hindurch zum Hallenbucher
  ['g1', 3, 9, 'Registrierung absenden', 'OEF', 'portal', 'POST /platz/registrierung', ''],
  ['g2', 5, 9, 'Link bestätigen', 'OEF', 'portal', 'POST /platz/registrierung/bestaetigen', '/registrierung-bestaetigen'],
  ['g3', 6, 9, 'Kassenwart gibt frei', 'KW', 'portal', 'POST /registrierungen/mitglieder/:id/freigeben', '/tco/zugaenge'],
  ['g4', 8, 9, 'Erste Anmeldung', 'HN', 'portal', 'POST /api/auth/login', '/tco/platz-buchen'],
];

const bahnhoefe: PpKnoten[] = [
  knotenNeu('mg', 'Mitglieder', 4, 0, { bahnhof: true, akteur: 'MG', app: '/tco/mitglieder', label: 'o',
    erklaerung: 'Umsteigebahnhof für alles, was ein Mitglied betrifft: Aufnahme, Beiträge, Jugendtraining, Vereinsleben, Schäden, Halle, Schlüssel und Verzehr. Links stehen die Schritte, die zum Mitglied hinführen, rechts die, die von ihm ausgehen.' }),
  knotenNeu('hb', 'Hallenbucher', 7, 0, { bahnhof: true, akteur: 'HN', app: '/tco/platz-buchen', label: 'u',
    erklaerung: 'Umsteigebahnhof für alle, die Plätze buchen – Mitglieder und externe Hallennutzer: Registrierung, Hallenbuchung und -abrechnung, Hallenschlüssel und Verzehr an der Theke.' }),
  knotenNeu('fi', 'FI-Belege', 12, 0, { bahnhof: true, akteur: 'KW', app: '/tco/fi', route: 'POST /fi/buchen', label: 'o',
    erklaerung: 'Hier enden die Geldflüsse: Bankimport, Zuordnen der Zahlungen und Buchen. Von hier geht es in den Abschluss.' }),
];
const knoten: PpKnoten[] = [...bahnhoefe, ...K.map(([id, x, y, name, akteur, system, route, app, label]) => knotenNeu(id, name, x, y, { akteur, system, app, route, label: label ?? 'u' }))];
const linie = (id: string, farbe: number, name: string, ausloeser: string, ergebnis: string, halte: string[]): PpLinie => (
  { id, name, farbe: FARBEN[farbe], ausloeser, ergebnis, halte, senkrecht: [] });

export const STANDARDPLAN: Prozessplan = {
  knoten,
  linien: [
    linie('P1', 0, 'Mitglied werden', 'Online-Antrag oder Schnuppertraining', 'aktives Mitglied mit Vertrag, SEPA-Mandat und Portalzugang', ['m1', 'm2', 'm3', 'mg', 'm4', 'm5']),
    linie('P2', 1, 'Beiträge einziehen', 'Sollmonat (Turnus der Verträge)', 'Beiträge auf den Erlöskonten gebucht', ['mg', 'b1', 'b2', 'b3', 'b4', 'b5', 'fi']),
    linie('P3', 2, 'Halle buchen und abrechnen', 'Buchung im Portal', 'bezahlte Hallenrechnung, Beleg in Paperless', ['mg', 'hb', 'h1', 'h2', 'h3', 'h4', 'fi']),
    linie('P4', 3, 'Jugendtraining abrechnen', 'Monatsende', 'Zeitnachweis in Paperless, Trainerentgelt bezahlt', ['mg', 'j1', 'j2', 'j3', 'j4', 'j5']),
    linie('P5', 4, 'Clubhaus und Verzehr', 'Verzehr an der Theke', 'Sammelabrechnung je Mitglied, Zahlung gebucht', ['mg', 'c2', 'c1', 'hb', 'c3', 'c4', 'c5', 'c6']),
    linie('P6', 5, 'Dokumenteneingang', 'E-Mail im Postfach (alle 5 Minuten)', 'Dokument abgelegt und qualifiziert, Mail behandelt', ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'fi']),
    linie('P7', 6, 'Vereinsleben (Kalender)', 'Spielplan oder Veranstaltung', 'Termine mit Rückmeldungen je Gruppe', ['k1', 'k2', 'k3', 'k4', 'mg', 'k5']),
    linie('P8', 7, 'Abschluss und Steuerung', 'Monats- und Jahresende', 'Jahresabschluss in Paperless, Kennzahlen aktuell', ['fi', 'e1', 'e2', 'e3', 'e4']),
    linie('P9', 8, 'Schäden melden und beheben', 'Mitglied entdeckt einen Schaden (QR-Code an der Anlage)', 'Schaden behoben, Platz wieder freigegeben, Melder informiert', ['mg', 'd1', 'd2', 'd4', 'd5', 'd6', 'd7']),
    linie('P10', 9, 'Hallenschlüssel', 'Mitglied oder Kunde braucht einen Hallenschlüssel', 'Schlüssel quittiert, Pfand berechnet bzw. gutgeschrieben, Belege in Paperless', ['mg', 'hb', 's1', 's2', 's3', 's4']),
    linie('D1', 10, 'Registrierung (Zugang)', 'Hallennutzer oder Mitglied registriert sich online', 'freigegebener Zugang, erste Anmeldung', ['g1', 'g2', 'g3', 'hb', 'g4']),
  ],
  verbindungen: [
    { von: 'd4', nach: 'hb', text: 'Sperre' },
  ],
};
