import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, FlexBox, MessageStrip } from '@ui5/webcomponents-react';
import { api, ApiError, SITZUNG_PRUEFEN } from './api';
import { SessionContext, type Me, benutzerMerken } from './session';
import { einstellungenUebernehmen } from './benutzerEinstellungen';
import { ForcedPasswordPage, KennwortSetzenPage, LoginPage, SetupPage } from './pages/AuthPages';
import { OAuthFreigabePage } from './pages/OAuthFreigabePage';
import { ZweiFaktorPflichtSeite } from './shell/ZweiFaktorPflichtSeite';
import { allModules, enabledModules } from './modules';
import { ShellMitHilfe } from './shell/Shell';
import { SeitenRahmen } from './shell/SeitenRahmen';
import { applyBranding } from './branding';
import { pushBeiAbmeldung } from './push';
import { pfadErlaubt, zielAbholen, zielMerken, zielVergessen } from './anmeldeziel';

/** Freigabeseite des Claude-Zugriffs (server/src/oauth.ts FREIGABE_SEITE) – ohne Menü, nach der Anmeldung */
const OAUTH_FREIGABE = '/oauth/freigabe';

type State =
  | { kind: 'loading' }
  | { kind: 'setup' }
  | { kind: 'login'; settings: Record<string, unknown> }
  | { kind: 'ready'; me: Me }
  | { kind: 'error'; message: string }
  /** ohne Anmeldung: Einmal-Link (?kennwort=) oder öffentliche Modulseite (z. B. /beitritt) */
  | { kind: 'oeffentlich'; settings: Record<string, unknown> };

export function App() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const navigate = useNavigate();
  /**
   * Nach jeder An- und Abmeldung auf die Startseite – über den Router, nicht über window.history:
   * Der Router bekommt eine direkte Änderung der Adresse nicht mit und zeigte nach der Anmeldung
   * weiter die zuletzt offene Seite (Adresse „/“, Inhalt z. B. Mitglieder).
   */
  const zurStartseite = useCallback(() => navigate('/', { replace: true }), [navigate]);
  // load() bleibt stabil (sonst liefe es bei jedem Seitenwechsel neu) – der Router wird deshalb über eine Referenz erreicht
  const navRef = useRef(navigate);
  navRef.current = navigate;

  const load = useCallback(async () => {
    try {
      const { needsSetup } = await api.get<{ needsSetup: boolean }>('/api/setup/status');
      if (needsSetup) return setState({ kind: 'setup' });
      const q = new URLSearchParams(window.location.search);
      if (q.has('kennwort') || oeffentlicheSeite(window.location.pathname, null)) {
        const settings = await api.get<Record<string, unknown>>('/api/settings/public');
        if (q.has('kennwort') || oeffentlicheSeite(window.location.pathname, settings)) {
          applyBranding(settings);
          return setState({ kind: 'oeffentlich', settings });
        }
      }
      try {
        const me = await api.get<Me>('/api/auth/me');
        applyBranding(me.settings);
        // nach der Registrierung über einen Einladungslink: die erste Anmeldung führt einmal zum gemerkten Ziel (anmeldeziel.ts)
        if (window.location.pathname === '/') {
          const ziel = zielAbholen(allModules().flatMap((m) => m.nachAnmeldung ?? []));
          if (ziel) navRef.current(ziel, { replace: true });
        }
        setState({ kind: 'ready', me });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          const settings = await api.get<Record<string, unknown>>('/api/settings/public');
          applyBranding(settings);
          setState({ kind: 'login', settings });
        } else throw e;
      }
    } catch (e) {
      setState({ kind: 'error', message: (e as Error).message });
    }
  }, []);

  const logout = useCallback(async () => {
    // Push-Nachrichten: Dieses Gerät bekommt nach dem Abmelden nichts mehr für diesen Benutzer
    await pushBeiAbmeldung();
    await api.post('/api/auth/logout').catch(() => {});
    zurStartseite();
    await load();
  }, [load, zurStartseite]);

  useEffect(() => { load(); }, [load]);

  /**
   * Berechtigungen aktuell halten: Rollen können sich während einer offenen Sitzung ändern (Administration →
   * Benutzer/Rollen). Ohne Abgleich zeigte die Seitenleiste weiter Apps, für die der Server längst „Keine
   * Berechtigung“ meldet. Abgleich still im Hintergrund – bei jeder solchen Meldung, beim Zurückkehren in den
   * Tab und jede Minute; neu gerendert wird nur bei tatsächlicher Änderung.
   */
  const bereit = state.kind === 'ready';
  useEffect(() => {
    if (!bereit) return;
    let zuletzt = 0;
    let laeuft = false;
    const pruefen = async () => {
      if (laeuft || Date.now() - zuletzt < 3000) return;
      laeuft = true; zuletzt = Date.now();
      try {
        const neu = await api.get<Me>('/api/auth/me');
        setState((s) => {
          if (s.kind !== 'ready') return s;
          const schluessel = (m: Me) => JSON.stringify([m.user, [...m.permissions].sort(), m.modules, [...(m.aus?.ids ?? [])].sort(), [...(m.aus?.rechte ?? [])].sort()]);
          return schluessel(s.me) === schluessel(neu) ? s : { kind: 'ready', me: neu };
        });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) load(); // abgemeldet bzw. gesperrt → Anmeldeseite
      } finally { laeuft = false; }
    };
    const sichtbar = () => { if (document.visibilityState === 'visible') pruefen(); };
    window.addEventListener(SITZUNG_PRUEFEN, pruefen);
    window.addEventListener('focus', pruefen);
    document.addEventListener('visibilitychange', sichtbar);
    const takt = window.setInterval(() => { if (document.visibilityState === 'visible') pruefen(); }, 60_000);
    return () => {
      window.removeEventListener(SITZUNG_PRUEFEN, pruefen);
      window.removeEventListener('focus', pruefen);
      document.removeEventListener('visibilitychange', sichtbar);
      window.clearInterval(takt);
    };
  }, [bereit, load]);

  switch (state.kind) {
    case 'loading':
      return <FlexBox justifyContent="Center" alignItems="Center" style={{ height: '100%' }}><BusyIndicator active /></FlexBox>;
    case 'error':
      return <MessageStrip design="Negative" hideCloseButton>Server nicht erreichbar: {state.message}</MessageStrip>;
    case 'setup':
      return <SetupPage onDone={load} />;
    case 'oeffentlich': {
      const orgName = (state.settings['org.name'] as string) ?? 'Portal';
      const logo = state.settings['org.logo'] as string | undefined;
      const fertig = () => { zurStartseite(); load(); };
      const token = new URLSearchParams(window.location.search).get('kennwort');
      if (token) return <KennwortSetzenPage orgName={orgName} logo={logo} token={token} onDone={fertig} />;
      const Seite = oeffentlicheSeite(window.location.pathname, state.settings);
      return Seite ? <SeitenRahmen><Seite orgName={orgName} logo={logo} onFertig={fertig} /></SeitenRahmen> : null;
    }
    case 'login': {
      // nach der Anmeldung auf der Startseite landen, nicht auf der zuletzt im Browser offenen Seite –
      // außer bei Pfaden, die ein Modul ausdrücklich erhält (z. B. QR-Code-Links „Schaden melden“)
      const pfad = window.location.pathname.replace(/\/+$/, '');
      const ids = (state.settings.module as string[] | undefined) ?? [];
      // Freigabe für den Claude-Zugriff (OAuth): nach der Anmeldung auf derselben Seite bleiben
      const bleiben = pfad === OAUTH_FREIGABE || enabledModules(ids).some((m) => pfadErlaubt(pfad, m.nachAnmeldung ?? []));
      return <LoginPage orgName={(state.settings['org.name'] as string) ?? 'Portal'} logo={state.settings['org.logo'] as string | undefined}
                        hinweis={bleiben ? 'Nach der Anmeldung geht es direkt zur aufgerufenen Seite weiter.' : undefined}
                        onRegistrierung={bleiben ? () => zielMerken(`${pfad}${window.location.search}`) : undefined}
                        onDone={() => { if (bleiben) zielVergessen(); else zurStartseite(); load(); }}
                        registrierung={(state.settings.registrierung as { pfad: string; titel: string; text: string } | null) ?? null} />;
    }
    case 'ready':
      if (state.me.user.mustChangePassword) return <ForcedPasswordPage onDone={load} onLogout={logout} />;
      // Zwei-Faktor-Pflicht über eine Rolle: erst einrichten, dann weiter (Server lässt bis dahin nur /api/auth/ zu)
      if (state.me.user.zweiFaktorPflicht) {
        return (
          <SessionContext.Provider value={{ me: state.me, reload: load, logout }}>
            <ZweiFaktorPflichtSeite onDone={load} onLogout={logout} />
          </SessionContext.Provider>
        );
      }
      if (window.location.pathname.replace(/\/+$/, '') === OAUTH_FREIGABE) return <OAuthFreigabePage />;
      benutzerMerken(state.me.user.id); // für Speicher im Browser je Benutzer (z. B. Ablageordner)
      einstellungenUebernehmen(state.me.einstellungen); // persönliche Einstellungen (#646)
      return (
        <SessionContext.Provider value={{ me: state.me, reload: load, logout }}>
          <ShellMitHilfe />
        </SessionContext.Provider>
      );
  }
}

/** öffentliche Seite eines aktiven Moduls zum Pfad (settings = null: nur prüfen, ob ein Modul den Pfad kennt) */
function oeffentlicheSeite(pfad: string, settings: Record<string, unknown> | null) {
  const ids = settings ? ((settings.module as string[] | undefined) ?? []) : null;
  const mods = ids ? enabledModules(ids) : allModules();
  for (const m of mods) {
    const s = m.oeffentlich?.find((x) => x.pfad === pfad.replace(/\/+$/, ''));
    if (s) return s.component;
  }
  return null;
}
