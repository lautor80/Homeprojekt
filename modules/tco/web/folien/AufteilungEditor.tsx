/**
 * Eigene Aufteilung einer Folie (#655): Bereiche frei auf einem Raster (12 Spalten × 6 Zeilen) anordnen.
 * - Auf freie Fläche ziehen legt einen neuen Bereich an (bis 12, Buchstaben A … L).
 * - Bereich ziehen verschiebt ihn, die Ecke unten rechts ändert die Größe; Überlappungen werden nicht übernommen.
 * - Tastatur: Bereich wählen (Tab), Pfeiltasten verschieben, Umschalt + Pfeiltasten ändern die Größe, Entf löscht.
 * - Schnellstart: Zeilen mit je n Spalten („3 | 1“) oder die Aufteilung eines festen Layouts L01 … L26 als Ausgangspunkt.
 * Die Lage bleibt in Prozent (wie LAYOUTS); nur ein geänderter Bereich rastet auf das Raster ein.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button, Option, Select } from '@ui5/webcomponents-react';
import {
  BEREICH_TYPEN, EIGEN_BUCHSTABEN, EIGEN_MAX, EIGEN_RASTER, LAYOUTS, aufteilungAusLayout, aufteilungAusZeilen, prozentZuRaster, rasterZuProzent,
  type BereichTyp, type EigeneAufteilung, type EigenerBereich,
} from './folien';
import './folien.css';

type Zelle = { sp: number; ze: number; bs: number; bz: number };
const { spalten: S, zeilen: Z } = EIGEN_RASTER;

/** Schnellstart: Spalten je Zeile */
export const SCHNELLSTART: { name: string; zeilen: number[] }[] = [
  { name: '1 Bereich', zeilen: [1] },
  { name: '2 nebeneinander', zeilen: [2] },
  { name: '3 nebeneinander', zeilen: [3] },
  { name: '2 × 2', zeilen: [2, 2] },
  { name: '3 oben, 1 unten', zeilen: [3, 1] },
  { name: '1 oben, 3 unten', zeilen: [1, 3] },
  { name: '4 oben, 1 unten', zeilen: [4, 1] },
  { name: '2 × 3', zeilen: [3, 3] },
  { name: '3 Zeilen à 2', zeilen: [2, 2, 2] },
  { name: '3 × 3', zeilen: [3, 3, 3] },
];

const ueberlappt = (a: Zelle, b: Zelle) => a.sp < b.sp + b.bs && b.sp < a.sp + a.bs && a.ze < b.ze + b.bz && b.ze < a.ze + a.bz;
const begrenzt = (c: Zelle): Zelle => {
  const bs = Math.max(1, Math.min(S, c.bs)), bz = Math.max(1, Math.min(Z, c.bz));
  return { sp: Math.max(0, Math.min(S - bs, c.sp)), ze: Math.max(0, Math.min(Z - bz, c.ze)), bs, bz };
};

export function AufteilungEditor({ wert, onChange, typen }: {
  wert: EigeneAufteilung;
  onChange: (a: EigeneAufteilung) => void;
  /** aktueller Typ je Bereich (aus der Folie) – Farbe der Kästen */
  typen?: Partial<Record<string, BereichTyp>>;
}) {
  const flaeche = useRef<HTMLDivElement>(null);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  /** laufendes Ziehen: neu (Aufziehen), schieben, groesse; Vorschau der Zelle */
  const [zug, setZug] = useState<{ art: 'neu' | 'schieben' | 'groesse'; z: string | null; start: { sp: number; ze: number }; von: Zelle; jetzt: Zelle } | null>(null);
  const zellen = new Map(wert.bereiche.map((b) => [b.z, prozentZuRaster(b)]));
  const frei = EIGEN_BUCHSTABEN.find((c) => !zellen.has(c)) ?? null;
  const voll = wert.bereiche.length >= EIGEN_MAX;

  const zelleBei = (e: PointerEvent): { sp: number; ze: number } => {
    const r = flaeche.current!.getBoundingClientRect();
    return {
      sp: Math.max(0, Math.min(S - 1, Math.floor(((e.clientX - r.left) / r.width) * S))),
      ze: Math.max(0, Math.min(Z - 1, Math.floor(((e.clientY - r.top) / r.height) * Z))),
    };
  };
  const passt = (c: Zelle, ohne: string | null) => [...zellen.entries()].every(([z, x]) => z === ohne || !ueberlappt(c, x));
  /** Bereich auf eine Zelle setzen (oder neu anlegen); bei Überlappung nichts tun */
  const setzen = (z: string | null, c: Zelle, vorgabe?: BereichTyp): boolean => {
    if (!passt(c, z)) return false;
    const lage = rasterZuProzent(c);
    if (z && zellen.has(z)) onChange({ ...wert, bereiche: wert.bereiche.map((b) => (b.z === z ? { ...b, ...lage } : b)) });
    else if (frei && !voll) {
      onChange({ ...wert, bereiche: [...wert.bereiche, { z: frei, ...lage, vorgabe: vorgabe ?? 'TEXT' }] });
      setGewaehlt(frei);
    } else return false;
    return true;
  };
  const loeschen = (z: string) => {
    if (wert.bereiche.length <= 1) return;
    onChange({ ...wert, bereiche: wert.bereiche.filter((b) => b.z !== z) });
    setGewaehlt(null);
  };

  const unten = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const ziel = (e.target as HTMLElement).closest<HTMLElement>('[data-z]');
    const griff = (e.target as HTMLElement).closest('[data-griff]');
    const p = zelleBei(e);
    if (ziel) {
      const z = ziel.dataset.z!;
      setGewaehlt(z);
      const c = zellen.get(z)!;
      setZug({ art: griff ? 'groesse' : 'schieben', z, start: p, von: c, jetzt: c });
    } else {
      if (voll) return;
      setGewaehlt(null);
      setZug({ art: 'neu', z: null, start: p, von: { ...p, bs: 1, bz: 1 }, jetzt: { ...p, bs: 1, bz: 1 } });
    }
    flaeche.current?.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const bewegen = (e: PointerEvent<HTMLDivElement>) => {
    if (!zug) return;
    const p = zelleBei(e);
    const dx = p.sp - zug.start.sp, dy = p.ze - zug.start.ze;
    let jetzt: Zelle;
    if (zug.art === 'neu') jetzt = { sp: Math.min(p.sp, zug.start.sp), ze: Math.min(p.ze, zug.start.ze), bs: Math.abs(dx) + 1, bz: Math.abs(dy) + 1 };
    else if (zug.art === 'schieben') jetzt = begrenzt({ ...zug.von, sp: zug.von.sp + dx, ze: zug.von.ze + dy });
    else jetzt = begrenzt({ ...zug.von, bs: zug.von.bs + dx, bz: zug.von.bz + dy });
    if (jetzt.sp !== zug.jetzt.sp || jetzt.ze !== zug.jetzt.ze || jetzt.bs !== zug.jetzt.bs || jetzt.bz !== zug.jetzt.bz) setZug({ ...zug, jetzt });
  };
  const loslassen = () => {
    if (!zug) return;
    const geaendert = zug.art === 'neu' || zug.jetzt.sp !== zug.von.sp || zug.jetzt.ze !== zug.von.ze || zug.jetzt.bs !== zug.von.bs || zug.jetzt.bz !== zug.von.bz;
    if (geaendert) setzen(zug.z, zug.jetzt);
    setZug(null);
  };
  const taste = (e: KeyboardEvent<HTMLDivElement>, z: string) => {
    const c = zellen.get(z)!;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) {
      e.preventDefault();
      setzen(z, begrenzt(e.shiftKey ? { ...c, bs: c.bs + d[0], bz: c.bz + d[1] } : { ...c, sp: c.sp + d[0], ze: c.ze + d[1] }));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      loeschen(z);
    }
  };

  const vorschauZug = zug && passt(zug.jetzt, zug.z) ? 'ok' : 'nein';
  const lageStil = (b: { x: number; y: number; w: number; h: number }) => ({ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` });
  const sel = gewaehlt ? wert.bereiche.find((b) => b.z === gewaehlt) ?? null : null;

  return (
    <div className="portal-folien-raster">
      <div className="portal-folien-raster__leiste">
        <Select accessibleName="Schnellstart" onChange={(e) => {
          const v = (e.detail.selectedOption as HTMLElement).dataset.v ?? '';
          if (v.startsWith('Z:')) onChange({ ...wert, bereiche: aufteilungAusZeilen(v.slice(2).split(',').map(Number)).bereiche });
          else if (v.startsWith('L:')) onChange({ ...wert, bereiche: aufteilungAusLayout(v.slice(2)).bereiche });
          setGewaehlt(null);
        }}>
          <Option data-v="" selected>Schnellstart …</Option>
          {SCHNELLSTART.map((s) => <Option key={s.name} data-v={`Z:${s.zeilen.join(',')}`}>{s.name}</Option>)}
          {LAYOUTS.filter((l) => !l.dunkel && !l.deckblatt).map((l) => <Option key={l.code} data-v={`L:${l.code}`}>{`wie ${l.code} ${l.name}`}</Option>)}
        </Select>
        <Button icon="delete" design="Transparent" disabled={!sel || wert.bereiche.length <= 1} onClick={() => sel && loeschen(sel.z)}>
          {sel ? `Bereich ${sel.z} entfernen` : 'Bereich entfernen'}
        </Button>
        <span className="portal-muted portal-vs__folie-hilfe">{wert.bereiche.length} von {EIGEN_MAX} Bereichen</span>
      </div>
      <div ref={flaeche} className="portal-folien-raster__flaeche" role="application"
           aria-label={`Aufteilung der Folie, Raster ${S} × ${Z}. Auf freier Fläche ziehen legt einen Bereich an.`}
           onPointerDown={unten} onPointerMove={bewegen} onPointerUp={loslassen} onPointerCancel={() => setZug(null)}
           style={{ backgroundSize: `${100 / S}% ${100 / Z}%` }}>
        {wert.bereiche.map((b) => {
          const aktiv = zug?.z === b.z;
          const lage = aktiv ? rasterZuProzent(zug!.jetzt) : b;
          const typ = typen?.[b.z] ?? b.vorgabe;
          return (
            <div key={b.z} data-z={b.z} tabIndex={0} role="button"
                 aria-label={`Bereich ${b.z}, ${BEREICH_TYPEN[typ]}. Pfeiltasten verschieben, Umschalt und Pfeiltasten ändern die Größe, Entf entfernt.`}
                 aria-pressed={gewaehlt === b.z}
                 className={`portal-folien-raster__bereich portal-vs__folie-typ--${typ.toLowerCase()}${gewaehlt === b.z ? ' portal-folien-raster__bereich--an' : ''}${aktiv && vorschauZug === 'nein' ? ' portal-folien-raster__bereich--nein' : ''}`}
                 style={lageStil(lage)} onFocus={() => setGewaehlt(b.z)} onKeyDown={(e) => taste(e, b.z)}>
              <b>{b.z}</b><span>{BEREICH_TYPEN[typ]}</span>
              <span data-griff className="portal-folien-raster__griff" aria-hidden />
            </div>
          );
        })}
        {zug?.art === 'neu' && (
          <div className={`portal-folien-raster__neu${vorschauZug === 'nein' ? ' portal-folien-raster__bereich--nein' : ''}`} style={lageStil(rasterZuProzent(zug.jetzt))}>
            {frei}
          </div>
        )}
      </div>
      <span className="portal-muted portal-vs__folie-hilfe">
        Auf freier Fläche ziehen legt einen Bereich an, Bereiche ziehen verschiebt sie, die Ecke unten rechts ändert die Größe.
        Den Inhalt je Bereich wählst du darunter.
      </span>
    </div>
  );
}

/** Bereiche einer Aufteilung mit dem aktuellen Typ als Vorgabe (zum Sichern als eigenes Layout) */
export const mitVorgaben = (a: EigeneAufteilung, typen: Partial<Record<string, BereichTyp>>): EigenerBereich[] =>
  a.bereiche.map((b) => ({ ...b, vorgabe: typen[b.z] ?? b.vorgabe }));
