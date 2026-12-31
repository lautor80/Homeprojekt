import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Link, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { Attribute, Attributes } from '@core/components/Attributes';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Section } from '@core/components/Section';
import { useCan } from '@core/session';
import type { Vorschau as Daten, VorschauKonto } from '../../server/finanz/vorschau';
import { eur } from '../util';
import { VerlaufDiagramm } from './Diagramme';
import { Betrag, FZ, spalte, stateOf } from './Finanz';

const mm = (p: { jahr: number; monat: number }) => `${String(p.monat).padStart(2, '0')}/${p.jahr}`;

/** Vorschau der nächsten zwölf Monate aus dem Durchschnitt der letzten beiden Jahre – Schätzung, unabhängig vom gewählten Geschäftsjahr */
export function Vorschau({ klein }: { klein: boolean }) {
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zeigeKonten, setZeigeKonten] = useState(false);
  const navigate = useNavigate();
  const darfHaushalt = useCan()('tco.haushalt:display');
  useEffect(() => { api.get<Daten>(`${FZ}/vorschau`).then(setD).catch((e) => setError((e as Error).message)); }, []);

  const punkte = useMemo(() => (d ? [
    ...d.rueckblick.map((p) => ({ label: mm(p), einnahmen: p.einnahmen, ausgaben: p.ausgaben, bestand: p.bestand, zukunft: false })),
    ...d.monate.map((p) => ({ label: mm(p), einnahmen: p.einnahmen, ausgaben: p.ausgaben, bestand: p.bestand, zukunft: true, vorschau: { von: p.bestand_von, bis: p.bestand_bis } })),
  ] : []), [d]);
  const monate = useMemo(() => (d ? [
    ...d.monate.map((m) => ({ ...m, mtext: mm(m), gesamt: false })),
    { ...d.summen, mtext: 'Gesamt', bestand: d.monate.at(-1)?.bestand ?? 0, gesamt: true },
  ] : []), [d]);
  const konten = useMemo(() => {
    const block = (art: 'E' | 'A', name: string) => {
      const l = (d?.konten ?? []).filter((k) => k.art === art);
      const s = (f: 'wert_1' | 'wert_2' | 'wert') => l.reduce((x, k) => x + k[f], 0);
      return [...l.map((k) => ({ ...k, gesamt: false })), { konto: '', name: `${name} gesamt`, art, wert_1: s('wert_1'), wert_2: s('wert_2'), wert: s('wert'), hinweis: null, gesamt: true }];
    };
    return [...block('E', 'Einnahmen'), ...block('A', 'Ausgaben')] as (VorschauKonto & { gesamt: boolean })[];
  }, [d]);

  if (error) return <Section title="Vorschau"><MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip></Section>;
  if (!d) return null;
  if (!d.moeglich) return <Section title="Vorschau"><div className="portal-empty">Für eine Vorschau braucht es mindestens ein volles Jahr mit Buchungen.</div></Section>;

  const fett = (r: Record<string, any>) => ({ fontWeight: r.gesamt ? 'bold' : undefined });
  const monatSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Monat', accessor: 'mtext', minWidth: 110, Cell: ({ row }: Cell) => <Text style={fett(row.original)}>{row.original.mtext}</Text> },
    spalte('Einnahmen', 'einnahmen', (r) => <Betrag v={r.einnahmen} fett={r.gesamt} />),
    spalte('Ausgaben', 'ausgaben', (r) => <Betrag v={r.ausgaben} fett={r.gesamt} />),
    spalte('Ergebnis', 'ergebnis', (r) => <Betrag v={r.ergebnis} state={stateOf(r.ergebnis)} fett={r.gesamt} />),
    spalte('Tilgung', 'tilgung', (r) => <Betrag v={r.tilgung} fett={r.gesamt} />),
    spalte('Kontostand', 'bestand', (r) => <Betrag v={r.bestand} state={r.bestand < 0 ? 'Negative' : 'None'} fett={r.gesamt} />),
  ];
  const kontoSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Konto', accessor: 'konto', width: 90, Cell: ({ value }: Cell) => <Text>{value}</Text> },
    { Header: 'Bezeichnung', accessor: 'name', minWidth: 180, Cell: ({ row }: Cell) => <Text style={fett(row.original)}>{row.original.name}</Text> },
    spalte(d.zeitraum_1, 'wert_1', (r) => <Betrag v={r.wert_1} fett={r.gesamt} />, { minWidth: 130 }),
    spalte(d.zeitraum_2, 'wert_2', (r) => <Betrag v={r.wert_2} fett={r.gesamt} />, { minWidth: 130 }),
    spalte('Vorschau', 'wert', (r) => <Betrag v={r.wert} fett />),
    { Header: 'Hinweis', accessor: 'hinweis', minWidth: 220, Cell: ({ value }: Cell) => (value ? <Text className="portal-muted portal-small">{value}</Text> : null) },
  ];
  const ende = d.monate.at(-1)!, titel = `Vorschau ${mm(d.monate[0])} bis ${mm(ende)}`;
  const reserve = d.mindestreserve;
  const knapp = d.tiefster && d.tiefster.bestand < (reserve ?? 0);
  return (
    <Section title={titel} status={<span className="portal-muted portal-small">Schätzung, {d.stand_text}</span>}
             actions={<Button design="Transparent" icon={zeigeKonten ? 'slim-arrow-up' : 'slim-arrow-down'} onClick={() => setZeigeKonten(!zeigeKonten)}>{zeigeKonten ? 'Konten ausblenden' : 'Konten anzeigen'}</Button>}>
      {d.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>{h}</MessageStrip>)}
      <Attributes narrow>
        <Attribute label="Einnahmen">{eur(d.summen.einnahmen)}</Attribute>
        <Attribute label="Ausgaben">{eur(d.summen.ausgaben)}</Attribute>
        <Attribute label="Ergebnis"><Betrag v={d.summen.ergebnis} state={stateOf(d.summen.ergebnis)} /></Attribute>
        <Attribute label={`Kontostand ${mm(ende)}`}>{eur(ende.bestand)}</Attribute>
        <Attribute label={`Spanne ${mm(ende)}`}>{eur(ende.bestand_von)} bis {eur(ende.bestand_bis)}</Attribute>
        {d.tiefster && (
          <Attribute label={`Tiefster Stand ${mm(d.tiefster)}`}>
            <ObjectStatus state={knapp ? 'Negative' : 'Positive'}>{eur(d.tiefster.bestand)}</ObjectStatus>
          </Attribute>
        )}
        {reserve !== null && <Attribute label="Mindestreserve">{eur(reserve)}</Attribute>}
      </Attributes>
      <VerlaufDiagramm punkte={punkte} schmal={klein} zurFolie={{ titel, quelle: 'Einnahmen und Ausgaben' }} />
      <div className="portal-muted portal-small" style={{ margin: '0.5rem 0 0.75rem' }}>
        Jeder Monat ist je Konto der Durchschnitt desselben Monats aus {d.zeitraum_1} und {d.zeitraum_2}. Die Spanne zeigt den Kontostand, wenn es läuft wie im schwächeren oder im besseren der beiden Jahre.
        Sondereffekte und Projektbuchungen zählen nicht mit, geplante Vorhaben sind nicht enthalten.
        {darfHaushalt && <> <Link onClick={() => navigate('/tco/haushalt')}>Sondereffekte und Vorhaben im Haushaltsplan</Link></>}
      </div>
      {zeigeKonten && (
        <div style={{ marginBottom: '0.75rem' }}>
          <ResponsiveTable titelSpalten={2} columns={kontoSpalten} data={konten} visibleRows={konten.length} hervorheben={(r) => !!r.gesamt}
                           withRowHighlight highlightField={(r: Record<string, any>) => (r.gesamt ? 'Information' : 'None')} />
        </div>
      )}
      <ResponsiveTable columns={monatSpalten} data={monate} visibleRows={monate.length} hervorheben={(r) => !!r.gesamt}
                       withRowHighlight highlightField={(r: Record<string, any>) => (r.gesamt ? 'Information' : 'None')} />
    </Section>
  );
}
