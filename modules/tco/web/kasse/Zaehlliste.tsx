import { useState } from 'react';
import { Button, Input } from '@ui5/webcomponents-react';
import { betragLesen, runden } from '@core/zahlen';
import { eur } from '../util';
import './zaehlliste.css';

/**
 * Zählhilfe für Bargeld – gemeinsames Bauteil für den Kassensturz an der Theke und in den FI-Belegen (Kasse, Konto 1000).
 * Je Schein und Münze die Anzahl eintragen, das Bauteil rechnet Zeilenbeträge und Summe. Die Theke fasst Cent-Münzen als
 * „Kleingeld“ (Betrag) zusammen, die Vereinskasse zählt jede Münze einzeln.
 */

/** Scheine und Euro-Münzen (wie bisher an der Theke) */
export const SCHEINE_EURO = [100, 50, 20, 10, 5, 2, 1] as const;
/** Cent-Münzen */
export const CENT = [0.5, 0.2, 0.1, 0.05, 0.02, 0.01] as const;
/** Vollständige Liste für die Vereinskasse */
export const ALLE_STUECKE: readonly number[] = [200, ...SCHEINE_EURO, ...CENT];

/** Stückelung, wie sie gespeichert wird: Schlüssel = Wert in Euro als Text („50“, „0.5“), Wert = Anzahl; Theke zusätzlich „kleingeld“ in Euro */
export type Stueckelung = Partial<Record<string, number>> & { kleingeld?: number };

export const stueckText = (w: number) => (w >= 1 ? `${w} €` : `${Math.round(w * 100)} ct`);

export interface Zaehlung {
  stueck: Record<string, string>;
  setStueck: (s: Record<string, string>) => void;
  /** Anzahl eines Stücks (leer = 0), NaN bei ungültiger Eingabe */
  anzahl: (w: number) => number;
  /** Kleingeld in Euro (nur Theke), NaN bei ungültiger Eingabe */
  klein: number;
  /** etwas eingetragen? */
  hatListe: boolean;
  /** alle Eingaben gültig? */
  ok: boolean;
  /** Summe der Liste (gerundet) */
  summe: number;
  /** Stückelung zum Speichern (nur Stücke mit Anzahl > 0), null wenn nichts eingetragen */
  stueckelung: () => Stueckelung | null;
  stuecke: readonly number[];
  kleingeld: boolean;
}

/** Zustand und Rechnung der Zählliste */
export function useZaehlung(stuecke: readonly number[], kleingeld = false): Zaehlung {
  const [stueck, setStueck] = useState<Record<string, string>>({});
  const anzahl = (w: number) => { const x = Number((stueck[String(w)] ?? '').trim() || 0); return Number.isInteger(x) && x >= 0 ? x : NaN; };
  const klein = kleingeld && stueck.kleingeld?.trim() ? betragLesen(stueck.kleingeld) ?? NaN : 0;
  const summe = runden(stuecke.reduce((s, w) => s + w * anzahl(w), 0) + klein);
  const ok = stuecke.every((w) => Number.isFinite(anzahl(w))) && Number.isFinite(klein) && klein >= 0;
  const hatListe = stuecke.some((w) => (stueck[String(w)] ?? '').trim()) || (kleingeld && !!stueck.kleingeld?.trim());
  const stueckelung = (): Stueckelung | null => (hatListe
    ? { ...Object.fromEntries(stuecke.filter((w) => anzahl(w) > 0).map((w) => [String(w), anzahl(w)])), ...(klein ? { kleingeld: klein } : {}) }
    : null);
  return { stueck, setStueck, anzahl, klein, hatListe, ok, summe, stueckelung, stuecke, kleingeld };
}

/** Die Liste: je Stück Bezeichnung, Anzahl, Betrag; darunter „Gezählt“ */
export function Zaehlliste({ z, disabled }: { z: Zaehlung; disabled?: boolean }) {
  const { stueck, setStueck, anzahl } = z;
  /** Plus/Minus links und rechts des Anzahlfelds (Benutzer, 21.12.2026): zählen per Antippen, Eintippen bleibt möglich */
  const aendern = (w: number, d: number) => {
    const alt = Number.isFinite(anzahl(w)) ? anzahl(w) : 0;
    const neu = Math.max(0, alt + d);
    setStueck({ ...stueck, [String(w)]: neu ? String(neu) : '' });
  };
  const zeile = (w: number) => (
    <div key={w} className="portal-zaehl__zeile">
      <span>{stueckText(w)}</span>
      <span className="portal-zaehl__anzahl">
        <Button design="Transparent" icon="less" tooltip={`${stueckText(w)}: eins weniger`} accessibleName={`${stueckText(w)}: eins weniger`}
                disabled={disabled || !(anzahl(w) > 0)} onClick={() => aendern(w, -1)} />
        <Input value={stueck[String(w)] ?? ''} inputMode="numeric" placeholder="0" accessibleName={`Anzahl ${stueckText(w)}`} style={{ width: '4rem' }} disabled={disabled}
               valueState={Number.isFinite(anzahl(w)) ? 'None' : 'Negative'} onInput={(e) => setStueck({ ...stueck, [String(w)]: e.target.value })} />
        <Button design="Transparent" icon="add" tooltip={`${stueckText(w)}: eins mehr`} accessibleName={`${stueckText(w)}: eins mehr`}
                disabled={disabled} onClick={() => aendern(w, 1)} />
      </span>
      <span className="portal-zaehl__betrag">{Number.isFinite(anzahl(w)) && anzahl(w) ? eur(w * anzahl(w)) : ''}</span>
    </div>
  );
  const scheine = z.stuecke.filter((w) => w >= 5);
  const muenzen = z.stuecke.filter((w) => w < 5);
  // Zwischenüberschriften nur bei der langen Liste (mit Cent-Münzen)
  const mitTeilung = muenzen.some((w) => w < 1);
  return (
    <div className="portal-zaehl">
      {mitTeilung && <div className="portal-zaehl__zwischen">Scheine</div>}
      {scheine.map(zeile)}
      {mitTeilung && <div className="portal-zaehl__zwischen">Münzen</div>}
      {muenzen.map(zeile)}
      {z.kleingeld && (
        <div className="portal-zaehl__zeile">
          <span>Kleingeld (50 ct … 1 ct)</span>
          <span className="portal-zaehl__anzahl portal-zaehl__anzahl--betrag">
            <Input value={stueck.kleingeld ?? ''} inputMode="decimal" placeholder="0,00 €" accessibleName="Kleingeld in Euro" style={{ width: '6rem' }} disabled={disabled}
                   valueState={Number.isFinite(z.klein) ? 'None' : 'Negative'} onInput={(e) => setStueck({ ...stueck, kleingeld: e.target.value })} />
          </span>
          <span />
        </div>
      )}
      <div className="portal-zaehl__zeile portal-zaehl__summe"><span>Gezählt</span><span /><span className="portal-zaehl__betrag">{z.hatListe && z.ok ? eur(z.summe) : '–'}</span></div>
    </div>
  );
}
