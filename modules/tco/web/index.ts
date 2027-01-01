import { nachSeite } from '@core/nachladen';
import { claudeVerbrauch } from '@core/pages/einstellungen/ClaudeVerbrauch';
import type { WebModule } from '@core/platform';
import { ZahlartWaechter } from './halle/ZahlartWaechter';
import { RollenabgleichKnopf } from './benutzer/Rollenabgleich';
import { Ablage } from './upload/Ablage';
import { tcoZusatz } from './dashboard/ArbeitsvorratZusatz';
import { NaechsteTermine } from './kalender/NaechsteTermine';
import { nurMitglied } from './kalender/nurMitglied';
import { FotoWaechter } from './mitglieder/FotoWaechter';
import { BuchungssperreWaechter } from './platz/Buchungssperre';
import { api } from '@core/api';
import type { BenutzerAktivitaet, EinstellungsGruppe, TileKpi } from '@core/platform';
import { H, TCO, eur } from './util';
import { claudeKachel } from './claudeKachel';

// Kapitel der Einstellungen, Abschnitte der Schnittstellen, öffentliche Seiten und weitere Seiten: ebenfalls erst bei Bedarf
// (Geräte-Prüfung 08.12.2026 – sie hielten ihre ganze App im Startpaket fest)
/** Fachkapitel der Einstellungen (Issue 680) – die Abschnitte stehen unten in „einstellungen“ */
const G_HALLE: EinstellungsGruppe = { id: 'g-tennishalle', text: 'Tennishalle', icon: 'building' };
const G_FINANZEN: EinstellungsGruppe = { id: 'g-finanzen', text: 'Finanzen', icon: 'loan' };
const G_CLUBHAUS: EinstellungsGruppe = { id: 'g-clubhaus', text: 'Clubhaus und Verzehr', icon: 'meal' };
const G_MITGLIEDER: EinstellungsGruppe = { id: 'g-mitglieder', text: 'Mitglieder', icon: 'group-2' };
const Aktivitaet = nachSeite(() => import('./benutzer/Aktivitaet'), 'Aktivitaet');
const MailtexteKapitel = nachSeite(() => import('./einstellungen/Mailtexte'), 'MailtexteKapitel');
const Kontenfindung = nachSeite(() => import('./einstellungen/Kontenfindung'), 'Kontenfindung');
const FoerderungKapitel = nachSeite(() => import('./einstellungen/Foerderung'), 'FoerderungKapitel');
const UnterlagenKapitel = nachSeite(() => import('./unterlagen/Vereinsunterlagen'), 'UnterlagenKapitel');
const OnlineZahlungKapitel = nachSeite(() => import('./zahlung/OnlineZahlung'), 'OnlineZahlungKapitel');
const ZahlungslaufKapitel = nachSeite(() => import('./zahlungslauf/Zahlungslauf'), 'ZahlungslaufKapitel');
const ZahlungErgebnis = nachSeite(() => import('./zahlung/ZahlungErgebnis'), 'ZahlungErgebnis');
const ImportTab = nachSeite(() => import('./Stammdaten'), 'ImportTab');
const VereinFinanzen = nachSeite(() => import('./Stammdaten'), 'VereinFinanzen');
const VereinFiPaperless = nachSeite(() => import('./Stammdaten'), 'VereinFiPaperless');
const VereinHalle = nachSeite(() => import('./Stammdaten'), 'VereinHalle');
const VereinHalleVersand = nachSeite(() => import('./Stammdaten'), 'VereinHalleVersand');
const VereinLogo = nachSeite(() => import('./Stammdaten'), 'VereinLogo');
const VereinTab = nachSeite(() => import('./Stammdaten'), 'VereinTab');
const ZuVereinEinstellungen = nachSeite(() => import('./Stammdaten'), 'ZuVereinEinstellungen');
const GlaeubigerKapitel = nachSeite(() => import('./soll/Sollstellung'), 'GlaeubigerKapitel');
const Sollstellung = nachSeite(() => import('./soll/Sollstellung'), 'Sollstellung');
const Clubhaus = nachSeite(() => import('./clubhaus/Clubhaus'), 'Clubhaus');
const ClubhausKapitel = nachSeite(() => import('./clubhaus/Clubhaus'), 'ClubhausKapitel');
const ClubhausPaperless = nachSeite(() => import('./clubhaus/Clubhaus'), 'ClubhausPaperless');
const Verzehrbuch = nachSeite(() => import('./verzehr/Verzehrbuch'), 'Verzehrbuch');
const VerzehrKapitel = nachSeite(() => import('./verzehr/Verzehrbuch'), 'VerzehrKapitel');
const DashboardPage = nachSeite(() => import('./dashboard/Dashboard'), 'DashboardPage');
const Jubilaeen = nachSeite(() => import('./jubilaeen/Jubilaeen'), 'Jubilaeen');
const JubilaeenKapitel = nachSeite(() => import('./jubilaeen/Jubilaeen'), 'JubilaeenKapitel');
const TurnierAnmeldung = nachSeite(() => import('./turnier/TurnierAnmeldung'), 'TurnierAnmeldung');
const TurnierLive = nachSeite(() => import('./turnier/TurnierLive'), 'TurnierLive');
const FotoLink = nachSeite(() => import('./mitglieder/FotoLink'), 'FotoLink');
const UmfrageLink = nachSeite(() => import('./umfragen/UmfrageLink'), 'UmfrageLink');
const TurnierMein = nachSeite(() => import('./turnier/TurnierMein'), 'TurnierMein');
const SpassPlatz = nachSeite(() => import('./turnier/spass/SpassPlatz'), 'SpassPlatz');
const Bestandsmeldung = nachSeite(() => import('./lsvs/Bestandsmeldung'), 'Bestandsmeldung');
const LsvsKapitel = nachSeite(() => import('./lsvs/Bestandsmeldung'), 'LsvsKapitel');
const ZuwendungKapitel = nachSeite(() => import('./zuwendung/ZuwendungKapitel'), 'ZuwendungKapitel');
const Beitritt = nachSeite(() => import('./antrag/Beitritt'), 'Beitritt');
const Schnuppertraining = nachSeite(() => import('./schnupper/Schnuppertraining'), 'Schnuppertraining');
const RegistrierungBestaetigen = nachSeite(() => import('./platz/RegistrierungBestaetigen'), 'RegistrierungBestaetigen');
const Einladung = nachSeite(() => import('./mitglieder/Einladung'), 'Einladung');
const HaushaltKapitel = nachSeite(() => import('./haushalt/Einstellungen'), 'HaushaltKapitel');
const Instandhaltung = nachSeite(() => import('./instandhaltung/Instandhaltung'), 'Instandhaltung');
const InstandhaltungKapitel = nachSeite(() => import('./instandhaltung/Instandhaltung'), 'InstandhaltungKapitel');
const InstandhaltungPaperless = nachSeite(() => import('./instandhaltung/Instandhaltung'), 'InstandhaltungPaperless');
const Hallenschluessel = nachSeite(() => import('./schluessel/Hallenschluessel'), 'Hallenschluessel');
const SchluesselKapitel = nachSeite(() => import('./schluessel/Hallenschluessel'), 'SchluesselKapitel');
const SchluesselQuittung = nachSeite(() => import('./schluessel/SchluesselQuittung'), 'SchluesselQuittung');
const AufgabeLink = nachSeite(() => import('./vorstand/AufgabeLink'), 'AufgabeLink');
const Notfall = nachSeite(() => import('./handbuch/Notfall'), 'Notfall');
const MahnKapitel = nachSeite(() => import('./mahnung/Mahnwesen'), 'MahnKapitel');
const Mahnwesen = nachSeite(() => import('./mahnung/Mahnwesen'), 'Mahnwesen');
const Datenauskunft = nachSeite(() => import('./datenauskunft/Datenauskunft'), 'Datenauskunft');
const DatenauskunftKapitel = nachSeite(() => import('./datenauskunft/Datenauskunft'), 'DatenauskunftKapitel');
const VorstandKapitel = nachSeite(() => import('./vorstand/Einstellungen'), 'VorstandKapitel');
const PlatzBenachrichtigungKapitel = nachSeite(() => import('./platz/Benachrichtigungen'), 'PlatzBenachrichtigungKapitel');
const Datenquellen = nachSeite(() => import('./werte/Datenquellen'), 'Datenquellen');

// Seiten der Apps: erst beim Öffnen geladen (web/src/nachladen.ts) – nur Komponenten, die ausschließlich als Route dienen
const Hallenabrechnung = nachSeite(() => import('./Hallenabrechnung'), 'Hallenabrechnung');
const HallenLastschrift = nachSeite(() => import('./halle/HallenLastschrift'), 'HallenLastschrift');
const HallenAuswertung = nachSeite(() => import('./halle/HallenAuswertung'), 'HallenAuswertung');
const FiBelege = nachSeite(() => import('./fi/FiBelege'), 'FiBelege');
const Jugendtraining = nachSeite(() => import('./jt/Jugendtraining'), 'Jugendtraining');
const MeinVerzehr = nachSeite(() => import('./verzehr/MeinVerzehr'), 'MeinVerzehr');
const Theke = nachSeite(() => import('./verzehr/Theke'), 'Theke');
const Kalender = nachSeite(() => import('./kalender/Kalender'), 'Kalender');
const BilderPerson = nachSeite(() => import('./kalender/BilderPerson'), 'BilderPerson');
const BilderHochladen = nachSeite(() => import('./kalender/BilderHochladen'), 'BilderHochladen');
const Handbuch = nachSeite(() => import('./handbuch/Handbuch'), 'Handbuch');
const Checklisten = nachSeite(() => import('./checklisten/Checklisten'), 'Checklisten');
const Trainingsplan = nachSeite(() => import('./trainingsplan/Trainingsplan'), 'Trainingsplan');
const TrainingsplanAnsicht = nachSeite(() => import('./trainingsplan/Trainingsplan'), 'TrainingsplanAnsicht');
const Vorstand = nachSeite(() => import('./vorstand/Vorstand'), 'Vorstand');
const Sitzung = nachSeite(() => import('./vorstand/Sitzung'), 'Sitzung');
const AnwesenheitScan = nachSeite(() => import('./vorstand/Anwesenheit'), 'AnwesenheitScan');
const ProtokollSignieren = nachSeite(() => import('./vorstand/Signatur'), 'ProtokollSignieren');
const BeschlussScan = nachSeite(() => import('./vorstand/BeschlussQr'), 'BeschlussScan');
const UmlaufSeite = nachSeite(() => import('./vorstand/Umlauf'), 'UmlaufSeite');
const Prozessplan = nachSeite(() => import('./prozessplan/Prozessplan'), 'Prozessplan');
const Fanshop = nachSeite(() => import('./Fanshop'), 'Fanshop');
const Mitglieder = nachSeite(() => import('./mitglieder/Mitglieder'), 'Mitglieder');
const Gruppen = nachSeite(() => import('./gruppen/Gruppen'), 'Gruppen');
const Altersklassen = nachSeite(() => import('./gruppen/Altersklassen'), 'Altersklassen');
const Rundschreiben = nachSeite(() => import('./rundschreiben/Rundschreiben'), 'Rundschreiben');
const Dokumentensuche = nachSeite(() => import('./dokumentsuche/Dokumentensuche'), 'Dokumentensuche');
// eingebettete Paperless-Suche im Linkdialog der Anlagen (AnlagenRahmen) – erst beim Öffnen geladen
const LinkSuche = nachSeite(() => import('./dokumentsuche/LinkSuche'), 'LinkSuche');
const Umfragen = nachSeite(() => import('./umfragen/Umfragen'), 'Umfragen');
const Ideenbox = nachSeite(() => import('./ideen/Ideenbox'), 'Ideenbox');
const HalleScan = nachSeite(() => import('./tennis/tour/HalleScan'), 'HalleScan');
const Tour = nachSeite(() => import('./tennis/tour/Tour'), 'Tour');
const Einarbeitung = nachSeite(() => import('./einarbeitung/Einarbeitung'), 'Einarbeitung');
const MeinEinarbeitungsplan = nachSeite(() => import('./einarbeitung/MeinEinarbeitungsplan'), 'MeinEinarbeitungsplan');
const MeineUmfragen = nachSeite(() => import('./umfragen/MeineUmfragen'), 'MeineUmfragen');
const Veroeffentlichen = nachSeite(() => import('./veroeffentlichen/Veroeffentlichen'), 'Veroeffentlichen');
const Praesentationen = nachSeite(() => import('./praesentation/Praesentationen'), 'Praesentationen');
const SpielerdatenApp = nachSeite(() => import('./sport/SpielerdatenApp'), 'SpielerdatenApp');
const ZuNuligaAustritten = nachSeite(() => import('./sport/SpielerdatenApp'), 'ZuNuligaAustritten');
const Spielberichte = nachSeite(() => import('./sport/Spielberichte'), 'Spielberichte');
const Spielbericht = nachSeite(() => import('./sport/Spielbericht'), 'Spielbericht');
const MeineMannschaftsmeldung = nachSeite(() => import('./mannschaftsmeldung/MeineMannschaftsmeldung'), 'MeineMannschaftsmeldung');
const Anmeldematrix = nachSeite(() => import('./mannschaftsmeldung/Anmeldematrix'), 'Anmeldematrix');
const DoppelCheck = nachSeite(() => import('./doppel/DoppelCheck'), 'DoppelCheck');
const Rueckmeldungen = nachSeite(() => import('./rueckmeldungen/Rueckmeldungen'), 'Rueckmeldungen');
const SpielpartnerFinden = nachSeite(() => import('./spielpartner/SpielpartnerFinden'), 'SpielpartnerFinden');
const Arbeitsstunden = nachSeite(() => import('./arbeitsstunden/Arbeitsstunden'), 'Arbeitsstunden');
const MeineArbeitsstunden = nachSeite(() => import('./arbeitsstunden/MeineArbeitsstunden'), 'MeineArbeitsstunden');
const MeineAufgaben = nachSeite(() => import('./vorstand/MeineAufgaben'), 'MeineAufgaben');
const Gutscheine = nachSeite(() => import('./gutschein/Gutscheine'), 'Gutscheine');
const MeineGutscheine = nachSeite(() => import('./gutschein/MeineGutscheine'), 'MeineGutscheine');
const Turniere = nachSeite(() => import('./turnier/Turniere'), 'Turniere');
const TurnierDetail = nachSeite(() => import('./turnier/TurnierDetail'), 'TurnierDetail');
const MeineTurniere = nachSeite(() => import('./turnier/MeineTurniere'), 'MeineTurniere');
const Analyse = nachSeite(() => import('./analyse/Analyse'), 'Analyse');
const Zuwendung = nachSeite(() => import('./zuwendung/Zuwendung'), 'Zuwendung');
const Teilnehmer = nachSeite(() => import('./teilnehmer/Teilnehmer'), 'Teilnehmer');
const Upload = nachSeite(() => import('./upload/Upload'), 'Upload');
const Beitraege = nachSeite(() => import('./beitraege/Beitraege'), 'Beitraege');
const Forecast = nachSeite(() => import('./forecast/Forecast'), 'Forecast');
const Finanz = nachSeite(() => import('./finanz/Finanz'), 'Finanz');
const Konten = nachSeite(() => import('./konten/Konten'), 'Konten');
const Produkte = nachSeite(() => import('./produkte/Produkte'), 'Produkte');
const ZuHallenpreisen = nachSeite(() => import('./produkte/Produkte'), 'ZuHallenpreisen');
const Mitgliedsantraege = nachSeite(() => import('./antrag/Mitgliedsantraege'), 'Mitgliedsantraege');
const SchnupperVerwaltung = nachSeite(() => import('./schnupper/SchnupperVerwaltung'), 'SchnupperVerwaltung');
const ZugaengeApp = nachSeite(() => import('./platz/ZugaengeApp'), 'ZugaengeApp');
const MeineDatenApp = nachSeite(() => import('./platz/MeineDaten'), 'MeineDatenApp');
const MeineZeitenApp = nachSeite(() => import('./projekte/MeineZeitenApp'), 'MeineZeitenApp');
const Jahresabschluss = nachSeite(() => import('./abschluss/Jahresabschluss'), 'Jahresabschluss');
const Kassenpruefung = nachSeite(() => import('./kassenpruefung/Kassenpruefung'), 'Kassenpruefung');
const Haushaltsplan = nachSeite(() => import('./haushalt/Haushaltsplan'), 'Haushaltsplan');
const Projektplanung = nachSeite(() => import('./projekte/Projektplanung'), 'Projektplanung');
const PlatzBuchen = nachSeite(() => import('./platz/PlatzBuchen'), 'PlatzBuchen');
const Platzverwaltung = nachSeite(() => import('./platz/Platzverwaltung'), 'Platzverwaltung');
const Serienbuchung = nachSeite(() => import('./platz/Serienbuchung'), 'Serienbuchung');
const Dokumenteneingang = nachSeite(() => import('./eingang/Dokumenteneingang'), 'Dokumenteneingang');
const SchadenMelden = nachSeite(() => import('./instandhaltung/SchadenMelden'), 'SchadenMelden');
const Ausleihe = nachSeite(() => import('./verleih/Ausleihe'), 'Ausleihe');
const Fundsachen = nachSeite(() => import('./fundsachen/Fundsachen'), 'Fundsachen');
const Zaehlerstaende = nachSeite(() => import('./zaehler/Zaehlerstaende'), 'Zaehlerstaende');
const ZaehlerDetail = nachSeite(() => import('./zaehler/ZaehlerDetail'), 'ZaehlerDetail');
const ZaehlerErfassen = nachSeite(() => import('./zaehler/ZaehlerErfassen'), 'ZaehlerErfassen');
const Onlinezahlungen = nachSeite(() => import('./zahlung/Onlinezahlungen'), 'Onlinezahlungen');
const Zahlungslauf = nachSeite(() => import('./zahlungslauf/Zahlungslauf'), 'Zahlungslauf');
const Zahlungsauswertung = nachSeite(() => import('./zahlung/Onlinezahlungen'), 'Zahlungsauswertung');
const Inventar = nachSeite(() => import('./inventar/Inventar'), 'Inventar');
const Sponsoren = nachSeite(() => import('./sponsoren/Sponsoren'), 'Sponsoren');
const Auswertungen = nachSeite(() => import('./auswertungen/Auswertungen'), 'Auswertungen');
const Cockpits = nachSeite(() => import('./cockpit/Cockpits'), 'Cockpits');

// Kennzahlen der Startseitenkacheln (nutzen vorhandene Lese-Endpunkte)
const kpiMitglieder = async (): Promise<TileKpi> => {
  const l = await api.get<{ anzahl: Record<string, number> }>(`${TCO}/mitglieder/liste?status=AKTIV`);
  return { value: String(l.anzahl.AKTIV ?? 0), label: 'aktive Mitglieder' };
};
const kpiEingang = async (): Promise<TileKpi> => {
  const l = await api.get<{ offen: { pruefen: number; fehler: number } }>(`${TCO}/eingang/vorgaenge?status=fehler`);
  const n = l.offen.pruefen + l.offen.fehler;
  return { value: String(n), label: 'zu prüfen', state: l.offen.fehler ? 'Negative' : n ? 'Critical' : 'Positive' };
};
const kpiSchaden = async (): Promise<TileKpi> => {
  const l = await api.get<{ zeilen: { auswirkung: string }[] }>(`${TCO}/instandhaltung?filter=OFFEN`);
  const sicher = l.zeilen.some((z) => z.auswirkung === 'SICHERHEIT');
  return { value: String(l.zeilen.length), label: 'offen', state: sicher ? 'Negative' : l.zeilen.length ? 'Critical' : 'Positive' };
};
// Zählerstände: Zähler, deren Ablesung überfällig ist (letzte Ablesung + Intervall überschritten)
const kpiZaehler = async (): Promise<TileKpi> => {
  const l = await api.get<{ zeilen: { aktiv: boolean; kennzahlen: { ueberfaellig: boolean } }[] }>(`${TCO}/zaehler`);
  const n = l.zeilen.filter((z) => z.aktiv && z.kennzahlen.ueberfaellig).length;
  return { value: String(n), label: n === 1 ? 'Ablesung überfällig' : 'Ablesungen überfällig', state: n > 0 ? 'Negative' : 'Positive' };
};
// Offene Rechnungen und gespielte Stunden – künftige Buchungen zählen nicht, sie ändern sich noch (Torsten, 31.12.2026)
const kpiHalle = async (): Promise<TileKpi> => {
  const l = await api.get<{ personen: unknown[]; gesamtOffenHeute: number }>(`${H}/personen?status=1,2,3,5&buchungen=1`);
  return { value: eur(l.gesamtOffenHeute), label: 'offen bis heute', state: l.gesamtOffenHeute > 0 ? 'Critical' : 'Positive' };
};
// Platzampel (#805): wie viele Plätze bespielbar sind – nur Freiplätze, die heute laut Verfügbarkeit geöffnet sind
const kpiAmpel = async (): Promise<TileKpi> => {
  const l = (await api.get<{ farbe: string; art: string; geschlossen: string | null }[]>(`${TCO}/platz-ampel`)).filter((p) => p.art === 'FREI' && !p.geschlossen);
  if (!l.length) throw new Error('keine Freiplätze');
  const rot = l.filter((p) => p.farbe === 'ROT').length;
  const gelb = l.filter((p) => p.farbe === 'GELB').length;
  return { value: `${l.length - rot} von ${l.length}`, label: rot ? `bespielbar · ${rot} gesperrt` : gelb ? `bespielbar · ${gelb} eingeschränkt` : 'Freiplätze bespielbar',
    state: rot ? 'Negative' : gelb ? 'Critical' : 'Positive' };
};
// aktueller Saldo gegenüber der Wirtin (positiv = zugunsten des Vereins); der Server rechnet die Einzahlungen bei jedem Abruf neu aus FI
const kpiClubhaus = async (): Promise<TileKpi> => {
  const s = await api.get<{ saldo: number; wirt: string }>(`${TCO}/clubhaus/saldo`);
  if (s.saldo < 0) return { value: eur(-s.saldo), label: `Saldo zugunsten ${s.wirt}`, state: 'Information' };
  return { value: eur(s.saldo), label: s.saldo > 0 ? 'Saldo zugunsten Verein' : 'Saldo ausgeglichen', state: s.saldo > 0 ? 'Critical' : 'Positive' };
};

// überschrittene Budgets des laufenden Jahres (nur gegen einen beschlossenen Plan; Funktion „tco.haushalt.ueberwachung“)
const kpiHaushalt = async (): Promise<TileKpi> => {
  const k = await api.get<{ jahr: number; aktiv: boolean; plan: boolean; ueberschritten: number; beobachten: number }>(`${TCO}/haushalt/kennzahl`);
  if (!k.aktiv || !k.plan) return { value: '–', label: k.aktiv ? `kein beschlossener Plan ${k.jahr}` : 'Überwachung abgeschaltet' };
  return { value: String(k.ueberschritten), label: k.ueberschritten === 1 ? 'Budget überschritten' : 'Budgets überschritten', state: k.ueberschritten ? 'Negative' : k.beobachten ? 'Critical' : 'Positive' };
};

// Anzahlen für weitere Kacheln (Wunsch Torsten 15.12.2026) – je Kachel der Lese-Endpunkt der App, also mit deren Recht und Sicht
const anzahl = (n: number, eins: string, mehr: string, state?: TileKpi['state']): TileKpi => ({ value: String(n), label: n === 1 ? eins : mehr, state });
const offenState = (n: number): TileKpi['state'] => (n ? 'Critical' : 'Positive');

// Meine Aufgaben: offene und in Arbeit befindliche Schritte des angemeldeten Benutzers
const kpiMeineAufgaben = async (): Promise<TileKpi> => {
  const d = await api.get<{ schritte: { status: string }[] }>(`${TCO}/vorstand/meine/schritte`);
  const n = d.schritte.filter((s) => s.status === 'OFFEN' || s.status === 'IN_ARBEIT').length;
  return anzahl(n, 'offene Aufgabe', 'offene Aufgaben', offenState(n));
};
// Ankommen im Verein: Neumitglieder mit offenem Plan, davon mit Hinweis (nach Wochen nichts erledigt, nie gebucht)
const kpiAnkommen = async (): Promise<TileKpi> => {
  const d = await api.get<{ plaene: { ausgetreten: boolean; hinweise: string[]; fortschritt: { erledigt: number; gesamt: number } }[] }>(`${TCO}/einarbeitung`);
  const offen = d.plaene.filter((p) => !p.ausgetreten && p.fortschritt.erledigt < p.fortschritt.gesamt);
  const still = offen.filter((p) => p.hinweise.length).length;
  return still ? anzahl(still, 'ohne Fortschritt', 'ohne Fortschritt', 'Critical') : anzahl(offen.length, 'kommt an', 'kommen an', 'None');
};
// Meine Gutscheine: eingelöste Gutscheine mit Restguthaben, die noch nicht abgelaufen sind
const kpiMeineGutscheine = async (): Promise<TileKpi> => {
  const d = await api.get<{ gutscheine: { rest: number; abgelaufen: boolean; status: string }[] }>(`${TCO}/gutscheine/meine`);
  const n = d.gutscheine.filter((g) => g.status !== 'STORNIERT' && !g.abgelaufen && g.rest > 0).length;
  return anzahl(n, 'mit Guthaben', 'mit Guthaben', n ? 'Positive' : 'None');
};
// Mitgliedsanträge im Eingang (noch nicht übernommen oder abgelehnt)
const kpiAntraege = async (): Promise<TileKpi> => {
  const l = await api.get<unknown[]>(`${TCO}/mitgliedsantraege?status=EINGANG`);
  return anzahl(l.length, 'Antrag im Eingang', 'Anträge im Eingang', offenState(l.length));
};
// Zugänge: offene Registrierungen von Mitgliedern und Hallennutzern – je nach Recht nur der Teil, den der Benutzer sieht
const kpiZugaenge = async (): Promise<TileKpi> => {
  const r = await Promise.allSettled([
    api.get<unknown[]>(`${TCO}/registrierungen/mitglieder?status=OFFEN`),
    api.get<unknown[]>(`${TCO}/platz/admin/registrierungen?status=OFFEN`),
  ]);
  const ok = r.filter((x): x is PromiseFulfilledResult<unknown[]> => x.status === 'fulfilled');
  if (!ok.length) throw new Error('keine Registrierungen lesbar');
  const n = ok.reduce((s, x) => s + x.value.length, 0);
  return anzahl(n, 'zur Bestätigung', 'zur Bestätigung', offenState(n));
};
// Teilnehmer Jugendtraining der laufenden Saison (Server nimmt ohne Angabe die aktuelle Saison)
const kpiTeilnehmer = async (): Promise<TileKpi> => {
  const l = await api.get<{ teilnehmer: unknown[] }>(`${TCO}/teilnehmer`);
  return anzahl(l.teilnehmer.length, 'Teilnehmer', 'Teilnehmer');
};
// Schnuppertraining: offene Anmeldungen, kritisch, solange neue noch nicht kontaktiert sind
const kpiSchnupper = async (): Promise<TileKpi> => {
  const d = await api.get<{ zeilen: { status: string }[] }>(`${TCO}/schnuppertraining?filter=OFFEN`);
  const neu = d.zeilen.some((z) => z.status === 'NEU');
  return anzahl(d.zeilen.length, 'offene Anmeldung', 'offene Anmeldungen', neu ? 'Critical' : 'None');
};
// Gutscheine (Halle): gültige mit Restguthaben; kritisch, solange Bestellungen auf Zahlung warten
const kpiGutscheine = async (): Promise<TileKpi> => {
  const d = await api.get<{ gutscheine: { rest: number; abgelaufen: boolean; status: string }[] }>(`${TCO}/gutscheine`);
  const n = d.gutscheine.filter((g) => (g.status === 'AUSGESTELLT' || g.status === 'EINGELOEST') && !g.abgelaufen && g.rest > 0).length;
  const bestellt = d.gutscheine.filter((g) => g.status === 'BESTELLT').length;
  if (bestellt) return anzahl(bestellt, 'wartet auf Zahlung', 'warten auf Zahlung', 'Critical');
  return anzahl(n, 'gültiger Gutschein', 'gültige Gutscheine');
};
// Projekte: alle, die weder abgeschlossen noch abgelehnt sind
const kpiProjekte = async (): Promise<TileKpi> => {
  const l = await api.get<{ projekte: { status: string }[] }>(`${TCO}/projekte`);
  const n = l.projekte.filter((p) => p.status !== 'ABGESCHLOSSEN' && p.status !== 'ABGELEHNT').length;
  return anzahl(n, 'laufendes Projekt', 'laufende Projekte');
};
// Zuwendungsbestätigungen: offene Spender aus dem Vorschlag – im ersten Halbjahr für das Vorjahr (wie die App selbst)
const kpiZuwendung = async (): Promise<TileKpi> => {
  const h = new Date();
  const jahr = h.getMonth() < 6 ? h.getFullYear() - 1 : h.getFullYear();
  const v = await api.get<{ anzahl_offen: number }>(`${TCO}/zuwendung/vorschlag?jahr=${jahr}`);
  return anzahl(v.anzahl_offen, `offen ${jahr}`, `offen ${jahr}`, offenState(v.anzahl_offen));
};
// Sponsoren: aktive Sponsoren
const kpiSponsoren = async (): Promise<TileKpi> => {
  const d = await api.get<{ sponsoren: { aktiv: boolean }[] }>(`${TCO}/sponsoren`);
  const n = d.sponsoren.filter((s) => s.aktiv).length;
  return anzahl(n, 'aktiver Sponsor', 'aktive Sponsoren');
};

/** TC Oberthal – Vereinsportal (Port der abap2UI5-Apps) */
const mod: WebModule = {
  id: 'tco',
  name: 'TC Oberthal',
  icon: 'badge',
  // Ablagefeld unten in der Navigation: Dateien hineinziehen → Paperless (mit Voreinstellung)
  sideWidgets: [{ component: Ablage, permission: 'tco.upload:execute' }],
  anlagenLinkSuche: { knopf: 'Paperless-Dokument verknüpfen', icon: 'search', permission: 'tco.dokumentsuche:display', component: LinkSuche },
  // Buchungssperre aus dem Mahnwesen: Hinweis nach der Anmeldung, der bestätigt werden muss
  waechter: [
    { component: BuchungssperreWaechter, permission: 'tco.platzbuchung:edit' },
    // Hallen-Lastschrift: einmalige Frage nach der Zahlart der Hallenrechnungen (nur eingeschaltet und bei Hallenbuchern)
    { component: ZahlartWaechter, permission: 'tco.platzbuchung:edit' },
    // Foto-Einwilligung: einmalige Frage an Mitglieder, die noch nie geantwortet haben (für sich und ihre Kinder)
    { component: FotoWaechter, permission: 'tco.meinedaten:edit' },
  ],
  // Arbeitsvorrat der Startseite (#232, V2): Knopf „Zahlungsdaten“ an Einträgen „Überweisung an Einreicher“, „Bearbeiten“ an Kündigungen.
  // Den Hinweis „n neu“ zeigt der Kern am Menüeintrag „Start“ (web/src/arbeitsvorrat.tsx).
  arbeitsvorratZusatz: tcoZusatz,
  // Mitglieder ohne Vereinsfunktion sehen statt des Arbeitsvorrats die nächsten Termine ihrer Gruppen
  arbeitsvorratErsatz: { component: NaechsteTermine, permission: 'tco.kalender:anmelden', fuer: nurMitglied },
  // Kapitel „TC Oberthal“ der App Einstellungen (Administration → Einstellungen, #232 E1) – weitere Kapitel (Tennishalle, Clubhaus,
  // Finanzen, Instandhaltung) folgen je Fachbereich
  // Abschnitte in der App Schnittstellen (Administration → Schnittstellen, #232 S1/S4)
  schnittstellen: [
    // Paperless-Felder, die bisher in den Fach-Apps standen: zur Schnittstelle, in den Block des Vereins
    { reiter: 'Paperless', id: 'fi', text: 'Finanzen: offene Belege', permission: 'tco.stammdaten:edit', component: VereinFiPaperless },
    { reiter: 'Paperless', id: 'clubhaus', text: 'Clubhaus: Abrechnung', permission: 'tco.clubhaus:edit', component: ClubhausPaperless },
    { reiter: 'Paperless', id: 'instandhaltung', text: 'Instandhaltung: Dokumente zur Auswahl', permission: 'tco.instandhaltung:admin', component: InstandhaltungPaperless },
    { reiter: 'SAP', id: 'sap', text: 'Übernahme aus SAP', permission: 'tco.import:execute', component: ImportTab },
  ],
  benutzerAktionen: [{ component: RollenabgleichKnopf, permission: 'core.users:edit' }],
  benutzerAktivitaet: {
    liste: () => api.get<BenutzerAktivitaet>(`${TCO}/benutzer/aktivitaet`), component: Aktivitaet,
    permission: 'tco.halle:display|tco.platz:admin|tco.gutschein:display',
  },
  logos: [{ id: 'kopfband', text: 'Kopfband (weiß auf Orange)', permission: 'tco.stammdaten:edit', component: VereinLogo }],
  // Fachkapitel (Issue 680): Abschnitte mit derselben Gruppe stehen als ein Kapitel in der Liste. Jeder Abschnitt behält sein
  // Recht und seine Adresse – Absprünge aus den Fach-Apps (einstellungLink) bleiben gültig, keine Rechte ändern sich.
  einstellungen: [
    { id: 'verein', text: 'Verein und Bank', icon: 'group', permission: 'tco.stammdaten:edit', component: VereinTab },
    // Register der wichtigen Dokumente (Freistellungsbescheid, Satzung …) – Ablage in Paperless, Auswahl als Anlage im Förderschreiben
    { id: 'unterlagen', text: 'Vereinsunterlagen', icon: 'documents', permission: 'tco.unterlagen:display', component: UnterlagenKapitel },
    // --- Tennishalle
    { id: 'tennishalle', text: 'Abrechnung', icon: 'building', permission: 'tco.stammdaten:edit', component: VereinHalle, gruppe: G_HALLE },
    // Sammelversand der Hallenrechnungen als Job: Mindestbetrag, Probelauf, Absender, Text
    { id: 'rechnungsversand', text: 'Rechnungsversand', icon: 'email', permission: 'tco.stammdaten:edit', component: VereinHalleVersand, gruppe: G_HALLE },
    { id: 'platzbuchung', text: 'Platzbuchung: Benachrichtigungen', icon: 'bell', permission: 'tco.platz:admin', component: PlatzBenachrichtigungKapitel, gruppe: G_HALLE },
    { id: 'hallenschluessel', text: 'Hallenschlüssel', icon: 'key', permission: 'tco.schluessel:admin', component: SchluesselKapitel, gruppe: G_HALLE },
    // --- Finanzen
    { id: 'finanzen', text: 'Konten und Bank', icon: 'loan', permission: 'tco.stammdaten:edit', component: VereinFinanzen, gruppe: G_FINANZEN },
    { id: 'beitragseinzug', text: 'Beitragseinzug', icon: 'money-bills', permission: 'tco.soll:glaeubiger', component: GlaeubigerKapitel, gruppe: G_FINANZEN },
    { id: 'mahnwesen', text: 'Mahnwesen', icon: 'monitor-payments', permission: 'tco.mahnung:admin', component: MahnKapitel, gruppe: G_FINANZEN },
    // Online-Zahlung (SumUp, PayPal): Anbieter, Verrechnungskonten, Ziele – und die Übersicht der Zahlversuche mit Klärungsfällen
    { id: 'onlinezahlung', text: 'Online-Zahlung', icon: 'credit-card', permission: 'tco.onlinezahlung:admin', component: OnlineZahlungKapitel, gruppe: G_FINANZEN },
    { id: 'zuwendung', text: 'Zuwendungsbestätigungen', icon: 'signature', permission: 'tco.zuwendung:admin', component: ZuwendungKapitel, gruppe: G_FINANZEN },
    { id: 'haushalt', text: 'Haushaltsplan', icon: 'expense-report', permission: 'tco.haushalt:admin', component: HaushaltKapitel, gruppe: G_FINANZEN },
    // Zahlungslauf: Vier-Augen-Prinzip, Betragsgrenzen, freigabefreie Bereiche, Jahresgrenzen der Pauschalen
    { id: 'zahlungslauf', text: 'Zahlungslauf', icon: 'journey-depart', permission: 'tco.zahlungslauf:admin', component: ZahlungslaufKapitel, gruppe: G_FINANZEN },
    // --- Clubhaus und Verzehr
    { id: 'clubhaus', text: 'Clubhaus', icon: 'meal', permission: 'tco.clubhaus:edit', component: ClubhausKapitel, gruppe: G_CLUBHAUS },
    { id: 'verzehr', text: 'Verzehr', icon: 'cart', permission: 'tco.verzehr:admin', component: VerzehrKapitel, gruppe: G_CLUBHAUS },
    // --- Mitglieder
    { id: 'jubilaeen', text: 'Geburtstage und Jubiläen', icon: 'favorite', permission: 'tco.jubilaeen:edit', component: JubilaeenKapitel, gruppe: G_MITGLIEDER },
    { id: 'lsvs', text: 'LSVS-Bestandsmeldung', icon: 'official-service', permission: 'tco.lsvs:admin', component: LsvsKapitel, gruppe: G_MITGLIEDER },
    { id: 'datenauskunft', text: 'Datenauskunft', icon: 'shield', permission: 'tco.datenauskunft:admin', component: DatenauskunftKapitel, gruppe: G_MITGLIEDER },
    // --- einzelne Kapitel
    { id: 'vorstand', text: 'Vorstandssitzungen', icon: 'meeting-room', permission: 'tco.vorstand:edit', component: VorstandKapitel },
    { id: 'instandhaltung', text: 'Instandhaltung', icon: 'technical-object', permission: 'tco.instandhaltung:admin', component: InstandhaltungKapitel },
    // Förderstellen und Word-Vorlagen für Förderanträge der Projekte
    { id: 'foerderung', text: 'Förderung', icon: 'lead', permission: 'tco.projekte:edit', component: FoerderungKapitel },
    // Übersichten über alle Kapitel – dieselben Daten wie in den Fachkapiteln, keine Doppelpflege:
    // welcher Vorgang bebucht welches Konto (#232, E4) und alle E-Mail-Texte
    { id: 'kontenfindung', text: 'Kontenfindung', icon: 'accounting-document-verification', permission: 'tco.stammdaten:edit|tco.fi:buchen|tco.soll:glaeubiger|tco.halle:lastschrift|tco.clubhaus:display|tco.verzehr:display|tco.schluessel:admin|tco.gutschein:edit|tco.onlinezahlung:admin', component: Kontenfindung },
    { id: 'mailtexte', text: 'E-Mail-Texte', icon: 'email', permission: 'tco.stammdaten:edit', component: MailtexteKapitel },
    // Eigene Werte: Tabellen freigeben/sperren, Leserecht, Felder sperren, Feldtexte
    { id: 'werte', text: 'Eigene Werte: Datenquellen', icon: 'database', permission: 'tco.werte:admin', component: Datenquellen },
    { id: 'claude', text: 'Claude-Verbrauch', icon: 'line-chart', permission: 'tco.kiverbrauch:display', component: claudeVerbrauch('tco', 'tco.kiverbrauch.abruf') },
  ],
  // Stufe 1: TC Oberthal · Stufe 2: Bereiche · Stufe 3: Apps – Gliederung wie die Rollenpflege (Rechtekatalog in
  // modules/tco/server/index.ts; lose Apps der Stufe 2 stehen dort im Bereich „Allgemein“), geprüft in
  // server/test/menue_rollenpflege.test.ts (#232, N6). Das Zahnrad steht nur für Einstellungen (B4).
  nav: [
    {
      text: 'TC Oberthal',
      children: [
        { text: 'Vereinsübersicht', icon: 'business-objects-experience', path: '/tco/uebersicht', permission: 'tco.dashboard:display' },
        // eigene Übersichten aus Bausteinen des Katalogs (BI B1) – Rechte je Baustein
        { text: 'Cockpits', icon: 'kpi-managing-my-area', path: '/tco/cockpits', permission: 'tco.cockpit:display' },
        { text: 'Vereinskalender', icon: 'calendar', path: '/tco/kalender', permission: 'tco.kalender:anmelden|tco.kalender:edit' },
        // Fotos zu einer Veranstaltung nach Immich – eigener Einstieg fürs Handy, dieselben Bilder wie im Kalender
        { text: 'Bilder hochladen', icon: 'picture', path: '/tco/bilder', permission: 'tco.kalender:anmelden|tco.kalender:edit' },
        // Organisation, Abläufe und Notfallplan (Issue 715) – öffentliche Kapitel zusätzlich ohne Anmeldung unter /notfall
        { text: 'Vereinshandbuch', icon: 'notes', path: '/tco/handbuch', permission: 'tco.handbuch:display' },
        // externer Onlineshop des Vereins: Menüpunkt und Kachel öffnen ihn in einem neuen Tab
        { text: 'Fanshop', icon: 'retail-store', path: '/tco/fanshop', extern: 'https://tc-oberthal.fan12.de/', permission: 'tco.fanshop:display' },
        // Vorstand: eigener Ordner – Sitzungen und die Prozesslandschaft als U-Bahnplan, darunter (mit Trennlinie abgesetzt)
        // die Werkzeuge des Vorstands: Präsentationen und Checklisten
        {
          text: 'Vorstand', icon: 'leads',
          children: [
            { text: 'Vorstandssitzungen', icon: 'meeting-room', path: '/tco/vorstand', permission: 'tco.vorstand:display' },
            { text: 'Prozesslandschaft', icon: 'map-2', path: '/tco/prozesslandschaft', permission: 'tco.prozessplan:display' },
            { text: 'Präsentationen', icon: 'ppt-attachment', path: '/tco/praesentationen', permission: 'tco.praesentation:display', trenner: true },
            // ein Designer für eigene Kennzahlen, Tabellen und Diagramme (ersetzt „Eigene Werte“ + „Diagramm-Baukasten“)
            { text: 'Auswertungen', icon: 'line-chart-dual-axis', path: '/tco/auswertungen', permission: 'tco.werte:display|tco.baukasten:display' },
            { text: 'Checklisten', icon: 'activities', path: '/tco/checklisten', permission: 'tco.checklisten:display' },
          ],
        },
        // Mein Bereich (#232, N1): alles, was jemand für sich selbst tut – die Fachgruppen darunter enthalten nur noch Verwaltung
        {
          text: 'Mein Bereich', icon: 'person-placeholder',
          children: [
            // eine App für Mitglieder und Hallennutzer (#232, N2) – der Inhalt richtet sich danach, was man ist
            { text: 'Meine Daten', icon: 'customer', path: '/tco/meine-daten', permission: 'tco.meinedaten:edit|tco.meinkonto:edit' },
            { text: 'Platz buchen', icon: 'appointment', path: '/tco/platz-buchen', permission: 'tco.platzbuchung:edit' },
            { text: 'Mein Verzehr', icon: 'cart', path: '/tco/verzehr', permission: 'tco.verzehr:edit' },
            // eigene Zeiterfassung: Trainingszeiten (Trainer) und Projektstunden (Mitglieder) in einer App
            { text: 'Meine Zeiten', icon: 'time-entry-request', path: '/tco/meine-zeiten', permission: 'tco.jtmeine:edit|tco.projektzeiten:edit' },
            // eigene Turniermeldungen: Spiele, Ergebnisse eintragen und bestätigen (ohne persönlichen Link)
            { text: 'Meine Turniere', icon: 'activity-individual', path: '/tco/meine-turniere', permission: 'tco.turniermeine:edit' },
            // Umfragen des Vereins beantworten (auch für die eigenen Kinder)
            { text: 'Meine Umfragen', icon: 'feedback', path: '/tco/meine-umfragen', permission: 'tco.umfragemein:edit' },
            // Ideenbox (#809): Ideen einreichen und zustimmen; der Vorstand sichtet im Reiter „Ideen“ der Vorstandssitzungen
            { text: 'Ideenbox', icon: 'lightbulb', path: '/tco/ideen', permission: 'tco.ideen:edit' },
            // Pflicht-Arbeitsstunden: eigener Stand und eigene Meldungen (die Verwaltung steht unter Mitglieder → Arbeitsstunden)
            { text: 'Meine Arbeitsstunden', icon: 'fob-watch', path: '/tco/meine-arbeitsstunden', permission: 'tco.arbeitsstunden:melden' },
            { text: 'Meine Aufgaben', icon: 'task', path: '/tco/meine-aufgaben', permission: 'tco.vorstand:helfer|tco.vorstand:display' },
            { text: 'Schaden melden', icon: 'camera', path: '/tco/schaden', permission: 'tco.schaden:melden' },
            // Fundsachen (#808): Fundliste mit „Gehört mir“, Fund melden; Verwalter bearbeiten in derselben App
            { text: 'Fundsachen', icon: 'search', path: '/tco/fundsachen', permission: 'tco.fundsachen:melden' },
            { text: 'Mannschaftsmeldung', icon: 'survey', path: '/tco/mannschaftsmeldung', permission: 'tco.mannschaftsmeldung:melden' },
            { text: 'Trainingsplan', icon: 'appointment-2', path: '/tco/mein-trainingsplan', permission: 'tco.trainingsplan:display' },
            // Ausleihe (#810): Ballmaschine, Leihschläger … reservieren, per QR-Code abholen und zurückgeben
            { text: 'Ausleihe', icon: 'tools-opportunity', path: '/tco/ausleihe', permission: 'tco.verleih:edit' },
            { text: 'Meine Gutscheine', icon: 'wallet', path: '/tco/meine-gutscheine', permission: 'tco.gutschein:einloesen' },
            { text: 'Spielpartner finden', icon: 'collaborate', path: '/tco/spielpartner', permission: 'tco.spielpartner:edit' },
            // Club-Tour: eigene Spielerin oder eigener Spieler, ein Turnier pro Woche, Rangliste – Spiele rechnet der Server, der Browser
            // spielt sie nach. Der Tennissimulator (Taktik üben: Training, Coaching, Match) ist der Reiter „Training“ dieser App.
            { text: 'Club-Tour', icon: 'goal', path: '/tco/tour', permission: 'tco.tour:edit' },
          ],
        },
        {
          text: 'Mitglieder', icon: 'group',
          children: [
            { text: 'Mitglieder', icon: 'employee', path: '/tco/mitglieder', permission: 'tco.mitglieder:display' },
            { text: 'Mitgliedergruppen', icon: 'tree', path: '/tco/gruppen', permission: 'tco.gruppen:display' },
            { text: 'Rundschreiben', icon: 'email', path: '/tco/rundschreiben', permission: 'tco.rundschreiben:display' },
            { text: 'Umfragen', icon: 'horizontal-bar-chart', path: '/tco/umfragen', permission: 'tco.umfragen:display' },
            // Beiträge für Homepage (WordPress), später Facebook und Instagram – mit Bildrechte-Prüfung und Freigabe im Vier-Augen-Prinzip
            { text: 'Veröffentlichen', icon: 'paper-plane', path: '/tco/veroeffentlichen', permission: 'tco.veroeffentlichen:display' },
            { text: 'Mitgliedsanträge', icon: 'personnel-view', path: '/tco/mitgliedsantraege', permission: 'tco.antraege:display' },
            // Startplan der Neumitglieder (#811): Fortschritt, Ansprechpartner je Schritt, Vorlage und Regeln
            { text: 'Ankommen im Verein', icon: 'journey-arrive', path: '/tco/einarbeitung', permission: 'tco.einarbeitung:display' },
            // Zugänge (#232, N3): Registrierungen von Mitgliedern und Hallennutzern, Zuordnung, EP3-Abgleich an einer Stelle
            { text: 'Zugänge', icon: 'add-employee', path: '/tco/zugaenge', permission: 'tco.registrierung:mitglied|tco.platz:admin' },
            { text: 'Mitgliedsbeiträge', icon: 'money-bills', path: '/tco/beitraege', permission: 'tco.beitraege:display' },
            // Pflicht-Arbeitsstunden je Jahr: Soll, Ist, Fehlstunden und Betrag – reine Auswertung, keine Buchung
            { text: 'Arbeitsstunden', icon: 'time-account', path: '/tco/arbeitsstunden', permission: 'tco.arbeitsstunden:display' },
            { text: 'Mitglieder-Analyse', icon: 'pie-chart', path: '/tco/analyse', permission: 'tco.analyse:display' },
            // runde Geburtstage, Vereinsjubiläen und Ehrungen – Geburtsdaten nur mit „Mitglieder anzeigen“
            { text: 'Geburtstage und Jubiläen', icon: 'favorite', path: '/tco/jubilaeen', permission: 'tco.jubilaeen:display' },
            // Auskunft nach Art. 15 DSGVO, Löschfristen und Bereinigung nach dem Austritt
            { text: 'Datenauskunft', icon: 'shield', path: '/tco/datenauskunft', permission: 'tco.datenauskunft:display' },
          ],
        },
        {
          text: 'Sport', icon: 'competitor',
          children: [
            // Spielerdaten und nuLiga-Austritte zusammengeführt (eine App, zwei Sichten, Rechte getrennt)
            { text: 'Spielerdaten (nuLiga)', icon: 'competitor', path: '/tco/spielerdaten', permission: 'tco.sport:display|tco.nuligaaustritt:display' },
            { text: 'LSVS-Bestandsmeldung', icon: 'official-service', path: '/tco/lsvs', permission: 'tco.lsvs:display' },
            { text: 'Turniere', icon: 'org-chart', path: '/tco/turniere', permission: 'tco.turnier:display' },
            { text: 'Spielberichte', icon: 'form', path: '/tco/spielberichte', permission: 'tco.spielbericht:display' },
            { text: 'Anmeldematrix', icon: 'table-view', path: '/tco/anmeldematrix', permission: 'tco.anmeldematrix:display' },
            { text: 'Rückmeldungen', icon: 'employee-approvals', path: '/tco/rueckmeldungen', permission: 'tco.rueckmeldungen:display' },
            { text: 'Doppel-Check', icon: 'compare', path: '/tco/doppel-check', permission: 'tco.doppelcheck:display' },
          ],
        },
        {
          text: 'Jugend', icon: 'family-care',
          children: [
            { text: 'Teilnehmer Jugendtraining', icon: 'family-protection', path: '/tco/teilnehmer', permission: 'tco.teilnehmer:display' },
            { text: 'Schnuppertraining', icon: 'physical-activity', path: '/tco/schnuppertraining', permission: 'tco.schnupper:display' },
            { text: 'Trainingsplan erstellen', icon: 'date-time', path: '/tco/trainingsplan', permission: 'tco.trainingsplan:edit' },
            { text: 'Abrechnung Jugendtraining', icon: 'timesheet', path: '/tco/jugendtraining', permission: 'tco.jt:display' },
            { text: 'Altersklassen Folgejahr', icon: 'future', path: '/tco/altersklassen', permission: 'tco.altersklassen:display' },
          ],
        },
        {
          text: 'Tennishalle', icon: 'building',
          children: [
            // 26.12.2026 umbenannt (früher „Hallenabrechnung“): die App rechnet längst auch Winterrunde, Sponsoren und Gutscheine ab – Pfad und Rechte bleiben
            { text: 'Rechnungen verwalten', icon: 'sales-order', path: '/tco/halle', permission: 'tco.halle:display', stichworte: 'Hallenabrechnung Hallenrechnung Rechnung Ausgangsrechnung abrechnen Sammelversand Winterhallenrunde' },
            { text: 'Hallen-Lastschrift', icon: 'batch-payments', path: '/tco/hallen-lastschrift', permission: 'tco.halle:lastschrift' },
            { text: 'Hallenauswertung', icon: 'heatmap-chart', path: '/tco/hallenauswertung', permission: 'tco.halle:auswertung' },
            { text: 'Hallenschlüssel', icon: 'key', path: '/tco/hallenschluessel', permission: 'tco.schluessel:display' },
            { text: 'Gutscheine', icon: 'tags', path: '/tco/gutscheine', permission: 'tco.gutschein:display' },
            { text: 'Platzverwaltung', icon: 'map', path: '/tco/platzverwaltung', permission: 'tco.platz:admin' },
            // Stammdaten stehen als letzte App ihres Fachbereichs (#232, E5) – eine Menügruppe „Einstellungen“ gibt es im Fachbaum nicht mehr
            // alle Preise an einer Stelle (#232, N4): sichtbar für alle, die eine der Sichten sehen dürfen
            { text: 'Produkte und Preise', icon: 'product', path: '/tco/produkte', permission: 'tco.produkte:display|tco.halle:display|tco.clubhaus:display|tco.verzehr:display' },
          ],
        },
        {
          text: 'Clubhaus', icon: 'meal',
          children: [
            { text: 'Clubhausabrechnung', icon: 'receipt', path: '/tco/clubhaus', permission: 'tco.clubhaus:display' },
            { text: 'Theke', icon: 'payment-approval', path: '/tco/theke', permission: 'tco.verzehr:theke' },
            { text: 'Verzehrbuch', icon: 'course-book', path: '/tco/verzehrbuch', permission: 'tco.verzehr:display' },
            // Fundsachen verwalten (#808): dieselbe App, mit Ablageort und Bearbeitung
            { text: 'Fundsachen verwalten', icon: 'inspection', path: '/tco/fundsachen', permission: 'tco.fundsachen:edit' },
          ],
        },
        {
          text: 'Instandhaltung', icon: 'technical-object',
          children: [
            { text: 'Schadensmeldungen', icon: 'wrench', path: '/tco/instandhaltung', permission: 'tco.instandhaltung:display' },
            { text: 'Zählerstände', icon: 'measuring-point', path: '/tco/zaehler', permission: 'tco.zaehler:display' },
            { text: 'Inventar', icon: 'inventory', path: '/tco/inventar', permission: 'tco.inventar:display' },
          ],
        },
        {
          text: 'Finanzen', icon: 'loan',
          children: [
            { text: 'Sollstellungen', icon: 'collections-insight', path: '/tco/sollstellung', permission: 'tco.soll:display' },
            { text: 'FI-Belege', icon: 'accounting-document-verification', path: '/tco/fi', permission: 'tco.fi:display' },
            // Auszahlungen (Trainerentgelte, Erstattungen) mit Freigabe als SEPA-Überweisungsdatei
            { text: 'Zahlungslauf', icon: 'journey-depart', path: '/tco/zahlungslauf', permission: 'tco.zahlungslauf:display', stichworte: 'Überweisung Sammelüberweisung SEPA Freigabe Vier-Augen Trainer Erstattung Übungsleiterpauschale Ehrenamtspauschale' },
            // alle Karten- und Online-Zahlungen (SumUp, PayPal, Theke): klären, verfolgen, auswerten – bis 29.12.2026 „Zahlungen“ und „Zahlungsauswertung“
            { text: 'Onlinezahlungen', icon: 'credit-card', path: '/tco/zahlungen', permission: 'tco.onlinezahlung:display|tco.onlinezahlung:auswertung', stichworte: 'Zahlungen Zahlungsauswertung Auswertung Jahre Vergleich Statistik SumUp PayPal Kartenzahlung Kartenleser Transaktionen Abgleich Vorkasse Zahlungseingang bestätigen Online-Zahlung' },
            { text: 'Mahnwesen', icon: 'monitor-payments', path: '/tco/mahnwesen', permission: 'tco.mahnung:display' },
            { text: 'Beitragsforecast', icon: 'trend-up', path: '/tco/forecast', permission: 'tco.forecast:display' },
            { text: 'Einnahmen und Ausgaben', icon: 'bar-chart', path: '/tco/finanz', permission: 'tco.finanz:display' },
            { text: 'Jahresabschluss', icon: 'expense-report', path: '/tco/abschluss', permission: 'tco.abschluss:display' },
            { text: 'Kassenprüfung', icon: 'validate', path: '/tco/kassenpruefung', permission: 'tco.kassenpruefung:display' },
            { text: 'Haushaltsplan', icon: 'simulate', path: '/tco/haushalt', permission: 'tco.haushalt:display' },
            { text: 'Projekte', icon: 'gantt-bars', path: '/tco/projekte', permission: 'tco.projekte:display' },
            { text: 'Zuwendungsbestätigungen', icon: 'signature', path: '/tco/zuwendung', permission: 'tco.zuwendung:display' },
            // Sponsoren und Bandenwerbung: Verträge mit Laufzeit, Abrechnungsplan, Rechnungen (Hallenrechnung) bzw. Spende
            { text: 'Sponsoren', icon: 'customer-financial-fact-sheet', path: '/tco/sponsoren', permission: 'tco.sponsoren:display' },
            { text: 'Kontenstamm', icon: 'list', path: '/tco/konten', permission: 'tco.konten:display' },
          ],
        },
        {
          text: 'Dokumente', icon: 'documents',
          children: [
            { text: 'Dokumenteneingang', icon: 'inbox', path: '/tco/dokumenteneingang', permission: 'tco.eingang:display' },
            { text: 'Dokumenten-Upload', icon: 'upload-to-cloud', path: '/tco/upload', permission: 'tco.upload:execute' },
            // Volltextsuche in Paperless, nur in den Suchbereichen mit eigenem Portalrecht
            { text: 'Dokumentensuche', icon: 'sys-find', path: '/tco/dokumentsuche', permission: 'tco.dokumentsuche:display', stichworte: 'Paperless Suche Volltext Dokument finden' },
          ],
        },
      ],
    },
  ],
  routes: [
    { path: '/tco/mitglieder', component: Mitglieder, permission: 'tco.mitglieder:display' },
    // alte Adresse (E-Mails, Lesezeichen): dieselbe App
    { path: '/tco/meine-mitgliedschaft', component: MeineDatenApp, permission: 'tco.meinedaten:edit' },
    { path: '/tco/gruppen', component: Gruppen, permission: 'tco.gruppen:display' },
    { path: '/tco/altersklassen', component: Altersklassen, permission: 'tco.altersklassen:display' },
    { path: '/tco/rundschreiben', component: Rundschreiben, permission: 'tco.rundschreiben:display' },
    { path: '/tco/dokumentsuche', component: Dokumentensuche, permission: 'tco.dokumentsuche:display' },
    { path: '/tco/umfragen', component: Umfragen, permission: 'tco.umfragen:display' },
    { path: '/tco/meine-umfragen', component: MeineUmfragen, permission: 'tco.umfragemein:edit' },
    { path: '/tco/ideen', component: Ideenbox, permission: 'tco.ideen:edit' },
    // frühere App „Tennissimulator“: Die Adresse bleibt für alte Links und öffnet die Club-Tour im Reiter „Training“
    { path: '/tco/tennis', component: Tour, permission: 'tco.tour:edit' },
    // QR-Code in der Halle: Teilnahme bestätigen
    { path: '/tco/tour/halle', component: HalleScan, permission: 'tco.tour:edit' },
    { path: '/tco/tour', component: Tour, permission: 'tco.tour:edit' },
    { path: '/tco/einarbeitung', component: Einarbeitung, permission: 'tco.einarbeitung:display' },
    // eigener Plan bzw. der der Kinder – ohne Menüpunkt, Absprung von der Startseite (Meine Aufgaben)
    { path: '/tco/mein-einarbeitungsplan', component: MeinEinarbeitungsplan, permission: 'tco.meinedaten:edit' },
    { path: '/tco/veroeffentlichen', component: Veroeffentlichen, permission: 'tco.veroeffentlichen:display' },
    { path: '/tco/veroeffentlichen/:id', component: Veroeffentlichen, permission: 'tco.veroeffentlichen:display' },
    { path: '/tco/halle', component: Hallenabrechnung, permission: 'tco.halle:display' },
    { path: '/tco/hallen-lastschrift', component: HallenLastschrift, permission: 'tco.halle:lastschrift' },
    { path: '/tco/hallenauswertung', component: HallenAuswertung, permission: 'tco.halle:display' },
    // bisherige App „Hallenpreise“: jetzt die Sicht „Hallenpreise (Wochenplan)“ von „Produkte und Preise“ – alte Adresse bleibt gültig
    { path: '/tco/hallenpreise', component: ZuHallenpreisen, permission: 'tco.halle:display' },
    { path: '/tco/platz-buchen', component: PlatzBuchen, permission: 'tco.platzbuchung:edit' },
    { path: '/tco/meine-daten', component: MeineDatenApp, permission: 'tco.meinedaten:edit|tco.meinkonto:edit' },
    { path: '/tco/platzverwaltung', component: Platzverwaltung, permission: 'tco.platz:admin' },
    // alte Adresse der Serienbuchung (Favoriten, Lesezeichen): führt in die Platzverwaltung und öffnet dort den Serien-Dialog
    { path: '/tco/serienbuchung', component: Serienbuchung, permission: 'tco.platz:admin' },
    { path: '/tco/sollstellung', component: Sollstellung, permission: 'tco.soll:display' },
    { path: '/tco/jugendtraining', component: Jugendtraining, permission: 'tco.jt:display' },
    { path: '/tco/trainingsplan', component: Trainingsplan, permission: 'tco.trainingsplan:edit' },
    { path: '/tco/mein-trainingsplan', component: TrainingsplanAnsicht, permission: 'tco.trainingsplan:display' },
    { path: '/tco/clubhaus', component: Clubhaus, permission: 'tco.clubhaus:display' },
    // Bilder einer Person finden (Widerruf, Austritt) – Knopf in „Bilder hochladen“
    { path: '/tco/bilder/person', component: BilderPerson, permission: 'tco.kalender:edit' },
    { path: '/tco/bilder', component: BilderHochladen, permission: 'tco.kalender:anmelden|tco.kalender:edit' },
    { path: '/tco/kalender', component: Kalender, permission: 'tco.kalender:anmelden|tco.kalender:edit' },
    { path: '/tco/handbuch', component: Handbuch, permission: 'tco.handbuch:display' },
    { path: '/tco/checklisten', component: Checklisten, permission: 'tco.checklisten:display' },
    { path: '/tco/vorstand', component: Vorstand, permission: 'tco.vorstand:display' },
    { path: '/tco/vorstand/:id', component: Sitzung, permission: 'tco.vorstand:display' },
    // Seite nach dem Scannen des QR-Codes einer Sitzung: jedes angemeldete Mitglied, ohne eigenes Recht
    { path: '/tco/anwesenheit', component: AnwesenheitScan },
    { path: '/tco/protokoll-signieren', component: ProtokollSignieren },
    // Abstimmung über einen Beschluss per QR-Code aus dem Dialog „Neuer Beschluss“ (Anwesende stimmen, prüft der Server)
    { path: '/tco/beschluss', component: BeschlussScan },
    // Umlaufbeschluss: Link aus Mail/Push – sehen dürfen die Abstimmenden und wer Vorstandssitzungen ansieht (prüft der Server)
    { path: '/tco/umlauf', component: UmlaufSeite },
    { path: '/tco/prozesslandschaft', component: Prozessplan, permission: 'tco.prozessplan:display' },
    { path: '/tco/fanshop', component: Fanshop, permission: 'tco.fanshop:display' },
    { path: '/tco/verzehr', component: MeinVerzehr, permission: 'tco.verzehr:edit' },
    { path: '/tco/theke', component: Theke, permission: 'tco.verzehr:theke' },
    { path: '/tco/verzehrbuch', component: Verzehrbuch, permission: 'tco.verzehr:display' },
    { path: '/tco/fi', component: FiBelege, permission: 'tco.fi:display' },
    // bisherige App „Stammdaten“: Vereinsdaten sind ein Kapitel der Einstellungen, die SAP-Übernahme ein Abschnitt der Schnittstellen
    { path: '/tco/stammdaten', component: ZuVereinEinstellungen, permission: 'tco.stammdaten:edit' },
    { path: '/tco/uebersicht', component: DashboardPage, permission: 'tco.dashboard:display' },
    { path: '/tco/cockpits', component: Cockpits, permission: 'tco.cockpit:display' },
    { path: '/tco/praesentationen', component: Praesentationen, permission: 'tco.praesentation:display' },
    { path: '/tco/auswertungen', component: Auswertungen, permission: 'tco.werte:display|tco.baukasten:display' },
    // alte Adressen (Lesezeichen, Hilfe-Links) führen in den neuen Designer
    { path: '/tco/eigene-werte', component: Auswertungen, permission: 'tco.werte:display|tco.baukasten:display' },
    { path: '/tco/diagramm-baukasten', component: Auswertungen, permission: 'tco.werte:display|tco.baukasten:display' },
    { path: '/tco/spielerdaten', component: SpielerdatenApp, permission: 'tco.sport:display|tco.nuligaaustritt:display' },
    { path: '/tco/nuliga-austritte', component: ZuNuligaAustritten, permission: 'tco.nuligaaustritt:display' },
    { path: '/tco/analyse', component: Analyse, permission: 'tco.analyse:display' },
    { path: '/tco/jubilaeen', component: Jubilaeen, permission: 'tco.jubilaeen:display' },
    { path: '/tco/lsvs', component: Bestandsmeldung, permission: 'tco.lsvs:display' },
    { path: '/tco/turniere', component: Turniere, permission: 'tco.turnier:display' },
    { path: '/tco/turniere/:id', component: TurnierDetail, permission: 'tco.turnier:display' },
    { path: '/tco/spielberichte', component: Spielberichte, permission: 'tco.spielbericht:display' },
    { path: '/tco/spielberichte/:id', component: Spielbericht, permission: 'tco.spielbericht:display' },
    { path: '/tco/mannschaftsmeldung', component: MeineMannschaftsmeldung, permission: 'tco.mannschaftsmeldung:melden' },
    { path: '/tco/spielpartner', component: SpielpartnerFinden, permission: 'tco.spielpartner:edit' },
    { path: '/tco/arbeitsstunden', component: Arbeitsstunden, permission: 'tco.arbeitsstunden:display' },
    { path: '/tco/meine-arbeitsstunden', component: MeineArbeitsstunden, permission: 'tco.arbeitsstunden:melden' },
    { path: '/tco/meine-aufgaben', component: MeineAufgaben, permission: 'tco.vorstand:helfer|tco.vorstand:display' },
    { path: '/tco/anmeldematrix', component: Anmeldematrix, permission: 'tco.anmeldematrix:display' },
    { path: '/tco/doppel-check', component: DoppelCheck, permission: 'tco.doppelcheck:display' },
    { path: '/tco/rueckmeldungen', component: Rueckmeldungen, permission: 'tco.rueckmeldungen:display' },
    { path: '/tco/teilnehmer', component: Teilnehmer, permission: 'tco.teilnehmer:display' },
    { path: '/tco/upload', component: Upload, permission: 'tco.upload:execute' },
    { path: '/tco/beitraege', component: Beitraege, permission: 'tco.beitraege:display' },
    { path: '/tco/forecast', component: Forecast, permission: 'tco.forecast:display' },
    { path: '/tco/finanz', component: Finanz, permission: 'tco.finanz:display' },
    { path: '/tco/konten', component: Konten, permission: 'tco.konten:display' },
    { path: '/tco/produkte', component: Produkte, permission: 'tco.produkte:display|tco.halle:display|tco.clubhaus:display|tco.verzehr:display' },
    { path: '/tco/mitgliedsantraege', component: Mitgliedsantraege, permission: 'tco.antraege:display' },
    { path: '/tco/schnuppertraining', component: SchnupperVerwaltung, permission: 'tco.schnupper:display' },
    { path: '/tco/zugaenge', component: ZugaengeApp, permission: 'tco.registrierung:mitglied|tco.platz:admin' },
    // alte Adresse (Arbeitsvorrat, Lesezeichen): dieselbe App, Reiter Registrierungen → Mitglieder
    { path: '/tco/registrierungen', component: ZugaengeApp, permission: 'tco.registrierung:mitglied' },
    { path: '/tco/abschluss', component: Jahresabschluss, permission: 'tco.abschluss:display' },
    { path: '/tco/kassenpruefung', component: Kassenpruefung, permission: 'tco.kassenpruefung:display' },
    { path: '/tco/haushalt', component: Haushaltsplan, permission: 'tco.haushalt:display' },
    { path: '/tco/projekte', component: Projektplanung, permission: 'tco.projekte:display' },
    { path: '/tco/zuwendung', component: Zuwendung, permission: 'tco.zuwendung:display' },
    { path: '/tco/zahlungen', component: Onlinezahlungen, permission: 'tco.onlinezahlung:display|tco.onlinezahlung:auswertung' },
    { path: '/tco/zahlungslauf', component: Zahlungslauf, permission: 'tco.zahlungslauf:display' },
    { path: '/tco/zahlungsauswertung', component: Zahlungsauswertung, permission: 'tco.onlinezahlung:auswertung' },
    { path: '/tco/meine-zeiten', component: MeineZeitenApp, permission: 'tco.jtmeine:edit|tco.projektzeiten:edit' },
    { path: '/tco/meine-turniere', component: MeineTurniere, permission: 'tco.turniermeine:edit' },
    { path: '/tco/dokumenteneingang', component: Dokumenteneingang, permission: 'tco.eingang:display' },
    { path: '/tco/schaden', component: SchadenMelden, permission: 'tco.schaden:melden' },
    { path: '/tco/ausleihe', component: Ausleihe, permission: 'tco.verleih:edit' },
    { path: '/tco/fundsachen', component: Fundsachen, permission: 'tco.fundsachen:melden' },
    { path: '/tco/instandhaltung', component: Instandhaltung, permission: 'tco.instandhaltung:display' },
    { path: '/tco/zaehler', component: Zaehlerstaende, permission: 'tco.zaehler:display' },
    // QR-Code am Zähler; feste Pfade gehen im Router ohnehin vor „:id“ – steht trotzdem davor
    { path: '/tco/zaehler/erfassen', component: ZaehlerErfassen, permission: 'tco.zaehler:edit' },
    { path: '/tco/zaehler/:id', component: ZaehlerDetail, permission: 'tco.zaehler:display' },
    { path: '/tco/inventar', component: Inventar, permission: 'tco.inventar:display' },
    { path: '/tco/hallenschluessel', component: Hallenschluessel, permission: 'tco.schluessel:display' },
    { path: '/tco/gutscheine', component: Gutscheine, permission: 'tco.gutschein:display' },
    { path: '/tco/meine-gutscheine', component: MeineGutscheine, permission: 'tco.gutschein:einloesen' },
    { path: '/tco/mahnwesen', component: Mahnwesen, permission: 'tco.mahnung:display' },
    { path: '/tco/sponsoren', component: Sponsoren, permission: 'tco.sponsoren:display' },
    { path: '/tco/datenauskunft', component: Datenauskunft, permission: 'tco.datenauskunft:display' },
  ],
  // QR-Code an der Anlage: nach der Anmeldung direkt zum vorbelegten Formular
  // Einladungslink einer Veranstaltung (/tco/kalender?veranstaltung=…): nach der Anmeldung direkt dorthin
  // QR-Code am Zähler (/tco/zaehler/erfassen?zaehler=…): nach der Anmeldung direkt zur Erfassung
  nachAnmeldung: ['/tco/mein-einarbeitungsplan', '/tco/schaden', '/tco/fundsachen', '/tco/ausleihe', '/tco/ideen', '/tco/kalender', '/tco/bilder', '/tco/zaehler/erfassen', '/tco/spielberichte/:id', '/tco/anwesenheit', '/tco/protokoll-signieren', '/tco/beschluss', '/tco/umlauf', '/tco/meine-gutscheine', '/tco/meine-aufgaben', '/tco/meine-umfragen', '/tco/tour/halle'],
  oeffentlich: [
    { pfad: '/beitritt', component: Beitritt },
    { pfad: '/schnuppertraining', component: Schnuppertraining },
    { pfad: '/registrierung-bestaetigen', component: RegistrierungBestaetigen },
    { pfad: '/einladung', component: Einladung },
    { pfad: '/schluessel-quittung', component: SchluesselQuittung },
    // Rückkehr von der Bezahlseite (SumUp, PayPal) – auch ohne gültige Sitzung
    { pfad: '/zahlung-ergebnis', component: ZahlungErgebnis },
    { pfad: '/aufgabe', component: AufgabeLink },
    // Ziel des QR-Codes am Notfall-Aushang (Vereinshandbuch)
    { pfad: '/notfall', component: Notfall },
    { pfad: '/turnier', component: TurnierAnmeldung },
    { pfad: '/turnier-live', component: TurnierLive },
    // persönlicher Link aus der Einladung zu einer Umfrage
    { pfad: '/umfrage', component: UmfrageLink },
    // persönlicher Link aus der E-Mail: Foto-Einwilligung ohne Anmeldung beantworten
    { pfad: '/foto-einwilligung', component: FotoLink },
    { pfad: '/turnier-mein', component: TurnierMein },
    { pfad: '/turnier-platz', component: SpassPlatz },
  ],
  // Kachel hinter „Einstellungen“: Claude-Guthaben in Euro und Reichweite (claudeKachel.ts)
  startKacheln: [claudeKachel],
  tiles: [
    { text: 'Vereinsübersicht', subtitle: 'Kennzahlen Mitglieder, Clubhaus, Finanzen, Jugend, Halle, Instandhaltung', icon: 'business-objects-experience', path: '/tco/uebersicht', permission: 'tco.dashboard:display' },
    { text: 'Cockpits', subtitle: 'Eigene Übersichten aus Kennzahlen, Diagrammen und Tabellen – mit Jahr als Filter', icon: 'kpi-managing-my-area', path: '/tco/cockpits', permission: 'tco.cockpit:display' },
    { text: 'Kontenstamm', subtitle: 'Konten, Verwendung je Jahr, Anfangsbestände', icon: 'list', path: '/tco/konten', permission: 'tco.konten:display' },
    { text: 'Produkte und Preise', subtitle: 'Alle Preise: Halle, Getränke, Speisen – je Zeitraum, mit Erlöskonten', icon: 'product', path: '/tco/produkte', permission: 'tco.produkte:display|tco.halle:display|tco.clubhaus:display|tco.verzehr:display' },
    { text: 'Mitglieder', subtitle: 'Stammdaten, Verträge, SEPA, Unterlagen', icon: 'group', path: '/tco/mitglieder', permission: 'tco.mitglieder:display', kpi: kpiMitglieder },
    { text: 'Mitgliedergruppen', subtitle: 'Kategorien, Gruppen und Mannschaften im Baum', icon: 'tree', path: '/tco/gruppen', permission: 'tco.gruppen:display' },
    { text: 'Rundschreiben', subtitle: 'E-Mails an alle Mitglieder oder Gruppen, Versandprotokoll', icon: 'email', path: '/tco/rundschreiben', permission: 'tco.rundschreiben:display' },
    { text: 'Umfragen', subtitle: 'Mitglieder oder Gruppen befragen, auf Wunsch anonym – Ergebnis als Diagramm', icon: 'horizontal-bar-chart', path: '/tco/umfragen', permission: 'tco.umfragen:display' },
    { text: 'Veröffentlichen', subtitle: 'Beiträge für die Homepage schreiben, Bildrechte prüfen, freigeben', icon: 'paper-plane', path: '/tco/veroeffentlichen', permission: 'tco.veroeffentlichen:display' },
    { text: 'Mitgliedsanträge', subtitle: 'Aufnahmeanträge prüfen und übernehmen, Vertragsangebote', icon: 'personnel-view', path: '/tco/mitgliedsantraege', permission: 'tco.antraege:display', kpi: kpiAntraege },
    { text: 'Ankommen im Verein', subtitle: 'Neumitglieder: Fortschritt im Startplan, Ansprechpartner, Vorlage', icon: 'journey-arrive', path: '/tco/einarbeitung', permission: 'tco.einarbeitung:display', kpi: kpiAnkommen },
    { text: 'Zugänge', subtitle: 'Registrierungen freigeben, Benutzer zuordnen, EP3-Kunden abgleichen', icon: 'add-employee', path: '/tco/zugaenge', permission: 'tco.registrierung:mitglied|tco.platz:admin', kpi: kpiZugaenge },
    { text: 'Mitgliedsbeiträge', subtitle: 'Beitragsarten und Beträge je Zeitraum', icon: 'money-bills', path: '/tco/beitraege', permission: 'tco.beitraege:display' },
    { text: 'Mitglieder-Analyse', subtitle: 'Altersstruktur, Ein-/Austritte, Beiträge, Varianten', icon: 'pie-chart', path: '/tco/analyse', permission: 'tco.analyse:display' },
    { text: 'Datenauskunft', subtitle: 'Auskunft über gespeicherte Daten (Art. 15 DSGVO), Löschfristen ausgetretener Mitglieder', icon: 'shield', path: '/tco/datenauskunft', permission: 'tco.datenauskunft:display' },
    { text: 'Spielerdaten (nuLiga)', subtitle: 'ID-Nr. und LK aus der nuLiga-Mitgliederliste übernehmen, Ausgetretene einmal im Jahr entfernen', icon: 'competitor', path: '/tco/spielerdaten', permission: 'tco.sport:display|tco.nuligaaustritt:display' },
    { text: 'LSVS-Bestandsmeldung', subtitle: 'Mitgliedermeldung an den Landessportverband: Übersicht, XML für das LSVSnet, Läufe', icon: 'official-service', path: '/tco/lsvs', permission: 'tco.lsvs:display' },
    { text: 'Turniere', subtitle: 'KO mit Nebenrunde, Monatsliga, Spaßturnier – Anmeldung und Live-Ergebnisse', icon: 'org-chart', path: '/tco/turniere', permission: 'tco.turnier:display' },
    { text: 'Spielberichte', subtitle: 'Mannschaftsspieltage und Meldelisten aus STB.LIGA.NU, Spielbericht erfassen, freigeben, einreichen', icon: 'form', path: '/tco/spielberichte', permission: 'tco.spielbericht:display' },
    { text: 'Anmeldematrix', subtitle: 'Mannschaftsmeldung je Saison: fest, Ersatz oder nicht – je Mitglied und Mannschaft', icon: 'table-view', path: '/tco/anmeldematrix', permission: 'tco.anmeldematrix:display' },
    { text: 'Rückmeldungen', subtitle: 'Wer kommt? Zu- und Absagen zu Medenspielen, Mannschafts- und Jugendterminen, Events – erinnern, Ersatz anfragen', icon: 'employee-approvals', path: '/tco/rueckmeldungen', permission: 'tco.rueckmeldungen:display' },
    { text: 'Doppel-Check', subtitle: 'Bisherige Doppel des Gegners mit Bilanz und wahrscheinlicher Aufstellung – nach Anwesenden und Spielstand', icon: 'compare', path: '/tco/doppel-check', permission: 'tco.doppelcheck:display' },
    { text: 'Teilnehmer Jugendtraining', subtitle: 'Trefferliste, Mitglieder/Familienbeitrag, Trainingszeiten je Saison, E-Mail', icon: 'family-protection', path: '/tco/teilnehmer', permission: 'tco.teilnehmer:display', kpi: kpiTeilnehmer },
    { text: 'Schnuppertraining', subtitle: 'Anmeldungen, Einheiten, Beitrittslink', icon: 'physical-activity', path: '/tco/schnuppertraining', permission: 'tco.schnupper:display', kpi: kpiSchnupper },
    { text: 'Trainingsplan erstellen', subtitle: 'Jahreskalender Jugendtraining: Vorgaben, Sondertermine, Freigabe, Ausdruck', icon: 'date-time', path: '/tco/trainingsplan', permission: 'tco.trainingsplan:edit' },
    { text: 'Abrechnung Jugendtraining', subtitle: 'Trainingszeiten, Zeitnachweise, Trainerentgelte', icon: 'family-care', path: '/tco/jugendtraining', permission: 'tco.jt:display' },
    { text: 'Altersklassen Folgejahr', subtitle: 'Wer spielt nächstes Jahr in welcher Gruppe – mit Geburtsjahr und Alter', icon: 'future', path: '/tco/altersklassen', permission: 'tco.altersklassen:display' },
    { text: 'Meine Zeiten', subtitle: 'Trainingszeiten und Projektstunden zurückmelden', icon: 'time-entry-request', path: '/tco/meine-zeiten', permission: 'tco.jtmeine:edit|tco.projektzeiten:edit' },
    { text: 'Meine Turniere', subtitle: 'Eigene Spiele, Ergebnisse eintragen und bestätigen', icon: 'activity-individual', path: '/tco/meine-turniere', permission: 'tco.turniermeine:edit' },
    { text: 'Meine Umfragen', subtitle: 'Umfragen des Vereins beantworten, Ergebnis nach dem Ende', icon: 'feedback', path: '/tco/meine-umfragen', permission: 'tco.umfragemein:edit' },
    { text: 'Ideenbox', subtitle: 'Ideen und Wünsche einreichen, zustimmen, Antworten des Vorstands', icon: 'lightbulb', path: '/tco/ideen', permission: 'tco.ideen:edit' },
    { text: 'Club-Tour', subtitle: 'Eigene Spielerin oder eigener Spieler, Taktik-Training im Tennissimulator, ein Turnier pro Woche, Rangliste des Vereins', icon: 'goal', path: '/tco/tour', permission: 'tco.tour:edit' },
    { text: 'Rechnungen verwalten', subtitle: 'Halle, Winterrunde, Sponsoren, Gutscheine: abrechnen, versenden, Zahlung verfolgen', icon: 'sales-order', path: '/tco/halle', permission: 'tco.halle:display', kpi: kpiHalle },
    { text: 'Hallenauswertung', subtitle: 'Wer bucht wann die Halle: Auslastung, Heatmap, Bucher, Verlauf', icon: 'heatmap-chart', path: '/tco/hallenauswertung', permission: 'tco.halle:auswertung' },
    { text: 'Platz buchen', subtitle: 'Freiplätze und Halle – eigene Buchungen mit Preisen', icon: 'appointment', path: '/tco/platz-buchen', permission: 'tco.platzbuchung:edit', kpi: kpiAmpel },
    { text: 'Meine Daten', subtitle: 'Kontakt, Bankverbindung, Verträge, Kündigung', icon: 'customer', path: '/tco/meine-daten', permission: 'tco.meinedaten:edit|tco.meinkonto:edit' },
    { text: 'Platzverwaltung', subtitle: 'Belegung, Serienbuchung, Abos, Plätze und Buchungsregeln', icon: 'map', path: '/tco/platzverwaltung', permission: 'tco.platz:admin' },
    { text: 'Clubhausabrechnung', subtitle: 'Getränkerechnungen, Forderungsliste, Absatz', icon: 'meal', path: '/tco/clubhaus', permission: 'tco.clubhaus:display', kpi: kpiClubhaus },
    { text: 'Vereinskalender', subtitle: 'Veranstaltungen, Mannschaften, An- und Abmeldung', icon: 'calendar', path: '/tco/kalender', permission: 'tco.kalender:anmelden|tco.kalender:edit' },
    { text: 'Bilder hochladen', subtitle: 'Fotos zu einer Veranstaltung ins Album des Vereins – auch vom Handy', icon: 'picture', path: '/tco/bilder', permission: 'tco.kalender:anmelden|tco.kalender:edit' },
    { text: 'Vereinshandbuch', subtitle: 'Zuständigkeiten, Abläufe und Notfallplan – mit Aushang und QR-Code', icon: 'notes', path: '/tco/handbuch', permission: 'tco.handbuch:display' },
    { text: 'Checklisten', subtitle: 'Veranstaltungen vorbereiten: Schritte, Verantwortliche, Termine', icon: 'activities', path: '/tco/checklisten', permission: 'tco.checklisten:display' },
    { text: 'Auswertungen', subtitle: 'Kennzahlen, Tabellen und Diagramme in einem Designer zusammenklicken – für Präsentationen und Folien', icon: 'line-chart-dual-axis', path: '/tco/auswertungen', permission: 'tco.werte:display|tco.baukasten:display' },
    { text: 'Vorstandssitzungen', subtitle: 'Protokolle, Beschlüsse und Aufgaben des Vorstands', icon: 'meeting-room', path: '/tco/vorstand', permission: 'tco.vorstand:display' },
    { text: 'Prozesslandschaft', subtitle: 'U-Bahnplan der Vereinsprozesse: Linien, Knoten, Übergaben – im Portal ergänzbar', icon: 'map-2', path: '/tco/prozesslandschaft', permission: 'tco.prozessplan:display' },
    { text: 'Fanshop', subtitle: 'Vereinskleidung und Teamausstattung im Onlineshop (öffnet in neuem Tab)', icon: 'retail-store', path: '/tco/fanshop', permission: 'tco.fanshop:display' },
    { text: 'Mein Verzehr', subtitle: 'Verzehr im Clubhaus auf das eigene Konto anschreiben', icon: 'cart', path: '/tco/verzehr', permission: 'tco.verzehr:edit' },
    { text: 'Theke', subtitle: 'Gäste kassieren, Belege senden, Mitglieder anschreiben', icon: 'payment-approval', path: '/tco/theke', permission: 'tco.verzehr:theke' },
    { text: 'Verzehrbuch', subtitle: 'Alle Positionen, Belege, Monatsabschluss, Preisliste', icon: 'course-book', path: '/tco/verzehrbuch', permission: 'tco.verzehr:display' },
    { text: 'Schaden melden', subtitle: 'Etwas kaputt auf der Anlage? Mit Foto melden', icon: 'camera', path: '/tco/schaden', permission: 'tco.schaden:melden' },
    { text: 'Fundsachen', subtitle: 'Etwas verloren oder gefunden? Fundliste mit Fotos, „Gehört mir“', icon: 'search', path: '/tco/fundsachen', permission: 'tco.fundsachen:melden' },
    { text: 'Mannschaftsmeldung', subtitle: 'Für die nächste Saison angeben, in welchen Mannschaften du spielst', icon: 'survey', path: '/tco/mannschaftsmeldung', permission: 'tco.mannschaftsmeldung:melden' },
    { text: 'Trainingsplan', subtitle: 'Wann ist Jugendtraining? Ferien, Feiertage, Sondertermine – als PDF', icon: 'appointment-2', path: '/tco/mein-trainingsplan', permission: 'tco.trainingsplan:display' },
    { text: 'Ausleihe', subtitle: 'Ballmaschine und Leihschläger reservieren, per QR-Code ausleihen', icon: 'tools-opportunity', path: '/tco/ausleihe', permission: 'tco.verleih:edit' },
    { text: 'Spielpartner finden', subtitle: 'Gesuch aufgeben, zusagen, passende Spieler für Einzel und Doppel finden', icon: 'collaborate', path: '/tco/spielpartner', permission: 'tco.spielpartner:edit' },
    { text: 'Geburtstage und Jubiläen', subtitle: 'Runde Geburtstage, Vereinsjubiläen, Ehrungen – Liste, CSV, Druck', icon: 'favorite', path: '/tco/jubilaeen', permission: 'tco.jubilaeen:display' },
    { text: 'Meine Arbeitsstunden', subtitle: 'Stand des Jahres sehen und geleistete Stunden melden', icon: 'fob-watch', path: '/tco/meine-arbeitsstunden', permission: 'tco.arbeitsstunden:melden' },
    { text: 'Meine Aufgaben', subtitle: 'Aufgaben für den Vorstand: Stand melden, Anmerkungen und Dateien', icon: 'task', path: '/tco/meine-aufgaben', permission: 'tco.vorstand:helfer', kpi: kpiMeineAufgaben },
    { text: 'Meine Gutscheine', subtitle: 'Guthaben sehen und Gutscheine einlösen', icon: 'wallet', path: '/tco/meine-gutscheine', permission: 'tco.gutschein:einloesen', kpi: kpiMeineGutscheine },
    { text: 'Gutscheine', subtitle: 'Gutscheine und Zehnerkarten für die Halle ausstellen', icon: 'tags', path: '/tco/gutscheine', permission: 'tco.gutschein:display', kpi: kpiGutscheine },
    { text: 'Arbeitsstunden', subtitle: 'Pflichtstunden je Jahr: Soll, Ist, Fehlstunden, Befreiungen, CSV', icon: 'time-account', path: '/tco/arbeitsstunden', permission: 'tco.arbeitsstunden:display' },
    { text: 'Schadensmeldungen', subtitle: 'Meldungen bearbeiten, Plätze sperren', icon: 'wrench', path: '/tco/instandhaltung', permission: 'tco.instandhaltung:display', kpi: kpiSchaden },
    { text: 'Zählerstände', subtitle: 'Strom, Gas, Wasser erfassen und auswerten', icon: 'measuring-point', path: '/tco/zaehler', permission: 'tco.zaehler:display', kpi: kpiZaehler },
    { text: 'Inventar', subtitle: 'Geräte und Material: Standort, Zustand, Ausleihe, Prüfungen', icon: 'inventory', path: '/tco/inventar', permission: 'tco.inventar:display' },
    { text: 'Sollstellungen', subtitle: 'Beitragseinzug per SEPA-Lastschrift', icon: 'collections-insight', path: '/tco/sollstellung', permission: 'tco.soll:display' },
    { text: 'FI-Belege', subtitle: 'Bankimport, Belege, Storno', icon: 'accounting-document-verification', path: '/tco/fi', permission: 'tco.fi:display' },
    { text: 'Zahlungslauf', subtitle: 'Auszahlungen freigeben und als SEPA-Überweisung ausführen', icon: 'journey-depart', path: '/tco/zahlungslauf', permission: 'tco.zahlungslauf:display' },
    { text: 'Onlinezahlungen', subtitle: 'Online, Kartenleser, PayPal: klären, verfolgen, auswerten', icon: 'credit-card', path: '/tco/zahlungen', permission: 'tco.onlinezahlung:display|tco.onlinezahlung:auswertung' },
    { text: 'Mahnwesen', subtitle: 'Zahlungserinnerungen und Mahnungen, Vorschlag und Läufe, Mahnsperren', icon: 'monitor-payments', path: '/tco/mahnwesen', permission: 'tco.mahnung:display' },
    { text: 'Beitragsforecast', subtitle: 'Hochrechnung der Beitragseinnahmen', icon: 'trend-up', path: '/tco/forecast', permission: 'tco.forecast:display' },
    { text: 'Einnahmen und Ausgaben', subtitle: 'Jahresübersicht, Geldkonten, Liquidität', icon: 'bar-chart', path: '/tco/finanz', permission: 'tco.finanz:display' },
    { text: 'Jahresabschluss', subtitle: 'EAR, Vermögensübersicht, Anlagevermögen', icon: 'expense-report', path: '/tco/abschluss', permission: 'tco.abschluss:display' },
    { text: 'Kassenprüfung', subtitle: 'Bestände, Stichprobe der Belege, Feststellungen und Prüfbericht', icon: 'validate', path: '/tco/kassenpruefung', permission: 'tco.kassenpruefung:display' },
    { text: 'Haushaltsplan', subtitle: 'Budget je Konto, Soll-Ist, Liquidität, Vorhaben', icon: 'simulate', path: '/tco/haushalt', permission: 'tco.haushalt:display', kpi: kpiHaushalt },
    { text: 'Projekte', subtitle: 'Kosten, Termine (Gantt), Arbeitseinsatz, Material, Projektantrag', icon: 'gantt-bars', path: '/tco/projekte', permission: 'tco.projekte:display', kpi: kpiProjekte },
    { text: 'Zuwendungsbestätigungen', subtitle: 'Spendenbescheinigungen: Einzel, Sammel, Jahreslauf', icon: 'signature', path: '/tco/zuwendung', permission: 'tco.zuwendung:display', kpi: kpiZuwendung },
    { text: 'Sponsoren', subtitle: 'Bandenwerbung und Sponsorenverträge: Laufzeit, Kündigungstermin, Abrechnung', icon: 'customer-financial-fact-sheet', path: '/tco/sponsoren', permission: 'tco.sponsoren:display', kpi: kpiSponsoren },
    { text: 'Dokumenten-Upload', subtitle: 'Belege gesammelt nach Paperless', icon: 'upload-to-cloud', path: '/tco/upload', permission: 'tco.upload:execute' },
    { text: 'Dokumentensuche', subtitle: 'Volltextsuche in Paperless', icon: 'sys-find', path: '/tco/dokumentsuche', permission: 'tco.dokumentsuche:display' },
    { text: 'Dokumenteneingang', subtitle: 'E-Mails und Anhänge nach Regeln ablegen, Prüfliste', icon: 'inbox', path: '/tco/dokumenteneingang', permission: 'tco.eingang:display', kpi: kpiEingang },
  ],
};

export default mod;
