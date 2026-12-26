import type { ReactElement, ReactNode } from 'react';
import { Children, createContext, Fragment, isValidElement, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { Varianten, type VariantenProps } from './Varianten';
import { ImportKnopf } from './ImportDialog';
import { DynamicPage, DynamicPageHeader, DynamicPageTitle, Title, Text, Toolbar, ToolbarItem } from '@ui5/webcomponents-react';
import { FussLeiste } from './DialogFuss';
import { HilfeHinweis, useHilfeKnopf } from './HilfeVideos';
import { TabellenSpeicherContext, seitenRepid, tabellenLesen, type TabellenSpeicher } from './tabellenSpeicher';
import type { TabellenStand } from './tabellenAnsicht';

interface Props {
  title: string;
  subtitle?: string;
  /** Buttons rechts im Titelbereich */
  actions?: ReactNode;
  /** Ansichtsvarianten der App (Auswahl sichern/abrufen) – stehen vor den Buttons im Titelbereich */
  varianten?: VariantenProps<any>;
  /** Kopfbereich (z. B. Filter), wird beim Scrollen eingeklappt */
  header?: ReactElement;
  /** Fußleiste (z. B. Sichern/Abbrechen) */
  footer?: ReactNode;
  children: ReactNode;
}

/** Beliebige Elemente (Buttons, Suchfeld ...) als Toolbar-Einträge rechts im Titel. */
function toolbarItems(actions: ReactNode) {
  // Fragmente (auch verschachtelt, z. B. Varianten + Buttons der App) in einzelne Einträge auflösen
  const aufloesen = (n: ReactNode): ReactNode[] => Children.toArray(n).flatMap((c) =>
    (isValidElement<{ children?: ReactNode }>(c) && c.type === Fragment ? aufloesen(c.props.children) : [c]));
  const flat = aufloesen(actions);
  // Der Knopf „Importieren“ bleibt immer sichtbar: Bei wenig Platz (Laptop mit Seitenleiste, Tablet, Handy) wandern sonst
  // zuerst die hinteren Einträge ins „…“-Menü – die Ansichtsvarianten davor blieben stehen und der Import war nicht mehr zu sehen.
  // Ebenso die Hauptaktion (hervorgehobener Knopf, z. B. „Anlegen“) – wie bei Fiori wandert sie nie ins „…“-Menü.
  // Ebenso „Hilfe“: Sie soll gerade auf dem Handy sichtbar sein, nicht im „…“-Menü.
  const bleibt = (c: ReactNode) => isValidElement<{ design?: string; 'data-hilfe'?: boolean }>(c)
    && (c.type === ImportKnopf || c.props.design === 'Emphasized' || !!c.props['data-hilfe']);
  return flat.filter(Boolean).map((c, i) => (
    <ToolbarItem key={i} overflowPriority={bleibt(c) ? 'NeverOverflow' : 'Default'}>{c}</ToolbarItem>
  ));
}

/**
 * Eingebettet (#232, S1): Eine App, die als Reiter in einer anderen App steht (z. B. API-Schlüssel in „Schnittstellen“), zeigt
 * statt des eigenen Seitenrahmens nur Untertitel, Buttons, Inhalt und Fußleiste – Titel und Rahmen gehören der äußeren App.
 */
const EingebettetContext = createContext(false);
export function Eingebettet({ children }: { children: ReactNode }) {
  return <EingebettetContext.Provider value>{children}</EingebettetContext.Provider>;
}

/**
 * Varianten der Seite samt Filter und Sortierung ihrer Tabellen (tabellenSpeicher.ts): Der Stand der Tabellen wandert als Feld
 * `tabellen` in die Ansicht der App. Ohne eigene Varianten der App erscheint die Auswahl, sobald eine Tabelle angemeldet ist.
 */
function useSeitenVarianten(varianten: VariantenProps<any> | undefined, aus: boolean) {  
  const [stand, setStand] = useState<Record<string, TabellenStand>>({});
  const [anzahl, setAnzahl] = useState(0);
  const angemeldet = useRef(new Map<string, number>());
  const setzen = useCallback((id: string, s: TabellenStand) => setStand((alt) => {
    const neu = { ...alt };
    if (s.filter.length || s.sortierung.length || s.aus.length) neu[id] = s; else delete neu[id];
    return neu;
  }), []);
  const melden = useCallback((id: string, da: boolean) => {
    const m = angemeldet.current;
    const n = (m.get(id) ?? 0) + (da ? 1 : -1);
    if (n > 0) m.set(id, n); else m.delete(id);
    setAnzahl(m.size);
  }, []);
  const speicher = useMemo<TabellenSpeicher>(() => ({ stand, setzen, melden }), [stand, setzen, melden]);
  const repid = useMemo(() => seitenRepid(window.location.pathname), []);
  if (aus) return { speicher: null, varianten };
  const anwenden = (a: Record<string, unknown>) => setStand(tabellenLesen(a.tabellen));
  if (varianten) {
    return {
      speicher,
      varianten: {
        ...varianten, ansicht: { ...varianten.ansicht, tabellen: stand },
        onAnwenden: (a: Record<string, unknown>) => { varianten.onAnwenden(a); anwenden(a); },
        leer: varianten.leer ? { ...varianten.leer, tabellen: {} } : undefined,
      },
    };
  }
  return { speicher, varianten: anzahl > 0 ? { repid, ansicht: { tabellen: stand }, onAnwenden: anwenden, leer: { tabellen: {} } } : undefined };
}

/** Standard-Seitenrahmen im Fiori-Stil (DynamicPage). */
export function AppPage({ title, subtitle, actions: actions0, varianten: varianten0, header, footer, children }: Props) {
  // eingebettet: die Tabellen melden sich bei der äußeren App an (deren Varianten speichern sie)
  const eingebettet = useContext(EingebettetContext);
  const { speicher, varianten } = useSeitenVarianten(varianten0, eingebettet);
  // Knopf „Hilfe“ mit den Erklärvideos zur App (hilfeKontext.tsx) – nur wenn es welche gibt, eingebettet nicht (gehört der äußeren App)
  const hilfe = useHilfeKnopf();
  const eigene = hilfe && !eingebettet ? <>{actions0}{hilfe}</> : actions0;
  const actions = varianten ? <><Varianten {...varianten} />{eigene}</> : eigene;
  const inhalt = speicher ? <TabellenSpeicherContext.Provider value={speicher}>{children}</TabellenSpeicherContext.Provider> : children;
  if (eingebettet) {
    return (
      <div className="portal-eingebettet">
        {(subtitle || actions) && (
          <div className="portal-eingebettet__kopf">
            <Text className="portal-muted">{subtitle ?? ''}</Text>
            {actions ? <Toolbar design="Transparent" style={{ width: 'auto' }}>{toolbarItems(actions)}</Toolbar> : null}
          </div>
        )}
        {header && <div className="portal-eingebettet__filter">{header}</div>}
        {children}
        {footer ? <FussLeiste style={{ marginTop: '1rem' }} endContent={<>{footer}</>} /> : null}
      </div>
    );
  }
  return (
    <DynamicPage
      style={{ height: '100%' }}
      hidePinButton
      showFooter={!!footer}
      titleArea={
        <DynamicPageTitle
          heading={<Title level="H2">{title}</Title>}
          snappedHeading={<Title level="H3">{title}</Title>}
          subheading={subtitle ? <Text>{subtitle}</Text> : undefined}
          actionsBar={actions ? <Toolbar design="Transparent">{toolbarItems(actions)}</Toolbar> : undefined}
        />
      }
      headerArea={header ? <DynamicPageHeader>{header}</DynamicPageHeader> : undefined}
      footerArea={footer ? <FussLeiste className="portal-seitenfuss" endContent={<>{footer}</>} /> : undefined}
    >
      {/* Klasse statt Inline-Stil: Seiten mit Reitern füllen damit genau den sichtbaren Bereich (styles.css, „Nur ein Rollbereich“) */}
      <div className="portal-seite__inhalt"><HilfeHinweis />{inhalt}</div>
    </DynamicPage>
  );
}
