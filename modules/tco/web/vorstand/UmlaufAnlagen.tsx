import { useState } from 'react';
import { Button, Icon, Input, Link, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AblageFlaeche, useAblageZiel, type AblageZiel } from '@core/ablage';
import { Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { groesse } from '../util';
import { AblageSymbol, dateienLesen } from './AnlageAblage';
import { VS } from './typen';

/**
 * Anlagen zum Umlaufbeschluss – eigener Rahmen rechts neben dem Umlauf (auf dem Handy darunter). Technisch sind es die Anlagen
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
  const [link, setLink] = useState<{ url: string; bezeichnung: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const live = p.umlaufId !== undefined;
  const rw = live ? p.rw : true;
  const basis = live ? `${VS}/umlauf/${p.umlaufId}` : '';

  const ziel: AblageZiel | null = rw ? {
    titel: p.titel,
    annehmen: async (files) => {
      const dateien = await dateienLesen(files);
      if (!live) {
        p.setNeu({ ...p.neu, dateien: [...p.neu.dateien, ...dateien.map((d, i) => ({ ...d, groesse: files[i].size }))] });
        return `${dateien.length} Datei${dateien.length === 1 ? '' : 'en'} vorgemerkt – ${dateien.length === 1 ? 'sie wird' : 'sie werden'} mit dem Start abgelegt.`;
      }
      const r = await api.post<{ text: string }>(`${basis}/anlagen`, { dateien });
      await p.onGeaendert();
      return r.text;
    },
  } : null;
  useAblageZiel(ziel);

  async function tun(fn: () => Promise<{ text: string }>) {
    setBusy(true); setFehler(null);
    try { const r = await fn(); toast(r.text); if (live) await p.onGeaendert(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  async function linkDazu() {
    if (!link?.url.trim()) return;
    if (live) await tun(() => api.post(`${basis}/links`, { url: link.url.trim(), bezeichnung: link.bezeichnung.trim() || null }));
    else p.setNeu({ ...p.neu, links: [...p.neu.links, { url: link.url.trim(), bezeichnung: link.bezeichnung.trim() }] });
    setLink(null);
  }

  const anzahl = live ? p.anlagen.length : p.neu.dateien.length + p.neu.links.length;
  return (
    <Section title="Anlagen" count={anzahl} className="portal-vs__umlauf-anlagen">
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <div className="portal-vs__thema-anlagen">
        {live && p.anlagen.map((a) => (
          <span key={a.id} className="portal-vs__thema-anlage">
            <Icon name={a.url ? 'chain-link' : 'attachment'} />
            <Link href={a.url ?? `${basis}/anlagen/${a.id}`} target="_blank">{a.dateiname}</Link>
            <AblageSymbol a={{ url: a.url, paperless_id: a.paperless_id, ablage_fehler: a.ablage_fehler }} />
            {!a.url && !!a.groesse && <span className="portal-muted portal-small">{groesse(a.groesse)}</span>}
            {a.loeschbar && <Button design="Transparent" icon="decline" tooltip="Anlage entfernen" disabled={busy} onClick={() => tun(() => api.del(`${basis}/anlagen/${a.id}`))} />}
          </span>
        ))}
        {!live && p.neu.dateien.map((a, i) => (
          <span key={`d${i}`} className="portal-vs__thema-anlage"><Icon name="attachment" /><span>{a.name}</span><span className="portal-muted portal-small">{groesse(a.groesse)}</span>
            <Button design="Transparent" icon="decline" tooltip="entfernen" onClick={() => p.setNeu({ ...p.neu, dateien: p.neu.dateien.filter((_, j) => j !== i) })} /></span>
        ))}
        {!live && p.neu.links.map((a, i) => (
          <span key={`l${i}`} className="portal-vs__thema-anlage"><Icon name="chain-link" /><span>{a.bezeichnung || a.url}</span>
            <Button design="Transparent" icon="decline" tooltip="entfernen" onClick={() => p.setNeu({ ...p.neu, links: p.neu.links.filter((_, j) => j !== i) })} /></span>
        ))}
        {!anzahl && !rw && <span className="portal-muted">keine</span>}
      </div>
      {ziel && (<>
        <AblageFlaeche ziel={ziel} kompakt text="Dateien hierher ziehen, klicken oder Strg+V" />
        {link ? (
          <span className="portal-vs__thema-link">
            <Input placeholder="https://…" value={link.url} accessibleName="Adresse der Verknüpfung" onInput={(e) => setLink({ ...link, url: e.target.value })} style={{ flex: '1 1 100%' }} />
            <Input placeholder="Bezeichnung (optional)" value={link.bezeichnung} accessibleName="Bezeichnung der Verknüpfung" onInput={(e) => setLink({ ...link, bezeichnung: e.target.value })} style={{ flex: '1 1 100%' }} />
            <Button icon="add" disabled={!link.url.trim() || busy} onClick={linkDazu}>Hinzufügen</Button>
            <Button design="Transparent" icon="decline" tooltip="abbrechen" onClick={() => setLink(null)} />
          </span>
        ) : <Button design="Transparent" icon="chain-link" disabled={busy} onClick={() => setLink({ url: '', bezeichnung: '' })}>Link verknüpfen</Button>}
        <span className="portal-muted portal-small">Dateien gehen nach Paperless, das Portal speichert nur die Verknüpfung. Die Anlagen gehören zum Thema.</span>
      </>)}
    </Section>
  );
}
