import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, Select, StepInput, Switch, Tab, TabContainer, Text,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { dat } from '../util';
import { EA, Fortschrittsbalken, PlanAnsicht, zeitpunkt, type Plan } from './PlanAnsicht';

/**
 * App „Einarbeitung“ (Mitglieder → Einarbeitung, Issue #811): Übersicht der Neumitglieder mit Fortschritt und Hinweisen,
 * Plan je Neumitglied (abhaken, löschen), Vorlage mit Ansprechpartner-Regeln und Einstellungen. Die Schritte selbst
 * pflegt man in der App Checklisten (die Vorlage ist eine normale Checkliste).
 */
interface Cfg { checkliste_id: number | null; checkliste: string | null; anlegen: boolean; erinnerung_tage: number[]; jugend_bis: number; ressort_jugend_id: number | null; ressort_sport_id: number | null }
interface Uebersicht { cfg: Cfg; plaene: Plan[]; pflege: boolean; checklisten: boolean }
interface VorlageSchritt { id: number; nr: string; titel: string; beschreibung: string | null; termin: string; regel: string; ressort_id: number | null; auto: string | null }
interface Vorlage {
  cfg: Cfg; schritte: VorlageSchritt[]; regeln: Record<string, string>; auto: Record<string, string>;
  ressorts: { id: number; name: string; handelt: string | null }[]; checklisten: { id: number; titel: string }[];
}
const plan = (c: Cell) => c.row.original as Plan;

export function Einarbeitung() {
  const [params, setParams] = useSearchParams();
  const reiter = params.get('reiter') === 'vorlage' ? 'vorlage' : 'plaene';
  const [d, setD] = useState<Uebersicht | null>(null);
  const [alle, setAlle] = useState(false);
  const [offen, setOffen] = useState<number | null>(null);
  const [neu, setNeu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<Uebersicht>(EA).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);
  const setReiter = (r: string) => { const p = new URLSearchParams(params); if (r === 'vorlage') p.set('reiter', 'vorlage'); else p.delete('reiter'); setParams(p, { replace: true }); };
  const liste = (d?.plaene ?? []).filter((p) => alle || (!p.ausgetreten && p.fortschritt.erledigt < p.fortschritt.gesamt));
  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Neumitglied', accessor: 'name' },
    { Header: 'Start', accessor: 'start', Cell: (c: Cell) => dat(plan(c).start), width: 110 },
    { Header: 'Altersklasse', accessor: 'jugend', Cell: (c: Cell) => (plan(c).jugend ? 'Jugend' : 'Erwachsen'), width: 120 },
    { Header: 'Fortschritt', accessor: 'fortschritt', Cell: (c: Cell) => <Fortschrittsbalken f={plan(c).fortschritt} />, width: 200 },
    { Header: 'Hinweis', accessor: 'hinweise', Cell: (c: Cell) => (plan(c).ausgetreten ? <ObjectStatus state="None">ausgetreten</ObjectStatus>
      : plan(c).hinweise.length ? <ObjectStatus state="Critical">{plan(c).hinweise.join(', ')}</ObjectStatus> : '–') },
    { Header: 'Zuletzt erledigt', accessor: 'letzte', Cell: (c: Cell) => (plan(c).letzte ? zeitpunkt(plan(c).letzte!) : '–'), width: 160 },
  ];
  return (
    <AppPage title="Einarbeitung" subtitle="Einarbeitungspläne der Neumitglieder: Fortschritt, Ansprechpartner je Schritt, Vorlage und Regeln."
             actions={d?.pflege && reiter === 'plaene' ? <Button icon="add" design="Emphasized" onClick={() => setNeu(true)}>Plan anlegen</Button> : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <TabContainer onTabSelect={(e) => setReiter((e.detail.tab as HTMLElement).dataset.key ?? 'plaene')}>
        <Tab data-key="plaene" text={`Neumitglieder (${liste.length})`} selected={reiter === 'plaene'} />
        <Tab data-key="vorlage" text="Vorlage und Regeln" selected={reiter === 'vorlage'} />
      </TabContainer>
      {reiter === 'vorlage' ? <VorlageReiter pflege={!!d?.pflege} checklistenApp={!!d?.checklisten} onGeaendert={laden} /> : !d ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <>
          {!d.cfg.checkliste_id && <MessageStrip design="Critical" hideCloseButton style={{ margin: '0.75rem 0' }}>Es ist keine Vorlage eingestellt – neue Mitglieder bekommen keinen Plan. Bitte im Reiter „Vorlage und Regeln“ eine Checkliste wählen.</MessageStrip>}
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', margin: '0.75rem 0' }}>
            <Switch checked={alle} accessibleName="auch erledigte und ausgetretene zeigen" onChange={(e) => setAlle(e.target.checked)} />
            <Label>auch erledigte Pläne und ausgetretene Mitglieder zeigen</Label>
          </div>
          <ResponsiveTable columns={spalten} data={liste} visibleRows={Math.min(Math.max(liste.length, 1), 15)} noDataText="Keine offenen Einarbeitungspläne"
                           onRowClick={(e) => setOffen((e.detail.row.original as Plan).id)} />
        </>
      )}
      {offen && <PlanDialog id={offen} pflege={!!d?.pflege} onClose={(geaendert) => { setOffen(null); if (geaendert) laden(); }} />}
      {neu && <AnlegenDialog onClose={(id) => { setNeu(false); if (id) { laden(); setOffen(id); } }} />}
    </AppPage>
  );
}

function PlanDialog({ id, pflege, onClose }: { id: number; pflege: boolean; onClose: (geaendert: boolean) => void }) {
  const [p, setP] = useState<Plan | null>(null);
  const [geaendert, setGeaendert] = useState(false);
  const [loeschen, setLoeschen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<Plan>(`${EA}/plaene/${id}`).then(setP).catch((e) => setError((e as Error).message)); }, [id]);
  const haken = async (schritt: number, erledigt: boolean) => {
    setBusy(true);
    try { setP(await api.post<Plan>(`${EA}/plaene/${id}/schritte/${schritt}`, { erledigt })); setGeaendert(true); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return createPortal(
    <Dialog open headerText={p ? `Einarbeitungsplan ${p.name}` : 'Einarbeitungsplan'} onClose={() => onClose(geaendert)} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste startContent={pflege && p ? <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Plan löschen</Button> : undefined}
                                endContent={<Button onClick={() => onClose(geaendert)}>Schließen</Button>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!p ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <div style={{ display: 'grid', gap: '0.75rem' }}>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <span>Start {dat(p.start)} · {p.jugend ? 'Jugend' : 'Erwachsen'}</span>
            <Fortschrittsbalken f={p.fortschritt} />
            {p.hinweise.length > 0 && <ObjectStatus state="Critical">{p.hinweise.join(', ')}</ObjectStatus>}
          </div>
          <PlanAnsicht plan={p} busy={busy} onHaken={pflege ? haken : undefined} />
        </div>
      )}
      <ConfirmDialog open={loeschen} title="Plan löschen?" confirmText="Löschen" danger onCancel={() => setLoeschen(false)}
                     text="Der Plan und alle abgehakten Schritte dieses Neumitglieds werden gelöscht. Das Mitglied selbst bleibt unverändert."
                     onConfirm={async () => {
                       setLoeschen(false);
                       try { await api.del(`${EA}/plaene/${id}`); toast('Plan gelöscht.'); onClose(true); } catch (e) { setError((e as Error).message); }
                     }} />
    </Dialog>, document.body);
}

function AnlegenDialog({ onClose }: { onClose: (id: number | null) => void }) {
  const [k, setK] = useState<{ adrnr: string; name: string; eintritt: string | null }[] | null>(null);
  const [adrnr, setAdrnr] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<NonNullable<typeof k>>(`${EA}/kandidaten`).then((l) => { setK(l); setAdrnr(l[0]?.adrnr ?? ''); }).catch((e) => setError((e as Error).message)); }, []);
  const anlegen = async () => {
    try { const r = await api.post<{ id: number | null; text: string }>(`${EA}/plaene`, { adrnr }); toast(r.text); onClose(r.id); }
    catch (e) { setError((e as Error).message); }
  };
  return createPortal(
    <Dialog open headerText="Einarbeitungsplan anlegen" onClose={() => onClose(null)} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!adrnr} onClick={anlegen}>Anlegen</Button><Button onClick={() => onClose(null)}>Abbrechen</Button></>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <Text className="portal-muted portal-small">Neue Mitglieder bekommen den Plan bei der Übernahme des Mitgliedsantrags automatisch. Hier legst du ihn für Mitglieder an, die im letzten Jahr eingetreten sind und noch keinen haben. Der Plan startet heute.</Text>
        <Label showColon required>Mitglied</Label>
        {!k ? <BusyIndicator active size="S" /> : k.length === 0 ? <Text>Alle Mitglieder des letzten Jahres haben schon einen Plan.</Text> : (
          <Select accessibleName="Mitglied" onChange={(e) => setAdrnr((e.detail.selectedOption as HTMLElement).dataset.a ?? '')}>
            {k.map((m) => <Option key={m.adrnr} data-a={m.adrnr} selected={m.adrnr === adrnr}>{m.name}{m.eintritt ? ` (Eintritt ${dat(m.eintritt)})` : ''}</Option>)}
          </Select>
        )}
      </div>
    </Dialog>, document.body);
}

function VorlageReiter({ pflege, checklistenApp, onGeaendert }: { pflege: boolean; checklistenApp: boolean; onGeaendert: () => void }) {
  const nav = useNavigate();
  const [v, setV] = useState<Vorlage | null>(null);
  const [f, setF] = useState<{ checkliste_id: number | null; anlegen: boolean; erinnerung: string; jugend_bis: number; ressort_jugend_id: number | null; ressort_sport_id: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<Vorlage>(`${EA}/vorlage`).then((x) => {
    setV(x);
    setF({ checkliste_id: x.cfg.checkliste_id, anlegen: x.cfg.anlegen, erinnerung: x.cfg.erinnerung_tage.join(', '), jugend_bis: x.cfg.jugend_bis, ressort_jugend_id: x.cfg.ressort_jugend_id, ressort_sport_id: x.cfg.ressort_sport_id });
  }).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);
  const speichern = async () => {
    try { await api.put(`${EA}/einstellungen`, f); toast('Einstellungen gespeichert.'); await laden(); onGeaendert(); } catch (e) { setError((e as Error).message); }
  };
  const regel = async (s: VorlageSchritt, e: Partial<VorlageSchritt>) => {
    const n = { regel: e.regel ?? s.regel, ressort_id: e.ressort_id !== undefined ? e.ressort_id : s.ressort_id, auto: e.auto !== undefined ? e.auto : s.auto };
    if (n.regel === 'RESSORT' && !n.ressort_id) n.ressort_id = v?.ressorts[0]?.id ?? null;
    try { await api.put(`${EA}/vorlage/schritte/${s.id}`, n); await laden(); } catch (x) { setError((x as Error).message); }
  };
  if (!v || !f) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  const ressortWahl = (wert: number | null, leer: string, onWahl: (id: number | null) => void, name: string) => (
    <Select accessibleName={name} disabled={!pflege} onChange={(e) => { const x = (e.detail.selectedOption as HTMLElement).dataset.r; onWahl(x ? Number(x) : null); }}>
      <Option data-r="" selected={!wert}>{leer}</Option>
      {v.ressorts.map((r) => <Option key={r.id} data-r={String(r.id)} selected={wert === r.id}>{r.name}{r.handelt ? ` (${r.handelt})` : ' (niemand zuständig)'}</Option>)}
    </Select>
  );
  return (
    <div style={{ display: 'grid', gap: '1.25rem', marginTop: '0.75rem' }}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
      <section>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
          <strong style={{ flex: 1 }}>Schritte der Vorlage „{v.cfg.checkliste ?? '–'}“</strong>
          {checklistenApp && v.cfg.checkliste_id && <Button icon="edit" onClick={() => nav(`/tco/checklisten?suche=${encodeURIComponent(v.cfg.checkliste ?? '')}`)}>Schritte in den Checklisten bearbeiten</Button>}
        </div>
        <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
          Die Schritte, ihre Texte und Fälligkeiten pflegst du in der App Checklisten (Fälligkeit „… Tage danach“ = Tage nach dem Start). Hier stellst du je Schritt ein, wer Ansprechpartner ist und ob er sich selbst abhakt.
        </Text>
        <div style={{ display: 'grid', gap: '0.5rem' }}>
          {v.schritte.map((s) => (
            <div key={s.id} style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', padding: '0.6rem 0.75rem', display: 'grid', gap: '0.4rem',
                                     gridTemplateColumns: 'repeat(auto-fit, minmax(14rem, 1fr))', alignItems: 'center' }}>
              <div><strong>{s.nr} {s.titel}</strong><div className="portal-muted portal-small">{s.termin || 'ohne Fälligkeit'}</div></div>
              <Select accessibleName={`Ansprechpartner für ${s.titel}`} disabled={!pflege} onChange={(e) => regel(s, { regel: (e.detail.selectedOption as HTMLElement).dataset.k })}>
                {Object.entries(v.regeln).map(([k, t]) => <Option key={k} data-k={k} selected={s.regel === k}>{t}</Option>)}
              </Select>
              {s.regel === 'RESSORT' ? ressortWahl(s.ressort_id, 'Amt wählen …', (id) => regel(s, { ressort_id: id }), `Amt für ${s.titel}`) : <span />}
              <Select accessibleName={`Automatisch abhaken: ${s.titel}`} disabled={!pflege} onChange={(e) => regel(s, { auto: (e.detail.selectedOption as HTMLElement).dataset.a || null })}>
                <Option data-a="" selected={!s.auto}>von Hand abhaken</Option>
                {Object.entries(v.auto).map(([k, t]) => <Option key={k} data-a={k} selected={s.auto === k}>{t}</Option>)}
              </Select>
            </div>
          ))}
          {!v.schritte.length && <Text className="portal-muted">Die Vorlage hat noch keine Schritte.</Text>}
        </div>
      </section>
      <section className="portal-bk__form" style={{ maxWidth: '40rem' }}>
        <strong>Einstellungen</strong>
        <Label showColon>Vorlage (Checkliste)</Label>
        <Select accessibleName="Vorlage" disabled={!pflege} onChange={(e) => { const x = (e.detail.selectedOption as HTMLElement).dataset.c; setF({ ...f, checkliste_id: x ? Number(x) : null }); }}>
          <Option data-c="" selected={!f.checkliste_id}>keine – es entstehen keine Pläne</Option>
          {v.checklisten.map((c) => <Option key={c.id} data-c={String(c.id)} selected={f.checkliste_id === c.id}>{c.titel}</Option>)}
        </Select>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <Switch checked={f.anlegen} disabled={!pflege} accessibleName="Plan bei Übernahme des Mitgliedsantrags anlegen" onChange={(e) => setF({ ...f, anlegen: e.target.checked })} />
          <Label>Plan bei Übernahme des Mitgliedsantrags automatisch anlegen</Label>
        </div>
        <Label showColon>Erinnerung an offene Schritte nach … Tagen</Label>
        <Input value={f.erinnerung} disabled={!pflege} placeholder="z. B. 14, 42 (leer = keine Erinnerung)" onInput={(e) => setF({ ...f, erinnerung: e.target.value })} />
        <Label showColon>Jugendlich bis einschließlich … Jahre</Label>
        <StepInput value={f.jugend_bis} min={10} max={25} disabled={!pflege} onChange={(e) => setF({ ...f, jugend_bis: Number(e.target.value) })} />
        <Label showColon>Ansprechpartner Sport für Jugendliche</Label>
        {ressortWahl(f.ressort_jugend_id, 'automatisch: Ressort mit „Jugend“ im Namen', (id) => setF({ ...f, ressort_jugend_id: id }), 'Ressort Jugend')}
        <Label showColon>Ansprechpartner Sport für Erwachsene</Label>
        {ressortWahl(f.ressort_sport_id, 'automatisch: Ressort mit „Sport“ im Namen', (id) => setF({ ...f, ressort_sport_id: id }), 'Ressort Sport')}
        {pflege && <div><Button design="Emphasized" onClick={speichern}>Einstellungen speichern</Button></div>}
      </section>
    </div>
  );
}
