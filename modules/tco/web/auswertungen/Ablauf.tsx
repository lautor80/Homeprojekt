import { useEffect, useMemo, useRef, useState } from 'react';
import { Background, Controls, Handle, Panel, Position, ReactFlow, useNodesState, type Edge, type Node, type NodeProps, type ReactFlowInstance, MarkerType, useConnection, type Connection } from '@xyflow/react';
import { Button, Icon } from '@ui5/webcomponents-react';
import { MenuButton } from '@core/components/MenuButton';
import '@xyflow/react/style.css';
import { ablaufAus, ablaufLage, ablaufPosBereinigen, ABLAUF_B, verbindungPruefen, type AblaufArt, type AblaufKnoten, type AblaufNamen } from '../../server/werte/ablauf';
import { toast } from '@core/toast';
import { TYP_ICON, type Feld } from '../werte/typen';
import type { Definition } from '../werte/typen';

/**
 * Ablauf-Ansicht der Auswertungen (#704): die Auswertung als Knoten auf einer freien Leinwand (React Flow).
 * Die Knoten kommen immer aus der Definition (server/werte/ablauf.ts); Klick wählt einen Knoten – seine Einstellungen zeigt der
 * Designer daneben mit denselben Bausteinen wie im Formular. Knoten lassen sich frei verschieben (Lage wird mitgesichert),
 * Stufe L2: Verbindungen selbst ziehen – von einer Tabelle an Filter, Gruppe oder Wert (bringt ein Feld dorthin) oder ins Leere
 * (verknüpfte Tabelle wählen). Jede Verbindung prüft verbindungPruefen(); freie Joins zwischen Tabellen gibt es nicht, so bleiben
 * Doppelzählung und Wege an Rechten vorbei ausgeschlossen. Feldhaken im Tabellen-Knoten legen Felder ab bzw. nehmen sie heraus.
 */
/** Feld eines Tabellen-Knotens (Feldhaken) */
export interface KnotenFeld { ref: string; text: string; typ: Feld['typ'] }
export type PlusArt = 'GEHOERT' | 'HAT' | 'FILTER' | 'GRUPPE' | 'WERT' | 'BERECHNUNG' | 'ERGEBNIS' | 'ZWEIG' | 'AUSWAHL';
const PLUS: { art: PlusArt; text: string; icon: string }[] = [
  { art: 'GEHOERT', text: 'Gehört zu … (verknüpfte Tabelle)', icon: 'chain-link' },
  { art: 'HAT', text: 'Hat viele … (zusammengefasst)', icon: 'list' },
  { art: 'FILTER', text: 'Filter', icon: 'filter' },
  { art: 'GRUPPE', text: 'Gruppieren', icon: 'group-2' },
  { art: 'WERT', text: 'Wert (Anzahl, Summe …)', icon: 'sum' },
  { art: 'BERECHNUNG', text: 'Berechnung (Formel)', icon: 'simulate' },
  { art: 'ZWEIG', text: 'Zweig (eigene Filter, Gruppe und Werte)', icon: 'split' },
  { art: 'AUSWAHL', text: 'Gruppen auswählen (z. B. nur Anzahl über 10)', icon: 'sort' },
  { art: 'ERGEBNIS', text: 'Weiteres Ergebnis (eigene Darstellung)', icon: 'business-objects-experience' },
];

const ICON: Record<AblaufArt, string> = {
  START: 'table-view', PFAD: 'chain-link', HAT: 'list', FILTER: 'filter', GRUPPE: 'group-2', WERT: 'sum', BERECHNET: 'simulate', AUSWAHL: 'sort', ERGEBNIS: 'business-objects-experience',
};

type KnotenDaten = {
  k: AblaufKnoten; schmal: boolean; verbinden: boolean; liste: boolean;
  felder?: KnotenFeld[]; genutzt?: Set<string>; auf?: boolean; onAuf?: () => void; onFeld?: (f: KnotenFeld, an: boolean) => void;
  /** nur bei entfernbaren Knoten: ✕ am gewählten Knoten (auch Entf/Rücktaste) */
  onWeg?: () => void;
};
const istTabelle = (a: AblaufArt) => a === 'START' || a === 'PFAD' || a === 'HAT';
/** Ergebnis: bei einer Liste Ziel für Felder (Spalten), sonst für Werte (Stufe E1: Wert einem Ergebnis zuordnen) */
const istZiel = (a: AblaufArt) => a === 'FILTER' || a === 'GRUPPE' || a === 'WERT' || a === 'ERGEBNIS';
/** Wo eine Verbindung beginnen kann: Tabellen (Feld bringen), Werte (Stufe E1: einem Ergebnis zuordnen) */
const istQuelle = (a: AblaufArt, liste: boolean) => istTabelle(a) || (!liste && (a === 'WERT' || a === 'BERECHNET'));
function AwKnoten({ data, selected }: NodeProps<Node<KnotenDaten>>) {
  const { k, schmal, verbinden, liste, felder, genutzt, auf, onAuf, onFeld, onWeg } = data;
  // während eine Verbindung gezogen wird, nimmt der ganze Knoten sie an (nicht nur der kleine Punkt)
  const zieht = useConnection((c) => c.inProgress);
  const ziel = verbinden && istZiel(k.art);
  const quelle = verbinden && istQuelle(k.art, liste);
  return (
    <div className={`portal-aw__fluss-knoten portal-aw__fluss-knoten--${k.art.toLowerCase()}${selected ? ' portal-aw__fluss-knoten--an' : ''}`} style={{ width: ABLAUF_B }}>
      {k.art !== 'START' && <Handle id="l" type="target" position={schmal ? Position.Top : Position.Left} isConnectable={ziel} isConnectableStart={false}
                                    className={ziel && zieht ? 'portal-aw__fluss-ziel' : undefined} />}
      {k.art !== 'START' && !schmal && <Handle id="t" type="target" position={Position.Top} isConnectable={false} />}
      {onWeg && selected && (
        <button type="button" className="portal-aw__fluss-weg nodrag" aria-label={`${k.titel} entfernen`} title="Entfernen (Entf)"
                onClick={(e) => { e.stopPropagation(); onWeg(); }}>✕</button>
      )}
      <div className="portal-aw__fluss-kopf"><Icon name={ICON[k.art]} className="portal-aw__feld-icon" />{k.kopf}</div>
      <div className="portal-aw__fluss-titel">{k.titel}</div>
      {k.chips.length > 0 && (
        <div className="portal-aw__fluss-chips">
          {k.chips.slice(0, 4).map((c) => <span key={c} className="portal-aw__fluss-chip">{c}</span>)}
          {k.chips.length > 4 && <span className="portal-aw__fluss-chip">+ {k.chips.length - 4}</span>}
        </div>
      )}
      {felder && felder.length > 0 && (
        <>
          <button type="button" className="portal-aw__fluss-auf nodrag" aria-expanded={!!auf} onClick={(e) => { e.stopPropagation(); onAuf?.(); }}>
            <Icon name={auf ? 'navigation-down-arrow' : 'navigation-right-arrow'} className="portal-aw__feld-icon" />Felder ({felder.length})
          </button>
          {auf && (
            <ul className="portal-aw__fluss-felder nodrag nowheel" aria-label={`Felder von ${k.titel}`}>
              {felder.map((f) => (
                <li key={f.ref}>
                  <label onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={!!genutzt?.has(f.ref)} disabled={!onFeld} onChange={(e) => onFeld?.(f, e.target.checked)} />
                    <Icon name={TYP_ICON[f.typ]} className="portal-aw__feld-icon" />{f.text}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {k.art !== 'ERGEBNIS' && <Handle id="r" type="source" position={schmal ? Position.Bottom : Position.Right} isConnectable={quelle}
                                       isConnectableEnd={false} className={quelle ? 'portal-aw__fluss-quelle' : undefined}
                                       title={!quelle ? undefined : istTabelle(k.art) ? 'Ziehen: an Filter, Gruppe oder Wert – oder ins Leere für eine verknüpfte Tabelle'
                                         : 'Ziehen: an ein Ergebnis – es zeigt diesen Wert dann'} />}
      {k.art !== 'ERGEBNIS' && !schmal && <Handle id="b" type="source" position={Position.Bottom} isConnectable={false} />}
    </div>
  );
}
const TYPEN = { aw: AwKnoten };

export default function Ablauf({ d, namen, offen, pos, gewaehlt, schmal, darfAendern, onWahl, onPos, onPlus, felderJe, genutzt, onFeld, onVerbinden, onWeiter, entfernbar, onEntfernen }: {
  d: Definition;
  namen: AblaufNamen;
  /** aufgeklappte Verknüpfungen (auch ohne verwendetes Feld als Knoten) */
  offen: Iterable<string>;
  /** von Hand verschobene Knoten */
  pos: Record<string, { x: number; y: number }>;
  gewaehlt: string | null;
  schmal: boolean;
  darfAendern: boolean;
  onWahl: (k: AblaufKnoten | null) => void;
  onPos: (pos: Record<string, { x: number; y: number }>) => void;
  onPlus: (art: PlusArt) => void;
  /** Felder je Tabellen-Knoten (Feldhaken), verwendete Feldbezüge */
  felderJe: Record<string, KnotenFeld[]>;
  genutzt: Set<string>;
  onFeld: (f: KnotenFeld, an: boolean) => void;
  /** gezogene, geprüfte Verbindung: Feld der Tabelle `von` für `nach` */
  onVerbinden: (von: AblaufKnoten, nach: AblaufKnoten) => void;
  /** von einer Tabelle ins Leere gezogen: verknüpfte Tabelle wählen */
  onWeiter: (von: AblaufKnoten) => void;
  /** Knoten entfernen (✕ am gewählten Knoten, Entf/Rücktaste) – ändert die Definition, die Knoten folgen */
  entfernbar: (k: AblaufKnoten) => boolean;
  onEntfernen: (k: AblaufKnoten) => void;
}) {
  const [auf, setAuf] = useState<Set<string>>(new Set());
  // Feldhaken: immer die aktuelle Funktion des Designers, ohne die Knoten bei jedem Neuzeichnen neu zu setzen
  const feldRef = useRef(onFeld);
  useEffect(() => { feldRef.current = onFeld; }, [onFeld]);
  const feldSetzen = useMemo(() => (f: KnotenFeld, an: boolean) => feldRef.current(f, an), []);
  const wegRef = useRef(onEntfernen);
  useEffect(() => { wegRef.current = onEntfernen; }, [onEntfernen]);
  const verbinden = darfAendern && !schmal;
  const { knoten, kanten } = useMemo(() => ablaufAus(d as Parameters<typeof ablaufAus>[0], namen, offen), [d, namen, offen]);
  const lage = useMemo(() => ablaufLage(knoten, schmal, pos), [knoten, schmal, pos]);
  const alsNodes = () => knoten.map((k): Node<KnotenDaten> => {
    const weg = darfAendern && entfernbar(k);
    return {
    id: k.id, type: 'aw', position: lage[k.id], selected: k.id === gewaehlt, draggable: darfAendern && !schmal, deletable: weg,
    data: {
      onWeg: weg ? () => wegRef.current(k) : undefined,
      k, schmal, verbinden, liste: d.ausgabe.art === 'LISTE', felder: felderJe[k.id], genutzt, auf: auf.has(k.id), onFeld: darfAendern ? feldSetzen : undefined,
      onAuf: () => setAuf((a) => { const n = new Set(a); if (n.has(k.id)) n.delete(k.id); else n.add(k.id); return n; }),
    },
    };
  });
  // gleich mit Knoten starten, damit „Einpassen“ beim ersten Zeichnen alle Knoten kennt
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<KnotenDaten>>(alsNodes());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setNodes(alsNodes()); }, [knoten, lage, gewaehlt, schmal, darfAendern, setNodes, felderJe, genutzt, auf, feldSetzen]);
  const knotenVon = (id: string | null | undefined) => knoten.find((k) => k.id === id);
  const liste = d.ausgabe.art === 'LISTE';
  const pruefen = (c: Connection | Edge) => verbindungPruefen(knotenVon(c.source)?.art, knotenVon(c.target)?.art, liste) === null;
  // kommt ein Knoten dazu oder fällt einer weg: neu einpassen
  const flow = useRef<ReactFlowInstance<Node<KnotenDaten>> | null>(null);
  const anzahl = knoten.length;
  const einpassen = () => flow.current?.fitView({ padding: '24px', maxZoom: 1 });
  useEffect(() => { const t = setTimeout(einpassen, 120); return () => clearTimeout(t); }, [anzahl, schmal]);
  // ändert sich die Größe der Leinwand (Seite lädt, Fenster, Spalte daneben): wieder einpassen
  const rahmen = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = rahmen.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(einpassen, 120); });
    ro.observe(el);
    return () => { ro.disconnect(); clearTimeout(t); };
  }, []);
  const edges: Edge[] = useMemo(() => kanten.map((e) => ({
    id: e.id, source: e.von, target: e.nach, selectable: false, focusable: false,
    sourceHandle: e.senkrecht && !schmal ? 'b' : 'r', targetHandle: e.senkrecht && !schmal ? 't' : 'l',
    type: 'smoothstep', className: e.gestrichelt ? 'portal-aw__fluss-kante--feld' : undefined,
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
  })), [kanten, schmal]);
  const eigeneLage = !schmal && Object.keys(ablaufPosBereinigen(pos, knoten)).length > 0;

  return (
    <div ref={rahmen} style={{ width: '100%', height: '100%' }}>
    <ReactFlow nodes={nodes} edges={edges} nodeTypes={TYPEN} onNodesChange={onNodesChange} onInit={(i) => { flow.current = i; }}
               onNodeClick={(_e, n) => onWahl(n.data.k)} onPaneClick={() => onWahl(null)}
               onNodeDragStop={(_e, n) => onPos(ablaufPosBereinigen({ ...pos, [n.id]: n.position }, knoten))}
               nodesConnectable={verbinden} isValidConnection={pruefen} connectionRadius={30}
               deleteKeyCode={darfAendern ? ['Delete', 'Backspace'] : null}
               /* Entf/Rücktaste: nicht React Flow löschen lassen, sondern die Definition ändern – die Knoten werden daraus neu abgeleitet */
               onBeforeDelete={async ({ nodes: weg }) => { for (const n of weg) wegRef.current(n.data.k); return false; }}
               onConnect={(c) => { const a = knotenVon(c.source); const b = knotenVon(c.target); if (a && b) onVerbinden(a, b); }}
               onConnectEnd={(e, st) => {
                 const von = knotenVon(st.fromNode?.id);
                 if (!von || (st.toNode && st.isValid)) return;
                 // losgelassen über einem Knoten, der nicht passt: Grund nennen; im Leeren: verknüpfte Tabelle wählen
                 const pt = 'changedTouches' in e ? e.changedTouches[0] : e;
                 const el = document.elementFromPoint(pt.clientX, pt.clientY)?.closest('.react-flow__node') as HTMLElement | null;
                 const nach = knotenVon(st.toNode?.id ?? el?.dataset.id);
                 if (nach && nach.id !== von.id) toast(verbindungPruefen(von.art, nach.art, liste) ?? 'Verbindung nicht möglich.', 6000);
                 else if (!nach && istTabelle(von.art)) onWeiter(von);
               }}
               panOnDrag={!schmal} zoomOnScroll={!schmal} zoomOnPinch={!schmal} preventScrolling={!schmal} edgesFocusable={false} minZoom={0.3} maxZoom={1.6}
               fitView fitViewOptions={{ padding: '24px', maxZoom: 1 }} proOptions={{ hideAttribution: true }}
               aria-label="Ablauf der Auswertung">
      <Background gap={18} size={1} />
      <Controls showInteractive={false} position="bottom-right" />
      {darfAendern && (
        <Panel position="top-left" className="portal-aw__fluss-leiste">
          <MenuButton text="Schritt" icon="add" design="Emphasized" items={PLUS.map((p) => ({ text: p.text, icon: p.icon, onClick: () => onPlus(p.art) }))} />
          {eigeneLage && <Button icon="reset" design="Transparent" tooltip="Knoten wieder automatisch anordnen" onClick={() => onPos({})}>Anordnen</Button>}
        </Panel>
      )}
    </ReactFlow>
    </div>
  );
}
