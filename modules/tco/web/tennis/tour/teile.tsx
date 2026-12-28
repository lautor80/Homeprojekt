import type { ReactNode } from 'react';
import type { Kategorie } from './regeln';

/** Club-Tour – kleine Bausteine, die mehrere Reiter brauchen: Karte, Auswahl-Chips, Balken, Turnier-Marke */
export function Karte({ titel, zusatz, children, className = '', rechts }: { titel?: string; zusatz?: string; children: ReactNode; className?: string; rechts?: ReactNode }) {
  return (
    <section className={`tco-tour-karte ${className}`} aria-label={titel}>
      {titel && <header className="tco-tour-karte__kopf"><h3>{titel}</h3>{zusatz && <span className="tco-tour-leise">{zusatz}</span>}{rechts && <span className="tco-tour-karte__rechts">{rechts}</span>}</header>}
      {children}
    </section>
  );
}

/** Auswahl genau eines Werts als Chips (Radiogruppe, mit Pfeiltasten bedienbar) */
export function Wahl<T extends string | number>({ titel, wert, werte, onWahl, farben, pflicht }: { titel: string; /** `undefined`: noch nichts gewählt */ wert: T | undefined; werte: [T, string][]; onWahl: (w: T) => void; /** Farbfelder statt Text */ farben?: string[]; /** Pflichtangabe: Sternchen am Titel */ pflicht?: boolean }) {
  const gewaehlt = werte.findIndex(([w]) => w === wert);
  const taste = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    // noch nichts gewählt: Pfeil nach rechts nimmt den ersten, nach links den letzten Wert
    const ziel = gewaehlt < 0 ? (d > 0 ? 0 : werte.length - 1) : (gewaehlt + d + werte.length) % werte.length;
    onWahl(werte[ziel][0]);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('button')[ziel]?.focus();
  };
  return (
    <div className="tco-tour-wahl">
      <span className="tco-tour-wahl__titel">{titel}{pflicht && <span className="tco-tour-pflicht" aria-hidden="true"> *</span>}</span>
      <div role="radiogroup" aria-label={titel} aria-required={pflicht || undefined} className="tco-tour-chips" onKeyDown={taste}>
        {werte.map(([w, text], i) => (
          <button key={String(w)} type="button" role="radio" aria-checked={w === wert} tabIndex={w === wert || (gewaehlt < 0 && i === 0) ? 0 : -1} title={farben ? text : undefined} aria-label={farben ? text : undefined}
                  className={farben ? 'tco-tour-farbe' : 'tco-tour-chip'} style={farben ? { background: farben[i] } : undefined} onClick={() => onWahl(w)}>
            {farben ? null : text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Balken 0..1 mit Beschriftung; `art` färbt ihn */
export function Balken({ name, anteil, text, art = 'marke' }: { name: string; anteil: number; text: string; art?: 'marke' | 'gut' | 'ruhig' }) {
  const a = Math.max(0, Math.min(1, anteil));
  return (
    <div className="tco-tour-balken" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(a * 100)} aria-valuetext={text}>
      <span className="tco-tour-balken__name">{name}</span><span className="tco-tour-balken__text">{text}</span>
      <div className="tco-tour-balken__bahn"><div data-art={art} style={{ width: `${a * 100}%` }} /></div>
    </div>
  );
}

/** Turnierkategorie als Marke (250, 500, 1000, 2000) */
export function KatMarke({ kat }: { kat: Kategorie }) {
  return <span className="tco-tour-kat" data-kat={kat} aria-label={`Kategorie ${kat}`}>{kat}</span>;
}

/** Name eines Teilnehmers als Knopf, der sein Profil öffnet; ohne Kennung (Tour-Spieler gelöscht) nur der Name */
export function ProfilKnopf({ wer, name, onProfil }: { wer: string | null; name: string; onProfil: (wer: string) => void }) {
  return wer ? <button type="button" className="tco-tour-profilknopf" title={`Profil von ${name} ansehen`} onClick={() => onProfil(wer)}>{name}</button> : <>{name}</>;
}

/** Formkurve: die letzten Spiele als S (Sieg) und N (Niederlage), das neueste rechts */
export function Formkurve({ kurve }: { kurve: boolean[] }) {
  if (!kurve.length) return null;
  return <span className="tco-tour-kurve" role="img" aria-label={`Letzte Spiele, das neueste zuletzt: ${kurve.map((s) => (s ? 'Sieg' : 'Niederlage')).join(', ')}`} title="Letzte Spiele, das neueste rechts (S = Sieg, N = Niederlage)">{kurve.map((s, i) => <span key={i} data-sieg={s}>{s ? 'S' : 'N'}</span>)}</span>;
}
