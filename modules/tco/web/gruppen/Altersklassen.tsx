import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnalyticalTable, BusyIndicator, Button, CheckBox, Icon, Input, Link, MessageStrip, ObjectStatus, RadioButton, Text } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Empty } from '@core/components/Section';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { Dlg } from '../mitglieder/Dialoge';
import './gruppen.css';
import { GR } from './typen';

/**
 * Altersklassen Folgejahr (Menü Jugend): der Baum der Mitgliedergruppen, gerechnet nach dem Regelwerk mit dem Alter im
 * Folgejahr – „wer spielt nächstes Jahr in welcher Gruppe?“. Hinter jeder Person stehen Geburtsjahr und Alter im Jahr.
 * Zuordnungen gibt es hier nicht; pflegbar ist nur „Nicht berücksichtigen“: ohne ID-Nr. das Kennzeichen „Für Meldung irrelevant“
 * (dasselbe wie in Sport → Spielerdaten), bei Gemeldeten „von der Planung ausgenommen“. Beim Start wird gefragt, für welches
 * Jahr und ob ausgenommene Mitglieder erscheinen sollen.
 */
type Irrelevante = 'OHNE' | 'ALLE' | 'NUR';
interface Mitglied { adrnr: string; name: string; geburtsjahr: number; alter: number; irrelevant: boolean; gemeldet: boolean }
interface Knoten { id: number; parent_id: number | null; name: string; pfad: string; ebene: number; regel: string | null; mitglieder: Mitglied[]; gesamt: number }
interface Daten { jahr: number; stichtag: string; irrelevante: Irrelevante; knoten: Knoten[]; personen: number; ohneGeburtsdatum: number; pflege: boolean }
interface Auswahl { jahr: number; irrelevante: Irrelevante }
interface Zeile { id: string; text: string; k: Knoten; m?: Mitglied; direkt?: boolean; subRows?: Zeile[] }
type Tabelle = { toggleAllRowsExpanded?: (v: boolean) => void; toggleRowExpanded?: (id: string, v?: boolean) => void };

const IRRELEVANTE: [Irrelevante, string][] = [
  ['OHNE', 'Nein – ausgenommene Mitglieder ausblenden'],
  ['ALLE', 'Ja – alle Mitglieder anzeigen'],
  ['NUR', 'Nur die ausgenommenen Mitglieder'],
];
const irrelevanteText: Record<Irrelevante, string> = { OHNE: 'ohne ausgenommene', ALLE: 'mit ausgenommenen', NUR: 'nur ausgenommene' };
const zeilenId = (k: Knoten) => `g${k.id}`;
const folgejahr = () => new Date().getFullYear() + 1;

export function Altersklassen() {
  const can = useCan();
  const navigate = useNavigate();
  const zumMitglied = can('tco.mitglieder:display');
  // Start des Berichts: erst die Abfrage (Jahr, irrelevante Mitglieder), dann die Auswertung
  const [auswahl, setAuswahl] = useState<Auswahl | null>(null);
  const [dialog, setDialog] = useState(true);
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suche, setSuche] = useState('');
  const [mitZeigen, setMitZeigen] = useState(true);
  const tabelle = useRef<Tabelle | null>(null);

  const laden = (a: Auswahl) => api.get<Daten>(`${GR}/folgejahr?jahr=${a.jahr}&irrelevante=${a.irrelevante}`).then(setD).catch((e) => setError(e.message));
  useEffect(() => { if (auswahl) { setD(null); setError(null); laden(auswahl); } }, [auswahl]); // eslint-disable-line react-hooks/exhaustive-deps

  async function kennzeichnen(m: Mitglied, irrelevant: boolean) {
    if (!auswahl) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ text: string }>(`${GR}/folgejahr/irrelevant`, { adrnrs: [m.adrnr], irrelevant });
      toast(r.text, 4000);
      await laden(auswahl);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const knoten = d?.knoten ?? [];
  const such = suche.trim().toLowerCase();
  const baum = useMemo(() => {
    const passt = (t: string | null | undefined) => !!t && t.toLowerCase().includes(such);
    const bauen = (parent: number | null, alles: boolean): Zeile[] => knoten.filter((k) => k.parent_id === parent).flatMap((k) => {
      const selbst = alles || !such || passt(k.name);
      const kinder = bauen(k.id, selbst);
      const mitglieder = k.mitglieder.filter((m) => selbst || passt(m.name) || String(m.geburtsjahr).includes(such));
      if (!selbst && !kinder.length && !mitglieder.length) return [];
      const blaetter: Zeile[] = mitZeigen || (such && !selbst) ? mitglieder.map((m) => ({ id: `${zeilenId(k)}:${m.adrnr}`, text: m.name, k, m })) : [];
      // direkt zugeordnete Personen einer Gruppe mit Untergruppen stehen – wie in den Mitgliedergruppen – in einem eigenen Knoten
      const eigene: Zeile[] = kinder.length && blaetter.length
        ? [{ id: `${zeilenId(k)}:direkt`, text: `Direkt in „${k.name}“ (ohne Untergruppe)`, k, direkt: true, subRows: blaetter }]
        : blaetter;
      return [{ id: zeilenId(k), text: k.name, k, subRows: kinder.length ? [...eigene, ...kinder] : eigene }];
    });
    return bauen(null, false);
  }, [knoten, such, mitZeigen]);
  const anzahlZeilen = (z: Zeile[]): number => z.reduce((n, x) => n + 1 + (x.subRows ? anzahlZeilen(x.subRows) : 0), 0);

  // Gliederung zeigen: Gruppen mit Untergruppen aufgeklappt, bei einer Suche alle Treffer
  useEffect(() => {
    if (!d) return;
    for (const k of knoten) if (knoten.some((x) => x.parent_id === k.id)) tabelle.current?.toggleRowExpanded?.(zeilenId(k), true);
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (such) tabelle.current?.toggleAllRowsExpanded?.(true); }, [such, baum]);
  useEffect(() => {
    const auf = (z: Zeile[]) => z.forEach((x) => { if (x.direkt) tabelle.current?.toggleRowExpanded?.(x.id, true); if (x.subRows) auf(x.subRows); });
    auf(baum);
  }, [baum]);

  const pflege = !!d?.pflege;
  const jahr = d?.jahr ?? auswahl?.jahr ?? folgejahr();
  const columns: AnalyticalTableColumnDefinition[] = useMemo(() => [
    {
      Header: 'Gruppe / Mitglied', accessor: 'text', minWidth: 300,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (z.direkt) return <div className="portal-gr__zelle"><Icon name="employee" /><Text className="portal-muted">{z.text}</Text></div>;
        if (z.m) {
          const m = z.m;
          return (
            <div className="portal-gr__zelle">
              <Icon name="employee" />
              {zumMitglied ? <Link onClick={() => navigate(`/tco/mitglieder?adrnr=${encodeURIComponent(m.adrnr)}`)}>{m.name}</Link> : <Text>{m.name}</Text>}
            </div>
          );
        }
        return (
          <div className="portal-gr__zelle">
            <Icon name={z.k.ebene === 0 ? 'folder' : 'group'} />
            <Text><b>{z.k.name}</b></Text>
            {z.k.regel && <ObjectStatus state="Information" title={`Regelwerk: ${z.k.regel}`}>{z.k.regel}</ObjectStatus>}
          </div>
        );
      },
    },
    { Header: 'Geburtsjahr', id: 'geburtsjahr', width: 120, hAlign: 'End', Cell: ({ row }: Cell) => { const z = row.original as Zeile; return z.m ? <Text>{z.m.geburtsjahr}</Text> : ''; } },
    { Header: `Alter ${jahr}`, id: 'alter', width: 110, hAlign: 'End', Cell: ({ row }: Cell) => { const z = row.original as Zeile; return z.m ? <Text>{z.m.alter}</Text> : ''; } },
    {
      Header: 'Nicht berücksichtigen', id: 'irrelevant', width: 200, headerTooltip: 'Für die Planung ausnehmen: ohne ID-Nr. das Kennzeichen „Für Meldung irrelevant“, bei Gemeldeten „von der Planung ausgenommen“', hAlign: 'Center',
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (!z.m) return '';
        const m = z.m;
        // Gemeldete (mit ID-Nr.) lassen sich ebenfalls ausnehmen – gespeichert als „von der Planung ausgenommen“
        const hinweis = m.gemeldet ? <span className="portal-muted portal-small" title="Hat eine ID-Nr. (ist gemeldet)">gemeldet</span> : null;
        if (!pflege) return <Text>{m.irrelevant ? 'Ja' : ''} {hinweis}</Text>;
        return <span className="portal-gr__zelle" style={{ justifyContent: 'center' }}><CheckBox checked={m.irrelevant} disabled={busy} accessibleName={`${m.name}: nicht berücksichtigen`} onChange={(e) => kennzeichnen(m, e.target.checked)} />{hinweis}</span>;
      },
    },
    {
      Header: 'Mitglieder', id: 'anzahl', width: 170, hAlign: 'End',
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (z.m) return '';
        if (z.direkt) return <Text className="portal-muted">{z.subRows?.length ?? 0}</Text>;
        const direkt = z.k.mitglieder.length;
        return <Text>{z.k.gesamt === direkt ? direkt : `${z.k.gesamt} · davon direkt ${direkt}`}</Text>;
      },
    },
  ], [pflege, busy, zumMitglied, jahr, auswahl]); // eslint-disable-line react-hooks/exhaustive-deps
  const tabellenOptionen = useMemo(() => ({ autoResetExpanded: false, getRowId: (r: Zeile) => r.id }), []);

  const untertitel = d ? `Jahr ${d.jahr} · ${d.personen} ${d.personen === 1 ? 'Person' : 'Personen'} · ${irrelevanteText[d.irrelevante]}` : 'Mitgliedergruppen nach dem Regelwerk, gerechnet mit dem Alter im Folgejahr';
  return (
    <AppPage title="Altersklassen Folgejahr" subtitle={untertitel}
             actions={<Button icon="filter" design={d ? 'Default' : 'Emphasized'} onClick={() => setDialog(true)}>Auswahl ändern</Button>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {!auswahl ? <Empty>Bitte zuerst die Auswahl treffen: Jahr und ob ausgenommene Mitglieder angezeigt werden.</Empty>
        : !d ? (!error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
          <div className="portal-section">
            <div className="portal-row" style={{ marginBottom: '0.5rem' }}>
              <Input value={suche} placeholder="Gruppe, Mitglied oder Geburtsjahr suchen" showClearIcon style={{ width: 'min(22rem, 100%)' }} onInput={(e) => setSuche(e.target.value)} />
              <CheckBox text="Mitglieder anzeigen" checked={mitZeigen} onChange={(e) => setMitZeigen(e.target.checked)} />
              <div style={{ flex: 1 }} />
              <Button icon="expand-all" design="Transparent" tooltip="Alles aufklappen" onClick={() => tabelle.current?.toggleAllRowsExpanded?.(true)} />
              <Button icon="collapse-all" design="Transparent" tooltip="Alles zuklappen" onClick={() => tabelle.current?.toggleAllRowsExpanded?.(false)} />
            </div>
            {d.ohneGeburtsdatum > 0 && (
              <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
                {d.ohneGeburtsdatum === 1 ? '1 aktives Mitglied hat' : `${d.ohneGeburtsdatum} aktive Mitglieder haben`} kein Geburtsdatum und {d.ohneGeburtsdatum === 1 ? 'fehlt' : 'fehlen'} deshalb in der Auswertung.
              </MessageStrip>
            )}
            {!knoten.length ? <Empty>Keine Gruppe mit aktiver Regel – das Regelwerk wird unter Mitglieder → Mitgliedergruppen gepflegt.</Empty> : (
              <AnalyticalTable minRows={1} columns={columns} data={baum} isTreeTable tableInstance={tabelle as never} reactTableOptions={tabellenOptionen}
                               visibleRows={Math.max(anzahlZeilen(baum), 1)} noDataText="Keine Gruppe und kein Mitglied zu dieser Suche" />
            )}
            <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
              Gerechnet nach den aktiven Regeln der Mitgliedergruppen für das Jahr {d.jahr} (Alter = {d.jahr} − Geburtsjahr), aus den aktiven Mitgliedern.
              Die gespeicherten Gruppenzuordnungen bleiben unverändert.
            </Text>
          </div>
        )}
      {dialog && <StartDialog vorgabe={auswahl ?? { jahr: folgejahr(), irrelevante: 'OHNE' }} onClose={(a) => { setDialog(false); if (a) setAuswahl({ ...a }); }} />}
    </AppPage>
  );
}

/** Abfrage beim Start: Jahr und Umgang mit „Für Meldung irrelevant“ */
function StartDialog({ vorgabe, onClose }: { vorgabe: Auswahl; onClose: (a?: Auswahl) => void }) {
  const [jahr, setJahr] = useState(String(vorgabe.jahr));
  const [irrelevante, setIrrelevante] = useState<Irrelevante>(vorgabe.irrelevante);
  const j = Number(jahr);
  const fehler = !/^\d{4}$/.test(jahr.trim()) || j < 1990 || j > 2200;
  return (
    <Dlg titel="Altersklassen Folgejahr – Auswahl" breite="min(34rem, 95vw)" onClose={() => onClose()}
         fuss={<Button design="Emphasized" disabled={fehler} onClick={() => onClose({ jahr: j, irrelevante })}>Starten</Button>}>
      <FormGrid columns={1}>
        <FieldBox label="Alter im Jahr" required>
          <Input value={jahr} maxlength={4} valueState={fehler ? 'Negative' : 'None'} style={{ width: '8rem' }} onInput={(e) => setJahr(e.target.value)} />
        </FieldBox>
        <FieldBox label="Ausgenommene Mitglieder anzeigen (für Meldung irrelevant oder von der Planung ausgenommen)">
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {IRRELEVANTE.map(([wert, text]) => <RadioButton key={wert} name="ak-irrelevante" text={text} checked={irrelevante === wert} onChange={() => setIrrelevante(wert)} />)}
          </div>
        </FieldBox>
      </FormGrid>
    </Dlg>
  );
}
