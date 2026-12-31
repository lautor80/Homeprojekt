/**
 * Push-Nachrichten des Vereins aufs Handy (Technik: server/src/lib/push.ts). Jede Art lässt sich vom Benutzer unter
 * „Benachrichtigungen“ im Benutzermenü ein- und ausschalten.
 *
 *  - Mitglieder: Einladung zu einer Veranstaltung, abgesagte Veranstaltung – an die Betroffenen und ihre Familie
 *    (mitglieder/familie.ts), damit Eltern von den Terminen ihrer Kinder erfahren.
 *  - Spielpartner finden: Zusage auf das eigene Gesuch, Annahme/Ablehnung/Absage, Anfrage aus der Spielerliste – an den Benutzer selbst.
 *  - Dokumenten-Upload „Überweisung an Einreicher“: Kassenwart hat überwiesen – an den Einreicher selbst (upload/logik.ts).
 *  - Geburtstage und Jubiläen: der Glückwunsch des Vereins – an das Mitglied selbst, zusätzlich zur E-Mail bzw. statt ihrer,
 *    wenn keine E-Mail-Adresse hinterlegt ist (jubilaeen/gruss.ts).
 *  - Platz buchen: Bestätigung, Erinnerung, Absage durch den Verein – an den Buchenden (platz/benachrichtigung.ts).
 *  - Club-Tour: der nächste Gegner steht fest bzw. die Forderung ist angenommen – an den Benutzer selbst (tour/melden.ts).
 *  - Hallenwart (tco.platzbuchung:verwalten): Hallen-Einzelbuchung einer Person ohne Hallenschlüssel – sofort beim Buchen.
 *  - Rundschreiben (rundschreiben/versand.ts): nach dem Versand ein kurzer Hinweis an die erreichten Empfänger mit Portal-Zugang
 *    (bei Kindern auch an den Zahler), sofern am Rundschreiben „auch als Push“ gesetzt ist.
 *  - Vorstand, Kassenwart, Administration: neue Mitgliedsanträge und Kündigungen sowie die Hinweise im Arbeitsvorrat
 *    (hinweise.ts) – Art „tco:<Quelle des Hinweises>“.
 */
import { pushAnBenutzer, pushStill, type PushArt, type PushNachricht } from '../../../server/src/lib/push.js';
import type { Db } from './verein.js';

export const PUSH = {
  einladung: 'tco:KAL_EINLADUNG', absage: 'tco:KAL_ABSAGE', fahrt: 'tco:KAL_FAHRT', nachgerueckt: 'tco:KAL_NACHGERUECKT', erinnerung: 'tco:KAL_ERINNERUNG', ersatz: 'tco:KAL_ERSATZ', antrag: 'tco:MITGLIEDSANTRAG', kuendigung: 'tco:KUENDIGUNG', aenderung: 'tco:MG_AENDERUNG',
  spielpartner: 'tco:SPIELPARTNER', aufsperren: 'tco:HALLE_AUFSPERREN',
  umlauf: 'tco:VS_UMLAUF',
  sitzung: 'tco:VS_SITZUNG',
  umfrage: 'tco:UMFRAGE',
  rundschreiben: 'tco:RUNDSCHREIBEN',
  ideeNeu: 'tco:IDEE_NEU', ideeMein: 'tco:IDEE_MEIN',
  einarbeitung: 'tco:EINARBEITUNG',
  glueckwunsch: 'tco:GLUECKWUNSCH',
  verleih: 'tco:VERLEIH', verleihVerwalter: 'tco:VERLEIH_UEBERFAELLIG',
  fundsachen: 'tco:FUNDSACHEN', fundMein: 'tco:FUND_MEIN',
  ueberwiesen: 'tco:UEBERWIESEN',
  tourGegner: 'tco:TOUR_GEGNER',
  platzBuchung: 'tco:PLATZ_BUCHUNG', platzErinnerung: 'tco:PLATZ_ERINNERUNG', platzAbsage: 'tco:PLATZ_ABSAGE', platzFrei: 'tco:PLATZ_FREI', platzAngebot: 'tco:PLATZ_ANGEBOT',
} as const;

const KAL = 'tco.kalender:anmelden', MG = 'tco.mitglieder:display', HALLE = 'tco.platz:admin';
export const TCO_PUSH_ARTEN: PushArt[] = [
  { id: PUSH.einladung, gruppe: 'Vereinskalender', text: 'Einladung zu einer Veranstaltung', recht: KAL },
  { id: PUSH.absage, gruppe: 'Vereinskalender', text: 'Veranstaltung abgesagt', recht: KAL },
  { id: PUSH.nachgerueckt, gruppe: 'Vereinskalender', text: 'Von der Warteliste nachgerückt', recht: KAL },
  { id: PUSH.erinnerung, gruppe: 'Vereinskalender', text: 'Erinnerung: bitte zu einem Termin zurückmelden (Mannschaft, Training, Veranstaltung)', recht: KAL },
  { id: PUSH.ersatz, gruppe: 'Vereinskalender', text: 'Anfrage als Ersatz für ein Mannschaftsspiel', recht: KAL },
  { id: PUSH.fahrt, gruppe: 'Vereinskalender', text: 'Fahrgemeinschaft: noch keine Mitfahrt, Treffpunkt vor der Abfahrt, Fahrt abgesagt', recht: KAL },
  { id: PUSH.spielpartner, gruppe: 'Mein Bereich', text: 'Spielpartner: Zusage, Annahme, Absage oder Anfrage', recht: 'tco.spielpartner:edit' },
  // Platz buchen (platz/benachrichtigung.ts): ob überhaupt Push geht, legt der Verein je Anlass fest – hier schaltet jeder für sich ab
  // Umfragen (umfragen/versand.ts): Einladung und Erinnerung an die Eingeladenen selbst
  { id: PUSH.einarbeitung, gruppe: 'Mein Bereich', text: 'Startplan: Erinnerung an offene Schritte (auch für die eigenen Kinder)', recht: 'tco.meinedaten:edit' },
  { id: PUSH.glueckwunsch, gruppe: 'Mein Bereich', text: 'Glückwunsch des Vereins zum Geburtstag oder Vereinsjubiläum', recht: 'tco.meinedaten:edit' },
  { id: PUSH.ideeMein, gruppe: 'Mein Bereich', text: 'Ideenbox: Antwort oder neuer Stand meiner Idee', recht: 'tco.ideen:edit' },
  { id: PUSH.verleih, gruppe: 'Mein Bereich', text: 'Ausleihe: Rückgabe überfällig', recht: 'tco.verleih:edit' },
  { id: PUSH.fundMein, gruppe: 'Mein Bereich', text: 'Fundsachen: mein „Gehört mir“ bestätigt oder abgelehnt', recht: 'tco.fundsachen:melden' },
  { id: PUSH.fundsachen, gruppe: 'Clubhaus', text: 'Fundsachen: neuer Fund, „Gehört mir“, Frist abgelaufen', recht: 'tco.fundsachen:edit' },
  { id: PUSH.ueberwiesen, gruppe: 'Mein Bereich', text: 'Upload „Überweisung an Einreicher“: der Verein hat das Geld überwiesen', recht: 'tco.upload:execute' },
  // Club-Tour (tour/melden.ts): derselbe Schalter steht in der Karte „Dein nächstes Spiel“ (web/tennis/tour/MeinSpieler.tsx)
  { id: PUSH.tourGegner, gruppe: 'Mein Bereich', text: 'Club-Tour: mein nächster Gegner steht fest', recht: 'tco.tour:edit' },
  { id: PUSH.umfrage, gruppe: 'Mein Bereich', text: 'Umfrage: Einladung und Erinnerung', recht: 'tco.umfragemein:edit' },
  // Rundschreiben (rundschreiben/versand.ts): an Mitglieder und an Hallennutzer ohne Mitgliedschaft – beide pflegen „Meine Daten“
  { id: PUSH.rundschreiben, gruppe: 'Mein Bereich', text: 'Neues Rundschreiben des Vereins (die E-Mail ist unterwegs)', recht: 'tco.meinedaten:edit' },
  { id: PUSH.platzBuchung, gruppe: 'Platz buchen', text: 'Bestätigung meiner Buchung, Änderung, Stornierung', recht: 'tco.platzbuchung:edit' },
  { id: PUSH.platzErinnerung, gruppe: 'Platz buchen', text: 'Erinnerung vor meinem Termin', recht: 'tco.platzbuchung:edit' },
  { id: PUSH.platzAbsage, gruppe: 'Platz buchen', text: 'Der Verein sagt meine Buchung ab oder verlegt sie (z. B. Platzsperre)', recht: 'tco.platzbuchung:edit' },
  { id: PUSH.platzFrei, gruppe: 'Platz buchen', text: 'Warteliste: Meine Wunschzeit ist frei geworden', recht: 'tco.platzbuchung:edit' },
  // nur an Personen, die es unter „Platz buchen → Freie Stunden anbieten lassen“ selbst eingeschaltet haben (platz/angebot.ts)
  { id: PUSH.platzAngebot, gruppe: 'Platz buchen', text: 'Morgen ist die Halle zu meinen Wunschzeiten frei (nur wenn in „Platz buchen“ eingeschaltet)', recht: 'tco.platzbuchung:edit' },
  // Umlaufbeschluss (vorstand/umlauf-versand.ts): an die abstimmenden Vorstandsmitglieder selbst (ohne Familie)
  { id: PUSH.ideeNeu, gruppe: 'Vorstand', text: 'Ideenbox: neue Idee eines Mitglieds', recht: 'tco.vorstand:display' },
  { id: PUSH.umlauf, gruppe: 'Vorstand', text: 'Umlaufbeschluss: neue Abstimmung, Erinnerung am letzten Tag, Ergebnis', recht: 'tco.vorstand:display' },
  // Erinnerung vor der Vorstandssitzung (vorstand/sitzung-erinnerung.ts): an jedes Vorstandsmitglied selbst
  { id: PUSH.sitzung, gruppe: 'Vorstand', text: 'Vorstandssitzung in zwei Tagen: Protokoll unterschreiben, Themen eintragen', recht: 'tco.vorstand:display' },
  { id: PUSH.verleihVerwalter, gruppe: 'Instandhaltung', text: 'Verleih: ausgeliehener Gegenstand nicht zurückgegeben', recht: 'tco.inventar:edit' },
  { id: PUSH.antrag, gruppe: 'Mitglieder', text: 'Neuer Mitgliedsantrag oder Vertragswechsel', recht: 'tco.antraege:display' },
  { id: PUSH.kuendigung, gruppe: 'Mitglieder', text: 'Kündigung eingereicht', recht: 'tco.mitglieder:edit' },
  { id: PUSH.aenderung, gruppe: 'Mitglieder', text: 'Beitragswechsel oder Jugendtraining eingereicht (Freigabe)', recht: 'tco.mitglieder:edit' },
  { id: 'tco:MG_KUENDIGUNG', gruppe: 'Mitglieder', text: 'Kündigung freigegeben', recht: MG, hinweis: true },
  { id: 'tco:MG_VORGANG', gruppe: 'Mitglieder', text: 'Beitragswechsel oder Jugendtraining durch das Mitglied', recht: MG, hinweis: true },
  { id: 'tco:MG_BANK', gruppe: 'Mitglieder', text: 'Bankverbindung geändert', recht: MG, hinweis: true },
  { id: 'tco:MG_KONTAKT', gruppe: 'Mitglieder', text: 'Kontaktdaten geändert', recht: MG, hinweis: true },
  { id: 'tco:MG_GRUPPE', gruppe: 'Mitglieder', text: 'Mitglied trägt sich in eine Gruppe ein oder aus', recht: MG, hinweis: true },
  { id: 'tco:MG_ZUGANG', gruppe: 'Mitglieder', text: 'Mitglied hat seinen Zugang eingerichtet', recht: MG, hinweis: true },
  { id: PUSH.aufsperren, gruppe: 'Halle', text: 'Hallenbuchung ohne Hallenschlüssel (Halle aufsperren)', recht: 'tco.platzbuchung:verwalten' },
  { id: 'tco:HN_NEU', gruppe: 'Halle', text: 'Neuer Hallennutzer', recht: HALLE, hinweis: true },
  { id: 'tco:HN_KONTAKT', gruppe: 'Halle', text: 'Hallennutzer: Kontaktdaten geändert', recht: HALLE, hinweis: true },
  { id: 'tco:MG_SPERRE', gruppe: 'Administration', text: 'Benutzer nach Austritt gesperrt', recht: 'core.users:display', hinweis: true },
  { id: 'tco:SCHNITTSTELLE', gruppe: 'Administration', text: 'Schnittstelle gestört', recht: 'core.settings:edit', hinweis: true },
];

/** Benutzer der genannten Personen und ihrer Familien (gleicher Zahler oder Familienverknüpfung, auch über mehrere Schritte) */
export async function familienBenutzer(db: Db, adrnrs: string[]): Promise<string[]> {
  if (!adrnrs.length) return [];
  const rows = await db`
    with recursive kanten as (
      select adrnr as a, adrnrkih as b from tco.mitglieder
       where adrnrkih is not null and ltrim(trim(adrnrkih), '0') <> '' and adrnrkih <> adrnr
      union
      select adrnr_a, adrnr_b from tco.familienverknuepfungen
    ), beide as (
      select a, b from kanten union select b, a from kanten
    ), fam(adrnr) as (
      select unnest(${adrnrs}::text[])
      union
      select k.b from fam f join beide k on k.a = f.adrnr
    )
    select distinct a.benutzer_id
      from fam f join tco.mitglied_benutzer a on a.adrnr = f.adrnr
      join tco.mitglieder m on m.adrnr = f.adrnr
     where (m.austritt is null or m.austritt >= current_date)`;
  return rows.map((r) => r.benutzer_id as string);
}

/** Push an Mitglieder und ihre Familien – wartet nicht und scheitert still */
export function pushAnMitglieder(db: Db, adrnrs: string[], art: string, n: PushNachricht): void {
  pushStill(async () => pushAnBenutzer(await familienBenutzer(db, adrnrs), art, n));
}

/** Benutzer genau dieser Personen (ohne Familie), nur solange sie Mitglied sind */
export async function eigeneBenutzer(db: Db, adrnrs: string[]): Promise<string[]> {
  if (!adrnrs.length) return [];
  const rows = await db`
    select distinct a.benutzer_id
      from tco.mitglied_benutzer a join tco.mitglieder m on m.adrnr = a.adrnr
     where a.adrnr = any(${adrnrs}::text[]) and (m.austritt is null or m.austritt >= current_date)`;
  return rows.map((r) => r.benutzer_id as string);
}

/** Personen (adrnr), die eine Push-Art empfangen könnten: eigener Zugang mit angemeldetem Gerät, Art nicht abgewählt */
export async function pushErreichbar(db: Db, art: string, adrnrs?: string[]): Promise<Set<string>> {
  const rows = await db`
    select distinct a.adrnr
      from tco.mitglied_benutzer a
      join core.users u on u.id = a.benutzer_id and u.active
      join core.push_geraete g on g.user_id = a.benutzer_id
     where ${adrnrs ? db`a.adrnr = any(${adrnrs}::text[])` : db`true`}
       and not exists (select 1 from core.push_abwahl w where w.user_id = a.benutzer_id and w.art = ${art})`;
  return new Set(rows.map((r) => r.adrnr as string));
}
