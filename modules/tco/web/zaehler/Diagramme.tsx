import type { ComponentProps } from 'react';
import { DIAGRAMM_ERSATZ } from '@core/components/diagramm';
import * as Zaehler from '@core/components/zaehler/Diagramme';
import { FolienEcke, festwerte, folieInfo, type ZurFolieInfo } from '../folien/ZurFolie';

/** Diagramme der Zähler (web/src/components/zaehler/Diagramme.tsx) mit „Zur Folie“ rechts oben: Festwerte der Grafik für die Vorstandsfolien */
export { Sparkline } from '@core/components/zaehler/Diagramme';
const HEX = (n: number) => DIAGRAMM_ERSATZ[(n - 1) % 11];
export const folienHuelle = (zurFolie?: ZurFolieInfo | false): Zaehler.Huelle => (grafik, d) => (
  <FolienEcke maxWidth="60.5rem" zurFolie={folieInfo(zurFolie, { titel: d.titel,
    daten: () => festwerte(d.titel, d.art, d.kategorien, d.reihen.map((r) => ({ name: r.name, werte: r.werte, farbe: HEX(r.farbe), gestrichelt: r.gestrichelt }))) })}>{grafik}</FolienEcke>
);

type Mit<P> = Omit<P, 'huelle'> & { zurFolie?: ZurFolieInfo | false };
export const SaeulenDiagramm = ({ zurFolie, ...p }: Mit<ComponentProps<typeof Zaehler.SaeulenDiagramm>>) => <Zaehler.SaeulenDiagramm {...p} huelle={folienHuelle(zurFolie)} />;
export const StandVerlauf = ({ zurFolie, ...p }: Mit<ComponentProps<typeof Zaehler.StandVerlauf>>) => <Zaehler.StandVerlauf {...p} huelle={folienHuelle(zurFolie)} />;
