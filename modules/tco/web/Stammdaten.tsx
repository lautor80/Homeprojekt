import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  Button, CheckBox, DatePicker, FlexBox, Label, Link, MessageStrip, ObjectStatus, Option, Panel, SegmentedButton,
  SegmentedButtonItem, Select, Text,
} from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { FussLeiste } from '@core/components/DialogFuss';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { FieldBox, FormGrid, TextField } from '@core/components/FormFields';
import { useCan } from '@core/session';
import { einstellungLink } from '@core/einstellungen';
import { toast } from '@core/toast';
import { SperrHinweis, useSperre } from '@core/sperre';
import { AblageFlaeche } from '@core/ablage';
import { TCO, dateiLesen } from './util';
import { fehlerMelden } from '@core/fehler';
import { EinText, type Mailtext } from './einstellungen/Mailtexte';

type Verein = Record<string, string | number | boolean | null>;

/**
 * Bisherige App „Stammdaten“ (#232, E1 und S4): Ihre Inhalte stehen jetzt in den beiden Apps der Administration –
 * Vereinsdaten als Kapitel der Einstellungen, die Übernahme aus SAP als Abschnitt im Reiter „SAP“ der Schnittstellen.
 * Die alte Adresse springt in das Kapitel.
 */
/** wie `istDruckbaresBild` (pdfdoc.ts): nur PNG und JPEG landen im Ausdruck */
const logoDruckbar = (l: unknown) => typeof l === 'string' && /^data:image\/(png|jpeg);base64,/.test(l);

export function ZuVereinEinstellungen() { return <Navigate to={einstellungLink('tco', 'verein')} replace />; }

/**
 * Einstellungen des Vereins (tco.verein) – ein Datensatz, gepflegt in Teilen an der Stelle, an die sie gehören (#232, E1/S1):
 *   verein       Einstellungen → TC Oberthal → Verein und Bank
 *   halle        Einstellungen → TC Oberthal → Tennishalle → Abrechnung (mit dem Zahlungsziel der Hallenrechnung)
 *   versand      Einstellungen → TC Oberthal → Tennishalle → Rechnungsversand (Sammelversand als Job, Issue 680)
 *   fikonten     Einstellungen → TC Oberthal → Finanzen → Konten und Bank
 *   fipaperless  Schnittstellen → Paperless → TC Oberthal (offene Belege: Dokumenttypen, Speicherpfad, Custom Fields)
 * Jeder Teil lädt und sichert den ganzen Datensatz und hält dieselbe Sperre – es kann immer nur einer gleichzeitig pflegen.
 */
type Teil = 'verein' | 'logo' | 'halle' | 'versand' | 'fikonten' | 'fipaperless';
export function VereinTab() { return <VereinFormular teile={['verein']} />; }
export function VereinHalle() { return <VereinFormular teile={['halle']} />; }
export function VereinHalleVersand() { return <VereinFormular teile={['versand']} />; }
export function VereinFinanzen() { return <VereinFormular teile={['fikonten']} />; }
export function VereinFiPaperless() { return <VereinFormular teile={['fipaperless']} />; }
/** Logo des Kopfbands – gepflegt im Kapitel Portal → Erscheinungsbild (#232, E2: alle Logos an einer Stelle) */
export function VereinLogo() { return <VereinFormular teile={['logo']} />; }

function VereinFormular({ teile }: { teile: Teil[] }) {
  const mit = (t: Teil) => teile.includes(t);
  const can = useCan();
  const sperre = useSperre('TCO_VEREIN', '1', can('tco.stammdaten:edit'), { bezeichnung: 'Vereinsdaten' });
  const ro = !can('tco.stammdaten:edit') || !sperre.eigen;
  const [v, setV] = useState<Verein | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.get<Verein>(`${TCO}/verein`).then(setV).catch((e) => setError(e.message)); }, []);
  if (!v) return error ? <MessageStrip design="Negative">{error}</MessageStrip> : null;
  const s = (k: string) => (x: string) => setV({ ...v, [k]: x });
  const t = (k: string) => (v[k] ?? '') as string;

  async function save() {
    setBusy(true); setError(null);
    try {
      await api.put(`${TCO}/verein`, v);
      toast('Vereinsdaten gesichert');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <SperrHinweis s={sperre} />
      {mit('verein') && (
      <Panel headerText="Verein (Rechnungssteller)" fixed>
        <FormGrid>
          <TextField label="Name (auch Empfänger im GiroCode)" required value={t('name')} onChange={s('name')} readonly={ro} />
          <TextField label="Straße" value={t('strasse')} onChange={s('strasse')} readonly={ro} />
          <TextField label="PLZ / Ort" value={t('plz_ort')} onChange={s('plz_ort')} readonly={ro} />
          <TextField label="Ansprechpartner (Rechnung, Mailtexte)" value={t('ansprechpartner')} onChange={s('ansprechpartner')} readonly={ro} />
          <TextField label="Steuernummer" value={t('steuernr')} onChange={s('steuernr')} readonly={ro} />
          <TextField label="E-Mail" value={t('email')} onChange={s('email')} readonly={ro} />
          <TextField label="Bank" value={t('bank')} onChange={s('bank')} readonly={ro} />
          <TextField label="IBAN" value={t('iban')} onChange={s('iban')} readonly={ro} />
          <TextField label="BIC" value={t('bic')} onChange={s('bic')} readonly={ro} />
          <TextField label="Ansprechpartner in Mitglieder-Mails (eine Zeile je Person: Name – Aufgabe – Telefon)" multiline wide
                     value={t('mg_ansprechpartner')} onChange={s('mg_ansprechpartner')} readonly={ro} />
          <FieldBox label="Logo für das Kopfband">
            <Link onClick={() => { window.location.assign(einstellungLink('core', 'erscheinungsbild')); }}>Einstellungen → Portal → Erscheinungsbild</Link>
          </FieldBox>
        </FormGrid>
      </Panel>
      )}
      {mit('verein') && (
      <Panel headerText="Angaben für Förderanträge" fixed style={{ marginTop: '1rem' }}>
        <FormGrid>
          <TextField label="Telefon des Vereins" value={t('telefon')} onChange={s('telefon')} readonly={ro} />
          <TextField label="Gründungsjahr" type="Number" value={v.gruendungsjahr == null ? '' : String(v.gruendungsjahr)} onChange={s('gruendungsjahr')} readonly={ro} />
          <TextField label="Vereinsregister (Amtsgericht, Nummer)" value={t('vereinsregister')} onChange={s('vereinsregister')} readonly={ro} placeholder="z. B. Amtsgericht Saarbrücken VR 12345" />
          <TextField label="Vereinszweck (wie in der Satzung)" multiline wide value={t('vereinszweck')} onChange={s('vereinszweck')} readonly={ro} />
          <TextField label="Sportanlage: Lage, Eigentums- und Besitzverhältnisse" multiline wide value={t('sportanlage')} onChange={s('sportanlage')} readonly={ro}
                     placeholder="z. B. Grundstück im Eigentum der Gemeinde, Erbpacht bis 2050; Halle im Eigentum des Vereins" />
        </FormGrid>
      </Panel>
      )}
      {mit('logo') && (
        <FormGrid>
          <FieldBox label="Logo für das Kopfband (weiß auf Orange)">
            {/* gezeigt wird, was gedruckt wird: ein Logo, das kein PNG/JPEG ist (z. B. BMP aus SAP), ersetzen die Drucke durch das weiße TCO-Logo */}
            <FlexBox alignItems="Center" style={{ gap: '0.75rem', background: '#E2701F', padding: '0.5rem', borderRadius: '0.5rem', width: 'fit-content' }}>
              <img alt="Logo" src={logoDruckbar(v.logo) ? (v.logo as string) : '/api/m/tco/logo'} style={{ height: '3rem' }} />
            </FlexBox>
            {!!v.logo && !logoDruckbar(v.logo) && (
              <MessageStrip design="Information" hideCloseButton>
                Das hinterlegte Logo ist kein PNG oder JPEG und kann nicht gedruckt werden. Die Ausdrucke zeigen deshalb das weiße TCO-Logo.
                {!ro && ' Lege ein PNG oder JPEG ab oder setze das Vereinslogo zurück.'}
              </MessageStrip>
            )}
            {!ro && (
              <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}>
                <div style={{ flex: 1, maxWidth: '24rem' }}>
                  <AblageFlaeche ziel={{ titel: 'Vereinslogo', annehmen: async (fs) => { setV({ ...v, logo: await dateiLesen(fs[0]) }); } }} accept="image/png,image/jpeg"
                                 multiple={false} groesse="Dot" titel="Eigenes Logo hier ablegen" text="PNG oder JPEG hierher ziehen oder klicken zum Auswählen" />
                </div>
                {v.logo && <Button design="Transparent" icon="reset" onClick={() => setV({ ...v, logo: null })}>Vereinslogo</Button>}
              </FlexBox>
            )}
          </FieldBox>
        </FormGrid>
      )}

      {mit('halle') && (
      <Panel headerText="Rechnungen verwalten" fixed>
        <FormGrid>
          <FieldBox label="Buchungen abrechnen ab (Datum nach)">
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={t('halle_stichtag')} readonly={ro} onChange={(e) => setV({ ...v, halle_stichtag: e.detail.value })} />
          </FieldBox>
          <TextField label="EP3-Namen ohne Abrechnung (durch Komma getrennt)" value={t('halle_ausschluss')} onChange={s('halle_ausschluss')} readonly={ro} />
          <TextField label="Zahlungsziel Hallenrechnung (Tage)" type="Number" value={String(v.zahlungsziel_tage ?? 8)} onChange={s('zahlungsziel_tage')} readonly={ro} />
          <TextField label="Plätze mit Abo-Abrechnung auch im Sommer 01.05.–30.09. (EP3-Platzname oder -Nummer, durch Komma)" value={t('halle_plaetze')} onChange={s('halle_plaetze')} readonly={ro} placeholder="Halle" />
          <TextField label="Produkt für Spieltage der Winterhallenrunde (Schlüssel, vorbelegt bei „Aus Spielbericht“; leer = keines)" value={t('halle_spieltag_produkt')} onChange={s('halle_spieltag_produkt')} readonly={ro} placeholder="400" />
        </FormGrid>
      </Panel>

      )}

      {mit('versand') && (() => {
        const absender = [...new Map(((v.mail_absender ?? []) as unknown as { email: string; name?: string | null }[]).map((a) => [a.email.toLowerCase(), a])).values()];
        const gewaehlt = t('halle_versand_absender');
        const fehlt = !!gewaehlt && !absender.some((a) => a.email.toLowerCase() === gewaehlt.toLowerCase());
        return (
          <>
            <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
              Der Job „Hallenrechnungen: Sammelversand per E-Mail“ verschickt die Rechnungen „In Bearbeitung“ wie der Dialog „Sammelversand“ der App „Rechnungen verwalten“ –
              je Empfänger eine E-Mail mit allen seinen Rechnungen. Ein Empfänger ist erst an der Reihe, wenn die Summe seiner offenen Rechnungen den Mindestbetrag
              erreicht; darunter bleibt alles liegen und wächst bis zum nächsten Lauf – längstens bis zur Altersgrenze. Wann der Job läuft, steht unter{' '}
              <Link onClick={() => { window.location.assign('/admin/jobs'); }}>Administration → System → Jobs</Link> (Vorgabe: montags 09:00, nicht eingeplant).
            </MessageStrip>
            <Panel headerText="Sammelversand als Job" fixed>
              <FormGrid>
                <TextField label="Mindestbetrag je Empfänger (€) – Summe seiner offenen Rechnungen" type="Number" value={String(v.halle_versand_mindestbetrag ?? 20)}
                           onChange={s('halle_versand_mindestbetrag')} readonly={ro} />
                <TextField label="Altersgrenze in Wochen – danach auch unter dem Mindestbetrag versenden (0 = aus)" type="Number" value={String(v.halle_versand_wochen ?? 0)}
                           onChange={s('halle_versand_wochen')} readonly={ro} />
                <FieldBox label="Absender (aus Schnittstellen → E-Mail → Absender)">
                  <Select style={{ width: '100%' }} disabled={ro} valueState={fehlt ? 'Critical' : 'None'}
                          onChange={(e) => setV({ ...v, halle_versand_absender: (e.detail.selectedOption as HTMLElement).dataset.a ?? '' })}>
                    <Option data-a="" selected={!gewaehlt}>– kein Absender: der Job versendet nichts –</Option>
                    {fehlt && <Option data-a={gewaehlt} selected>{gewaehlt} (nicht mehr gepflegt)</Option>}
                    {absender.map((a) => <Option key={a.email} data-a={a.email} selected={a.email.toLowerCase() === gewaehlt.toLowerCase()}>{a.name ? `${a.name} <${a.email}>` : a.email}</Option>)}
                  </Select>
                </FieldBox>
                <FieldBox label="Probelauf">
                  <CheckBox wrappingType="Normal" text="Nur prüfen, nichts versenden – das Protokoll des Laufs zeigt, wer eine E-Mail bekäme" disabled={ro}
                            checked={v.halle_versand_pruefen !== false} onChange={(e) => setV({ ...v, halle_versand_pruefen: e.target.checked })} />
                </FieldBox>
              </FormGrid>
              {!absender.length && (
                <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>
                  In der Anbindung „E-Mail-Versand“ ist noch kein Absender gepflegt (Administration → Schnittstellen → E-Mail). Ohne Absender versendet der Job nichts.
                </MessageStrip>
              )}
            </Panel>
          </>
        );
      })()}

      {mit('fikonten') && (
      <Panel headerText="FI-Belege: Konten" fixed>
        <FormGrid>
          <TextField label="Konten mit Bankdatei (CSV, camt, MT940 oder Abruf per FinTS)" value={t('fi_bankkonten')} onChange={s('fi_bankkonten')} readonly={ro} placeholder="1200,654" />
          <TextField label="Kasse und Konten ohne Bankdatei (manuelle Buchung)" value={t('fi_manuell_konten')} onChange={s('fi_manuell_konten')} readonly={ro} placeholder="1000,1210,1220" />
        </FormGrid>
      </Panel>
      )}

      {mit('fipaperless') && (
      <Panel headerText="FI-Belege: offene Belege in Paperless" fixed>
        <FormGrid>
          <TextField label="Paperless-Dokumenttypen offener Belege" value={t('fi_beleg_typen')} onChange={s('fi_beleg_typen')} readonly={ro} />
          <TextField label="Paperless-Speicherpfad offener Belege" value={t('fi_beleg_pfad')} onChange={s('fi_beleg_pfad')} readonly={ro} />
          <TextField label="Custom Field interne Belegnummer (Name oder ID)" value={t('fi_feld_beleg')} onChange={s('fi_feld_beleg')} readonly={ro} />
          <TextField label="Custom Field „SAP“ zugeordnet (Name oder ID)" value={t('fi_feld_sap')} onChange={s('fi_feld_sap')} readonly={ro} />
          <TextField label="Custom Field Betrag (Name oder ID)" value={t('fi_feld_betrag')} onChange={s('fi_feld_betrag')} readonly={ro} />
        </FormGrid>
      </Panel>
      )}

      <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
        <ChangeHistoryButton objectType="TCO_VEREIN" objectKey="1" />
        {!ro && <Button design="Emphasized" loading={busy} onClick={save}>Sichern</Button>}
      </>} />
      {mit('versand') && <VersandSperren />}
      {mit('versand') && <VersandMailtext />}
    </>
  );
}

interface Sperre { adrnr: string; name: string; grund: string; gesperrt_am: string; gesperrt_von: string | null }

/**
 * Sperre je Kunde im Abschnitt „Rechnungsversand“: Empfänger, die der Job nie automatisch anschreibt. Gesetzt wird die
 * Sperre im Dialog „Sammelversand“ der App „Rechnungen verwalten“ (Schloss am Empfänger) – hier steht die Liste zum Aufheben.
 */
function VersandSperren() {
  const can = useCan();
  const darf = can('tco.halle:versand');
  const [liste, setListe] = useState<Sperre[]>([]);
  const laden = useCallback(() => { if (darf) api.get<Sperre[]>(`${TCO}/halle/sammelversand/sperren`).then(setListe).catch(fehlerMelden('Versandsperren')); }, [darf]);
  useEffect(() => { laden(); }, [laden]);
  const aufheben = (x: Sperre) => api.put<{ text: string }>(`${TCO}/halle/sammelversand/sperren/${x.adrnr}`, { gesperrt: false })
    .then((r) => { toast(r.text); laden(); }).catch(fehlerMelden('Versandsperre'));
  return (
    <div style={{ marginTop: '1.5rem' }}>
      <div className="portal-schnitt__bereich">Nie automatisch versenden</div>
      <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
        Diese Empfänger lässt der Job aus – unabhängig von Betrag und Alter. Im Dialog „Sammelversand“ und einzeln bleiben ihre Rechnungen versendbar.
        Gesperrt wird im Dialog „Sammelversand“ der App „Rechnungen verwalten“ über das Schloss am Empfänger.
      </Text>
      {!darf && <Text className="portal-muted">Die Liste sieht, wer Hallenrechnungen versenden darf.</Text>}
      {darf && !liste.length && <Text className="portal-muted">Kein Empfänger gesperrt.</Text>}
      {liste.map((x) => (
        <FlexBox key={x.adrnr} alignItems="Center" style={{ gap: '0.75rem', flexWrap: 'wrap', padding: '0.25rem 0', borderBottom: '1px solid var(--sapList_BorderColor)' }}>
          <Text style={{ fontWeight: 'bold', minWidth: '12rem' }}>{x.name || x.adrnr}</Text>
          <Text className="portal-muted portal-small" style={{ flex: 1 }}>gesperrt am {x.gesperrt_am.split('-').reverse().join('.')}{x.gesperrt_von ? ` von ${x.gesperrt_von}` : ''}{x.grund ? ` – ${x.grund}` : ''}</Text>
          <Button design="Transparent" icon="unlocked" onClick={() => aufheben(x)}>Sperre aufheben</Button>
        </FlexBox>
      ))}
    </div>
  );
}

/**
 * Text der Sammel-E-Mail im Abschnitt „Rechnungsversand“: derselbe Text wie unter Einstellungen → E-Mail-Texte
 * („Hallenrechnung“) – hier direkt änderbar, gesichert an derselben Stelle (keine Doppelpflege).
 */
function VersandMailtext() {
  const [text, setText] = useState<Mailtext | null>(null);
  const laden = useCallback(() => api.get<Mailtext[]>(`${TCO}/mailtexte`).then((l) => setText(l.find((x) => x.schluessel === 'halle.rechnung') ?? null)).catch(fehlerMelden('E-Mail-Text')), []);
  useEffect(() => { laden(); }, [laden]);
  if (!text) return null;
  return (
    <div style={{ marginTop: '1.5rem' }}>
      <div className="portal-schnitt__bereich">Text der E-Mail</div>
      <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
        Gilt für den Job und als Vorbelegung im Dialog „Sammelversand“. Derselbe Text steht unter Einstellungen → TC Oberthal → E-Mail-Texte.
        Im Sammelversand hängt die Rechnung an; der Satz mit dem Download-Link entfällt dort.
      </Text>
      <EinText key={`${text.geaendert?.am ?? ''}:${text.eigen ? 1 : 0}`} t={text} onGeaendert={laden} />
    </div>
  );
}

interface Ergebnis { datei: string; tabelle: string | null; saetze: number; neu: number; fehler: string[]; ignoriert: string[]; geschrieben?: number }

/** Abschnitt „Übernahme aus SAP“ im Reiter „SAP“ der App Schnittstellen (#232, S4) – bisher Reiter der Stammdaten */
export function ImportTab() {
  const [files, setFiles] = useState<{ name: string; data: string }[]>([]);
  const [modus, setModus] = useState<'neu' | 'aktualisieren'>('neu');
  const [rows, setRows] = useState<Ergebnis[]>([]);
  const [bestand, setBestand] = useState<{ tabelle: string; saetze: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fertig, setFertig] = useState(false);

  const ladeBestand = () => api.get<typeof bestand>(`${TCO}/import/tabellen`).then(setBestand).catch(fehlerMelden('Importbestände'));
  useEffect(() => { ladeBestand(); }, []);

  async function add(list: FileList | File[] | null) {
    if (!list?.length) return;
    const neu = [...files];
    for (const f of Array.from(list)) {
      const data = await dateiLesen(f);
      const i = neu.findIndex((x) => x.name === f.name);
      if (i >= 0) neu[i] = { name: f.name, data }; else neu.push({ name: f.name, data });
    }
    setFiles(neu);
    setFertig(false);
    setBusy(true); setError(null);
    try { setRows(await api.post(`${TCO}/import/pruefen`, { dateien: neu, modus })); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function ausfuehren() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<Ergebnis[]>(`${TCO}/import/ausfuehren`, { dateien: files, modus });
      setRows(r);
      setFertig(true);
      toast(`${r.reduce((s, x) => s + (x.geschrieben ?? 0), 0)} Sätze übernommen`, 5000);
      ladeBestand();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Datei', accessor: 'datei', minWidth: 180 },
    { Header: 'Tabelle', accessor: 'tabelle', width: 140, Cell: ({ value }: Cell) => (value ? `tco.${value}` : '–') },
    { Header: 'Sätze', accessor: 'saetze', width: 90, hAlign: 'End' },
    { Header: 'davon neu', accessor: 'neu', width: 100, hAlign: 'End' },
    { Header: 'übernommen', accessor: 'geschrieben', width: 110, hAlign: 'End' },
    {
      Header: 'Hinweise', id: 'hinweis', minWidth: 260,
      Cell: ({ row }: Cell) => {
        const r = row.original as Ergebnis;
        if (r.fehler.length) return <ObjectStatus state="Negative">{r.fehler.join(' · ')}</ObjectStatus>;
        return <Text>{r.ignoriert.length ? `nicht übernommene Spalten: ${r.ignoriert.join(', ').toUpperCase()}` : 'ok'}</Text>;
      },
    },
  ];

  return (
    <>
      <MessageStrip hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Die ZIP-Datei aus dem SAP-Report ZTCO_PORTAL_EXPORT (alle Tabellen) oder einzelne CSV-Dateien aus ZTCO_ARCHIVE hier auswählen.
        Die Tabelle ergibt sich aus dem Dateinamen (z. B. ZTCO_RGKOPF.CSV, BANKAB.CSV); erst wird geprüft, dann mit „Übernehmen“ geschrieben. „Nur neue Sätze“ lässt vorhandene Daten unverändert; „Vorhandene aktualisieren“ überschreibt sie mit dem SAP-Stand.
      </MessageStrip>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <AblageFlaeche ziel={{ titel: 'Übernahme aus SAP', annehmen: (f) => { add(f); } }} accept=".csv,.zip,text/csv,application/zip"
                     groesse={files.length ? 'Dot' : 'Spot'} titel="ZIP- oder CSV-Dateien hier ablegen"
                     text="Hierher ziehen oder klicken zum Auswählen – die Dateien werden zuerst geprüft und erst mit „Übernehmen“ geschrieben." />
      <FlexBox alignItems="Center" style={{ gap: '1rem', margin: '0.75rem 0' }}>
        <SegmentedButton onSelectionChange={(e) => setModus((e.detail.selectedItems[0] as HTMLElement).dataset.m as typeof modus)}>
          <SegmentedButtonItem data-m="neu" selected={modus === 'neu'}>Nur neue Sätze</SegmentedButtonItem>
          <SegmentedButtonItem data-m="aktualisieren" selected={modus === 'aktualisieren'}>Vorhandene aktualisieren</SegmentedButtonItem>
        </SegmentedButton>
        <Button design="Emphasized" icon="upload" loading={busy} disabled={!files.length || fertig || rows.every((r) => !r.tabelle)} onClick={ausfuehren}>Übernehmen</Button>
        {files.length > 0 && <Button design="Transparent" onClick={() => { setFiles([]); setRows([]); setFertig(false); }}>Auswahl leeren</Button>}
      </FlexBox>
      <ResponsiveTable minRows={1} columns={columns} data={rows} visibleRows={Math.max(rows.length, 1)} noDataText="Noch keine Dateien ausgewählt" loading={busy} />
      <Panel headerText="Aktueller Bestand" fixed style={{ marginTop: '1rem' }}>
        <FlexBox wrap="Wrap" style={{ gap: '0.25rem 1.5rem' }}>
          {bestand.map((b) => (
            <FlexBox key={b.tabelle} style={{ width: '13rem' }} justifyContent="SpaceBetween">
              <Label>{b.tabelle}</Label><Text>{b.saetze.toLocaleString('de-DE')}</Text>
            </FlexBox>
          ))}
        </FlexBox>
      </Panel>
    </>
  );
}
