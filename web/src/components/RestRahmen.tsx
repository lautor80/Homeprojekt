import type { CSSProperties, ReactNode } from 'react';
import { useRestHoehe } from './restHoehe';
import { useKlein } from '../geraet';

/**
 * Setzt --portal-tabhoehe für den Inhalt auf die Höhe vom eigenen oberen Rand bis zum unteren Fensterrand.
 * Gedacht für Rollrahmen (.portal-tabrahmen, Platz-Kalender …) unterhalb von Leisten in einem Reiter: Die portalweite
 * Vorgabe calc(100vh - 13rem) rechnet nur mit Seitentitel und Reiterleiste. Steht darüber noch eine Leiste, wird der
 * Rahmen höher als der Platz im Reiter – dann rollen Reiter und Rahmen, zwei Scrollbalken übereinander (20.12.2026).
 * Auf Telefon und in sehr niedrigen Fenstern bleibt es bei „kein eigener Höhenrahmen“ (styles.css).
 */
export function RestRahmen({ children, unten = 40, className, deps = [] }: { children: ReactNode; unten?: number; className?: string; deps?: unknown[] }) {
  const { ref, hoehe } = useRestHoehe(deps, { unten, min: 240 });
  // wie styles.css: schmal (useKlein) oder niedriger als 34rem – Höhe ändert sich mit `hoehe`, das rendert neu
  const klein = useKlein();
  const ohne = klein || (typeof window !== 'undefined' && window.innerHeight <= 34 * 16);
  const style = ohne ? undefined : ({ '--portal-tabhoehe': `${hoehe}px` } as CSSProperties);
  return <div ref={ref} className={className} style={style}>{children}</div>;
}
