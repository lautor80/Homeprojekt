import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { BusyIndicator, Button, Dialog, MessageStrip, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { TCO } from '../util';

/**
 * Bild bearbeiten: Stellen aufziehen (Maus oder Finger) und grob verpixeln, oder das ganze Bild löschen. Das Verpixeln geschieht im
 * Browser auf der vollen Auflösung; gespeichert wird ein neues JPEG ohne Kamera- und Ortsdaten, das bisherige Bild ersetzt es.
 * Mit eingeschalteter Gesichtserkennung schlägt Immich Stellen vor, übernommen wird nur, was angetippt wird.
 */
const I = `${TCO}/kalender/bilder/immich`;
/** Anteile von Breite und Höhe, 0 bis 1 */
interface Stelle { x: number; y: number; b: number; h: number }
/** so viele Kacheln über die längere Seite einer Stelle – grob genug, dass nichts zu erkennen bleibt */
const KACHELN = 6;

function verpixeln(bild: HTMLImageElement, stellen: Stelle[]): string {
  const c = document.createElement('canvas');
  c.width = bild.naturalWidth; c.height = bild.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bild, 0, 0);
  const klein = document.createElement('canvas');
  const k = klein.getContext('2d')!;
  for (const s of stellen) {
    const x = Math.floor(s.x * c.width), y = Math.floor(s.y * c.height), b = Math.max(1, Math.ceil(s.b * c.width)), h = Math.max(1, Math.ceil(s.h * c.height));
    const kachel = Math.max(b, h) / KACHELN;
    klein.width = Math.max(1, Math.round(b / kachel)); klein.height = Math.max(1, Math.round(h / kachel));
    k.imageSmoothingEnabled = true; k.imageSmoothingQuality = 'high';
    k.drawImage(c, x, y, b, h, 0, 0, klein.width, klein.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(klein, 0, 0, klein.width, klein.height, x, y, b, h);
  }
  return c.toDataURL('image/jpeg', 0.92);
}
const grenze = (n: number) => Math.min(1, Math.max(0, n));

export function BildUnkenntlich({ id, name, onClose, onFertig }: { id: string; name: string; onClose: () => void; onFertig: (neu: string | null) => void }) {
  const [stellen, setStellen] = useState<Stelle[]>([]);
  const [vorschlaege, setVorschlaege] = useState<Stelle[]>([]);
  const [zug, setZug] = useState<{ x: number; y: number; s: Stelle } | null>(null);
  const [geladen, setGeladen] = useState(false);
  const [loeschen, setLoeschen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const bild = useRef<HTMLImageElement>(null);
  useEffect(() => {
    api.get<{ gesichter: Stelle[] }>(`${I}/${id}/gesichter`)
      // etwas größer als das Gesicht, damit Haare und Kinn mit verschwinden
      .then((r) => setVorschlaege(r.gesichter.map((g) => { const x = grenze(g.x - g.b * 0.2), y = grenze(g.y - g.h * 0.25); return { x, y, b: grenze(g.x + g.b * 1.2) - x, h: grenze(g.y + g.h * 1.15) - y }; })))
      .catch(() => setVorschlaege([]));
  }, [id]);

  const punkt = (e: PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); return { x: grenze((e.clientX - r.left) / r.width), y: grenze((e.clientY - r.top) / r.height) }; };
  const beginnen = (e: PointerEvent<HTMLDivElement>) => {
    if (busy || !geladen || (e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = punkt(e);
    setZug({ ...p, s: { ...p, b: 0, h: 0 } });
  };
  const ziehen = (e: PointerEvent<HTMLDivElement>) => { if (!zug) return; const p = punkt(e); setZug({ ...zug, s: { x: Math.min(zug.x, p.x), y: Math.min(zug.y, p.y), b: Math.abs(p.x - zug.x), h: Math.abs(p.y - zug.y) } }); };
  const enden = () => { if (zug && zug.s.b > 0.01 && zug.s.h > 0.01) setStellen((l) => [...l, zug.s]); setZug(null); };

  async function tun(fn: () => Promise<{ text: string; immich_id?: string }>) {
    setBusy(true); setFehler(null);
    try { const r = await fn(); toast(r.text, 6000); onFertig(r.immich_id ?? null); } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  const lage = (s: Stelle) => ({ left: `${s.x * 100}%`, top: `${s.y * 100}%`, width: `${s.b * 100}%`, height: `${s.h * 100}%` });
  return (
    <Dialog open headerText={name || 'Bild'} style={{ width: DIALOG_BREITE.L }} onClose={onClose}
            footer={<FussLeiste startContent={<Button icon="delete" design="Transparent" disabled={busy} onClick={() => setLoeschen(true)}>Bild löschen</Button>}
                                endContent={<>
                                  <Button design="Emphasized" disabled={busy || !geladen || !stellen.length} onClick={() => tun(() => api.post(`${I}/${id}/ersetzen`, { data: verpixeln(bild.current!, stellen) }))}>Unkenntlich speichern</Button>
                                  <Button disabled={busy} onClick={onClose}>Abbrechen</Button>
                                </>} />}>
      <ConfirmDialog open={loeschen} danger title="Bild löschen" confirmText="Löschen" onCancel={() => setLoeschen(false)}
                     text="Das ganze Bild verschwindet aus dem Portal und aus allen Alben und kommt in den Papierkorb von Immich."
                     onConfirm={() => { setLoeschen(false); tun(() => api.del(`${I}/${id}`)); }} />
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <Text style={{ display: 'block', marginBottom: '0.5rem' }}>
        Zieh ein Rechteck über die Person, sie wird beim Speichern verpixelt.{vorschlaege.length ? ' Gestrichelte Rahmen sind Vorschläge – antippen übernimmt sie.' : ''}
      </Text>
      {!geladen && !fehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
      <div className="portal-unk" onPointerDown={beginnen} onPointerMove={ziehen} onPointerUp={enden} onPointerCancel={() => setZug(null)}>
        <img ref={bild} src={`${I}/${id}/bearbeiten`} alt={name} draggable={false} onLoad={() => setGeladen(true)} onError={() => setFehler('Das Bild lässt sich nicht laden.')} />
        {geladen && vorschlaege.map((s, i) => <button key={`v${i}`} type="button" className="portal-unk__vorschlag" style={lage(s)} aria-label={`Vorschlag ${i + 1} übernehmen`}
                                                     onClick={() => { setStellen((l) => [...l, s]); setVorschlaege((l) => l.filter((x) => x !== s)); }} />)}
        {stellen.map((s, i) => (
          <div key={`s${i}`} className="portal-unk__stelle" style={lage(s)}>
            <button type="button" className="portal-unk__weg" aria-label={`Stelle ${i + 1} entfernen`} onClick={() => setStellen((l) => l.filter((x) => x !== s))}>×</button>
          </div>
        ))}
        {zug && <div className="portal-unk__stelle" style={lage(zug.s)} />}
      </div>
    </Dialog>
  );
}
