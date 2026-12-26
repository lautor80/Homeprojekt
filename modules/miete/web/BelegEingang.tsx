import { useState } from 'react';
import { Button, Link, MessageStrip, ObjectStatus, Option, Select } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import { AblageFlaeche, useAblageZiel, type AblageZiel } from '@core/ablage';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { dateiLesen } from '@core/datei';
import { fotoVerkleinern } from '@core/foto';
import { toast } from '@core/toast';
import { hausText, useHaus } from './haus';
import { dat, eur, M } from './util';

/**
 * Belegeingang (25.12.2026): Rechnungen und Bescheide aller Häuser an einer Stelle ablegen. Das Portal liest sie und schlägt die
 * Kostenposition vor. Eindeutige Vorschläge bucht ein Klick, alles andere öffnet den Kostendialog mit den erkannten Werten.
 */
export interface EingangZeile {
  id: number; haus_id: number; haus: string; dateiname: string; erstellt_am: string; kosten_id: number | null; ablage_fehler: string | null; ablage_laeuft: boolean;
  kostenart: string | null; dauerkosten: string | null; buchbar: boolean;
  erkannt: { objekt_id: number; haus_sicher: boolean; kostenart_id: number | null; dauerkosten_id: number | null; einheit_id: number | null; lieferant: string | null; belegnr: string | null;
    datum: string | null; von: string | null; bis: string | null; betrag: number | null; hinweise: string[] };
}
const E = `${M}/eingang`;
export const EINGANG_ACCEPT = 'application/pdf,image/*,.xml';
export const eingangDatei = (id: number) => `${E}/${id}/datei`;

/** `nurHaus`: im Haus nur dessen Belege; was dem anderen Haus zugeordnet wurde, steht unter „Alle Häuser“ */
export function BelegEingang({ onGebucht, nurHaus }: { onGebucht: () => void; nurHaus?: number }) {
  const navigate = useNavigate();
  const { haeuser } = useHaus();
  const d = useLoad(() => api.get<{ eingerichtet: boolean; zeilen: EingangZeile[] }>(E), []);
  const [busy, setBusy] = useState<number | null>(null);
  const [verwerfen, setVerwerfen] = useState<EingangZeile | null>(null);
  const alle = d.data?.zeilen ?? [];
  // unsichere Zuordnung auch hier zeigen: Vielleicht gehört der Beleg zu diesem Haus
  const zeilen = nurHaus ? alle.filter((x) => x.haus_id === nurHaus || !x.erkannt.haus_sicher) : alle;
  const andere = alle.length - zeilen.length;
  const ziel: AblageZiel = {
    titel: 'Belege der Vermietung',
    annehmen: async (files) => {
      let n = 0;
      const fehler: string[] = [];
      // einzeln: Texterkennung dauert je Datei einige Sekunden, und ein Fehler soll die übrigen nicht aufhalten
      for (const f of files) {
        try {
          // Fotos als JPEG in lesbarer Größe (das Handy liefert oft HEIC, das der Server nicht lesen kann)
          const x = f.type.startsWith('image/') ? await fotoVerkleinern(f, 2600) : { name: f.name, data: await dateiLesen(f) };
          await api.post(E, x);
          n++; d.reload();
        } catch (e) { fehler.push((e as Error).message); }
      }
      d.reload();
      if (fehler.length && !n) throw new Error(fehler.join(' '));
      return [n ? `${n} ${n === 1 ? 'Beleg' : 'Belege'} gelesen. Bitte bestätigen.` : '', ...fehler].filter(Boolean).join(' ');
    },
  };
  useAblageZiel(d.data?.eingerichtet ? ziel : null);
  const tun = async (id: number, f: () => Promise<{ text?: string } | unknown>) => {
    setBusy(id);
    try { const r = await f() as { text?: string }; if (r?.text) toast(r.text, 5000); } catch (e) { toast((e as Error).message, 6000); }
    setBusy(null); d.reload(); onGebucht();
  };
  if (d.error) return <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{d.error}</MessageStrip>;
  // ohne Paperless gibt es keinen Ablageort – die Seite „Laufende Kosten“ sagt, wo man es einrichtet
  if (!d.data || (!d.data.eingerichtet && !alle.length)) return null;
  return (
    <Section title="Belege" count={zeilen.length || undefined}>
      {d.data.eingerichtet && <AblageFlaeche ziel={ziel} kompakt scannen accept={EINGANG_ACCEPT} text="Rechnung oder Bescheid hierher ziehen, klicken oder Strg+V" />}
      {zeilen.length > 0 && <ul style={{ listStyle: 'none', margin: '0.75rem 0 0', padding: 0 }}>{zeilen.map((x) => (
        // Liste statt Tabelle: Betrag und Hinweise sind zum Bestätigen nötig und dürfen am Handy nicht aus dem Bild laufen
        <li key={x.id} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'center', padding: '0.75rem 0', borderTop: '1px solid var(--sapList_BorderColor)' }}>
          <div style={{ flex: '1 1 16rem', minWidth: 0 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 0.75rem', alignItems: 'baseline' }}>
              <Link href={eingangDatei(x.id)} target="_blank" wrappingType="Normal">{x.erkannt.lieferant ?? x.dateiname}</Link>
              {x.erkannt.betrag ? <strong>{eur(x.erkannt.betrag)}</strong> : null}
            </div>
            <div className="portal-muted" style={{ fontSize: '0.8rem' }}>{[x.dauerkosten ?? x.kostenart, x.erkannt.von ? `${dat(x.erkannt.von)} – ${dat(x.erkannt.bis)}` : x.erkannt.datum && dat(x.erkannt.datum)].filter(Boolean).join(' · ') || `abgelegt am ${dat(x.erstellt_am)}`}</div>
            {x.ablage_laeuft ? <ObjectStatus state="Information">gebucht, Paperless verarbeitet den Beleg noch</ObjectStatus> : x.kosten_id ? <ObjectStatus state="Critical">{x.ablage_fehler ?? 'noch nicht in Paperless'}</ObjectStatus>
              : x.erkannt.hinweise.map((h) => <div key={h}><ObjectStatus state="Critical">{h}</ObjectStatus></div>)}
          </div>
          {haeuser.length > 1 && (x.kosten_id ? <span>{x.haus}</span> : <Select accessibleName="Haus" style={{ width: '13rem' }} disabled={busy !== null} valueState={x.erkannt.haus_sicher ? 'None' : 'Critical'}
            onChange={(e) => { const haus_id = Number((e.detail.selectedOption as HTMLElement).dataset.id); void tun(x.id, () => api.put(`${E}/${x.id}/haus`, { haus_id })); }}>
            {haeuser.map((h) => <Option key={h.id} data-id={h.id} selected={h.id === x.haus_id}>{hausText(h)}</Option>)}
          </Select>)}
          <div style={{ display: 'flex', gap: '0.25rem', marginInlineStart: 'auto' }}>
            {x.ablage_laeuft ? null : x.kosten_id ? <Button loading={busy === x.id} disabled={busy !== null} onClick={() => tun(x.id, () => api.post(`${E}/${x.id}/ablegen`, {}))}>Erneut ablegen</Button> : <>
              {x.buchbar && <Button design="Emphasized" loading={busy === x.id} disabled={busy !== null} onClick={() => tun(x.id, () => api.post(`${E}/${x.id}/buchen`, { betrag: x.erkannt.betrag, haus_id: x.haus_id }))}>Buchen</Button>}
              <Button disabled={busy !== null} onClick={() => navigate(`/miete/kosten?eingang=${x.id}&haus=${x.haus_id}`)}>Prüfen</Button>
              <Button design="Transparent" icon="delete" tooltip="Beleg verwerfen" disabled={busy !== null} onClick={() => setVerwerfen(x)} />
            </>}
          </div>
        </li>
      ))}</ul>}
      {andere > 0 && <p className="portal-muted" style={{ margin: '0.75rem 0 0', fontSize: '0.85rem' }}>
        {andere === 1 ? 'Ein Beleg gehört' : `${andere} Belege gehören`} zu einem anderen Haus. <Link onClick={() => navigate('/miete/uebersicht')}>Unter „Alle Häuser“ ansehen</Link>
      </p>}
      <ConfirmDialog open={!!verwerfen} danger title="Beleg verwerfen" confirmText="Verwerfen" text={verwerfen ? `„${verwerfen.dateiname}“ aus dem Eingang löschen? Die Datei liegt noch nicht in Paperless.` : ''}
        onConfirm={() => { const x = verwerfen!; setVerwerfen(null); void tun(x.id, () => api.del(`${E}/${x.id}`)); }} onCancel={() => setVerwerfen(null)} />
    </Section>
  );
}
