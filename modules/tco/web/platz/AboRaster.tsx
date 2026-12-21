import { useState, type ReactNode } from 'react';
import { SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { useKlein } from '@core/geraet';
import { dat } from '../util';

/**
 * Wochenraster der Hallenstunden für Abos – eine Komponente für beide Sichten (20.12.2026):
 * Mitglied (Platz buchen → Abo-Bewerbung, eigener Stand) und Kassenwart/Hallenwart (Platzverwaltung → Abos → Saisonplan, mit Namen).
 * Die Sicht liefert je Stunde Farbe, Titel und Zeilen; Klick öffnet den Dialog der jeweiligen Sicht.
 */
export const WT_KURZ = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WT_LANG = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export interface RasterFeld { platz_id: number; wochentag: number; von: number; bis: number }
export interface ZellAnsicht { klasse: string; titel: ReactNode; zeilen?: ReactNode[]; gesperrt?: boolean; anzahl?: number; tooltip?: string }

export function AboRaster<T extends RasterFeld>({ felder, ansicht, onWaehle, gewaehlt }: {
  felder: T[]; ansicht: (f: T) => ZellAnsicht; onWaehle: (f: T) => void; gewaehlt?: (f: T) => boolean;
}) {
  const zeiten = [...new Set(felder.map((f) => f.von))].sort((a, b) => a - b);
  // Handy (bis 700 px, 21.12.2026): sieben Spalten passen nicht – ein Tag nach dem anderen, Auswahl über die Tagesleiste
  const klein = useKlein();
  const [tag, setTag] = useState(() => ((new Date().getDay() + 6) % 7) + 1);
  const feld = (t: number, z: number) => {
    const f = felder.find((x) => x.wochentag === t && x.von === z);
    if (!f) return <div key={`${t}|${z}`} />;
    const a = ansicht(f);
    return (
      <button key={`${t}|${z}`} type="button" title={a.tooltip}
              className={`portal-abo__feld portal-abo__f--${a.klasse}${gewaehlt?.(f) ? ' portal-abo__feld--wahl' : ''}`}
              disabled={a.gesperrt} onClick={() => onWaehle(f)}>
        <b>{a.titel}</b>
        {a.anzahl ? <span className="portal-abo__anzahl" aria-label={`${a.anzahl} auf der Warteliste`}>{a.anzahl}</span> : null}
        {(a.zeilen ?? []).map((zeile, i) => <span key={i}>{zeile}</span>)}
      </button>
    );
  };
  if (klein) {
    return (
      <div className="portal-abo__tag">
        <SegmentedButton accessibleName="Wochentag" className="portal-abo__tagwahl"
                         onSelectionChange={(e) => setTag(Number((e.detail.selectedItems[0] as HTMLElement).dataset.tag))}>
          {[1, 2, 3, 4, 5, 6, 7].map((t) => <SegmentedButtonItem key={t} data-tag={t} selected={t === tag} tooltip={WT_LANG[t]}>{WT_KURZ[t]}</SegmentedButtonItem>)}
        </SegmentedButton>
        <div className="portal-abo__raster portal-abo__raster--tag">
          {zeiten.map((z) => [<div key={`z${z}`} className="portal-abo__zeit">{hm(z)}</div>, feld(tag, z)])}
        </div>
      </div>
    );
  }
  return (
    <div className="portal-abo__raster">
      <div />
      {[1, 2, 3, 4, 5, 6, 7].map((t) => <div key={t} className="portal-abo__kopf">{WT_KURZ[t]}</div>)}
      {zeiten.map((z) => [<div key={`z${z}`} className="portal-abo__zeit">{hm(z)}</div>, ...[1, 2, 3, 4, 5, 6, 7].map((t) => feld(t, z))])}
    </div>
  );
}

export interface SaisonInfo { id: number; name: string; von: string; bis: string; bestaetigen_bis: string; nachruecken_ab: string; annahme_tage: number; art: 'LAUFEND' | 'FOLGE'; gestartet: boolean; start_am: string | null; mail_pause_bis: string | null; uebernahme_abgeschlossen: string | null }

/** Umschalter laufende Saison / Folgesaison – nur, wenn es beide gibt */
export function SaisonUmschalter({ saisonen, id, onWahl }: { saisonen: SaisonInfo[]; id: number | null; onWahl: (id: number) => void }) {
  if (saisonen.length < 2) return null;
  return (
    <SegmentedButton accessibleName="Saison" onSelectionChange={(e) => onWahl(Number((e.detail.selectedItems[0] as HTMLElement).dataset.id))}>
      {saisonen.map((s) => (
        <SegmentedButtonItem key={s.id} data-id={s.id} selected={s.id === id} tooltip={`${dat(s.von)} bis ${dat(s.bis)}`}>
          {s.art === 'LAUFEND' ? `Laufende Saison ${s.name} (Rest)` : `Folgesaison ${s.name}`}
        </SegmentedButtonItem>
      ))}
    </SegmentedButton>
  );
}
