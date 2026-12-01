import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, Input, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { CheckField, FieldBox, TextField } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { TCO } from '../util';
import {
  abbiegungDrehen, aufStrecke, bahnhofAnbinden, knotenAnbinden, knotenEinfuegen, knotenLoesen, knotenLoeschen, knotenVerschieben, konflikte, LABEL_LAGEN, linieAnlegen,
  linieLoeschen, linienAm, schrittSetzen, spanne, umbrechen, verbindungAnlegen, verbindungLoeschen, weg,
  type Konflikt, type LabelLage, type PpKnoten, type PpLinie, type Prozessplan as Plan, type Punkt,
} from '../../server/prozessplan/plan';
import './prozessplan.css';

/**
 * Prozesslandschaft als U-Bahnplan (Menü Vorstand): jede Linie ein Prozess, jeder Knoten ein Schritt, gestrichelt die Übergaben.
 * In der Mitte stehen die Umsteigebahnhöfe „Mitglieder“ und „Hallenbucher“ als Säulen über mehrere Zeilen – jede Linie fährt in ihrer
 * Zeile durch den Bahnhof, zu dem sie gehört. Zu jedem Knoten gibt es eine Erklärung und eine Checkliste (Schritte).
 *
 * Bearbeiten (Recht tco.prozessplan:edit): Knoten einfügen, benennen, erklären, Checkliste pflegen, auf dem Raster ziehen oder mit den
 * Pfeilen versetzen, als Bahnhof darstellen, an weitere Linien hängen und wieder lösen; Linien anlegen, an Bahnhöfe anbinden und löschen;
 * Verbindungen zwischen zwei Knoten ziehen. Der Plan zeigt sofort, wo sich Linien ohne gemeinsamen Knoten treffen. Gespeichert wird der
 * ganze Plan; die Rechenlogik steht in server/prozessplan/plan.ts.
 */
const PP = `${TCO}/prozessplan`;
const DX = 96, DY = 90, X0 = 84, Y0 = 70;
/** Zeichen je Zeile der Beschriftung – passt zwischen zwei Rasterspalten */
const BREITE = 14;
const px = (x: number) => X0 + x * DX;
const py = (y: number) => Y0 + y * DY;

interface Daten {
  plan: Plan; standard: boolean; geaendert_am: string | null; geaendert_von: string | null; konflikte: Konflikt[];
  akteure: Record<string, string>; systeme: Record<string, string>; farben: string[]; pflege: boolean;
}

/** Linienzug mit abgerundeten Ecken */
function pfad(p: Punkt[], r = 22): string {
  if (!p.length) return '';
  let d = `M ${p[0].x} ${p[0].y}`;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    if (c && (a.y === b.y) !== (b.y === c.y)) {
      const rr = Math.min(r, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
      const zu = (q: Punkt) => { const n = Math.hypot(q.x - b.x, q.y - b.y) || 1; return { x: b.x + ((q.x - b.x) / n) * rr, y: b.y + ((q.y - b.y) / n) * rr }; };
      const e = zu(a), f = zu(c);
      d += ` L ${e.x} ${e.y} Q ${b.x} ${b.y} ${f.x} ${f.y}`;
    } else d += ` L ${b.x} ${b.y}`;
  }
  return d;
}

/** Lage der Beschriftung: Versatz, Ausrichtung und Zeilenrichtung */
function beschriftung(lage: LabelLage, zeilen: number, i: number, gross: boolean): { dx: number; dy: number; anker: 'start' | 'middle' | 'end' } {
  const ab = gross ? 4 : 0;
  const unten = 24 + ab + i * 13, oben = -(15 + ab + (zeilen - 1 - i) * 13), mitte = (i - (zeilen - 1) / 2) * 13 + 4;
  switch (lage) {
    case 'o': return { dx: 0, dy: oben, anker: 'middle' };
    case 'r': return { dx: 17 + ab, dy: mitte, anker: 'start' };
    case 'l': return { dx: -(17 + ab), dy: mitte, anker: 'end' };
    case 'or': return { dx: 13 + ab, dy: oben, anker: 'start' };
    case 'ol': return { dx: -(13 + ab), dy: oben, anker: 'end' };
    case 'ur': return { dx: 13 + ab, dy: unten, anker: 'start' };
    case 'ul': return { dx: -(13 + ab), dy: unten, anker: 'end' };
    default: return { dx: 0, dy: unten, anker: 'middle' };
  }
}

/**
 * Stelle des Linienschilds (in Rasterkoordinaten): vor dem ersten Halt – bei einer Linie, die an einem Bahnhof beginnt, also links
 * neben der Säule –, sonst hinter dem letzten, sonst auf dem ersten Streckenstück. Eine Stelle, an der eine andere Linie fährt, scheidet aus.
 */
function schild(plan: Plan, l: PpLinie): Punkt | null {
  const p = weg(plan, l);
  if (!p.length) return null;
  if (p.length === 1) return { x: p[0].x - 0.42, y: p[0].y };
  const neben = (ende: Punkt, innen: Punkt): Punkt => { const n = Math.hypot(ende.x - innen.x, ende.y - innen.y) || 1; return { x: ende.x + ((ende.x - innen.x) / n) * 0.42, y: ende.y + ((ende.y - innen.y) / n) * 0.42 }; };
  const frei = (q: Punkt) => q.x >= -0.5 && q.y >= -0.5 && !aufStrecke(plan, q, l.id);
  const anfang = neben(p[0], p[1]), ende = neben(p[p.length - 1], p[p.length - 2]);
  if (frei(anfang)) return anfang;
  if (frei(ende)) return ende;
  return { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
}

export function Prozessplan() {
  const navigate = useNavigate();
  const [daten, setDaten] = useState<Daten | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [geaendert, setGeaendert] = useState(false);
  const [edit, setEdit] = useState(false);
  const [selK, setSelK] = useState<string | null>(null);
  const [selL, setSelL] = useState<string | null>(null);
  const [verbinden, setVerbinden] = useState(false);
  const [anbinden, setAnbinden] = useState<{ linie: string; nach: string }>({ linie: '', nach: '' });
  const [frage, setFrage] = useState<'standard' | 'linie' | 'verwerfen' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** abgehakte Schritte der Checklisten – nur für die laufende Sitzung, nicht gespeichert */
  const [haken, setHaken] = useState<Record<string, boolean>>({});
  const svgRef = useRef<SVGSVGElement>(null);
  const zieh = useRef<string | null>(null);

  const laden = useCallback(async () => {
    try {
      const d = await api.get<Daten>(PP);
      setDaten(d); setPlan(d.plan); setGeaendert(false); setError(null);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void laden(); }, [laden]);

  const aendern = useCallback((f: (p: Plan) => Plan) => { setPlan((p) => (p ? f(p) : p)); setGeaendert(true); }, []);
  const offen = useMemo(() => (plan ? konflikte(plan) : []), [plan]);

  if (!daten || !plan) {
    return <AppPage title="Prozesslandschaft">{error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <BusyIndicator active delay={0} />}</AppPage>;
  }

  const knoten = plan.knoten.find((k) => k.id === selK) ?? null;
  const linienDesKnotens = knoten ? linienAm(plan, knoten.id) : [];
  const linie = plan.linien.find((l) => l.id === selL) ?? linienDesKnotens[0] ?? null;
  const km = new Map(plan.knoten.map((k) => [k.id, k]));
  const spannen = new Map(plan.knoten.filter((k) => k.bahnhof).map((k) => [k.id, spanne(plan, k.id)]));
  const bahnhoefe = plan.knoten.filter((k) => k.bahnhof && spannen.get(k.id));
  const haltestellen = plan.knoten.filter((k) => !k.bahnhof);
  const maxX = Math.max(13, ...plan.knoten.map((k) => k.x)) + (edit ? 1 : 0);
  const maxY = Math.max(9, ...haltestellen.map((k) => k.y)) + (edit ? 1 : 0);
  const breite = px(maxX) + 150, hoehe = py(maxY) + 96;
  /** Punkt eines Knotens für eine Verbindung: bei einem Bahnhof die Stelle der Säule, die dem anderen Ende am nächsten liegt */
  const ende = (k: PpKnoten, gegen: PpKnoten): Punkt => {
    const sp = k.bahnhof ? spannen.get(k.id) : null;
    if (!sp) return { x: k.x, y: k.y };
    return { x: k.x, y: Math.max(sp.von, Math.min(sp.bis, gegen.bahnhof ? sp.von : gegen.y)) };
  };
  const hatInhalt = (k: PpKnoten) => !!k.erklaerung.trim() || k.schritte.length > 0;
  const text = (map: Record<string, string>, w: string) => map[w] ?? (w || '–');

  const knotenSetzen = (id: string, wert: Partial<PpKnoten>) => aendern((p) => ({ ...p, knoten: p.knoten.map((k) => (k.id === id ? { ...k, ...wert } : k)) }));
  const linieSetzen = (id: string, wert: Partial<PpLinie>) => aendern((p) => ({ ...p, linien: p.linien.map((l) => (l.id === id ? { ...l, ...wert } : l)) }));
  const versetzen = (dx: number, dy: number) => { if (knoten) aendern((p) => knotenVerschieben(p, knoten.id, knoten.x + dx, knoten.y + dy)); };

  const knotenKlick = (id: string) => {
    if (edit && verbinden && selK && selK !== id) {
      aendern((p) => verbindungAnlegen(p, selK, id));
      setVerbinden(false);
      toast('Verbindung angelegt – der Text lässt sich unten ergänzen.');
      return;
    }
    setSelK(id);
    if (selL && !linienAm(plan, id).some((l) => l.id === selL)) setSelL(null);
  };
  const raster = (e: { clientX: number; clientY: number }): Punkt | null => {
    const svg = svgRef.current, m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: Math.round((p.x - X0) / DX), y: Math.round((p.y - Y0) / DY) };
  };
  const ziehen = (e: { clientX: number; clientY: number }) => {
    const id = zieh.current;
    if (!id) return;
    const r = raster(e), k = km.get(id);
    if (r && k && (r.x !== k.x || (!k.bahnhof && r.y !== k.y))) aendern((p) => knotenVerschieben(p, id, r.x, r.y));
  };

  const einfuegen = () => {
    if (!linie) return;
    const nach = knoten && linie.halte.includes(knoten.id) ? knoten.id : linie.halte[linie.halte.length - 1] ?? null;
    const r = knotenEinfuegen(plan, linie.id, nach);
    if (!r.id) { toast('Mehr Knoten sind nicht möglich.'); return; }
    setPlan(r.plan); setGeaendert(true); setSelK(r.id); setSelL(linie.id);
  };
  const neueLinie = () => {
    const r = linieAnlegen(plan);
    if (!r.id) { toast('Mehr Linien sind nicht möglich.'); return; }
    setPlan(r.plan); setGeaendert(true); setSelL(r.id); setSelK(null);
  };
  const speichern = async () => {
    setBusy(true);
    try {
      // leere Zeilen der Checklisten fallen beim Speichern weg
      const sauber: Plan = { ...plan, knoten: plan.knoten.map((k) => ({ ...k, schritte: k.schritte.map((t) => t.trim()).filter(Boolean) })) };
      const r = await api.put<{ text: string }>(PP, sauber);
      toast(r.text);
      await laden();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const bestaetigt = async () => {
    const was = frage;
    setFrage(null);
    if (was === 'linie' && linie) { aendern((p) => linieLoeschen(p, linie.id)); setSelL(null); setSelK(null); }
    if (was === 'verwerfen') { setPlan(daten.plan); setGeaendert(false); setEdit(false); setVerbinden(false); }
    if (was === 'standard') {
      setBusy(true);
      try { const r = await api.del<{ text: string }>(PP); toast(r.text); setSelK(null); setSelL(null); await laden(); }
      catch (e) { setError((e as Error).message); } finally { setBusy(false); }
    }
  };
  const beenden = () => { if (geaendert) setFrage('verwerfen'); else { setEdit(false); setVerbinden(false); } };

  const andereLinien = knoten ? plan.linien.filter((l) => !l.halte.includes(knoten.id)) : [];
  const zielLinie = andereLinien.find((l) => l.id === anbinden.linie) ?? andereLinien[0] ?? null;
  const verbindungenDesKnotens = knoten ? plan.verbindungen.filter((v) => v.von === knoten.id || v.nach === knoten.id) : [];

  const aktionen = (
    <>
      {edit && <Button icon="add" onClick={neueLinie}>Neue Linie</Button>}
      {edit && <Button design="Emphasized" icon="save" disabled={!geaendert || busy} onClick={() => void speichern()}>Speichern</Button>}
      {edit && <Button design="Transparent" onClick={beenden}>{geaendert ? 'Verwerfen' : 'Bearbeiten beenden'}</Button>}
      {edit && !daten.standard && <Button design="Transparent" icon="reset" onClick={() => setFrage('standard')}>Standardplan</Button>}
      {!edit && daten.pflege && <Button design="Emphasized" icon="edit" onClick={() => setEdit(true)}>Plan bearbeiten</Button>}
    </>
  );

  return (
    <AppPage
      title="Prozesslandschaft"
      subtitle={daten.standard ? 'U-Bahnplan der Vereinsprozesse – Standardplan' : `U-Bahnplan der Vereinsprozesse – zuletzt geändert von ${daten.geaendert_von ?? 'unbekannt'}`}
      actions={aktionen}
    >
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {edit && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          {verbinden
            ? 'Verbindung ziehen: jetzt den zweiten Knoten im Plan anklicken.'
            : 'Knoten oder Bahnhof anklicken und unten ändern, im Plan ziehen oder mit den Pfeilen versetzen. Linien dürfen sich nur an einem gemeinsamen Knoten oder Bahnhof treffen.'}
        </MessageStrip>
      )}
      {offen.length > 0 && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          {offen.length === 1 ? 'Eine Stelle' : `${offen.length} Stellen`}, an denen sich Linien ohne gemeinsamen Knoten treffen (im Plan rot markiert): {offen.slice(0, 3).map((k) => k.text).join(' ')}{offen.length > 3 ? ' …' : ''}
        </MessageStrip>
      )}

      <div className="portal-pp__legende">
        {plan.linien.map((l) => (
          <button key={l.id} type="button" className={`portal-pp__chip${linie?.id === l.id ? ' portal-pp__chip--an' : ''}`} aria-pressed={linie?.id === l.id}
                  onClick={() => { setSelL(selL === l.id ? null : l.id); setSelK(null); }}>
            <span className="portal-pp__strich" style={{ background: l.farbe }} /><b>{l.id}</b><span>{l.name}</span>
          </button>
        ))}
      </div>

      <div className="portal-pp">
        <div className="portal-pp__karte">
          <svg
            ref={svgRef} viewBox={`0 0 ${breite} ${hoehe}`} role="group" aria-label="U-Bahnplan der Vereinsprozesse"
            className={edit ? 'portal-pp__svg portal-pp__svg--edit' : 'portal-pp__svg'}
            onPointerMove={ziehen} onPointerUp={() => { zieh.current = null; }} onPointerLeave={() => { zieh.current = null; }}
          >
            {edit && Array.from({ length: (maxX + 1) * (maxY + 1) }, (_, i) => (
              <circle key={i} className="portal-pp__raster" cx={px(i % (maxX + 1))} cy={py(Math.floor(i / (maxX + 1)))} r={1.6} />
            ))}
            {plan.verbindungen.map((v) => {
              const ka = km.get(v.von), kb = km.get(v.nach);
              if (!ka || !kb) return null;
              const a = ende(ka, kb), b = ende(kb, ka);
              const mx = (px(a.x) + px(b.x)) / 2, my = (py(a.y) + py(b.y)) / 2;
              const senkrecht = a.x === b.x;
              return (
                <g key={`${v.von}-${v.nach}`}>
                  <line className="portal-pp__verbindung" x1={px(a.x)} y1={py(a.y)} x2={px(b.x)} y2={py(b.y)} />
                  {v.text && <text className="portal-pp__vtext" x={senkrecht ? mx + 9 : mx} y={senkrecht ? my + 4 : my - 7} textAnchor={senkrecht ? 'start' : 'middle'}>{v.text}</text>}
                </g>
              );
            })}
            {plan.linien.map((l) => (
              <path key={l.id} className="portal-pp__linie" d={pfad(weg(plan, l).map((q) => ({ x: px(q.x), y: py(q.y) })))} stroke={l.farbe}
                    opacity={linie && linie.id !== l.id ? 0.18 : 1} />
            ))}
            {bahnhoefe.map((k) => {
              const sp = spannen.get(k.id)!, an = k.id === selK;
              const blass = !!linie && !linie.halte.includes(k.id);
              const oben = py(sp.von) - 14, hoch = py(sp.bis) - py(sp.von) + 28;
              return (
                <g key={k.id} className="portal-pp__knoten" opacity={blass ? 0.3 : 1} role="button" tabIndex={0} aria-label={`Umsteigebahnhof ${k.name}`}
                   onPointerDown={() => { if (edit && !verbinden) zieh.current = k.id; }}
                   onClick={() => knotenKlick(k.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); knotenKlick(k.id); } }}>
                  <rect x={px(k.x) - 22} y={oben - 6} width={44} height={hoch + 12} fill="transparent" />
                  {an && <rect className="portal-pp__auswahl" x={px(k.x) - 18} y={oben - 6} width={36} height={hoch + 12} rx={18} />}
                  <rect className={`portal-pp__punkt${an ? ' portal-pp__punkt--an' : ''}`} x={px(k.x) - 12} y={oben} width={24} height={hoch} rx={12} />
                  {hatInhalt(k) && <circle className="portal-pp__info" cx={px(k.x) + 13} cy={oben + 3} r={4} />}
                  <text className="portal-pp__bahnhof" x={px(k.x)} y={k.label === 'u' ? oben + hoch + 24 : oben - 12} textAnchor="middle">{k.name}</text>
                </g>
              );
            })}
            {plan.linien.map((l) => {
              const s = schild(plan, l);
              return s && (
                <g key={l.id} opacity={linie && linie.id !== l.id ? 0.25 : 1}>
                  <rect x={px(s.x) - 17} y={py(s.y) - 10} width={34} height={20} rx={5} fill={l.farbe} />
                  <text className="portal-pp__schild" x={px(s.x)} y={py(s.y) + 4} textAnchor="middle">{l.id}</text>
                </g>
              );
            })}
            {offen.map((k, i) => <circle key={i} className="portal-pp__konflikt" cx={px(k.x)} cy={py(k.y)} r={17} />)}
            {haltestellen.map((k) => {
              const umstieg = linienAm(plan, k.id).length > 1, an = k.id === selK;
              const blass = !!linie && !linie.halte.includes(k.id);
              const zeilen = umbrechen(k.name, BREITE);
              return (
                <g key={k.id} className="portal-pp__knoten" opacity={blass ? 0.3 : 1} role="button" tabIndex={0} aria-label={k.name}
                   onPointerDown={() => { if (edit && !verbinden) zieh.current = k.id; }}
                   onClick={() => knotenKlick(k.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); knotenKlick(k.id); } }}>
                  <circle cx={px(k.x)} cy={py(k.y)} r={20} fill="transparent" />
                  {an && <circle className="portal-pp__auswahl" cx={px(k.x)} cy={py(k.y)} r={umstieg ? 17 : 13} />}
                  <circle className={`portal-pp__punkt${k.system !== 'portal' ? ' portal-pp__punkt--fremd' : ''}${an ? ' portal-pp__punkt--an' : ''}`} cx={px(k.x)} cy={py(k.y)} r={umstieg ? 11 : 7} />
                  {hatInhalt(k) && <circle className="portal-pp__info" cx={px(k.x) + 9} cy={py(k.y) - 9} r={3.5} />}
                  {zeilen.map((z, i) => {
                    const b = beschriftung(k.label, zeilen.length, i, umstieg);
                    return <text key={i} className={`portal-pp__name${umstieg || an ? ' portal-pp__name--fett' : ''}`} x={px(k.x) + b.dx} y={py(k.y) + b.dy} textAnchor={b.anker}>{z}</text>;
                  })}
                </g>
              );
            })}
          </svg>
          <div className="portal-pp__zeichen">
            <span><i className="portal-pp__z portal-pp__z--portal" />Schritt im Portal</span>
            <span><i className="portal-pp__z portal-pp__z--fremd" />Fremdsystem (Paperless, n8n, Bank …)</span>
            <span><i className="portal-pp__z portal-pp__z--umstieg" />Umsteigebahnhof</span>
            <span><i className="portal-pp__z portal-pp__z--info" />mit Erklärung oder Checkliste</span>
            <span><i className="portal-pp__z portal-pp__z--verbindung" />Übergabe zwischen Prozessen</span>
          </div>
        </div>

        <div className="portal-pp__seite">
          {!linie && !knoten && (
            <Section title="Auswahl">
              <Text>Linie in der Legende, Bahnhof oder Knoten im Plan anklicken, um Prozess, Erklärung und Checkliste zu sehen.</Text>
            </Section>
          )}

          {linie && (
            <Section title={`Linie ${linie.id}`} actions={edit ? <Button design="Transparent" icon="delete" onClick={() => setFrage('linie')}>Linie löschen</Button> : undefined}>
              {edit ? (
                <div className="portal-pp__felder">
                  <TextField label="Prozess" value={linie.name} onChange={(v) => linieSetzen(linie.id, { name: v })} />
                  <TextField label="Auslöser" value={linie.ausloeser} onChange={(v) => linieSetzen(linie.id, { ausloeser: v })} />
                  <TextField label="Ergebnis" value={linie.ergebnis} onChange={(v) => linieSetzen(linie.id, { ergebnis: v })} />
                  <FieldBox label="Farbe">
                    <div className="portal-pp__farben">
                      {daten.farben.map((f) => (
                        <button key={f} type="button" className={`portal-pp__farbe${linie.farbe === f ? ' portal-pp__farbe--an' : ''}`} style={{ background: f }}
                                aria-label={`Farbe ${f}`} aria-pressed={linie.farbe === f} onClick={() => linieSetzen(linie.id, { farbe: f })} />
                      ))}
                    </div>
                  </FieldBox>
                  <FieldBox label="Hält an den Bahnhöfen">
                    <div className="portal-pp__zeilen">
                      {bahnhoefe.map((b) => {
                        const haelt = linie.halte.includes(b.id);
                        return (
                          <Button key={b.id} design={haelt ? 'Default' : 'Emphasized'} icon={haelt ? 'broken-link' : 'chain-link'}
                                  onClick={() => aendern((p) => (haelt ? knotenLoesen(p, b.id, linie.id) : bahnhofAnbinden(p, b.id, linie.id)))}>
                            {haelt ? `Von „${b.name}“ lösen` : `An „${b.name}“ anbinden`}
                          </Button>
                        );
                      })}
                    </div>
                  </FieldBox>
                  <Button icon="add" onClick={einfuegen}>{knoten && linie.halte.includes(knoten.id) ? `Knoten nach „${knoten.name}“ einfügen` : 'Knoten am Linienende einfügen'}</Button>
                </div>
              ) : (
                <dl className="portal-pp__liste">
                  <dt>Prozess</dt><dd><span className="portal-pp__strich" style={{ background: linie.farbe }} /> {linie.name}</dd>
                  <dt>Auslöser</dt><dd>{linie.ausloeser || '–'}</dd>
                  <dt>Ergebnis</dt><dd>{linie.ergebnis || '–'}</dd>
                  <dt>Schritte</dt><dd>{linie.halte.map((h) => km.get(h)?.name ?? h).join(' → ')}</dd>
                </dl>
              )}
            </Section>
          )}

          {knoten && (
            <Section title={knoten.bahnhof ? 'Umsteigebahnhof' : linienDesKnotens.length > 1 ? 'Umsteigeknoten' : 'Knoten'} actions={edit ? <Button design="Transparent" icon="delete" onClick={() => { aendern((p) => knotenLoeschen(p, knoten.id)); setSelK(null); }}>Knoten löschen</Button> : undefined}>
              {edit ? (
                <div className="portal-pp__felder">
                  <TextField label="Bezeichnung" value={knoten.name} onChange={(v) => knotenSetzen(knoten.id, { name: v })} />
                  <TextField label="Erklärung" multiline value={knoten.erklaerung} placeholder="Worum geht es an diesem Punkt? Worauf ist zu achten?" onChange={(v) => knotenSetzen(knoten.id, { erklaerung: v })} />
                  <FieldBox label="Schritte (Checkliste)">
                    <div className="portal-pp__zeilen">
                      {knoten.schritte.map((t, i) => (
                        <div key={i} className="portal-pp__schritt">
                          <span className="portal-pp__nr">{i + 1}.</span>
                          <Input value={t} maxlength={300} placeholder="Was ist zu tun?" style={{ flex: '1 1 auto', minWidth: 0 }} onInput={(e) => { const v = e.target.value; aendern((p) => schrittSetzen(p, knoten.id, { index: i, text: v })); }} />
                          <Button design="Transparent" icon="navigation-up-arrow" tooltip="nach oben" disabled={i === 0} onClick={() => aendern((p) => schrittSetzen(p, knoten.id, { index: i, hoch: true }))} />
                          <Button design="Transparent" icon="delete" tooltip="Schritt entfernen" onClick={() => aendern((p) => schrittSetzen(p, knoten.id, { index: i, weg: true }))} />
                        </div>
                      ))}
                      <Button icon="add" onClick={() => aendern((p) => schrittSetzen(p, knoten.id, { neu: '' }))}>Schritt hinzufügen</Button>
                    </div>
                  </FieldBox>
                  <FieldBox label="Akteur">
                    <Select onChange={(e) => knotenSetzen(knoten.id, { akteur: (e.detail.selectedOption as HTMLElement).dataset.w ?? knoten.akteur })}>
                      {Object.entries(daten.akteure).map(([w, t]) => <Option key={w} data-w={w} selected={knoten.akteur === w}>{t}</Option>)}
                    </Select>
                  </FieldBox>
                  <FieldBox label="System">
                    <Select onChange={(e) => knotenSetzen(knoten.id, { system: (e.detail.selectedOption as HTMLElement).dataset.w ?? knoten.system })}>
                      {Object.entries(daten.systeme).map(([w, t]) => <Option key={w} data-w={w} selected={knoten.system === w}>{t}</Option>)}
                    </Select>
                  </FieldBox>
                  <TextField label="App (Pfad im Portal)" value={knoten.app} placeholder="/tco/…" onChange={(v) => knotenSetzen(knoten.id, { app: v })} />
                  <CheckField label="Als Umsteigebahnhof über mehrere Zeilen darstellen" checked={knoten.bahnhof} onChange={(v) => knotenSetzen(knoten.id, { bahnhof: v })} />
                  <FieldBox label="Lage im Plan">
                    <div className="portal-pp__pfeile">
                      <Button icon="navigation-left-arrow" tooltip="nach links" onClick={() => versetzen(-1, 0)} />
                      {!knoten.bahnhof && <Button icon="navigation-up-arrow" tooltip="nach oben" onClick={() => versetzen(0, -1)} />}
                      {!knoten.bahnhof && <Button icon="navigation-down-arrow" tooltip="nach unten" onClick={() => versetzen(0, 1)} />}
                      <Button icon="navigation-right-arrow" tooltip="nach rechts" onClick={() => versetzen(1, 0)} />
                    </div>
                  </FieldBox>
                  <FieldBox label="Beschriftung">
                    <Select onChange={(e) => knotenSetzen(knoten.id, { label: ((e.detail.selectedOption as HTMLElement).dataset.w ?? knoten.label) as LabelLage })}>
                      {(Object.keys(LABEL_LAGEN) as LabelLage[]).filter((w) => !knoten.bahnhof || w === 'o' || w === 'u').map((w) => <Option key={w} data-w={w} selected={knoten.label === w}>{LABEL_LAGEN[w]}</Option>)}
                    </Select>
                  </FieldBox>

                  <FieldBox label="Linien an diesem Knoten">
                    <div className="portal-pp__zeilen">
                      {linienDesKnotens.map((l) => (
                        <div key={l.id} className="portal-pp__zeile">
                          <span><span className="portal-pp__strich" style={{ background: l.farbe }} /> {l.id} {l.name}</span>
                          <span>
                            {!knoten.bahnhof && <Button design="Transparent" tooltip="Abbiegung zu diesem Knoten drehen: erst senkrecht oder erst waagerecht" onClick={() => aendern((p) => abbiegungDrehen(p, l.id, knoten.id))}>Abbiegung drehen</Button>}
                            <Button design="Transparent" onClick={() => { const bleibt = linienDesKnotens.length > 1; aendern((p) => knotenLoesen(p, knoten.id, l.id)); if (!bleibt) setSelK(null); }}>lösen</Button>
                          </span>
                        </div>
                      ))}
                    </div>
                  </FieldBox>
                  {zielLinie && (
                    <FieldBox label="Weitere Linie hier halten lassen">
                      <Select onChange={(e) => setAnbinden({ linie: (e.detail.selectedOption as HTMLElement).dataset.w ?? '', nach: '' })}>
                        {andereLinien.map((l) => <Option key={l.id} data-w={l.id} selected={zielLinie.id === l.id}>{l.id} {l.name}</Option>)}
                      </Select>
                      <Select onChange={(e) => setAnbinden({ linie: zielLinie.id, nach: (e.detail.selectedOption as HTMLElement).dataset.w ?? '' })}>
                        <Option data-w="" selected={!anbinden.nach}>am Linienende</Option>
                        <Option data-w="^" selected={anbinden.nach === '^'}>am Linienanfang</Option>
                        {zielLinie.halte.slice(0, -1).map((h) => <Option key={h} data-w={h} selected={anbinden.nach === h}>nach „{km.get(h)?.name ?? h}“</Option>)}
                      </Select>
                      <Button icon="chain-link" onClick={() => {
                        const nach = anbinden.nach === '^' ? null : anbinden.nach && zielLinie.halte.includes(anbinden.nach) ? anbinden.nach : zielLinie.halte[zielLinie.halte.length - 1] ?? null;
                        aendern((p) => knotenAnbinden(p, knoten.id, zielLinie.id, nach));
                        setAnbinden({ linie: '', nach: '' });
                      }}>Linie hier halten lassen</Button>
                    </FieldBox>
                  )}

                  <FieldBox label="Verbindungen (Übergaben)">
                    <div className="portal-pp__zeilen">
                      {verbindungenDesKnotens.map((v) => {
                        const anderer = km.get(v.von === knoten.id ? v.nach : v.von);
                        return (
                          <div key={`${v.von}-${v.nach}`} className="portal-pp__verb">
                            <span>mit „{anderer?.name ?? '?'}“</span>
                            <TextField label="Text an der Verbindung" value={v.text} onChange={(t) => aendern((p) => ({ ...p, verbindungen: p.verbindungen.map((x) => (x.von === v.von && x.nach === v.nach ? { ...x, text: t } : x)) }))} />
                            <Button design="Transparent" icon="delete" onClick={() => aendern((p) => verbindungLoeschen(p, v.von, v.nach))}>Verbindung löschen</Button>
                          </div>
                        );
                      })}
                      <Button icon="connected" design={verbinden ? 'Emphasized' : 'Default'} onClick={() => setVerbinden(!verbinden)}>
                        {verbinden ? 'Abbrechen – kein zweiter Knoten' : 'Verbindung von hier ziehen'}
                      </Button>
                    </div>
                  </FieldBox>
                </div>
              ) : (
                <>
                {knoten.erklaerung.trim() && <p className="portal-pp__erklaerung">{knoten.erklaerung}</p>}
                {knoten.schritte.length > 0 && (
                  <div className="portal-pp__checkliste">
                    <b>Checkliste</b>
                    {knoten.schritte.map((t, i) => (
                      <CheckBox key={i} text={`${i + 1}. ${t}`} wrappingType="Normal" checked={!!haken[`${knoten.id}:${i}`]}
                                onChange={(e) => setHaken({ ...haken, [`${knoten.id}:${i}`]: e.target.checked })} />
                    ))}
                    <Text className="portal-muted">Die Haken dienen zum Durchgehen und werden nicht gespeichert.</Text>
                  </div>
                )}
                {!knoten.erklaerung.trim() && knoten.schritte.length === 0 && <Text className="portal-muted">Zu diesem Punkt ist noch keine Erklärung und keine Checkliste erfasst{daten.pflege ? ' – über „Plan bearbeiten“ ergänzen.' : '.'}</Text>}
                <dl className="portal-pp__liste">
                  <dt>Bezeichnung</dt><dd>{knoten.name}</dd>
                  <dt>Akteur</dt><dd>{text(daten.akteure, knoten.akteur)}</dd>
                  <dt>System</dt><dd>{text(daten.systeme, knoten.system)}</dd>
                  <dt>Linien</dt><dd>{linienDesKnotens.map((l) => `${l.id} ${l.name}`).join(' · ')}</dd>
                  {knoten.route && <><dt>Route</dt><dd><code>{knoten.route}</code></dd></>}
                  {verbindungenDesKnotens.length > 0 && (
                    <><dt>Übergaben</dt><dd>{verbindungenDesKnotens.map((v) => `${km.get(v.von === knoten.id ? v.nach : v.von)?.name ?? '?'}${v.text ? ` (${v.text})` : ''}`).join(' · ')}</dd></>
                  )}
                  {knoten.app.startsWith('/tco/') && <><dt>App</dt><dd><Button design="Transparent" icon="action" onClick={() => navigate(knoten.app)}>{knoten.app} öffnen</Button></dd></>}
                </dl>
                </>
              )}
            </Section>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={frage !== null}
        title={frage === 'linie' ? 'Linie löschen' : frage === 'standard' ? 'Standardplan wiederherstellen' : 'Änderungen verwerfen'}
        text={frage === 'linie' ? `Linie ${linie?.id ?? ''} „${linie?.name ?? ''}“ löschen? Knoten, die nur zu ihr gehören, entfallen mit.`
          : frage === 'standard' ? 'Den gespeicherten Plan durch den Standardplan ersetzen? Eigene Knoten, Linien und Verbindungen gehen verloren.'
          : 'Die nicht gespeicherten Änderungen am Plan verwerfen?'}
        confirmText={frage === 'linie' ? 'Löschen' : frage === 'standard' ? 'Wiederherstellen' : 'Verwerfen'}
        danger={frage !== 'verwerfen'}
        onConfirm={() => void bestaetigt()}
        onCancel={() => setFrage(null)}
      />
    </AppPage>
  );
}
