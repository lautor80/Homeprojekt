import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@ui5/webcomponents-react';
import { useCan, useFunktion, useSession } from '../session';
import { enabledModules } from '../modules';
import type { HomeTile, NavEntry, StartKachel } from '../platform';
import { Tile, ZusatzTile } from '../components/Tile';
import { navAufbauen } from '../shell/nav';
import { StartArbeitsvorrat } from '../arbeitsvorrat';
import { SaisonBand } from '../shell/Saison';
import { useHilfe } from '../hilfeKontext';
import { PortalSuche } from '../components/PortalSuche';
import { BREITE, useKlein } from '../geraet';
import { useFavoriten } from '../favoriten';
import { coreTiles } from '../shell/coreKacheln';
import { startAnker, startStelleMerken, useStartRuecksprung } from '../startRuecksprung';
import '../components/hilfe.css';


/**
 * Startseite im Stil des Fiori Launchpad: oben der Arbeitsvorrat aller Anwendungen, darunter Kacheln mit Absprung –
 * aufgebaut wie die Seitenleiste.
 *  Stufe 1 (z. B. „TC Oberthal“, „Administration“): Bereich mit eigener Überschrift
 *  Stufe 2 mit Untereinträgen (z. B. „Mitglieder“): Gruppe innerhalb des Bereichs
 *  Stufe 2/3 mit Ziel: Kachel
 * Untertitel und Kennzahlen kommen aus den Kacheln der Module (gleicher Pfad), sonst nur der Name.
 */
export function HomePage() {
  const { me } = useSession();
  const can = useCan();
  const an = useFunktion();
  const navigate = useNavigate();
  const modules = enabledModules(me.modules);
  // Suche: auf Handy und Tablet hochkant (bis 900 px) auf der Startseite, sonst in der Kopfzeile (#671, gleiche Grenze wie shell/Shell.tsx)
  const handy = useKlein(BREITE.tablet);

  // Zusatzangaben je Pfad aus den Modul-Kacheln
  const extra = new Map<string, HomeTile>();
  for (const t of coreTiles) if (can(t.permission)) extra.set(t.path, t);
  for (const m of modules) for (const t of m.tiles ?? []) if (can(t.permission)) extra.set(t.path, t);
  const kachel = (e: NavEntry): HomeTile => ({ ...extra.get(e.path!), text: e.text, icon: e.icon ?? extra.get(e.path!)?.icon ?? 'action', path: e.path! });

  const nav = navAufbauen(modules, can, an).filter((e) => e.path !== '/');
  // Zusatzkacheln (z. B. „Claude-Verbrauch“): stehen hinter der Kachel der App `neben` und lassen sich als Favorit anpinnen
  const zusatz = modules.flatMap((m) => m.startKacheln ?? []).filter((k) => can(k.permission));
  const zusatzJePfad = new Map<string, StartKachel>(zusatz.map((k) => [k.path, k]));
  const zusatzEintraege: NavEntry[] = zusatz.map((k) => ({ text: k.text, icon: k.icon, path: k.path }));
  // nur Bereiche mit Apps; lose Einträge der Stufe 1 (z. B. „Hilfe und Videos“) bekommen keinen eigenen Bereich „Allgemein“ mehr
  // (Wunsch Torsten 09.12.2026) – die Hilfe steht im Band oben und am Fragezeichen der Kopfzeile
  const bereiche = nav.filter((e) => e.children?.length);

  const heute = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  // Vorname liefert der Server (Mitglied, Hallenkunde, sonst aus dem Anzeigenamen – „Laub, Torsten“ → Torsten)
  const vorname = me.user.vorname || me.user.displayName;
  // Favoriten: angepinnte Apps (Stern an jeder Kachel), aufgefüllt mit den häufig genutzten
  const { favoriten, angepinnt, umschalten } = useFavoriten(zusatz.length ? [...nav, ...zusatzEintraege] : nav);
  // Rücksprung: zurück aus einer App landet man wieder bei der Kachel, von der man kam (startRuecksprung.ts)
  const wurzel = useRef<HTMLDivElement>(null);
  useStartRuecksprung(wurzel);
  const oeffnen = (e: NavEntry, bereich: string) => {
    if (e.extern) { window.open(e.extern, '_blank', 'noopener,noreferrer'); return; }
    const anker = startAnker(bereich, e.path!);
    startStelleMerken(anker, wurzel.current?.querySelector<HTMLElement>(`[data-start-anker="${CSS.escape(anker)}"]`));
    navigate(e.path!);
  };
  const stern = (pfad: string) => ({ an: angepinnt.includes(pfad), onUmschalten: () => umschalten(pfad) });
  const breit = (k: StartKachel, bereich: string, zusatzText?: string) => (
    <ZusatzTile key={k.path} kachel={k} anker={startAnker(bereich, k.path)} onOpen={() => oeffnen({ text: k.text, path: k.path }, bereich)}
                stern={stern(k.path)} zusatz={zusatzText} />
  );
  const kacheln = (l: NavEntry[], bereich: string) => (
    <div className="portal-tiles">
      {l.flatMap((e) => [
        <Tile key={e.path} tile={kachel(e)} anker={startAnker(bereich, e.path!)} onOpen={() => oeffnen(e, bereich)} stern={stern(e.path!)} />,
        ...zusatz.filter((k) => k.neben === e.path).map((k) => breit(k, bereich)),
      ])}
    </div>
  );

  return (
    <div className="portal-home" ref={wurzel}>
      {/* Begrüßung – zur Jahreszeit bzw. zum Anlass mit Gruß und Motiv (Einstellung „Saisonale Gestaltung“) */}
      <SaisonBand className="portal-home__head"
                  kopf={<h1 className="portal-home__greeting">Hallo {vorname}</h1>}
                  rest={<div className="portal-home__meta">{me.settings['org.name'] as string} · {heute}</div>} />

      {/* Suche (#646): auf dem Handy hier, ab Tablet in der Kopfzeile links der Glocke (#671) */}
      {handy && <PortalSuche ort="start" />}

      {/* Arbeitsvorrat aller Anwendungen (#232, V2) – ohne Einträge unsichtbar */}
      <StartArbeitsvorrat />

      {/* Hilfe gut sichtbar: Erklärvideos und Anleitungen zu den eigenen Apps (pages/HilfePage.tsx) */}
      <StartHilfe onOpen={() => navigate('/hilfe')} />

      {/* Favoriten: angepinnt (Stern) und häufig genutzt – ganz oben, damit die wichtigsten Apps einen Klick entfernt sind */}
      {favoriten.length > 0 && (
        <section className="portal-bereich portal-bereich--favoriten">
          <h2 className="portal-bereich__titel"><Icon name="favorite" />Favoriten</h2>
          <div className="portal-tiles">
            {favoriten.map((f) => {
              const z = zusatzJePfad.get(f.pfad);
              if (z) return breit(z, 'Favoriten', f.angepinnt ? undefined : 'häufig genutzt');
              return (
                <Tile key={f.pfad} tile={kachel(f.eintrag)} anker={startAnker('Favoriten', f.pfad)} onOpen={() => oeffnen(f.eintrag, 'Favoriten')} zusatz={f.angepinnt ? undefined : 'häufig genutzt'}
                      stern={{ an: f.angepinnt, onUmschalten: () => umschalten(f.pfad) }} />
              );
            })}
          </div>
        </section>
      )}

      {bereiche.map((b) => {
        const direkt = (b.children ?? []).filter((c) => !c.children && c.path);
        const gruppen = (b.children ?? []).filter((c) => c.children?.length);
        return (
          <section key={b.text} className="portal-bereich">
            <h2 className="portal-bereich__titel">
              {b.icon && <Icon name={b.icon} />}
              {b.text}
            </h2>
            {direkt.length > 0 && kacheln(direkt, b.text)}
            {gruppen.map((g) => (
              <div key={g.text} className="portal-bereich__gruppe">
                <h3 className="portal-group__title">
                  {g.icon && <Icon name={g.icon} />}
                  {g.text}
                </h3>
                {kacheln(g.children!.filter((c) => c.path), `${b.text}/${g.text}`)}
              </div>
            ))}
          </section>
        );
      })}

      {bereiche.length === 0 && (
        <div className="portal-section"><div className="portal-empty">Ihnen sind noch keine Anwendungen zugeordnet. Bitte wenden Sie sich an die Administration.</div></div>
      )}
    </div>
  );
}

/** Band „Erklärvideos und Anleitungen“ auf der Startseite – nur, wenn es zu den eigenen Apps welche gibt */
function StartHilfe({ onOpen }: { onOpen: () => void }) {
  const hilfe = useHilfe();
  const n = hilfe?.videos.length ?? 0;
  if (!n) return null;
  return (
    <button type="button" className="portal-start-hilfe" onClick={onOpen}>
      <Icon name="learning-assistant" className="portal-start-hilfe__icon" />
      <span className="portal-start-hilfe__text">
        <strong>Erklärvideos und Anleitungen</strong>
        <span>{n === 1 ? 'Eine Hilfe' : `${n} Hilfen`} zu deinen Apps – kurz erklärt, Schritt für Schritt</span>
      </span>
      <Icon name="navigation-right-arrow" />
    </button>
  );
}
