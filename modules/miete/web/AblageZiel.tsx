import type { ReactNode } from 'react';
import { AblageFlaeche } from '@core/ablage';

/**
 * Element als Ablageziel (wie AnlageZiel im Verein): Dateien auf das Element ziehen legt sie dort ab – gleiche Fläche und
 * Meldung wie überall im Portal (@core/ablage). Ohne `annehmen` nur der Inhalt. Die Anlagen selbst zeigt der Anlagen-Rahmen.
 */
export function AblageZiel({ titel, annehmen, children }: { titel: string; annehmen: ((files: File[]) => Promise<string>) | null; children: ReactNode }) {
  if (!annehmen) return <>{children}</>;
  return <AblageFlaeche ziel={{ titel, annehmen }}>{children}</AblageFlaeche>;
}
