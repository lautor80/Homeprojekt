import { useEffect, useMemo, useRef } from 'react';
import { Background, Controls, Handle, Panel, Position, ReactFlow, useNodesState, type Edge, type Node, type NodeProps, type ReactFlowInstance, MarkerType } from '@xyflow/react';
import { Button, Icon } from '@ui5/webcomponents-react';
import { MenuButton } from '@core/components/MenuButton';
import '@xyflow/react/style.css';
import { ablaufAus, ablaufLage, ablaufPosBereinigen, ABLAUF_B, type AblaufArt, type AblaufKnoten, type AblaufNamen } from '../../server/werte/ablauf';
import type { Definition } from '../werte/typen';

/**
 * Ablauf-Ansicht der Auswertungen (#704): die Auswertung als Knoten auf einer freien Leinwand (React Flow).
 * Die Knoten kommen immer aus der Definition (server/werte/ablauf.ts); Klick wählt einen Knoten – seine Einstellungen zeigt der
 * Designer daneben mit denselben Bausteinen wie im Formular. Knoten lassen sich frei verschieben (Lage wird mitgesichert),
 * Verbindungen und Löschen per Tastatur gibt es bewusst nicht: Was verbunden ist, ergibt sich aus der Auswertung –
 * so bleiben Doppelzählung und Wege an Rechten vorbei ausgeschlossen.
 */
export type PlusArt = 'GEHOERT' | 'HAT' | 'FILTER' | 'GRUPPE' | 'WERT' | 'BERECHNUNG';
const PLUS: { art: PlusArt; text: string; icon: string }[] = [
  { art: 'GEHOERT', text: 'Gehört zu … (verknüpfte Tabelle)', icon: 'chain-link' },
  { art: 'HAT', text: 'Hat viele … (zusammengefasst)', icon: 'list' },
  { art: 'FILTER', text: 'Filter', icon: 'filter' },
  { art: 'GRUPPE', text: 'Gruppieren', icon: 'group-2' },
  { art: 'WERT', text: 'Wert (Anzahl, Summe …)', icon: 'sum' },
  { art: 'BERECHNUNG', text: 'Berechnung (Formel)', icon: 'simulate' },
];

const ICON: Record<AblaufArt, string> = {
  START: 'table-view', PFAD: 'chain-link', HAT: 'list', FILTER: 'filter', GRUPPE: 'group-2', WERT: 'sum', BERECHNET: 'simulate', ERGEBNIS: 'business-objects-experience',
};

type KnotenDaten = { k: AblaufKnoten; schmal: boolean };
function AwKnoten({ data, selected }: NodeProps<Node<KnotenDaten>>) {
  const { k, schmal } = data;
  return (
    <div className={`portal-aw__fluss-knoten portal-aw__fluss-knoten--${k.art.toLowerCase()}${selected ? ' portal-aw__fluss-knoten--an' : ''}`} style={{ width: ABLAUF_B }}>
      {k.art !== 'START' && <Handle id="l" type="target" position={schmal ? Position.Top : Position.Left} isConnectable={false} />}
      {k.art !== 'START' && !schmal && <Handle id="t" type="target" position={Position.Top} isConnectable={false} />}
      <div className="portal-aw__fluss-kopf"><Icon name={ICON[k.art]} className="portal-aw__feld-icon" />{k.kopf}</div>
      <div className="portal-aw__fluss-titel">{k.titel}</div>
      {k.chips.length > 0 && (
        <div className="portal-aw__fluss-chips">
          {k.chips.slice(0, 4).map((c) => <span key={c} className="portal-aw__fluss-chip">{c}</span>)}
          {k.chips.length > 4 && <span className="portal-aw__fluss-chip">+ {k.chips.length - 4}</span>}
        </div>
      )}
      {k.art !== 'ERGEBNIS' && <Handle id="r" type="source" position={schmal ? Position.Bottom : Position.Right} isConnectable={false} />}
      {k.art !== 'ERGEBNIS' && !schmal && <Handle id="b" type="source" position={Position.Bottom} isConnectable={false} />}
    </div>
  );
}
const TYPEN = { aw: AwKnoten };

export default function Ablauf({ d, namen, offen, pos, gewaehlt, schmal, darfAendern, onWahl, onPos, onPlus }: {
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
}) {
  const { knoten, kanten } = useMemo(() => ablaufAus(d as Parameters<typeof ablaufAus>[0], namen, offen), [d, namen, offen]);
  const lage = useMemo(() => ablaufLage(knoten, schmal, pos), [knoten, schmal, pos]);
  const alsNodes = () => knoten.map((k): Node<KnotenDaten> => ({ id: k.id, type: 'aw', position: lage[k.id], data: { k, schmal }, selected: k.id === gewaehlt, draggable: darfAendern && !schmal }));
  // gleich mit Knoten starten, damit „Einpassen“ beim ersten Zeichnen alle Knoten kennt
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<KnotenDaten>>(alsNodes());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setNodes(alsNodes()); }, [knoten, lage, gewaehlt, schmal, darfAendern, setNodes]);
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
               nodesConnectable={false} deleteKeyCode={null}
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
