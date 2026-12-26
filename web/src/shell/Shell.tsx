import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Avatar, Button, Dialog, IllustratedMessage, NavigationLayout, ShellBar, ShellBarBranding, ShellBarItem,
  SideNavigation, SideNavigationGroup, SideNavigationItem, SideNavigationSubItem, UserMenu, UserMenuAccount, UserMenuItem,
} from '@ui5/webcomponents-react';
import { useSession, useCan, useFunktion } from '../session';
import { versionMenue, versionText } from '../version';
import versionStand from '../version-stand.json';
import { VersionenDialog } from './VersionenDialog';
import { SeitenRahmen } from './SeitenRahmen';
import { coreRoutes } from './core';
import { useNavHinweise } from '../navhinweis';
import { abgeschaltetePfade, behaelterEintraege, navAnordnen, navAufbauen, pfadAbgeschaltet, pfadAusserhalbZeitraum } from './nav';
import { useNav } from './navDaten';
import { buendelZuPfad, navBuendeln } from './nav-buendel';
import { tagAnzeige } from '../datum';
import { ArbeitsvorratWaechter } from '../arbeitsvorrat';
import { appAdresse } from '../appAdresse';
import { enabledModules, imKontext } from '../modules';
import type { NavEntry, RouteDef } from '../platform';
import { ChangePasswordForm } from '../pages/AuthPages';
import { toast } from '../toast';
import { api } from '../api';
import { klickApp, klickNutzungStarten, nutzungMelden } from '../klickNutzung';
import { aktuelleErscheinung, erscheinungSetzen } from '../theme';
import { AblageProvider } from '../ablage';
import { pushAuffrischen } from '../push';
import { PushDialog } from './PushDialog';
import { NeuigkeitenDialog } from './NeuigkeitenDialog';
import { glockeMarkieren } from './glocke';
import { HilfeProvider, useHilfe } from '../hilfeKontext';
import { appsAusNav, type HilfeVideo } from '../hilfe';
import type { KapitelKopf } from '../handbuch';
import { HilfeZurSeite } from '../components/HilfeVideos';
import { PortalSuche } from '../components/PortalSuche';
import { BREITE, istKlein, useKlein, DIALOG_BREITE } from '../geraet';
import { einstellungSetzen, useEinstellung, type Navigation } from '../benutzerEinstellungen';
import { useFavoriten } from '../favoriten';
import { SaisonKopf } from './Saison';
import { ZweiFaktorDialog } from './ZweiFaktorDialog';
import { SitzungenDialog } from './SitzungenDialog';

/** Navigation (#646): Bezeichnungen der persönlichen Einstellung im Benutzermenü */
const NAVIGATION: Record<Navigation, string> = { auto: 'Automatisch (Handy und Tablet: Kacheln)', kacheln: 'Immer Kacheln', leiste: 'Immer Seitenleiste' };

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';
}

function NoAccess() {
  return <IllustratedMessage name="UnableToLoad" titleText="Keine Berechtigung" subtitleText="Für diese Seite fehlt dir die Berechtigung." />;
}

function NotFound() {
  return <IllustratedMessage name="PageNotFound" titleText="Seite nicht gefunden" />;
}

/** App, die es nur in einem Zeitraum des Jahres gibt (z. B. Mannschaftsmeldung) – statt „nicht gefunden“: wann wieder */
function AusserhalbZeitraum({ app, von, bis, ab }: { app: string; von: string; bis: string; ab: string }) {
  const wieder = new Date(`${ab}T12:00:00`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return <IllustratedMessage name="NoActivities" titleText={`„${app}“ ist zurzeit geschlossen`}
                             subtitleText={`Die App gibt es jedes Jahr vom ${tagAnzeige(von)} bis ${tagAnzeige(bis)} – wieder ab ${wieder}.`} />;
}

/** Shell samt Hilfe und Neuigkeiten (Knopf „Hilfe“ der Apps, Glocke „Was ist neu“): sichtbar ist, was im Menü des Benutzers steht */
export function ShellMitHilfe() {
  const { me } = useSession();
  const can = useCan();
  const an = useFunktion();
  const apps = useMemo(() => appsAusNav(navAufbauen(enabledModules(me.modules), can, an)), [me]); // eslint-disable-line react-hooks/exhaustive-deps
  return <HilfeProvider apps={apps}><Shell /></HilfeProvider>;
}

export function Shell() {
  const { me, logout } = useSession();
  const can = useCan();
  const an = useFunktion();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(istKlein(BREITE.tablet));
  // Navigation (#646, persönliche Einstellung): nur Kacheln der Startseite oder Seitenleiste – „automatisch“ = Kacheln bis Tablet
  const navModus = useEinstellung('navigation');
  const tabletOderHandy = useKlein(BREITE.tablet);
  // Suche (#671): am Rechner und Tablet quer in der Kopfzeile, auf Handy und Tablet hochkant (bis 900 px) auf der Startseite
  const sucheImKopf = !tabletOderHandy;
  const nurKacheln = navModus === 'kacheln' || (navModus === 'auto' && tabletOderHandy);
  // im Kachelmodus öffnet das Menüsymbol die Seitenleiste nur kurz (bis zur nächsten Auswahl)
  const [leisteKurz, setLeisteKurz] = useState(false);
  const leisteSichtbar = !nurKacheln || leisteKurz;
  const [menuOpen, setMenuOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const [zfOpen, setZfOpen] = useState(false);
  const [sitzungenOpen, setSitzungenOpen] = useState(false);
  // nach einer Anmeldung mit Notfallcode daran erinnern, neue Codes zu erstellen bzw. die App neu einzurichten
  useEffect(() => {
    if (!sessionStorage.getItem('portal:notfallcode-benutzt')) return;
    sessionStorage.removeItem('portal:notfallcode-benutzt');
    toast('Du hast dich mit einem Notfallcode angemeldet. Im Benutzermenü unter „Zwei-Faktor-Anmeldung“ siehst du, wie viele noch übrig sind.', 10000);
  }, []);
  const [versionenOpen, setVersionenOpen] = useState(false);
  // „Was ist neu“ (Glocke in der Kopfzeile): Zahl der ungelesenen Neuigkeiten (hilfeKontext.tsx)
  const [neuOpen, setNeuOpen] = useState(false);
  const hilfe = useHilfe();
  const neuAnzahl = hilfe?.neu.length ?? 0;
  // ungelesene Neuigkeiten: Glocke leuchtet rot (glocke.ts)
  const shellbarRef = useRef<HTMLElement | null>(null);
  useEffect(() => glockeMarkieren(shellbarRef.current, neuAnzahl > 0), [neuAnzahl]);
  // Hilfe immer erreichbar (Fragezeichen in der Kopfzeile): Hilfe zur geöffneten App, sonst die App „Hilfe und Videos“
  const [hilfeOffen, setHilfeOffen] = useState<{ videos: HilfeVideo[]; kapitel: KapitelKopf | null } | null>(null);
  const hilfeHier = hilfe?.videosZurSeite(appAdresse(location.pathname)) ?? [];
  const kapitelHier = hilfe?.kapitelZurSeite(appAdresse(location.pathname)) ?? null;
  const hatHilfeHier = hilfeHier.length > 0 || !!kapitelHier;
  // Push-Nachrichten: Anmeldung dieses Geräts nach dem Anmelden auffrischen (nur wenn der Benutzer sie hier eingeschaltet hat)
  useEffect(() => { void pushAuffrischen(me.user.id); }, [me.user.id]);
  const [dunkel, setDunkel] = useState(aktuelleErscheinung() === 'dunkel');
  const profileRef = useRef<HTMLElement | null>(null);
  // Weltenwandler: ohne neue Anmeldung zu anderen Benutzern mit dieser Rolle wechseln (Berechtigungstests)
  const [welten, setWelten] = useState<{ id: string; username: string; name: string; rollen: string; ursprung: boolean }[]>([]);
  const wandler = me.user.roles.includes('WELTENWANDLER');
  useEffect(() => {
    if (!wandler) { setWelten([]); return; }
    api.get<{ benutzer: typeof welten }>('/api/auth/weltenwandler').then((r) => setWelten(r.benutzer)).catch(() => setWelten([]));
  }, [wandler, me.user.id]);
  async function wechseln(id: string) {
    setMenuOpen(false);
    try {
      const r = await api.post<{ name: string }>('/api/auth/weltenwandler', { userId: id });
      sessionStorage.setItem('weltenwandler.meldung', `Gewechselt zu ${r.name}.`);
      window.location.assign('/');
    } catch (e) { toast((e as Error).message, 6000); }
  }
  useEffect(() => {
    const m = sessionStorage.getItem('weltenwandler.meldung');
    if (m) { sessionStorage.removeItem('weltenwandler.meldung'); toast(m, 4000); }
  }, []);

  const modules = enabledModules(me.modules);
  const orgName = (me.settings['org.name'] as string) || 'Portal';
  /** Kopf: Organisation, dahinter der angemeldete Benutzer – „TC Oberthal · Torsten Laub (TorstenLaub)“ */
  const kopfTitel = `${orgName} · ${me.user.displayName && me.user.displayName !== me.user.username
    ? `${me.user.displayName} (${me.user.username})` : me.user.username}`;
  const logo = me.settings['org.logo'] as string | undefined;
  const version = versionText(me.version);
  // Benutzermenü: „Version 0.6“ immer sichtbar (auch ohne Bauangaben), Klick öffnet die Versionen mit neuen Apps und Änderungen
  const versionImMenue = versionMenue(me.version, versionStand);

  // Navigation: Start, Fachmodule, Administration – gefiltert nach Berechtigung (gleiche Quelle wie die Startseite)
  const nav = useNav(modules, me.user.id, can, an, me);
  // Favoriten (angepinnt und häufig genutzt) als eigene Gruppe direkt unter „Start“
  const { favoriten } = useFavoriten(nav);
  // persönliche Anordnung der Startseite (Reihenfolge, Ordner, ausgeblendete Apps) gilt auch hier
  const anordnung = useEinstellung('startseite.anordnung');
  const navGeordnet = useMemo(() => navBuendeln(navAnordnen(nav, anordnung)), [nav, anordnung]);
  // Reiter über Seiten, die sich einen Menüeintrag teilen (z. B. Zähler und Balkonkraftwerk)
  const buendel = useMemo(() => buendelZuPfad(navGeordnet, location.pathname), [navGeordnet, location.pathname]);
  const favGeordnet = useMemo(() => behaelterEintraege(favoriten.map((f) => ({ ...f.eintrag, children: undefined, trenner: false })), 'Favoriten', anordnung, true),
    [favoriten, anordnung]);
  // Funktionsschalter (#232, F1): Seiten abgeschalteter Apps gibt es nicht – auch nicht über die Adresszeile
  const ausPfade = useMemo(() => abgeschaltetePfade(modules, an), [me]); // eslint-disable-line react-hooks/exhaustive-deps

  const routes: RouteDef[] = [...coreRoutes, ...modules.flatMap((m) => m.routes)];
  // Bausteine eines Moduls (z. B. TCO-Ablagefeld → TCO-Paperless) nur auf seinen eigenen und auf allgemeinen Seiten,
  // nicht in einer anderen App (Vermietung legt in ihr eigenes Paperless ab) – 20.12.2026
  const widgets = modules.flatMap((m) => (m.sideWidgets ?? []).filter((w) => can(w.permission) && imKontext(m.id, location.pathname)));
  const waechter = modules.flatMap((m) => m.waechter ?? []).filter((w) => can(w.permission));
  // Hinweise an Menüeinträgen („3 neu“) – am Eintrag selbst und, solange eingeklappt, an der Gruppe darüber
  const hinweise = useNavHinweise();
  const neu = (e: NavEntry): number => (e.seiten ? e.seiten.reduce((n, s) => n + neu(s), 0) : e.path ? hinweise[e.path] ?? 0 : 0) + (e.children ?? []).reduce((n, c) => n + neu(c), 0);
  // roter Tag am Eintrag (CSS: [data-neu]::after); Tooltip nennt die Anzahl
  const tag = (e: NavEntry) => { const n = neu(e); return n ? { 'data-neu': n > 99 ? '99+' : String(n), tooltip: `${e.text} – ${n} neue Aufgabe${n === 1 ? '' : 'n'}` } : {}; };

  /** Auf dem Handy liegt die Navigation über dem Inhalt: nach der Auswahl wieder einklappen */
  const gehe = (path: string) => { navigate(path); if (istKlein(BREITE.handy)) setCollapsed(true); setLeisteKurz(false); };
  const navigationSetzen = (n: Navigation) => {
    setMenuOpen(false); setLeisteKurz(false);
    if (n !== 'kacheln') setCollapsed(istKlein(BREITE.tablet));
    einstellungSetzen('navigation', n).then(() => toast(`Navigation: ${NAVIGATION[n]}`)).catch((e) => toast((e as Error).message, 6000));
  };
  // externe Ziele (z. B. Fanshop) öffnen sich in einem neuen Tab – das Portal bleibt, wo es ist
  const oeffne = (e: NavEntry) => { if (e.extern) window.open(e.extern, '_blank', 'noopener,noreferrer'); else if (e.path) gehe(e.path); };

  const isSelected = (path?: string) =>
    !!path && (path === '/' ? location.pathname === '/' : location.pathname === path || location.pathname.startsWith(path + '/'));

  const istGewaehlt = (e: NavEntry) => (e.seiten ? e.seiten.some((s) => isSelected(s.path)) : isSelected(e.path));

  // Stufe 2: Eintrag (direkt aufrufbar oder mit Stufe 3 aufklappbar), Stufe 3: Untereintrag
  const seiteEingeklappt = nurKacheln ? false : collapsed;
  const eingerueckt = seiteEingeklappt ? undefined : { display: 'block', marginInlineStart: '1.5rem' };
  const sub = (e: NavEntry) => (
    <SideNavigationSubItem key={e.path ?? e.text} text={e.text} icon={e.icon} {...tag(e)} selected={istGewaehlt(e)}
                           style={eingerueckt} className={e.trenner ? 'portal-side__trenner' : undefined}
                           onClick={() => oeffne(e)} />
  );
  // Stufe-2-Gruppen sind eingeklappt; nur die Gruppe mit der geöffneten Seite klappt automatisch auf.
  // Der Benutzer kann jede Gruppe selbst auf- und zuklappen (der Zustand bleibt bis zum Seitenwechsel in eine andere Gruppe).
  const enthaeltAktiv = (e: NavEntry): boolean => !!e.children?.some((c) => istGewaehlt(c) || enthaeltAktiv(c));
  // `favorit`: Eintrag der Gruppe „Favoriten“ – ohne Auswahlmarke, die trägt der Eintrag an seinem Platz im Menü
  const item = (e: NavEntry, einruecken = false, favorit = false) => (
    <SideNavigationItem key={e.path ?? e.text} text={e.text} icon={e.icon} {...tag(e)} selected={!favorit && !e.children && istGewaehlt(e)}
                        style={einruecken ? eingerueckt : undefined}
                        expanded={e.children ? enthaeltAktiv(e) : undefined} unselectable={!!e.children}
                        onClick={() => !e.children && oeffne(e)}>
      {e.children?.map(sub)}
    </SideNavigationItem>
  );

  return (
    <AblageProvider>
      {/* Arbeitsvorrat (#232, V2): neue Einträge am Menüeintrag „Start“ */}
      <ArbeitsvorratWaechter />
      {waechter.map((w, i) => <w.component key={i} />)}
      <NavigationLayout
        mode={!leisteSichtbar ? 'Collapsed' : nurKacheln || !collapsed ? 'Expanded' : 'Collapsed'}
        style={{ height: '100%' }}
        header={
          <ShellBar
            ref={(el) => { shellbarRef.current = el as HTMLElement | null; glockeMarkieren(shellbarRef.current, neuAnzahl > 0); }}
            primaryTitle={kopfTitel}
            branding={
              <ShellBarBranding onClick={() => navigate('/')} logo={(
                // Logo und aktive Version (Uhrzeit des Codes) – am Logo, weil das Handy den Titel daneben ausblendet
                <span className="portal-kopf__logo" title={version?.titel}>
                  {logo && <img src={logo} alt="" />}
                  {version && <small className="portal-kopf__version">{version.text}</small>}
                  {/* Seite neu laden (z. B. nach einem Update) – eigener Klick, nicht „zur Startseite“ des Logos */}
                  <Button icon="refresh" design="Transparent" tooltip="Seite neu laden" accessibleName="Seite neu laden" className="portal-kopf__neu"
                          onClick={(e) => { e.stopPropagation(); window.location.reload(); }} />
                </span>
              )}>
                {kopfTitel}
              </ShellBarBranding>
            }
            startButton={<Button icon="menu2" design="Transparent" tooltip="Navigation ein-/ausblenden" accessibleName="Navigation ein-/ausblenden"
                                 onClick={() => (nurKacheln ? setLeisteKurz(!leisteKurz) : setCollapsed(!collapsed))} />}
            profile={<Avatar initials={initials(me.user.displayName)} ref={(el) => { profileRef.current = el as HTMLElement | null; }} />}
            onProfileClick={() => setMenuOpen(true)}
            // Suche (#671): links der Glocke, auf jeder Seite sichtbar, nie zur Lupe eingeklappt – auf dem Handy auf der Startseite
            searchField={sucheImKopf ? <PortalSuche ort="kopf" /> : undefined}
            showSearchField={sucheImKopf}
            disableSearchCollapse
            hideSearchButton
            showNotifications
            notificationsCount={neuAnzahl ? (neuAnzahl > 99 ? '99+' : String(neuAnzahl)) : undefined}
            onNotificationsClick={() => setNeuOpen(true)}
          >
            {/* Kachelmodus (#646): ohne Seitenleiste führt „Start“ zurück zu den Kacheln – mit der Zahl neuer Einträge im Arbeitsvorrat */}
            {nurKacheln && location.pathname !== '/' && (
              <ShellBarItem icon="home" text="Start" count={hinweise['/'] ? String(hinweise['/']) : undefined} {...{ 'stable-dom-ref': 'start' }}
                            onClick={() => gehe('/')} />
            )}
            <ShellBarItem icon="sys-help" text={hatHilfeHier ? 'Hilfe zu dieser App' : 'Hilfe und Videos'} {...{ 'stable-dom-ref': 'hilfe' }}
                          onClick={() => (hatHilfeHier ? setHilfeOffen({ videos: hilfeHier, kapitel: kapitelHier }) : gehe('/hilfe'))} />
          </ShellBar>
        }
        sideContent={!leisteSichtbar ? undefined : (
          <div className={`portal-side${seiteEingeklappt ? ' portal-side--eingeklappt' : ''}`}>
          <SideNavigation collapsed={seiteEingeklappt} className="portal-side__nav">
            {navGeordnet.slice(0, 1).map((e) => item(e))}
            {favGeordnet.length > 0 && (
              <SideNavigationGroup text="Favoriten" expanded>
                {favGeordnet.map((f) => item(f, false, true))}
              </SideNavigationGroup>
            )}
            {navGeordnet.slice(1).map((e) =>
              e.children ? (
                <SideNavigationGroup key={e.text} text={e.text} expanded>
                  {e.children.map((c) => item(c, !!e.einruecken))}
                </SideNavigationGroup>
              ) : (
                item(e)
              ),
            )}
          </SideNavigation>
          {widgets.length > 0 && (
            <div className={`portal-side__widgets${seiteEingeklappt ? ' portal-side__widgets--eingeklappt' : ''}`}>
              {widgets.map((w, i) => <w.component key={i} collapsed={seiteEingeklappt} />)}
            </div>
          )}
          </div>
        )}
      >
        <div className="portal-content">
          {/* saisonale Leiste unter der Kopfzeile (im Advent die Lichterkette) – Einstellung „Saisonale Gestaltung“ */}
          <SaisonKopf />
          {buendel && (
            <nav className="portal-buendel" aria-label={buendel.text}>
              {buendel.seiten!.map((s) => (
                <button key={s.path} type="button" className="portal-buendel__reiter" aria-current={s.path === location.pathname ? 'page' : undefined} onClick={() => oeffne(s)}>{s.text}</button>
              ))}
            </nav>
          )}
          <Routes>
            {routes.map((r) => {
              const C = r.component;
              const zu = pfadAbgeschaltet(r.path, ausPfade) ? pfadAusserhalbZeitraum(modules, r.path, me.aus?.zeitraum) : null;
              const el: ReactElement = zu ? <AusserhalbZeitraum {...zu} /> : pfadAbgeschaltet(r.path, ausPfade) ? <NotFound />
                : can(r.permission) ? <><Nutzung pfad={appAdresse(location.pathname) === location.pathname ? r.path : appAdresse(location.pathname)} /><SeitenRahmen><C /></SeitenRahmen></> : <NoAccess />;
              return <Route key={r.path} path={r.path} element={el} />;
            })}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </div>
      </NavigationLayout>

      <UserMenu
        open={menuOpen}
        opener={profileRef.current}
        onClose={() => setMenuOpen(false)}
        onSignOutClick={() => { setMenuOpen(false); logout(); }}
        onItemClick={(e) => {
          const d = (e.detail.item as HTMLElement | undefined)?.dataset;
          if (d?.wechsel) wechseln(d.wechsel);
          if (d?.navigation) navigationSetzen(d.navigation as Navigation);
        }}
        accounts={
          <UserMenuAccount
            titleText={me.user.displayName}
            subtitleText={me.user.username}
            description={me.user.roles.join(', ')}
            avatarInitials={initials(me.user.displayName)}
            selected
          />
        }
      >
        {wandler && welten.some((w) => w.id !== me.user.id) && (
          <UserMenuItem icon="switch-views" text="Benutzer wechseln (Weltenwandler)">
            {welten.filter((w) => w.id !== me.user.id).map((w) => (
              <UserMenuItem key={w.id} icon={w.ursprung ? 'home' : 'person-placeholder'} text={`${w.name}${w.ursprung ? ' (Anmeldung)' : ''}`}
                            additionalText={w.rollen || w.username} data-wechsel={w.id} />
            ))}
          </UserMenuItem>
        )}
        {/* Navigation (#646): persönliche Einstellung, gilt auf allen Geräten */}
        <UserMenuItem icon="menu" text="Navigation" additionalText={NAVIGATION[navModus]}>
          {(Object.keys(NAVIGATION) as Navigation[]).map((n) => (
            <UserMenuItem key={n} icon={n === navModus ? 'accept' : 'border'} text={NAVIGATION[n]} data-navigation={n} />
          ))}
        </UserMenuItem>
        <UserMenuItem icon="learning-assistant" text="Hilfe und Videos" onClick={() => { setMenuOpen(false); gehe('/hilfe'); }} />
        <UserMenuItem icon="bell" text="Benachrichtigungen" onClick={() => { setMenuOpen(false); setPushOpen(true); }} />
        <UserMenuItem icon="key" text="Passwort ändern" onClick={() => { setMenuOpen(false); setPwOpen(true); }} />
        <UserMenuItem icon="locked" text="Zwei-Faktor-Anmeldung" onClick={() => { setMenuOpen(false); setZfOpen(true); }} />
        <UserMenuItem icon="laptop" text="Meine Sitzungen" onClick={() => { setMenuOpen(false); setSitzungenOpen(true); }} />
        {/* aktive Version im Benutzermenü – Klick zeigt alle Versionen mit neuen Apps und Änderungen (Neu laden: Knopf am Logo) */}
        <UserMenuItem icon="history" text={versionImMenue.text} additionalText={versionImMenue.zusatz} tooltip={versionImMenue.titel}
                      onClick={() => { setMenuOpen(false); setVersionenOpen(true); }} />
        <UserMenuItem icon={dunkel ? 'light-mode' : 'dark-mode'} text={dunkel ? 'Helles Design' : 'Dunkles Design'}
                      onClick={() => { const d = !dunkel; setDunkel(d); erscheinungSetzen(d ? 'dunkel' : 'hell'); setMenuOpen(false); }} />
      </UserMenu>

      {pushOpen && <PushDialog onClose={() => setPushOpen(false)} />}
      {zfOpen && <ZweiFaktorDialog onClose={() => setZfOpen(false)} />}
      {sitzungenOpen && <SitzungenDialog onClose={() => setSitzungenOpen(false)} />}
      {versionenOpen && <VersionenDialog aktiv={versionImMenue.nummer} titel={versionImMenue.titel} onClose={() => setVersionenOpen(false)}
                                         onApp={(p) => { setVersionenOpen(false); gehe(p); }} />}
      <Dialog open={pwOpen} headerText="Passwort ändern" onClose={() => setPwOpen(false)} style={{ width: DIALOG_BREITE.S }}>
        {pwOpen && <ChangePasswordForm onDone={() => { setPwOpen(false); toast('Passwort geändert'); }} />}
      </Dialog>
      <Neuigkeiten offen={neuOpen} setOffen={setNeuOpen} onApp={gehe} />
      {hilfeOffen && <HilfeZurSeite kapitel={hilfeOffen.kapitel} videos={hilfeOffen.videos} onClose={() => setHilfeOffen(null)} />}
    </AblageProvider>
  );
}

/**
 * „Was ist neu“: öffnet sich nach der Anmeldung von selbst, wenn es Ungelesenes gibt (einmal je Sitzung im Browser-Tab);
 * danach über die Glocke in der Kopfzeile. Was der Dialog zeigt, gilt als gelesen.
 */
function Neuigkeiten({ offen, setOffen, onApp }: { offen: boolean; setOffen: (o: boolean) => void; onApp: (p: string) => void }) {
  const hilfe = useHilfe();
  const anzahl = hilfe?.neu.length ?? 0;
  useEffect(() => {
    // nicht in automatisierten Browsern (Browser-Tests): der Dialog läge über der Seite, die der Test bedient
    if (!anzahl || !hilfe?.versionen.length || navigator.webdriver) return;
    try { if (sessionStorage.getItem(NEU_GEZEIGT)) return; sessionStorage.setItem(NEU_GEZEIGT, '1'); } catch { /* privater Modus: trotzdem zeigen */ }
    setOffen(true);
  }, [anzahl, hilfe?.versionen.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return offen ? <NeuigkeitenDialog onClose={() => setOffen(false)} onApp={(p) => { setOffen(false); onApp(p); }} /> : null;
}
const NEU_GEZEIGT = 'portal.neuigkeiten.gezeigt';



/** Aufruf einer App für die Nutzungsstatistik melden (still, Fehler ohne Wirkung) */
function Nutzung({ pfad }: { pfad: string }) {
  useEffect(() => {
    nutzungMelden('/api/nutzung', { pfad });
    // Klicks auf Knöpfe, Menüs und Reiter dieser App zählen (klickNutzung.ts)
    klickApp(pfad);
    klickNutzungStarten();
    return () => klickApp('');
  }, [pfad]);
  return null;
}
