import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { gespeichertText, hakenHinweis, positionHalten } from './altersklassen-hilfe';
import './gruppen.css';
import { GR } from './typen';

/**
 * Altersklassen Folgejahr (Menü Jugend): der Baum der Mitgliedergruppen, gerechnet nach dem Regelwerk mit dem Alter im
 * Folgejahr – „wer spielt nächstes Jahr in welcher Gruppe?“. Hinter jeder Person stehen Geburtsjahr und Alter im Jahr.
 * Zuordnungen gibt es hier nicht; pflegbar ist nur „Für <Jahr> nicht einplanen“: ohne ID-Nr. das Kennzeichen „Für Meldung irrelevant“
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
  const [suche, setSuche] = useState('');
  const [mitZeigen, setMitZeigen] = useState(true);
  const tabelle = useRef<Tabelle | null>(null);
  const bereich = useRef<HTMLDivElement | null>(null);
  const halten = useRef<(() => void) | null>(null);
  const lauf = useRef(0);

  // nur die jüngste Antwort zählt – mehrere Haken kurz hintereinander überholen sich sonst
  const laden = (a: Auswahl) => {
    const n = ++lauf.current;
    return api.get<Daten>(`${GR}/folgejahr?jahr=${a.jahr}&irrelevante=${a.irrelevante}`)
      .then((r) => { if (n === lauf.current) setD(r); })
      .catch((e) => { if (n === lauf.current) setError(e.message); });
  };
  useEffect(() => { if (auswahl) { setD(null); setError(null); laden(auswahl); } }, [auswahl]); // eslint-disable-line react-hooks/exhaustive-deps

  async function kennzeichnen(m: Mitglied, irrelevant: boolean, feld: { checked?: boolean }) {
    if (!auswahl) return;
    setError(null);
    // Die Tabelle rollt in sich: Position merken und nach dem Nachladen wieder einstellen (kein Sprung an den Anfang)
    halten.current = positionHalten(() => bereich.current?.querySelector<HTMLElement>('[data-component-name="AnalyticalTableBody"]'), (f) => { requestAnimationFrame(f); });
    try {
      const r = await api.post<{ text: string }>(`${GR}/folgejahr/irrelevant`, { adrnrs: [m.adrnr], irrelevant });
      toast(gespeichertText(r.text, irrelevant, auswahl.irrelevante), 5000);
      await laden(auswahl);
    } catch (e) { feld.checked = !irrelevant; halten.current = null; setError((e as Error).message); } // nicht gespeichert: Haken zurückstellen
  }
  useLayoutEffect(() => { halten.current?.(); halten.current = null; }, [d]);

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
      Header: `Für ${jahr} nicht einplanen`, id: 'irrelevant', width: 230, hAlign: 'Center',
      headerTooltip: `Haken = die Person wird für ${jahr} nicht eingeplant und hier nicht mehr mitgezählt. Wird sofort gespeichert; Mitgliedschaft und Gruppen bleiben unverändert. „gemeldet“ = hat eine ID-Nr. in nuLiga.`,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (!z.m) return '';
        const m = z.m;
        // Gemeldete (mit ID-Nr.) lassen sich ebenfalls ausnehmen – gespeichert als „von der Planung ausgenommen“
        const hinweis = m.gemeldet ? <span className="portal-muted portal-small" title="Hat eine ID-Nr. in nuLiga (ist beim Verband gemeldet). Ein Haken gilt nur für diese Auswertung, die Meldung bleibt bestehen.">gemeldet</span> : null;
        if (!pflege) return <Text>{m.irrelevant ? 'nicht eingeplant' : ''} {hinweis}</Text>;
        return <span className="portal-gr__zelle" style={{ justifyContent: 'center' }} title={hakenHinweis(m, jahr)}><CheckBox checked={m.irrelevant} accessibleName={hakenHinweis(m, jahr)} onChange={(e) => kennzeichnen(m, !!e.target.checked, e.target)} />{hinweis}</span>;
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
  ], [pflege, zumMitglied, jahr, auswahl]); // eslint-disable-line react-hooks/exhaustive-deps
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
              <span title="An: unter jeder Gruppe stehen die Personen mit Geburtsjahr und Alter. Aus: nur die Gruppen mit ihrer Anzahl. Ändert nur die Anzeige.">
                <CheckBox text="Personen unter den Gruppen auflisten" checked={mitZeigen} onChange={(e) => setMitZeigen(e.target.checked)} />
              </span>
              <div style={{ flex: 1 }} />
              <Button icon="expand-all" design="Transparent" tooltip="Alles aufklappen" onClick={() => tabelle.current?.toggleAllRowsExpanded?.(true)} />
              <Button icon="collapse-all" design="Transparent" tooltip="Alles zuklappen" onClick={() => tabelle.current?.toggleAllRowsExpanded?.(false)} />
            </div>
            {d.ohneGeburtsdatum > 0 && (
              <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
                {d.ohneGeburtsdatum === 1 ? '1 aktives Mitglied hat' : `${d.ohneGeburtsdatum} aktive Mitglieder haben`} kein Geburtsdatum und {d.ohneGeburtsdatum === 1 ? 'fehlt' : 'fehlen'} deshalb in der Auswertung.
              </MessageStrip>
            )}
            {pflege && !!knoten.length && (
              <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
                <b>Haken in der Spalte „Für {d.jahr} nicht einplanen“:</b> Die Person wird für {d.jahr} nicht eingeplant und in dieser Auswertung nicht mehr mitgezählt
                (z. B. weil sie nicht mehr spielt). Der Haken wird <b>sofort gespeichert</b>; Mitgliedschaft und Gruppenzuordnungen bleiben unverändert.
                {' '}Steht <b>„gemeldet“</b> daneben, hat die Person eine ID-Nr. in nuLiga – der Haken gilt dann nur hier, die Meldung bleibt bestehen.
                Ohne „gemeldet“ setzt er zugleich das Kennzeichen „Für Meldung irrelevant“ (Sport → Spielerdaten).
                {' '}{d.irrelevante === 'OHNE' ? 'Angehakte Personen werden ausgeblendet. Zurücknehmen: „Auswahl ändern“ → „Ja – alle Mitglieder anzeigen“ und den Haken entfernen.'
                  : d.irrelevante === 'NUR' ? 'Hier stehen nur die ausgenommenen Personen. Haken entfernen = wieder einplanen; die Zeile verschwindet dann aus dieser Ansicht.'
                    : 'Haken entfernen = wieder einplanen.'}
              </MessageStrip>
            )}
            {!knoten.length ? <Empty>Keine Gruppe mit aktiver Regel – das Regelwerk wird unter Mitglieder → Mitgliedergruppen gepflegt.</Empty> : (
              <div ref={bereich}>
                <AnalyticalTable minRows={1} columns={columns} data={baum} isTreeTable tableInstance={tabelle as never} reactTableOptions={tabellenOptionen}
                                 visibleRows={Math.max(anzahlZeilen(baum), 1)} noDataText="Keine Gruppe und kein Mitglied zu dieser Suche" />
              </div>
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
