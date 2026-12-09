import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BusyIndicator, Button, DatePicker, Dialog, Label, MessageStrip, ObjectStatus, Text,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { toast } from '@core/toast';
import { dat } from '../util';
import { DASH, type Detail } from './typen';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { DIALOG_BREITE } from '@core/geraet';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';

interface Props {
  kpiKey: string;
  jahr: number;
  edit: boolean;
  /** App, in der man mit der Kennzahl weiterarbeitet („In App öffnen“) */
  ziel?: { pfad: string; app: string };
  /** schließen; `geaendert` = Verträge wurden umgestellt, Kennzahlen neu laden */
  onClose: (geaendert: boolean) => void;
}

/**
 * Detail-Popup einer Kennzahl (Port von render_detail_popup): gemeinsame Tabelle (ResponsiveTable – Sortieren/Filtern, Karten auf
 * dem Handy) mit Statusfarbe je Zeile,
 * beim Beitragsstufenwechsel zusätzlich Stichtag, Auswahl der neuen Beitragsstufe je Zeile und „Ausgewählte wechseln“.
 */
export function DetailDialog({ kpiKey, jahr, edit, ziel, onClose }: Props) {
  const navigate = useNavigate();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stichtag, setStichtag] = useState('');
  const [sel, setSel] = useState<Record<string, string>>({});
  const [frage, setFrage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [geaendert, setGeaendert] = useState(false);

  const laden = () => api.get<Detail>(`${DASH}/detail/${kpiKey}?jahr=${jahr}`)
    .then((x) => { setD(x); if (!stichtag && x.stichtag) setStichtag(x.stichtag); })
    .catch((e) => setError(e.message));
  useEffect(() => { laden(); }, [kpiKey, jahr]); // eslint-disable-line react-hooks/exhaustive-deps

  const bsw = !!d && d.mode === 'BSW' && d.zeilen.length > 0;
  const gewaehlt = d?.zeilen.filter((z) => sel[`${z.adrnr}|${z.vertragnr}`]) ?? [];

  async function wechseln() {
    setFrage(false);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(stichtag)) { setError('Bitte einen gültigen Stichtag angeben.'); return; }
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ ok: number; fehler: string[]; text: string }>(`${DASH}/beitragswechsel`, {
        stichtag, zeilen: gewaehlt.map((z) => ({ adrnr: z.adrnr, vertragnr: z.vertragnr, art: sel[`${z.adrnr}|${z.vertragnr}`], name: z.cols[0] })),
      });
      if (r.ok > 0) setGeaendert(true);
      if (r.fehler.length) setError(r.text); else toast(r.text, 6000);
      setSel({});
      await laden();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  // Spalten aus dem Kopf der Detailliste: erste zwei links, die übrigen rechtsbündig; die letzte zeigt den Status farbig
  const spalten: AnalyticalTableColumnDefinition[] = (d?.head ?? []).map((h, i, alle) => ({
    Header: h, accessor: `c${i}`, id: `c${i}`, hAlign: i <= 1 ? 'Begin' : 'End', minWidth: i === 0 ? 180 : 90,
    ...(i === alle.length - 1 ? { Cell: ({ row }: Cell) => <ObjectStatus state={row.original.state}>{row.original[`c${i}`]}</ObjectStatus> } : {}),
  }));
  if (bsw) {
    spalten.push({
      Header: 'Neue Beitragsstufe', id: 'stufe', accessor: 'k', minWidth: 220, disableSortBy: true, disableFilters: true,
      Cell: ({ row }: Cell) => (
        <AuswahlBox wert={sel[row.original.k]} placeholder="Beitragsstufe wählen" style={{ width: '100%' }} disabled={!edit}
                    eintraege={(d?.stufen ?? []).map((x) => ({ key: x.key, text: x.text }))} onWaehle={(x) => setSel((v) => ({ ...v, [row.original.k]: x ?? '' }))} />
      ),
    });
  }
  const zeilen = (d?.zeilen ?? []).map((z) => ({ ...Object.fromEntries(z.cols.map((c, i) => [`c${i}`, c])), state: z.state, k: `${z.adrnr}|${z.vertragnr}` }));

  const ab = /^\d{4}-\d{2}-\d{2}$/.test(stichtag) ? new Date(`${stichtag}T12:00:00Z`) : null;
  if (ab) ab.setUTCDate(ab.getUTCDate() + 1);

  return (
    <Dialog open headerText={d?.title ?? 'Details'} onClose={() => onClose(geaendert)} resizable style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste endContent={<>
              {bsw && edit && <Button design="Positive" icon="accept" disabled={!gewaehlt.length || busy} onClick={() => setFrage(true)}>Ausgewählte wechseln</Button>}
              {ziel && <Button design="Transparent" icon="action" onClick={() => { onClose(geaendert); navigate(ziel.pfad); }}>{`${ziel.app} öffnen`}</Button>}
              <Button design="Emphasized" onClick={() => onClose(geaendert)}>Schließen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {!d && !error && <BusyIndicator active style={{ display: "block", width: "100%" }} />}
      {d && (
        <div className="portal-stack" style={{ gap: '0.75rem' }}>
          {d.info && <MessageStrip design="Information" hideCloseButton>{d.info}</MessageStrip>}
          {bsw && (
            <div className="portal-row">
              <Label>Jugendvertrag beenden zum (neuer Vertrag ab Folgetag):</Label>
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={stichtag} style={{ width: '10rem' }} onChange={(e) => setStichtag(e.detail.value)} />
              {!edit && <Text className="portal-muted">Zum Umstellen fehlt die Berechtigung „tco.dashboard:edit“.</Text>}
            </div>
          )}
          {d.zeilen.length > 0 && (
            // gemeinsame Tabelle: Sortieren und Filtern im Spaltenkopf, auf Handy und Tablet als Karten
            <ResponsiveTable columns={spalten} data={zeilen} ansichtId={`uebersicht-detail-${kpiKey}`} titelSpalten={1}
                             withRowHighlight highlightField="state" visibleRows={Math.min(15, zeilen.length)}
                             hervorheben={(r) => r.c0 === 'Gesamt'} />
          )}
        </div>
      )}
      <ConfirmDialog open={frage} title="Beitragsstufenwechsel" confirmText="Wechseln"
                     text={`${gewaehlt.length} Jugendvertrag/-verträge zum ${dat(stichtag)} beenden und neue Verträge ab ${ab ? dat(ab.toISOString().slice(0, 10)) : '…'} anlegen?`}
                     onConfirm={wechseln} onCancel={() => setFrage(false)} />
    </Dialog>
  );
}
