import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, Input, Label, MessageStrip, Option, SegmentedButton, SegmentedButtonItem, Select, Text,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Section } from '@core/components/Section';
import { useBreite } from '@core/components/useBreite';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { KpiTile } from '../dashboard/KpiTile';
import { KPI_ZIEL } from '../dashboard/Dashboard';
import { useGemerkt } from '../dashboard/merken';
import type { Kpi } from '../dashboard/typen';
import { FolienDiagramm } from '../folien/FolienDiagramm';
import type { KatalogEintrag, VorschauDiagramm, VorschauKpi } from '../folien/folien';
import { csvHerunterladen } from '@core/csv';
import { AboDialog } from './AboDialog';
import { aufschluesselbar, diagrammTabelle, DrillDialog } from './DrillDialog';
import '../dashboard/dashboard.css';
import './cockpit.css';

/**
 * App „Cockpits“ (BI-Stufe B1): eigene Übersichten aus Bausteinen des Katalogs der Präsentationen – Kennzahlen,
 * Diagramme, Tabellen, Eigene Werte und Eigene Diagramme. Jahr als gemeinsamer Filter; jeder Baustein lädt einzeln
 * (Kennzahlen zusammen, weil der Server sie je Jahr ohnehin gemeinsam rechnet) und zeigt nur, was man sehen darf.
 * Bearbeiten: Katalog links anklicken, Bausteine ziehen oder mit den Pfeilen verschieben, Breite ¼ bis ganz.
 */
const CK = '/api/m/tco/cockpits';

type Typ = 'KPI' | 'DIAGRAMM' | 'TABELLE';
interface Baustein { id: string; typ: Typ; schluessel: string; breite: number }
interface Cockpit {
  id: number; name: string; beschreibung: string; freigabe: 'PRIVAT' | 'ALLE'; bausteine: Baustein[];
  eigen: boolean; besitzer: string; darf_aendern: boolean; geaendert_am: string | null; geaendert_von: string | null;
  /** Standard-Cockpit „Verein“ aus der Vereinsübersicht (Id 0): nicht änderbar, kopierbar */
  standard?: boolean;
}
interface Liste { cockpits: Cockpit[]; darf_pflegen: boolean }
interface Inhalt { id: string; kpi?: VorschauKpi; diagramm?: VorschauDiagramm; tabelle?: { titel: string; kopf: string[]; zeilen: string[][] }; hinweis?: string }
interface Katalog { kpis: KatalogEintrag[]; diagramme: KatalogEintrag[]; tabellen: KatalogEintrag[] }
type Entwurf = Pick<Cockpit, 'name' | 'beschreibung' | 'freigabe' | 'bausteine'> & { id: number | null; eigen: boolean };

const MAX = 40;
const BREITE_VORGABE: Record<Typ, number> = { KPI: 1, DIAGRAMM: 2, TABELLE: 4 };
const BREITE_TEXT: Record<number, string> = { 1: '¼', 2: '½', 3: '¾', 4: 'ganz' };
const TYP_TEXT: Record<Typ, string> = { KPI: 'Kennzahlen', DIAGRAMM: 'Diagramme', TABELLE: 'Tabellen' };
const neueId = () => Math.random().toString(36).slice(2, 10);
const HEUTE_JAHR = new Date().getFullYear();
const JAHRE = Array.from({ length: 6 }, (_, i) => HEUTE_JAHR - i);

const kpiAus = (k: VorschauKpi): Kpi => ({
  key: k.key, title: k.title, subtitle: k.subtitle, value: k.value, unit: k.unit, delta: k.delta, trend: k.trend as Kpi['trend'],
  state: k.state as Kpi['state'], details: k.details, icon: '', hasDetail: false, todo: false,
});

/** Inhalte laden: Kennzahlen in einer Anfrage, Diagramme und Tabellen je einzeln (parallel) */
function useInhalte(bausteine: Baustein[], jahr: number) {
  const [inhalte, setInhalte] = useState<Record<string, Inhalt>>({});
  const geladen = useRef(new Map<string, string>());
  useEffect(() => {
    // bei anderem Jahr alles neu; sonst nur, was neu dazukam (Schlüssel geändert)
    const sig = (b: Baustein) => `${jahr}|${b.typ}|${b.schluessel}`;
    const neu = bausteine.filter((b) => geladen.current.get(b.id) !== sig(b));
    if (!neu.length) return;
    for (const b of neu) geladen.current.set(b.id, sig(b));
    setInhalte((alt) => { const x = { ...alt }; for (const b of neu) delete x[b.id]; return x; });
    const holen = (l: Baustein[]) => api.post<{ bausteine: Inhalt[] }>(`${CK}/inhalt`, { jahr, bausteine: l.map(({ id, typ, schluessel }) => ({ id, typ, schluessel })) })
      .then((r) => setInhalte((alt) => ({ ...alt, ...Object.fromEntries(r.bausteine.map((i) => [i.id, i])) })))
      .catch((e: Error) => setInhalte((alt) => ({ ...alt, ...Object.fromEntries(l.map((b) => [b.id, { id: b.id, hinweis: e.message }])) })));
    const kpis = neu.filter((b) => b.typ === 'KPI');
    if (kpis.length) void holen(kpis);
    for (const b of neu.filter((x) => x.typ !== 'KPI')) void holen([b]);
  }, [bausteine, jahr]);
  return inhalte;
}

/** Diagramm in der gemessenen Breite (eigene Komponente, damit die Messung beim ersten Zeichnen am Element hängt) */
function DiagrammBaustein({ d, schluessel, jahr }: { d: VorschauDiagramm; schluessel: string; jahr: number }) {
  const [ref, breite] = useBreite();
  const [drill, setDrill] = useState(false);
  return (
    <div ref={ref} className="portal-ck__diagramm">
      {/* Drilldown (B2): Werte als Tabelle, Export, Sprung in die App; bei Auswertungen Zeitraum nach Merkmal aufschlüsseln */}
      <div className="portal-ck__knoepfe">
        <Button design="Transparent" icon={aufschluesselbar(schluessel) ? 'drill-down' : 'table-view'} tooltip={aufschluesselbar(schluessel) ? 'Werte und Aufschlüsselung' : 'Werte als Tabelle'}
                onClick={() => setDrill(true)} />
        <Button design="Transparent" icon="excel-attachment" tooltip="Als Excel (CSV)" onClick={() => csvHerunterladen(`${d.titel} ${jahr}`, diagrammTabelle(d))} />
      </div>
      {breite > 0 && (
        <div className="portal-ck__klick" role="button" tabIndex={0} aria-label={`${d.titel}: Werte anzeigen`}
             onClick={() => setDrill(true)} onKeyDown={(e) => { if (e.key === 'Enter') setDrill(true); }}>
          <FolienDiagramm d={d} breite={breite} hoehe={Math.max(220, Math.min(340, Math.round(breite * 0.55)))} />
        </div>
      )}
      {drill && <DrillDialog schluessel={schluessel} d={d} jahr={jahr} onClose={() => setDrill(false)} />}
    </div>
  );
}

/** Inhalt eines Bausteins: Kachel (mit Sprung in die App), Diagramm in gemessener Breite oder Tabelle (Handy: Karten) */
function BausteinInhalt({ b, inhalt, jahr }: { b: Baustein; inhalt?: Inhalt; jahr: number }) {
  const can = useCan();
  const navigate = useNavigate();
  if (!inhalt) return <div className="portal-ck__laedt"><BusyIndicator active size="S" /></div>;
  if (inhalt.hinweis) return <MessageStrip design="Information" hideCloseButton>{inhalt.hinweis}</MessageStrip>;
  if (inhalt.kpi) {
    const z = KPI_ZIEL[b.schluessel];
    const ziel = z && can(z.recht) ? z : undefined;
    return <KpiTile kpi={kpiAus(inhalt.kpi)} app={ziel?.app} onPress={ziel ? () => navigate(ziel.pfad) : undefined} />;
  }
  if (inhalt.diagramm) return <DiagrammBaustein d={inhalt.diagramm} schluessel={b.schluessel} jahr={jahr} />;
  if (inhalt.tabelle) {
    const t = inhalt.tabelle;
    const columns = t.kopf.map((k, i) => ({ Header: k, accessor: `s${i}`, hAlign: i ? 'End' as const : undefined }));
    const data = t.zeilen.map((z) => Object.fromEntries(z.map((w, i) => [`s${i}`, w])));
    return (
      <div className="portal-ck__tabelle">
        <div className="portal-ck__tabkopf">
          <span className="portal-ck__titel">{t.titel}</span>
          <Button design="Transparent" icon="excel-attachment" tooltip="Als Excel (CSV)" onClick={() => csvHerunterladen(`${t.titel} ${jahr}`, [t.kopf, ...t.zeilen])} />
        </div>
        <ResponsiveTable columns={columns} data={data} ansicht={false} visibleRows={Math.min(12, Math.max(3, data.length))} />
      </div>
    );
  }
  return <MessageStrip design="Information" hideCloseButton>Keine Daten.</MessageStrip>;
}

/** Katalog beim Bearbeiten: Art wählen, suchen, nach Bereich gruppiert; Klick hängt an, Ziehen setzt an eine Stelle */
function KatalogWahl({ katalog, onDazu }: { katalog: Katalog | null; onDazu: (typ: Typ, key: string) => void }) {
  const [typ, setTyp] = useState<Typ>('KPI');
  const [suche, setSuche] = useState('');
  const l = katalog ? (typ === 'KPI' ? katalog.kpis : typ === 'DIAGRAMM' ? katalog.diagramme : katalog.tabellen) : [];
  const s = suche.trim().toLowerCase();
  const treffer = l.filter((x) => !s || `${x.titel} ${x.bereich} ${x.key}`.toLowerCase().includes(s));
  const bereiche = [...new Set(treffer.map((x) => x.bereich))];
  return (
    <Section title="Bausteine" className="portal-ck__katalog">
      <SegmentedButton accessibleName="Art der Bausteine" onSelectionChange={(e) => setTyp((e.detail.selectedItems[0] as HTMLElement).dataset.t as Typ)}>
        {(Object.keys(TYP_TEXT) as Typ[]).map((t) => <SegmentedButtonItem key={t} data-t={t} selected={t === typ}>{TYP_TEXT[t]}</SegmentedButtonItem>)}
      </SegmentedButton>
      <Input style={{ width: '100%', marginTop: '0.5rem' }} icon={undefined} placeholder="Suchen …" value={suche} accessibleName="Bausteine suchen"
             onInput={(e) => setSuche(e.target.value)} />
      {!katalog ? <BusyIndicator active /> : !treffer.length ? <div className="portal-empty">Nichts gefunden.</div> : (
        <div className="portal-ck__katalogliste">
          {bereiche.map((b) => (
            <div key={b}>
              <div className="portal-muted portal-small portal-ck__bereich">{b}</div>
              {treffer.filter((x) => x.bereich === b).map((x) => (
                <button key={x.key} type="button" className="portal-ck__eintrag" draggable title={x.key}
                        onDragStart={(e) => { e.dataTransfer.setData(ZUG, JSON.stringify({ neu: { typ, key: x.key } })); e.dataTransfer.effectAllowed = 'copy'; }}
                        onClick={() => onDazu(typ, x.key)}>
                  <span aria-hidden="true">+</span>{x.titel}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

const ZUG = 'application/x-portal-cockpit';
type Zug = { von: number } | { neu: { typ: Typ; key: string } };

export function Cockpits() {
  const can = useCan();
  const [liste, setListe] = useState<Liste | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gemerkt, setGemerkt] = useGemerkt<{ id: number | null }>('tco.cockpits.aktiv', { id: null });
  const [jahrW, setJahrW] = useGemerkt<{ jahr: number }>('tco.cockpits.jahr', { jahr: HEUTE_JAHR }, false);
  const [entwurf, setEntwurf] = useState<Entwurf | null>(null);
  const [katalog, setKatalog] = useState<Katalog | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  const [ueber, setUeber] = useState<number | null>(null);
  const [abos, setAbos] = useState(false);
  const jahr = jahrW.jahr;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Sprung aus der Vereinsübersicht („Als Cockpit“): ?cockpit=0
  useEffect(() => {
    const c = params.get('cockpit');
    if (c !== null && /^\d+$/.test(c)) { setGemerkt({ id: Number(c) }); setParams({}, { replace: true }); }
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const laden = (wahl?: number) => api.get<Liste>(CK).then((l) => {
    setListe(l);
    if (wahl) setGemerkt({ id: wahl });
  }).catch((e: Error) => setError(e.message));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void laden(); }, []);
  useEffect(() => {
    if (entwurf && !katalog) api.get<Katalog>(`${CK}/katalog?jahr=${jahr}`).then(setKatalog).catch((e: Error) => setError(e.message));
  }, [entwurf, katalog, jahr]);

  const aktiv = liste?.cockpits.find((c) => c.id === gemerkt.id) ?? liste?.cockpits[0] ?? null;
  const bausteine = useMemo(() => entwurf?.bausteine ?? aktiv?.bausteine ?? [], [entwurf, aktiv]);
  const inhalte = useInhalte(bausteine, jahr);
  const titel = useMemo(() => {
    const m = new Map<string, string>();
    if (katalog) for (const x of [...katalog.kpis, ...katalog.diagramme, ...katalog.tabellen]) m.set(x.key, x.titel);
    return m;
  }, [katalog]);

  const setB = (l: Baustein[]) => entwurf && setEntwurf({ ...entwurf, bausteine: l });
  const dazu = (typ: Typ, key: string, an?: number) => {
    if (!entwurf) return;
    if (entwurf.bausteine.length >= MAX) { toast(`Höchstens ${MAX} Bausteine je Cockpit.`); return; }
    const b: Baustein = { id: neueId(), typ, schluessel: key, breite: BREITE_VORGABE[typ] };
    const l = [...entwurf.bausteine];
    l.splice(an ?? l.length, 0, b);
    setB(l);
  };
  const schieben = (a: number, z: number) => {
    if (!entwurf || a === z || z < 0 || z >= entwurf.bausteine.length) return;
    const l = [...entwurf.bausteine];
    const [x] = l.splice(a, 1);
    l.splice(z, 0, x);
    setB(l);
  };
  const ablegen = (i: number) => (e: DragEvent) => {
    e.preventDefault(); setUeber(null);
    try {
      const z = JSON.parse(e.dataTransfer.getData(ZUG)) as Zug;
      if ('von' in z) schieben(z.von, i);
      else dazu(z.neu.typ, z.neu.key, i);
    } catch { /* fremdes Ziehen */ }
  };

  const neu = () => setEntwurf({ id: null, name: '', beschreibung: '', freigabe: 'PRIVAT', bausteine: [], eigen: true });
  const bearbeiten = (c: Cockpit) => setEntwurf({ id: c.id, name: c.name, beschreibung: c.beschreibung, freigabe: c.freigabe, bausteine: c.bausteine, eigen: c.eigen });
  const kopieren = (c: Cockpit) => {
    const namen = liste?.cockpits.map((x) => x.name) ?? [];
    const basis = c.standard ? 'Mein Verein' : c.name.replace(/ \(Kopie(?: \d+)?\)$/, '');
    let n = `${basis} (Kopie)`;
    for (let i = 2; namen.includes(n); i++) n = `${basis} (Kopie ${i})`;
    setEntwurf({ id: null, name: n, beschreibung: c.beschreibung, freigabe: 'PRIVAT', bausteine: c.bausteine.map((b) => ({ ...b, id: neueId() })), eigen: true });
  };
  const sichern = async () => {
    if (!entwurf) return;
    const body = { name: entwurf.name, beschreibung: entwurf.beschreibung, freigabe: entwurf.freigabe, bausteine: entwurf.bausteine };
    try {
      const r = entwurf.id ? await api.put<{ id: number; text: string }>(`${CK}/${entwurf.id}`, body) : await api.post<{ id: number; text: string }>(CK, body);
      toast(r.text);
      setEntwurf(null);
      await laden(r.id);
    } catch (e) { setError((e as Error).message); }
  };
  const weg = async () => {
    if (!entwurf?.id) return;
    try {
      const r = await api.del<{ text: string }>(`${CK}/${entwurf.id}`);
      toast(r.text);
      setLoeschen(false); setEntwurf(null); setGemerkt({ id: null });
      await laden();
    } catch (e) { setError((e as Error).message); }
  };

  const pflegen = !!liste?.darf_pflegen && can('tco.cockpit:edit');
  const jahrWahl = (
    <Select accessibleName="Jahr" style={{ width: '7rem' }} onChange={(e) => setJahrW({ jahr: Number((e.detail.selectedOption as HTMLElement).dataset.j) })}>
      {JAHRE.map((j) => <Option key={j} data-j={j} selected={j === jahr}>{j}</Option>)}
    </Select>
  );

  if (entwurf) {
    return (
      <AppPage title={entwurf.id ? `Cockpit „${entwurf.name || '…'}“ bearbeiten` : 'Neues Cockpit'} subtitle="Bausteine anklicken oder hineinziehen – Reihenfolge per Ziehen oder Pfeil"
               actions={<>{jahrWahl}<Button design="Transparent" icon="decline" onClick={() => setEntwurf(null)}>Abbrechen</Button></>}
               footer={<FussLeiste endContent={<>
                 {entwurf.id && <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Löschen</Button>}
                 <Button design="Emphasized" icon="save" disabled={!entwurf.name.trim()} onClick={() => void sichern()}>Sichern</Button>
               </>} />}>
        {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
        <div className="portal-ck__kopf">
          <div><Label required>Name</Label><Input style={{ width: '100%' }} value={entwurf.name} maxlength={120} placeholder="z. B. Jugend, Finanzen im Blick"
                                                   onInput={(e) => setEntwurf({ ...entwurf, name: e.target.value })} /></div>
          <div><Label>Beschreibung</Label><Input style={{ width: '100%' }} value={entwurf.beschreibung} maxlength={500}
                                                 onInput={(e) => setEntwurf({ ...entwurf, beschreibung: e.target.value })} /></div>
          {entwurf.eigen && <CheckBox text="Für alle mit „Cockpits ansehen“ freigeben" checked={entwurf.freigabe === 'ALLE'}
                                      onChange={(e) => setEntwurf({ ...entwurf, freigabe: e.target.checked ? 'ALLE' : 'PRIVAT' })} />}
        </div>
        <div className="portal-ck__bearbeiten">
          <KatalogWahl katalog={katalog} onDazu={(t, k) => dazu(t, k)} />
          <div className={`portal-ck__raster portal-ck__raster--edit${ueber === bausteine.length ? ' portal-ck__raster--ueber' : ''}`}
               onDragOver={(e) => { e.preventDefault(); setUeber(bausteine.length); }} onDragLeave={() => setUeber(null)} onDrop={ablegen(bausteine.length)}>
            {!bausteine.length && <div className="portal-empty portal-ck__leer">Links einen Baustein anklicken oder hierher ziehen.</div>}
            {bausteine.map((b, i) => (
              <div key={b.id} className={`portal-ck__baustein portal-ck__baustein--b${b.breite}${ueber === i ? ' portal-ck__baustein--ueber' : ''}`}
                   draggable onDragStart={(e) => { e.dataTransfer.setData(ZUG, JSON.stringify({ von: i })); e.dataTransfer.effectAllowed = 'move'; }}
                   onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setUeber(i); }} onDrop={(e) => { e.stopPropagation(); ablegen(i)(e); }}>
                <div className="portal-ck__werkzeug">
                  <span className="portal-ck__griff" aria-hidden="true">⋮⋮</span>
                  <span className="portal-small portal-ck__name" title={b.schluessel}>{titel.get(b.schluessel) ?? b.schluessel}</span>
                  <Select accessibleName="Breite" style={{ width: '5.5rem' }} onChange={(e) => setB(bausteine.map((x) => (x.id === b.id ? { ...x, breite: Number((e.detail.selectedOption as HTMLElement).dataset.b) } : x)))}>
                    {[1, 2, 3, 4].map((w) => <Option key={w} data-b={w} selected={w === b.breite}>{BREITE_TEXT[w]}</Option>)}
                  </Select>
                  <Button design="Transparent" icon="navigation-left-arrow" tooltip="Nach vorne" disabled={!i} onClick={() => schieben(i, i - 1)} />
                  <Button design="Transparent" icon="navigation-right-arrow" tooltip="Nach hinten" disabled={i === bausteine.length - 1} onClick={() => schieben(i, i + 1)} />
                  <Button design="Transparent" icon="decline" tooltip="Entfernen" onClick={() => setB(bausteine.filter((x) => x.id !== b.id))} />
                </div>
                <BausteinInhalt b={b} inhalt={inhalte[b.id]} jahr={jahr} />
              </div>
            ))}
          </div>
        </div>
        <ConfirmDialog open={loeschen} danger title="Cockpit löschen" confirmText="Löschen" text={`„${entwurf.name}“ löschen?`}
                       onConfirm={() => void weg()} onCancel={() => setLoeschen(false)} />
      </AppPage>
    );
  }

  return (
    <AppPage title="Cockpits" subtitle={aktiv?.beschreibung || 'Eigene Übersichten aus Kennzahlen, Diagrammen und Tabellen'}
             actions={<>
               {aktiv && <Button design="Transparent" icon="bell" onClick={() => setAbos(true)}>Abos und Alarme</Button>}
               {aktiv?.darf_aendern && <Button design="Transparent" icon="edit" onClick={() => bearbeiten(aktiv)}>Bearbeiten</Button>}
               {aktiv?.standard && can('tco.dashboard:display') && <Button design="Transparent" icon="business-objects-experience" onClick={() => navigate('/tco/uebersicht')}>Vereinsübersicht</Button>}
               {pflegen && aktiv && <Button design="Transparent" icon="copy" onClick={() => kopieren(aktiv)}>Kopieren</Button>}
               {pflegen && <Button design="Emphasized" icon="add" onClick={neu}>Neues Cockpit</Button>}
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {liste && (
        <div className="portal-ck__leiste">
          {liste.cockpits.length > 0 && (
            <Select accessibleName="Cockpit" style={{ width: '16rem', maxWidth: '100%' }} onChange={(e) => setGemerkt({ id: Number((e.detail.selectedOption as HTMLElement).dataset.id) })}>
              {liste.cockpits.map((c) => <Option key={c.id} data-id={c.id} selected={c.id === aktiv?.id}>{c.name}{c.freigabe === 'ALLE' && !c.eigen ? ` (${c.besitzer})` : ''}</Option>)}
            </Select>
          )}
          {jahrWahl}
        </div>
      )}
      {!liste ? <BusyIndicator active /> : !aktiv ? (
        <div className="portal-empty">Noch kein Cockpit{pflegen ? ' – mit „Neues Cockpit“ eins zusammenstellen.' : '.'}</div>
      ) : (
        <>
          {!aktiv.bausteine.length && <div className="portal-empty">Dieses Cockpit hat noch keine Bausteine.</div>}
          <div className="portal-ck__raster">
            {aktiv.bausteine.map((b) => (
              <div key={b.id} className={`portal-ck__baustein portal-ck__baustein--b${b.breite}`}><BausteinInhalt b={b} inhalt={inhalte[b.id]} jahr={jahr} /></div>
            ))}
          </div>
          <Text className="portal-muted portal-small">
            {aktiv.standard ? 'Standard-Cockpit aus der Vereinsübersicht – nur die Bereiche, die du sehen darfst. Zum Anpassen „Kopieren“.'
              : aktiv.freigabe === 'ALLE' ? `Geteilt von ${aktiv.besitzer || 'unbekannt'}` : 'Nur für dich'} · Jeder Baustein zeigt nur, was deine Rechte erlauben.
          </Text>
        </>
      )}
      {abos && aktiv && (
        <AboDialog cockpit={aktiv} onClose={() => setAbos(false)}
                   kpis={aktiv.bausteine.flatMap((b) => {
                     const k = b.typ === 'KPI' ? inhalte[b.id]?.kpi : undefined;
                     return k ? [{ schluessel: b.schluessel, titel: k.title, wert: k.value, einheit: k.unit }] : [];
                   }).filter((k, i, l) => l.findIndex((x) => x.schluessel === k.schluessel) === i)} />
      )}
    </AppPage>
  );
}
