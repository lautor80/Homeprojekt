import { nachSeite } from '@core/nachladen';
import { claudeVerbrauch } from '@core/pages/einstellungen/ClaudeVerbrauch';
import type { WebModule } from '@core/platform';

// Kapitel der Einstellungen, Abschnitte der Schnittstellen, öffentliche Seiten und weitere Seiten: ebenfalls erst bei Bedarf
// (Geräte-Prüfung 08.12.2026 – sie hielten ihre ganze App im Startpaket fest)
const FirmaLogo = nachSeite(() => import('./Stammdaten'), 'FirmaLogo');
const FirmaTab = nachSeite(() => import('./Stammdaten'), 'FirmaTab');
const MailtexteTab = nachSeite(() => import('./Stammdaten'), 'MailtexteTab');
const Stammdaten = nachSeite(() => import('./Stammdaten'), 'Stammdaten');
const Datenimport = nachSeite(() => import('./Datenimport'), 'Datenimport');
const PaperlessMigration = nachSeite(() => import('./PaperlessMigration'), 'PaperlessMigration');
const RueckmeldungSeite = nachSeite(() => import('./RueckmeldungSeite'), 'RueckmeldungSeite');
const MailWorkflowsTab = nachSeite(() => import('./MailWorkflowsTab'), 'MailWorkflowsTab');
const LeseprofileTab = nachSeite(() => import('./beleg/LeseprofileTab'), 'LeseprofileTab');

// Seiten der Apps: erst beim Öffnen geladen (web/src/nachladen.ts) – nur Komponenten, die ausschließlich als Route dienen
const AuftraegeListe = nachSeite(() => import('./AuftraegeListe'), 'AuftraegeListe');
const AuftragDetail = nachSeite(() => import('./AuftragDetail'), 'AuftragDetail');
const Kontakte = nachSeite(() => import('./Kontakte'), 'Kontakte');
const Posteingang = nachSeite(() => import('./eingang/Posteingang'), 'Posteingang');

/** Transportmodul (Euroflex Auftragsverwaltung) */
const mod: WebModule = {
  id: 'transport',
  name: 'Euroflex',
  icon: 'shipping-status',
  nav: [
    {
      text: 'Euroflex',
      children: [
        { text: 'Aufträge', icon: 'shipping-status', path: '/transport/auftraege', permission: 'transport.auftraege:display' },
        { text: 'Posteingang', icon: 'inbox', path: '/transport/posteingang', permission: 'transport.eingang:display' },
        { text: 'Kontakte', icon: 'contacts', path: '/transport/kontakte', permission: 'transport.kontakte:display' },
        // fachliche Listen heißen „Stammdaten“ nur noch als Begriff (#232, E5/N7): Firma, Bank und Texte stehen in den Einstellungen
        { text: 'Produkte und Wertelisten', icon: 'database', path: '/transport/stammdaten', permission: 'transport.stammdaten:edit' },
      ],
    },
  ],
  // persönlicher Link aus der Erinnerung: der Frachtführer meldet seine Termine, ohne Anmeldung
  oeffentlich: [{ pfad: '/rueckmeldung', component: RueckmeldungSeite }],
  // Kapitel „Euroflex“ der App Einstellungen (Administration → Einstellungen, #232 E1)
  // Abschnitte in der App Schnittstellen (Administration → Schnittstellen, #232 S1/S4)
  schnittstellen: [
    { reiter: 'Paperless', id: 'migration', text: 'Euroflex: Migration lokaler Auftragsordner', permission: 'transport.import:execute', component: PaperlessMigration },
    { reiter: 'SAP', id: 'sap', text: 'Datenimport aus SAP', permission: 'transport.import:execute', component: Datenimport },
  ],
  logos: [{ id: 'ausdrucke', text: 'Ausdrucke (Seitenverhältnis ca. 6:1)', permission: 'transport.stammdaten:edit', component: FirmaLogo }],
  einstellungen: [
    { id: 'firma', text: 'Firma und Bank', icon: 'building', permission: 'transport.stammdaten:edit', component: FirmaTab },
    { id: 'mailtexte', text: 'E-Mail-Texte', icon: 'email', permission: 'transport.stammdaten:edit', component: MailtexteTab },
    { id: 'mailworkflows', text: 'Mail-Workflows (Eingang und Versand)', icon: 'email-read', permission: 'transport.stammdaten:edit', component: MailWorkflowsTab },
    // Auftrag aus Beleg: Funktion transport.beleg.profile aus = Recht nicht vorhanden = Kapitel nicht sichtbar
    { id: 'leseprofile', text: 'Leseprofile (Auftrag aus Beleg)', icon: 'add-document', permission: 'transport.leseprofile:edit', component: LeseprofileTab },
    { id: 'claude', text: 'Claude-Verbrauch', icon: 'line-chart', permission: 'transport.kiverbrauch:display', component: claudeVerbrauch('transport', 'transport.kiverbrauch.abruf') },
  ],
  routes: [
    { path: '/transport/auftraege', component: AuftraegeListe, permission: 'transport.auftraege:display' },
    { path: '/transport/auftraege/neu/:typ', component: AuftragDetail, permission: 'transport.auftraege:edit' },
    { path: '/transport/auftraege/:nr', component: AuftragDetail, permission: 'transport.auftraege:display' },
    { path: '/transport/stammdaten', component: Stammdaten, permission: 'transport.stammdaten:edit' },
    { path: '/transport/posteingang', component: Posteingang, permission: 'transport.eingang:display' },
    { path: '/transport/kontakte', component: Kontakte, permission: 'transport.kontakte:display' },
  ],
  tiles: [
    { text: 'Auftragsverwaltung', subtitle: 'Fracht- und Holzträgeraufträge', icon: 'shipping-status', path: '/transport/auftraege', permission: 'transport.auftraege:display' },
    { text: 'Posteingang', subtitle: 'E-Mails aus Outlook den Aufträgen zuordnen', icon: 'inbox', path: '/transport/posteingang', permission: 'transport.eingang:display' },
    { text: 'Kontakte', subtitle: 'Kunden, Unternehmer, Rechnungsempfänger', icon: 'contacts', path: '/transport/kontakte', permission: 'transport.kontakte:display' },
    { text: 'Produkte und Wertelisten', subtitle: 'Produkte, Fahrzeugtypen, Ladegut, Ladeweisen', icon: 'database', path: '/transport/stammdaten', permission: 'transport.stammdaten:edit' },
  ],
};

export default mod;
