import { useEffect, useState, type ComponentType } from 'react';
import { Button, DatePicker, Input, MessageStrip, Option, Panel, SegmentedButton, SegmentedButtonItem, Select, Text } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, qs } from '../../api';
import { useLoad } from '../../components/useLoad';
import { FieldBox, FormGrid, TextField } from '../../components/FormFields';
import { FussLeiste } from '../../components/DialogFuss';
import { ChangeHistoryButton } from '../../components/ChangeHistory';
import { ResponsiveTable } from '../../components/ResponsiveTable';
import { Saeulen } from '../../components/Saeulen';
import { useFunktion } from '../../session';
import { toast } from '../../toast';
import { kurz, periodeText, STUFEN, verdichten, verlaufZeitraum, ZEITRAEUME, zeitraum, type StufeId, type ZeitraumId } from './claudeZeitraum';

/**
 * Kapitel „Claude-Verbrauch“ der App Einstellungen – je Anwendung getrennt (eigener Admin-Schlüssel, eigene Auswahl der
 * API-Schlüssel, eigene Daten). Jede Anwendung meldet das Kapitel in ihrem WebModule.einstellungen an:
 *   { id: 'claude', text: 'Claude-Verbrauch', …, permission: '<modul>.kiverbrauch:display', component: claudeVerbrauch(…) }
 * Server: server/src/routes/kiverbrauch.ts, Daten von Anthropic (Usage-API) und OpenAI (Costs-API), je mit Admin-Schlüssel.
 */
interface Summen { input: number; output: number; cache_schreiben: number; cache_lesen: number; summe: number; kosten: number | null; ohnePreis: number }
interface StartGuthaben { startDatum: string | null; startBetrag: number | null; aufladungSchwelle: number | null; aufladungZiel: number | null }
interface GuthabenEinstellung extends StartGuthaben {
  saisonZuschlag: number | null; saisonVon: number | null; saisonBis: number | null; eurKurs: number | null;
}
interface Prognose {
  stand: string; datenTage: number; jeTag: number; saison: { jeWoche: number; von: number; bis: number } | null;
  leerAm: string | null; aufladungAm: string | null; aufladungBetrag: number | null; tage: number | null; unsicher: boolean;
}
interface Guthaben { startDatum: string; startBetrag: number; verbraucht: number; aufgeladen: number; stand: number; aufladungen: { tag: string; betrag: number }[] }
type Anbieter = 'anthropic' | 'openai';
const ANBIETER: Record<Anbieter, string> = { anthropic: 'Claude', openai: 'OpenAI' };
interface Antwort {
  zugang: { openai: { adminKey: string; auswahl: string[]; abgerufenAm: string | null; fehler: string | null; ausgelassen: { id: string; name: string | null; kosten: number }[]; guthaben: StartGuthaben }; adminKey: string; apiKeys: string[]; abgerufenAm: string | null; fehler: string | null; guthaben: GuthabenEinstellung };
  darfPflegen: boolean;
  von: string; bis: string;
  /** wirksamer Kurs für die Anzeige in Euro (eigener Wert oder Vorgabe) */
  eurKurs: number;
  schluessel: (Summen & { anbieter: Anbieter; api_key_id: string; api_key_name: string | null })[];
  modelle: (Summen & { anbieter: Anbieter; modell: string })[];
  tage: { tag: string; summe: number; kosten: number }[];
  kosten: number;
  kostenJe: Record<Anbieter, number>;
  ohnePreis: string[];
  guthaben: Guthaben | null;
  prognose: Prognose | null;
  openaiGuthaben: Guthaben | null;
  openaiPrognose: Prognose | null;
}

const zahl = (n: number) => Math.round(n).toLocaleString('de-DE');
const datum = (d: string) => d.split('-').reverse().join('.');
/** USD: unter 1 $ vier Nachkommastellen (kleine Beträge sichtbar), sonst zwei */
const usd = (n: number | null | undefined) => n == null ? '–'
  : `${n.toLocaleString('de-DE', { minimumFractionDigits: Math.abs(n) < 1 && n !== 0 ? 4 : 2, maximumFractionDigits: Math.abs(n) < 1 && n !== 0 ? 4 : 2 })} $`;
const betragText = (n: number | null) => n == null ? '' : String(n).replace('.', ',');
/** „5,50“ / „1.000,50“ / „5.5“ → „5.50“ usw. für den Server; leer = null */
const betragWert = (t: string) => { const s = t.trim().replace(/\s|\$/g, ''); return !s ? null : s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s; };
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** Prognose als Satz: „reicht bis ca. 25.04.2027 (138 Tage)“ bzw. „Aufladung auf 20 $ voraussichtlich am …“ */
function prognoseText(p: Prognose, ziel: number | null): string {
  if (p.aufladungAm) return `nächste automatische Aufladung${ziel != null ? ` auf ${usd(ziel)}` : ''} voraussichtlich am ${datum(p.aufladungAm)} (in ${p.tage} Tagen, etwa ${usd(p.aufladungBetrag)})`;
  if (p.leerAm) return `Guthaben reicht bis ca. ${datum(p.leerAm)} (${p.tage} Tage)`;
  return p.jeTag > 0 || p.saison ? 'Guthaben reicht länger als 5 Jahre' : 'kein Verbrauch seit dem Start – keine Hochrechnung möglich';
}
const zeit = (d: string) => new Date(d).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });

const summenSpalten: AnalyticalTableColumnDefinition[] = [
  { Header: 'Input', accessor: 'input', Cell: ({ value }: Cell) => zahl(value), hAlign: 'End', width: 120 },
  { Header: 'Output', accessor: 'output', Cell: ({ value }: Cell) => zahl(value), hAlign: 'End', width: 120 },
  { Header: 'Cache schreiben', accessor: 'cache_schreiben', Cell: ({ value }: Cell) => zahl(value), hAlign: 'End', width: 140 },
  { Header: 'Cache lesen', accessor: 'cache_lesen', Cell: ({ value }: Cell) => zahl(value), hAlign: 'End', width: 130 },
  { Header: 'Summe', accessor: 'summe', Cell: ({ value }: Cell) => <b>{zahl(value)}</b>, hAlign: 'End', width: 130 },
  { Header: 'Kosten', accessor: 'kosten', hAlign: 'End', width: 130,
    Cell: ({ value, row }: Cell) => <span title={row.original.ohnePreis ? `${zahl(row.original.ohnePreis)} Tokens ohne Preis nicht enthalten` : undefined}>
      {usd(value)}{row.original.ohnePreis ? ' *' : ''}</span> },
];

/** Stand des Guthabens und Prognose als Text – für Claude und OpenAI gleich */
function GuthabenStandText({ g, p, ziel }: { g: Guthaben | null; p: Prognose | null; ziel: number | null }) {
  if (!g) return <Text style={{ display: 'block', marginBottom: '0.75rem' }}>Noch kein Startguthaben eingetragen.</Text>;
  const tage = p?.datenTage.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  return (
    <>
      <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
        Start {usd(g.startBetrag)} am {datum(g.startDatum)} − Kosten seit Start {usd(g.verbraucht)}
        {g.aufgeladen ? ` + automatisch aufgeladen ${usd(g.aufgeladen)} (${g.aufladungen.map((a) => `${datum(a.tag)}: ${usd(a.betrag)}`).join(', ')})` : ''}
        {' = '}<b>{usd(g.stand)}</b>
      </Text>
      {p && (
        <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
          Prognose (Stand Abruf {zeit(p.stand)}): Verbrauch ø <b>{usd(p.jeTag)}</b> je Tag (≈ {usd(p.jeTag * 30.4)} je Monat) aus {tage} Tagen
          {p.saison ? `, in der Saison ${MONATE[p.saison.von - 1]}–${MONATE[p.saison.bis - 1]} zusätzlich ${usd(p.saison.jeWoche)} je Woche` : ''}
          {' → '}<b>{prognoseText(p, ziel)}</b>.
        </Text>
      )}
      {p?.unsicher && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          Die Prognose beruht erst auf {tage} Tagen Verbrauch und wird mit jedem Abruf genauer.
        </MessageStrip>
      )}
    </>
  );
}

function KiVerbrauch({ modul, abrufFunktion }: { modul: string; abrufFunktion: string }) {
  const an = useFunktion();
  const [art, setArt] = useState<ZeitraumId>('monat');
  const { von, bis } = zeitraum(art);
  const l = useLoad(() => api.get<Antwort>(`/api/kiverbrauch/${modul}${qs({ von, bis })}`), [modul, von, bis]);
  /** Zeitleiste des Diagramms: Tag = gewählter Zeitraum (Daten oben), Monat/Jahr = eigener, längerer Abschnitt bis zum Ende des Zeitraums */
  const [stufe, setStufe] = useState<StufeId>('tag');
  const [wert, setWert] = useState<'tokens' | 'kosten'>('tokens');
  const vz = verlaufZeitraum(stufe, von, bis);
  const lv = useLoad(() => stufe === 'tag' ? Promise.resolve(null) : api.get<Antwort>(`/api/kiverbrauch/${modul}${qs(vz)}`), [modul, stufe, vz.von, vz.bis]);
  const [adminKey, setAdminKey] = useState('');
  const [apiKeys, setApiKeys] = useState('');
  const [busy, setBusy] = useState<'sichern' | 'openai' | 'abrufen' | 'guthaben' | 'guthabenOpenai' | null>(null);
  const [g, setG] = useState({ startDatum: '', startBetrag: '', aufladungSchwelle: '', aufladungZiel: '', saisonZuschlag: '', saisonVon: '', saisonBis: '', eurKurs: '' });
  const [openai, setOpenai] = useState({ adminKey: '', auswahl: '' });
  const [og, setOg] = useState({ startDatum: '', startBetrag: '', aufladungSchwelle: '', aufladungZiel: '' });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!l.data) return;
    setAdminKey(l.data.zugang.adminKey);
    setApiKeys(l.data.zugang.apiKeys.join(', '));
  }, [l.data?.zugang.adminKey, l.data?.zugang.apiKeys.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const oz = l.data?.zugang.openai;
  useEffect(() => {
    if (oz) setOpenai({ adminKey: oz.adminKey, auswahl: oz.auswahl.join(', ') });
  }, [oz?.adminKey, oz?.auswahl.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const oge = oz?.guthaben;
  useEffect(() => {
    if (oge) setOg({ startDatum: oge.startDatum ?? '', startBetrag: betragText(oge.startBetrag), aufladungSchwelle: betragText(oge.aufladungSchwelle), aufladungZiel: betragText(oge.aufladungZiel) });
  }, [oge?.startDatum, oge?.startBetrag, oge?.aufladungSchwelle, oge?.aufladungZiel]); // eslint-disable-line react-hooks/exhaustive-deps
  const ge = l.data?.zugang.guthaben;
  useEffect(() => {
    if (!ge) return;
    setG({
      startDatum: ge.startDatum ?? '', startBetrag: betragText(ge.startBetrag), aufladungSchwelle: betragText(ge.aufladungSchwelle), aufladungZiel: betragText(ge.aufladungZiel),
      saisonZuschlag: betragText(ge.saisonZuschlag), saisonVon: ge.saisonVon ? String(ge.saisonVon) : '', saisonBis: ge.saisonBis ? String(ge.saisonBis) : '',
      eurKurs: betragText(ge.eurKurs),
    });
  }, [ge?.startDatum, ge?.startBetrag, ge?.aufladungSchwelle, ge?.aufladungZiel, ge?.saisonZuschlag, ge?.saisonVon, ge?.saisonBis, ge?.eurKurs]); // eslint-disable-line react-hooks/exhaustive-deps

  async function guthabenSichern() {
    setBusy('guthaben'); setError(null);
    try {
      await api.put(`/api/kiverbrauch/${modul}/guthaben`, {
        startDatum: g.startDatum || null, startBetrag: betragWert(g.startBetrag),
        aufladungSchwelle: betragWert(g.aufladungSchwelle), aufladungZiel: betragWert(g.aufladungZiel),
        saisonZuschlag: betragWert(g.saisonZuschlag), saisonVon: g.saisonVon || null, saisonBis: g.saisonBis || null,
        eurKurs: betragWert(g.eurKurs),
      });
      toast('Guthaben gesichert');
      await l.reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  async function guthabenOpenaiSichern() {
    setBusy('guthabenOpenai'); setError(null);
    try {
      await api.put(`/api/kiverbrauch/${modul}/guthaben-openai`, {
        startDatum: og.startDatum || null, startBetrag: betragWert(og.startBetrag),
        aufladungSchwelle: betragWert(og.aufladungSchwelle), aufladungZiel: betragWert(og.aufladungZiel),
      });
      toast('Guthaben bei OpenAI gesichert');
      await l.reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  async function sichern() {
    setBusy('sichern'); setError(null);
    try {
      await api.put(`/api/kiverbrauch/${modul}/zugang`, { adminKey, apiKeys });
      toast('Zugang gesichert');
      await l.reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  async function openaiSichern() {
    setBusy('openai'); setError(null);
    try {
      await api.put(`/api/kiverbrauch/${modul}/zugang-openai`, openai);
      toast('Zugang zu OpenAI gesichert');
      await l.reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  async function abrufen() {
    setBusy('abrufen'); setError(null);
    try {
      const r = await api.post<{ text: string }>(`/api/kiverbrauch/${modul}/abrufen`, { tage: art === 'jahr' ? 366 : 62 });
      toast(`Abgerufen: ${r.text}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); await Promise.all([l.reload(), lv.reload()]); }
  }

  const d = l.data;
  const mitOpenai = !!oz && (!!oz.adminKey || !!oz.abgerufenAm);
  const abgerufen = !!d?.zugang.abgerufenAm || !!oz?.abgerufenAm;
  const eingerichtet = !!d?.zugang.adminKey || !!oz?.adminKey;
  const anbieterSpalte: AnalyticalTableColumnDefinition[] = mitOpenai
    ? [{ Header: 'Anbieter', accessor: (r: Record<string, any>) => ANBIETER[r.anbieter as Anbieter], id: 'anbieter', width: 110 }] : [];
  const gesamt = (d?.schluessel ?? []).reduce((s, x) => ({
    input: s.input + x.input, output: s.output + x.output, cache: s.cache + x.cache_schreiben + x.cache_lesen, summe: s.summe + x.summe,
  }), { input: 0, output: 0, cache: 0, summe: 0 });
  const verlaufTage = stufe === 'tag' ? d?.tage : lv.data?.tage;
  const verlauf = verlaufTage ? verdichten(verlaufTage, stufe, vz.von, vz.bis) : [];
  const verlaufWert = (p: { summe: number; kosten: number }) => wert === 'kosten' ? p.kosten : p.summe;
  const schluesselSpalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'API-Schlüssel', accessor: (r: Record<string, any>) => r.api_key_id ? (r.api_key_name ?? r.api_key_id) : r.anbieter === 'openai' ? 'ohne API-Schlüssel' : 'ohne API-Schlüssel (Console)', id: 'name', minWidth: 200 },
    ...anbieterSpalte,
    ...summenSpalten,
  ];
  const modellSpalten: AnalyticalTableColumnDefinition[] = [{ Header: 'Modell', accessor: 'modell', minWidth: 200 }, ...anbieterSpalte, ...summenSpalten];

  return (
    <>
      {(error || l.error) && <MessageStrip design="Negative" style={{ marginBottom: '1rem' }} onClose={() => setError(null)}>{error ?? l.error}</MessageStrip>}
      {d?.zugang.fehler && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '1rem' }}>Letzter Abruf fehlgeschlagen: {d.zugang.fehler}</MessageStrip>}
      {oz?.fehler && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '1rem' }}>Letzter Abruf bei OpenAI fehlgeschlagen: {oz.fehler}</MessageStrip>}
      {!!oz?.auswahl.length && !!oz.ausgelassen.length && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '1rem' }}>
          Nicht mitgezählt: OpenAI meldet Kosten für API-Schlüssel, die nicht in deiner Auswahl stehen –{' '}
          {oz.ausgelassen.map((a) => `${a.name ?? (a.id || 'ohne API-Schlüssel')} (${usd(a.kosten)})`).join(', ')}. Sollen sie zählen, trag sie unten bei
          „Zugang zu OpenAI“ ein, sichere und rufe neu ab.
        </MessageStrip>
      )}
      {!an(abrufFunktion) && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '1rem' }}>
          Der tägliche Abruf ist abgeschaltet (Administration → Einstellungen → Funktionen) – der Verbrauch wird nur noch mit „Jetzt abrufen“ aktualisiert.
        </MessageStrip>
      )}

      <Panel headerText="Verbrauch" fixed>
        <div style={{ display: 'flex', gap: '1rem', alignItems: 'end', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <FieldBox label="Zeitraum">
            <Select onChange={(e) => setArt(((e.detail.selectedOption as HTMLElement).dataset.id ?? 'monat') as ZeitraumId)}>
              {ZEITRAEUME.map((z) => <Option key={z.id} data-id={z.id} selected={z.id === art}>{z.text}</Option>)}
            </Select>
          </FieldBox>
          <Text style={{ color: 'var(--sapContent_LabelColor)', paddingBottom: '0.5rem' }}>
            {datum(von)} – {datum(bis)} (Tage in UTC){abgerufen ? '' : ' · noch nicht abgerufen'}
            {d?.zugang.abgerufenAm ? ` · Stand ${mitOpenai ? 'Claude ' : ''}${zeit(d.zugang.abgerufenAm)}` : ''}
            {oz?.abgerufenAm ? ` · Stand OpenAI ${zeit(oz.abgerufenAm)}` : ''}
          </Text>
          {d?.darfPflegen && <Button icon="refresh" loading={busy === 'abrufen'} disabled={!eingerichtet || !!busy} onClick={abrufen}>Jetzt abrufen</Button>}
        </div>
        <div className="portal-ki__kpi">
          {[['Gesamt', gesamt.summe], ['Input', gesamt.input], ['Output', gesamt.output], ['Cache', gesamt.cache]].map(([t, n]) => (
            <div key={t as string} className="portal-ki__kachel"><span>{t}</span><b>{kurz(n as number)}</b></div>
          ))}
          <div className="portal-ki__kachel" title={mitOpenai ? 'Claude zu Listenpreisen, OpenAI wie von OpenAI berechnet' : 'Kosten zu Listenpreisen der Claude API'}><span>Kosten</span><b>{usd(d?.kosten ?? 0)}</b></div>
          {mitOpenai && d && (Object.keys(ANBIETER) as Anbieter[]).map((a) => (
            <div key={a} className="portal-ki__kachel" title={a === 'openai' ? 'Von OpenAI berechnete Kosten' : 'Kosten zu Listenpreisen der Claude API'}>
              <span>davon {ANBIETER[a]}</span><b>{usd(d.kostenJe[a])}</b>
            </div>
          ))}
          {d?.guthaben && (
            <div className="portal-ki__kachel" title="Geschätzt: Startguthaben − Kosten seit dem Startdatum, mit automatischer Aufladung">
              <span>Guthaben{mitOpenai ? ' Claude' : ''} (geschätzt)</span><b>{usd(d.guthaben.stand)}</b>
            </div>
          )}
          {d?.openaiGuthaben && (
            <div className="portal-ki__kachel" title={`Geschätzt: Startguthaben − Kosten seit dem Startdatum${d.openaiPrognose ? `. ${prognoseText(d.openaiPrognose, d.zugang.openai.guthaben.aufladungZiel)}` : ''}`}>
              <span>Guthaben OpenAI (geschätzt)</span><b>{usd(d.openaiGuthaben.stand)}</b>
            </div>
          )}
          {d?.prognose && (d.prognose.leerAm || d.prognose.aufladungAm) && (
            <div className="portal-ki__kachel" title={`Hochrechnung aus dem bisherigen Verbrauch: ${prognoseText(d.prognose, d.zugang.guthaben.aufladungZiel)}`}>
              <span>{d.prognose.aufladungAm ? 'Nächste Aufladung' : 'Reicht bis'}{d.openaiGuthaben ? ' Claude' : ''}{d.prognose.unsicher ? ' (unsicher)' : ''}</span>
              <b>{datum((d.prognose.aufladungAm ?? d.prognose.leerAm)!)}</b>
            </div>
          )}
        </div>
        {abgerufen && (
          <>
            <div className="portal-ki__verlauf">
              <SegmentedButton accessibleName="Zeitleiste" onSelectionChange={(e) => setStufe(((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.id ?? 'tag') as StufeId)}>
                {STUFEN.map((x) => <SegmentedButtonItem key={x.id} data-id={x.id} selected={x.id === stufe}>{x.text}</SegmentedButtonItem>)}
              </SegmentedButton>
              <SegmentedButton accessibleName="Wert" onSelectionChange={(e) => setWert((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.id === 'kosten' ? 'kosten' : 'tokens')}>
                <SegmentedButtonItem data-id="tokens" selected={wert === 'tokens'}>Tokens</SegmentedButtonItem>
                <SegmentedButtonItem data-id="kosten" selected={wert === 'kosten'}>Kosten</SegmentedButtonItem>
              </SegmentedButton>
              <Text style={{ color: 'var(--sapContent_LabelColor)' }}>
                {stufe === 'tag' ? 'je Tag im gewählten Zeitraum' : `je ${stufe === 'monat' ? 'Monat' : 'Jahr'}, ${periodeText(verlauf[0]?.periode ?? vz.von.slice(0, stufe === 'monat' ? 7 : 4), true)} – ${periodeText(vz.bis.slice(0, stufe === 'monat' ? 7 : 4), true)}`}
              </Text>
            </div>
            {lv.error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{lv.error}</MessageStrip>}
            <Saeulen
              titel={`${mitOpenai ? 'Verbrauch Claude und OpenAI' : 'Claude-Verbrauch'} (${wert === 'kosten' ? 'Kosten in $' : 'Tokens'}) je ${STUFEN.find((x) => x.id === stufe)!.text}`}
              punkte={verlauf.map((p) => ({ key: p.periode, label: periodeText(p.periode), wert: verlaufWert(p) }))}
              achsenText={(v) => wert === 'kosten' ? `${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })} $` : kurz(v)}
              tooltip={(i) => `${periodeText(verlauf[i].periode, true)}: ${zahl(verlauf[i].summe)} Tokens · ${usd(verlauf[i].kosten)}`}
              farbe={wert === 'kosten' ? 2 : 1}
            />
          </>
        )}
        {!!d?.ohnePreis.length && (
          <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
            * Ohne Preis und nicht in den Kosten: {d.ohnePreis.join(', ')} – Preis in server/src/lib/kiverbrauch-logik.ts (PREISE) ergänzen.
          </MessageStrip>
        )}
        <h4 style={{ margin: '1rem 0 0.5rem' }}>Je API-Schlüssel</h4>
        <ResponsiveTable columns={schluesselSpalten} data={d?.schluessel ?? []} loading={l.loading} visibleRows={Math.max(d?.schluessel.length ?? 0, 1)}
                         noDataText={eingerichtet ? 'Kein Verbrauch im Zeitraum' : 'Noch kein Admin-Schlüssel eingetragen'} />
        <h4 style={{ margin: '1rem 0 0.5rem' }}>Je Modell</h4>
        <ResponsiveTable columns={modellSpalten} data={d?.modelle ?? []} loading={l.loading} visibleRows={Math.max(d?.modelle.length ?? 0, 1)} noDataText="Kein Verbrauch im Zeitraum" />
      </Panel>

      {(d?.guthaben || d?.darfPflegen) && (
        <Panel headerText={mitOpenai ? 'Guthaben bei Anthropic (Claude)' : 'Guthaben'} fixed style={{ marginTop: '1rem' }}>
          <GuthabenStandText g={d?.guthaben ?? null} p={d?.prognose ?? null} ziel={d?.zugang.guthaben.aufladungZiel ?? null} />
          {d?.darfPflegen && (<>
            <FormGrid>
              <FieldBox label="Startdatum (Kosten ab diesem Tag, UTC)">
                <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={g.startDatum} onChange={(e) => setG({ ...g, startDatum: e.detail.value })} />
              </FieldBox>
              <TextField label="Startguthaben ($)" value={g.startBetrag} onChange={(v) => setG({ ...g, startBetrag: v })} placeholder="z. B. 20" />
              <TextField label="Automatisch aufladen, wenn das Guthaben erreicht ($)" value={g.aufladungSchwelle} onChange={(v) => setG({ ...g, aufladungSchwelle: v })} placeholder="z. B. 5 – leer = keine Aufladung" />
              <TextField label="Guthaben wieder auffüllen auf ($)" value={g.aufladungZiel} onChange={(v) => setG({ ...g, aufladungZiel: v })} placeholder="z. B. 20" />
              <TextField label="Prognose: Saisonzuschlag ($ je Woche)" value={g.saisonZuschlag} onChange={(v) => setG({ ...g, saisonZuschlag: v })} placeholder="z. B. 0,04 – leer = kein Zuschlag" />
              {(['saisonVon', 'saisonBis'] as const).map((f) => (
                <FieldBox key={f} label={f === 'saisonVon' ? 'Saison von Monat' : 'Saison bis Monat'}>
                  <Select onChange={(e) => setG({ ...g, [f]: (e.detail.selectedOption as HTMLElement).dataset.id ?? '' })}>
                    <Option data-id="" selected={!g[f]}>–</Option>
                    {MONATE.map((m, i) => <Option key={m} data-id={String(i + 1)} selected={g[f] === String(i + 1)}>{m}</Option>)}
                  </Select>
                </FieldBox>
              ))}
              <TextField label="Kachel auf der Startseite: 1 $ in €" value={g.eurKurs} onChange={(v) => setG({ ...g, eurKurs: v })}
                         placeholder={`leer = ${(d?.eurKurs ?? 0.87).toLocaleString('de-DE')} (Vorgabe)`} />
            </FormGrid>
            <Text style={{ display: 'block', marginTop: '0.5rem', color: 'var(--sapContent_LabelColor)' }}>
              Anthropic liefert das Guthaben nicht über die API. Das Portal schätzt es: Startguthaben minus Kosten zu Listenpreisen,
              mit der automatischen Aufladung wie in der Claude Console (Billing). Steuern, Gutschriften und manuelle Aufladungen sind
              nicht enthalten – bei Abweichung Startdatum und Betrag aus der Console neu eintragen. Der heutige Tag zählt mit
              (bis zur letzten vollen Minute beim Abruf); Anthropic meldet Verbrauch mit etwa 30 Minuten Verzögerung – für den
              aktuellen Stand „Jetzt abrufen“. Die Prognose rechnet mit jedem Abruf neu: Kosten seit dem Start ÷ Tage seit dem Start,
              in den Saison-Monaten zuzüglich Saisonzuschlag (z. B. Spielberichte im Sommer) – den Zuschlag leeren, sobald die
              Datenbasis selbst eine Saison enthält. Die Kachel „Claude-Verbrauch“ auf der Startseite zeigt die Beträge in Euro, umgerechnet mit
              dem festen Kurs oben (Anthropic rechnet in Dollar ab).
            </Text>
            <FussLeiste style={{ marginTop: '1rem' }} endContent={
              <Button design="Emphasized" loading={busy === 'guthaben'} disabled={!!busy} onClick={guthabenSichern}>Guthaben sichern</Button>
            } />
          </>)}
        </Panel>
      )}

      {d && mitOpenai && (d.openaiGuthaben || d.darfPflegen) && (
        <Panel headerText="Guthaben bei OpenAI" fixed style={{ marginTop: '1rem' }}>
          <GuthabenStandText g={d.openaiGuthaben} p={d.openaiPrognose} ziel={d.zugang.openai.guthaben.aufladungZiel} />
          {d.darfPflegen && (<>
            <FormGrid>
              <FieldBox label="Startdatum (Kosten ab diesem Tag, UTC)">
                <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={og.startDatum} onChange={(e) => setOg({ ...og, startDatum: e.detail.value })} />
              </FieldBox>
              <TextField label="Startguthaben ($)" value={og.startBetrag} onChange={(v) => setOg({ ...og, startBetrag: v })} placeholder="z. B. 20" />
              <TextField label="Automatisch aufladen, wenn das Guthaben erreicht ($)" value={og.aufladungSchwelle} onChange={(v) => setOg({ ...og, aufladungSchwelle: v })} placeholder="z. B. 10 – leer = keine Aufladung" />
              <TextField label="Guthaben wieder auffüllen auf ($)" value={og.aufladungZiel} onChange={(v) => setOg({ ...og, aufladungZiel: v })} placeholder="z. B. 15" />
            </FormGrid>
            <Text style={{ display: 'block', marginTop: '0.5rem', color: 'var(--sapContent_LabelColor)' }}>
              Das Portal schätzt das Guthaben: Startguthaben minus die von OpenAI berechneten Kosten der ausgewählten API-Schlüssel. Den aktuellen Stand und
              die automatische Aufladung findest du auf platform.openai.com unter Settings → Billing. Kosten anderer Schlüssel, manuelle Käufe,
              Steuern und ein monatliches Limit der Aufladung sind nicht enthalten. Bei Abweichung trägst du Startdatum und Betrag neu ein.
            </Text>
            <FussLeiste style={{ marginTop: '1rem' }} endContent={
              <Button design="Emphasized" loading={busy === 'guthabenOpenai'} disabled={!!busy} onClick={guthabenOpenaiSichern}>Guthaben sichern</Button>
            } />
          </>)}
        </Panel>
      )}

      {d?.darfPflegen && (
        <Panel headerText="Zugang zu Anthropic" fixed style={{ marginTop: '1rem' }}>
          <FormGrid>
            <FieldBox label="Admin-Schlüssel (sk-ant-admin…)">
              <Input style={{ width: '100%' }} type="Password" value={adminKey} placeholder="sk-ant-admin…" data-kein-autofill
                     onInput={(e) => setAdminKey(e.target.value)} />
            </FieldBox>
            <TextField label="Nur diese API-Schlüssel (Name oder Id, durch Komma; leer = alle)" value={apiKeys} onChange={setApiKeys}
                       placeholder="z. B. Portal TC Oberthal, apikey_01…" />
          </FormGrid>
          <Text style={{ display: 'block', marginTop: '0.5rem', color: 'var(--sapContent_LabelColor)' }}>
            Der Admin-Schlüssel wird in der Claude Console unter Settings → Admin Keys angelegt (nur für Organisationen, nur mit Admin-Rolle).
            Er bleibt auf dem Server und wird nur maskiert angezeigt. Nutzen mehrere Anwendungen dieselbe Organisation, hier je Anwendung
            die eigenen API-Schlüssel auswählen.
          </Text>
          <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
            <ChangeHistoryButton objectType="KI_ZUGANG" objectKey={modul} />
            <Button design="Emphasized" loading={busy === 'sichern'} disabled={!!busy} onClick={sichern}>Sichern</Button>
          </>} />
        </Panel>
      )}

      {d?.darfPflegen && (
        <Panel headerText="Zugang zu OpenAI" fixed style={{ marginTop: '1rem' }}>
          <FormGrid>
            <FieldBox label="Admin-Schlüssel (sk-admin-…)">
              <Input style={{ width: '100%' }} type="Password" value={openai.adminKey} placeholder="sk-admin-…" data-kein-autofill
                     onInput={(e) => setOpenai({ ...openai, adminKey: e.target.value })} />
            </FieldBox>
            <TextField label="Nur diese API-Schlüssel oder Projekte (Name oder Id, durch Komma; leer = alle)" value={openai.auswahl}
                       onChange={(v) => setOpenai({ ...openai, auswahl: v })} placeholder="z. B. n8n Paperless, proj_…" />
          </FormGrid>
          <Text style={{ display: 'block', marginTop: '0.5rem', color: 'var(--sapContent_LabelColor)' }}>
            Das Portal ruft OpenAI nicht selbst auf. Kosten entstehen, wenn n8n mit OpenAI arbeitet, zum Beispiel beim Auslesen der Belege in
            Paperless. Hier werden die Kosten abgeholt, die OpenAI dafür berechnet. Den Admin-Schlüssel legst du auf platform.openai.com unter
            Settings → Organization → Admin keys an (nur als Inhaber der Organisation). Der Schlüssel aus n8n reicht dafür nicht.
          </Text>
          <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
            <ChangeHistoryButton objectType="KI_ZUGANG" objectKey={modul} />
            <Button design="Emphasized" loading={busy === 'openai'} disabled={!!busy} onClick={openaiSichern}>Sichern</Button>
          </>} />
        </Panel>
      )}
    </>
  );
}

/** Kapitel für eine Anwendung – abrufFunktion: Id der Funktion „Täglicher Abruf“ (z. B. 'tco.kiverbrauch.abruf') */
export function claudeVerbrauch(modul: string, abrufFunktion: string): ComponentType {
  const Kapitel = () => <KiVerbrauch modul={modul} abrufFunktion={abrufFunktion} />;
  Kapitel.displayName = `ClaudeVerbrauch(${modul})`;
  return Kapitel;
}
