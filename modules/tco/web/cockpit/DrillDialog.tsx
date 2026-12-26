import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, Dialog, Label, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { csvHerunterladen } from '@core/csv';
import { FussLeiste } from '@core/components/DialogFuss';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { DIALOG_BREITE } from '@core/geraet';
import { useCan } from '@core/session';
import type { VorschauDiagramm } from '../folien/folien';

/**
 * Drilldown (BI-Stufe B2): Diagramm eines Cockpits als Werte-Tabelle (Zeitraum × Reihe) mit Export und Sprung in die App.
 * Bei Auswertungen (EW_/ED_ mit Basis) lässt sich ein Zeitraum anklicken und nach einem Merkmal der Quelle aufschlüsseln
 * (POST /cockpits/aufschluesseln – Mindestgruppe 3 wie immer).
 */
const CK = '/api/m/tco/cockpits';

/** Diagramme des Katalogs → App mit den Einzelheiten (wie KPI_ZIEL der Vereinsübersicht) */
export const DIAGRAMM_ZIEL: Record<string, { app: string; pfad: string; recht: string }> = (() => {
  const z = (app: string, pfad: string, recht: string, keys: string[]) => Object.fromEntries(keys.map((k) => [k, { app, pfad, recht }]));
  return {
    ...z('Mitglieder', '/tco/mitglieder', 'tco.mitglieder:display', ['MTG_MONATE', 'MTG_EIN_AUS', 'MTG_KOMBI', 'MTG_JAHRE']),
    ...z('Einnahmen und Ausgaben', '/tco/finanz', 'tco.finanz:display', ['FIN_MONATE', 'FIN_BESTAND', 'FIN_KOMBI']),
    ...z('Haushaltsplan', '/tco/haushalt', 'tco.haushalt:display', ['HH_SOLLIST', 'HH_LIQ']),
    ...z('Clubhausabrechnung', '/tco/clubhaus', 'tco.clubhaus:display', ['CLUBHAUS']),
    ...z('Rechnungen verwalten', '/tco/halle', 'tco.halle:display', ['HAL_JAHRE']),
    ...z('Auswertungen', '/tco/auswertungen', 'tco.werte:display|tco.baukasten:display', []),
  };
})();

const zahl = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });
export const aufschluesselbar = (key: string) => /^E[WD]_\d+$/.test(key);

/** Werte eines Diagramms als Tabelle (für Export und Drilldown) */
export function diagrammTabelle(d: VorschauDiagramm): string[][] {
  return [['Zeitraum', ...d.serien.map((s) => s.name)], ...d.kategorien.map((k, i) => [k, ...d.serien.map((s) => (s.leer?.includes(i) ? '' : zahl(s.werte[i] ?? 0)))])];
}

interface Aufschluesselung { titel: string; felder: { ref: string; text: string }[]; feld: string; tabelle: { kopf: string[]; zeilen: string[][] }; hinweise: string[] }

function Tabelle({ kopf, zeilen, onZeile, id }: { kopf: string[]; zeilen: string[][]; onZeile?: (i: number) => void; id: string }) {
  const columns = kopf.map((k, i) => ({ Header: k, accessor: `s${i}`, hAlign: i ? 'End' as const : undefined }));
  const data = zeilen.map((z, i) => ({ ...Object.fromEntries(z.map((w, j) => [`s${j}`, w])), _i: i }));
  return (
    <ResponsiveTable columns={columns} data={data} ansichtId={id} visibleRows={Math.min(14, Math.max(3, data.length))}
                     hervorheben={(r) => r.s0 === 'Gesamt'}
                     onRowClick={onZeile ? (e) => onZeile(Number((e.detail.row?.original as { _i?: number } | undefined)?._i ?? 0)) : undefined} />
  );
}

export function DrillDialog({ schluessel, d, jahr, onClose }: { schluessel: string; d: VorschauDiagramm; jahr: number; onClose: () => void }) {
  const can = useCan();
  const navigate = useNavigate();
  const [kat, setKat] = useState<string | null>(null);
  const [feld, setFeld] = useState<string | undefined>(undefined);
  const [auf, setAuf] = useState<Aufschluesselung | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tab = diagrammTabelle(d);
  const ziel = DIAGRAMM_ZIEL[schluessel] ?? (aufschluesselbar(schluessel) ? { app: 'Auswertungen', pfad: '/tco/auswertungen', recht: 'tco.werte:display|tco.baukasten:display' } : undefined);
  const zielOk = ziel && can(ziel.recht) ? ziel : undefined;
  const drill = aufschluesselbar(schluessel);

  useEffect(() => {
    if (kat === null) return;
    setAuf(null); setError(null);
    api.post<Aufschluesselung>(`${CK}/aufschluesseln`, { schluessel, jahr, kategorie: kat, feld })
      .then((r) => { setAuf(r); if (!feld) setFeld(r.feld); })
      .catch((e: Error) => setError(e.message));
  }, [kat, feld, schluessel, jahr]);  

  const exportieren = () => {
    if (kat !== null && auf) csvHerunterladen(auf.titel, [auf.tabelle.kopf, ...auf.tabelle.zeilen]);
    else csvHerunterladen(`${d.titel} ${jahr}`, tab);
  };

  return (
    <Dialog open headerText={kat !== null ? (auf?.titel ?? `${d.titel} · ${kat}`) : d.titel} onClose={onClose} resizable style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste
              startContent={kat !== null ? <Button design="Transparent" icon="navigation-left-arrow" onClick={() => { setKat(null); setAuf(null); setError(null); }}>Zurück</Button> : undefined}
              endContent={<>
                <Button design="Transparent" icon="excel-attachment" disabled={kat !== null && !auf} onClick={exportieren}>Als Excel (CSV)</Button>
                {zielOk && <Button design="Transparent" icon="action" onClick={() => { onClose(); navigate(zielOk.pfad); }}>{`${zielOk.app} öffnen`}</Button>}
                <Button design="Emphasized" onClick={onClose}>Schließen</Button>
              </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {kat === null ? (
        <>
          {drill && <Text className="portal-muted portal-small">Einen Zeitraum anklicken, um ihn nach einem Merkmal aufzuschlüsseln.</Text>}
          <Tabelle id={`cockpit-drill-${schluessel}`} kopf={tab[0]} zeilen={tab.slice(1)} onZeile={drill ? (i) => setKat(d.kategorien[i]) : undefined} />
        </>
      ) : (
        <div className="portal-stack" style={{ gap: '0.5rem' }}>
          {auf && auf.felder.length > 1 && (
            <div className="portal-row">
              <Label>Aufschlüsseln nach</Label>
              <Select accessibleName="Merkmal" style={{ width: '16rem', maxWidth: '100%' }} onChange={(e) => setFeld((e.detail.selectedOption as HTMLElement).dataset.f)}>
                {auf.felder.map((f) => <Option key={f.ref} data-f={f.ref} selected={f.ref === (feld ?? auf.feld)}>{f.text}</Option>)}
              </Select>
            </div>
          )}
          {!auf && !error && <BusyIndicator active style={{ display: 'block', width: '100%' }} />}
          {auf && <Tabelle id={`cockpit-auf-${schluessel}`} kopf={auf.tabelle.kopf} zeilen={auf.tabelle.zeilen} />}
          {auf?.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton>{h}</MessageStrip>)}
        </div>
      )}
    </Dialog>
  );
}
