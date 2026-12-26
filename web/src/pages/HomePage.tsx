import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@ui5/webcomponents-react';
import { useCan, useFunktion, useSession } from '../session';
import { enabledModules } from '../modules';
import type { HomeTile, NavEntry, StartKachel } from '../platform';
import { ZusatzTile } from '../components/Tile';
import { useNav } from '../shell/navDaten';
import { StartArbeitsvorrat } from '../arbeitsvorrat';
import { SaisonBand } from '../shell/Saison';
import { useHilfe } from '../hilfeKontext';
import { PortalSuche } from '../components/PortalSuche';
import { BREITE, useKlein } from '../geraet';
import { useFavoriten } from '../favoriten';
import { coreTiles } from '../shell/coreKacheln';
import { startAnker, startStelleMerken, useStartRuecksprung } from '../startRuecksprung';
import { AnordnungFuss, AnordnungRueckgaengig, ausgeblendeteIn, KachelFlaeche, KachelZiehen, type AusgeblendetEintrag } from '../components/KachelAnordnung';
import { useEinstellung } from '../benutzerEinstellungen';
import { anordnen } from '../anordnung-regel';
import '../components/hilfe.css';


/**
 * Startseite im Stil des Fiori Launchpad: oben der Arbeitsvorrat aller Anwendungen, darunter Kacheln mit Absprung –
 * aufgebaut wie die Seitenleiste.
 *  Stufe 1 (z. B. „TC Oberthal“, „Administration“): Bereich mit eigener Überschrift
 *  Stufe 2 mit Untereinträgen (z. B. „Mitglieder“): Gruppe innerhalb des Bereichs
 *  Stufe 2/3 mit Ziel: Kachel
 * Untertitel und Kennzahlen kommen aus den Kacheln der Module (gleicher Pfad), sonst nur der Name.
 * Jede Kachelgruppe (Favoriten, lose Apps eines Bereichs, jede Gruppe) ordnet der Benutzer selbst: ziehen, Ordner,
 * ausblenden – components/KachelAnordnung.tsx; die Seitenleiste folgt derselben Anordnung (shell/nav.ts).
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
  const kachel = (e: NavEntry): HomeTile => ({ ...extra.get(e.path!), ...e.kachel, text: e.text, icon: e.icon ?? extra.get(e.path!)?.icon ?? 'action', path: e.path! });

  const nav = useNav(modules, me.user.id, can, an, me).filter((e) => e.path !== '/');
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
  const anordnung = useEinstellung('startseite.anordnung');
  const sichtbar = (behaelter: string, l: NavEntry[]) => anordnen(anordnung[behaelter], l.map((e) => e.path!)).elemente.length > 0;
  const stern = (pfad: string) => ({ an: angepinnt.includes(pfad), onUmschalten: () => umschalten(pfad) });
  const breit = (k: StartKachel, bereich: string, zusatzText?: string) => (
    <ZusatzTile key={k.path} kachel={k} anker={startAnker(bereich, k.path)} onOpen={() => oeffnen({ text: k.text, path: k.path }, bereich)}
                stern={stern(k.path)} zusatz={zusatzText} />
  );
  // Zusatzkacheln (z. B. „Claude-Verbrauch“) stehen fest hinter der Kachel ihrer App; in den Favoriten sind sie normale Elemente
  const flaeche = (l: NavEntry[], behaelter: string, gruppe: string, zusatzText?: (pfad: string) => string | undefined) => (
    <KachelFlaeche behaelter={behaelter} gruppe={gruppe} apps={l} kachel={kachel} oeffnen={(e) => oeffnen(e, behaelter)}
                   anker={(pfad) => startAnker(behaelter, pfad)} stern={stern} zusatz={zusatzText}
                   breit={(pfad) => { const k = zusatzJePfad.get(pfad); return k && breit(k, behaelter, zusatzText?.(pfad)); }}
                   neben={behaelter === 'Favoriten' ? undefined : (pfad) => zusatz.filter((k) => k.neben === pfad).map((k) => ({ pfad: k.path, node: breit(k, behaelter) }))} />
  );
  const favApps = favoriten.map((f) => f.eintrag);
  const haeufig = new Set(favoriten.filter((f) => !f.angepinnt).map((f) => f.pfad));
  const ausgeblendet: AusgeblendetEintrag[] = [
    ...ausgeblendeteIn(anordnung, 'Favoriten', 'Favoriten', favApps),
    ...bereiche.flatMap((b) => [
      ...ausgeblendeteIn(anordnung, b.text, b.text, (b.children ?? []).filter((c) => !c.children && c.path)),
      ...(b.children ?? []).filter((c) => c.children?.length).flatMap((g) => ausgeblendeteIn(anordnung, `${b.text}/${g.text}`, `${b.text} · ${g.text}`, g.children!.filter((c) => c.path))),
    ]),
  ];

  return (
    <KachelZiehen>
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
      {favoriten.length > 0 && sichtbar('Favoriten', favApps) && (
        <section className="portal-bereich portal-bereich--favoriten">
          <h2 className="portal-bereich__titel"><Icon name="favorite" />Favoriten</h2>
          {flaeche(favApps, 'Favoriten', 'Favoriten', (pfad) => (haeufig.has(pfad) ? 'häufig genutzt' : undefined))}
        </section>
      )}

      {bereiche.map((b) => {
        const direkt = (b.children ?? []).filter((c) => !c.children && c.path);
        const gruppen = (b.children ?? []).filter((c) => c.children?.length && sichtbar(`${b.text}/${c.text}`, c.children.filter((x) => x.path)));
        if (!gruppen.length && !sichtbar(b.text, direkt)) return null;
        return (
          <section key={b.text} className="portal-bereich">
            <h2 className="portal-bereich__titel">
              {b.icon && <Icon name={b.icon} />}
              {b.text}
            </h2>
            {direkt.length > 0 && <div className="portal-bereich__direkt">{flaeche(direkt, b.text, b.text)}</div>}
            {gruppen.map((g) => (
              <div key={g.text} className="portal-bereich__gruppe">
                <h3 className="portal-group__title">
                  {g.icon && <Icon name={g.icon} />}
                  {g.text}
                </h3>
                {flaeche(g.children!.filter((c) => c.path), `${b.text}/${g.text}`, g.text)}
              </div>
            ))}
          </section>
        );
      })}

      {bereiche.length === 0 && (
        <div className="portal-section"><div className="portal-empty">Dir sind noch keine Anwendungen zugeordnet. Bitte wende dich an die Administration.</div></div>
      )}

      {bereiche.length > 0 && <AnordnungFuss ausgeblendet={ausgeblendet} kachel={kachel} />}
      <AnordnungRueckgaengig />
    </div>
    </KachelZiehen>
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
