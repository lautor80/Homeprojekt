import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Attribute, Attributes } from '@core/components/Attributes';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { CheckField, FieldBox, FormGrid, TextField } from '@core/components/FormFields';
import { IconAktionen, iconSpalte } from '@core/components/IconAktionen';
import { download } from '@core/components/PdfDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { TCO, dat, eur } from '../util';
import { zahlLesen } from '@core/zahlen';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Finanzen → Sponsoren: Sponsoren mit ihren Verträgen (Bandenwerbung, Trikot, Anzeige, Sachleistung, Sonstiges).
 * Je Sponsor ein Abschnitt mit seinen Verträgen und der Jahressumme; Filter für aktive, auslaufende, bald zu kündigende
 * und abzurechnende Verträge; Summen je Jahr; CSV. Die Abrechnung ist eine Merkliste („abgerechnet am“, „bezahlt am“) –
 * das Portal stellt hier keine Rechnung und bucht nichts. Laufzeit und Fristen rechnet der Server (sponsoren/regeln.ts).
 */
const SPO = `${TCO}/sponsoren`;

type Art = 'BANDE' | 'TRIKOT' | 'ANZEIGE' | 'SACHLEISTUNG' | 'SONSTIGES';
type Status = 'AKTIV' | 'GEKUENDIGT' | 'BEENDET';
type AbrStand = 'KEINE' | 'OFFEN' | 'FAELLIG' | 'ABGERECHNET' | 'BEZAHLT';
type State = 'None' | 'Information' | 'Positive' | 'Critical' | 'Negative';
const ART_TEXT: Record<Art, string> = { BANDE: 'Bandenwerbung', TRIKOT: 'Trikot', ANZEIGE: 'Anzeige', SACHLEISTUNG: 'Sachleistung', SONSTIGES: 'Sonstiges' };
const STATUS_TEXT: Record<Status, string> = { AKTIV: 'aktiv', GEKUENDIGT: 'gekündigt', BEENDET: 'beendet' };
const STATUS_STATE: Record<Status, State> = { AKTIV: 'Positive', GEKUENDIGT: 'Critical', BEENDET: 'None' };
const ABR_TEXT: Record<AbrStand, string> = { KEINE: 'keine Abrechnung', OFFEN: 'noch nicht fällig', FAELLIG: 'fällig', ABGERECHNET: 'abgerechnet', BEZAHLT: 'bezahlt' };
const ABR_STATE: Record<AbrStand, State> = { KEINE: 'None', OFFEN: 'None', FAELLIG: 'Critical', ABGERECHNET: 'Information', BEZAHLT: 'Positive' };
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

interface Laufzeit { ende: string | null; verlaengerungen: number; kuendigenBis: string | null; tageBisEnde: number | null; tageBisKuendigung: number | null; endet: boolean; abgelaufen: boolean }
interface Vertrag {
  id: number; sponsor_id: number; art: Art; bezeichnung: string; betrag: number; beginn: string; ende: string | null;
  verlaengerung_monate: number; kuendigungsfrist_monate: number; abrechnungsmonat: number; status: Status; notiz: string;
  laufzeit: Laufzeit; laeuft: boolean; laeuftAus: boolean; kuendigungNaht: boolean; abrechnungFaellig: boolean; abrechnungDiesenMonat: boolean;
  jahresbetrag: number; abrechnung: { stand: AbrStand; abgerechnet_am: string | null; bezahlt_am: string | null; notiz: string };
}
interface Sponsor {
  id: number; name: string; ansprechpartner: string; strasse: string; plz: string; ort: string; telefon: string; email: string; notiz: string; aktiv: boolean;
  adrnr: string | null; adresse: string | null; vertraege: Vertrag[]; jahressumme: number;
}
interface JahrSumme { jahr: number; soll: number; abgerechnet: number; bezahlt: number; vertraege: number }
interface Daten { jahr: number; stichtag: string; sponsoren: Sponsor[]; summen: JahrSumme[]; pflege: boolean }

/** Filter der Übersicht – auch als „?filter=“ aus dem Arbeitsvorrat */
const FILTER = [
  { key: 'alle', text: 'Alle Verträge' },
  { key: 'aktiv', text: 'Laufende Verträge' },
  { key: 'auslaufend', text: 'Läuft in 90 Tagen aus oder abgelaufen' },
  { key: 'frist', text: 'Kündigungsfrist naht (60 Tage)' },
  { key: 'abrechnung', text: 'Abrechnung fällig' },
] as const;
type FilterKey = (typeof FILTER)[number]['key'];
const passt = (v: Vertrag, f: FilterKey): boolean => (
  f === 'aktiv' ? v.laeuft
    : f === 'auslaufend' ? v.laeuftAus || v.laufzeit.abgelaufen
      : f === 'frist' ? v.kuendigungNaht
        : f === 'abrechnung' ? v.abrechnungFaellig
          : true);

const tage = (n: number) => (n === 0 ? 'heute' : n === 1 ? 'morgen' : `in ${n} Tagen`);

/** Laufzeit in Worten: Beginn – Ende, darunter Verlängerung und spätester Kündigungstermin */
function LaufzeitZelle({ v }: { v: Vertrag }) {
  const l = v.laufzeit;
  return (
    <div>
      <div>{dat(v.beginn)} – {l.ende ? dat(l.ende) : 'unbefristet'}</div>
      {l.kuendigenBis && (
        <div className="portal-muted portal-small">
          verlängert sich um {v.verlaengerung_monate} Mon.{l.verlaengerungen > 0 ? ` (seit ${dat(v.ende)} ${l.verlaengerungen}× verlängert)` : ''} · kündbar bis {dat(l.kuendigenBis)}
        </div>
      )}
      {!l.kuendigenBis && v.kuendigungsfrist_monate > 0 && <div className="portal-muted portal-small">Kündigungsfrist {v.kuendigungsfrist_monate} Mon.</div>}
    </div>
  );
}

function StatusZelle({ v }: { v: Vertrag }) {
  const l = v.laufzeit;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem 0.5rem' }}>
      <ObjectStatus state={STATUS_STATE[v.status]}>{STATUS_TEXT[v.status]}</ObjectStatus>
      {l.abgelaufen && <ObjectStatus state="Negative" inverted>abgelaufen seit {dat(l.ende)}</ObjectStatus>}
      {v.laeuftAus && l.tageBisEnde != null && <ObjectStatus state="Critical" inverted>läuft {tage(l.tageBisEnde)} aus</ObjectStatus>}
      {v.kuendigungNaht && l.tageBisKuendigung != null && <ObjectStatus state="Information" inverted>Kündigungsfrist endet {tage(l.tageBisKuendigung)}</ObjectStatus>}
    </div>
  );
}

function AbrechnungZelle({ v }: { v: Vertrag }) {
  const a = v.abrechnung;
  if (a.stand === 'KEINE') return <span className="portal-muted">–</span>;
  return (
    <div>
      <ObjectStatus state={ABR_STATE[a.stand]}>{ABR_TEXT[a.stand]}{a.stand === 'FAELLIG' || a.stand === 'OFFEN' ? ` (${MONATE[v.abrechnungsmonat - 1]})` : ''}</ObjectStatus>
      {(a.abgerechnet_am || a.bezahlt_am || a.notiz) && (
        <div className="portal-muted portal-small">
          {[a.abgerechnet_am && `abgerechnet ${dat(a.abgerechnet_am)}`, a.bezahlt_am && `bezahlt ${dat(a.bezahlt_am)}`, a.notiz].filter(Boolean).join(' · ')}
        </div>
      )}
    </div>
  );
}

type Frage = { titel: string; text: string; url: string };

export function Sponsoren() {
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jahr, setJahr] = useState(new Date().getFullYear());
  const [suche, setSuche] = useState('');
  const [inaktive, setInaktive] = useState(false);
  const [sponsorDlg, setSponsorDlg] = useState<Sponsor | 'neu' | null>(null);
  const [vertragDlg, setVertragDlg] = useState<{ sponsor: Sponsor; vertrag: Vertrag | null } | null>(null);
  const [merkDlg, setMerkDlg] = useState<{ sponsor: Sponsor; vertrag: Vertrag } | null>(null);
  const [frage, setFrage] = useState<Frage | null>(null);
  const filter: FilterKey = FILTER.find((f) => f.key === params.get('filter'))?.key ?? 'alle';

  const laden = useCallback(() => api.get<Daten>(`${SPO}?jahr=${jahr}`).then((x) => { setD(x); setError(null); }).catch((e) => setError((e as Error).message)), [jahr]);
  useEffect(() => { laden(); }, [laden]);

  const fertig = (text?: string) => { if (text) toast(text); setSponsorDlg(null); setVertragDlg(null); setMerkDlg(null); laden(); };
  async function loeschen(reason: string) {
    if (!frage) return;
    try { const r = await api.del<{ text: string }>(frage.url, { reason }); setFrage(null); fertig(r.text); } catch (e) { setFrage(null); setError((e as Error).message); }
  }
  async function csv() {
    try { await download(`${SPO}/export.csv?jahr=${jahr}`, `sponsoren-${jahr}.csv`); } catch (e) { setError((e as Error).message); }
  }

  /** Sponsoren mit den Verträgen, die zum Filter passen; ohne Vertragsfilter auch Sponsoren ohne Vertrag */
  const liste = useMemo(() => {
    const q = suche.trim().toLowerCase();
    return (d?.sponsoren ?? [])
      .filter((s) => inaktive || s.aktiv)
      .map((s) => ({ ...s, vertraege: s.vertraege.filter((v) => passt(v, filter)) }))
      .filter((s) => (filter === 'alle' || s.vertraege.length > 0)
        && (!q || [s.name, s.ansprechpartner, s.ort, ...s.vertraege.map((v) => v.bezeichnung)].some((t) => t.toLowerCase().includes(q))));
  }, [d, suche, inaktive, filter]);
  const summe = d?.summen.find((s) => s.jahr === jahr);
  const anzahlVertraege = liste.reduce((n, s) => n + s.vertraege.length, 0);

  const summenSpalten = useMemo<AnalyticalTableColumnDefinition[]>(() => [
    { Header: 'Jahr', accessor: 'jahr', width: 90 },
    { Header: 'Verträge', accessor: 'vertraege', width: 100, hAlign: 'End' },
    { Header: 'Laut Vertrag', accessor: 'soll', hAlign: 'End', Cell: ({ row }: Cell) => eur((row.original as JahrSumme).soll) },
    { Header: 'Abgerechnet', accessor: 'abgerechnet', hAlign: 'End', Cell: ({ row }: Cell) => eur((row.original as JahrSumme).abgerechnet) },
    { Header: 'Bezahlt', accessor: 'bezahlt', hAlign: 'End', Cell: ({ row }: Cell) => eur((row.original as JahrSumme).bezahlt) },
    {
      Header: 'Noch abzurechnen', id: 'offen', hAlign: 'End',
      Cell: ({ row }: Cell) => { const s = row.original as JahrSumme; return eur(Math.max(0, s.soll - s.abgerechnet)); },
    },
  ], []);

  /** Jahr, zu dem der Server Jahresbetrag und Abrechnung geliefert hat */
  const dj = d?.jahr ?? jahr;
  const vertragSpalten = (s: Sponsor): AnalyticalTableColumnDefinition[] => [
    {
      Header: 'Vertrag', accessor: 'bezeichnung', minWidth: 200,
      Cell: ({ row }: Cell) => { const v = row.original as Vertrag; return <div><div>{v.bezeichnung}</div><div className="portal-muted portal-small">{ART_TEXT[v.art]}{v.notiz ? ` · ${v.notiz}` : ''}</div></div>; },
    },
    { Header: 'Betrag je Jahr', accessor: 'betrag', width: 130, hAlign: 'End', Cell: ({ row }: Cell) => eur((row.original as Vertrag).betrag) },
    { Header: 'Laufzeit', id: 'laufzeit', minWidth: 230, Cell: ({ row }: Cell) => <LaufzeitZelle v={row.original as Vertrag} /> },
    { Header: 'Status', accessor: 'status', minWidth: 170, Cell: ({ row }: Cell) => <StatusZelle v={row.original as Vertrag} /> },
    { Header: `Abrechnung ${dj}`, id: 'abrechnung', minWidth: 190, Cell: ({ row }: Cell) => <AbrechnungZelle v={row.original as Vertrag} /> },
    ...(d?.pflege ? [{
      id: 'aktionen', width: iconSpalte(4), disableSortBy: true, disableResizing: true,
      Cell: ({ row }: Cell) => {
        const v = row.original as Vertrag;
        return (
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <IconAktionen items={[
              { icon: 'edit', text: 'Vertrag ändern', onClick: () => setVertragDlg({ sponsor: s, vertrag: v }) },
              { icon: 'money-bills', text: `Merkliste Abrechnung ${dj}: abgerechnet am / bezahlt am`, onClick: () => setMerkDlg({ sponsor: s, vertrag: v }) },
              { icon: 'delete', text: 'Vertrag löschen', onClick: () => setFrage({ titel: 'Vertrag löschen', text: `„${v.bezeichnung}“ von ${s.name} samt Merkliste löschen? Für einen ausgelaufenen Vertrag bitte stattdessen den Status „beendet“ setzen.`, url: `${SPO}/vertraege/${v.id}` }) },
            ]} />
            <ChangeHistoryButton objectType="SPO_VERTRAG" objectKey={String(v.id)} />
          </div>
        );
      },
    } as AnalyticalTableColumnDefinition] : []),
  ];

  return (
    <AppPage
      title="Sponsoren"
      subtitle="Bandenwerbung und Sponsorenverträge mit Laufzeit, Kündigungstermin und Merkliste der Abrechnung"
      actions={<>
        {d?.pflege && <Button design="Emphasized" icon="add" onClick={() => setSponsorDlg('neu')}>Sponsor anlegen</Button>}
        <Button icon="download" onClick={csv}>CSV</Button>
      </>}
      header={
        <Filters>
          <Filter label="Suche" width="14rem">
            <Input value={suche} placeholder="Sponsor, Ort, Vertrag" showClearIcon onInput={(e) => setSuche(e.target.value)} style={{ width: '100%' }} />
          </Filter>
          <Filter label="Verträge" width="17rem">
            <Select style={{ width: '100%' }} onChange={(e) => {
              const k = (e.detail.selectedOption as HTMLElement).dataset.k ?? 'alle';
              setParams(k === 'alle' ? {} : { filter: k }, { replace: true });
            }}>
              {FILTER.map((f) => <Option key={f.key} data-k={f.key} selected={filter === f.key}>{f.text}</Option>)}
            </Select>
          </Filter>
          <Filter label="Jahr" width="7rem">
            <Select style={{ width: '100%' }} onChange={(e) => setJahr(Number((e.detail.selectedOption as HTMLElement).dataset.k))}>
              {Array.from({ length: 8 }, (_, i) => new Date().getFullYear() + 2 - i).map((j) => <Option key={j} data-k={j} selected={jahr === j}>{String(j)}</Option>)}
            </Select>
          </Filter>
          <Filter label="Sponsoren">
            <CheckBox text="auch nicht aktive" checked={inaktive} onChange={(e) => setInaktive(e.target.checked)} />
          </Filter>
          <HeaderKpi label={`Sponsoring ${jahr} laut Vertrag`} value={eur(summe?.soll ?? 0)} />
        </Filters>
      }
    >
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {!d && !error && <BusyIndicator active delay={200} style={{ width: '100%', marginTop: '2rem' }} />}
      {d && (
        <>
          <Section title="Sponsoringeinnahmen je Jahr" flush>
            <ResponsiveTable columns={summenSpalten} data={d.summen} hervorheben={(r) => r.jahr === jahr} noDataText="Keine Verträge" />
          </Section>
          <Text className="portal-muted portal-small" style={{ display: 'block', margin: '0.25rem 0 1rem' }}>
            „Laut Vertrag“ zählt jeden Vertrag, der im Abrechnungsmonat des Jahres läuft; Verträge mit automatischer Verlängerung zählen weiter, bis sie gekündigt sind.
            „Abgerechnet“ und „bezahlt“ stammen aus der Merkliste – das Portal stellt hier keine Rechnung und bucht nichts.
          </Text>

          {!liste.length && (
            <Section title="Sponsoren">
              <Empty>{d.sponsoren.length ? 'Kein Sponsor passt zu den Filtern.' : 'Noch keine Sponsoren erfasst.'}</Empty>
            </Section>
          )}
          {liste.length > 0 && <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>{liste.length} Sponsor{liste.length === 1 ? '' : 'en'} · {anzahlVertraege === 1 ? '1 Vertrag' : `${anzahlVertraege} Verträge`}</Text>}
          {liste.map((s) => (
            <Section
              key={s.id}
              title={s.name}
              count={s.vertraege.length}
              status={<>
                {!s.aktiv && <ObjectStatus state="None" inverted>nicht aktiv</ObjectStatus>}
                <ObjectStatus state="Information">{d.jahr}: {eur(s.vertraege.reduce((n, v) => n + v.jahresbetrag, 0))}</ObjectStatus>
              </>}
              actions={d.pflege ? <>
                <Button icon="add" design="Transparent" onClick={() => setVertragDlg({ sponsor: s, vertrag: null })}>Vertrag</Button>
                <Button icon="edit" design="Transparent" tooltip="Sponsor ändern" accessibleName="Sponsor ändern" onClick={() => setSponsorDlg(d.sponsoren.find((x) => x.id === s.id) ?? s)} />
                <Button icon="delete" design="Transparent" tooltip="Sponsor löschen" accessibleName="Sponsor löschen"
                        onClick={() => setFrage({ titel: 'Sponsor löschen', text: `„${s.name}“ löschen? Das geht nur, solange der Sponsor keine Verträge hat – sonst bitte auf „nicht aktiv“ setzen.`, url: `${SPO}/${s.id}` })} />
                <ChangeHistoryButton objectType="SPONSOR" objectKey={String(s.id)} />
              </> : undefined}
            >
              <Attributes>
                <Attribute label="Ansprechpartner">{s.ansprechpartner}</Attribute>
                <Attribute label="Anschrift">{[s.strasse, [s.plz, s.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</Attribute>
                <Attribute label="Telefon">{s.telefon && <a href={`tel:${s.telefon.replace(/[^\d+]/g, '')}`}>{s.telefon}</a>}</Attribute>
                <Attribute label="E-Mail">{s.email && <a href={`mailto:${s.email}`}>{s.email}</a>}</Attribute>
                {s.adrnr && <Attribute label="Mitglied">{`${s.adresse ?? 'unbekannt'} (${s.adrnr})`}</Attribute>}
                {s.notiz && <Attribute label="Notiz" wide>{s.notiz}</Attribute>}
              </Attributes>
              <div style={{ marginTop: '0.75rem' }}>
                <ResponsiveTable columns={vertragSpalten(s)} data={s.vertraege} rowHeight={60} visibleRows={Math.max(s.vertraege.length, 1)} noDataText={filter === 'alle' ? 'Noch kein Vertrag.' : 'Kein Vertrag passt zum Filter.'} />
              </div>
            </Section>
          ))}
        </>
      )}

      {sponsorDlg && <SponsorDialog sponsor={sponsorDlg === 'neu' ? null : sponsorDlg} onClose={() => setSponsorDlg(null)} onFertig={fertig} />}
      {vertragDlg && <VertragDialog sponsor={vertragDlg.sponsor} vertrag={vertragDlg.vertrag} onClose={() => setVertragDlg(null)} onFertig={fertig} />}
      {merkDlg && d && <MerkDialog sponsor={merkDlg.sponsor} vertrag={merkDlg.vertrag} jahr={d.jahr} onClose={() => setMerkDlg(null)} onFertig={fertig} />}
      <ConfirmDialog open={!!frage} title={frage?.titel ?? ''} text={frage?.text ?? ''} confirmText="Löschen" danger askReason onConfirm={loeschen} onCancel={() => setFrage(null)} />
    </AppPage>
  );
}

// ---------------------------------------------------------------- Sponsor anlegen/ändern
function SponsorDialog({ sponsor, onClose, onFertig }: { sponsor: Sponsor | null; onClose: () => void; onFertig: (text?: string) => void }) {
  const [f, setF] = useState({
    name: sponsor?.name ?? '', ansprechpartner: sponsor?.ansprechpartner ?? '', strasse: sponsor?.strasse ?? '', plz: sponsor?.plz ?? '', ort: sponsor?.ort ?? '',
    telefon: sponsor?.telefon ?? '', email: sponsor?.email ?? '', notiz: sponsor?.notiz ?? '', aktiv: sponsor?.aktiv ?? true, adrnr: sponsor?.adrnr ?? null as string | null,
  });
  const [adressen, setAdressen] = useState<{ adrnr: string; name: string; ort: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  // Verknüpfung mit einem Mitglied: Die Liste kommt nur, wenn der Benutzer den Mitgliederstamm sehen darf
  useEffect(() => { api.get<{ adressen: typeof adressen }>(`${SPO}/adressen`).then((r) => setAdressen(r.adressen)).catch(() => setAdressen([])); }, []);

  async function sichern() {
    setBusy(true); setError(null);
    try {
      const r = sponsor ? await api.put<{ text: string }>(`${SPO}/${sponsor.id}`, f) : await api.post<{ text: string }>(SPO, f);
      onFertig(r.text);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Dialog open headerText={sponsor ? `Sponsor „${sponsor.name}“ ändern` : 'Sponsor anlegen'} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="save" loading={busy} disabled={!f.name.trim()} onClick={sichern}>Sichern</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <FormGrid>
        <TextField label="Name / Firma" required value={f.name} onChange={set('name')} />
        <TextField label="Ansprechpartner" value={f.ansprechpartner} onChange={set('ansprechpartner')} />
        <TextField label="Straße" value={f.strasse} onChange={set('strasse')} />
        <TextField label="PLZ" value={f.plz} onChange={set('plz')} />
        <TextField label="Ort" value={f.ort} onChange={set('ort')} />
        <TextField label="Telefon" type="Tel" value={f.telefon} onChange={set('telefon')} />
        <TextField label="E-Mail" type="Email" value={f.email} onChange={set('email')} />
        <CheckField label="Aktiv" checked={f.aktiv} onChange={set('aktiv')} />
        {(adressen.length > 0 || f.adrnr) && (
          <FieldBox label="Mitglied (Adressnummer, optional)" wide>
            {adressen.length > 0
              ? <AuswahlBox eintraege={adressen.map((a) => ({ key: a.adrnr, text: a.name, zusatz: [a.adrnr, a.ort].filter(Boolean).join(' · ') }))}
                            wert={f.adrnr} onWaehle={(k) => set('adrnr')(k)} placeholder="Mitglied suchen" max={50} style={{ width: '100%' }} />
              : <Text>{sponsor?.adresse ?? 'unbekannt'} ({f.adrnr}) – ändern kann, wer die Mitglieder sehen darf.</Text>}
          </FieldBox>
        )}
        <TextField label="Notiz" wide multiline value={f.notiz} onChange={set('notiz')} />
      </FormGrid>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Vertrag anlegen/ändern
const zahlAusText = (t: string) => (zahlLesen(t.trim()) ?? 0);
const zahlText = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });

function VertragDialog({ sponsor, vertrag, onClose, onFertig }: { sponsor: Sponsor; vertrag: Vertrag | null; onClose: () => void; onFertig: (text?: string) => void }) {
  const [f, setF] = useState({
    art: vertrag?.art ?? 'BANDE' as Art, bezeichnung: vertrag?.bezeichnung ?? '', betrag: vertrag ? zahlText(vertrag.betrag) : '',
    beginn: vertrag?.beginn ?? `${new Date().getFullYear()}-01-01`, ende: vertrag?.ende ?? '',
    verlaengerung_monate: String(vertrag?.verlaengerung_monate ?? 0), kuendigungsfrist_monate: String(vertrag?.kuendigungsfrist_monate ?? 0),
    abrechnungsmonat: vertrag?.abrechnungsmonat ?? 1, status: vertrag?.status ?? 'AKTIV' as Status, notiz: vertrag?.notiz ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const betrag = f.betrag.trim() ? zahlAusText(f.betrag) : 0;
  const hilfe = (t: string) => <Text className="portal-muted portal-small">{t}</Text>;

  async function sichern() {
    if (!Number.isFinite(betrag) || betrag < 0) { setError('Bitte den Betrag als Zahl angeben, z. B. 250,00.'); return; }
    setBusy(true); setError(null);
    const body = { ...f, betrag, ende: f.ende || null, verlaengerung_monate: Number(f.verlaengerung_monate || 0), kuendigungsfrist_monate: Number(f.kuendigungsfrist_monate || 0) };
    try {
      const r = vertrag ? await api.put<{ text: string }>(`${SPO}/vertraege/${vertrag.id}`, body) : await api.post<{ text: string }>(`${SPO}/${sponsor.id}/vertraege`, body);
      onFertig(r.text);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Dialog open headerText={vertrag ? `Vertrag ändern – ${sponsor.name}` : `Vertrag anlegen – ${sponsor.name}`} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="save" loading={busy} disabled={!f.bezeichnung.trim() || !f.beginn} onClick={sichern}>Sichern</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <FormGrid>
        <FieldBox label="Art" required>
          <Select style={{ width: '100%' }} onChange={(e) => set('art')((e.detail.selectedOption as HTMLElement).dataset.k as Art)}>
            {(Object.keys(ART_TEXT) as Art[]).map((a) => <Option key={a} data-k={a} selected={f.art === a}>{ART_TEXT[a]}</Option>)}
          </Select>
        </FieldBox>
        <TextField label="Bezeichnung" required value={f.bezeichnung} onChange={set('bezeichnung')} placeholder="z. B. Bande Platz 2, 3 m" />
        <FieldBox label="Betrag je Jahr (€)">
          <Input style={{ width: '100%' }} value={f.betrag} placeholder="0,00" data-kein-autofill onInput={(e) => set('betrag')(e.target.value)} />
          {f.art === 'SACHLEISTUNG' && hilfe('Bei einer Sachleistung ohne Rechnung den Betrag leer lassen – dann erscheint keine Abrechnung.')}
        </FieldBox>
        <FieldBox label="Abrechnungsmonat" required>
          <Select style={{ width: '100%' }} onChange={(e) => set('abrechnungsmonat')(Number((e.detail.selectedOption as HTMLElement).dataset.k))}>
            {MONATE.map((m, i) => <Option key={m} data-k={i + 1} selected={f.abrechnungsmonat === i + 1}>{m}</Option>)}
          </Select>
          {hilfe('In diesem Monat ist die Jahresrechnung fällig.')}
        </FieldBox>
        <FieldBox label="Beginn" required>
          <DatePicker style={{ width: '100%' }} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.beginn} onChange={(e) => set('beginn')(e.detail.value)} />
        </FieldBox>
        <FieldBox label="Ende (letzter Tag)">
          <DatePicker style={{ width: '100%' }} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.ende} onChange={(e) => set('ende')(e.detail.value)} />
          {hilfe('Leer = unbefristet.')}
        </FieldBox>
        <FieldBox label="Automatische Verlängerung (Monate)">
          <Input style={{ width: '100%' }} type="Number" value={f.verlaengerung_monate} data-kein-autofill onInput={(e) => set('verlaengerung_monate')(e.target.value)} />
          {hilfe('0 = der Vertrag endet am Ende. Sonst verlängert er sich jeweils um so viele Monate, wenn nicht rechtzeitig gekündigt wird.')}
        </FieldBox>
        <FieldBox label="Kündigungsfrist (Monate)">
          <Input style={{ width: '100%' }} type="Number" value={f.kuendigungsfrist_monate} data-kein-autofill onInput={(e) => set('kuendigungsfrist_monate')(e.target.value)} />
          {hilfe('Spätester Kündigungstermin = Ende minus Frist.')}
        </FieldBox>
        <FieldBox label="Status" required>
          <Select style={{ width: '100%' }} onChange={(e) => set('status')((e.detail.selectedOption as HTMLElement).dataset.k as Status)}>
            {(Object.keys(STATUS_TEXT) as Status[]).map((s) => <Option key={s} data-k={s} selected={f.status === s}>{STATUS_TEXT[s]}</Option>)}
          </Select>
          {f.status !== 'AKTIV' && hilfe('Gekündigte und beendete Verträge verlängern sich nicht – bitte das Ende angeben.')}
        </FieldBox>
        <TextField label="Notiz" wide multiline value={f.notiz} onChange={set('notiz')} />
      </FormGrid>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Merkliste der Abrechnung
function MerkDialog({ sponsor, vertrag, jahr, onClose, onFertig }: { sponsor: Sponsor; vertrag: Vertrag; jahr: number; onClose: () => void; onFertig: (text?: string) => void }) {
  const [f, setF] = useState({ abgerechnet_am: vertrag.abrechnung.abgerechnet_am ?? '', bezahlt_am: vertrag.abrechnung.bezahlt_am ?? '', notiz: vertrag.abrechnung.notiz });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heute = new Date().toLocaleDateString('sv-SE');

  async function sichern() {
    setBusy(true); setError(null);
    try {
      const r = await api.put<{ text: string }>(`${SPO}/vertraege/${vertrag.id}/abrechnung/${jahr}`, { abgerechnet_am: f.abgerechnet_am || null, bezahlt_am: f.bezahlt_am || null, notiz: f.notiz });
      onFertig(r.text);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const feld = (k: 'abgerechnet_am' | 'bezahlt_am', label: string) => (
    <FieldBox label={label}>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <DatePicker style={{ flex: '1 1 10rem' }} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.detail.value }))} />
        <Button onClick={() => setF((x) => ({ ...x, [k]: heute }))}>Heute</Button>
        <Button design="Transparent" icon="decline" tooltip="Vermerk entfernen" accessibleName="Vermerk entfernen" disabled={!f[k]} onClick={() => setF((x) => ({ ...x, [k]: '' }))} />
      </div>
    </FieldBox>
  );

  return (
    <Dialog open headerText={`Merkliste Abrechnung ${jahr}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="save" loading={busy} onClick={sichern}>Sichern</Button>
              <Button onClick={onClose}>Abbrechen</Button>
              <ChangeHistoryButton objectType="SPO_ABRECHNUNG" objectKey={`${vertrag.id}/${jahr}`} />
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
        {sponsor.name} · {vertrag.bezeichnung} · {eur(vertrag.betrag)} je Jahr, fällig im {MONATE[vertrag.abrechnungsmonat - 1]}
      </Text>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Reine Merkliste: Das Portal stellt hier keine Rechnung, legt keine Sollstellung an und bucht nichts in FI.
      </MessageStrip>
      <FormGrid columns={1}>
        {feld('abgerechnet_am', 'Abgerechnet am')}
        {feld('bezahlt_am', 'Bezahlt am')}
        <TextField label="Vermerk (z. B. Rechnungsnummer)" value={f.notiz} onChange={(v) => setF((x) => ({ ...x, notiz: v }))} />
      </FormGrid>
    </Dialog>
  );
}
