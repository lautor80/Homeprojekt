import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BusyIndicator, Button, CheckBox, Icon, Input, Label, MessageStrip, Option, Select, Tab, TabContainer, Text, Title,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Section } from '@core/components/Section';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { KpiTile } from '../dashboard/KpiTile';
import { FolienDiagramm } from '../vorstand/FolienDiagramm';
import {
  alleFelder, EW, FUNKTION_TEXT, leereDefinition, naechsteId, OPERATOR_TEXT, TYP_ICON,
  type Berechnet, type DefListe, type Definition, type Feld, type Filter, type Funktion, type Kennzahl, type Operator, type QuelleInfo, type Vorschau,
} from './typen';
import '../dashboard/dashboard.css';
import '../vorstand/vorstand.css';
import './werte.css';

/**
 * App „Eigene Werte“ (Vorstand → Eigene Werte): Kennzahlen, Diagramme und Tabellen aus freigegebenen Tabellen selbst
 * definieren – in drei Schritten wie im Mockup:
 *   links   Datenquelle: freigegebene Tabelle, Felder mit Typ, verknüpfte Tabellen (Fremdschlüssel)
 *   Mitte   Wert: Kennzahlen (Berechnung über ein Feld, eigene Filter), Filter, Zeitraum, Gruppierung, berechnete Felder (Formeln)
 *   rechts  Ausgabe: Kachel, Diagramm, Tabelle mit Live-Vorschau
 * Gesicherte Werte stehen im Katalog der Präsentationen (Bereich „Eigene Werte“): Folien, Sammelkorb, eigene Vorlagen.
 * Personenbezogene Quellen: nur Kennzahlen über Gruppen mit mindestens 3 Personen.
 */
const JAHRE = Array.from({ length: 8 }, (_x, i) => new Date().getFullYear() - i);
const AUSGABE_TEXT: Record<string, string> = { KACHEL: 'Kachel', DIAGRAMM: 'Diagramm', TABELLE: 'Tabelle' };
const ZEITRAUM_TEXT = { ALLE: 'Gesamter Bestand', JAHR: 'Jahr (der Sitzung bzw. gewählt)', LETZTE12: 'Letzte 12 Monate', STICHTAG: 'Stichtag (Bestand)' } as const;
const datum = (s: string | null) => (s ? new Date(s).toLocaleDateString('de-DE') : '');

/** Auswahl eines Felds (leer erlaubt) */
function FeldWahl({ felder, wert, onWahl, leer = '–', typen, breite = '100%' }: {
  felder: (Feld & { ref: string; gruppe: string })[]; wert: string | null | undefined; onWahl: (ref: string | null) => void; leer?: string; typen?: Feld['typ'][]; breite?: string;
}) {
  const l = typen ? felder.filter((f) => typen.includes(f.typ)) : felder;
  return (
    <Select style={{ width: breite }} onChange={(e) => onWahl((e.detail.selectedOption as HTMLElement).dataset.ref || null)}>
      <Option data-ref="" selected={!wert}>{leer}</Option>
      {l.map((f) => <Option key={f.ref} data-ref={f.ref} selected={f.ref === wert} icon={TYP_ICON[f.typ]}>{f.text}</Option>)}
    </Select>
  );
}

/** Filterzeilen: Feld, Operator, Wert (auch relativ: „in den letzten n Monaten“) */
function FilterListe({ felder, liste, onAendern }: { felder: (Feld & { ref: string; gruppe: string })[]; liste: Filter[]; onAendern: (l: Filter[]) => void }) {
  const setze = (i: number, p: Partial<Filter>) => onAendern(liste.map((f, j) => (j === i ? { ...f, ...p } : f)));
  return (
    <div className="portal-ew__filter">
      {liste.map((f, i) => {
        const typ = felder.find((x) => x.ref === f.feld)?.typ;
        const ohneWert = f.op === 'LEER' || f.op === 'NICHT_LEER';
        return (
          <div key={i} className="portal-ew__zeile">
            <FeldWahl felder={felder} wert={f.feld} leer="Feld wählen" onWahl={(ref) => setze(i, { feld: ref ?? '' })} breite="12rem" />
            <Select style={{ width: '9rem' }} onChange={(e) => setze(i, { op: (e.detail.selectedOption as HTMLElement).dataset.op as Operator })}>
              {(Object.keys(OPERATOR_TEXT) as Operator[]).filter((o) => o !== 'RELATIV' || typ === 'DATUM')
                .map((o) => <Option key={o} data-op={o} selected={o === f.op}>{OPERATOR_TEXT[o]}</Option>)}
            </Select>
            {!ohneWert && <Input style={{ width: f.op === 'RELATIV' ? '4rem' : '9rem' }} value={f.wert} placeholder={typ === 'DATUM' ? 'TT.MM.JJJJ' : typ === 'JANEIN' ? 'ja / nein' : 'Wert'}
                                 onInput={(e) => setze(i, { wert: e.target.value })} />}
            {f.op === 'RELATIV' && (
              <Select style={{ width: '7rem' }} onChange={(e) => setze(i, { einheit: (e.detail.selectedOption as HTMLElement).dataset.e as Filter['einheit'] })}>
                {(['TAG', 'MONAT', 'JAHR'] as const).map((x) => <Option key={x} data-e={x} selected={(f.einheit ?? 'MONAT') === x}>{x === 'TAG' ? 'Tagen' : x === 'MONAT' ? 'Monaten' : 'Jahren'}</Option>)}
              </Select>
            )}
            <Button design="Transparent" icon="decline" tooltip="Filter entfernen" onClick={() => onAendern(liste.filter((_x, j) => j !== i))} />
          </div>
        );
      })}
      <Button design="Transparent" icon="add" onClick={() => onAendern([...liste, { feld: felder[0]?.ref ?? '', op: '=', wert: '' }])}>Filter</Button>
    </div>
  );
}

// ---------------------------------------------------------------- Designer
function Designer({ id, quellen, onZurueck }: { id: number | null; quellen: QuelleInfo[]; onZurueck: (neuLaden: boolean) => void }) {
  const can = useCan();
  const an = useFunktion();
  const darfPflegen = can('tco.werte:edit');
  const [name, setName] = useState('');
  const [beschreibung, setBeschreibung] = useState('');
  const [d, setD] = useState<Definition | null>(id ? null : quellen[0] ? leereDefinition(quellen[0].tabelle) : null);
  const [jahr, setJahr] = useState(new Date().getFullYear());
  const [vorschau, setVorschau] = useState<Vorschau | null>(null);
  const [vFehler, setVFehler] = useState<string | null>(null);
  const [rechnet, setRechnet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  const [offen, setOffen] = useState<string | null>(null);
  const lauf = useRef(0);

  useEffect(() => {
    if (!id) return;
    api.get<{ name: string; beschreibung: string | null; definition: Definition }>(`${EW}/definitionen/${id}`)
      .then((r) => { setName(r.name); setBeschreibung(r.beschreibung ?? ''); setD(r.definition); })
      .catch((e) => setError((e as Error).message));
  }, [id]);

  // Live-Vorschau: kurz nach der letzten Änderung neu rechnen
  useEffect(() => {
    if (!d) return;
    const n = ++lauf.current;
    const t = setTimeout(() => {
      setRechnet(true);
      api.post<Vorschau>(`${EW}/vorschau`, { definition: d, jahr, name: name || 'Vorschau' })
        .then((v) => { if (n === lauf.current) { setVorschau(v); setVFehler(null); } })
        .catch((e) => { if (n === lauf.current) { setVorschau(null); setVFehler((e as Error).message); } })
        .finally(() => { if (n === lauf.current) setRechnet(false); });
    }, 600);
    return () => clearTimeout(t);
  }, [d, jahr, name]);

  const q = quellen.find((x) => x.tabelle === d?.quelle);
  const felder = useMemo(() => alleFelder(q), [q]);
  if (error && !d) return <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>;
  if (!d) return quellen.length ? <BusyIndicator active /> : <MessageStrip design="Critical" hideCloseButton>Es ist keine Datenquelle freigegeben, die du lesen darfst.</MessageStrip>;

  const setze = (p: Partial<Definition>) => setD({ ...d, ...p });
  const setK = (i: number, p: Partial<Kennzahl>) => setze({ kennzahlen: d.kennzahlen.map((k, j) => (j === i ? { ...k, ...p } : k)) });
  const setB = (i: number, p: Partial<Berechnet>) => setze({ berechnet: d.berechnet.map((k, j) => (j === i ? { ...k, ...p } : k)) });
  const setA = (p: Partial<Definition['ausgabe']>) => setze({ ausgabe: { ...d.ausgabe, ...p } });
  const spalten = [...d.kennzahlen, ...d.berechnet];
  const kennzahlAus = (f: Feld & { ref: string }) => {
    const funktion: Funktion = f.typ === 'ZAHL' ? 'SUMME' : 'EINDEUTIG';
    setze({ kennzahlen: [...d.kennzahlen, { id: naechsteId('k', d.kennzahlen), name: `${FUNKTION_TEXT[funktion]} ${f.text}`, funktion, feld: f.ref, filter: [], einheit: '', stellen: f.typ === 'ZAHL' ? 2 : 0 }] });
  };
  const quelleWechseln = (t: string) => setD({ ...leereDefinition(t), ausgabe: d.ausgabe, kennzahlen: [{ ...leereDefinition(t).kennzahlen[0] }] });

  async function sichern() {
    setError(null);
    try {
      const body = { name: name.trim(), beschreibung: beschreibung.trim() || null, definition: d };
      const r = id ? await api.put<{ text: string }>(`${EW}/definitionen/${id}`, body) : await api.post<{ text: string }>(`${EW}/definitionen`, body);
      toast(r.text);
      onZurueck(true);
    } catch (e) { setError((e as Error).message); }
  }
  async function entfernen() {
    setLoeschen(false);
    try { const r = await api.del<{ text: string }>(`${EW}/definitionen/${id}`); toast(r.text, 5000); onZurueck(true); } catch (e) { setError((e as Error).message); }
  }

  const datumsfelder = felder.filter((f) => f.typ === 'DATUM');
  return (
    <AppPage title={id ? name || 'Eigener Wert' : 'Neuer Eigener Wert'} subtitle={q ? `Datenquelle: ${q.name}` : undefined}
             actions={<Button design="Transparent" icon="nav-back" onClick={() => onZurueck(false)}>Zur Liste</Button>}
             footer={<FussLeiste endContent={<>
               {darfPflegen && <Button design="Emphasized" icon="save" disabled={!name.trim()} onClick={sichern}>Sichern</Button>}
               {darfPflegen && id && <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Löschen</Button>}
             </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!an('tco.werte.praesentation') && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Die Funktion „Eigene Werte in Präsentationen und Folien“ ist abgeschaltet – gesicherte Werte erscheinen nicht im Katalog der Präsentationen.
        </MessageStrip>
      )}
      <div className="portal-ew__kopf">
        <div><Label required>Name</Label><Input style={{ width: '100%' }} value={name} maxlength={120} readonly={!darfPflegen} placeholder="z. B. Mitglieder nach Geschlecht" onInput={(e) => setName(e.target.value)} /></div>
        <div><Label>Beschreibung</Label><Input style={{ width: '100%' }} value={beschreibung} maxlength={1000} readonly={!darfPflegen} onInput={(e) => setBeschreibung(e.target.value)} /></div>
        <div><Label>Jahr der Vorschau</Label>
          <Select style={{ width: '100%' }} onChange={(e) => setJahr(Number((e.detail.selectedOption as HTMLElement).dataset.j))}>
            {JAHRE.map((j) => <Option key={j} data-j={j} selected={j === jahr}>{String(j)}</Option>)}
          </Select>
        </div>
      </div>

      <div className="portal-ew__raster">
        {/* ---------------------------------------------------------------- 1 Datenquelle */}
        <Section title="1 · Datenquelle" className="portal-ew__spalte">
          <Select style={{ width: '100%' }} disabled={!darfPflegen} onChange={(e) => quelleWechseln((e.detail.selectedOption as HTMLElement).dataset.t!)}>
            {quellen.map((x) => <Option key={x.tabelle} data-t={x.tabelle} selected={x.tabelle === d.quelle}>{x.name}</Option>)}
          </Select>
          {q?.beschreibung && <Text className="portal-muted portal-small">{q.beschreibung}</Text>}
          {(q?.personenbezogen || q?.verknuepfungen.some((v) => v.personenbezogen)) && (
            <MessageStrip design="Information" hideCloseButton className="portal-ew__hinweis">
              Personenbezogen: nur Kennzahlen über Gruppen mit mindestens 3 Personen, nie einzelne Zeilen.
            </MessageStrip>
          )}
          <Title level="H6" className="portal-ew__untertitel">Felder</Title>
          <ul className="portal-ew__felder">
            {q?.felder.map((f) => (
              <li key={f.name}>
                <Icon name={TYP_ICON[f.typ]} className="portal-ew__typ" /><span>{f.text}</span>
                {darfPflegen && <Button design="Transparent" icon="add" tooltip="Als Kennzahl" onClick={() => kennzahlAus({ ...f, ref: f.name })} />}
              </li>
            ))}
          </ul>
          {q?.verknuepfungen.map((v) => (
            <div key={v.feld}>
              <Title level="H6" className="portal-ew__untertitel">{v.name} <span className="portal-muted portal-small">über {v.feld}</span></Title>
              <ul className="portal-ew__felder">
                {v.felder.map((f) => (
                  <li key={f.name}>
                    <Icon name={TYP_ICON[f.typ]} className="portal-ew__typ" /><span>{f.text}</span>
                    {darfPflegen && <Button design="Transparent" icon="add" tooltip="Als Kennzahl" onClick={() => kennzahlAus({ ...f, ref: `${v.feld}.${f.name}`, text: `${v.name} › ${f.text}` })} />}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Section>

        {/* ---------------------------------------------------------------- 2 Wert */}
        <div className="portal-ew__spalte">
          <Section title="2 · Kennzahlen" count={d.kennzahlen.length}
                   actions={<Button design="Transparent" icon="add" disabled={d.kennzahlen.length >= 12} onClick={() => setze({ kennzahlen: [...d.kennzahlen, { id: naechsteId('k', d.kennzahlen), name: `Kennzahl ${d.kennzahlen.length + 1}`, funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 }] })}>Kennzahl</Button>}>
            {d.kennzahlen.map((k, i) => (
              <div key={k.id} className="portal-ew__karte">
                <div className="portal-ew__zeile">
                  <span className="portal-ew__id">{k.id}</span>
                  <Input style={{ flex: '1 1 10rem' }} value={k.name} onInput={(e) => setK(i, { name: e.target.value })} />
                  <Select style={{ width: '10rem' }} onChange={(e) => setK(i, { funktion: (e.detail.selectedOption as HTMLElement).dataset.f as Funktion })}>
                    {(Object.keys(FUNKTION_TEXT) as Funktion[]).map((f) => <Option key={f} data-f={f} selected={f === k.funktion}>{FUNKTION_TEXT[f]}</Option>)}
                  </Select>
                  <FeldWahl felder={felder} wert={k.feld} leer={k.funktion === 'ANZAHL' ? 'alle Zeilen' : 'Feld wählen'} breite="12rem"
                            typen={['SUMME', 'MITTEL', 'MIN', 'MAX'].includes(k.funktion) ? ['ZAHL'] : undefined} onWahl={(ref) => setK(i, { feld: ref })} />
                  <Input style={{ width: '4.5rem' }} value={k.einheit} placeholder="Einheit" maxlength={12} onInput={(e) => setK(i, { einheit: e.target.value })} />
                  <Input style={{ width: '3.5rem' }} type="Number" value={String(k.stellen)} title="Nachkommastellen" onInput={(e) => setK(i, { stellen: Math.max(0, Math.min(4, Number(e.target.value) || 0)) })} />
                  <Button design="Transparent" icon="filter" tooltip="Filter nur für diese Kennzahl" onClick={() => setOffen(offen === k.id ? null : k.id)}>{k.filter.length ? String(k.filter.length) : ''}</Button>
                  <Button design="Transparent" icon="decline" tooltip="Kennzahl entfernen" disabled={d.kennzahlen.length === 1} onClick={() => setze({ kennzahlen: d.kennzahlen.filter((_x, j) => j !== i) })} />
                </div>
                {offen === k.id && <FilterListe felder={felder} liste={k.filter} onAendern={(l) => setK(i, { filter: l })} />}
              </div>
            ))}
          </Section>

          <Section title="Filter" count={d.filter.length || undefined}>
            <FilterListe felder={felder} liste={d.filter} onAendern={(l) => setze({ filter: l })} />
          </Section>

          <Section title="Zeitraum">
            <div className="portal-ew__zeile">
              <Select style={{ width: '14rem' }} onChange={(e) => setze({ zeitraum: { ...d.zeitraum, art: (e.detail.selectedOption as HTMLElement).dataset.z as Definition['zeitraum']['art'] } })}>
                {(Object.keys(ZEITRAUM_TEXT) as (keyof typeof ZEITRAUM_TEXT)[]).map((z) => <Option key={z} data-z={z} selected={z === d.zeitraum.art}>{ZEITRAUM_TEXT[z]}</Option>)}
              </Select>
              {d.zeitraum.art !== 'ALLE' && (
                <FeldWahl felder={felder} wert={d.zeitraum.feld} typen={d.zeitraum.art === 'JAHR' ? ['DATUM', 'ZAHL'] : ['DATUM']} breite="12rem"
                          leer={`Datumsfeld: ${felder.find((f) => f.ref === (d.zeitraum.art === 'STICHTAG' ? q?.zeitfeld : q?.zeitfeld))?.text ?? 'bitte wählen'}`}
                          onWahl={(ref) => setze({ zeitraum: { ...d.zeitraum, feld: ref } })} />
              )}
            </div>
            {d.zeitraum.art === 'STICHTAG' && (
              <div className="portal-ew__zeile">
                <Label>gültig bis</Label>
                <FeldWahl felder={felder} wert={d.zeitraum.bisFeld} typen={['DATUM']} breite="12rem" leer={felder.find((f) => f.ref === q?.bisfeld)?.text ?? 'ohne'}
                          onWahl={(ref) => setze({ zeitraum: { ...d.zeitraum, bisFeld: ref } })} />
                <Select style={{ width: '10rem' }} onChange={(e) => setze({ zeitraum: { ...d.zeitraum, stichtag: (e.detail.selectedOption as HTMLElement).dataset.s as Definition['zeitraum']['stichtag'] } })}>
                  <Option data-s="JAHRESENDE" selected={d.zeitraum.stichtag === 'JAHRESENDE'}>Jahresende</Option>
                  <Option data-s="HEUTE" selected={d.zeitraum.stichtag === 'HEUTE'}>heute</Option>
                  <Option data-s="DATUM" selected={d.zeitraum.stichtag === 'DATUM'}>Datum</Option>
                </Select>
                {d.zeitraum.stichtag === 'DATUM' && <Input style={{ width: '7rem' }} value={d.zeitraum.datum ?? ''} placeholder="TT.MM.JJJJ" onInput={(e) => setze({ zeitraum: { ...d.zeitraum, datum: e.target.value } })} />}
              </div>
            )}
            <Text className="portal-muted portal-small">
              In Präsentationen und Folien gilt das Jahr der Sitzung bzw. das gewählte Jahr; „Vorjahr“ verschiebt den Zeitraum um ein Jahr.
            </Text>
          </Section>

          <Section title="Gruppierung">
            <div className="portal-ew__zeile">
              <Select style={{ width: '10rem' }} onChange={(e) => setze({ gruppierung: { ...d.gruppierung, art: (e.detail.selectedOption as HTMLElement).dataset.g as Definition['gruppierung']['art'] } })}>
                <Option data-g="KEINE" selected={d.gruppierung.art === 'KEINE'}>keine</Option>
                <Option data-g="ZEIT" selected={d.gruppierung.art === 'ZEIT'}>nach Zeit</Option>
                <Option data-g="FELD" selected={d.gruppierung.art === 'FELD'}>nach Feld</Option>
              </Select>
              {d.gruppierung.art === 'ZEIT' && (
                <>
                  <Select style={{ width: '8rem' }} onChange={(e) => setze({ gruppierung: { ...d.gruppierung, einheit: (e.detail.selectedOption as HTMLElement).dataset.e as Definition['gruppierung']['einheit'] } })}>
                    {(['MONAT', 'QUARTAL', 'JAHR'] as const).map((x) => <Option key={x} data-e={x} selected={d.gruppierung.einheit === x}>{x === 'MONAT' ? 'Monat' : x === 'QUARTAL' ? 'Quartal' : 'Jahr'}</Option>)}
                  </Select>
                  {d.zeitraum.art !== 'STICHTAG' && <FeldWahl felder={datumsfelder} wert={d.gruppierung.feld} breite="12rem" leer="Datumsfeld des Zeitraums" onWahl={(ref) => setze({ gruppierung: { ...d.gruppierung, feld: ref } })} />}
                </>
              )}
              {d.gruppierung.art === 'FELD' && <FeldWahl felder={felder} wert={d.gruppierung.feld} leer="Feld wählen" breite="14rem" onWahl={(ref) => setze({ gruppierung: { ...d.gruppierung, feld: ref } })} />}
            </div>
            {d.gruppierung.art === 'ZEIT' && d.zeitraum.art === 'STICHTAG' && <Text className="portal-muted portal-small">Stichtag und Zeit: Bestand am Ende jedes Zeitraums.</Text>}
          </Section>

          <Section title="Berechnete Felder" count={d.berechnet.length || undefined}
                   actions={<Button design="Transparent" icon="add" disabled={d.berechnet.length >= 12} onClick={() => setze({ berechnet: [...d.berechnet, { id: naechsteId('b', d.berechnet), name: `Formel ${d.berechnet.length + 1}`, formel: '', einheit: '', stellen: 1 }] })}>Formel</Button>}>
            {d.berechnet.map((b, i) => (
              <div key={b.id} className="portal-ew__zeile">
                <span className="portal-ew__id">{b.id}</span>
                <Input style={{ width: '10rem' }} value={b.name} onInput={(e) => setB(i, { name: e.target.value })} />
                <Input style={{ flex: '1 1 12rem' }} value={b.formel} placeholder="z. B. RUNDEN(k1 / k2 * 100; 1)" onInput={(e) => setB(i, { formel: e.target.value })} />
                <Input style={{ width: '4.5rem' }} value={b.einheit} placeholder="Einheit" maxlength={12} onInput={(e) => setB(i, { einheit: e.target.value })} />
                <Input style={{ width: '3.5rem' }} type="Number" value={String(b.stellen)} onInput={(e) => setB(i, { stellen: Math.max(0, Math.min(4, Number(e.target.value) || 0)) })} />
                <Button design="Transparent" icon="decline" tooltip="Entfernen" onClick={() => setze({ berechnet: d.berechnet.filter((_x, j) => j !== i) })} />
              </div>
            ))}
            <Text className="portal-muted portal-small">
              Bezüge: {spalten.map((s) => `${s.id} = ${s.name}`).join(' · ')}. Rechnen: + − × ÷, Klammern, Vergleich (= &lt;&gt; &lt; &gt; …);
              WENN(b; x; y), RUNDEN(x; n), ABS, MIN, MAX, VORJAHR(x), KUMULIERT(x), ANTEIL(x) in %. Argumente mit „;“ trennen.
            </Text>
          </Section>
        </div>

        {/* ---------------------------------------------------------------- 3 Ausgabe */}
        <Section title="3 · Ausgabe" className="portal-ew__spalte"
                 status={rechnet ? <BusyIndicator active size="S" /> : undefined}>
          <TabContainer onTabSelect={(e) => setA({ art: (e.detail.tab as HTMLElement).dataset.key as Definition['ausgabe']['art'] })}>
            {(['KACHEL', 'DIAGRAMM', 'TABELLE'] as const).map((a) => <Tab key={a} data-key={a} text={AUSGABE_TEXT[a]} selected={d.ausgabe.art === a} />)}
          </TabContainer>
          {d.ausgabe.art === 'DIAGRAMM' && (
            <div className="portal-ew__optionen">
              <Select style={{ width: '9rem' }} onChange={(e) => setA({ diagramm: (e.detail.selectedOption as HTMLElement).dataset.a as Definition['ausgabe']['diagramm'] })}>
                <Option data-a="SAEULEN" selected={d.ausgabe.diagramm === 'SAEULEN'}>Säulen</Option>
                <Option data-a="LINIE" selected={d.ausgabe.diagramm === 'LINIE'}>Linie</Option>
                <Option data-a="KOMBI" selected={d.ausgabe.diagramm === 'KOMBI'}>Kombi</Option>
              </Select>
              {spalten.map((s) => (
                <span key={s.id} className="portal-ew__reihe">
                  <CheckBox text={s.name} checked={!d.ausgabe.reihen.length || d.ausgabe.reihen.includes(s.id)}
                            onChange={(e) => {
                              const alle = d.ausgabe.reihen.length ? d.ausgabe.reihen : spalten.map((x) => x.id);
                              const l = e.target.checked ? [...alle, s.id] : alle.filter((x) => x !== s.id);
                              setA({ reihen: l.length === spalten.length ? [] : [...new Set(l)] });
                            }} />
                  {d.ausgabe.diagramm === 'KOMBI' && <CheckBox text="als Linie" checked={d.ausgabe.linien.includes(s.id)}
                    onChange={(e) => setA({ linien: e.target.checked ? [...d.ausgabe.linien, s.id] : d.ausgabe.linien.filter((x) => x !== s.id) })} />}
                </span>
              ))}
            </div>
          )}
          {d.ausgabe.art === 'TABELLE' && (
            <div className="portal-ew__optionen">
              <CheckBox text="Anteil je Kennzahl" checked={d.ausgabe.anteil} onChange={(e) => setA({ anteil: e.target.checked })} />
              <CheckBox text="Gesamtzeile" checked={d.ausgabe.summe} onChange={(e) => setA({ summe: e.target.checked })} />
            </div>
          )}
          {d.ausgabe.art === 'KACHEL' && (
            <div className="portal-ew__optionen portal-ew__ampel">
              {spalten.map((s) => {
                const a = d.ausgabe.ampel.find((x) => x.kennzahl === s.id);
                const setAmpel = (p: Partial<{ gut: number; schlecht: number }> | null) => setA({
                  ampel: p === null ? d.ausgabe.ampel.filter((x) => x.kennzahl !== s.id)
                    : [...d.ausgabe.ampel.filter((x) => x.kennzahl !== s.id), { kennzahl: s.id, gut: 0, schlecht: 0, ...a, ...p }],
                });
                return (
                  <div key={s.id} className="portal-ew__zeile">
                    <CheckBox text={`Ampel ${s.name}`} checked={!!a} onChange={(e) => setAmpel(e.target.checked ? {} : null)} />
                    {a && <>
                      <Label>grün ab</Label><Input style={{ width: '5rem' }} type="Number" value={String(a.gut)} onInput={(e) => setAmpel({ gut: Number(e.target.value) || 0 })} />
                      <Label>rot bei</Label><Input style={{ width: '5rem' }} type="Number" value={String(a.schlecht)} onInput={(e) => setAmpel({ schlecht: Number(e.target.value) || 0 })} />
                    </>}
                  </div>
                );
              })}
              <Text className="portal-muted portal-small">grün ≥ rot: höher ist besser; sonst niedriger ist besser. Dazwischen gelb.</Text>
            </div>
          )}

          <div className="portal-ew__vorschau">
            {vFehler && <MessageStrip design="Critical" hideCloseButton>{vFehler}</MessageStrip>}
            {vorschau?.ergebnis.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton className="portal-ew__hinweis">{h}</MessageStrip>)}
            {vorschau && d.ausgabe.art === 'KACHEL' && (
              <div className="portal-ew__kacheln">{vorschau.kacheln.map((k) => <KpiTile key={k.key} kpi={k} />)}</div>
            )}
            {vorschau && d.ausgabe.art === 'DIAGRAMM' && <FolienDiagramm d={vorschau.diagramm} breite={560} hoehe={320} />}
            {vorschau && d.ausgabe.art === 'TABELLE' && (
              <div className="portal-tabrahmen"><table className="portal-ew__tabelle">
                <thead><tr>{vorschau.tabelle.kopf.map((h, i) => <th key={i} className={i ? 'portal-ew__zahl' : ''}>{h}</th>)}</tr></thead>
                <tbody>{vorschau.tabelle.zeilen.map((z, i) => (
                  <tr key={i} className={z[0] === 'Gesamt' ? 'portal-ew__summe' : ''}>{z.map((c, j) => <td key={j} className={j ? 'portal-ew__zahl' : ''}>{c}</td>)}</tr>
                ))}</tbody>
              </table></div>
            )}
            {vorschau && <Text className="portal-muted portal-small">{vorschau.ergebnis.zeitraumText}</Text>}
          </div>
        </Section>
      </div>
      <ConfirmDialog open={loeschen} danger title="Eigenen Wert löschen" confirmText="Löschen"
                     text={`„${name}“ löschen? Folien, die ihn verwenden, zeigen danach einen Hinweis statt der Werte.`}
                     onCancel={() => setLoeschen(false)} onConfirm={entfernen} />
    </AppPage>
  );
}

// ---------------------------------------------------------------- Liste
export function EigeneWerte() {
  const can = useCan();
  const [liste, setListe] = useState<DefListe | null>(null);
  const [quellen, setQuellen] = useState<QuelleInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offen, setOffen] = useState<number | 'neu' | null>(null);
  const laden = () => {
    api.get<DefListe>(`${EW}/definitionen`).then(setListe).catch((e) => setError((e as Error).message));
    api.get<QuelleInfo[]>(`${EW}/quellen`).then(setQuellen).catch((e) => setError((e as Error).message));
  };
  useEffect(() => { laden(); }, []);

  if (offen !== null && quellen) {
    return <Designer key={String(offen)} id={offen === 'neu' ? null : offen} quellen={quellen} onZurueck={(neu) => { setOffen(null); if (neu) laden(); }} />;
  }
  return (
    <AppPage title="Eigene Werte" subtitle="Kennzahlen, Diagramme und Tabellen aus freigegebenen Tabellen – für Präsentationen und Folien"
             actions={can('tco.werte:edit') ? <Button design="Emphasized" icon="add" disabled={!quellen?.length} onClick={() => setOffen('neu')}>Neuer Eigener Wert</Button> : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {liste && !liste.praesentation && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          „Eigene Werte in Präsentationen und Folien“ ist abgeschaltet (Einstellungen → Funktionen).
        </MessageStrip>
      )}
      <Section title="Gesicherte Eigene Werte" count={liste?.definitionen.length} flush>
        {!liste ? <BusyIndicator active /> : !liste.definitionen.length ? (
          <div className="portal-empty">Noch keine Eigenen Werte{can('tco.werte:edit') ? ' – mit „Neuer Eigener Wert“ beginnen.' : '.'}</div>
        ) : (
          <div className="portal-tabrahmen"><table className="portal-ew__tabelle portal-ew__liste">
            <thead><tr><th>Name</th><th>Datenquelle</th><th>Ausgabe</th><th className="portal-ew__zahl">Kennzahlen</th><th>Im Katalog</th><th>Geändert</th></tr></thead>
            <tbody>
              {liste.definitionen.map((x) => (
                <tr key={x.id} className="portal-ew__klick" onClick={() => setOffen(x.id)}>
                  <td><b>{x.name}</b>{x.beschreibung && <div className="portal-muted portal-small">{x.beschreibung}</div>}</td>
                  <td>{x.quelleName}</td>
                  <td>{AUSGABE_TEXT[x.ausgabe] ?? x.ausgabe}</td>
                  <td className="portal-ew__zahl">{x.kennzahlen}</td>
                  <td className="portal-small">{x.gruppiert ? `EW_${x.id} · ` : ''}EW_{x.id}_1 …</td>
                  <td className="portal-small">{datum(x.geaendert_am ?? x.angelegt_am)}{x.angelegt_von ? ` · ${x.angelegt_von}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Section>
      <Text className="portal-muted portal-small">
        Gesicherte Werte stehen in den Präsentationen, im Sammelkorb und in der Folien-Pflegemaske im Bereich „Eigene Werte“ – mit den Rechten
        der Betrachter: Wer die Datenquelle nicht lesen darf, sieht statt der Werte einen Hinweis.
      </Text>
    </AppPage>
  );
}
