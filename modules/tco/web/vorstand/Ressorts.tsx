import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Link, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Text } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Section } from '@core/components/Section';
import { einstellungLink } from '@core/einstellungen';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { zahlLesen } from '@core/zahlen';
import { useNavigate } from 'react-router-dom';
import { dat, eur } from '../util';
import { VS, type Ressort, type RessortDaten } from './typen';
import { vorNach } from './namenSuche';
import { RessortSicht } from './RessortSicht';

/**
 * Reiter „Zuständigkeiten“ der Vorstandssitzungen (Issue 687, docs/tco/vorstand-ressorts.md): Ressorts mit zuständigem
 * Vorstandsmitglied, Vertretung und Betragsgrenze. Ansehen mit „Vorstandssitzungen ansehen“, pflegen mit „pflegen“.
 * Die Grenzen selbst (allgemeine Ressortgrenze, Umlaufgrenze) stehen in den Einstellungen.
 */
export function useRessorts(alle = false): [RessortDaten | null, () => Promise<void>] {
  const [d, setD] = useState<RessortDaten | null>(null);
  const laden = useCallback(() => api.get<RessortDaten>(`${VS}/ressorts${alle ? '?alle=1' : ''}`).then(setD).catch(() => setD({ ressorts: [], grenzen: { ressort: null, umlauf: null }, pflege: false, vorstand: [] })), [alle]);
  useEffect(() => { laden(); }, [laden]);
  return [d, laden];
}

/** Treppe der Betragsgrenzen in einem Satz */
export function grenzenText(g: RessortDaten['grenzen']): string {
  const r = g.ressort ?? g.umlauf;
  if (r == null) return 'Es sind keine Betragsgrenzen hinterlegt.';
  const stufe1 = `Bis ${eur(r)} entscheidet das zuständige Ressort allein (je Ressort kann ein anderer Betrag gelten).`;
  if (g.umlauf == null) return `${stufe1} Darüber braucht es einen Beschluss des Vorstands – online als Umlaufbeschluss oder in der Sitzung.`;
  if (r >= g.umlauf) return `${stufe1} Darüber braucht es einen Beschluss des Vorstands in der Sitzung.`;
  return `${stufe1} Darüber bis ${eur(g.umlauf)} reicht ein Umlaufbeschluss (online), über ${eur(g.umlauf)} beschließt der Vorstand in der Sitzung.`;
}

export function RessortReiter({ onFehler }: { onFehler: (t: string) => void }) {
  const navigate = useNavigate();
  const [d, laden] = useRessorts(true);
  const [dialog, setDialog] = useState<Ressort | 'neu' | null>(null);
  const [frage, setFrage] = useState<Ressort | null>(null);
  /** Sicht eines Ressorts (Themen, Aufgaben, Projekte, Checklisten); 'alle' = Tabelle. Wer ein Ressort hat, startet in „Mein Ressort“ */
  const [sicht, setSicht] = useState<number | 'alle' | null>(null);
  useEffect(() => { if (d && sicht == null) setSicht(d.mein?.[0] ?? 'alle'); }, [d, sicht]);
  const mein = d?.mein ?? [];
  const sichtRessort = typeof sicht === 'number' ? d?.ressorts.find((r) => r.id === sicht) : null;

  const spalten: AnalyticalTableColumnDefinition[] = [
    // Spalten mit Mindestbreite teilen sich den freien Platz – sonst bekam „Ressort“ allein die ganze Restbreite
    { Header: 'Ressort', accessor: 'name', minWidth: 240, Cell: ({ row }: Cell) => {
      const r = row.original as Ressort;
      return (
        <span className="portal-vs__zelle2">
          <span>
            {d?.pflege ? <Link onClick={() => setDialog(r)}>{r.name}</Link> : r.name}
            {!r.aktiv && <ObjectStatus state="Indication05" style={{ marginLeft: '0.4rem' }}>nicht aktiv</ObjectStatus>}
          </span>
          {r.beschreibung && <span className="portal-muted portal-vs__kurz">{r.beschreibung}</span>}
        </span>
      );
    } },
    { Header: 'Zuständig', accessor: 'zustaendig', minWidth: 200, Cell: ({ row }: Cell) => {
      const r = row.original as Ressort;
      // ohne Zuständigen nur der Hinweis („noch niemand zuständig“), nicht zusätzlich ein Strich darüber
      if (!r.zustaendig && r.hinweis) return <ObjectStatus state="Critical">{r.hinweis}</ObjectStatus>;
      return (
        <span className="portal-vs__zelle2">
          <span>{r.zustaendig ?? '–'}</span>
          {(r.rolle || r.hinweis) && <span className={r.hinweis ? undefined : 'portal-muted'}>{r.hinweis ? <ObjectStatus state="Critical">{r.hinweis}</ObjectStatus> : r.rolle}</span>}
        </span>
      );
    } },
    { Header: 'Vertretung', accessor: 'vertretung', minWidth: 200, Cell: ({ row }: Cell) => {
      const r = row.original as Ressort;
      return (
        <span className="portal-vs__zelle2">
          <span>{r.vertretung ?? '–'}</span>
          {r.vertretung_aktiv ? <ObjectStatus state="Information">vertritt bis {dat(r.abwesend_bis!)}</ObjectStatus>
            : r.abwesend_von && r.abwesend_bis && <span className="portal-muted">vertritt {dat(r.abwesend_von)} bis {dat(r.abwesend_bis)}</span>}
        </span>
      );
    } },
    { Header: 'Entscheidet allein bis', accessor: 'grenze', minWidth: 180, Cell: ({ row }: Cell) => {
      const r = row.original as Ressort;
      return r.grenze == null ? '–' : <span>{eur(r.grenze)}{r.betrag_max == null && <span className="portal-muted"> (allgemein)</span>}</span>;
    } },
    { Header: 'Offene Themen', accessor: 'themen_offen', width: 120 },
    { Header: 'Überblick', id: 'sicht', width: 130, disableSortBy: true, Cell: ({ row }: Cell) => (
      <Button design="Transparent" icon="inspection" tooltip="Themen, Aufgaben, Projekte und Checklisten dieses Ressorts" onClick={() => setSicht((row.original as Ressort).id)}>Ansehen</Button>
    ) },
  ];

  return (
    <Section flush plain>
      <div className="portal-vs__filter">
        <Text className="portal-muted" style={{ flex: 1, minWidth: '16rem' }}>
          Wer ist im Vorstand wofür zuständig, wer vertritt, und bis zu welchem Betrag darf ein Ressort allein entscheiden. {d ? grenzenText(d.grenzen) : ''}
          {' '}Das Portal weist nur hin; maßgeblich sind Satzung und Geschäftsordnung (Vereinsdokumente).
          {d?.pflege && <> <Link onClick={() => navigate(einstellungLink('tco', 'vorstand'))}>Grenzen ändern</Link></>}
        </Text>
        {d?.pflege && <Button design="Emphasized" icon="add" onClick={() => setDialog('neu')}>Ressort</Button>}
      </div>
      {d && (mein.length > 0 || typeof sicht === 'number') && (
        <SegmentedButton accessibleName="Ansicht" style={{ marginBottom: '0.75rem' }}
                         onSelectionChange={(e) => { const k = (e.detail.selectedItems[0] as HTMLElement).dataset.k!; setSicht(k === 'alle' ? 'alle' : Number(k)); }}>
          {mein.map((id) => <SegmentedButtonItem key={id} data-k={id} selected={sicht === id}>{mein.length === 1 ? 'Mein Ressort' : `Mein Ressort: ${d.ressorts.find((r) => r.id === id)?.name ?? ''}`}</SegmentedButtonItem>)}
          {sichtRessort && !mein.includes(sichtRessort.id) && <SegmentedButtonItem data-k={sichtRessort.id} selected>Ressort {sichtRessort.name}</SegmentedButtonItem>}
          <SegmentedButtonItem data-k="alle" selected={sicht === 'alle'}>Alle Ressorts</SegmentedButtonItem>
        </SegmentedButton>
      )}
      {!d ? <BusyIndicator active /> : typeof sicht === 'number' ? <RessortSicht id={sicht} /> : (
        <ResponsiveTable columns={spalten} data={d.ressorts} noDataText="Noch keine Ressorts." rowHeight={56} visibleRows={Math.min(Math.max(d.ressorts.length, 3), 20)} />
      )}
      {dialog && d && (
        <RessortDialog ressort={dialog === 'neu' ? null : dialog} daten={d} onClose={() => setDialog(null)} onLoeschen={(r) => { setDialog(null); setFrage(r); }}
                       onFertig={() => { setDialog(null); laden(); }} />
      )}
      <ConfirmDialog open={!!frage} title="Ressort löschen" danger confirmText="Löschen"
                     text={frage ? `„${frage.name}“ löschen?${frage.themen_offen ? ` ${frage.themen_offen === 1 ? 'Ein offenes Thema verliert' : `${frage.themen_offen} offene Themen verlieren`} dabei die Zuordnung zum Ressort.` : ''}` : ''}
                     onCancel={() => setFrage(null)}
                     onConfirm={async () => {
                       const r = frage; setFrage(null);
                       try { toast((await api.del<{ text: string }>(`${VS}/ressorts/${r!.id}`)).text); await laden(); } catch (e) { onFehler((e as Error).message); }
                     }} />
    </Section>
  );
}

function RessortDialog({ ressort, daten, onClose, onFertig, onLoeschen }: {
  ressort: Ressort | null; daten: RessortDaten; onClose: () => void; onFertig: () => void; onLoeschen: (r: Ressort) => void;
}) {
  const [f, setF] = useState({
    name: ressort?.name ?? '', beschreibung: ressort?.beschreibung ?? '', adrnr: ressort?.adrnr ?? '', vertretung_adrnr: ressort?.vertretung_adrnr ?? '',
    betrag_max: ressort?.betrag_max == null ? '' : String(ressort.betrag_max).replace('.', ','), aktiv: ressort?.aktiv ?? true,
    abwesend_von: ressort?.abwesend_von ?? '', abwesend_bis: ressort?.abwesend_bis ?? '',
  });
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const betrag = zahlLesen(f.betrag_max);
  const zuHoch = betrag != null && daten.grenzen.umlauf != null && betrag > daten.grenzen.umlauf;
  const abwOk = (!f.abwesend_von && !f.abwesend_bis) || (!!f.abwesend_von && !!f.abwesend_bis && f.abwesend_bis >= f.abwesend_von && !!f.vertretung_adrnr);
  const ok = !!f.name.trim() && !Number.isNaN(betrag) && !zuHoch && (!f.vertretung_adrnr || (!!f.adrnr && f.vertretung_adrnr !== f.adrnr)) && abwOk;
  const allgemein = daten.grenzen.ressort ?? daten.grenzen.umlauf;
  // Personen der Vorstandsgruppe; wer nicht mehr dabei ist, bleibt zur Anzeige wählbar
  const personen = [...daten.vorstand.map((p) => ({ adrnr: p.adrnr, text: [vorNach(p.name), p.rolle].filter(Boolean).join(' · ') })),
    ...[[ressort?.adrnr, ressort?.zustaendig], [ressort?.vertretung_adrnr, ressort?.vertretung]]
      .filter(([a]) => a && !daten.vorstand.some((p) => p.adrnr === a)).map(([a, n]) => ({ adrnr: a!, text: `${n ?? a} (nicht mehr im Vorstand)` }))];
  const wahl = (wert: string, setzen: (a: string) => void, ohne?: string) => (
    <Select style={{ width: '100%' }} onChange={(e) => setzen((e.detail.selectedOption as HTMLElement).dataset.a ?? '')}>
      <Option data-a="" selected={!wert}>– niemand –</Option>
      {personen.filter((p) => !ohne || p.adrnr !== ohne).map((p) => <Option key={p.adrnr} data-a={p.adrnr} selected={wert === p.adrnr}>{p.text}</Option>)}
    </Select>
  );

  async function sichern() {
    setBusy(true); setFehler(null);
    const body = { name: f.name, beschreibung: f.beschreibung.trim() || null, adrnr: f.adrnr || null, vertretung_adrnr: f.vertretung_adrnr || null, betrag_max: betrag, aktiv: f.aktiv,
      abwesend_von: f.vertretung_adrnr ? f.abwesend_von || null : null, abwesend_bis: f.vertretung_adrnr ? f.abwesend_bis || null : null };
    try {
      const r = ressort ? await api.put<{ text: string }>(`${VS}/ressorts/${ressort.id}`, body) : await api.post<{ text: string }>(`${VS}/ressorts`, body);
      toast(r.text);
      onFertig();
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }

  return (
    <Dialog open headerText={ressort ? `Ressort: ${ressort.name}` : 'Neues Ressort'} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste
              startContent={ressort ? <Button icon="delete" design="Transparent" tooltip="Ressort löschen" disabled={busy} onClick={() => onLoeschen(ressort)} /> : undefined}
              endContent={<><Button design="Emphasized" disabled={!ok || busy} onClick={sichern}>{ressort ? 'Sichern' : 'Anlegen'}</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <FieldBox label="Ressort" required><Input style={{ width: '100%' }} value={f.name} maxlength={80} placeholder="z. B. Sport" onInput={(e) => setF({ ...f, name: e.target.value })} /></FieldBox>
        <FieldBox label={`Entscheidet allein bis (€)${allgemein != null ? `, leer = ${eur(allgemein)}` : ''}`}>
          <Input style={{ width: '100%' }} value={f.betrag_max} valueState={zuHoch || Number.isNaN(betrag) ? 'Negative' : 'None'} onInput={(e) => setF({ ...f, betrag_max: e.target.value })}
                 valueStateMessage={<div>{zuHoch ? `Höchstens ${eur(daten.grenzen.umlauf!)} – darüber entscheidet der Vorstand in der Sitzung.` : 'Bitte eine Zahl, z. B. 200.'}</div>} />
        </FieldBox>
        <FieldBox label="Aufgabenbereich" wide><Input style={{ width: '100%' }} value={f.beschreibung} maxlength={500} placeholder="Stichworte, z. B. Mannschaften, Spielbetrieb, Bälle" onInput={(e) => setF({ ...f, beschreibung: e.target.value })} /></FieldBox>
        <FieldBox label="Zuständig (Vorstandsmitglied)">{wahl(f.adrnr, (a) => setF({ ...f, adrnr: a, vertretung_adrnr: a && f.vertretung_adrnr !== a ? f.vertretung_adrnr : '' }))}</FieldBox>
        <FieldBox label="Vertretung">{wahl(f.vertretung_adrnr, (a) => setF({ ...f, vertretung_adrnr: a }), f.adrnr || undefined)}</FieldBox>
        {f.vertretung_adrnr && (<>
          <FieldBox label="Zuständige Person abwesend von">
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.abwesend_von} onChange={(e) => setF({ ...f, abwesend_von: e.detail.value })} />
          </FieldBox>
          <FieldBox label="bis (einschließlich)">
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.abwesend_bis} valueState={abwOk ? 'None' : 'Negative'} onChange={(e) => setF({ ...f, abwesend_bis: e.detail.value })} />
          </FieldBox>
        </>)}
        {ressort && <FieldBox label="Verwendung" wide><CheckBox text="aktiv (in Themen wählbar)" checked={f.aktiv} onChange={(e) => setF({ ...f, aktiv: e.target.checked })} /></FieldBox>}
      </FormGrid>
      <Text className="portal-muted" style={{ display: 'block', marginTop: '0.5rem' }}>
        Zur Auswahl stehen die Mitglieder der Vorstandsgruppe. Beim Thema mit diesem Ressort wird die zuständige Person für neue Aufgaben vorgeschlagen –
        während einer eingetragenen Abwesenheit die Vertretung.
      </Text>
    </Dialog>
  );
}
