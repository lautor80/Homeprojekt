/**
 * Foto aus Immich auswählen: Album wählen (oder „Neueste Fotos“), Miniaturen ansehen, ein Foto antippen und übernehmen.
 * Wiederverwendbar – Folien der Vorstandssitzungen und Veröffentlichen nutzen denselben Dialog. Der Browser spricht nur
 * mit dem Portal (`/immich/…`, immich-routes.ts); `onWahl` bekommt die Kennung des Fotos in Immich.
 */
import { useEffect, useMemo, useState } from 'react';
import { BusyIndicator, Button, Dialog, Input, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO } from '../util';
import './immich.css';

const IM = `${TCO}/immich`;
interface Album { id: string; name: string; anzahl: number }
interface Foto { id: string; dateiname: string; datum: string | null; /** Kanäle, auf denen es schon steht */ verwendet?: string[] }
const datumText = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');

export function ImmichAuswahl({ onClose, onWahl, onMehrere, max: hoechstens = 1, startAlbum, hinweis }: {
  onClose: () => void;
  /** Kennung und Dateiname des gewählten Fotos */
  onWahl?: (foto: { id: string; dateiname: string }) => void;
  /** mehrere Fotos auf einmal wählen (statt onWahl), in der Reihenfolge des Antippens; höchstens `max` */
  onMehrere?: (fotos: { id: string; dateiname: string }[]) => void;
  max?: number;
  /** Kennung des Albums, das zuerst gezeigt wird (z. B. das der Veranstaltung) */
  startAlbum?: string | null;
  /** Satz unter der Auswahl: was mit dem Foto geschieht */
  hinweis?: string;
}) {
  const [alben, setAlben] = useState<Album[] | null>(null);
  /** '' = neueste Fotos des Zugangs */
  const [album, setAlbum] = useState<string | null>(null);
  const [fotos, setFotos] = useState<Foto[] | null>(null);
  const [max, setMax] = useState(200);
  const [suche, setSuche] = useState('');
  const [wahl, setWahl] = useState<Foto[]>([]);
  /** antippen: bei Einzelwahl ersetzen, bei Mehrfachwahl dazu- bzw. wegnehmen */
  const tippen = (f: Foto) => setWahl((w) => (!onMehrere ? [f] : w.some((x) => x.id === f.id) ? w.filter((x) => x.id !== f.id) : w.length < hoechstens ? [...w, f] : w));
  const fertig = (l: Foto[]) => {
    const fotos = l.map(({ id, dateiname }) => ({ id, dateiname }));
    if (onMehrere) onMehrere(fotos); else if (fotos[0]) onWahl?.(fotos[0]);
  };
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => {
    let aktiv = true;
    api.get<{ eingerichtet: boolean; album: string | null; alben: Album[] }>(`${IM}/alben`).then((r) => {
      if (!aktiv) return;
      if (!r.eingerichtet) { setAlben([]); setFehler('Immich ist nicht eingerichtet (Administration → Schnittstellen → Immich).'); return; }
      setAlben(r.alben);
      // Vorgabe: das Album des Portals, wenn es Fotos hat – sonst die neuesten Fotos
      setAlbum(r.alben.find((a) => a.id === startAlbum)?.id ?? r.alben.find((a) => a.name === r.album && a.anzahl > 0)?.id ?? '');
    }).catch((e: Error) => { if (aktiv) { setAlben([]); setFehler(e.message); } });
    return () => { aktiv = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- startAlbum gilt nur beim Öffnen
  useEffect(() => {
    if (album === null) return;
    let aktiv = true;
    setFotos(null); if (!onMehrere) setWahl([]);
    api.get<{ bilder: Foto[]; max: number }>(`${IM}/bilder${album ? `?album=${encodeURIComponent(album)}` : ''}`)
      .then((r) => { if (aktiv) { setFotos(r.bilder); setMax(r.max); } })
      .catch((e: Error) => { if (aktiv) { setFotos([]); setFehler(e.message); } });
    return () => { aktiv = false; };
  }, [album]); // eslint-disable-line react-hooks/exhaustive-deps

  const sichtbar = useMemo(() => {
    const s = suche.trim().toLowerCase();
    return (fotos ?? []).filter((f) => !s || f.dateiname.toLowerCase().includes(s) || datumText(f.datum).includes(s));
  }, [fotos, suche]);

  return (
    <Dialog open headerText={onMehrere ? 'Fotos aus Immich wählen' : 'Foto aus Immich wählen'} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!wahl.length} onClick={() => fertig(wahl)}>{onMehrere && wahl.length ? `${wahl.length} übernehmen` : 'Übernehmen'}</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!alben ? <BusyIndicator active size="S" style={{ display: 'block' }} /> : album !== null && (
        <div className="portal-immich">
          <div className="portal-immich__kopf">
            <Select accessibleName="Album" style={{ flex: '2 1 14rem', minWidth: 0 }} onChange={(e) => setAlbum((e.detail.selectedOption as HTMLElement).dataset.id ?? '')}>
              <Option data-id="" selected={album === ''}>Neueste Fotos (alle Alben)</Option>
              {alben.map((a) => <Option key={a.id} data-id={a.id} selected={a.id === album}>{`${a.name} (${a.anzahl})`}</Option>)}
            </Select>
            <Input value={suche} placeholder="Dateiname oder Datum" accessibleName="Fotos filtern" showClearIcon style={{ flex: '1 1 10rem', minWidth: 0 }}
                   onInput={(e) => setSuche(e.target.value)} />
          </div>
          {!fotos ? <BusyIndicator active size="S" style={{ display: 'block' }} /> : !sichtbar.length ? (
            <div className="portal-empty">{fotos.length ? 'Kein Foto passt zum Filter.' : 'Hier gibt es keine Fotos, die der Immich-Zugang des Portals sehen darf.'}</div>
          ) : (
            <div className="portal-immich__raster" role="listbox" aria-label="Fotos" aria-multiselectable={!!onMehrere}>
              {sichtbar.map((f) => { const nr = wahl.findIndex((x) => x.id === f.id) + 1; return (
                <button key={f.id} type="button" role="option" aria-selected={nr > 0} title={`${f.dateiname}${f.datum ? ` · ${datumText(f.datum)}` : ''}`}
                        className={`portal-immich__foto${nr ? ' portal-immich__foto--an' : ''}`}
                        onClick={() => tippen(f)} onDoubleClick={onMehrere ? undefined : () => fertig([f])}>
                  {onMehrere && nr > 0 && <span className="portal-immich__nr" aria-hidden="true">{nr}</span>}
                  <img src={`${IM}/bilder/${f.id}/miniatur`} alt={f.dateiname} loading="lazy" />
                  <span className="portal-immich__name">{f.dateiname}</span>
                  {!!f.verwendet?.length && <span className="portal-immich__name portal-muted">schon verwendet: {f.verwendet.join(', ')}</span>}
                </button>
              ); })}
            </div>
          )}
          <Text className="portal-muted portal-small">
            {onMehrere ? `Tippe die Fotos an, die in den Beitrag sollen – ${wahl.length} von höchstens ${hoechstens} gewählt, in dieser Reihenfolge. ` : ''}
            {fotos && fotos.length >= max ? `Gezeigt werden die neuesten ${max} Fotos. ` : ''}
            {hinweis ?? 'Das Portal holt eine verkleinerte Fassung ohne Orts- und Kameradaten.'}
          </Text>
        </div>
      )}
    </Dialog>
  );
}
