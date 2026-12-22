import { useEffect, useMemo, useState } from 'react';
import {
  Button, ComboBox, ComboBoxItem, DatePicker, Dialog, FlexBox, Input, Label, MessageStrip, ObjectStatus,
  Option, ProgressIndicator, Select, SegmentedButton, SegmentedButtonItem, Text, Title, Toolbar, ToolbarSpacer,
} from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { SperrHinweis, useSperre } from '@core/sperre';
import { TCO, dat, eur } from '../util';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { zahlLesen } from '@core/zahlen';

const J = `${TCO}/jt`;

interface Entgelt { adrnr: string; trainer: string; valid_from: string | null; valid_to: string; betrag: number; status: 'OLD' | 'CUR' | 'FUT'; status_txt: string; aktiv: boolean }
interface Trainer {
  adrnr: string; name: string; steuernummer: string; satz: number | null; verguetungsart: string | null; benutzer_id: string | null; benutzer: string | null;
  ust_id: string | null; ust_satz: number | null; gutschrift_vereinbart_am: string | null;
  erklaerung: { jahr: number; am: string; weg: 'SELBST' | 'PAPIER' } | null;
}
/** Umsatzsteuer auf der Gutschrift: Kleinunternehmer (§ 19 UStG) oder Regelsteuersatz */
const UST = [['0', 'Kleinunternehmer – keine USt'], ['7', '7 %'], ['19', '19 %']] as const;
const jahrHeute = () => new Date().getFullYear();

/** Vergütungsart je Trainer – Grundlage der Warnung vor der Jahresgrenze im Zahlungslauf */
const VERGUETUNG = [['', '– nicht festgelegt –'], ['UL', 'Übungsleiterpauschale'], ['EA', 'Ehrenamtspauschale'], ['GUTSCHRIFT', 'Gutschrift'], ['RECHNUNG', 'Rechnung']] as const;
/** Stand der Pauschale im laufenden Jahr (bezahlt + offene Zahlungsläufe) */
interface Pauschale { adrnr: string; jahr: number; art: 'UL' | 'EA'; grenze: number; bezahlt: number; geplant: number }
interface Daten { pauschalen?: { jahr: number; warnung_prozent: number; je: Pauschale[] }; entgelte: Entgelt[]; trainer: Trainer[]; mitglieder: { adrnr: string; name: string; trainer: boolean }[]; benutzer: { id: string; name: string; username: string }[] }

const STATE = { OLD: 'None', CUR: 'Positive', FUT: 'Information' } as const;
const FILTER = [['OLD', 'Abgelaufen'], ['CUR', 'Aktuell'], ['FUT', 'Künftig'], ['ALL', 'Alle']] as const;
const isoHeute = () => new Date().toLocaleDateString('sv-SE');

/** Wert, der beim Verlassen des Feldes gespeichert wird */
function Feld({ wert, disabled, width, onSave }: { wert: string; disabled?: boolean; width: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(wert);
  useEffect(() => setV(wert), [wert]);
  return <Input value={v} disabled={disabled} style={{ width }} onInput={(e) => setV(e.target.value)} onChange={() => v !== wert && onSave(v)} />;
}

/**
 * teil = 'entgelte': Stundensätze je Trainer; teil = 'trainer': Trainerliste mit Steuernummer und
 * Portal-Benutzer für „Meine Trainingszeiten“ (eigener Reiter in der Abrechnung Jugendtraining).
 */
export function Entgelte({ onChanged, teil = 'entgelte', aktiv = true }: { onChanged: () => void; teil?: 'entgelte' | 'trainer'; aktiv?: boolean }) {
  const can = useCan();
  // Entgelte/Trainer werden direkt in der Tabelle gepflegt → alle sperren, solange der Reiter offen ist
  const sperre = useSperre('TRAINERENTGELT', '*', can('tco.jt:entgelte') && aktiv, { bezeichnung: teil === 'trainer' ? 'Trainerliste' : 'Trainerentgelte' });
  const edit = can('tco.jt:entgelte') && aktiv && sperre.eigen;
  const [d, setD] = useState<Daten | null>(null);
  const [filter, setFilter] = useState<string>('CUR');
  const [neu, setNeu] = useState({ adrnr: '', ab: isoHeute(), betrag: '' });
  const [neuTrainer, setNeuTrainer] = useState('');
  const [weg, setWeg] = useState<Entgelt | null>(null);
  const [gs, setGs] = useState<{ t: Trainer; ust_id: string; ust_satz: string; vereinbart_am: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const laden = () => api.get<Daten>(`${J}/entgelte`).then((r) => {
    setD(r);
    setNeu((n) => ({ ...n, adrnr: n.adrnr && r.trainer.some((t) => t.adrnr === n.adrnr) ? n.adrnr : r.trainer[0]?.adrnr ?? '' }));
  }).catch((e) => setError(e.message));
  useEffect(() => { laden(); }, []);

  async function aktion(fn: () => Promise<{ text: string }>) {
    setError(null);
    try { toast((await fn()).text, 5000); await laden(); onChanged(); } catch (e) { setError((e as Error).message); }
  }

  const n = useMemo(() => Object.fromEntries(['OLD', 'CUR', 'FUT'].map((k) => [k, d?.entgelte.filter((e) => e.status === k).length ?? 0])), [d]);
  const daten = (d?.entgelte ?? []).filter((e) => filter === 'ALL' || e.status === filter);

  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Trainer', accessor: 'trainer', minWidth: 180 },
    { Header: 'Gültig ab', accessor: 'valid_from', width: 110, Cell: ({ value }: Cell) => (value ? dat(value) : '–') },
    {
      Header: 'Gültig bis', accessor: 'valid_to', width: 170,
      Cell: ({ row }: Cell) => (edit
        ? <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={row.original.valid_to} style={{ width: '10rem' }}
                      onChange={(e) => e.detail.valid && e.detail.value && e.detail.value !== row.original.valid_to && aktion(() => api.put(`${J}/entgelte`, {
                        adrnr: row.original.adrnr, validToAlt: row.original.valid_to, valid_to: e.detail.value, betrag: row.original.betrag,
                      }))} />
        : row.original.valid_to === '9999-12-31' ? 'unbefristet' : dat(row.original.valid_to)),
    },
    {
      Header: '€ je Std.', accessor: 'betrag', width: 120, hAlign: 'End',
      Cell: ({ row }: Cell) => (edit
        ? <Feld wert={String(row.original.betrag).replace('.', ',')} width="6rem"
                onSave={(v) => aktion(() => api.put(`${J}/entgelte`, { adrnr: row.original.adrnr, validToAlt: row.original.valid_to, valid_to: row.original.valid_to, betrag: (zahlLesen(v) ?? 0) }))} />
        : eur(row.original.betrag)),
    },
    { Header: 'Status', accessor: 'status_txt', width: 150, Cell: ({ row }: Cell) => <ObjectStatus state={STATE[row.original.status as 'OLD']}>{row.original.status_txt}</ObjectStatus> },
    { Header: '', id: 'del', width: 60, disableSortBy: true, Cell: ({ row }: Cell) => (edit ? <Button icon="delete" design="Transparent" onClick={() => setWeg(row.original)} /> : null) },
  ];

  const trainerColumns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Trainer', accessor: 'name', minWidth: 180 },
    { Header: 'Aktuelles Entgelt', accessor: 'satz', width: 140, hAlign: 'End', Cell: ({ value }: Cell) => (value === null ? <ObjectStatus state="Critical">keins</ObjectStatus> : `${eur(value)}/Std.`) },
    {
      Header: 'Steuernummer (für den Zeitnachweis)', accessor: 'steuernummer', width: 280,
      Cell: ({ row }: Cell) => (edit
        ? <Feld wert={row.original.steuernummer} width="14rem" onSave={(v) => aktion(() => api.put(`${J}/trainer`, { adrnr: row.original.adrnr, aktiv: true, steuernummer: v }))} />
        : row.original.steuernummer || '–'),
    },
    {
      Header: 'Vergütungsart (Zahlungslauf)', id: 'verguetungsart', width: 230, disableSortBy: true,
      Cell: ({ row }: Cell) => (edit
        ? (
          <Select style={{ width: '13rem' }}
                  onChange={(e) => {
                    const k = (e.detail.selectedOption as HTMLElement).dataset.k ?? '';
                    aktion(() => api.put<{ text: string }>(`${J}/trainer`, { adrnr: row.original.adrnr, aktiv: true, verguetungsart: k }));
                  }}>
            {VERGUETUNG.map(([k, t]) => <Option key={k} data-k={k} selected={(row.original.verguetungsart ?? '') === k}>{t}</Option>)}
          </Select>
        )
        : VERGUETUNG.find(([k]) => k === (row.original.verguetungsart ?? ''))?.[1] ?? '–'),
    },
    {
      Header: `Pauschale ${d?.pauschalen?.jahr ?? jahrHeute()}`, id: 'pauschale', width: 270, disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const p = d?.pauschalen?.je.find((x) => x.adrnr === row.original.adrnr);
        if (!p) return '–';
        const summe = p.bezahlt + p.geplant;
        const proz = Math.round((summe / p.grenze) * 100);
        const state = proz > 100 ? 'Negative' : proz >= (d?.pauschalen?.warnung_prozent ?? 80) ? 'Critical' : 'Positive';
        const tip = `Bezahlt ${eur(p.bezahlt)}${p.geplant ? `, in offenen Zahlungsläufen ${eur(p.geplant)}` : ''} – Grenze ${eur(p.grenze)}`
          + (proz > 100 ? `; ${eur(summe - p.grenze)} darüber sind steuer- und ggf. sozialversicherungspflichtig` : `; frei noch ${eur(p.grenze - summe)}`);
        return (
          <FlexBox alignItems="Center" title={tip} style={{ gap: '0.5rem', width: '100%' }}>
            <ProgressIndicator value={Math.min(proz, 100)} valueState={state} hideValue style={{ width: '4rem', flex: 'none' }} />
            <ObjectStatus state={state === 'Positive' ? 'None' : state}>{`${eur(summe)} von ${eur(p.grenze)}`}</ObjectStatus>
          </FlexBox>
        );
      },
    },
    {
      // Jahreserklärung (UL/EA): Freibetrag nicht anderweitig genutzt · Gutschrift: USt-Daten und Datum der Vereinbarung
      Header: 'Erklärung / Gutschrift', id: 'erklaerung', width: 250, disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const t = row.original as Trainer;
        if (t.verguetungsart === 'UL' || t.verguetungsart === 'EA') {
          if (t.erklaerung) {
            return (
              <FlexBox alignItems="Center" style={{ gap: '0.25rem' }}>
                <ObjectStatus state="Positive" showDefaultIcon>{`${t.erklaerung.jahr}: ${t.erklaerung.weg === 'SELBST' ? 'bestätigt' : 'Papier'} ${dat(t.erklaerung.am)}`}</ObjectStatus>
                {edit && <Button icon="decline" design="Transparent" tooltip="Erklärung entfernen"
                                 onClick={() => aktion(() => api.post(`${J}/trainer/erklaerung`, { adrnr: t.adrnr, jahr: t.erklaerung!.jahr, vorliegend: false }))} />}
              </FlexBox>
            );
          }
          return edit
            ? <Button design="Transparent" icon="document-text" tooltip="Unterschriebene Jahreserklärung liegt auf Papier vor"
                      onClick={() => aktion(() => api.post(`${J}/trainer/erklaerung`, { adrnr: t.adrnr, jahr: jahrHeute(), vorliegend: true }))}>{`Erklärung ${jahrHeute()} liegt vor`}</Button>
            : <ObjectStatus state="Critical">{`Erklärung ${jahrHeute()} fehlt`}</ObjectStatus>;
        }
        if (t.verguetungsart === 'GUTSCHRIFT') {
          const txt = t.gutschrift_vereinbart_am
            ? `Vereinbart ${dat(t.gutschrift_vereinbart_am)} · ${t.ust_satz ? `${t.ust_satz} % USt` : 'Kleinunternehmer'}`
            : 'Vereinbarung fehlt';
          return edit
            ? <Button design="Transparent" icon="edit" onClick={() => setGs({ t, ust_id: t.ust_id ?? '', ust_satz: String(t.ust_satz ?? 0), vereinbart_am: t.gutschrift_vereinbart_am ?? '' })}>{txt}</Button>
            : <ObjectStatus state={t.gutschrift_vereinbart_am ? 'None' : 'Critical'}>{txt}</ObjectStatus>;
        }
        return '–';
      },
    },
    {
      Header: 'Portal-Benutzer (Meine Trainingszeiten)', id: 'benutzer', width: 300, disableSortBy: true,
      Cell: ({ row }: Cell) => (edit
        ? (
          <Select style={{ width: '17rem' }}
                  onChange={(e) => {
                    const id = (e.detail.selectedOption as HTMLElement).dataset.k || null;
                    aktion(() => api.put<{ text: string }>(`${J}/trainer/benutzer`, { adrnr: row.original.adrnr, benutzer_id: id }));
                  }}>
            <Option data-k="" selected={!row.original.benutzer_id}>– kein Benutzer –</Option>
            {(d?.benutzer ?? []).map((u) => (
              <Option key={u.id} data-k={u.id} selected={u.id === row.original.benutzer_id}>{`${u.name} (${u.username})`}</Option>
            ))}
          </Select>
        )
        : row.original.benutzer || '–'),
    },
    {
      Header: '', id: 'aus', width: 210, disableSortBy: true,
      Cell: ({ row }: Cell) => (edit ? <Button icon="decline" design="Transparent" onClick={() => aktion(() => api.put(`${J}/trainer`, { adrnr: row.original.adrnr, aktiv: false }))}>Nicht mehr Trainer</Button> : null),
    },
  ];

  return (
    <>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <SperrHinweis s={sperre} />
      {teil === 'entgelte' && (
        <>
      <Toolbar design="Transparent">
        <Title level="H5">Trainerentgelte (Euro je Stunde)</Title>
        <SegmentedButton onSelectionChange={(e) => setFilter((e.detail.selectedItems[0] as HTMLElement).dataset.f!)} style={{ marginInlineStart: '1rem' }}>
          {FILTER.map(([k, t]) => <SegmentedButtonItem key={k} data-f={k} selected={filter === k}>{`${t} (${k === 'ALL' ? d?.entgelte.length ?? 0 : n[k]})`}</SegmentedButtonItem>)}
        </SegmentedButton>
        <ToolbarSpacer />
      </Toolbar>
      {edit && (
        <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem', margin: '0.25rem 0 0.75rem' }}>
          <Label>Neues Entgelt für</Label>
          <AuswahlBox wert={neu.adrnr} style={{ width: '16rem' }} placeholder="Trainer wählen"
                      eintraege={(d?.trainer ?? []).map((t) => ({ key: t.adrnr, text: t.name, zusatz: t.adrnr }))}
                      onWaehle={(k) => setNeu({ ...neu, adrnr: k ?? '' })} />
          <Label>gültig ab</Label>
          <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={neu.ab} style={{ width: '9.5rem' }} onChange={(e) => setNeu({ ...neu, ab: e.detail.value })} />
          <Input value={neu.betrag} placeholder="€/Std." style={{ width: '6rem', textAlign: 'end' }} onInput={(e) => setNeu({ ...neu, betrag: e.target.value })} />
          <Button icon="add" disabled={!neu.adrnr || !neu.ab || !neu.betrag.trim()}
                  onClick={() => aktion(async () => {
                    const r = await api.post<{ text: string }>(`${J}/entgelte`, { adrnr: neu.adrnr, ab: neu.ab, betrag: (zahlLesen(neu.betrag) ?? 0) });
                    setNeu({ ...neu, betrag: '' });
                    return r;
                  })}>Anlegen</Button>
          <Text style={{ color: 'var(--sapContent_LabelColor)' }}>Der bis dahin gültige Satz wird am Vortag automatisch abgegrenzt.</Text>
        </FlexBox>
      )}
      <ResponsiveTable minRows={1} columns={columns} data={daten} loading={!d} visibleRows={Math.max(daten.length, 1)} noDataText="Keine Entgelte in dieser Auswahl" />

        </>
      )}
      {teil === 'trainer' && (
        <>
      <Toolbar design="Transparent">
        <Title level="H5">Trainer ({d?.trainer.length ?? 0})</Title>
        <ToolbarSpacer />
        {edit && <>
          <AuswahlBox wert={neuTrainer} placeholder="Mitglied suchen" style={{ width: '16rem' }}
                      eintraege={(d?.mitglieder ?? []).filter((x) => !x.trainer).map((x) => ({ key: x.adrnr, text: x.name, zusatz: x.adrnr }))}
                      onWaehle={(k) => setNeuTrainer(k ?? '')} />
          <Button icon="add-employee" disabled={!neuTrainer} onClick={() => aktion(async () => {
            const r = await api.put<{ text: string }>(`${J}/trainer`, { adrnr: neuTrainer, aktiv: true });
            setNeuTrainer('');
            return r;
          })}>Als Trainer aufnehmen</Button>
        </>}
      </Toolbar>
      <ResponsiveTable minRows={1} columns={trainerColumns} data={d?.trainer ?? []} loading={!d} visibleRows={Math.max(d?.trainer.length ?? 0, 1)} noDataText="Noch keine Trainer" />
      <MessageStrip hideCloseButton style={{ marginTop: '0.5rem' }}>
        „Meine Trainingszeiten“: Ist einem Trainer ein Portal-Benutzer zugeordnet und hat dieser die Berechtigung „Meine Trainingszeiten“
        (Rollenpflege → Jugend), meldet der Trainer seine Zeiten selbst zurück – ausschließlich für sich, ohne Einblick in andere Trainer.
      </MessageStrip>

        </>
      )}
      <Dialog open={!!gs} headerText={`Gutschrift-Daten – ${gs?.t.name ?? ''}`} onClose={() => setGs(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" onClick={() => {
                  const g = gs!; setGs(null);
                  aktion(() => api.put(`${J}/trainer/gutschrift`, { adrnr: g.t.adrnr, ust_id: g.ust_id.trim() || null, ust_satz: Number(g.ust_satz) || null, vereinbart_am: g.vereinbart_am || null }));
                }}>Speichern</Button>
                <Button design="Transparent" onClick={() => setGs(null)}>Abbrechen</Button>
              </>} />}>
        {gs && (
          <FlexBox direction="Column" style={{ gap: '0.5rem', width: '26rem', maxWidth: '100%' }}>
            <MessageStrip hideCloseButton>
              Mit Gutschrift erstellt der Verein den Monatsnachweis als Gutschrift; der Trainer schreibt keine eigene Rechnung.
              Das ist freiwillig und setzt eine vorher getroffene Vereinbarung voraus – ohne Datum bleibt es beim Zeitnachweis.
            </MessageStrip>
            <Label for="gs-datum">Vereinbarung vom</Label>
            <DatePicker id="gs-datum" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={gs.vereinbart_am} onChange={(e) => setGs({ ...gs, vereinbart_am: e.detail.value })} />
            <Label for="gs-ust">Umsatzsteuer</Label>
            <Select id="gs-ust" onChange={(e) => setGs({ ...gs, ust_satz: (e.detail.selectedOption as HTMLElement).dataset.k ?? '0' })}>
              {UST.map(([k, t]) => <Option key={k} data-k={k} selected={String(Number(gs.ust_satz) || 0) === k}>{t}</Option>)}
            </Select>
            <Label for="gs-ustid">USt-IdNr. (sonst steht die Steuernummer auf der Gutschrift)</Label>
            <Input id="gs-ustid" value={gs.ust_id} placeholder="DE…" onInput={(e) => setGs({ ...gs, ust_id: e.target.value })} />
          </FlexBox>
        )}
      </Dialog>
      <ConfirmDialog open={!!weg} danger title="Entgelt löschen"
                     text={weg ? `Satz ${eur(weg.betrag)} von ${weg.trainer} bis ${weg.valid_to === '9999-12-31' ? 'unbefristet' : dat(weg.valid_to)} löschen?` : ''}
                     confirmText="Löschen" onCancel={() => setWeg(null)}
                     onConfirm={() => { const w = weg!; setWeg(null); aktion(() => api.post(`${J}/entgelte/loeschen`, { adrnr: w.adrnr, valid_to: w.valid_to })); }} />
    </>
  );
}
