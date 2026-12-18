import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, Dialog, ObjectStatus, Text } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Section } from '@core/components/Section';
import { istKlein } from '@core/geraet';
import { eur } from '../util';
import { STUECKE, VZ, type Kassenbericht } from './typen';

/**
 * Kassenberichte für den Kassenwart (Verzehrbuch): alle Kassenstürze der Theke mit Differenz, Abgabe und Soll je Zahlart;
 * der Kassenwart bestätigt, dass er die Abgabe erhalten hat. Export als CSV für die Buchhaltung.
 */
type Aktion = (fn: () => Promise<unknown>, meldung?: string) => Promise<boolean>;
const zeit = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)} ${s.slice(11)}`;
const diffStatus = (d: number) => <ObjectStatus state={Math.abs(d) < 0.01 ? 'Positive' : 'Critical'}>{Math.abs(d) < 0.01 ? 'stimmt' : `${d > 0 ? '+' : ''}${eur(d)}`}</ObjectStatus>;

export function Kassenberichte({ admin, busy, neu, aktion }: { admin: boolean; busy: boolean; neu: number; aktion: Aktion }) {
  const [liste, setListe] = useState<Kassenbericht[] | null>(null);
  const [detail, setDetail] = useState<Kassenbericht | null>(null);
  useEffect(() => { api.get<Kassenbericht[]>(`${VZ}/kassenberichte`).then(setListe).catch(() => setListe([])); }, [neu]);
  const offen = (liste ?? []).filter((k) => k.art === 'ABSCHLUSS' && k.abgabe > 0 && !k.bestaetigt_am);
  const bestaetigen = (k: Kassenbericht) => aktion(() => api.post(`${VZ}/kassenberichte/${k.id}/bestaetigen`, {}), 'Abgabe bestätigt.');
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Gezählt am', accessor: 'erfasst_am', width: 140, Cell: ({ value }: Cell) => zeit(value) },
    { Header: 'Art', accessor: 'art', width: 120, Cell: ({ value }: Cell) => (value === 'ZWISCHEN' ? 'Zwischensturz' : 'Abschluss') },
    { Header: 'Thekendienst', accessor: 'erfasst_von', minWidth: 130 },
    { Header: 'Wechselgeld', accessor: 'anfang', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Bar laut Belegen', accessor: 'einnahmen', width: 130, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Gezählt', accessor: 'gezaehlt', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Differenz', accessor: 'differenz', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => diffStatus(value) },
    { Header: 'Abgabe', accessor: 'abgabe', width: 170, Cell: ({ row }: Cell) => {
      const k: Kassenbericht = row.original;
      if (k.art !== 'ABSCHLUSS' || !k.abgabe) return <span className="portal-muted">–</span>;
      return k.bestaetigt_am ? <span>{eur(k.abgabe)} <ObjectStatus state="Positive">erhalten</ObjectStatus></span> : <span>{eur(k.abgabe)} <ObjectStatus state="Critical">offen</ObjectStatus></span>;
    } },
    { Header: 'Karte · PayPal · Gutschein', id: 'andere', width: 200, Cell: ({ row }: Cell) => {
      const z = (row.original as Kassenbericht).zahlarten;
      return z ? `${eur(z.karte_leser + z.karte_vermerkt)} · ${eur(z.paypal)} · ${eur(z.gutschein)}` : <span className="portal-muted">–</span>;
    } },
    { Header: '', id: 'akt', width: 190, disableSortBy: true, Cell: ({ row }: Cell) => {
      const k: Kassenbericht = row.original;
      return (
        <span style={{ display: 'inline-flex', gap: '0.25rem' }}>
          <Button icon="detail-view" design="Transparent" tooltip="Details" onClick={() => setDetail(k)} />
          {admin && k.art === 'ABSCHLUSS' && k.abgabe > 0 && !k.bestaetigt_am && <Button icon="accept" disabled={busy} onClick={() => bestaetigen(k)}>Erhalten</Button>}
        </span>
      );
    } },
  ];
  function csv() {
    const kopf = ['Gezählt am', 'Art', 'Thekendienst', 'Wechselgeld', 'Bar laut Belegen', 'Gezählt', 'Differenz', 'Abgabe', 'Abgabe bestätigt', 'Karte am Leser', 'Karte vermerkt', 'PayPal', 'Gutschein', 'Bemerkung'];
    const z = (x: number | undefined) => (x ?? 0).toFixed(2).replace('.', ',');
    const zeilen = (liste ?? []).map((k) => [zeit(k.erfasst_am), k.art === 'ZWISCHEN' ? 'Zwischensturz' : 'Abschluss', k.erfasst_von ?? '', z(k.anfang), z(k.einnahmen), z(k.gezaehlt), z(k.differenz), z(k.abgabe),
      k.bestaetigt_am ? `${zeit(k.bestaetigt_am)} ${k.bestaetigt_von ?? ''}` : '', z(k.zahlarten?.karte_leser), z(k.zahlarten?.karte_vermerkt), z(k.zahlarten?.paypal), z(k.zahlarten?.gutschein), k.bemerkung ?? '']);
    const text = [kopf, ...zeilen].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
    a.download = 'Kassenberichte_Theke.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }
  if (!liste) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  return (
    <>
      <div className="portal-vz__kpis" style={{ marginTop: '0.75rem' }}>
        <div className="portal-vz__kpi"><div className="portal-vz__kpi-label">Abgaben noch nicht bestätigt</div><div className="portal-vz__kpi-wert">{eur(offen.reduce((s, k) => s + k.abgabe, 0))}</div><div className="portal-vz__kpi-sub">{offen.length} Abschluss/Abschlüsse</div></div>
        <div className="portal-vz__kpi"><div className="portal-vz__kpi-label">Differenzen (letzte 30)</div><div className="portal-vz__kpi-wert">{eur(liste.slice(0, 30).reduce((s, k) => s + (k.art === 'ABSCHLUSS' ? k.differenz : 0), 0))}</div><div className="portal-vz__kpi-sub">nur Abschlüsse</div></div>
      </div>
      <Section title="Kassenberichte der Theke" count={liste.length} flush actions={<Button icon="excel-attachment" disabled={!liste.length} onClick={csv}>Als CSV</Button>}>
        <ResponsiveTable columns={columns} data={liste} visibleRows={Math.min(Math.max(liste.length, 1), 25)} noDataText="Noch kein Kassensturz an der Theke" />
      </Section>
      {detail && createPortal(
        <Dialog open stretch={istKlein()} headerText={`${detail.art === 'ZWISCHEN' ? 'Zwischensturz' : 'Abschluss'} vom ${zeit(detail.erfasst_am)}`} onClose={() => setDetail(null)}
                footer={<FussLeiste endContent={<>{admin && detail.art === 'ABSCHLUSS' && detail.abgabe > 0 && !detail.bestaetigt_am && <Button design="Emphasized" icon="accept" disabled={busy} onClick={async () => { if (await bestaetigen(detail)) setDetail(null); }}>Abgabe erhalten</Button>}<Button onClick={() => setDetail(null)}>Schließen</Button></>} />}>
          <div className="portal-vz__form" style={{ maxWidth: '30rem' }}>
            <Text>Gezählt von {detail.erfasst_von ?? 'unbekannt'}{detail.bemerkung ? ` · ${detail.bemerkung}` : ''}</Text>
            <div className="portal-vz__liste" style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem' }}>
              <div className="portal-vz__eintrag"><span>Wechselgeld zu Beginn</span><span>{eur(detail.anfang)}</span></div>
              <div className="portal-vz__eintrag"><span>Bar laut Belegen</span><span>{eur(detail.einnahmen)}</span></div>
              <div className="portal-vz__eintrag"><strong>Gezählt</strong><span><strong>{eur(detail.gezaehlt)}</strong> {diffStatus(detail.differenz)}</span></div>
              {detail.art === 'ABSCHLUSS' && <div className="portal-vz__eintrag"><span>Abgabe an den Kassenwart</span><span>{eur(detail.abgabe)}{detail.bestaetigt_am ? ` · erhalten ${zeit(detail.bestaetigt_am)} (${detail.bestaetigt_von})` : ''}</span></div>}
            </div>
            {detail.stueckelung && (
              <div className="portal-vz__liste" style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem' }}>
                {STUECKE.filter((w) => detail.stueckelung?.[String(w)]).map((w) => (
                  <div key={w} className="portal-vz__eintrag"><span>{detail.stueckelung![String(w)]} × {w} €</span><span>{eur(w * (detail.stueckelung![String(w)] ?? 0))}</span></div>
                ))}
                {!!detail.stueckelung.kleingeld && <div className="portal-vz__eintrag"><span>Kleingeld</span><span>{eur(detail.stueckelung.kleingeld)}</span></div>}
              </div>
            )}
            {detail.zahlarten && (
              <div className="portal-vz__liste" style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem' }}>
                <div className="portal-vz__eintrag"><span>Karte am SumUp-Leser (von SumUp bestätigt)</span><span>{eur(detail.zahlarten.karte_leser)}</span></div>
                <div className="portal-vz__eintrag"><span>Karte ohne Leser vermerkt</span><span>{eur(detail.zahlarten.karte_vermerkt)}</span></div>
                <div className="portal-vz__eintrag"><span>PayPal</span><span>{eur(detail.zahlarten.paypal)}</span></div>
                <div className="portal-vz__eintrag"><span>Gutschein</span><span>{eur(detail.zahlarten.gutschein)}</span></div>
              </div>
            )}
            {detail.art === 'ABSCHLUSS' && detail.belege.length > 0 && <Text className="portal-muted portal-small">Belege: {detail.belege.join(', ')}</Text>}
          </div>
        </Dialog>, document.body)}
    </>
  );
}
