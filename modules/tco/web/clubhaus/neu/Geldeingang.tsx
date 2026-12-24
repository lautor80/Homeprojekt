import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Link, MessageStrip, SegmentedButton, SegmentedButtonItem, Text, Title } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { TCO, dat, eur } from '../../util';
import { CHN, MONATE, kartenStand, type Abgabe, type GeldeingangDaten, type Karte } from './typen';

type Filter = 'alle' | 'offen' | 'klaeren';
const fiLink = (nr: string) => <Link href={`/tco/fi?buchung=${encodeURIComponent(nr)}`}>{nr}</Link>;
const uhr = (ts: string | null) => (ts ? new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }) : '');

/**
 * Reiter „Geldeingang“: jede Kartenzahlung der Theke mit ihrem Weg bis zum FI-Beleg (kassiert → ausgezahlt → gebucht),
 * die Sammelgutschriften von SumUp, Kassenabgaben und die Buchungen auf dem Konto „Einzahlungen“. Gebucht wird in den FI-Belegen.
 */
export function Geldeingang({ jahr, monat, stand, onGeaendert }: { jahr: number; monat: number; stand: number; onGeaendert: () => void }) {
  const can = useCan();
  const [d, setD] = useState<GeldeingangDaten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('alle');
  const [abgabe, setAbgabe] = useState<Abgabe | null>(null);
  const laden = useCallback(() => {
    let weg = false;
    api.get<GeldeingangDaten>(`${CHN}/geldeingang?jahr=${jahr}&monat=${monat}`).then((r) => { if (!weg) { setD(r); setError(null); } }).catch((e) => { if (!weg) setError((e as Error).message); });
    return () => { weg = true; };
  }, [jahr, monat]);
  useEffect(() => { setD(null); return laden(); }, [laden, stand]);

  const karten = useMemo(() => d?.karten ?? [], [d]);
  const zahl = useMemo(() => ({ offen: karten.filter((k) => !k.klaeren && !k.internenr).length, klaeren: karten.filter((k) => k.klaeren).length }), [karten]);
  const sicht = useMemo(() => (filter === 'offen' ? karten.filter((k) => !k.klaeren && !k.internenr) : filter === 'klaeren' ? karten.filter((k) => k.klaeren) : karten), [karten, filter]);
  if (!d) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <Text>Lädt …</Text>;

  const [von, bis] = [`${jahr}-${String(monat).padStart(2, '0')}-01`, new Date(Date.UTC(jahr, monat, 0)).toISOString().slice(0, 10)];
  const kartenSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Tag', id: 'tag', width: 130, accessor: (k: Record<string, any>) => `${k.tag ?? ''} ${k.zeitpunkt ?? ''}`, Cell: ({ row }: Cell) => { const k = row.original as Karte; return `${k.tag ? dat(k.tag) : '–'} ${uhr(k.zeitpunkt)}`; } },
    { Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => <span className="portal-chn__zahl">{eur(value)}</span> },
    { Header: 'Beleg im Portal', id: 'beleg', minWidth: 200, accessor: (k: Record<string, any>) => k.beleg ?? k.wofuer ?? '',
      Cell: ({ row }: Cell) => { const k = row.original as Karte; return k.beleg ? `${k.beleg}${k.wofuer ? ` · ${k.wofuer}` : ''}` : k.klaeren ? <span className="portal-chn__marke">kein Thekenbeleg</span> : k.wofuer ?? '–'; } },
    { Header: 'Stand', id: 'stand', minWidth: 220, accessor: (k: Record<string, any>) => kartenStand(k as Karte),
      Cell: ({ row }: Cell) => {
        const k = row.original as Karte;
        const s = kartenStand(k);
        return s === 'klaeren' ? <span className="portal-chn__marke" title={k.hinweis ?? undefined}>{k.abgleich_text}</span>
          : s === 'gebucht' ? <span>gebucht · {fiLink(k.internenr!)}</span>
            : s === 'ausgezahlt' ? `ausgezahlt ${dat(k.ausgezahlt!)}, noch nicht gebucht` : 'unterwegs bei SumUp';
      } },
    { Header: 'Gebühr', accessor: 'gebuehr', width: 100, hAlign: 'End', Cell: ({ value }: Cell) => (value === null ? '' : <span className="portal-chn__zahl">{eur(value)}</span>) },
  ];
  const auszSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Auszahlung', accessor: 'tag', width: 130, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Zahlungen', accessor: 'anzahl', width: 110, hAlign: 'End' },
    { Header: 'Theke brutto', accessor: 'brutto', width: 130, hAlign: 'End', Cell: ({ value }: Cell) => <span className="portal-chn__zahl">{eur(value)}</span> },
    { Header: 'Gebühren', accessor: 'gebuehr', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => <span className="portal-chn__zahl">{eur(value)}</span> },
    { Header: 'FI-Beleg', id: 'fi', minWidth: 200, accessor: (a: Record<string, any>) => a.internenr ?? '',
      Cell: ({ row }: Cell) => (row.original.internenr ? fiLink(row.original.internenr) : <span>noch nicht gebucht · <Link href="/tco/fi?seite=bank">Bankumsätze buchen</Link></span>) },
  ];
  const buchSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Datum', accessor: 'datum', width: 110, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Text', accessor: 'text', minWidth: 220 },
    { Header: 'Betrag', accessor: 'betrag', width: 120, hAlign: 'End', Cell: ({ value }: Cell) => <span className="portal-chn__zahl">{eur(value)}</span> },
    { Header: 'Weg', id: 'weg', minWidth: 220, accessor: (b: Record<string, any>) => (b.sumup ? 'Karte (SumUp-Gutschrift), zählt nach Zahlungstag' : b.bar ? 'Bar über die Kasse'
      : /sumup/i.test(b.text) ? 'SumUp-Gutschrift ohne Auszahlungsdaten, zählt im Buchungsmonat' : 'Bank') },
    { Header: 'FI-Beleg', accessor: 'internenr', width: 130, Cell: ({ value }: Cell) => fiLink(value) },
  ];
  const abgabeSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Abschluss', accessor: 'datum', width: 130, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Abgabe', accessor: 'abgabe', width: 120, hAlign: 'End', Cell: ({ value }: Cell) => <span className="portal-chn__zahl">{eur(value)}</span> },
    { Header: 'Differenz', accessor: 'differenz', width: 120, hAlign: 'End', Cell: ({ value }: Cell) => <span className="portal-chn__zahl">{eur(value)}</span> },
    { Header: 'Stand', id: 'stand', minWidth: 220, accessor: (a: Record<string, any>) => (a.bestaetigt_am ? 'erhalten' : 'offen'),
      Cell: ({ row }: Cell) => {
        const a = row.original as Abgabe;
        if (a.bestaetigt_am) return `erhalten, ${a.bestaetigt_von ?? ''} ${a.bestaetigt_am}`;
        if (!(a.abgabe > 0)) return 'keine Abgabe';
        return can('tco.verzehr:admin') ? <Button design="Emphasized" onClick={() => setAbgabe(a)}>Erhalten</Button> : <span className="portal-chn__marke">noch nicht bestätigt</span>;
      } },
  ];
  const klaer = karten.filter((k) => k.klaeren);

  return (
    <div className="portal-chn__spalte">
      {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
      {d.hinweis && <MessageStrip design="Information" hideCloseButton>{d.hinweis}</MessageStrip>}
      {d.karten === null ? <MessageStrip hideCloseButton>Kartenzahlungen siehst du mit dem Recht „Online-Zahlungen ansehen“.</MessageStrip> : <>
        {klaer.length > 0 && (
          <section className="portal-chn__karte portal-chn__block" aria-label="Zu klären">
            <Title level="H5">Zu klären ({klaer.length})</Title>
            {klaer.map((k) => (
              <div key={k.id} className="portal-chn__hinweis">
                <span><b>{eur(k.betrag)} am {k.tag ? dat(k.tag) : '–'} {uhr(k.zeitpunkt)}{k.beleg ? `, ${k.beleg}` : ''}, {k.abgleich_text}</b><br />{k.hinweis}</span>
                <div className="portal-chn__knoepfe">
                  {k.abgleich === 'NUR_SUMUP'
                    ? <><Link href="/tco/theke">Thekenbeleg an der Theke nachtragen</Link><Link href={`${'/tco/zahlungen'}?von=${von}&bis=${bis}&abgleich=NUR_SUMUP`}>In Zahlungen ansehen</Link></>
                    : <><Link href="/tco/verzehrbuch">Beleg im Verzehrbuch prüfen (Zahlart, Storno)</Link><Link href={`${'/tco/zahlungen'}?von=${von}&bis=${bis}&abgleich=NUR_PORTAL`}>In Zahlungen ansehen</Link></>}
                </div>
              </div>
            ))}
          </section>
        )}
        <section className="portal-chn__karte portal-chn__block" aria-label="Kartenzahlungen der Theke">
          <div className="portal-chn__leiste">
            <Title level="H5">Kartenzahlungen der Theke im {MONATE[monat - 1]} ({karten.length})</Title>
            <SegmentedButton accessibleName="Filter" onSelectionChange={(e) => setFilter((e.detail.selectedItems[0] as HTMLElement).dataset.key as Filter)}>
              <SegmentedButtonItem data-key="alle" selected={filter === 'alle'}>{`Alle (${karten.length})`}</SegmentedButtonItem>
              <SegmentedButtonItem data-key="offen" selected={filter === 'offen'}>{`Noch nicht gebucht (${zahl.offen})`}</SegmentedButtonItem>
              <SegmentedButtonItem data-key="klaeren" selected={filter === 'klaeren'}>{`Zu klären (${zahl.klaeren})`}</SegmentedButtonItem>
            </SegmentedButton>
          </div>
          <ResponsiveTable minRows={1} columns={kartenSpalten} data={sicht} visibleRows={Math.min(Math.max(sicht.length, 1), 15)} noDataText="Keine Kartenzahlungen in diesem Monat" ansichtId="tco.clubhaus.neu.karten" />
          <span className="portal-chn__leise portal-chn__klein">Für die Wirtin zählt eine Kartenzahlung erst, wenn die Sammelgutschrift von SumUp als FI-Beleg gebucht ist{d.zahlungstagAb ? ` – ab ${d.zahlungstagAb.slice(5)}/${d.zahlungstagAb.slice(0, 4)} im Monat des Zahlungstags` : ''}.</span>
        </section>
        <section className="portal-chn__karte portal-chn__block" aria-label="Auszahlungen von SumUp">
          <Title level="H5">Auszahlungen von SumUp mit Zahlungen aus dem {MONATE[monat - 1]}</Title>
          <ResponsiveTable minRows={1} columns={auszSpalten} data={d.auszahlungen ?? []} visibleRows={Math.max((d.auszahlungen ?? []).length, 1)} noDataText="Noch keine Auszahlung" ansichtId="tco.clubhaus.neu.auszahlungen" />
        </section>
      </>}
      {d.bar && (
        <section className="portal-chn__karte portal-chn__block" aria-label="Kassenabgaben">
          <Title level="H5">Kassenabschlüsse der Theke</Title>
          <ResponsiveTable minRows={1} columns={abgabeSpalten} data={d.bar} visibleRows={Math.max(d.bar.length, 1)} noDataText="Kein Kassenabschluss in diesem Monat" ansichtId="tco.clubhaus.neu.abgaben" />
          <span className="portal-chn__leise portal-chn__klein">„Erhalten“ bestätigt nur die Abgabe. Die Einzahlung buchst du wie bisher in den FI-Belegen.</span>
        </section>
      )}
      <section className="portal-chn__karte portal-chn__block" aria-label="Buchungen auf dem Konto Einzahlungen">
        <Title level="H5">In FI gebucht auf Konto {d.konto} ({d.buchungen.length})</Title>
        <ResponsiveTable minRows={1} columns={buchSpalten} data={d.buchungen} visibleRows={Math.min(Math.max(d.buchungen.length, 1), 15)} noDataText="Keine Buchung in diesem Monat" ansichtId="tco.clubhaus.neu.buchungen" />
      </section>
      <ConfirmDialog open={!!abgabe} title="Abgabe erhalten" confirmText="Erhalten"
                     text={abgabe ? `Abgabe von ${eur(abgabe.abgabe)} aus dem Kassenabschluss vom ${dat(abgabe.datum)} erhalten? Das lässt sich nicht zurücknehmen.` : ''}
                     onCancel={() => setAbgabe(null)}
                     onConfirm={async () => {
                       const a = abgabe!; setAbgabe(null);
                       try { await api.post(`${TCO}/verzehr/kassenberichte/${a.id}/bestaetigen`, {}); toast('Abgabe bestätigt.'); onGeaendert(); } catch (e) { setError((e as Error).message); }
                     }} />
    </div>
  );
}
