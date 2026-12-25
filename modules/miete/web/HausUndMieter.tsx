import { useEffect, useState } from 'react';
import { Button, Dialog, MessageStrip, ObjectStatus, Tab, TabContainer } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { useSearchParams } from 'react-router-dom';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { CheckField, FormGrid, TextField } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import {
  aktuell, AuswahlFeld, type Spalte, dat, DatumFeld, eur, heute, GEMEINSAM, M, SCHLUESSEL, Tabelle, zahl, zahlText, ZahlFeld,
  type Einheit, type Kostenart, type Vertrag, type Zaehler,
} from './util';
import { DIALOG_BREITE } from '@core/geraet';
import { HausAuswahl, mitHaus, useEigen, useHaus, useZugriff } from './haus';

const EDIT = 'miete.stammdaten:edit';

/** Haus, Wohnungen, Mietverhältnisse (mit Kaltmiete und Abschlag ab Stichtag) und Kostenarten mit Verteilerschlüssel */
export const HausUndMieter = mitHaus(HausUndMieterSeite);

function HausUndMieterSeite() {
  const [params, setParams] = useSearchParams();
  // selbst bewohntes Haus: keine Mietverhältnisse, Start auf dem Reiter „Haus“
  const eigen = useEigen();
  const can = useCan();
  const zugriff = useZugriff();
  const tab0 = params.get('tab') ?? (eigen ? 'haus' : 'mieter');
  const tab = eigen && tab0 === 'mieter' ? 'haus' : tab0;
  return (
    <AppPage title={eigen ? 'Haus' : 'Haus und Mieter'} actions={<HausAuswahl />}>
      <TabContainer onTabSelect={(e) => setParams({ tab: (e.detail.tab as HTMLElement).dataset.key ?? 'mieter' }, { replace: true })}>
        {!eigen && <Tab text="Mietverhältnisse" data-key="mieter" selected={tab === 'mieter'}><Mietverhaeltnisse /></Tab>}
        <Tab text="Wohnungen" data-key="wohnungen" selected={tab === 'wohnungen'}><Wohnungen /></Tab>
        <Tab text="Kostenarten" data-key="kostenarten" selected={tab === 'kostenarten'}><Kostenarten /></Tab>
        <Tab text="Haus" data-key="haus" selected={tab === 'haus'}><Haus /></Tab>
        {can(EDIT) && !zugriff.eingeschraenkt && <Tab text="Zugriff" data-key="zugriff" selected={tab === 'zugriff'}><ZugriffPflege /></Tab>}
      </TabContainer>
    </AppPage>
  );
}

// ------------------------------------------------------------------ Mietverhältnisse
function Mietverhaeltnisse() {
  const can = useCan();
  const vs = useLoad(() => api.get<Vertrag[]>(`${M}/vertraege`), []);
  const es = useLoad(() => api.get<Einheit[]>(`${M}/einheiten`), []);
  const [dialog, setDialog] = useState<Partial<Vertrag> | null>(null);
  const [kondition, setKondition] = useState<Vertrag | null>(null);
  return (
    <Section title="Mietverhältnisse" count={vs.data?.length} flush
      actions={can(EDIT) && <Button icon="add" design="Emphasized" disabled={!es.data?.length} onClick={() => setDialog({ beginn: heute(), personen: 1 })}>Mietverhältnis anlegen</Button>}>
      {vs.error && <MessageStrip design="Negative" hideCloseButton>{vs.error}</MessageStrip>}
      {es.data && !es.data.length && <MessageStrip design="Information" hideCloseButton>Zuerst unter „Wohnungen“ die Wohnungen des Hauses anlegen.</MessageStrip>}
      <Tabelle<Vertrag> schluessel={(v) => v.id} zeilen={vs.data ?? []} leer="Noch keine Mietverhältnisse" onZeile={can(EDIT) ? (v) => setDialog(v) : undefined} spalten={[
        { titel: 'Nr.', wert: (v) => v.nummer },
        { titel: 'Mieter', wert: (v) => v.name },
        { titel: 'Wohnung', wert: (v) => v.einheit },
        { titel: 'Zeitraum', wert: (v) => `${dat(v.beginn)} – ${v.ende ? dat(v.ende) : 'unbefristet'}` },
        { titel: 'Personen', rechts: true, wert: (v) => zahlText(v.personen) },
        { titel: 'Kaltmiete', rechts: true, wert: (v) => eur(aktuell(v)?.kaltmiete) },
        { titel: 'NK-Abschlag', rechts: true, wert: (v) => eur(aktuell(v)?.nk_abschlag) },
        { titel: 'Status', wert: (v) => (v.ende && v.ende < heute() ? <ObjectStatus>beendet</ObjectStatus> : v.beginn > heute() ? <ObjectStatus state="Information">künftig</ObjectStatus> : <ObjectStatus state="Positive">aktiv</ObjectStatus>) },
        { titel: '', wert: (v) => <Button design="Transparent" icon="lead" onClick={(e) => { e.stopPropagation(); setKondition(v); }}>Miete/Abschlag</Button> },
      ]} />
      {dialog && <VertragDialog v={dialog} einheiten={es.data ?? []} onClose={(neu) => { setDialog(null); if (neu) vs.reload(); }} />}
      {kondition && <KonditionenDialog v={(vs.data ?? []).find((x) => x.id === kondition.id) ?? kondition} edit={can(EDIT)} onClose={() => setKondition(null)} onGeaendert={vs.reload} />}
    </Section>
  );
}

function VertragDialog({ v, einheiten, onClose }: { v: Partial<Vertrag>; einheiten: Einheit[]; onClose: (neu: boolean) => void }) {
  const [f, setF] = useState({
    einheit_id: v.einheit_id ?? einheiten.find((e) => !e.eigennutzung)?.id ?? null as number | null, name: v.name ?? '', email: v.email ?? '', telefon: v.telefon ?? '',
    anschrift: v.anschrift ?? '', beginn: v.beginn ?? heute(), ende: v.ende ?? '', personen: zahlText(v.personen ?? 1), notiz: v.notiz ?? '', kaltmiete: '', nk: '', auto: v.id ? !!v.auto_ab : true,
  });
  const [fehler, setFehler] = useState<string | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  async function sichern() {
    try {
      const body = { einheit_id: f.einheit_id, name: f.name, email: f.email, telefon: f.telefon, anschrift: f.anschrift, beginn: f.beginn, ende: f.ende || null, personen: zahl(f.personen), notiz: f.notiz,
        // unverändert weglassen; neu eingeschaltet gilt ab dem laufenden Monat
        ...(v.id && f.auto === !!v.auto_ab ? {} : { auto_ab: f.auto ? [`${heute().slice(0, 7)}-01`, f.beginn].sort()[1] : null }) };
      if (v.id) await api.put(`${M}/vertraege/${v.id}`, body);
      else await api.post(`${M}/vertraege`, { ...body, kondition: { kaltmiete: zahl(f.kaltmiete), nk_abschlag: zahl(f.nk) } });
      toast('Mietverhältnis gesichert'); onClose(true);
    } catch (e) { setFehler((e as Error).message); }
  }
  async function entfernen(reason: string) {
    setLoeschen(false);
    try { await api.del(`${M}/vertraege/${v.id}`, { reason }); toast('Mietverhältnis gelöscht'); onClose(true); } catch (e) { setFehler((e as Error).message); }
  }
  return (
    <Dialog open headerText={v.id ? `Mietverhältnis ${v.nummer}` : 'Mietverhältnis anlegen'} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(false)}
      footer={<FussLeiste startContent={v.id ? <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Löschen</Button> : undefined}
        endContent={<><Button design="Emphasized" disabled={!f.name.trim() || !f.einheit_id || !f.beginn} onClick={sichern}>Sichern</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <TextField label="Mieter (Name)" required value={f.name} onChange={(x) => setF({ ...f, name: x })} />
        <AuswahlFeld label="Wohnung" required value={f.einheit_id} onChange={(x) => setF({ ...f, einheit_id: x })}
          optionen={einheiten.map((e) => ({ key: e.id, text: `${e.kuerzel} – ${e.bezeichnung}${e.eigennutzung ? ' (Eigennutzung)' : ''}` }))} />
        <DatumFeld label="Mietbeginn" required value={f.beginn} onChange={(x) => setF({ ...f, beginn: x })} />
        <DatumFeld label="Mietende (leer = unbefristet)" value={f.ende} onChange={(x) => setF({ ...f, ende: x })} />
        <ZahlFeld label="Personen" einheit="" value={f.personen} onChange={(x) => setF({ ...f, personen: x })} />
        <TextField label="E-Mail" type="Email" value={f.email} onChange={(x) => setF({ ...f, email: x })} />
        <TextField label="Telefon" type="Tel" value={f.telefon} onChange={(x) => setF({ ...f, telefon: x })} />
        {!v.id && <ZahlFeld label="Kaltmiete monatlich" required value={f.kaltmiete} onChange={(x) => setF({ ...f, kaltmiete: x })} />}
        {!v.id && <ZahlFeld label="Nebenkosten-Abschlag monatlich" required value={f.nk} onChange={(x) => setF({ ...f, nk: x })} />}
        <CheckField label="Miete automatisch buchen (ab dem 3. des Monats, bis zur Bestätigung als angenommen)" checked={f.auto} onChange={(x) => setF({ ...f, auto: x })} />
        <TextField label="Postanschrift (falls abweichend, z. B. nach Auszug)" wide multiline value={f.anschrift} onChange={(x) => setF({ ...f, anschrift: x })} />
        <TextField label="Notiz" wide value={f.notiz} onChange={(x) => setF({ ...f, notiz: x })} />
      </FormGrid>
      {v.id && <div style={{ marginTop: '0.75rem' }}><ChangeHistoryButton objectType="MIETVERTRAG" objectKey={String(v.id)} /></div>}
      <ConfirmDialog open={loeschen} danger askReason title="Mietverhältnis löschen" confirmText="Löschen"
        text="Nur möglich, solange es keine Mieteingänge und Abrechnungen gibt – sonst ein Mietende eintragen." onConfirm={entfernen} onCancel={() => setLoeschen(false)} />
    </Dialog>
  );
}

/** Miethöhe ab Stichtag: Mieterhöhung oder neuer Abschlag nach der Abrechnung */
function KonditionenDialog({ v, edit, onClose, onGeaendert }: { v: Vertrag; edit: boolean; onClose: () => void; onGeaendert: () => void }) {
  const a = aktuell(v);
  const [f, setF] = useState({ gueltig_ab: `${heute().slice(0, 7)}-01`, kaltmiete: zahlText(a?.kaltmiete), nk: zahlText(a?.nk_abschlag) });
  const [fehler, setFehler] = useState<string | null>(null);
  async function hinzu() {
    try { await api.post(`${M}/vertraege/${v.id}/konditionen`, { gueltig_ab: f.gueltig_ab, kaltmiete: zahl(f.kaltmiete), nk_abschlag: zahl(f.nk) }); toast('Gesichert'); onGeaendert(); } catch (e) { setFehler((e as Error).message); }
  }
  async function weg(id: number) {
    try { await api.del(`${M}/konditionen/${id}`); onGeaendert(); } catch (e) { setFehler((e as Error).message); }
  }
  return (
    <Dialog open headerText={`Miete und Abschlag – ${v.name}`} style={{ width: DIALOG_BREITE.M }} onClose={onClose}
      footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <Tabelle schluessel={(k) => k.id} zeilen={[...v.konditionen].reverse()} spalten={[
        { titel: 'Gültig ab', wert: (k) => dat(k.gueltig_ab) },
        { titel: 'Kaltmiete', rechts: true, wert: (k) => eur(k.kaltmiete) },
        { titel: 'NK-Abschlag', rechts: true, wert: (k) => eur(k.nk_abschlag) },
        { titel: 'Gesamt', rechts: true, wert: (k) => eur(k.kaltmiete + k.nk_abschlag) },
        ...(edit ? [{ titel: '', wert: (k: Vertrag['konditionen'][number]) => <Button design="Transparent" icon="delete" tooltip="Löschen" disabled={v.konditionen.length <= 1} onClick={() => weg(k.id)} /> }] : []),
      ]} />
      {edit && <>
        <h4 style={{ margin: '1rem 0 0.5rem' }}>Neue Miethöhe ab Stichtag</h4>
        <FormGrid>
          <DatumFeld label="Gültig ab" required value={f.gueltig_ab} onChange={(x) => setF({ ...f, gueltig_ab: x })} />
          <ZahlFeld label="Kaltmiete" value={f.kaltmiete} onChange={(x) => setF({ ...f, kaltmiete: x })} />
          <ZahlFeld label="NK-Abschlag" value={f.nk} onChange={(x) => setF({ ...f, nk: x })} />
        </FormGrid>
        <Button style={{ marginTop: '0.5rem' }} icon="add" onClick={hinzu}>Übernehmen</Button>
      </>}
    </Dialog>
  );
}

// ------------------------------------------------------------------ Wohnungen
function Wohnungen() {
  const can = useCan();
  const es = useLoad(() => api.get<Einheit[]>(`${M}/einheiten`), []);
  const [dialog, setDialog] = useState<Partial<Einheit> | null>(null);
  const summeFl = (es.data ?? []).reduce((s, e) => s + e.flaeche, 0);
  return (
    <Section title="Wohnungen" count={es.data?.length} flush
      actions={can(EDIT) && <Button icon="add" design="Emphasized" onClick={() => setDialog({ flaeche: 0, personen: 0, eigennutzung: false, sort: ((es.data?.length ?? 0) + 1) * 10 })}>Wohnung anlegen</Button>}>
      {es.error && <MessageStrip design="Negative" hideCloseButton>{es.error}</MessageStrip>}
      <Tabelle<Einheit> schluessel={(e) => e.id} zeilen={es.data ?? []} leer="Noch keine Wohnungen – z. B. „EG“ und „OG“" onZeile={can(EDIT) ? (e) => setDialog(e) : undefined} spalten={[
        { titel: 'Kürzel', wert: (e) => e.kuerzel, summe: () => 'Summe' },
        { titel: 'Bezeichnung', wert: (e) => e.bezeichnung },
        { titel: 'Wohnfläche', rechts: true, wert: (e) => `${zahlText(e.flaeche)} m²`, summe: () => `${zahlText(summeFl)} m²` },
        { titel: 'Anteil', rechts: true, wert: (e) => (summeFl ? `${(e.flaeche / summeFl * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %` : '') },
        { titel: 'Nutzung', wert: (e) => (e.eigennutzung ? <ObjectStatus state="Information">Eigennutzung ({zahlText(e.personen)} Pers.)</ObjectStatus> : <ObjectStatus>vermietet</ObjectStatus>) },
      ]} />
      {dialog && <EinheitDialog e={dialog} onClose={(neu) => { setDialog(null); if (neu) es.reload(); }} />}
    </Section>
  );
}

function EinheitDialog({ e, onClose }: { e: Partial<Einheit>; onClose: (neu: boolean) => void }) {
  const [f, setF] = useState({ kuerzel: e.kuerzel ?? '', bezeichnung: e.bezeichnung ?? '', flaeche: zahlText(e.flaeche ?? 0), personen: zahlText(e.personen ?? 0), eigennutzung: e.eigennutzung ?? false, sort: e.sort ?? 0 });
  const [fehler, setFehler] = useState<string | null>(null);
  async function sichern() {
    try {
      const body = { ...f, flaeche: zahl(f.flaeche), personen: zahl(f.personen) };
      if (e.id) await api.put(`${M}/einheiten/${e.id}`, body); else await api.post(`${M}/einheiten`, body);
      toast('Wohnung gesichert'); onClose(true);
    } catch (x) { setFehler((x as Error).message); }
  }
  return (
    <Dialog open headerText={e.id ? `Wohnung ${e.kuerzel}` : 'Wohnung anlegen'} style={{ width: DIALOG_BREITE.M }} onClose={() => onClose(false)}
      footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!f.kuerzel.trim() || !f.bezeichnung.trim()} onClick={sichern}>Sichern</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <TextField label="Kürzel" required value={f.kuerzel} onChange={(x) => setF({ ...f, kuerzel: x })} placeholder="EG" />
        <TextField label="Bezeichnung" required value={f.bezeichnung} onChange={(x) => setF({ ...f, bezeichnung: x })} placeholder="Erdgeschoss" />
        <ZahlFeld label="Wohnfläche" einheit="m²" value={f.flaeche} onChange={(x) => setF({ ...f, flaeche: x })} />
        <CheckField label="Eigennutzung (Vermieter wohnt selbst darin)" checked={f.eigennutzung} onChange={(x) => setF({ ...f, eigennutzung: x })} />
        {f.eigennutzung && <ZahlFeld label="Personen (für Schlüssel „Personen“)" einheit="" value={f.personen} onChange={(x) => setF({ ...f, personen: x })} />}
      </FormGrid>
      {e.id && <div style={{ marginTop: '0.75rem' }}><ChangeHistoryButton objectType="MIETEINHEIT" objectKey={e.kuerzel!} /></div>}
    </Dialog>
  );
}

// ------------------------------------------------------------------ Kostenarten
function Kostenarten() {
  const can = useCan();
  const eigen = useEigen();
  const ks = useLoad(() => api.get<Kostenart[]>(`${M}/kostenarten`), []);
  const es = useLoad(() => api.get<Einheit[]>(`${M}/einheiten`), []);
  const zs = useLoad(() => api.get<Zaehler[]>(`${M}/zaehler`), []);
  const [dialog, setDialog] = useState<Partial<Kostenart> | null>(null);
  const zaehler = (id: number | null) => zs.data?.find((z) => z.id === id)?.bezeichnung;
  return (
    <Section title="Kostenarten" count={ks.data?.length} flush
      actions={can(EDIT) && <Button icon="add" design="Emphasized" onClick={() => setDialog({ umlagefaehig: true, schluessel: 'flaeche', grundanteil: 0, anteile: {}, p35a: false, aktiv: true, sort: 300 })}>Kostenart anlegen</Button>}>
      {ks.error && <MessageStrip design="Negative" hideCloseButton>{ks.error}</MessageStrip>}
      <Tabelle<Kostenart> schluessel={(k) => k.id} zeilen={ks.data ?? []} onZeile={can(EDIT) ? (k) => setDialog(k) : undefined} spalten={[
        { titel: 'Kostenart', wert: (k) => k.bezeichnung },
        ...(eigen ? [] : [{ titel: 'Umlage', wert: (k) => (k.umlagefaehig ? <ObjectStatus state="Positive">umlagefähig</ObjectStatus> : <ObjectStatus>nicht umlagefähig</ObjectStatus>) },
        { titel: 'Verteilerschlüssel', wert: (k) => <>{SCHLUESSEL.find((s) => s.key === k.schluessel)?.text}
          {k.schluessel === 'verbrauch' && <div className="portal-muted" style={{ fontSize: '0.75rem' }}>{zaehler(k.zaehler_id) ?? 'Hauptzähler fehlt'}{k.grundanteil ? `, ${k.grundanteil} % Grundkosten` : ''}{k.rest_einheit_id ? `, Rest an ${(es.data ?? []).find((e) => e.id === k.rest_einheit_id)?.kuerzel ?? '?'}` : ''}, Gemeinschaft {GEMEINSAM.find((g) => g.key === (k.gemeinsam_schluessel ?? 'flaeche'))?.text}</div>}
          {k.schluessel === 'anteil' && <div className="portal-muted" style={{ fontSize: '0.75rem' }}>{(es.data ?? []).map((e) => `${e.kuerzel} ${k.anteile[e.id] ?? 0} %`).join(', ')}</div>}</> }] as Spalte<Kostenart>[]),
        { titel: '§ 35a', wert: (k) => (k.p35a ? 'ja' : '') },
        { titel: 'Status', wert: (k) => (k.aktiv ? '' : <ObjectStatus state="Critical">inaktiv</ObjectStatus>) },
      ]} />
      {dialog && <KostenartDialog k={dialog} einheiten={es.data ?? []} zaehler={(zs.data ?? []).filter((z) => !z.haupt_id)} onClose={(neu) => { setDialog(null); if (neu) ks.reload(); }} />}
    </Section>
  );
}

function KostenartDialog({ k, einheiten, zaehler, onClose }: { k: Partial<Kostenart>; einheiten: Einheit[]; zaehler: Zaehler[]; onClose: (neu: boolean) => void }) {
  // selbst bewohnt: nichts wird verteilt – Schlüssel und Umlage bleiben unsichtbar
  const eigen = useEigen();
  const [f, setF] = useState({
    bezeichnung: k.bezeichnung ?? '', umlagefaehig: k.umlagefaehig ?? true, schluessel: k.schluessel ?? 'flaeche', zaehler_id: k.zaehler_id ?? null as number | null,
    grundanteil: zahlText(k.grundanteil ?? 0), rest_einheit_id: k.rest_einheit_id ?? null as number | null, gemeinsam_schluessel: k.gemeinsam_schluessel ?? 'flaeche', anteile: Object.fromEntries(einheiten.map((e) => [e.id, zahlText(k.anteile?.[e.id] ?? 0)])) as Record<number, string>,
    p35a: k.p35a ?? false, sort: k.sort ?? 0, aktiv: k.aktiv ?? true,
  });
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => setFehler(null), [f.schluessel]);
  async function sichern() {
    try {
      const body = { ...f, grundanteil: zahl(f.grundanteil), anteile: Object.fromEntries(Object.entries(f.anteile).map(([id, p]) => [id, zahl(p)])) };
      if (k.id) await api.put(`${M}/kostenarten/${k.id}`, body); else await api.post(`${M}/kostenarten`, body);
      toast('Kostenart gesichert'); onClose(true);
    } catch (x) { setFehler((x as Error).message); }
  }
  const summeAnteile = Object.values(f.anteile).reduce((s, p) => s + zahl(p), 0);
  return (
    <Dialog open headerText={k.id ? `Kostenart ${k.bezeichnung}` : 'Kostenart anlegen'} style={{ width: DIALOG_BREITE.M }} onClose={() => onClose(false)}
      footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!f.bezeichnung.trim()} onClick={sichern}>Sichern</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <TextField label="Bezeichnung" required value={f.bezeichnung} onChange={(x) => setF({ ...f, bezeichnung: x })} />
        {!eigen && <AuswahlFeld label="Verteilerschlüssel" value={f.schluessel} optionen={SCHLUESSEL} onChange={(x) => setF({ ...f, schluessel: x ?? 'flaeche' })} />}
        {!eigen && <CheckField label="Umlagefähig (Betriebskosten nach BetrKV)" checked={f.umlagefaehig} onChange={(x) => setF({ ...f, umlagefaehig: x })} />}
        <CheckField label="Haushaltsnahe Dienstleistung (§ 35a EStG) ausweisen" checked={f.p35a} onChange={(x) => setF({ ...f, p35a: x })} />
        {!eigen && f.schluessel === 'verbrauch' && <AuswahlFeld label="Hauptzähler" required value={f.zaehler_id} leer="" onChange={(x) => setF({ ...f, zaehler_id: x })}
          optionen={zaehler.map((z) => ({ key: z.id, text: z.bezeichnung }))} />}
        {!eigen && f.schluessel === 'verbrauch' && <ZahlFeld label="Grundkosten nach Wohnfläche" einheit="%" value={f.grundanteil} onChange={(x) => setF({ ...f, grundanteil: x })} />}
        {!eigen && f.schluessel === 'verbrauch' && <AuswahlFeld label="Hauptzähler minus Unterzähler gehört" value={f.rest_einheit_id} leer="allen (gemeinsamer Verbrauch)"
          onChange={(x) => setF({ ...f, rest_einheit_id: x })} optionen={einheiten.map((e) => ({ key: e.id, text: `${e.kuerzel} (Differenzmessung)` }))} />}
        {!eigen && f.schluessel === 'verbrauch' && <AuswahlFeld label="Gemeinsamen Verbrauch teilen" value={f.gemeinsam_schluessel} optionen={GEMEINSAM}
          onChange={(x) => setF({ ...f, gemeinsam_schluessel: x ?? 'flaeche' })} />}
        {!eigen && f.schluessel === 'anteil' && einheiten.map((e) => <ZahlFeld key={e.id} label={`Anteil ${e.kuerzel}`} einheit="%" value={f.anteile[e.id] ?? '0'} onChange={(x) => setF({ ...f, anteile: { ...f.anteile, [e.id]: x } })} />)}
        <CheckField label="Aktiv (bei neuen Kosten wählbar)" checked={f.aktiv} onChange={(x) => setF({ ...f, aktiv: x })} />
      </FormGrid>
      {!eigen && f.schluessel === 'verbrauch' && <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.75rem' }}>
        Verteilt nach dem Verbrauch der Unterzähler je Wohnung. Gemeinsamer Verbrauch – Gemeinschaftszähler (Zähler ohne Wohnung, z. B. Waschküche, Keller, Heizungsstrom;
        liegt er hinter dem Zähler einer Wohnung, wird er dort abgezogen) und was der Hauptzähler mehr anzeigt – wird nach Fläche, Personen oder zu gleichen Teilen geteilt.
        Bei einer Differenzmessung (nur eine Wohnung hat einen Unterzähler) gehört der Rest des Hauptzählers der anderen Wohnung.
        Grundkosten (z. B. 30 % bei Heizkosten) werden vorab nach Wohnfläche verteilt.
      </MessageStrip>}
      {!eigen && f.schluessel === 'anteil' && Math.abs(summeAnteile - 100) > 0.01 && <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.75rem' }}>Die Anteile ergeben {zahlText(summeAnteile)} % statt 100 %.</MessageStrip>}
      {k.id && <div style={{ marginTop: '0.75rem' }}><ChangeHistoryButton objectType="KOSTENART" objectKey={k.bezeichnung!} /></div>}
    </Dialog>
  );
}

// ------------------------------------------------------------------ Haus
interface Objekt {
  id: number; bezeichnung: string; nutzung: 'vermietet' | 'eigen'; strasse: string | null; plz: string | null; ort: string | null; vermieter: string | null;
  vermieter_anschrift: string | null; iban: string | null; paperless_tag: string; sort: number;
}
const NUTZUNG = [
  { key: 'vermietet' as const, text: 'Vermietet (Mieter, Mieteinnahmen, Nebenkostenabrechnung)' },
  { key: 'eigen' as const, text: 'Selbst bewohnt (nur Verträge, Verbräuche und Kosten dokumentieren)' },
];
function Haus() {
  const can = useCan();
  const { haeuser, neuLaden } = useHaus();
  const zugriff = useZugriff();
  const o = useLoad(() => api.get<Objekt>(`${M}/objekt`), []);
  const [f, setF] = useState<Objekt | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [neu, setNeu] = useState(false);
  const [loeschen, setLoeschen] = useState(false);
  useEffect(() => { if (o.data) setF(o.data); }, [o.data]);
  if (!f) return null;
  const ro = !can(EDIT);
  const eigen = f.nutzung === 'eigen';
  const set = (k: keyof Objekt) => (v: string) => setF({ ...f, [k]: v });
  async function sichern() {
    try {
      await api.put(`${M}/objekt`, f); toast('Haus gesichert');
      // Name oder Nutzung geändert: Auswahl und Apps neu aufbauen
      if (f!.bezeichnung !== o.data?.bezeichnung || f!.nutzung !== o.data?.nutzung) await neuLaden(f!.id); else o.reload();
    } catch (e) { setFehler((e as Error).message); }
  }
  async function entfernen(reason: string) {
    setLoeschen(false);
    try { await api.del(`${M}/haeuser/${f!.id}`, { reason }); toast('Haus gelöscht'); await neuLaden(haeuser.find((h) => h.id !== f!.id)?.id); } catch (e) { setFehler((e as Error).message); }
  }
  return (
    <Section title="Haus" actions={<>
      <ChangeHistoryButton objectType="MIETOBJEKT" objectKey={String(f.id)} />
      {!ro && haeuser.length > 1 && <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Haus löschen</Button>}
      {!ro && <Button icon="add" onClick={() => setNeu(true)}>Weiteres Haus</Button>}
      {!ro && <Button design="Emphasized" onClick={sichern}>Sichern</Button>}
    </>}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <TextField label="Bezeichnung" required readonly={ro} value={f.bezeichnung} onChange={set('bezeichnung')} />
        {ro ? <TextField label="Nutzung" readonly value={NUTZUNG.find((n) => n.key === f.nutzung)?.text ?? ''} onChange={() => {}} />
          : <AuswahlFeld label="Nutzung" value={f.nutzung} optionen={NUTZUNG} onChange={(x) => setF({ ...f, nutzung: x ?? 'vermietet' })} />}
        <TextField label="Straße" readonly={ro} value={f.strasse} onChange={set('strasse')} />
        <TextField label="PLZ" readonly={ro} value={f.plz} onChange={set('plz')} />
        <TextField label="Ort" readonly={ro} value={f.ort} onChange={set('ort')} />
        {!eigen && <TextField label="Vermieter (Absender der Abrechnung)" readonly={ro} value={f.vermieter} onChange={set('vermieter')} />}
        {!eigen && <TextField label="IBAN für Nachzahlungen" readonly={ro} value={f.iban} onChange={set('iban')} />}
        {!eigen && <TextField label="Anschrift des Vermieters" wide multiline readonly={ro} value={f.vermieter_anschrift} onChange={set('vermieter_anschrift')} />}
        <TextField label="Paperless-Schlagwort für neue Belege" readonly={ro} value={f.paperless_tag} onChange={set('paperless_tag')} placeholder="Nebenkosten" />
        {haeuser.length > 1 && <ZahlFeld label="Reihenfolge in der Hausauswahl" einheit="" value={String(f.sort)} onChange={(x) => setF({ ...f, sort: Math.round(zahl(x)) })} />}
      </FormGrid>
      <p className="portal-muted" style={{ fontSize: '0.8rem' }}>
        {eigen ? 'Selbst bewohnt: Zähler, Ablesungen, Versorgungsverträge und laufende Kosten werden dokumentiert; Mieteinnahmen und Nebenkostenabrechnung gibt es dafür nicht. '
          : ''}
        Belege mit diesem Schlagwort, die noch keiner Kostenposition zugeordnet sind, stehen unter Laufende Kosten → „Aus Paperless übernehmen“.
        Zugang und Ablageregeln: Administration → Schnittstellen → Paperless → „Paperless-ngx Vermietung“.
      </p>
      {!ro && !zugriff.eingeschraenkt && <HausTagsAbgleich />}
      {neu && <HausNeuDialog onClose={async (id) => { setNeu(false); if (id) await neuLaden(id); }} />}
      <ConfirmDialog open={loeschen} danger askReason title={`Haus „${f.bezeichnung}“ löschen`} confirmText="Löschen"
        text="Nur möglich, solange das Haus keine Wohnungen, Zähler und Kosten hat." onConfirm={entfernen} onCancel={() => setLoeschen(false)} />
    </Section>
  );
}

/** weiteres Haus anlegen – z. B. das eigene Wohnhaus nur zur Dokumentation von Verträgen und Verbräuchen */
function HausNeuDialog({ onClose }: { onClose: (id: number | null) => void }) {
  const [f, setF] = useState({ bezeichnung: '', nutzung: 'eigen' as Objekt['nutzung'], strasse: '', plz: '', ort: '' });
  const [fehler, setFehler] = useState<string | null>(null);
  async function sichern() {
    try { const r = await api.post<{ id: number }>(`${M}/haeuser`, f); toast('Haus angelegt'); onClose(r.id); } catch (e) { setFehler((e as Error).message); }
  }
  return (
    <Dialog open headerText="Weiteres Haus anlegen" style={{ width: DIALOG_BREITE.M }} onClose={() => onClose(null)}
      footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!f.bezeichnung.trim()} onClick={sichern}>Anlegen</Button><Button onClick={() => onClose(null)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <TextField label="Bezeichnung" required value={f.bezeichnung} onChange={(x) => setF({ ...f, bezeichnung: x })} placeholder="Unser Wohnhaus" />
        <AuswahlFeld label="Nutzung" value={f.nutzung} optionen={NUTZUNG} onChange={(x) => setF({ ...f, nutzung: x ?? 'eigen' })} />
        <TextField label="Straße" value={f.strasse} onChange={(x) => setF({ ...f, strasse: x })} />
        <TextField label="PLZ" value={f.plz} onChange={(x) => setF({ ...f, plz: x })} />
        <TextField label="Ort" value={f.ort} onChange={(x) => setF({ ...f, ort: x })} />
      </FormGrid>
      <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.75rem' }}>
        Das neue Haus bekommt die Kostenarten des ersten Hauses als Vorlage. Danach oben in jeder App das Haus wählen und Zähler, Versorgungsverträge und Kosten erfassen.
      </MessageStrip>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Zugriff je Haus bzw. Wohnung
interface ZEintrag { user_id: string; name: string; username: string; aktiv: boolean; ganzesHaus: boolean; einheiten: number[] }
interface ZDaten { eintraege: ZEintrag[]; benutzer: { id: string; name: string; username: string; beschraenkt: boolean }[] }

/**
 * Wer darf auf dieses Haus bzw. einzelne Wohnungen zugreifen (20.12.2026): Benutzer ohne Eintrag sehen alle Häuser; mit Eintrag
 * nur die eingetragenen – mit Wohnung nur deren Zähler (und die Zähler des Hauses), Versorgungsverträge, Mietverhältnis und
 * eigene Nebenkostenabrechnung. Was jemand darf, bleibt Sache seiner Rolle.
 */
function ZugriffPflege() {
  const z = useLoad(() => api.get<ZDaten>(`${M}/zugriff`), []);
  const es = useLoad(() => api.get<Einheit[]>(`${M}/einheiten`), []);
  const [dialog, setDialog] = useState<Partial<ZEintrag> | null>(null);
  const kuerzel = (ids: number[]) => ids.map((id) => es.data?.find((e) => e.id === id)?.kuerzel ?? '?').join(', ');
  return (
    <Section title="Zugriff auf dieses Haus" count={z.data?.eintraege.length} flush
      actions={<Button icon="add" design="Emphasized" onClick={() => setDialog({ ganzesHaus: false, einheiten: [] })}>Benutzer berechtigen</Button>}>
      {z.error && <MessageStrip design="Negative" hideCloseButton>{z.error}</MessageStrip>}
      <Tabelle<ZEintrag> schluessel={(e) => e.user_id} zeilen={z.data?.eintraege ?? []} leer="Niemand ist auf dieses Haus beschränkt" onZeile={(e) => setDialog(e)} spalten={[
        { titel: 'Benutzer', wert: (e) => <>{e.name}<div className="portal-muted" style={{ fontSize: '0.75rem' }}>{e.username}</div></> },
        { titel: 'Zugriff auf', wert: (e) => (e.ganzesHaus ? <ObjectStatus state="Positive">ganzes Haus</ObjectStatus> : <ObjectStatus state="Information">Wohnung {kuerzel(e.einheiten)}</ObjectStatus>) },
        { titel: 'Status', wert: (e) => (e.aktiv ? '' : <ObjectStatus state="Critical">Benutzer inaktiv</ObjectStatus>) },
      ]} />
      <p className="portal-muted" style={{ fontSize: '0.8rem', padding: '0 0.75rem' }}>
        Benutzer ohne Eintrag sehen in der Vermietung alle Häuser. Wer hier eingetragen ist, sieht nur noch seine Häuser bzw. Wohnungen –
        bei einer Wohnung: ihre Zähler und die Zähler des Hauses ohne Wohnung (ansehen und ablesen), die Versorgungsverträge dazu,
        das eigene Mietverhältnis mit den Mieteingängen und den eigenen Anteil der Nebenkostenabrechnung. Was er ansehen oder ändern darf,
        regelt weiter seine Rolle (z. B. „Zähler anlegen und Zählerstände erfassen“).
      </p>
      {dialog && <ZugriffDialog e={dialog} daten={z.data} einheiten={es.data ?? []} onClose={(neu) => { setDialog(null); if (neu) z.reload(); }} />}
    </Section>
  );
}

function ZugriffDialog({ e, daten, einheiten, onClose }: { e: Partial<ZEintrag>; daten: ZDaten | null; einheiten: Einheit[]; onClose: (neu: boolean) => void }) {
  const [f, setF] = useState({ user_id: e.user_id ?? null as string | null, ganzesHaus: e.ganzesHaus ?? false, einheiten: e.einheiten ?? [] });
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const benutzer = (daten?.benutzer ?? []).filter((u) => e.user_id ? u.id === e.user_id : !daten?.eintraege.some((x) => x.user_id === u.id));
  const neu = !e.user_id && f.user_id && !benutzer.find((u) => u.id === f.user_id)?.beschraenkt;
  async function sichern(leeren = false) {
    setBusy(true); setFehler(null);
    try {
      const r = await api.put<{ text: string }>(`${M}/zugriff/${f.user_id}`, leeren ? { ganzesHaus: false, einheiten: [] } : { ganzesHaus: f.ganzesHaus, einheiten: f.ganzesHaus ? [] : f.einheiten });
      toast(r.text, 5000); onClose(true);
    } catch (x) { setFehler((x as Error).message); } finally { setBusy(false); }
  }
  const umschalten = (id: number, an: boolean) => setF({ ...f, einheiten: an ? [...f.einheiten, id] : f.einheiten.filter((x) => x !== id) });
  return (
    <Dialog open headerText={e.user_id ? `Zugriff – ${e.name}` : 'Benutzer berechtigen'} style={{ width: DIALOG_BREITE.M }} onClose={() => onClose(false)}
      footer={<FussLeiste startContent={e.user_id ? <Button design="Transparent" icon="delete" disabled={busy} onClick={() => sichern(true)}>Zugriff entfernen</Button> : undefined}
        endContent={<><Button design="Emphasized" disabled={busy || !f.user_id || (!f.ganzesHaus && !f.einheiten.length)} onClick={() => sichern()}>Sichern</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <AuswahlFeld label="Benutzer" required value={f.user_id} onChange={(x) => setF({ ...f, user_id: x })}
          optionen={benutzer.map((u) => ({ key: u.id, text: `${u.name} (${u.username})` }))} />
        <CheckField label="Ganzes Haus" checked={f.ganzesHaus} onChange={(x) => setF({ ...f, ganzesHaus: x })} />
        {!f.ganzesHaus && einheiten.map((w) => <CheckField key={w.id} label={`Wohnung ${w.kuerzel} – ${w.bezeichnung}`} checked={f.einheiten.includes(w.id)} onChange={(x) => umschalten(w.id, x)} />)}
      </FormGrid>
      {!e.user_id && <p className="portal-muted" style={{ fontSize: '0.8rem' }}>
        {benutzer.length ? 'Zur Auswahl stehen Benutzer mit der Rolle „Mieter“.' : 'Kein weiterer Benutzer mit der Rolle „Mieter“ vorhanden.'} Die Rolle vergibst du unter Administration → Benutzer.
      </p>}
      {neu && <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.75rem' }}>
        Dieser Benutzer sieht bisher alle Häuser. Mit dem Sichern sieht er in der Vermietung nur noch, was hier eingetragen ist.
      </MessageStrip>}
    </Dialog>
  );
}

// ------------------------------------------------------------------ Haus-Tags in Paperless
interface TagAbgleich {
  pruefen: boolean; text: string;
  haeuser: { haus: string; tag: string; tagVorhanden: boolean; dokumente: number; ohneTag: number; gesetzt: number; fehler: string[] }[];
  ohneHaus: { id: number; titel: string; datum: string; korrespondent: string }[];
}
/**
 * Haus-Tags in Paperless (22.12.2026): je Haus ein Tag mit dem Namen des Hauses. „Prüfen“ zeigt, was fehlt; „Tags setzen“ legt fehlende
 * Tags an und hängt sie an alle im Portal verknüpften Dokumente (Kosten, Abrechnungen, Versorgungsverträge). Wiederholbar.
 * Neue Ablagen aus dem Portal bekommen den Tag automatisch. Nur ohne Beschränkung auf Häuser oder Wohnungen.
 */
function HausTagsAbgleich() {
  const [e, setE] = useState<TagAbgleich | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [frage, setFrage] = useState(false);
  async function lauf(pruefen: boolean) {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<TagAbgleich>(`${M}/paperless/haus-tags`, { pruefen });
      setE(r);
      if (!pruefen) toast(r.text, 6000);
    } catch (x) { setFehler((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <div style={{ marginTop: '1rem', borderTop: '1px solid var(--sapList_BorderColor)', paddingTop: '0.75rem' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <strong>Haus-Tags in Paperless</strong>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <Button design="Transparent" icon="search" disabled={busy} onClick={() => lauf(true)}>Prüfen</Button>
          <Button icon="tag" disabled={busy || !e || e.haeuser.every((h) => !h.ohneTag)} onClick={() => setFrage(true)}>Tags setzen</Button>
        </div>
      </div>
      <p className="portal-muted" style={{ fontSize: '0.8rem', margin: '0.25rem 0 0.5rem' }}>
        Jedes Haus hat in Paperless einen Tag mit seinem Namen. Neue Ablagen bekommen ihn automatisch; hier werden fehlende Tags angelegt und an alle
        bisher verknüpften Belege gehängt. Der Abruf eines Dokuments prüft zusätzlich im Portal, ob es zu einem Haus gehört, das man sehen darf.
      </p>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {e && (
        <>
          <MessageStrip design={e.pruefen ? 'Information' : 'Positive'} hideCloseButton style={{ marginBottom: '0.5rem' }}>{e.text}</MessageStrip>
          <div className="portal-tabrahmen"><table className="portal-small" style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr>{['Haus', 'Tag', 'verknüpfte Dokumente', 'ohne Tag', e.pruefen ? '' : 'gesetzt'].map((h) => <th key={h} style={{ textAlign: 'left', padding: '0.2rem 0.5rem' }}>{h}</th>)}</tr></thead>
            <tbody>
              {e.haeuser.map((h) => (
                <tr key={h.haus}>
                  <td style={{ padding: '0.2rem 0.5rem' }}>{h.haus}</td>
                  <td style={{ padding: '0.2rem 0.5rem' }}><ObjectStatus state={h.tagVorhanden ? 'Positive' : 'Critical'}>{h.tag}{h.tagVorhanden ? '' : ' (neu)'}</ObjectStatus></td>
                  <td style={{ padding: '0.2rem 0.5rem' }}>{h.dokumente}</td>
                  <td style={{ padding: '0.2rem 0.5rem' }}>{h.ohneTag}</td>
                  <td style={{ padding: '0.2rem 0.5rem' }}>{e.pruefen ? '' : h.gesetzt}{h.fehler.length ? ` – ${h.fehler.join('; ')}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {e.ohneHaus.length > 0 && (
            <details style={{ marginTop: '0.5rem' }}>
              <summary>{e.ohneHaus.length}{e.ohneHaus.length >= 100 ? '+' : ''} Dokumente in Paperless ohne Haus-Tag (von Hand zuordnen)</summary>
              <ul className="portal-small">{e.ohneHaus.map((d) => <li key={d.id}>{d.id} – {d.titel}{d.datum ? ` (${d.datum})` : ''}{d.korrespondent ? `, ${d.korrespondent}` : ''}</li>)}</ul>
            </details>
          )}
        </>
      )}
      <ConfirmDialog open={frage} title="Haus-Tags in Paperless setzen" confirmText="Tags setzen"
        text={`Fehlende Haus-Tags werden in Paperless angelegt und an ${e?.haeuser.reduce((a, h) => a + h.ohneTag, 0) ?? 0} verknüpfte Dokumente gehängt. Andere Tags bleiben unverändert.`}
        onConfirm={() => { setFrage(false); void lauf(false); }} onCancel={() => setFrage(false)} />
    </div>
  );
}
