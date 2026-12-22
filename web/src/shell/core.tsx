import type { NavEntry, RouteDef } from '../platform';
import { HomePage } from '../pages/HomePage';
import { nachSeite } from '../nachladen';

// Seiten der Administration: erst beim Öffnen geladen (nachladen.ts, Geräte-Prüfung 08.12.2026) – nur die Startseite steht im Startpaket
const UsersPage = nachSeite(() => import('../pages/UsersPage'), 'UsersPage');
const RolesPage = nachSeite(() => import('../pages/RolesPage'), 'RolesPage');
const RollenmatrixPage = nachSeite(() => import('../pages/RollenmatrixPage'), 'RollenmatrixPage');
const AuditPage = nachSeite(() => import('../pages/AuditPage'), 'AuditPage');
const EinstellungenPage = nachSeite(() => import('../pages/EinstellungenPage'), 'EinstellungenPage');
const SchnittstellenPage = nachSeite(() => import('../pages/SchnittstellenPage'), 'SchnittstellenPage');
const ZuAnbindungen = nachSeite(() => import('../pages/SchnittstellenPage'), 'ZuAnbindungen');
const ZuApiSchluessel = nachSeite(() => import('../pages/SchnittstellenPage'), 'ZuApiSchluessel');
const ZuPaperlessZuordnung = nachSeite(() => import('../pages/SchnittstellenPage'), 'ZuPaperlessZuordnung');
const BackupPage = nachSeite(() => import('../pages/BackupPage'), 'BackupPage');
const StatistikPage = nachSeite(() => import('../pages/StatistikPage'), 'StatistikPage');
const SperrenPage = nachSeite(() => import('../pages/SperrenPage'), 'SperrenPage');
const TabellenPage = nachSeite(() => import('../pages/TabellenPage'), 'TabellenPage');
const MailProtokollPage = nachSeite(() => import('../pages/MailProtokollPage'), 'MailProtokollPage');
const FunktionenPage = nachSeite(() => import('../pages/FunktionenPage'), 'FunktionenPage');
const JobsPage = nachSeite(() => import('../pages/JobsPage'), 'JobsPage');
const SicherheitPage = nachSeite(() => import('../pages/SicherheitPage'), 'SicherheitPage');

// Hilfe und Neuigkeiten: erst beim Öffnen geladen (nachladen.ts)
const HilfePage = nachSeite(() => import('../pages/HilfePage'), 'HilfePage');
const HilfePflegePage = nachSeite(() => import('../pages/HilfePage'), 'HilfePflegePage');
const HandbuchPage = nachSeite(() => import('../pages/HandbuchPage'), 'HandbuchPage');

export const coreNav: { home: NavEntry; hilfe: NavEntry; admin: NavEntry } = {
  home: { text: 'Start', icon: 'home', path: '/' },
  // für jeden Angemeldeten: Erklärvideos zu den eigenen Apps und alle Neuigkeiten (pages/HilfePage.tsx)
  hilfe: { text: 'Hilfe und Videos', icon: 'learning-assistant', path: '/hilfe' },
  admin: {
    text: 'Administration',
    einruecken: true,
    // Fünf Gruppen (#232, A1) – dieselbe Gliederung wie die Rollenpflege (server/src/permissions.ts),
    // geprüft in server/test/menue_rollenpflege.test.ts. Das Zahnrad steht nur für Einstellungen (B4).
    children: [
      {
        text: 'Benutzer und Rechte', icon: 'user-settings',
        children: [
          { text: 'Benutzer', icon: 'group', path: '/admin/benutzer', permission: 'core.users:display', stichworte: 'Berechtigungen Rechte Zugang Login Anmeldung Passwort' },
          { text: 'Rollen', icon: 'role', path: '/admin/rollen', permission: 'core.roles:display', stichworte: 'Berechtigungen Berechtigungsapp Berechtigungsverwaltung Rechte App-Berechtigungen Zugriff' },
          { text: 'Rollenmatrix', icon: 'grid', path: '/admin/rollenmatrix', permission: 'core.roles:display', stichworte: 'Berechtigungen Berechtigungsapp Berechtigungsübersicht Rechte App-Berechtigungen Zugriff Übersicht' },
        ],
      },
      {
        text: 'Einstellungen', icon: 'action-settings',
        children: [
          { text: 'Einstellungen', icon: 'action-settings', path: '/admin/einstellungen', permission: 'core.settings:edit' },
          { text: 'Funktionen', icon: 'activate', path: '/admin/funktionen', permission: 'core.funktionen:edit' },
          { text: 'Hilfe und Neuigkeiten', icon: 'sys-help', path: '/admin/hilfe', permission: 'core.hilfe:edit' },
        ],
      },
      {
        text: 'Schnittstellen', icon: 'connected',
        children: [
          // eine App, ein Reiter je Schnittstelle (#232, S1) – Anbindungen, Paperless-Zuordnung und API-Schlüssel sind darin aufgegangen
          { text: 'Schnittstellen', icon: 'connected', path: '/admin/schnittstellen', permission: 'core.settings:edit|core.apikeys:display' },
        ],
      },
      {
        text: 'Protokolle', icon: 'history',
        children: [
          { text: 'Änderungsbelege', icon: 'history', path: '/admin/aenderungsbelege', permission: 'core.audit:display' },
          { text: 'E-Mail-Protokoll', icon: 'email', path: '/admin/mailprotokoll', permission: 'core.mail:display' },
          { text: 'Statistik', icon: 'line-chart', path: '/admin/statistik', permission: 'core.statistik:display' },
        ],
      },
      {
        text: 'System', icon: 'it-system',
        children: [
          { text: 'Sicherung', icon: 'shield', path: '/admin/sicherung', permission: 'core.backup:create' },
          { text: 'Sperren', icon: 'locked', path: '/admin/sperren', permission: 'core.sperren:admin' },
          { text: 'Tabellenansicht', icon: 'table-view', path: '/admin/tabellen', permission: 'core.tabellen:display' },
          { text: 'Jobs', icon: 'time-entry-request', path: '/admin/jobs', permission: 'core.jobs:display' },
          { text: 'Sicherheit', icon: 'key', path: '/admin/sicherheit', permission: 'core.sicherheit:display', stichworte: 'Anmeldeprotokoll Zwei-Faktor 2FA Pflicht Inaktivität Abmeldung Sitzungen Sicherheits-Check Fehlversuche' },
        ],
      },
    ],
  },
};

export const coreRoutes: RouteDef[] = [
  { path: '/', component: HomePage },
  { path: '/admin/benutzer', component: UsersPage, permission: 'core.users:display' },
  { path: '/admin/rollen', component: RolesPage, permission: 'core.roles:display' },
  { path: '/admin/rollenmatrix', component: RollenmatrixPage, permission: 'core.roles:display' },
  { path: '/admin/api-schluessel', component: ZuApiSchluessel, permission: 'core.apikeys:display' },
  { path: '/admin/aenderungsbelege', component: AuditPage, permission: 'core.audit:display' },
  { path: '/admin/mailprotokoll', component: MailProtokollPage, permission: 'core.mail:display' },
  // ohne eigenes Recht: Die App zeigt die Kapitel, die der Benutzer sehen darf (#232, E1 – web/src/einstellungen.ts)
  { path: '/admin/einstellungen', component: EinstellungenPage },
  { path: '/admin/funktionen', component: FunktionenPage, permission: 'core.funktionen:edit' },
  { path: '/hilfe', component: HilfePage },
  // Anwenderhandbuch: Kapitel zu den eigenen Apps (pages/HandbuchPage.tsx)
  { path: '/hilfe/handbuch', component: HandbuchPage },
  { path: '/hilfe/handbuch/:id', component: HandbuchPage },
  { path: '/admin/hilfe', component: HilfePflegePage, permission: 'core.hilfe:edit' },
  // App „Schnittstellen“ (#232, S1); die bisherigen Adressen springen in den passenden Reiter
  // ohne eigenes Recht: Die App zeigt die Reiter, die der Benutzer sehen darf (web/src/schnittstellen.ts)
  { path: '/admin/schnittstellen', component: SchnittstellenPage },
  { path: '/admin/anbindungen', component: ZuAnbindungen, permission: 'core.settings:edit' },
  { path: '/admin/paperless', component: ZuPaperlessZuordnung, permission: 'core.settings:edit' },
  { path: '/admin/sperren', component: SperrenPage, permission: 'core.sperren:admin' },
  { path: '/admin/sicherung', component: BackupPage, permission: 'core.backup:create' },
  { path: '/admin/statistik', component: StatistikPage, permission: 'core.statistik:display' },
  { path: '/admin/tabellen', component: TabellenPage, permission: 'core.tabellen:display' },
  { path: '/admin/jobs', component: JobsPage, permission: 'core.jobs:display' },
  { path: '/admin/sicherheit', component: SicherheitPage, permission: 'core.sicherheit:display' },
];
