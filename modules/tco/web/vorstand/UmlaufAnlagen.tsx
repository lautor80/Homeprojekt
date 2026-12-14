import { api } from '@core/api';
import { ANLAGEN_HINWEIS, AnlagenRahmen, type RahmenAnlage } from '@core/components/AnlagenRahmen';
import { AblageSymbol, dateienLesen } from './AnlageAblage';
import { VS } from './typen';

/**
 * Anlagen zum Umlaufbeschluss (Darstellung: @core/components/AnlagenRahmen) – eigener Rahmen rechts neben dem Umlauf (auf dem Handy darunter). Technisch sind es die Anlagen
 * des Themas (tco.vs_themen_anlagen): Dateien per Drag & Drop, Auswahl oder Strg+V wie überall im Portal (@core/ablage), sie
 * gehen nach Paperless, das Portal behält die Verknüpfung; Links werden verknüpft.
 * Zwei Betriebsarten: am laufenden Umlauf (`umlaufId`, legt sofort ab) und im Dialog „Umlaufbeschluss starten“ (`neu`, merkt vor –
 * der Server legt die Anlagen mit dem Start an).
 */
export interface UmlaufAnlage {
  id: number; dateiname: string; url: string | null; groesse?: number; paperless_id?: number | null; ablage_fehler?: string | null;
  erstellt_von?: string | null; loeschbar?: boolean;
}
export interface UmlaufAnlagenNeu { dateien: { name: string; data: string; groesse: number }[]; links: { url: string; bezeichnung: string }[] }
export const UMLAUF_ANLAGEN_LEER: UmlaufAnlagenNeu = { dateien: [], links: [] };

type Props =
  | { umlaufId: number; titel: string; anlagen: UmlaufAnlage[]; rw: boolean; onGeaendert: () => unknown; neu?: undefined }
  | { neu: UmlaufAnlagenNeu; setNeu: (n: UmlaufAnlagenNeu) => void; titel: string; umlaufId?: undefined };

export function UmlaufAnlagen(p: Props) {
  const live = p.umlaufId !== undefined;
  const basis = live ? `${VS}/umlauf/${p.umlaufId}` : '';
  const rw = live ? p.rw : true;
  const anlagen: RahmenAnlage[] = live
    ? p.anlagen.map((a) => ({
      key: a.id, name: a.dateiname, href: a.url ?? `${basis}/anlagen/${a.id}`, link: !!a.url, groesse: a.groesse,
      symbol: <AblageSymbol a={{ url: a.url, paperless_id: a.paperless_id, ablage_fehler: a.ablage_fehler }} />,
      entfernen: a.loeschbar ? async () => { const r = await api.del<{ text: string }>(`${basis}/anlagen/${a.id}`); await p.onGeaendert(); return r.text; } : null,
    }))
    : [
      ...p.neu.dateien.map((a, i) => ({ key: `d${i}`, name: a.name, groesse: a.groesse, entfernen: () => p.setNeu({ ...p.neu, dateien: p.neu.dateien.filter((_, j) => j !== i) }) })),
      ...p.neu.links.map((a, i) => ({ key: `l${i}`, name: a.bezeichnung || a.url, link: true, entfernen: () => p.setNeu({ ...p.neu, links: p.neu.links.filter((_, j) => j !== i) }) })),
    ];
  return (
    <AnlagenRahmen ablageTitel={p.titel} anlagen={anlagen} className="portal-vs__umlauf-anlagen" hinweis={`${ANLAGEN_HINWEIS} Die Anlagen gehören zum Thema.`}
      hochladen={rw ? async (files) => {
        const dateien = await dateienLesen(files);
        if (!live) {
          p.setNeu({ ...p.neu, dateien: [...p.neu.dateien, ...dateien.map((d, i) => ({ ...d, groesse: files[i].size }))] });
          return `${dateien.length} Datei${dateien.length === 1 ? '' : 'en'} vorgemerkt – ${dateien.length === 1 ? 'sie wird' : 'sie werden'} mit dem Start abgelegt.`;
        }
        const r = await api.post<{ text: string }>(`${basis}/anlagen`, { dateien });
        await p.onGeaendert();
        return r.text;
      } : null}
      verknuepfen={rw ? async (url, bezeichnung) => {
        if (!live) { p.setNeu({ ...p.neu, links: [...p.neu.links, { url, bezeichnung: bezeichnung ?? '' }] }); return; }
        const r = await api.post<{ text: string }>(`${basis}/links`, { url, bezeichnung });
        await p.onGeaendert();
        return r.text;
      } : null} />
  );
}
