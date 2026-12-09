import type { ReactNode } from 'react';

/**
 * Listenzeilen im Format des Vereinskalenders (09.12.2026) für „Hilfe und Videos“ und „Was ist neu“:
 * Datumsblock links (Wochentag, Tag, Monat), fetter Titel mit Infozeile darunter, Knöpfe rechts. Styles: hilfe.css (portal-hl__…).
 */
const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** 'JJJJ-MM-TT' oder Zeitstempel → Datum (Datum ohne Uhrzeit als Ortszeit, sonst springt es bei UTC auf den Vortag) */
export function alsDatum(wert: string): Date | null {
  if (!wert) return null;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(wert) ? new Date(`${wert}T12:00:00`) : new Date(wert);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function DatumsBlock({ datum, titel }: { datum: string; titel?: string }) {
  const d = alsDatum(datum);
  return (
    <div className="portal-hl__datum" title={titel} aria-hidden={!d}>
      {d ? (
        <>
          <span className="portal-hl__wt">{WT[d.getDay()]}</span>
          <span className="portal-hl__tag">{d.getDate()}</span>
          <span className="portal-hl__mon">{MONATE[d.getMonth()]!.slice(0, 3)}</span>
        </>
      ) : <span className="portal-hl__tag">–</span>}
    </div>
  );
}

/** eine Zeile: Datumsblock, Inhalt (Titel + Infozeilen), Knöpfe rechts */
export function HilfeZeile({ datum, datumTitel, titel, status, info, text, aktionen, neu, id }: {
  datum: string; datumTitel?: string; titel: ReactNode; status?: ReactNode; info?: ReactNode; text?: ReactNode; aktionen?: ReactNode;
  neu?: boolean; id?: number;
}) {
  return (
    <div className={`portal-hl__ev${neu ? ' portal-hl__ev--neu' : ''}`} data-hilfe-id={id}>
      <DatumsBlock datum={datum} titel={datumTitel} />
      <div className="portal-hl__inhalt">
        <span className="portal-hl__titel">{titel}{status}</span>
        {info && <span className="portal-hl__info">{info}</span>}
        {text && <span className="portal-hl__text">{text}</span>}
      </div>
      {aktionen && <div className="portal-hl__aktion">{aktionen}</div>}
    </div>
  );
}

/** nach Monat gruppiert, Reihenfolge der Liste bleibt (neueste zuerst) */
export function nachMonat<T>(liste: T[], datum: (x: T) => string): [string, T[]][] {
  const gruppen: [string, T[]][] = [];
  for (const x of liste) {
    const d = alsDatum(datum(x));
    const k = d ? `${MONATE[d.getMonth()]} ${d.getFullYear()}` : 'Ohne Datum';
    const g = gruppen.find((y) => y[0] === k);
    if (g) g[1].push(x); else gruppen.push([k, [x]]);
  }
  return gruppen;
}
