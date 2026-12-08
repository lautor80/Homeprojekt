import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BusyIndicator, Button, CheckBox, Dialog, Input, Label, MessageStrip, Option, SegmentedButton, SegmentedButtonItem, Select, Switch, Text, TextArea,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Section } from '@core/components/Section';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { FolienDiagramm } from '../folien/FolienDiagramm';
import { ZurFolie } from '../folien/ZurFolie';
import type { FolieDiagrammArt, VorschauDiagramm } from '../folien/folien';
import { excelLesen } from '../../server/baukasten/excel';
import {
  BK, FARB_NAME, leereDefinition, MAX_REIHEN, PALETTE, RASTER_TEXT, ZEITRAUM_TEXT,
  type BkDefinition, type BkReihe, type BkZeitraum, type DiagrammGeladen, type DiagrammListe, type Raster, type Reihen, type Vorschau,
} from './typen';
import '../vorstand/vorstand.css';
import '../werte/werte.css';
import './baukasten.css';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * App „Diagramm-Baukasten“ (Vorstand → Diagramm-Baukasten) wie im Mockup:
 *   links   Titel, Reihen (an/aus, Linie/Säule, linke/rechte Achse, Farbe, gestrichelt), Zeitraum, Raster, Optionen, Ziellinie
 *   rechts  Live-Voransicht im Stil der Vereinsübersicht (Legende klickbar, Tooltip), „Werte als Tabelle“, „Auf Folie“, „Sichern“
 * Reihen: Kennzahlen/berechnete Felder der Eigenen Werte mit Gruppierung nach Zeit und Monatsreihen des Katalogs – nur, was
 * man lesen darf. Gesicherte Diagramme stehen im Katalog der Präsentationen unter „Eigene Diagramme“ (ED_<id>).
 * „Aus Excel einfügen“: kopierte Tabelle → Diagramm mit festen Werten direkt auf eine Folie.
 */
const JAHRE = Array.from({ length: 8 }, (_x, i) => new Date().getFullYear() - i);
const datum = (s: string | null) => (s ? new Date(s).toLocaleDateString('de-DE') : '');
const ART_TEXT: Record<string, string> = { LINIE: 'Linie', SAEULEN: 'Säulen', KOMBI: 'Kombi' };

// ---------------------------------------------------------------- eine Reihe
function ReiheZeile({ r, info, onAendern, onWeg }: { r: BkReihe; info: Reihen[number] | undefined; onAendern: (p: Partial<BkReihe>) => void; onWeg: () => void }) {
  return (
    <div className={`portal-bk__reihe${r.an ? '' : ' portal-bk__reihe--aus'}`}>
      <div className="portal-ew__zeile">
        <Switch checked={r.an} accessibleName="Reihe zeigen" onChange={(e) => onAendern({ an: e.target.checked })} />
        <span className="portal-bk__punkt" style={{ background: r.farbe }} />
        <Input style={{ flex: '1 1 10rem' }} value={r.name ?? ''} placeholder={info?.name ?? r.id} maxlength={80} onInput={(e) => onAendern({ name: e.target.value })} />
        <Button design="Transparent" icon="decline" tooltip="Reihe entfernen" onClick={onWeg} />
      </div>
      <div className="portal-ew__zeile">
        <SegmentedButton accessibleName="Darstellung" onSelectionChange={(e) => onAendern({ typ: (e.detail.selectedItems[0] as HTMLElement).dataset.t as BkReihe['typ'] })}>
          <SegmentedButtonItem data-t="linie" icon="line-chart" selected={r.typ === 'linie'}>Linie</SegmentedButtonItem>
          <SegmentedButtonItem data-t="saeulen" icon="vertical-bar-chart" selected={r.typ === 'saeulen'}>Säule</SegmentedButtonItem>
        </SegmentedButton>
        <SegmentedButton accessibleName="Achse" onSelectionChange={(e) => onAendern({ achse: (e.detail.selectedItems[0] as HTMLElement).dataset.a as BkReihe['achse'] })}>
          <SegmentedButtonItem data-a="L" tooltip="linke Achse" selected={r.achse === 'L'}>L</SegmentedButtonItem>
          <SegmentedButtonItem data-a="R" tooltip="rechte Achse" selected={r.achse === 'R'}>R</SegmentedButtonItem>
        </SegmentedButton>
        <span className="portal-bk__farben" role="radiogroup" aria-label="Farbe">
          {PALETTE.map((f) => (
            <button key={f} type="button" role="radio" aria-checked={r.farbe === f} title={FARB_NAME[f] ?? f} aria-label={FARB_NAME[f] ?? f}
                    className={`portal-bk__farbe${r.farbe === f ? ' portal-bk__farbe--an' : ''}`} style={{ background: f }} onClick={() => onAendern({ farbe: f })} />
          ))}
        </span>
        <CheckBox text="gestrichelt" checked={r.gestrichelt} onChange={(e) => onAendern({ gestrichelt: e.target.checked })} />
      </div>
      <Text className="portal-muted portal-small">
        {info ? `${info.bereich} · ${info.einheit || 'ohne Einheit'} · ${info.art === 'BESTAND' ? 'Bestand (Quartal/Jahr: letzter Wert)' : info.art === 'FLUSS' ? 'Summe je Zeitraum' : 'gerechnet wie im Eigenen Wert'}` : 'Diese Reihe gibt es nicht mehr oder sie ist nicht lesbar.'}
        {r.typ === 'saeulen' && r.achse === 'R' ? ' · Säulen an der rechten Achse werden als Linie gezeichnet.' : ''}
      </Text>
    </div>
  );
}

// ---------------------------------------------------------------- Baukasten (ein Diagramm)
function Baukasten({ id, reihen, onZurueck }: { id: number | null; reihen: Reihen; onZurueck: (neuLaden: boolean) => void }) {
  const can = useCan();
  const darfPflegen = can('tco.baukasten:edit');
  const [aktId, setAktId] = useState<number | null>(id);
  const [titel, setTitel] = useState('');
  const [d, setD] = useState<BkDefinition | null>(id ? null : leereDefinition());
  const [gesichert, setGesichert] = useState<string | null>(null);
  const [jahr, setJahr] = useState(new Date().getFullYear());
  const [vorschau, setVorschau] = useState<Vorschau | null>(null);
  const [vFehler, setVFehler] = useState<string | null>(null);
  const [rechnet, setRechnet] = useState(false);
  const [tabelle, setTabelle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  const lauf = useRef(0);

  useEffect(() => {
    if (!id) return;
    api.get<DiagrammGeladen>(`${BK}/diagramme/${id}`)
      .then((r) => { setTitel(r.titel); setD(r.definition); setGesichert(JSON.stringify({ titel: r.titel, d: r.definition })); })
      .catch((e) => setError((e as Error).message));
  }, [id]);

  // Live-Voransicht: kurz nach der letzten Änderung neu rechnen
  useEffect(() => {
    if (!d) return;
    const n = ++lauf.current;
    const t = setTimeout(() => {
      setRechnet(true);
      api.post<Vorschau>(`${BK}/vorschau`, { titel: titel || 'Diagramm', definition: d, jahr })
        .then((v) => { if (n === lauf.current) { setVorschau(v); setVFehler(null); } })
        .catch((e) => { if (n === lauf.current) { setVorschau(null); setVFehler((e as Error).message); } })
        .finally(() => { if (n === lauf.current) setRechnet(false); });
    }, 500);
    return () => clearTimeout(t);
  }, [d, jahr, titel]);

  const info = useMemo(() => new Map(reihen.map((r) => [r.id, r])), [reihen]);
  const gruppen = useMemo(() => {
    const m = new Map<string, Reihen>();
    for (const r of reihen) m.set(r.bereich, [...(m.get(r.bereich) ?? []), r]);
    return [...m];
  }, [reihen]);
  if (error && !d) return <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>;
  if (!d) return <BusyIndicator active />;

  const setze = (p: Partial<BkDefinition>) => setD({ ...d, ...p });
  const setR = (i: number, p: Partial<BkReihe>) => setze({ reihen: d.reihen.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const hinzu = (rid: string) => {
    const x = info.get(rid);
    if (!x || d.reihen.length >= MAX_REIHEN) return;
    const frei = PALETTE.find((f) => !d.reihen.some((r) => r.farbe === f)) ?? PALETTE[d.reihen.length % PALETTE.length];
    setze({ reihen: [...d.reihen, { id: rid, name: null, an: true, typ: x.typ, achse: 'L', farbe: frei, gestrichelt: false }] });
  };
  const geaendert = gesichert !== JSON.stringify({ titel, d });

  async function sichern() {
    setError(null);
    try {
      const body = { titel: titel.trim(), definition: d };
      const r = aktId ? await api.put<{ id: number; text: string }>(`${BK}/diagramme/${aktId}`, body) : await api.post<{ id: number; text: string }>(`${BK}/diagramme`, body);
      toast(r.text);
      setAktId(r.id);
      setGesichert(JSON.stringify({ titel, d }));
    } catch (e) { setError((e as Error).message); }
  }
  async function entfernen() {
    setLoeschen(false);
    try { const r = await api.del<{ text: string }>(`${BK}/diagramme/${aktId}`); toast(r.text, 5000); onZurueck(true); } catch (e) { setError((e as Error).message); }
  }

  const ziel = d.ziel;
  return (
    <AppPage title={aktId ? titel || 'Eigenes Diagramm' : 'Neues Diagramm'} subtitle={aktId ? `Im Katalog der Präsentationen: ED_${aktId}` : 'Reihen wählen, darstellen, sichern'}
             actions={<Button design="Transparent" icon="nav-back" onClick={() => onZurueck(!!aktId)}>Zur Liste</Button>}
             footer={<FussLeiste endContent={<>
               {darfPflegen && <Button design="Emphasized" icon="save" disabled={!titel.trim() || !geaendert} onClick={sichern}>Sichern</Button>}
               {darfPflegen && aktId && <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Löschen</Button>}
             </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <div className="portal-bk__raster">
        {/* ---------------------------------------------------------------- links: Aufbau */}
        <div className="portal-ew__spalte">
          <Section title="Diagramm">
            <Label required>Titel</Label>
            <Input style={{ width: '100%' }} value={titel} maxlength={200} readonly={!darfPflegen} placeholder="z. B. Mitglieder und Eintritte" onInput={(e) => setTitel(e.target.value)} />
          </Section>
          <Section title="Reihen" count={d.reihen.length || undefined}>
            {!d.reihen.length && <Text className="portal-muted">Noch keine Reihe – unten eine Reihe hinzufügen.</Text>}
            {d.reihen.map((r, i) => (
              <ReiheZeile key={`${r.id}-${i}`} r={r} info={info.get(r.id)} onAendern={(p) => setR(i, p)} onWeg={() => setze({ reihen: d.reihen.filter((_x, j) => j !== i) })} />
            ))}
            {/* nach dem Hinzufügen neu aufgebaut (key), damit wieder „Reihe hinzufügen …“ gewählt ist */}
            <Select key={d.reihen.length} style={{ width: '100%' }} accessibleName="Reihe hinzufügen" disabled={d.reihen.length >= MAX_REIHEN || !reihen.length}
                    onChange={(e) => { const v = (e.detail.selectedOption as HTMLElement).dataset.id; if (v) hinzu(v); }}>
              <Option data-id="" selected>{reihen.length ? `Reihe hinzufügen … (${d.reihen.length}/${MAX_REIHEN})` : 'Keine Reihen, die du lesen darfst'}</Option>
              {gruppen.flatMap(([bereich, l]) => l.map((r) => (
                <Option key={r.id} data-id={r.id}>{`${bereich} › ${r.name}${r.einheit ? ` (${r.einheit})` : ''}`}</Option>
              )))}
            </Select>
          </Section>
          <Section title="Zeitraum und Raster">
            <div className="portal-ew__zeile">
              <Select style={{ width: '14rem' }} accessibleName="Zeitraum" onChange={(e) => setze({ zeitraum: (e.detail.selectedOption as HTMLElement).dataset.z as BkZeitraum })}>
                {(Object.keys(ZEITRAUM_TEXT) as BkZeitraum[]).map((z) => <Option key={z} data-z={z} selected={z === d.zeitraum}>{ZEITRAUM_TEXT[z]}</Option>)}
              </Select>
              <SegmentedButton accessibleName="Raster" onSelectionChange={(e) => setze({ raster: (e.detail.selectedItems[0] as HTMLElement).dataset.r as Raster })}>
                {(Object.keys(RASTER_TEXT) as Raster[]).map((x) => <SegmentedButtonItem key={x} data-r={x} selected={d.raster === x}>{RASTER_TEXT[x]}</SegmentedButtonItem>)}
              </SegmentedButton>
            </div>
            <Text className="portal-muted portal-small">
              In Präsentationen und Folien gilt das Jahr der Sitzung bzw. das gewählte Jahr. Quartal/Jahr: Bestandsgrößen zeigen den letzten Wert, Flussgrößen die Summe.
            </Text>
          </Section>
          <Section title="Optionen">
            <div className="portal-ew__optionen">
              <CheckBox text="Werte zeigen" checked={d.werte} onChange={(e) => setze({ werte: e.target.checked })} />
              <CheckBox text="Vorjahr gestrichelt" checked={d.vorjahr} onChange={(e) => setze({ vorjahr: e.target.checked })} />
              <CheckBox text="Säulen stapeln" checked={d.stapeln} onChange={(e) => setze({ stapeln: e.target.checked })} />
              <CheckBox text="Ziellinie" checked={!!ziel} onChange={(e) => setze({ ziel: e.target.checked ? { wert: 0, achse: 'L', text: 'Ziel' } : null })} />
            </div>
            {ziel && (
              <div className="portal-ew__zeile">
                <Label>Wert</Label>
                <Input style={{ width: '7rem' }} value={String(ziel.wert).replace('.', ',')} onInput={(e) => { const v = Number(e.target.value.replace(/\./g, '').replace(',', '.')); setze({ ziel: { ...ziel, wert: Number.isFinite(v) ? v : 0 } }); }} />
                <SegmentedButton accessibleName="Achse der Ziellinie" onSelectionChange={(e) => setze({ ziel: { ...ziel, achse: (e.detail.selectedItems[0] as HTMLElement).dataset.a as 'L' | 'R' } })}>
                  <SegmentedButtonItem data-a="L" selected={ziel.achse === 'L'}>L</SegmentedButtonItem>
                  <SegmentedButtonItem data-a="R" selected={ziel.achse === 'R'}>R</SegmentedButtonItem>
                </SegmentedButton>
                <Input style={{ flex: '1 1 8rem' }} value={ziel.text} maxlength={60} placeholder="Beschriftung" onInput={(e) => setze({ ziel: { ...ziel, text: e.target.value } })} />
              </div>
            )}
          </Section>
        </div>

        {/* ---------------------------------------------------------------- rechts: Voransicht */}
        <Section title="Voransicht" className="portal-ew__spalte" status={rechnet ? <BusyIndicator active size="S" /> : undefined}
                 actions={<Select style={{ width: '7rem' }} accessibleName="Jahr der Voransicht" onChange={(e) => setJahr(Number((e.detail.selectedOption as HTMLElement).dataset.j))}>
                   {JAHRE.map((j) => <Option key={j} data-j={j} selected={j === jahr}>{String(j)}</Option>)}
                 </Select>}>
          {vFehler && <MessageStrip design="Critical" hideCloseButton>{vFehler}</MessageStrip>}
          {vorschau?.diagramm.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton className="portal-ew__hinweis">{h}</MessageStrip>)}
          {vorschau && vorschau.diagramm.serien.length > 0 && <FolienDiagramm d={vorschau.diagramm} breite={760} hoehe={420} />}
          {vorschau && <Text className="portal-muted portal-small">Legende anklicken blendet eine Reihe aus und wieder ein.</Text>}
          <div className="portal-ew__zeile portal-bk__knoepfe">
            <Button design="Transparent" icon="table-view" disabled={!vorschau?.diagramm.serien.length} onClick={() => setTabelle(!tabelle)}>
              {tabelle ? 'Tabelle ausblenden' : 'Werte als Tabelle'}
            </Button>
            {aktId
              ? <ZurFolie schluessel={`ED_${aktId}`} titel={titel || 'Diagramm'} quelle="Diagramm-Baukasten" text="Auf Folie" disabled={geaendert} />
              : null}
            {darfPflegen && <Button design="Emphasized" icon="save" disabled={!titel.trim() || !geaendert} onClick={sichern}>Sichern</Button>}
          </div>
          {(geaendert || !aktId) && <Text className="portal-muted portal-small">„Auf Folie“ nach dem Sichern – die Folie zeigt dann das gesicherte Diagramm (ED_…), mit den Werten zum Jahr der Sitzung.</Text>}
          {tabelle && vorschau && (
            <div className="portal-tabrahmen"><table className="portal-ew__tabelle">
              <thead><tr>{vorschau.tabelle.kopf.map((h, i) => <th key={i} className={i ? 'portal-ew__zahl' : ''}>{h}</th>)}</tr></thead>
              <tbody>{vorschau.tabelle.zeilen.map((z, i) => <tr key={i}>{z.map((c, j) => <td key={j} className={j ? 'portal-ew__zahl' : ''}>{c}</td>)}</tr>)}</tbody>
            </table></div>
          )}
        </Section>
      </div>
      <ConfirmDialog open={loeschen} danger title="Diagramm löschen" confirmText="Löschen"
                     text={`„${titel}“ löschen? Folien, die es verwenden, zeigen danach „gibt es nicht“ statt des Diagramms.`}
                     onCancel={() => setLoeschen(false)} onConfirm={entfernen} />
    </AppPage>
  );
}

// ---------------------------------------------------------------- Aus Excel einfügen
function ExcelDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const [titel, setTitel] = useState('');
  const [art, setArt] = useState<FolieDiagrammArt | ''>('');
  const r = useMemo(() => (text.trim() ? excelLesen(text, { titel, art: art || undefined }) : null), [text, titel, art]);
  // Kombi: erste Reihe Säulen (links), weitere Linien (rechts)
  const daten = useMemo(() => (r?.daten ? {
    ...r.daten, serien: r.daten.serien.map((s, i) => ({ ...s, ...(r.daten!.art === 'KOMBI' ? { typ: i === 0 ? 'saeulen' as const : 'linie' as const } : {}) })),
  } : null), [r]);
  const vorschau: VorschauDiagramm | null = daten ? {
    titel: daten.titel, art: daten.art, kategorien: daten.kategorien,
    serien: daten.serien.map((s, i) => ({ name: s.name, werte: s.werte, farbe: s.farbe ?? PALETTE[i % PALETTE.length], gestrichelt: false, typ: s.typ })),
  } : null;
  return (
    <Dialog open headerText="Aus Excel einfügen" onClose={onClose} style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste endContent={<>
              {daten && <ZurFolie daten={daten} titel={daten.titel || 'Diagramm'} quelle="Diagramm-Baukasten (aus Excel)" text="Auf Folie" />}
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      <Text className="portal-muted portal-small">
        In Excel den Bereich markieren und kopieren (erste Zeile: Kopf mit den Namen der Reihen, erste Spalte: Kategorien, z. B. Monate),
        hier einfügen. Zahlen in deutscher Schreibweise (1.234,5). Das Diagramm kommt mit festen Werten (Stand heute) auf die Folie.
      </Text>
      <div className="portal-ew__zeile">
        <Input style={{ flex: '1 1 14rem' }} value={titel} maxlength={200} placeholder="Titel (sonst die erste Zelle)" onInput={(e) => setTitel(e.target.value)} />
        <Select style={{ width: '10rem' }} accessibleName="Darstellung" onChange={(e) => setArt(((e.detail.selectedOption as HTMLElement).dataset.a ?? '') as FolieDiagrammArt | '')}>
          <Option data-a="" selected={!art}>automatisch</Option>
          {(['SAEULEN', 'LINIE', 'KOMBI'] as const).map((a) => <Option key={a} data-a={a} selected={art === a}>{ART_TEXT[a]}</Option>)}
        </Select>
      </div>
      <TextArea rows={8} value={text} placeholder={'Monat\tUmsatz\tKosten\nJan\t1.200,50\t800\nFeb\t1.300\t750'} onInput={(e) => setText(e.target.value)} />
      {r?.fehler.map((f) => <MessageStrip key={f} design="Critical" hideCloseButton className="portal-ew__hinweis">{f}</MessageStrip>)}
      {r?.hinweise.map((f) => <MessageStrip key={f} design="Information" hideCloseButton className="portal-ew__hinweis">{f}</MessageStrip>)}
      {vorschau && <FolienDiagramm d={vorschau} breite={760} hoehe={360} />}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Liste
export function DiagrammBaukasten() {
  const can = useCan();
  const an = useFunktion();
  const [liste, setListe] = useState<DiagrammListe | null>(null);
  const [reihen, setReihen] = useState<Reihen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offen, setOffen] = useState<number | 'neu' | null>(null);
  const [excel, setExcel] = useState(false);
  const laden = () => {
    api.get<DiagrammListe>(`${BK}/diagramme`).then(setListe).catch((e) => setError((e as Error).message));
    api.get<Reihen>(`${BK}/reihen`).then(setReihen).catch((e) => setError((e as Error).message));
  };
  useEffect(() => { laden(); }, []);
  const excelDarf = can('tco.baukasten:excel') && can('tco.vorstand:folie') && can('tco.vorstand:edit');

  if (offen !== null && reihen) {
    return <Baukasten key={String(offen)} id={offen === 'neu' ? null : offen} reihen={reihen} onZurueck={(neu) => { setOffen(null); if (neu) laden(); }} />;
  }
  return (
    <AppPage title="Diagramm-Baukasten" subtitle="Eigene Diagramme aus Eigenen Werten und Reihen der Vereinsübersicht – für Präsentationen und Folien"
             actions={<>
               {excelDarf && <Button design="Transparent" icon="excel-attachment" onClick={() => setExcel(true)}>Aus Excel einfügen</Button>}
               {can('tco.baukasten:edit') && <Button design="Emphasized" icon="add" disabled={!reihen} onClick={() => setOffen('neu')}>Neues Diagramm</Button>}
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {liste && (!liste.praesentation || !an('tco.baukasten.praesentation')) && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          „Eigene Diagramme in Präsentationen und Folien“ ist abgeschaltet (Einstellungen → Funktionen) – gesicherte Diagramme erscheinen nicht im Katalog.
        </MessageStrip>
      )}
      <Section title="Gesicherte Diagramme" count={liste?.diagramme.length} flush>
        {!liste ? <BusyIndicator active /> : !liste.diagramme.length ? (
          <div className="portal-empty">Noch keine eigenen Diagramme{can('tco.baukasten:edit') ? ' – mit „Neues Diagramm“ beginnen.' : '.'}</div>
        ) : (
          <div className="portal-tabrahmen"><table className="portal-ew__tabelle">
            <thead><tr><th>Titel</th><th>Art</th><th className="portal-ew__zahl">Reihen</th><th>Zeitraum</th><th>Raster</th><th>Im Katalog</th><th>Geändert</th></tr></thead>
            <tbody>
              {liste.diagramme.map((x) => (
                <tr key={x.id} className="portal-ew__klick" onClick={() => setOffen(x.id)}>
                  <td><b>{x.titel}</b></td>
                  <td>{ART_TEXT[x.art] ?? x.art}</td>
                  <td className="portal-ew__zahl">{x.reihen}</td>
                  <td>{ZEITRAUM_TEXT[x.zeitraum as BkZeitraum] ?? x.zeitraum}</td>
                  <td>{RASTER_TEXT[x.raster as Raster] ?? x.raster}</td>
                  <td className="portal-small">ED_{x.id}</td>
                  <td className="portal-small">{datum(x.geaendert_am ?? x.angelegt_am)}{(x.geaendert_von ?? x.angelegt_von) ? ` · ${x.geaendert_von ?? x.angelegt_von}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Section>
      <Text className="portal-muted portal-small">
        Gesicherte Diagramme stehen in der Folien-Pflegemaske, im Sammelkorb und bei „Zur Folie“ im Bereich „Eigene Diagramme“ – mit den
        Rechten der Betrachter: Wer eine Reihe nicht lesen darf, sieht statt der Werte einen Hinweis.
      </Text>
      {excel && <ExcelDialog onClose={() => setExcel(false)} />}
    </AppPage>
  );
}
