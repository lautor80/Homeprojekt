import type { ComponentProps } from 'react';
import { PaperlessSuche as Suche } from '@core/components/PaperlessSuche';
import { M } from './util';

/** Such-Route und Vorschau im Paperless der Vermietung (privat, Zugang „Vermietung“) – nie das Paperless des TCO */
export const MIETE_SUCHE = `${M}/paperless/suche`;
export const mieteDokument = (id: number) => `${M}/paperless/${id}/datei`;

/**
 * Livesuche im Paperless der Vermietung (20.12.2026, Torsten: „Suche im Kontext“): dieselbe Suche wie im TCO
 * (@core/components/PaperlessSuche), aber mit der Route der Vermietung. In „Laufende Kosten“ und im Anlagen-Rahmen.
 */
export function MietePaperlessSuche(p: Omit<ComponentProps<typeof Suche>, 'quelle' | 'ansehen'>) {
  return <Suche quelle={MIETE_SUCHE} ansehen={mieteDokument} platzhalter="Im Paperless der Vermietung suchen (Volltext oder Dokumentnummer)" {...p} />;
}

/**
 * „Paperless-Dokument verknüpfen“ im Anlagen-Rahmen der Vermietung (WebModule.anlagenLinkSuche): verknüpft die Portal-Adresse
 * des Dokuments; der Server erkennt sie und legt das Dokument als Paperless-Anlage an (nicht als fremden Link).
 */
export function LinkSuche({ waehlen }: { waehlen: (url: string, bezeichnung: string) => Promise<void> }) {
  return <MietePaperlessSuche kompakt autoFocus leerZeigen waehlen={(t) => waehlen(`${window.location.origin}${mieteDokument(t.id)}`, t.titel || `Paperless-Dokument ${t.id}`)} />;
}
