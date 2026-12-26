import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Link, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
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
import { RG_STATE, RG_STATUS, TCO, dat, eur } from '../util';
import { zahlLesen } from '@core/zahlen';
import { DIALOG_BREITE } from '@core/geraet';
import './sponsoren.css';

/**
 * Finanzen → Sponsoren: Sponsoren mit ihren Verträgen (Bandenwerbung, Trikot, Anzeige, Sachleistung, Sonstiges).
 * Je Sponsor ein Abschnitt mit seinen Verträgen und der Jahressumme; Filter für aktive, auslaufende, bald zu kündigende
 * und abzurechnende Verträge; Summen je Jahr; CSV. Abrechnungsplan je Vertrag (jährlich fest, Betrag je Jahr, einmalig) und
 * Abwicklung (Rechnung oder Spende). „Rechnungen erstellen“ legt je Sponsor eine Hallenrechnung an (Issue 645); bei Spenden
 * bleibt es beim Vermerk von Hand. Laufzeit, Fristen und Beträge rechnet der Server (sponsoren/regeln.ts).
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
type Plan = 'JAEHRLICH' | 'VARIABEL' | 'EINMALIG';
type Abwicklung = 'RECHNUNG' | 'SPENDE';
const PLAN_TEXT: Record<Plan, string> = { JAEHRLICH: 'jährlich, fester Betrag', VARIABEL: 'jährlich, Betrag je Jahr', EINMALIG: 'einmalig im ersten Jahr (Gesamtbetrag)' };
const ABW_TEXT: Record<Abwicklung, string> = { RECHNUNG: 'Rechnung (Sponsoring mit Gegenleistung)', SPENDE: 'Spende ohne Gegenleistung (Zuwendungsbestätigung)' };
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

interface Laufzeit { ende: string | null; verlaengerungen: number; kuendigenBis: string | null; tageBisEnde: number | null; tageBisKuendigung: number | null; endet: boolean; abgelaufen: boolean }
interface Vertrag {
  id: number; sponsor_id: number; art: Art; bezeichnung: string; betrag: number; beginn: string; ende: string | null;
  verlaengerung_monate: number; kuendigungsfrist_monate: number; abrechnungsmonat: number; status: Status; notiz: string;
  abrechnungsart: Plan; abwicklung: Abwicklung; jahresbetraege: Record<string, number>;
  laufzeit: Laufzeit; laeuft: boolean; laeuftAus: boolean; kuendigungNaht: boolean; abrechnungFaellig: boolean; abrechnungDiesenMonat: boolean;
  jahresbetrag: number;
  abrechnung: { stand: AbrStand; abgerechnet_am: string | null; bezahlt_am: string | null; notiz: string; rechnung: { rgnr: string; status: string } | null };
}
interface Sponsor {
  id: number; name: string; ansprechpartner: string; strasse: string; plz: string; ort: string; telefon: string; email: string; notiz: string; aktiv: boolean;
  adrnr: string | null; adresse: string | null; vertraege: Vertrag[]; jahressumme: number;
  /** Vereinshomepage (#640) */
  homepage: boolean; homepage_link: string | null; hat_logo: boolean; logo_stand: string | null;
}
interface JahrSumme { jahr: number; soll: number; abgerechnet: number; bezahlt: number; vertraege: number }
interface Daten { jahr: number; stichtag: string; sponsoren: Sponsor[]; summen: JahrSumme[]; pflege: boolean; abrechnen: boolean; halle: boolean }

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
        <div className="portal-muted portal-small spo-zeile">
          <div>verlängert sich um {v.verlaengerung_monate} Mon.{l.verlaengerungen > 0 ? ` (${l.verlaengerungen}× seit ${dat(v.ende)})` : ''}</div>
          <div>kündbar bis {dat(l.kuendigenBis)}</div>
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

function AbrechnungZelle({ v, sponsor, halle }: { v: Vertrag; sponsor: string; halle: boolean }) {
  const a = v.abrechnung;
  const navigate = useNavigate();
  if (a.stand === 'KEINE') return <span className="portal-muted">–</span>;
  const spende = v.abwicklung === 'SPENDE';
  const text = spende && (a.stand === 'FAELLIG' || a.stand === 'OFFEN') ? (a.stand === 'FAELLIG' ? 'Spende erwartet' : 'Spende noch nicht fällig')
    : spende && a.stand === 'ABGERECHNET' ? 'angefragt' : ABR_TEXT[a.stand];
  // mit Rechnung: deren Status (in Bearbeitung, versendet, bezahlt …) sagt mehr als „abgerechnet“
  if (a.rechnung) {
    const rg = a.rechnung;
    return (
      <div className="spo-zeile">
        <div><ObjectStatus state={RG_STATE[rg.status] ?? 'None'}>{RG_STATUS[rg.status] ?? 'Rechnung'}</ObjectStatus></div>
        <div className="portal-small">
          Rechnung{' '}{halle
            ? <Link onClick={() => navigate(`/tco/halle?kunde=${encodeURIComponent(sponsor.trim().replace(/\s+/g, ' ').toUpperCase())}&rgnr=${rg.rgnr}`)}>{rg.rgnr}</Link>
            : rg.rgnr}
          {a.abgerechnet_am && <span className="portal-muted"> vom {dat(a.abgerechnet_am)}</span>}
        </div>
      </div>
    );
  }
  return (
    <div className="spo-zeile">
      <div><ObjectStatus state={ABR_STATE[a.stand]}>{text}{a.stand === 'FAELLIG' || a.stand === 'OFFEN' ? ` (${MONATE[v.abrechnungsmonat - 1]})` : ''}</ObjectStatus></div>
      {(a.abgerechnet_am || a.bezahlt_am || a.notiz) && (
        <div className="portal-muted portal-small">
          {[a.abgerechnet_am && `${spende ? 'angefragt' : 'abgerechnet'} ${dat(a.abgerechnet_am)}`, a.bezahlt_am && `bezahlt ${dat(a.bezahlt_am)}`, a.notiz].filter(Boolean).join(' · ')}
        </div>
      )}
    </div>
  );
}

/** Betrag mit Abrechnungsplan und Abwicklung */
function BetragZelle({ v, jahr }: { v: Vertrag; jahr: number }) {
  return (
    <div style={{ textAlign: 'end' }}>
      <div>{eur(v.abrechnungsart === 'VARIABEL' ? v.jahresbetrag || v.betrag : v.betrag)}</div>
      <div className="portal-muted portal-small">
        {v.abrechnungsart === 'EINMALIG' ? 'einmalig' : v.abrechnungsart === 'VARIABEL' ? `je Jahr, variabel (${jahr})` : 'je Jahr'}
        {v.abwicklung === 'SPENDE' ? ' · Spende' : ''}
      </div>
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
  const [rgDlg, setRgDlg] = useState(false);
  const [frage, setFrage] = useState<Frage | null>(null);
  const filter: FilterKey = FILTER.find((f) => f.key === params.get('filter'))?.key ?? 'alle';
  /** „?id=“ aus der Startseiten-Suche (Issue 654): nur dieser Sponsor, mit allen Verträgen, auch wenn nicht aktiv */
  const nurId = Number(params.get('id')) || null;
  const alleZeigen = () => setParams((p) => { p.delete('id'); return p; }, { replace: true });

  const laden = useCallback(() => api.get<Daten>(`${SPO}?jahr=${jahr}`).then((x) => { setD(x); setError(null); }).catch((e) => setError((e as Error).message)), [jahr]);
  useEffect(() => { laden(); }, [laden]);

  const fertig = (text?: string) => { if (text) toast(text); setSponsorDlg(null); setVertragDlg(null); setMerkDlg(null); setRgDlg(false); laden(); };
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
    if (nurId) return (d?.sponsoren ?? []).filter((s) => s.id === nurId);
    return (d?.sponsoren ?? [])
      .filter((s) => inaktive || s.aktiv)
      .map((s) => ({ ...s, vertraege: s.vertraege.filter((v) => passt(v, filter)) }))
      .filter((s) => (filter === 'alle' || s.vertraege.length > 0)
        && (!q || [s.name, s.ansprechpartner, s.ort, ...s.vertraege.map((v) => v.bezeichnung)].some((t) => t.toLowerCase().includes(q))));
  }, [d, suche, inaktive, filter, nurId]);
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
    { Header: 'Betrag', accessor: 'betrag', width: 150, hAlign: 'End', Cell: ({ row }: Cell) => <BetragZelle v={row.original as Vertrag} jahr={dj} /> },
    { Header: 'Laufzeit', id: 'laufzeit', minWidth: 230, Cell: ({ row }: Cell) => <LaufzeitZelle v={row.original as Vertrag} /> },
    { Header: 'Status', accessor: 'status', minWidth: 170, Cell: ({ row }: Cell) => <StatusZelle v={row.original as Vertrag} /> },
    { Header: `Abrechnung ${dj}`, id: 'abrechnung', minWidth: 200, Cell: ({ row }: Cell) => <AbrechnungZelle v={row.original as Vertrag} sponsor={s.name} halle={!!d?.halle} /> },
    ...(d?.pflege ? [{
      id: 'aktionen', width: iconSpalte(4), disableSortBy: true, disableResizing: true,
      Cell: ({ row }: Cell) => {
        const v = row.original as Vertrag;
        return (
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'nowrap' }}>
            <IconAktionen items={[
              { icon: 'edit', text: 'Vertrag ändern', onClick: () => setVertragDlg({ sponsor: s, vertrag: v }) },
              { icon: 'money-bills', text: `Abrechnung ${dj} von Hand vermerken: abgerechnet am / bezahlt am`, onClick: () => setMerkDlg({ sponsor: s, vertrag: v }) },
              { icon: 'delete', text: 'Vertrag löschen', onClick: () => setFrage({ titel: 'Vertrag löschen', text: `„${v.bezeichnung}“ von ${s.name} samt Merkliste löschen? Für einen ausgelaufenen Vertrag bitte stattdessen den Status „beendet“ setzen.`, url: `${SPO}/vertraege/${v.id}` }) },
            ]} />
            <ChangeHistoryButton objectType="SPO_VERTRAG" objectKey={String(v.id)} kompakt />
          </div>
        );
      },
    } as AnalyticalTableColumnDefinition] : []),
  ];

  return (
    <AppPage
      title="Sponsoren"
      subtitle="Bandenwerbung und Sponsorenverträge mit Laufzeit, Kündigungstermin und Abrechnung"
      actions={<>
        {d?.pflege && <Button design="Emphasized" icon="add" onClick={() => setSponsorDlg('neu')}>Sponsor anlegen</Button>}
        {d?.abrechnen && <Button icon="sales-order" onClick={() => setRgDlg(true)}>Rechnungen erstellen</Button>}
        <Button icon="download" onClick={csv}>CSV</Button>
      </>}
      header={
        <Filters>
          <Filter label="Suche" width="14rem">
            <Input value={suche} placeholder="Sponsor, Ort, Vertrag" showClearIcon onInput={(e) => { setSuche(e.target.value); if (nurId) alleZeigen(); }} style={{ width: '100%' }} />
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
      {d && nurId && (
        <MessageStrip design={liste.length ? 'Information' : 'Critical'} hideCloseButton style={{ marginBottom: '0.75rem' }}>
          {liste.length ? `Angezeigt wird nur „${liste[0].name}“.` : 'Diesen Sponsor gibt es nicht mehr.'}{' '}
          <Link onClick={alleZeigen}>Alle Sponsoren zeigen</Link>
        </MessageStrip>
      )}
      {d && (
        <>
          {!nurId && <>
          <Section title="Sponsoringeinnahmen je Jahr" flush>
            <ResponsiveTable columns={summenSpalten} data={d.summen} hervorheben={(r) => r.jahr === jahr} noDataText="Keine Verträge" />
          </Section>
          <Text className="portal-muted portal-small" style={{ display: 'block', margin: '0.25rem 0 1rem' }}>
            „Laut Vertrag“ zählt jeden Vertrag, der im Abrechnungsmonat des Jahres läuft; Verträge mit automatischer Verlängerung zählen weiter, bis sie gekündigt sind.
            „Abgerechnet“ und „bezahlt“ kommen aus der Rechnung (Rechnungen verwalten) oder aus dem Vermerk von Hand; Spenden bekommen keine Rechnung.
          </Text>
          </>}

          {!liste.length && !nurId && (
            <Section title="Sponsoren">
              <Empty>{d.sponsoren.length ? 'Kein Sponsor passt zu den Filtern.' : 'Noch keine Sponsoren erfasst.'}</Empty>
            </Section>
          )}
          {liste.length > 0 && !nurId && <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>{liste.length} Sponsor{liste.length === 1 ? '' : 'en'} · {anzahlVertraege === 1 ? '1 Vertrag' : `${anzahlVertraege} Verträge`}</Text>}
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
                <ResponsiveTable columns={vertragSpalten(s)} data={s.vertraege} rowHeight={60} visibleRows={Math.max(s.vertraege.length, 1)} noDataText={filter === 'alle' || nurId ? 'Noch kein Vertrag.' : 'Kein Vertrag passt zum Filter.'} />
              </div>
            </Section>
          ))}
        </>
      )}

      {sponsorDlg && <SponsorDialog sponsor={sponsorDlg === 'neu' ? null : sponsorDlg} onClose={() => setSponsorDlg(null)} onFertig={fertig} />}
      {vertragDlg && <VertragDialog sponsor={vertragDlg.sponsor} vertrag={vertragDlg.vertrag} onClose={() => setVertragDlg(null)} onFertig={fertig} />}
      {rgDlg && d && <RechnungDialog jahr={d.jahr} halle={d.halle} onClose={() => setRgDlg(false)} onFertig={fertig} />}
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
  // Vereinshomepage (#640): eigener Aufruf, das Logo wird sofort gesichert
  const [hp, setHp] = useState({ homepage: sponsor?.homepage ?? false, link: sponsor?.homepage_link ?? '' });
  const [logo, setLogo] = useState<{ da: boolean; stand: string }>({ da: !!sponsor?.hat_logo, stand: sponsor?.logo_stand ?? '' });
  const datei = useRef<HTMLInputElement>(null);
  const [adressen, setAdressen] = useState<{ adrnr: string; name: string; ort: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  // Verknüpfung mit einem Mitglied: Die Liste kommt nur, wenn der Benutzer den Mitgliederstamm sehen darf
  useEffect(() => { api.get<{ adressen: typeof adressen }>(`${SPO}/adressen`).then((r) => setAdressen(r.adressen)).catch(() => setAdressen([])); }, []);

  async function sichern() {
    setBusy(true); setError(null);
    try {
      const r: { id?: number; text: string } = sponsor ? await api.put<{ text: string }>(`${SPO}/${sponsor.id}`, f) : await api.post<{ id: number; text: string }>(SPO, f);
      const id = sponsor?.id ?? r.id;
      if (hp.homepage !== (sponsor?.homepage ?? false) || hp.link.trim() !== (sponsor?.homepage_link ?? '')) {
        await api.put(`${SPO}/${id}/homepage`, { homepage: hp.homepage, link: hp.link.trim() || null });
      }
      onFertig(r.text);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function logoHochladen(files: FileList | null) {
    const file = files?.[0];
    if (!file || !sponsor) return;
    if (file.size > 1024 * 1024) { setError('Das Logo ist zu groß (höchstens 1 MB).'); return; }
    setBusy(true); setError(null);
    try {
      const data = await new Promise<string>((ok, nein) => { const l = new FileReader(); l.onload = () => ok(String(l.result)); l.onerror = () => nein(new Error('Die Datei lässt sich nicht lesen.')); l.readAsDataURL(file); });
      await api.put(`${SPO}/${sponsor.id}/logo`, { data });
      setLogo({ da: true, stand: String(Date.now()) });
      toast('Logo gesichert');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); if (datei.current) datei.current.value = ''; }
  }
  async function logoEntfernen() {
    if (!sponsor) return;
    setBusy(true); setError(null);
    try { await api.del(`${SPO}/${sponsor.id}/logo`); setLogo({ da: false, stand: '' }); toast('Logo entfernt'); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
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
        <CheckField label="Auf der Vereinshomepage zeigen" checked={hp.homepage} onChange={(v) => setHp((x) => ({ ...x, homepage: v }))} />
        <TextField label="Internetadresse des Sponsors (Link am Logo)" value={hp.link} onChange={(v) => setHp((x) => ({ ...x, link: v }))} />
        <FieldBox label="Logo für die Homepage (PNG, JPG oder WebP, höchstens 1 MB)" wide>
          {sponsor ? (
            <div className="portal-spo__logo">
              {logo.da && <img src={`${SPO}/${sponsor.id}/logo?v=${logo.stand}`} alt={`Logo ${sponsor.name}`} />}
              <Button icon="upload" disabled={busy} onClick={() => datei.current?.click()}>{logo.da ? 'Logo ersetzen' : 'Logo hochladen'}</Button>
              {logo.da && <Button icon="delete" design="Transparent" disabled={busy} onClick={logoEntfernen}>Entfernen</Button>}
              <input ref={datei} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => logoHochladen(e.target.files)} />
            </div>
          ) : <Text className="portal-muted">Das Logo lässt sich hochladen, sobald der Sponsor angelegt ist.</Text>}
        </FieldBox>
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
    abrechnungsart: vertrag?.abrechnungsart ?? 'JAEHRLICH' as Plan, abwicklung: vertrag?.abwicklung ?? 'RECHNUNG' as Abwicklung,
    jahresbetraege: Object.fromEntries(Object.entries(vertrag?.jahresbetraege ?? {}).map(([j, b]) => [j, zahlText(b)])) as Record<string, string>,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const betrag = f.betrag.trim() ? zahlAusText(f.betrag) : 0;
  const hilfe = (t: string) => <Text className="portal-muted portal-small">{t}</Text>;

  async function sichern() {
    if (!Number.isFinite(betrag) || betrag < 0) { setError('Bitte den Betrag als Zahl angeben, z. B. 250,00.'); return; }
    setBusy(true); setError(null);
    const jb = f.abrechnungsart === 'VARIABEL'
      ? Object.entries(f.jahresbetraege).filter(([, t]) => t.trim()).map(([j, t]) => ({ jahr: Number(j), betrag: zahlAusText(t) }))
      : [];
    if (jb.some((x) => !Number.isFinite(x.betrag) || x.betrag < 0)) { setError('Bitte die Beträge je Jahr als Zahl angeben, z. B. 250,00.'); return; }
    const body = {
      ...f, betrag, ende: f.ende || null, verlaengerung_monate: Number(f.verlaengerung_monate || 0), kuendigungsfrist_monate: Number(f.kuendigungsfrist_monate || 0),
      jahresbetraege: jb,
    };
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
        <FieldBox label="Abrechnung" required>
          <Select style={{ width: '100%' }} onChange={(e) => set('abrechnungsart')((e.detail.selectedOption as HTMLElement).dataset.k as Plan)}>
            {(Object.keys(PLAN_TEXT) as Plan[]).map((a) => <Option key={a} data-k={a} selected={f.abrechnungsart === a}>{PLAN_TEXT[a]}</Option>)}
          </Select>
          {f.abrechnungsart === 'EINMALIG' && hilfe('Der Gesamtbetrag wird einmal im Jahr des Beginns abgerechnet – nur bei befristeten Verträgen ohne Verlängerung.')}
        </FieldBox>
        <FieldBox label="Abwicklung" required>
          <Select style={{ width: '100%' }} onChange={(e) => set('abwicklung')((e.detail.selectedOption as HTMLElement).dataset.k as Abwicklung)}>
            {(Object.keys(ABW_TEXT) as Abwicklung[]).map((a) => <Option key={a} data-k={a} selected={f.abwicklung === a}>{ABW_TEXT[a]}</Option>)}
          </Select>
          {hilfe(f.abwicklung === 'SPENDE'
            ? 'Keine Rechnung: Die Zahlung kommt auf das Spendenkonto, die Bestätigung entsteht in den Zuwendungsbestätigungen. Nur ohne Gegenleistung (keine Werbung)!'
            : 'Werbung gegen Geld (Bande, Logo, Anzeige) ist Sponsoring – dafür gibt es eine Rechnung, keine Spendenquittung.')}
        </FieldBox>
        <FieldBox label={f.abrechnungsart === 'EINMALIG' ? 'Gesamtbetrag (€)' : f.abrechnungsart === 'VARIABEL' ? 'Betrag je Jahr, Vorgabe (€)' : 'Betrag je Jahr (€)'}>
          <Input style={{ width: '100%' }} value={f.betrag} placeholder="0,00" data-kein-autofill onInput={(e) => set('betrag')(e.target.value)} />
          {f.abrechnungsart === 'VARIABEL' && hilfe('Gilt für jedes Jahr ohne eigenen Betrag (unten).')}
          {f.art === 'SACHLEISTUNG' && hilfe('Bei einer Sachleistung ohne Rechnung den Betrag leer lassen – dann erscheint keine Abrechnung.')}
        </FieldBox>
        <FieldBox label="Abrechnungsmonat" required>
          <Select style={{ width: '100%' }} onChange={(e) => set('abrechnungsmonat')(Number((e.detail.selectedOption as HTMLElement).dataset.k))}>
            {MONATE.map((m, i) => <Option key={m} data-k={i + 1} selected={f.abrechnungsmonat === i + 1}>{m}</Option>)}
          </Select>
          {hilfe(f.abrechnungsart === 'EINMALIG' ? 'Ab diesem Monat (frühestens ab Beginn) ist die Rechnung fällig.' : 'In diesem Monat ist die Jahresrechnung fällig.')}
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
        {f.abrechnungsart === 'VARIABEL' && (
          <FieldBox label="Beträge je Jahr (€)" wide>
            <div className="spo-jahre">
              {jahreFuer(f.beginn, f.ende).map((j) => (
                <label key={j} className="spo-jahre__feld">
                  <span className="portal-small">{j}</span>
                  <Input value={f.jahresbetraege[j] ?? ''} placeholder={f.betrag || '0,00'} data-kein-autofill accessibleName={`Betrag ${j}`}
                         onInput={(e) => setF((x) => ({ ...x, jahresbetraege: { ...x.jahresbetraege, [j]: e.target.value } }))} style={{ width: '100%' }} />
                </label>
              ))}
            </div>
            {hilfe('Leer = Vorgabe oben. Abgerechnet wird nur in Jahren, in denen der Vertrag im Abrechnungsmonat läuft.')}
          </FieldBox>
        )}
        <TextField label="Notiz" wide multiline value={f.notiz} onChange={set('notiz')} />
      </FormGrid>
    </Dialog>
  );
}

/** Jahre für die Eingabe der Beträge: vom Beginn bis zum Ende, unbefristet bis 4 Jahre nach heute (höchstens 10) */
function jahreFuer(beginn: string, ende: string): number[] {
  const von = Number((beginn || '').slice(0, 4)) || new Date().getFullYear();
  const bis = ende ? Number(ende.slice(0, 4)) : Math.max(von, new Date().getFullYear()) + 4;
  const out: number[] = [];
  for (let j = von; j <= bis && out.length < 10; j++) out.push(j);
  return out;
}

// ---------------------------------------------------------------- Rechnungen erstellen
interface VorschlagVertrag { id: number; bezeichnung: string; betrag: number; stand: AbrStand; text: string }
interface VorschlagSponsor { id: number; name: string; anschrift: string; email: string; hinweis: string | null; vertraege: VorschlagVertrag[]; summe: number }
interface RgErgebnis { sponsor: string; rgnr: string; betrag: number; positionen: number }

function RechnungDialog({ jahr, halle, onClose, onFertig }: { jahr: number; halle: boolean; onClose: () => void; onFertig: (text?: string) => void }) {
  const navigate = useNavigate();
  const [liste, setListe] = useState<VorschlagSponsor[] | null>(null);
  const [konto, setKonto] = useState<{ konto: string | null; fehler: string | null }>({ konto: null, fehler: null });
  const [wahl, setWahl] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ergebnis, setErgebnis] = useState<{ text: string; rechnungen: RgErgebnis[] } | null>(null);
  useEffect(() => {
    api.get<{ sponsoren: VorschlagSponsor[]; konto: string | null; kontoFehler: string | null }>(`${SPO}/rechnungen?jahr=${jahr}`)
      .then((r) => { setListe(r.sponsoren); setKonto({ konto: r.konto, fehler: r.kontoFehler }); setWahl(new Set(r.sponsoren.flatMap((s) => s.vertraege.filter((v) => v.stand === 'FAELLIG').map((v) => v.id)))); })
      .catch((e) => setError((e as Error).message));
  }, [jahr]);
  const alle = liste?.flatMap((s) => s.vertraege) ?? [];
  const gewaehlt = alle.filter((v) => wahl.has(v.id));
  const anzahlRg = (liste ?? []).filter((s) => s.vertraege.some((v) => wahl.has(v.id))).length;
  const umschalten = (ids: number[], an: boolean) => setWahl((w) => { const n = new Set(w); ids.forEach((i) => (an ? n.add(i) : n.delete(i))); return n; });

  async function erstellen() {
    setBusy(true); setError(null);
    try { setErgebnis(await api.post<{ text: string; rechnungen: RgErgebnis[] }>(`${SPO}/rechnungen`, { jahr, vertraege: [...wahl] })); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <Dialog open headerText={`Rechnungen erstellen – Sponsoring ${jahr}`} onClose={() => (ergebnis ? onFertig(ergebnis.text) : onClose())} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={ergebnis ? <>
              {halle && <Button design="Emphasized" icon="sales-order" onClick={() => navigate('/tco/halle')}>Zu „Rechnungen verwalten“</Button>}
              <Button onClick={() => onFertig(ergebnis.text)}>Schließen</Button>
            </> : <>
              <Button design="Emphasized" icon="sales-order" loading={busy} disabled={!gewaehlt.length || !!konto.fehler} onClick={erstellen}>
                {anzahlRg === 1 ? '1 Rechnung erstellen' : `${anzahlRg} Rechnungen erstellen`}
              </Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {!liste && !error && <BusyIndicator active delay={200} style={{ width: '100%' }} />}
      {ergebnis && (
        <>
          <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.75rem' }}>{ergebnis.text}</MessageStrip>
          <div className="spo-rg">
            {ergebnis.rechnungen.map((r) => (
              <div key={r.rgnr} className="spo-rg__zeile"><span>{r.rgnr} · {r.sponsor}</span><span>{eur(r.betrag)}</span></div>
            ))}
          </div>
          <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.75rem' }}>
            Die Rechnungen stehen „In Bearbeitung“ in der App „Rechnungen verwalten“ – dort drucken und versenden (auch per Sammelversand). Der Zahlungseingang wird wie bei jeder Hallenrechnung gebucht.
          </Text>
        </>
      )}
      {liste && !ergebnis && (
        <>
          {konto.fehler && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>{konto.fehler}</MessageStrip>}
          {!liste.length && <Empty>Für {jahr} ist kein Vertrag mehr abzurechnen.</Empty>}
          {liste.length > 0 && (
            <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.75rem' }}>
              Je Sponsor entsteht eine neue Rechnung (normale Rechnungsnummer) mit einer Position je Vertrag. Vorgewählt sind die fälligen Verträge; noch nicht fällige lassen sich früher abrechnen.
              Spenden fehlen hier bewusst – dafür gibt es keine Rechnung.{konto.konto ? ` Erlöskonto ${konto.konto}.` : ''}
            </Text>
          )}
          {liste.map((s) => {
            const ids = s.vertraege.map((v) => v.id);
            const alleAn = ids.every((i) => wahl.has(i));
            return (
              <div key={s.id} className="spo-rg">
                <div className="spo-rg__kopf">
                  <CheckBox text={s.name} checked={alleAn} onChange={(e) => umschalten(ids, e.target.checked)} />
                  <span className="portal-muted portal-small">{[s.anschrift, s.email].filter(Boolean).join(' · ')}</span>
                </div>
                {s.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ margin: '0.25rem 0' }}>{s.hinweis}</MessageStrip>}
                {s.vertraege.map((v) => (
                  <div key={v.id} className="spo-rg__zeile">
                    <CheckBox text={v.text} checked={wahl.has(v.id)} onChange={(e) => umschalten([v.id], e.target.checked)} />
                    <span>
                      {v.stand === 'OFFEN' && <ObjectStatus state="None" style={{ marginInlineEnd: '0.5rem' }}>noch nicht fällig</ObjectStatus>}
                      {eur(v.betrag)}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
          {gewaehlt.length > 0 && (
            <div className="spo-rg__summe"><span>{gewaehlt.length === 1 ? '1 Vertrag' : `${gewaehlt.length} Verträge`}</span><strong>{eur(gewaehlt.reduce((n, v) => n + v.betrag, 0))}</strong></div>
          )}
        </>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Abrechnung von Hand vermerken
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
    <Dialog open headerText={`Abrechnung ${jahr} von Hand vermerken`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="save" loading={busy} onClick={sichern}>Sichern</Button>
              <Button onClick={onClose}>Abbrechen</Button>
              <ChangeHistoryButton objectType="SPO_ABRECHNUNG" objectKey={`${vertrag.id}/${jahr}`} />
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
        {sponsor.name} · {vertrag.bezeichnung} · {eur(vertrag.jahresbetrag || vertrag.betrag)}{vertrag.abrechnungsart === 'EINMALIG' ? ' einmalig' : ' je Jahr'}, fällig im {MONATE[vertrag.abrechnungsmonat - 1]}
      </Text>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        {vertrag.abrechnung.rechnung
          ? `Zu ${jahr} gibt es die Rechnung ${vertrag.abrechnung.rechnung.rgnr} – „abgerechnet“ und „bezahlt“ kommen von dort. Ein Vermerk hier geht vor.`
          : vertrag.abwicklung === 'SPENDE'
            ? 'Spende: keine Rechnung. Den Zahlungseingang hier vermerken; die Bestätigung kommt aus den Zuwendungsbestätigungen.'
            : 'Nur für Rechnungen außerhalb des Portals – sonst „Rechnungen erstellen“. Ein Vermerk legt keine Rechnung an und bucht nichts.'}
      </MessageStrip>
      <FormGrid columns={1}>
        {feld('abgerechnet_am', 'Abgerechnet am')}
        {feld('bezahlt_am', 'Bezahlt am')}
        <TextField label="Vermerk (z. B. Rechnungsnummer)" value={f.notiz} onChange={(v) => setF((x) => ({ ...x, notiz: v }))} />
      </FormGrid>
    </Dialog>
  );
}
