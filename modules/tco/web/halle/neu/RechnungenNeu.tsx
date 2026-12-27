import { type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Input, SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { AppPage, Eingebettet } from '@core/components/AppPage';
import { einstellungSetzen } from '@core/benutzerEinstellungen';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { eur } from '../../util';
import { WinterKontrolleDialog } from '../../WinterKontrolle';
import { HallenLastschrift } from '../HallenLastschrift';
import { VORRAT, type Vorrat, type vorratKennzahlen } from './regeln';

/** Umschalter zwischen bisheriger und neuer Ansicht von „Rechnungen verwalten“ – je Benutzer gemerkt, gilt auf allen Geräten */
export function HalleAnsichtKnopf({ nach }: { nach: 'neu' | 'bisher' }) {
  return (
    <Button icon="switch-views" tooltip={nach === 'neu' ? 'Zur neuen Ansicht mit Arbeitsvorrat und einem nächsten Schritt je Rechnung wechseln – zurück geht es jederzeit' : 'Zur bisherigen Ansicht wechseln'}
            onClick={() => { einstellungSetzen('halle.ansicht', nach).catch((e) => toast(`Ansicht nicht gespeichert: ${(e as Error).message}`, 7000)); }}>
      {nach === 'neu' ? 'Neue Ansicht' : 'Bisherige Ansicht'}
    </Button>
  );
}

/** Der nächste Schritt einer Person in Klartext, mit höchstens zwei Knöpfen; `ruhig` = nichts zu tun, nur Auskunft */
export function NaechsterSchritt({ titel, text, ruhig, children }: { titel: string; text: string; ruhig?: boolean; children?: ReactNode }) {
  return (
    <div className={`portal-rv__naechster${ruhig ? ' portal-rv__naechster--ruhig' : ''}`} role="group" aria-label="Nächster Schritt">
      <div><b>{ruhig ? titel : `Nächster Schritt: ${titel}`}</b><span className="portal-small portal-muted">{text}</span></div>
      {children && <div className="portal-rv__knoepfe">{children}</div>}
    </div>
  );
}

/**
 * Arbeitsvorrat als Kacheln: was ist zu tun, für wie viele Personen und wie viel Geld – statt eines Filters mit Statusnummern.
 * `vorrat` ist null, solange gesucht wird: Die Suche gilt über alle Kacheln, ein Tipp auf eine Kachel beendet sie.
 */
export function VorratKacheln({ kennzahlen, vorrat, onWahl, suche, setSuche }: {
  kennzahlen: ReturnType<typeof vorratKennzahlen> | null; vorrat: Vorrat | null; onWahl: (v: Vorrat) => void; suche: string; setSuche: (s: string) => void;
}) {
  return (
    <div className="portal-rv__vorrat">
      <div className="portal-rv__kacheln" role="tablist" aria-label="Arbeitsvorrat">
        {VORRAT.map((v) => {
          const k = v.key === 'erledigt' ? null : kennzahlen?.[v.key];
          return (
            <button key={v.key} type="button" role="tab" aria-selected={v.key === vorrat}
                    className={`portal-rv__kachel portal-rv__kachel--${v.key}${v.key === vorrat ? ' portal-rv__kachel--an' : ''}${k && !k.anzahl ? ' portal-rv__kachel--leer' : ''}`}
                    onClick={() => onWahl(v.key)}>
              <b>{v.key === 'erledigt' ? '✓' : k ? k.anzahl : '…'}</b>
              <span>{v.text}{k && k.anzahl > 0 && v.key !== 'problem' ? ` · ${eur(k.betrag)}` : ''}</span>
            </button>
          );
        })}
      </div>
      <Input className="portal-rv__suche" icon={<span />} placeholder="Name oder Rechnungsnummer" accessibleName="Person oder Rechnung suchen, in allen Status" value={suche} showClearIcon
             onInput={(e) => setSuche(e.target.value)} />
    </div>
  );
}

type Reiter = 'rechnungen' | 'lastschrift' | 'winter';

/**
 * „Rechnungen verwalten“, neue Ansicht (Torsten, 26.12.2026; Entwürfe in den Projektdateien Konzepte/rechnungen-verwalten):
 * Reiter Rechnungen (Arbeitsvorrat, nächster Schritt), Lastschrift (bisher nur die eigene App „Hallen-Lastschrift“) und
 * Winterhallenrunde (bisher ein Dialog). Ergänzt die bisherige Ansicht, ersetzt sie nicht – es sind dieselben Bausteine.
 */
export function RechnungenNeu({ rechnungen }: { rechnungen: (leiste: ReactNode) => ReactNode }) {
  const can = useCan();
  const an = useFunktion();
  const [params, setParams] = useSearchParams();
  const reiter: [Reiter, string][] = [
    ['rechnungen', 'Rechnungen'],
    ...(can('tco.halle:lastschrift') ? [['lastschrift', 'Lastschrift'] as [Reiter, string]] : []),
    ...(an('tco.halle.winterkontrolle') ? [['winter', 'Winterhallenrunde'] as [Reiter, string]] : []),
  ];
  const aktiv = reiter.find(([k]) => k === params.get('reiter'))?.[0] ?? 'rechnungen';
  const gehe = (r: Reiter) => setParams(r === 'rechnungen' ? {} : { reiter: r });
  const leiste = reiter.length > 1 ? (
    <div className="portal-rv__reiter">
      <SegmentedButton accessibleName="Bereich" onSelectionChange={(e) => gehe((e.detail.selectedItems[0] as HTMLElement).dataset.key as Reiter)}>
        {reiter.map(([k, t]) => <SegmentedButtonItem key={k} data-key={k} selected={k === aktiv}>{t}</SegmentedButtonItem>)}
      </SegmentedButton>
    </div>
  ) : null;
  if (aktiv === 'rechnungen') return <>{rechnungen(leiste)}</>;
  return (
    <AppPage title="Rechnungen verwalten" subtitle="Halle, Winterrunde, Sponsoren, Gutscheine: abrechnen, versenden, Zahlung verfolgen"
             actions={<HalleAnsichtKnopf nach="bisher" />}>
      {leiste}
      {aktiv === 'lastschrift' && <Eingebettet><HallenLastschrift /></Eingebettet>}
      {aktiv === 'winter' && <WinterKontrolleDialog open alsSeite onClose={() => gehe('rechnungen')} onAbrechnen={undefined} />}
    </AppPage>
  );
}
