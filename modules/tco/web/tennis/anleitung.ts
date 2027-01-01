import type { GradId } from './logik/grad';
import { FREI, UEBUNGEN, zuspiel, type Uebung } from './logik/uebungen';
import type { Lektion } from './Platz';

/**
 * Tennissimulator – Texte und Schritte der Anleitung (Tutorial beim ersten Start des Trainings, jederzeit über den Knopf
 * „Anleitung“) und die Kurzerklärung der Club-Tour (auch im Hilfe-Dialog der Club-Tour, `tour/Hilfe.tsx`).
 * Schritte mit `platz` laufen auf dem echten Platz: ein Zuspiel, eine Aufgabe, erfüllt mit dem ersten passenden Zug.
 */
export interface Erklaerung { titel: string; text: string }
/** Die Club-Tour in einfachen Worten – zwei Abschnitte */
export const TOUR_ABLAUF: Erklaerung[] = [
  { titel: 'Ein Spieler je Mitglied', text: 'Du führst genau eine Spielerin oder einen Spieler durch die Saison. Name, Aussehen und Spielertyp legst du selbst fest.' },
  { titel: 'Ein Turnier pro Woche', text: 'Jede Woche gibt es ein Turnier im K.-o.-System. Für jede gewonnene Runde gibt es Punkte für die Rangliste.' },
  { titel: 'Anmelden', text: 'Melde dich bis Montag, 20 Uhr an: im Reiter „Mein Spieler“ oder „Turniere“. Bis dahin kannst du dich auch wieder abmelden.' },
  { titel: 'Matchplan', text: 'Bei der Anmeldung wählst du einen Matchplan, zum Beispiel „Sicher von hinten“ oder „Ans Netz“. Er sagt deinem Spieler, wie er spielen soll. Kein Plan ist immer der beste, es kommt auf den Gegner an. Vor jedem Spiel kannst du ihn ändern: auf „Mein Spieler“ unter „Dein nächstes Spiel“, mit Tipp zum Gegner.' },
  { titel: 'Gegner ansehen', text: 'Tippe in der Rangliste oder in der Teilnehmerliste eines Turniers auf einen Namen. Du siehst Stärken, Schwächen und Ergebnisse, daneben deine eigenen Werte und einen Tipp zum Matchplan. Der Matchplan des Gegners bleibt geheim.' },
  { titel: 'Die Spiele werden gerechnet', text: 'Die Turnierspiele rechnet das Portal von selbst: nach deinem Matchplan und den Fähigkeiten deines Spielers. Niemand muss dafür online sein. Niemand muss selbst spielen. Du kannst live zuschauen oder das Spiel später ansehen.' },
  { titel: 'Forderungen außer der Reihe', text: 'Im Reiter „Turniere“ oder in der Rangliste kannst du die Spielerin oder den Spieler eines anderen Mitglieds fordern. Nimmt die Person an, rechnet das Portal auch dieses Spiel von selbst. Es bringt Form und Trainingspunkte, aber keine Punkte für die Rangliste. Fordern ist freiwillig, Ablehnen kostet nichts.' },
  { titel: 'Selbst spielen ist freiwillig', text: 'Im Reiter „Training“ kannst du selbst spielen und üben. Das ist eine Möglichkeit, keine Pflicht. Die Turniere laufen auch ohne dich.' },
];
export const TOUR_STAERKE: Erklaerung[] = [
  { titel: 'Kraft', text: 'Jede Runde kostet Kraft, lange Spiele mehr. Jeden Tag kommt etwas zurück. Ein müder Spieler läuft schlechter. Eine Woche Pause kann sich lohnen.' },
  { titel: 'Form', text: 'Siege im Turnier heben die Form, Niederlagen senken sie. Forderungsspiele heben sie ein wenig, der Sieg mehr als die Niederlage. Gute Form macht deinen Spieler etwas stärker.' },
  { titel: 'Trainingspunkte', text: 'Du bekommst sie für Übungen im Training: ein Punkt für eine Übung mit mindestens zwei Sternen, je Übung einer am Tag, höchstens 6 in der Woche. Auch echtes Tennis im Verein zählt: eine gespielte Platzbuchung, eine Trainerstunde, der QR-Code in der Halle oder eine bessere Leistungsklasse. Ein Forderungsspiel bringt 2 Punkte für den Sieg und 1 für die Niederlage.' },
  { titel: 'Fähigkeiten und Skills', text: 'Mit Trainingspunkten steigerst du Fähigkeiten wie Aufschlag oder Beinarbeit (Reiter „Mein Spieler“) und schaltest Skills frei (Reiter „Skills“).' },
  { titel: 'Coach', text: 'Ein Coach macht das Steigern in seinem Spezialgebiet billiger und bringt eine kleine Wirkung mit. Drei Coaches sind von Anfang an frei, die anderen verdienst du dir.' },
  { titel: 'Outfits', text: 'Zwei Outfits sind von Anfang an frei. Weitere verdienst du dir auf der Tour. Du wechselst sie im Reiter „Mein Spieler“ über den Knopf „Umkleide“.' },
];

const seite = (r: () => number) => (r() < 0.5 ? 1 : -1);
const basis = { kurz: 'Anleitung', merksatz: '', stufe: 1 as const, bewertet: 1, schwerpunkt: FREI };
/** langer Ball in die Ecke, in Ruhe erreichbar */
const LANG: Uebung = {
  ...basis, id: 'anleitung-lang', name: 'Anleitung', text: '', gegner: { stil: 'konter', lk: 20 },
  aufbau: (r) => { const s = seite(r); return zuspiel({ x: -2.6 * s, z: -12.2 }, 1, { x: 0.9 * s, z: 12.6 }, { ziel: { x: 2.6 * s, z: 9.8 }, art: 'topspin' }); },
};
/** kurzer Ball: Gelegenheit zum Netzangriff */
const KURZ: Uebung = {
  ...basis, id: 'anleitung-kurz', name: 'Anleitung', text: '', gegner: { stil: 'konter', lk: 20 },
  aufbau: (r) => { const s = seite(r); return zuspiel({ x: 2.6 * s, z: -12.6 }, 0.8, { x: 0.3 * s, z: 12.5 }, { ziel: { x: 1.4 * s, z: 6.3 }, art: 'slice' }); },
};
/** langer Ball weit in die Ecke, drei Meter neben die Figur: Zeit und Grund zum Loslaufen */
const LAUF: Uebung = {
  ...basis, id: 'anleitung-lauf', name: 'Anleitung', text: '', gegner: { stil: 'konter', lk: 20 },
  aufbau: (r) => { const s = seite(r); return zuspiel({ x: -1.5 * s, z: -12.4 }, 1, { x: -0.6 * s, z: 12.6 }, { ziel: { x: 2.9 * s, z: 10.2 }, art: 'topspin' }); },
};

export interface AnleitungSchritt {
  titel: string;
  /** Textseite: Absätze und Erklärungen */ text?: string[]; liste?: Erklaerung[];
  /** Schritt auf dem Platz */ platz?: { uebung: Uebung; grad: GradId; ziel: Lektion['ziel']; /** Aufgabe in einer Zeile */ kurz: string; aufgabe: string; geschafft: string };
}
export const ANLEITUNG: AnleitungSchritt[] = [
  {
    titel: 'Willkommen im Training',
    text: [
      'Hier spielst du Tennis mit dem Kopf. Du entscheidest: welcher Schlag, wohin, wann ans Netz, wo du stehst. Deine Figur läuft und schlägt.',
      'Die Anleitung zeigt dir alles am echten Platz. Sie dauert etwa fünf Minuten. Du kannst jeden Schritt überspringen und die Anleitung jederzeit beenden. Über den Knopf „Anleitung“ findest du sie später wieder.',
    ],
  },
  {
    titel: 'Schlag und Ziel',
    platz: {
      uebung: LANG, grad: 'einsteiger', ziel: 'schlag', kurz: 'Schlag wählen, dann Ziel antippen',
      aufgabe: 'Wähle unten einen Schlag: Topspin ist der sichere. Tippe dann auf die Hälfte des Gegners. Dorthin spielt deine Figur. Grüne Zonen sind gute Ziele, rote sind schwach.',
      geschafft: 'So geht jeder Schlag: erst die Schlagart, dann das Ziel. Das Spiel wartet, bis du dich entschieden hast. Darunter steht, was der Coach zu deiner Wahl sagt.',
    },
  },
  {
    titel: 'Was der Coach dir sagt',
    liste: [
      { titel: 'Ampel', text: 'Rot heißt verteidigen, Gelb aufbauen, Grün angreifen. Sie zeigt, wie viel du in dieser Lage wagen darfst.' },
      { titel: 'Bewertung', text: 'Nach jedem Schlag bewertet der Coach deine Entscheidung: „Stark entschieden“, „Gute Wahl“, „Geht besser“ oder „Falsche Idee“. Er bewertet die Entscheidung, nicht das Ergebnis. Ein guter Plan bleibt gut, auch wenn der Ball knapp im Aus landet.' },
      { titel: 'Taktik-Wert', text: 'Die Zahl von 0 bis 100 sagt, wie nah deine Wahl an der besten Lösung war. Aus allen Entscheidungen entsteht der Taktik-Wert des Spiels.' },
      { titel: 'Tipp', text: 'Der Lampen-Knopf oben rechts blendet Zielzonen und Empfehlung ein oder aus. Ohne Tipp lernst du mehr.' },
    ],
  },
  {
    titel: 'Ans Netz',
    platz: {
      uebung: KURZ, grad: 'einsteiger', ziel: 'netz', kurz: '„Ans Netz“ einschalten, dann Ziel antippen',
      aufgabe: 'Der Ball kommt kurz. Schalte unten „Ans Netz“ ein. Tippe dann weit hinten in eine Ecke des Gegners. Deine Figur rückt dem Ball nach.',
      geschafft: 'Am Netz nimmst du dem Gegner die Zeit. Das lohnt sich nach einem guten Angriffsball, nicht nach jedem Ball.',
    },
  },
  {
    titel: 'Wo du stehst',
    platz: {
      uebung: LANG, grad: 'einsteiger', ziel: 'stellung', kurz: 'Nach deinem Schlag: eigene Hälfte antippen',
      aufgabe: 'Spiele einen Ball. Danach hält das Spiel an. Tippe dann auf deine eigene Hälfte: Dorthin stellt sich deine Figur. Ein gelber Ring zeigt die Stelle.',
      geschafft: 'Fliegt der Ball zum Gegner, kannst du deine Stellung wählen. Tippst du nichts, stellt sich deine Figur von selbst gut hin. Im echten Spiel hält das Spiel dafür nicht an.',
    },
  },
  {
    titel: 'Übungen und Schwerpunkt',
    platz: {
      uebung: UEBUNGEN[0], grad: 'einsteiger', ziel: 'schwerpunkt', kurz: 'Spiele cross: schräg in die andere Ecke',
      aufgabe: 'Jede Übung hat einen Schwerpunkt. Hier ist es Cross: Dein Partner spielt jeden Ball cross. Spiele auch du cross, also schräg in die andere Ecke. Geht dein Ball longline oder durch die Mitte, ist der Punkt weg.',
      geschafft: 'Halte dich in jeder Übung an den Schwerpunkt. Er steht oben links und in der Karte des Coachs. Eine Übung hat 8 Durchgänge. Ab zwei Sternen bringt sie einen Trainingspunkt für die Club-Tour.',
    },
  },
  {
    titel: 'Drei Schwierigkeitsgrade',
    liste: [
      { titel: 'Einsteiger', text: 'Du entscheidest nur. Laufen und Treffen übernimmt deine Figur. So hast du bis jetzt gespielt.' },
      { titel: 'Fortgeschritten', text: 'Du triffst den Ball selbst: Nach deiner Entscheidung tippst du im richtigen Moment. Das probierst du im nächsten Schritt aus.' },
      { titel: 'Profi', text: 'Du läufst auch selbst los: Sobald der Gegner schlägt, tippst du auf deine Hälfte. Das kommt im übernächsten Schritt.' },
      { titel: 'Gut zu wissen', text: 'Du wählst den Grad auf der Startseite. Er gilt für Training, Coaching und Match. Sterne und Trainingspunkte gibt es auf jedem Grad nach denselben Regeln.' },
    ],
  },
  {
    titel: 'Selbst treffen',
    platz: {
      uebung: LANG, grad: 'fortgeschritten', ziel: 'timing', kurz: 'Ziel antippen, dann im Moment tippen',
      aufgabe: 'Wähle Schlag und Ziel wie bisher. Dann erscheint unten ein Kreis, und ein gelber Ring schrumpft darauf zu. Tippe auf den Kreis oder auf den Platz (Leertaste), wenn der Ring den Kreis erreicht.',
      geschafft: 'Gutes Timing macht den Ball schneller und genauer. Zu früh oder zu spät wird er kürzer, langsamer und ungenauer. Tippst du gar nicht, geht der Ball mit dem Rahmen ins Netz.',
    },
  },
  {
    titel: 'Selbst loslaufen',
    platz: {
      uebung: LAUF, grad: 'profi', ziel: 'lauf', kurz: 'Sofort eigene Hälfte antippen: Seite des Balls',
      aufgabe: 'Gleich nach „Los geht es“ schlägt dein Partner. Dann sofort: Tippe auf deine Hälfte, auf die Seite, auf die der Ball kommt (Pfeiltaste links oder rechts). Der kleine Ring zeigt, wo der Ball landet. Erst dann läuft deine Figur los.',
      geschafft: 'Früh gestartet triffst du in Ruhe. Spät gestartet triffst du im Strecken, dann wird dein Schlag schwächer. Gar nicht gestartet ist der Ball vorbei. Schnelle Bälle und den Return nimmt deine Figur von selbst.',
    },
  },
  { titel: 'Die Club-Tour in Kürze', text: ['Das Training gehört zur Club-Tour. So läuft sie:'], liste: TOUR_ABLAUF },
  { titel: 'So wird dein Spieler stärker', liste: TOUR_STAERKE },
  {
    titel: 'Los geht es',
    text: [
      'Das war alles. Wähle auf der Startseite deinen Schwierigkeitsgrad und eine Übung, ein Coaching oder ein Match.',
      'Die Anleitung findest du jederzeit über den Knopf „Anleitung“ wieder. Wie die Club-Tour funktioniert, steht auch oben rechts unter „So funktioniert die Club-Tour“.',
    ],
  },
];
