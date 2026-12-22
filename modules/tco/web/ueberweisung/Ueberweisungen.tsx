import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Button, CheckBox, DatePicker, Dialog, FlexBox, Input, MessageStrip, ObjectStatus, Option, Select, Tab, TabContainer, Text,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox, type AuswahlEintrag } from '@core/components/AuswahlBox';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Filters, HeaderKpi } from '@core/components/Filters';
import { FieldBox, FormGrid, TextField } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { ChangeHistoryButton, fmtDateTime } from '@core/components/ChangeHistory';
import { download } from '@core/components/PdfDialog';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO, dat, eur } from '../util';

const U = `${TCO}/ueberweisungen`;
type Art = 'ERSTATTUNG' | 'TRAINER' | 'UL' | 'EA' | 'SONSTIGES';
const ARTEN: Record<Art, string> = {
  ERSTATTUNG: 'Erstattung (Auslage)', TRAINER: 'Trainerentgelt (Jugendtraining)', UL: 'Übungsleiterpauschale', EA: 'Ehrenamtspauschale', SONSTIGES: 'Sonstige Auszahlung',
};
type Status = 'OFFEN' | 'FREIGEGEBEN' | 'IN_DATEI' | 'AUSGEFUEHRT' | 'ABGELEHNT' | 'STORNIERT';
const STATE: Record<Status, 'Critical' | 'Information' | 'Positive' | 'Negative' | 'None'> = {
  OFFEN: 'Critical', FREIGEGEBEN: 'Information', IN_DATEI: 'Information', AUSGEFUEHRT: 'Positive', ABGELEHNT: 'Negative', STORNIERT: 'None',
};
interface Ueb {
  id: number; status: Status; status_text: string; art: Art; art_text: string; adrnr: string | null; empfaenger: string; iban: string; bic: string | null;
  betrag: number; zweck: string; beleg_id: number | null; quelle: string; erfasst_von: string | null; erfasst_name: string | null; erfasst_am: string;
  freigabe_name: string | null; freigabe_am: string | null; grund: string | null; lauf_id: number | null; ausgefuehrt_am: string | null; freigabe_hinweis: string | null;
}
interface Lauf { id: number; msgid: string; ausfuehrung: string; anzahl: number; summe: number; erstellt_von: string | null; erstellt_am: string; bestaetigt_von: string | null; bestaetigt_am: string | null }
interface Daten { ueberweisungen: Ueb[]; laeufe: Lauf[]; ich: string | null; bankKlar: boolean; darf: { bearbeiten: boolean; freigeben: boolean } }
interface Vorschlag { quelle: string; adrnr: string; name: string; empfaenger: string; iban: string; betrag: number; zweck: string; iban_ok: boolean }
type Edit = { id?: number; art: Art; adrnr: string | null; empfaenger: string; iban: string; bic: string; betrag: string; zweck: string; beleg_id: string; quelle?: string };
interface Meldung { zeile: number; zahlerNr: string; schwere: 'E' | 'W'; feld: string; text: string }

const heute = () => new Date().toISOString().slice(0, 10);
const zahl = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.'));
const naechsterWerktag = () => {
  const d = new Date(Date.now() + 86_400_000);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * App „Überweisungen“ (Finanzen) mit Vier-Augen-Prinzip: Auszahlungen erfassen (von Hand oder aus freigegebenen
 * Zeitnachweisen), eine ZWEITE Person gibt frei, dann SEPA-Sammelüberweisung für das Online-Banking erstellen und nach dem
 * Hochladen die Ausführung bestätigen.
 */
export function Ueberweisungen() {
  const [such, setSuch] = useSearchParams();
  const [d, setD] = useState<Daten | null>(null);
  const [alle, setAlle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState(such.get('tab') ?? 'offen');
  const [edit, setEdit] = useState<Edit | null>(null);
  const [offen, setOffen] = useState<number | null>(Number(such.get('id')) || null);
  const [frage, setFrage] = useState<{ art: 'ablehnen' | 'stornieren' | 'verwerfen'; id: number } | null>(null);
  const [datei, setDatei] = useState<{ ausfuehrung: string; meldungen: Meldung[] } | null>(null);
  const [bestaetigen, setBestaetigen] = useState<{ lauf: Lauf; datum: string } | null>(null);
  const [vorschlaege, setVorschlaege] = useState<Vorschlag[] | null>(null);
  const [personen, setPersonen] = useState<AuswahlEintrag[]>([]);

  const laden = async () => {
    setBusy(true);
    try { setD(await api.get<Daten>(`${U}${alle ? '?alle=1' : ''}`)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { laden(); }, [alle]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (d?.darf.bearbeiten && !personen.length) api.get<AuswahlEintrag[]>(`${TCO}/pauschalen/personen`).then(setPersonen, () => undefined); }, [d?.darf.bearbeiten]); // eslint-disable-line react-hooks/exhaustive-deps

  const liste = useMemo(() => d?.ueberweisungen ?? [], [d]);
  const zurFreigabe = useMemo(() => liste.filter((u) => u.status === 'OFFEN' && !u.freigabe_hinweis), [liste]);
  const freigegeben = liste.filter((u) => u.status === 'FREIGEGEBEN');
  const summe = (l: Ueb[]) => l.reduce((s, u) => s + u.betrag, 0);
  const u = liste.find((x) => x.id === offen) ?? null;
  const darf = d?.darf ?? { bearbeiten: false, freigeben: false };

  const fehler = (e: unknown) => setError((e as Error).message);
  const schliessen = () => { setOffen(null); if (such.get('id')) { such.delete('id'); setSuch(such, { replace: true }); } };

  async function sichern() {
    const e = edit!;
    const body = { art: e.art, adrnr: e.adrnr, empfaenger: e.empfaenger, iban: e.iban, bic: e.bic || null, betrag: zahl(e.betrag), zweck: e.zweck, beleg_id: e.beleg_id ? Number(e.beleg_id) : null };
    try {
      if (e.id) await api.put(`${U}/${e.id}`, body); else await api.post(U, body);
      toast(e.id ? 'Überweisung geändert' : 'Überweisung erfasst – eine zweite Person muss sie freigeben');
      setEdit(null); laden();
    } catch (err) { fehler(err); }
  }
  async function freigeben(ids: number[]) {
    try {
      const r = await api.post<{ freigegeben: number; fehler: string[] }>(`${U}/freigeben`, { ids });
      toast(`${r.freigegeben} Überweisung${r.freigegeben === 1 ? '' : 'en'} freigegeben`);
      if (r.fehler.length) setError(r.fehler.join(' '));
      schliessen(); laden();
    } catch (e) { fehler(e); }
  }
  async function dateiErstellen() {
    try {
      const r = await api.post<{ lauf_id: number | null; meldungen: Meldung[]; anzahl: number; summe: number }>(`${U}/dateien`, { ausfuehrung: datei!.ausfuehrung });
      if (!r.lauf_id) { setDatei({ ...datei!, meldungen: r.meldungen }); return; }
      setDatei(null);
      toast(`Bankdatei mit ${r.anzahl} Überweisungen über ${eur(r.summe)} erstellt`);
      if (d?.bankKlar) await download(`${U}/dateien/${r.lauf_id}/xml`, `Ueberweisungen-${r.lauf_id}.xml`);
      setTab('dateien'); laden();
    } catch (e) { fehler(e); }
  }

  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Nr.', accessor: 'id', width: 70, hAlign: 'End' },
    { Header: 'Empfänger', accessor: 'empfaenger', minWidth: 140 },
    { Header: 'Art', accessor: 'art_text', width: 170 },
    { Header: 'Verwendungszweck', accessor: 'zweck', minWidth: 160 },
    { Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Erfasst', id: 'erfasst', width: 150, accessor: (r: Record<string, any>) => `${r.erfasst_name ?? ''}, ${dat(r.erfasst_am?.slice(0, 10))}` },
    { Header: 'Freigabe', id: 'freigabe', width: 150, accessor: (r: Record<string, any>) => (r.freigabe_name ? `${r.freigabe_name}, ${dat(r.freigabe_am?.slice(0, 10))}` : '–') },
    { Header: 'Status', accessor: 'status_text', width: 140, Cell: ({ row, value }: Cell) => <ObjectStatus state={STATE[(row.original as Ueb).status]}>{value}</ObjectStatus> },
  ];
  const sicht = tab === 'freigabe' ? zurFreigabe : tab === 'alle' ? liste : liste.filter((x) => ['OFFEN', 'FREIGEGEBEN', 'IN_DATEI'].includes(x.status));

  const laufSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Erstellt', accessor: 'erstellt_am', width: 160, Cell: ({ value }: Cell) => fmtDateTime(value) },
    { Header: 'von', accessor: 'erstellt_von', width: 140 },
    { Header: 'Ausführung', accessor: 'ausfuehrung', width: 110, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Anzahl', accessor: 'anzahl', width: 80, hAlign: 'End' },
    { Header: 'Summe', accessor: 'summe', width: 120, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Ausführung bestätigt', id: 'best', width: 200, accessor: (r: Record<string, any>) => (r.bestaetigt_am ? `${r.bestaetigt_von}, ${fmtDateTime(r.bestaetigt_am)}` : 'offen'),
      Cell: ({ value }: Cell) => <ObjectStatus state={value === 'offen' ? 'Critical' : 'Positive'}>{value}</ObjectStatus> },
    { Header: '', id: 'aktion', minWidth: 330, disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const l = row.original as Lauf;
        return (
          <FlexBox style={{ gap: '0.25rem' }}>
            <Button design="Transparent" icon="download" disabled={!d?.bankKlar} tooltip={d?.bankKlar ? undefined : 'Recht „Bankdaten von Personen anzeigen“ nötig'}
                    onClick={() => download(`${U}/dateien/${l.id}/xml`, `Ueberweisungen-${l.id}.xml`).catch(fehler)}>Datei</Button>
            {!l.bestaetigt_am && darf.bearbeiten && <>
              <Button design="Transparent" icon="accept" onClick={() => setBestaetigen({ lauf: l, datum: l.ausfuehrung < heute() ? l.ausfuehrung : heute() })}>Ausgeführt</Button>
              <Button design="Transparent" icon="delete" onClick={() => setFrage({ art: 'verwerfen', id: l.id })}>Verwerfen</Button>
            </>}
          </FlexBox>
        );
      } },
  ];

  return (
    <AppPage title="Überweisungen" subtitle="Auszahlungen des Vereins mit Vier-Augen-Freigabe und SEPA-Datei für das Online-Banking"
             actions={<>
               {darf.bearbeiten && <Button design="Emphasized" icon="add" onClick={() => setEdit({ art: 'ERSTATTUNG', adrnr: null, empfaenger: '', iban: '', bic: '', betrag: '', zweck: '', beleg_id: '' })}>Überweisung erfassen</Button>}
               {darf.bearbeiten && <Button icon="family-care" onClick={() => api.get<Vorschlag[]>(`${U}/vorschlaege`).then(setVorschlaege, fehler)}>Aus Zeitnachweisen</Button>}
               {darf.freigeben && <Button icon="approvals" disabled={!zurFreigabe.length} onClick={() => freigeben(zurFreigabe.map((x) => x.id))}>Alle freigeben ({zurFreigabe.length})</Button>}
               {darf.bearbeiten && <Button icon="download" disabled={!freigegeben.length} onClick={() => setDatei({ ausfuehrung: naechsterWerktag(), meldungen: [] })}>Bankdatei erstellen ({freigegeben.length})</Button>}
             </>}
             header={(
               <Filters>
                 <HeaderKpi label="Warten auf Freigabe" value={liste.filter((x) => x.status === 'OFFEN').length} state={liste.some((x) => x.status === 'OFFEN') ? 'Critical' : 'None'} />
                 <HeaderKpi label="Davon durch dich" value={zurFreigabe.length} />
                 <HeaderKpi label="Freigegeben" value={`${freigegeben.length} · ${eur(summe(freigegeben))}`} />
                 <HeaderKpi label="Bankdateien offen" value={(d?.laeufe ?? []).filter((l) => !l.bestaetigt_am).length} />
               </Filters>
             )}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <TabContainer onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key!)}>
        <Tab data-key="offen" text="In Arbeit" icon="pending" selected={tab === 'offen'} />
        {darf.freigeben && <Tab data-key="freigabe" text={`Zur Freigabe (${zurFreigabe.length})`} icon="approvals" selected={tab === 'freigabe'} />}
        <Tab data-key="dateien" text="Bankdateien" icon="document" selected={tab === 'dateien'} />
        <Tab data-key="alle" text="Alle" icon="list" selected={tab === 'alle'} />
      </TabContainer>
      {tab === 'dateien' ? (
        <ResponsiveTable minRows={1} columns={laufSpalten} data={d?.laeufe ?? []} loading={busy} visibleRows={Math.min(Math.max(d?.laeufe.length ?? 1, 1), 12)}
                         noDataText="Noch keine Bankdatei erstellt" />
      ) : (
        <>
          {tab === 'alle' && <CheckBox text="auch ältere als 90 Tage" checked={alle} onChange={(e) => setAlle(e.target.checked)} />}
          {tab === 'freigabe' && (
            <Text className="portal-muted portal-small" style={{ display: 'block', margin: '0.25rem 0 0.5rem' }}>
              Prüfe Empfänger, IBAN, Betrag und Beleg. Eigene Überweisungen stehen hier nie – die muss eine zweite Person freigeben.
            </Text>
          )}
          <ResponsiveTable minRows={1} columns={spalten} data={sicht} loading={busy} sortable filterable visibleRows={Math.min(Math.max(sicht.length, 1), 15)}
                           noDataText={tab === 'freigabe' ? 'Nichts zur Freigabe' : 'Keine Überweisungen'}
                           onRowClick={(e) => setOffen((e.detail.row.original as Ueb).id)} />
        </>
      )}

      {u && (
        <Dialog open headerText={`Überweisung Nr. ${u.id} – ${u.status_text}`} style={{ width: DIALOG_BREITE.L }} onClose={schliessen}
                footer={<FussLeiste startContent={<ChangeHistoryButton objectType="UEBERWEISUNG" objectKey={String(u.id)} />}
                                    endContent={<>
                                      {darf.freigeben && u.status === 'OFFEN' && <Button design="Positive" icon="accept" disabled={!!u.freigabe_hinweis} tooltip={u.freigabe_hinweis ?? undefined} onClick={() => freigeben([u.id])}>Freigeben</Button>}
                                      {darf.freigeben && u.status === 'OFFEN' && <Button design="Negative" icon="decline" onClick={() => setFrage({ art: 'ablehnen', id: u.id })}>Ablehnen</Button>}
                                      {darf.bearbeiten && u.status === 'OFFEN' && <Button icon="edit" onClick={() => { schliessen(); setEdit({ id: u.id, art: u.art, adrnr: u.adrnr, empfaenger: u.empfaenger, iban: u.iban, bic: u.bic ?? '', betrag: String(u.betrag).replace('.', ','), zweck: u.zweck, beleg_id: u.beleg_id ? String(u.beleg_id) : '', quelle: u.quelle }); }}>Ändern</Button>}
                                      {darf.bearbeiten && (u.status === 'OFFEN' || u.status === 'FREIGEGEBEN') && <Button design="Transparent" icon="cancel" onClick={() => setFrage({ art: 'stornieren', id: u.id })}>Stornieren</Button>}
                                      <Button onClick={schliessen}>Schließen</Button>
                                    </>} />}>
          {u.status === 'OFFEN' && u.freigabe_hinweis && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>{u.freigabe_hinweis}</MessageStrip>}
          {u.grund && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{u.status === 'ABGELEHNT' ? 'Abgelehnt' : 'Storniert'}: {u.grund}</MessageStrip>}
          <FormGrid>
            <TextField label="Empfänger" value={u.empfaenger} readonly />
            <TextField label="Art" value={u.art_text} readonly />
            <TextField label="IBAN" value={u.iban} readonly />
            <TextField label="BIC" value={u.bic ?? ''} readonly />
            <TextField label="Betrag" value={eur(u.betrag)} readonly />
            <TextField label="Paperless-Beleg" value={u.beleg_id ? `Dokument ${u.beleg_id}` : 'keiner'} readonly />
            <TextField label="Verwendungszweck" value={u.zweck} readonly wide />
            <TextField label="Erfasst" value={`${u.erfasst_name ?? ''}, ${fmtDateTime(u.erfasst_am)}`} readonly />
            <TextField label="Freigabe" value={u.freigabe_name ? `${u.freigabe_name}, ${fmtDateTime(u.freigabe_am!)}` : '–'} readonly />
            {u.quelle.startsWith('JT:') && <TextField label="Herkunft" value={`Zeitnachweis Jugendtraining ${u.quelle.split(':')[2].slice(4)}/${u.quelle.split(':')[2].slice(0, 4)}`} readonly />}
            {u.ausgefuehrt_am && <TextField label="Ausgeführt am" value={dat(u.ausgefuehrt_am)} readonly />}
          </FormGrid>
        </Dialog>
      )}

      <Dialog open={!!edit} headerText={edit?.id ? `Überweisung Nr. ${edit.id} ändern` : 'Überweisung erfassen'} style={{ width: DIALOG_BREITE.L }} onClose={() => setEdit(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" disabled={!edit?.empfaenger || !edit?.iban || !(zahl(edit?.betrag ?? '') > 0)} onClick={sichern}>Sichern</Button>
                <Button onClick={() => setEdit(null)}>Abbrechen</Button>
              </>} />}>
        {edit && (
          <>
            <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
              Nach dem Sichern muss eine zweite Person mit Freigaberecht die Überweisung freigeben. Erst dann kommt sie in die Bankdatei.
            </MessageStrip>
            <FormGrid>
              <FieldBox label="Art" required>
                <Select style={{ width: '100%' }} disabled={!!edit.quelle && edit.quelle !== 'HAND'} onChange={(e) => setEdit({ ...edit, art: (e.detail.selectedOption as HTMLElement).dataset.a as Art })}>
                  {(Object.keys(ARTEN) as Art[]).filter((a) => a !== 'TRAINER' || edit.art === 'TRAINER').map((a) => <Option key={a} data-a={a} selected={a === edit.art}>{ARTEN[a]}</Option>)}
                </Select>
              </FieldBox>
              <FieldBox label={edit.art === 'UL' || edit.art === 'EA' ? 'Person (Pflicht für Pauschalen)' : 'Person aus dem Mitgliederstamm'} required={edit.art === 'UL' || edit.art === 'EA'}>
                <AuswahlBox eintraege={personen} wert={edit.adrnr ?? ''} placeholder="optional – übernimmt den Namen" max={200} style={{ width: '100%' }}
                            onWaehle={(k) => setEdit({ ...edit, adrnr: k, empfaenger: edit.empfaenger || (personen.find((p) => p.key === k)?.text ?? '') })} />
              </FieldBox>
              <TextField label="Empfänger (Kontoinhaber)" required value={edit.empfaenger} onChange={(v) => setEdit({ ...edit, empfaenger: v })} />
              <TextField label="IBAN" required value={edit.iban} onChange={(v) => setEdit({ ...edit, iban: v.toUpperCase() })} />
              <TextField label="BIC (nur außerhalb EWR nötig)" value={edit.bic} onChange={(v) => setEdit({ ...edit, bic: v.toUpperCase() })} />
              <FieldBox label="Betrag in €" required>
                <Input value={edit.betrag} readonly={!!edit.quelle && edit.quelle !== 'HAND'} style={{ width: '100%' }} onInput={(e) => setEdit({ ...edit, betrag: e.target.value })} />
              </FieldBox>
              <TextField label="Verwendungszweck (max. 140 Zeichen)" value={edit.zweck} wide onChange={(v) => setEdit({ ...edit, zweck: v.slice(0, 140) })} />
              <TextField label="Paperless-Beleg (Dokumentnummer)" value={edit.beleg_id} onChange={(v) => setEdit({ ...edit, beleg_id: v.replace(/\D/g, '') })} />
            </FormGrid>
          </>
        )}
      </Dialog>

      <Dialog open={!!vorschlaege} headerText="Aus freigegebenen Zeitnachweisen" style={{ width: DIALOG_BREITE.XL }} onClose={() => setVorschlaege(null)}
              footer={<FussLeiste endContent={<Button onClick={() => setVorschlaege(null)}>Schließen</Button>} />}>
        <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
          Vom Trainer freigegebene, noch nicht bezahlte Zeitnachweise Jugendtraining. IBAN aus dem Mitgliederstamm; nach der Ausführung wird der Nachweis als bezahlt gekennzeichnet.
        </Text>
        <ResponsiveTable minRows={1} data={vorschlaege ?? []} visibleRows={Math.min(Math.max(vorschlaege?.length ?? 1, 1), 10)} noDataText="Keine offenen Zeitnachweise"
                         columns={[
                           { Header: 'Trainer', accessor: 'name', minWidth: 160 },
                           { Header: 'Zweck', accessor: 'zweck', minWidth: 220 },
                           { Header: 'IBAN', accessor: 'iban', width: 220, Cell: ({ row, value }: Cell) => (row.original.iban_ok ? value : <ObjectStatus state="Negative">fehlt oder ungültig</ObjectStatus>) },
                           { Header: 'Betrag', accessor: 'betrag', width: 110, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
                           { Header: '', id: 'a', width: 140, Cell: ({ row }: Cell) => (
                             <Button design="Transparent" icon="add" disabled={!row.original.iban_ok} onClick={async () => {
                               try { await api.post(`${U}/vorschlag`, { quelle: row.original.quelle }); toast('Überweisung erfasst'); setVorschlaege(await api.get<Vorschlag[]>(`${U}/vorschlaege`)); laden(); } catch (e) { fehler(e); }
                             }}>Übernehmen</Button>
                           ) },
                         ]} />
      </Dialog>

      <Dialog open={!!datei} headerText="Bankdatei erstellen" style={{ width: DIALOG_BREITE.M }} onClose={() => setDatei(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" icon="download" onClick={dateiErstellen}>Erstellen</Button>
                <Button onClick={() => setDatei(null)}>Abbrechen</Button>
              </>} />}>
        {datei && (
          <>
            <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
              {freigegeben.length} freigegebene Überweisungen über {eur(summe(freigegeben))} kommen in eine SEPA-Sammelüberweisung (pain.001) vom Vereinskonto.
              Die Datei lädst du im Online-Banking hoch und gibst sie dort mit TAN frei.
            </Text>
            <FieldBox label="Ausführung am">
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={datei.ausfuehrung} onChange={(e) => setDatei({ ...datei, ausfuehrung: e.detail.value })} />
            </FieldBox>
            {datei.meldungen.length > 0 && (
              <Section title="Prüfmeldungen">
                {datei.meldungen.map((m, i) => <MessageStrip key={i} design={m.schwere === 'E' ? 'Negative' : 'Critical'} hideCloseButton style={{ marginBottom: '0.25rem' }}>{m.zahlerNr ? `${m.zahlerNr}: ` : ''}{m.text}</MessageStrip>)}
              </Section>
            )}
          </>
        )}
      </Dialog>

      <Dialog open={!!bestaetigen} headerText="Ausführung bestätigen" style={{ width: DIALOG_BREITE.M }} onClose={() => setBestaetigen(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" onClick={async () => {
                  const b = bestaetigen!;
                  setBestaetigen(null);
                  try {
                    const r = await api.post<{ anzahl: number; warnungen: string[] }>(`${U}/dateien/${b.lauf.id}/bestaetigen`, { datum: b.datum });
                    toast(`${r.anzahl} Überweisungen als ausgeführt bestätigt`);
                    if (r.warnungen.length) setError(r.warnungen.join(' '));
                    laden();
                  } catch (e) { fehler(e); }
                }}>Bestätigen</Button>
                <Button onClick={() => setBestaetigen(null)}>Abbrechen</Button>
              </>} />}>
        {bestaetigen && (
          <>
            <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
              Hat die Bank die Datei vom {dat(bestaetigen.lauf.erstellt_am.slice(0, 10))} ({bestaetigen.lauf.anzahl} Überweisungen, {eur(bestaetigen.lauf.summe)}) angenommen?
              Pauschalen zählen dann zum Freibetrag, Zeitnachweise werden als bezahlt gekennzeichnet.
            </Text>
            <FieldBox label="Tag der Zahlung">
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={bestaetigen.datum} onChange={(e) => setBestaetigen({ ...bestaetigen, datum: e.detail.value })} />
            </FieldBox>
          </>
        )}
      </Dialog>

      <ConfirmDialog open={!!frage} danger askReason={frage?.art !== 'verwerfen'}
                     title={frage?.art === 'ablehnen' ? 'Überweisung ablehnen' : frage?.art === 'stornieren' ? 'Überweisung stornieren' : 'Bankdatei verwerfen'}
                     text={frage?.art === 'verwerfen' ? 'Nur verwerfen, wenn die Datei NICHT bei der Bank hochgeladen wurde. Die Überweisungen stehen danach wieder als „freigegeben“ bereit.'
                       : frage?.art === 'ablehnen' ? 'Die Überweisung wird nicht ausgeführt. Der Grund steht im Änderungsbeleg und ist für den Erfasser sichtbar.'
                         : 'Die Überweisung wird nicht ausgeführt. Bitte einen Grund angeben.'}
                     confirmText={frage?.art === 'ablehnen' ? 'Ablehnen' : frage?.art === 'stornieren' ? 'Stornieren' : 'Verwerfen'}
                     onCancel={() => setFrage(null)}
                     onConfirm={async (grund) => {
                       const f = frage!;
                       setFrage(null);
                       try {
                         if (f.art === 'verwerfen') await api.del(`${U}/dateien/${f.id}`);
                         else await api.post(`${U}/${f.id}/${f.art}`, { grund });
                         toast(f.art === 'verwerfen' ? 'Bankdatei verworfen' : f.art === 'ablehnen' ? 'Überweisung abgelehnt' : 'Überweisung storniert');
                         schliessen(); laden();
                       } catch (e) { fehler(e); }
                     }} />
    </AppPage>
  );
}
