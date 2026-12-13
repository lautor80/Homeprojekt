import type { ReactNode } from 'react';
import { Icon } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AblageFlaeche } from '@core/ablage';
import { dateiLesen } from '../util';
import { VS } from './typen';

/**
 * Anlagen der Vorstands-App in Paperless (Issue 639): Stand je Anlage und Ablage durch Hineinziehen auf ein Element
 * (Sitzung, Tagesordnungspunkt, Thema, Aufgabe). Die Datei geht nach dem Hochladen nach Paperless, das Portal behält nur
 * die Verknüpfung; bis dahin (oder wenn Paperless nicht erreichbar ist) liegt sie vorübergehend im Portal.
 */
export interface AblageStand { url: string | null; paperless_id?: number | null; ablage_fehler?: string | null; immich_id?: string | null; art?: string | null }

/** kleines Symbol hinter dem Dateinamen: in Paperless abgelegt bzw. Ablage gescheitert (Grund im Tooltip) */
export function AblageSymbol({ a }: { a: AblageStand }) {
  if (a.url) return null;
  if (a.paperless_id) {
    const t = `In Paperless abgelegt (Dokument ${String(a.paperless_id).padStart(6, '0')}) – das Portal speichert nur die Verknüpfung`;
    return <Icon name="documents" className="portal-vs__ablage" accessibleName={t} showTooltip />;
  }
  if (a.immich_id) return <Icon name="picture" className="portal-vs__ablage" accessibleName="In Immich abgelegt – das Portal speichert nur die Verknüpfung" showTooltip />;
  if (a.ablage_fehler) return <Icon name="alert" design="Critical" className="portal-vs__ablage" accessibleName={`Noch nicht in ${a.art === 'BILD' ? 'Immich' : 'Paperless'}: ${a.ablage_fehler}`} showTooltip />;
  return null;
}

/** Dateien als { name, data } (base64) für die Anlagen-Routen */
export const dateienLesen = (files: File[]) => Promise.all(files.map(async (f) => ({ name: f.name, data: await dateiLesen(f) })));

/**
 * Element als Ablageziel: Dateien darauf ziehen legt sie dort ab (gleiche Fläche und Meldung wie überall im Portal, @core/ablage).
 * aus = keine Ablage (z. B. freigegebenes Protokoll, abgeschlossene Aufgabe) – dann nur der Inhalt.
 */
export function AnlageZiel({ titel, url, extra, aus, onFertig, children }: {
  titel: string; url: string; extra?: Record<string, unknown>; aus?: boolean; onFertig?: () => unknown; children: ReactNode;
}) {
  if (aus) return <>{children}</>;
  return (
    <AblageFlaeche ziel={{
      titel,
      annehmen: async (files) => {
        const r = await api.post<{ text: string }>(url, { ...extra, dateien: await dateienLesen(files) });
        await onFertig?.();
        return r.text;
      },
    }}>{children}</AblageFlaeche>
  );
}

/** Adressen der Anlagen-Routen */
export const ANLAGEN_URL = {
  sitzung: (id: number) => `${VS}/sitzungen/${id}/anlagen`,
  thema: (id: number) => `${VS}/themen/${id}/anlagen`,
  meineAufgabe: (id: number) => `${VS}/meine/schritte/${id}/anlagen`,
};
