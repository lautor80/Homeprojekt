import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button, CheckBox, DatePicker, FlexBox, Label, Link, MessageStrip, ObjectStatus, Option, Panel, Select, Tab, TabContainer, Text,
} from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { FussLeiste } from '@core/components/DialogFuss';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ANLAGEN_HINWEIS, AnlagenRahmen } from '@core/components/AnlagenRahmen';
import { AppPage } from '@core/components/AppPage';
import { FormGrid, TextField } from '@core/components/FormFields';
import { download, PdfDialog } from '@core/components/PdfDialog';
import { einstellungLink } from '@core/einstellungen';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { TCO } from '../util';
import { AblageSymbol, dateienLesen } from '../vorstand/AnlageAblage';

const L = `${TCO}/lsvs`;
/** Einstieg ins LSVSnet – leitet zur Anmeldung weiter (die Anmeldeadresse selbst enthält einen Einmalwert und taugt nicht als Link) */
const LSVSNET_URL = 'https://lsvs-net.intelliverband.de/';
/** Adresse eines Dokuments am Lauf – L enthält bereits `/api` */
const anlageUrl = (id: number) => `${L}/anlagen/${id}`;

interface Summe { m: number; w: number; d: number; gesamt: number }
interface Vorschau {
  stichtag: string; pruefsumme: string; bestaetigung: string; paperless: boolean; laeufe_zum_stichtag: number;
  kopf: { schluessel: string; nummer: string; bezeichnung: string; ansprechpartner: string; fachverband: string };
  zeilen: { jahrgang: number; m: number; w: number; d: number }[];
  summe: Summe;
  hinweise: { adrnr: string; name: string; grund: string }[];
  fehlt: string[];
}
interface Anlage { id: number; dateiname: string; groesse: number; url: string | null; paperless_id: number | null; ablage_fehler: string | null; erstellt_von: string | null }
interface Lauf {
  anlagen: Anlage[];
  id: number; stichtag: string; erstellt_am: string; erstellt_von: string; dateiname: string; summe: Summe; nicht_gemeldet: number;
  vereinsnr: string; paperless_id: number | null; paperless_am: string | null;
}

const dat = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const zeit = (ts: string) => new Date(ts).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
const dokid = (id: number) => String(id).padStart(6, '0');

const SPALTEN: AnalyticalTableColumnDefinition[] = [
  { Header: 'Jahrgang', accessor: 'jahrgang', width: 110 },
  { Header: 'männlich', accessor: 'm', hAlign: 'End' },
  { Header: 'weiblich', accessor: 'w', hAlign: 'End' },
  { Header: 'divers', accessor: 'd', hAlign: 'End' },
  { Header: 'gesamt', id: 'gesamt', hAlign: 'End', accessor: (r: Record<string, unknown>) => { const z = r as unknown as { m: number; w: number; d: number }; return z.m + z.w + z.d; } },
];

/** Assistent „Bestandsmeldung“ im LSVSnet (Stand Dezember 2026): was je Schritt zu tun ist */
const LSVSNET_SCHRITTE: { titel: string; text: string }[] = [
  { titel: 'Vereinsdaten', text: 'Gründungsdatum, Register, Gemeinnützigkeit (Bescheid gültig bis), Adresse und Kontakt prüfen und bei Bedarf berichtigen.' },
  { titel: 'Funktionärsdaten', text: 'Stimmt der Vorstand noch? Neue Funktionäre über das Plus anlegen, vorhandene über den Stift ändern.' },
  { titel: 'Jahrgangsauswahl', text: 'Unten bei „Bestandsdaten einlesen“ die XML-Datei des Laufs hochladen. Das setzt Jahrgänge und Zahlen und überschreibt bisher Eingegebenes. „Übernahme Vorjahr“ nicht benutzen – sie verwirft die Zahlen.' },
  { titel: 'A-Meldung', text: 'Alle Mitglieder je Jahrgang. Total, M und W mit den Zahlen hier vergleichen.' },
  { titel: 'Fachverbandsauswahl', text: 'Nur Tennis ist markiert.' },
  { titel: 'B-Meldung', text: 'Fachverband Tennis – gleiche Zahlen wie in der A-Meldung, weil alle Mitglieder zum Tennis zählen.' },
  { titel: 'Bestandsmeldung versenden', text: 'Sportart Tennis, Einverständnis zur Vereinssuche, Ansprechpartner mit Telefon und E-Mail. „Gelesen“ und die Richtigkeit anhaken, dann „Versenden“. Danach lässt sich die Meldung nicht mehr ändern.' },
  { titel: 'Ausdrucken', text: 'Den Ausdruck der versendeten Meldung sichern und im Reiter „Läufe“ unter „Bestätigung des LSVS“ ablegen – er geht nach Paperless.' },
];

/**
 * App „LSVS-Bestandsmeldung“: Übersicht zum Stichtag prüfen und ankreuzen, dann den Lauf erzeugen
 * (Austauschdatei für das LSVSnet, Ausdruck in Paperless). Reiter „Läufe“ mit allen erzeugten Dateien; am Lauf hängen die
 * Bestätigung des LSVS und weitere Dokumente oder Links (Anlagen-Rahmen, Ablage in Paperless).
 */
export function Bestandsmeldung() {
  const can = useCan();
  const navigate = useNavigate();
  const darf = { erzeugen: can('tco.lsvs:execute'), admin: can('tco.lsvs:admin') };
  const [tab, setTab] = useState<'neu' | 'laeufe'>('neu');
  const [stichtag, setStichtag] = useState('');
  const [v, setV] = useState<Vorschau | null>(null);
  const [laeufe, setLaeufe] = useState<Lauf[]>([]);
  /** Lauf, dessen Dokumente unter der Tabelle stehen; leer = der jüngste */
  const [laufId, setLaufId] = useState<number | null>(null);
  const rahmen = useRef<HTMLDivElement>(null);
  /** Büroklammer in der Zeile: Dokumente dieses Laufs unter der Tabelle zeigen und dorthin springen */
  const dokumenteZeigen = (id: number) => {
    setLaufId(id);
    requestAnimationFrame(() => rahmen.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };
  const [geprueft, setGeprueft] = useState(false);
  const [pdf, setPdf] = useState<{ url: string; titel: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const vorschauLaden = (s = stichtag) => {
    setBusy(true); setGeprueft(false);
    return api.get<Vorschau>(`${L}/vorschau${s ? `?stichtag=${s}` : ''}`)
      .then((r) => { setV(r); if (!s) setStichtag(r.stichtag); })
      .catch((e) => setError(e.message)).finally(() => setBusy(false));
  };
  const laeufeLaden = () => api.get<Lauf[]>(`${L}/laeufe`).then(setLaeufe).catch((e) => setError(e.message));
  useEffect(() => { vorschauLaden(''); laeufeLaden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const xml = (l: Lauf) => download(`${L}/laeufe/${l.id}/xml`, l.dateiname).catch((e) => setError((e as Error).message));

  async function erzeugen() {
    if (!v) return;
    setBusy(true); setError(null); setInfo(null);
    try {
      const r = await api.post<{ id: number; dateiname: string; text: string; paperless: { abgelegt: boolean; text: string; warnungen: string[] } }>(
        `${L}/laeufe`, { stichtag: v.stichtag, pruefsumme: v.pruefsumme, bestaetigt: geprueft });
      toast(r.text, 6000);
      setInfo([r.paperless.text, ...r.paperless.warnungen].join(' · '));
      await download(`${L}/laeufe/${r.id}/xml`, r.dateiname);
      await Promise.all([laeufeLaden(), vorschauLaden()]);
      setLaufId(r.id);
      setTab('laeufe');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function ablegen(l: Lauf) {
    setError(null);
    try {
      const r = await api.post<{ text: string; warnungen: string[] }>(`${L}/laeufe/${l.id}/paperless`, {});
      toast(r.text, 6000);
      if (r.warnungen.length) setInfo(r.warnungen.join(' · '));
      laeufeLaden();
    } catch (e) { setError((e as Error).message); }
  }

  const laufSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Lauf', accessor: 'id', width: 70 },
    { Header: 'Stichtag', accessor: 'stichtag', width: 110, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Erzeugt', accessor: 'erstellt_am', minWidth: 150, Cell: ({ row }: Cell) => `${zeit(row.original.erstellt_am)} · ${row.original.erstellt_von}` },
    { Header: 'Mitglieder', id: 'gesamt', width: 100, hAlign: 'End', accessor: (r: Record<string, unknown>) => (r as unknown as Lauf).summe.gesamt },
    { Header: 'm / w / d', id: 'mwd', width: 110, hAlign: 'End', accessor: (r: Record<string, unknown>) => { const l = r as unknown as Lauf; return `${l.summe.m} / ${l.summe.w} / ${l.summe.d}`; } },
    { Header: 'nicht gemeldet', accessor: 'nicht_gemeldet', width: 120, hAlign: 'End' },
    {
      Header: 'Paperless', id: 'pl', width: 150,
      Cell: ({ row }: Cell) => {
        const l = row.original as Lauf;
        if (l.paperless_id) return <ObjectStatus state="Positive">DOKID {dokid(l.paperless_id)}</ObjectStatus>;
        return darf.erzeugen ? <Link onClick={() => ablegen(l)}>Jetzt ablegen</Link> : <ObjectStatus state="Critical">nicht abgelegt</ObjectStatus>;
      },
    },
    {
      Header: 'Bestätigung', id: 'anlagen', width: 120,
      Cell: ({ row }: Cell) => {
        const l = row.original as Lauf;
        const n = l.anlagen.length;
        if (!n && !darf.erzeugen) return null;
        // genau ein Dokument: die Büroklammer öffnet es direkt; sonst zeigt sie die Dokumente des Laufs unter der Tabelle
        const eins = n === 1 ? l.anlagen[0] : null;
        return (
          <Button design="Transparent" icon="attachment"
                  onClick={() => (eins ? window.open(anlageUrl(eins.id), '_blank', 'noopener') : dokumenteZeigen(l.id))}
                  tooltip={eins ? `„${eins.dateiname}“ öffnen` : n ? `${n} Dokumente/Links zu Lauf ${l.id} – unter der Tabelle anzeigen` : `Bestätigung des LSVS zu Lauf ${l.id} ablegen`}
                  accessibleName={eins ? `Bestätigung zu Lauf ${l.id} öffnen: ${eins.dateiname}` : `Bestätigung und Dokumente zu Lauf ${l.id}`}>{n || undefined}</Button>
        );
      },
    },
    {
      Header: 'Dateien', id: 'aktion', width: 190,
      Cell: ({ row }: Cell) => {
        const l = row.original as Lauf;
        return (
          <FlexBox style={{ gap: '0.25rem' }}>
            <Button design="Transparent" icon="download" onClick={() => xml(l)} tooltip={l.dateiname}>XML</Button>
            <Button design="Transparent" icon="pdf-attachment" onClick={() => setPdf({ url: `${L}/laeufe/${l.id}/pdf`, titel: `LSVS-Bestandsmeldung ${l.stichtag.slice(0, 4)} (Lauf ${l.id})` })}>Ausdruck</Button>
          </FlexBox>
        );
      },
    },
  ];

  const bereit = !!v && !v.fehlt.length && v.summe.gesamt > 0;
  const lauf = laeufe.find((l) => l.id === laufId) ?? laeufe[0] ?? null;

  return (
    <AppPage title="LSVS-Bestandsmeldung" subtitle="Jährliche Mitgliedermeldung an den Landessportverband für das Saarland (Austauschdatei für das LSVSnet)"
             actions={darf.admin ? <Button design="Transparent" icon="action-settings" tooltip="Einstellungen (Administration → Einstellungen → TC Oberthal → Mitglieder → LSVS-Bestandsmeldung)" onClick={() => navigate(einstellungLink('tco', 'lsvs'))} /> : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {info && <MessageStrip design="Information" onClose={() => setInfo(null)} style={{ marginBottom: '0.5rem' }}>{info}</MessageStrip>}
      <TabContainer onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key as typeof tab)}>
        <Tab data-key="neu" text="Neue Meldung" icon="add-document" selected={tab === 'neu'}>
          <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem 1.5rem', marginBottom: '0.75rem' }}>
            <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}>
              <Label>Stichtag</Label>
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={stichtag}
                          onChange={(e) => { if (e.detail.value) { setStichtag(e.detail.value); vorschauLaden(e.detail.value); } }} />
            </FlexBox>
            {v && <Text><b>{v.summe.gesamt}</b> Mitglieder · {v.summe.m} männlich · {v.summe.w} weiblich · {v.summe.d} divers</Text>}
            <Button icon="refresh" design="Transparent" tooltip="Übersicht neu laden" onClick={() => vorschauLaden()} />
          </FlexBox>

          {v && v.fehlt.length > 0 && (
            <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
              Es fehlt: {v.fehlt.join(', ')} –{' '}
              {darf.admin ? <Link onClick={() => navigate(einstellungLink('tco', 'lsvs'))}>in den Einstellungen eintragen</Link> : 'bitte die Administration bitten, es einzutragen'}.
            </MessageStrip>
          )}
          {v && v.laeufe_zum_stichtag > 0 && (
            <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
              Zu diesem Stichtag gibt es schon {v.laeufe_zum_stichtag} Lauf{v.laeufe_zum_stichtag === 1 ? '' : 'e'} (Reiter „Läufe“). Ein neuer Lauf ersetzt im LSVSnet nichts – dort zählt die zuletzt hochgeladene Datei.
            </MessageStrip>
          )}

          <Panel headerText="1. Übersicht prüfen" fixed>
            {v && (
              <Text style={{ display: 'block', marginBottom: '0.5rem' }}>
                Vereinsnummer {v.kopf.nummer || '–'} · {v.kopf.bezeichnung} · Ansprechpartner {v.kopf.ansprechpartner || '–'} ·
                Fachverband {v.kopf.fachverband || '–'} (Tennis) · Software {v.kopf.schluessel || '–'}
              </Text>
            )}
            <ResponsiveTable minRows={1} columns={SPALTEN} data={v?.zeilen ?? []} visibleRows={Math.min(Math.max(v?.zeilen.length ?? 1, 1), 15)} loading={busy}
                             noDataText="Keine Mitglieder zum Stichtag" />
            {v && v.hinweise.length > 0 && (
              <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.75rem' }}>
                {v.hinweise.length} Mitglied{v.hinweise.length === 1 ? '' : 'er'} werden nicht gemeldet, weil Angaben fehlen – vor dem Erzeugen im Mitgliederstamm ergänzen:
                <ul style={{ margin: '0.25rem 0 0', paddingLeft: '1.25rem' }}>
                  {v.hinweise.map((h) => (
                    <li key={h.adrnr}><Link onClick={() => navigate(`/tco/mitglieder?adrnr=${h.adrnr}`)}>{h.name}</Link> – {h.grund}</li>
                  ))}
                </ul>
              </MessageStrip>
            )}
            <FlexBox style={{ marginTop: '0.75rem' }}>
              <Button icon="pdf-attachment" disabled={!v} onClick={() => v && setPdf({ url: `${L}/vorschau/pdf?stichtag=${v.stichtag}`, titel: `Voransicht LSVS-Bestandsmeldung ${v.stichtag.slice(0, 4)}` })}>Voransicht Ausdruck</Button>
            </FlexBox>
          </Panel>

          {darf.erzeugen && (
            <Panel headerText="2. Bestätigen und Datei erzeugen" fixed style={{ marginTop: '0.75rem' }}>
              <CheckBox checked={geprueft} disabled={!bereit} onChange={(e) => setGeprueft(e.target.checked)} wrappingType="Normal"
                        text={v?.bestaetigung ?? 'Ich habe die Übersicht geprüft.'} />
              <Text className="portal-muted portal-small" style={{ display: 'block', margin: '0.25rem 0 0.75rem' }}>
                Erzeugt einen Lauf mit der XML-Datei (Download startet sofort){v?.paperless ? ' und legt den Ausdruck in Paperless ab' : ' – Paperless ist nicht eingerichtet, der Ausdruck wird nicht abgelegt'}.
                Hochladen im <Link href={LSVSNET_URL} target="_blank">LSVSnet</Link> unter Bestandserhebung, Schritt 3 – siehe „3. Im LSVSnet melden“.
              </Text>
              <FussLeiste endContent={<Button design="Emphasized" icon="upload-to-cloud" loading={busy} disabled={!bereit || !geprueft} onClick={erzeugen}>Lauf erzeugen</Button>} />
            </Panel>
          )}

          <Panel headerText="3. Im LSVSnet melden (8 Schritte)" collapsed style={{ marginTop: '0.75rem' }}>
            <Text style={{ display: 'block', marginBottom: '0.5rem' }}>
              Melde dich im LSVSnet an (<Link href={LSVSNET_URL} target="_blank" rel="noreferrer">lsvs-net.intelliverband.de</Link>) und
              öffne <b>Bestandserhebung → Bestandsmeldung</b>. <b>Weiter</b> und <b>Zurück</b> speichern den jeweiligen Schritt.
            </Text>
            <ol className="portal-small" style={{ margin: 0, paddingLeft: '1.25rem', lineHeight: 1.6 }}>
              {LSVSNET_SCHRITTE.map((x) => <li key={x.titel}><b>{x.titel}:</b> {x.text}</li>)}
            </ol>
            {v && (
              <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.75rem' }}>
                Zum Vergleich in Schritt 4 und 6: Total <b>{v.summe.gesamt}</b> · M <b>{v.summe.m}</b> · W <b>{v.summe.w}</b>
                {v.summe.d > 0 && <> · divers {v.summe.d} – das LSVSnet zeigt nur die Spalten M und W, prüfe dort die Gesamtzahl</>}.
              </MessageStrip>
            )}
          </Panel>
        </Tab>

        <Tab data-key="laeufe" text={`Läufe (${laeufe.length})`} icon="history" selected={tab === 'laeufe'}>
          <ResponsiveTable minRows={1} columns={laufSpalten} data={laeufe} visibleRows={Math.min(Math.max(laeufe.length, 1), 15)} noDataText="Noch keine Läufe erzeugt" />
          <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
            XML-Datei im <Link href={LSVSNET_URL} target="_blank">LSVSnet</Link> unter Bestandserhebung, Schritt 3 hochladen.
          </Text>
          {tab === 'laeufe' && lauf && (
            <div ref={rahmen} style={{ marginTop: '1rem', maxWidth: '48rem' }}>
              {laeufe.length > 1 && (
                <FlexBox alignItems="Center" style={{ gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <Label for="lsvs-lauf">Dokumente zu</Label>
                  <Select id="lsvs-lauf" accessibleName="Lauf, zu dem die Bestätigung gehört" onChange={(e) => setLaufId(Number((e.detail.selectedOption as HTMLElement).dataset.id))}>
                    {laeufe.map((l) => <Option key={l.id} data-id={l.id} selected={l.id === lauf.id}>Lauf {l.id} · Stichtag {dat(l.stichtag)}</Option>)}
                  </Select>
                </FlexBox>
              )}
              <AnlagenRahmen titel="Bestätigung des LSVS" ablageTitel={`LSVS-Bestandsmeldung ${lauf.stichtag.slice(0, 4)} (Lauf ${lauf.id})`} leer="Noch keine Bestätigung abgelegt."
                anlagen={lauf.anlagen.map((a) => ({
                  key: a.id, name: a.dateiname, href: anlageUrl(a.id), link: !!a.url, groesse: a.groesse, symbol: <AblageSymbol a={a} />, info: a.erstellt_von,
                  entfernen: darf.erzeugen ? async () => { const r = await api.del<{ text: string }>(`${L}/anlagen/${a.id}`); await laeufeLaden(); return r.text; } : null,
                }))}
                hochladen={darf.erzeugen ? async (files) => { const r = await api.post<{ text: string }>(`${L}/laeufe/${lauf.id}/anlagen`, { dateien: await dateienLesen(files) }); await laeufeLaden(); return r.text; } : null}
                verknuepfen={darf.erzeugen ? async (url, bezeichnung) => { const r = await api.post<{ text: string }>(`${L}/laeufe/${lauf.id}/links`, { url, bezeichnung }); await laeufeLaden(); return r.text; } : null}
                hinweis={`${ANLAGEN_HINWEIS} Lege hier die Bestätigung ab, die du nach dem Hochladen im LSVSnet bekommst – sie gehört zu Lauf ${lauf.id}.`} />
            </div>
          )}
        </Tab>
      </TabContainer>

      {pdf && <PdfDialog url={pdf.url} title={pdf.titel} filename={`${pdf.titel.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.pdf`} onClose={() => setPdf(null)} />}
    </AppPage>
  );
}

/** Kapitel „LSVS-Bestandsmeldung“ der App Einstellungen: Kopfangaben der Austauschdatei */
export function LsvsKapitel() {
  interface Cfg { lsvs_vereinsnr: string | null; lsvs_ansprechpartner: string; lsvs_fachverband: string; lsvs_schluessel: string }
  const [c, setC] = useState<Cfg | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<Cfg>(`${L}/einstellungen`).then(setC).catch((e) => setError((e as Error).message)); }, []);
  const s = (k: keyof Cfg) => (x: string) => c && setC({ ...c, [k]: x });
  async function sichern() {
    if (!c) return;
    setError(null);
    try { await api.put(`${L}/einstellungen`, c); toast('Einstellungen gesichert'); } catch (e) { setError((e as Error).message); }
  }
  return (
    <div style={{ maxWidth: '48rem' }}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Kopf der Austauschdatei für das LSVSnet (DOSB-Schnittstelle „SV-LSB“). Die Vereinsnummer ist die Vereinskennziffer, mit der sich der Verein im LSVSnet anmeldet.
      </MessageStrip>
      {c && (
        <FormGrid>
          <TextField label="Vereinsnummer beim LSVS" required value={c.lsvs_vereinsnr ?? ''} onChange={s('lsvs_vereinsnr')} />
          <TextField label="Ansprechpartner für Rückfragen" required value={c.lsvs_ansprechpartner} onChange={s('lsvs_ansprechpartner')} />
          <TextField label="Fachverbandscode Tennis (DOSB-Funktionscodes)" required value={c.lsvs_fachverband} onChange={s('lsvs_fachverband')} placeholder="83" />
          <TextField label="Software-Schlüssel" required value={c.lsvs_schluessel} onChange={s('lsvs_schluessel')} placeholder="linear" />
        </FormGrid>
      )}
      <FussLeiste style={{ marginTop: '1rem' }} endContent={<Button design="Emphasized" icon="save" disabled={!c} onClick={sichern}>Sichern</Button>} />
    </div>
  );
}
