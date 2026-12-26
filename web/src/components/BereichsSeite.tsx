import { useRef, useState, type ReactNode } from 'react';
import { Icon, Link, Menu, MenuItem, SegmentedButton, SegmentedButtonItem, Title } from '@ui5/webcomponents-react';
import { Eingebettet } from './AppPage';
import { HilfeHinweis, useHilfeKnopf } from './HilfeVideos';

/**
 * Seite eines Objekts mit wenigen Reitern, unter denen bestehende Apps eingebettet stehen (26.12.2026, zuerst: Haus der
 * Vermietung). Kopf und Reiter bleiben stehen, nur der Inhalt rollt. Hat ein Reiter mehrere Teile, wählt man sie über einen
 * Umschalter – nie Reiter in Reitern. Über den Namen wechselt man zum selben Bereich eines anderen Objekts.
 */
export interface BereichsReiter { key: string; text: string; teile: { key: string; text: string }[] }
interface Props {
  titel: string;
  /** Rücksprung über dem Namen, z. B. „Alle Häuser“ */
  zurueck?: { text: string; onClick: () => void };
  /** andere Objekte für den Wechsel über den Namen */
  wechsel?: { tooltip: string; liste: { id: number; text: string; icon?: string }[]; aktiv: number; onWahl: (id: number) => void };
  aktionen?: ReactNode;
  reiter: BereichsReiter[];
  /** Teile des offenen Bereichs, auch wenn er kein Reiter ist (Einstellungen) */
  teile: { key: string; text: string }[];
  ueberschrift?: string;
  aktiv: string;
  onBereich: (key: string) => void;
  children: ReactNode;
}

export function BereichsSeite({ titel, zurueck, wechsel, aktionen, reiter, teile, ueberschrift, aktiv, onBereich, children }: Props) {
  const hilfe = useHilfeKnopf();
  const knopf = useRef<HTMLButtonElement>(null);
  const [offen, setOffen] = useState(false);
  return (
    <div className="portal-objekt">
      <header className="portal-objekt__kopf">
        {zurueck && <Link className="portal-objekt__zurueck" onClick={zurueck.onClick}><Icon name="navigation-left-arrow" /> {zurueck.text}</Link>}
        <div className="portal-objekt__zeile">
          <Title level="H2" className="portal-objekt__titel">
            {wechsel && wechsel.liste.length > 1 ? (
              <button ref={knopf} type="button" className="portal-objekt__wechsel" title={wechsel.tooltip} aria-haspopup="menu" aria-expanded={offen} onClick={() => setOffen(true)}>
                <span>{titel}</span><Icon name="slim-arrow-down" />
              </button>
            ) : titel}
          </Title>
          <span className="portal-objekt__aktionen">{aktionen}{hilfe}</span>
        </div>
        {wechsel && <Menu open={offen} opener={knopf.current ?? undefined} onClose={() => setOffen(false)}
          onItemClick={(e) => { setOffen(false); const id = Number((e.detail.item as HTMLElement).dataset.id); if (id !== wechsel.aktiv) wechsel.onWahl(id); }}>
          {wechsel.liste.map((x) => <MenuItem key={x.id} data-id={x.id} icon={x.icon} text={x.text} additionalText={x.id === wechsel.aktiv ? 'geöffnet' : undefined} />)}
        </Menu>}
      </header>
      <nav className="portal-buendel" aria-label={titel}>
        {reiter.map((r) => (
          <button key={r.key} type="button" className="portal-buendel__reiter" aria-current={r.teile.some((t) => t.key === aktiv) ? 'page' : undefined} onClick={() => onBereich(r.teile[0].key)}>{r.text}</button>
        ))}
      </nav>
      <div className="portal-objekt__inhalt" key={aktiv}>
        <HilfeHinweis />
        {ueberschrift && <Title level="H4" style={{ marginBottom: '0.75rem' }}>{ueberschrift}</Title>}
        {teile.length > 1 && (
          <SegmentedButton className="portal-objekt__teile" accessibleName="Ansicht" onSelectionChange={(e) => { const k = (e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.key; if (k && k !== aktiv) onBereich(k); }}>
            {teile.map((t) => <SegmentedButtonItem key={t.key} data-key={t.key} selected={t.key === aktiv}>{t.text}</SegmentedButtonItem>)}
          </SegmentedButton>
        )}
        <Eingebettet>{children}</Eingebettet>
      </div>
    </div>
  );
}
