import { useEffect, useRef } from 'react';
import { Icon } from '@ui5/webcomponents-react';
import { hex, logoLaden, vorschauMalen } from '../szene/druck';
import { datum } from './api';
import {
  KOLLEKTION, KOLLEKTION_GRUPPEN, KOPF, KOPF_IDS, OUTFIT_IDS, SWEATPANTS, TASSEN_AUSGABEN, artikel, bedingungText, erfuellt, fortschritt, tassenMuster,
  type Artikel, type Bedingung, type GruppeId, type KollektionStand, type KopfArtikel, type Tasse, type TassenAusgabe,
} from './kollektion';
import type { Kategorie } from './regeln';

/**
 * Club-Tour – Vereinskollektion in der Umkleide (Outfits und Kopfbedeckungen nach Gruppen, mit Bild, Sperre, Bedingung
 * und Fortschritt) und das Regal der Sammelstücke (Tassen). Was frei ist, sagt der Server; der Fortschritt („noch 2
 * Turniere“) wird aus den Erfolgen gerechnet. Alle Bilder sind gezeichnet – keine Fotos aus dem Shop.
 */
export const FANSHOP = 'https://tc-oberthal.fan12.de/';

/** Kleines Bild eines Outfits: Brust oder Rücken mit dem nachgezeichneten Druck */
function Druckbild({ a }: { a: Artikel }) {
  const flaeche = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alt = false;
    const malen = () => { if (!alt && flaeche.current) vorschauMalen(flaeche.current, a); };
    malen();
    void logoLaden().then(malen);
    return () => { alt = true; };
  }, [a]);
  return <canvas ref={flaeche} className="tco-tour-artikel__bild" width={144} height={96} aria-hidden="true" />;
}
/** Kleines Bild einer Mütze */
function Kopfbild({ k }: { k: KopfArtikel | null }) {
  if (!k) return <svg className="tco-tour-artikel__bild" viewBox="0 0 72 48" aria-hidden="true"><circle cx="36" cy="24" r="13" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 4" /></svg>;
  return (
    <svg className="tco-tour-artikel__bild" viewBox="0 0 72 48" aria-hidden="true">
      {k.art === 'bommel' && <circle cx="36" cy="8" r="6" fill={hex(k.farbe2)} />}
      <path d="M18 34 C18 14 54 14 54 34 Z" fill={hex(k.farbe)} stroke="currentColor" strokeOpacity="0.6" strokeWidth="1" />
      <rect x="15" y="30" width="42" height="11" rx="3" fill={hex(k.farbe2)} stroke="currentColor" strokeOpacity="0.6" strokeWidth="1" />
      {k.patch !== undefined && <circle cx="36" cy="35.5" r="4" fill={hex(k.patch)} stroke={hex(k.farbe)} strokeWidth="0.8" />}
    </svg>
  );
}

/** Zustand eines Stücks in Worten: frei, freigeschaltet oder gesperrt mit dem, was noch fehlt */
function zustand(b: Bedingung, offen: boolean, stand: KollektionStand): string {
  const text = bedingungText(b);
  if (offen) return b.mass === 'frei' ? text : `Freigeschaltet: ${text}`;
  const rest = fortschritt(b, stand);
  return `Gesperrt – so schaltest du es frei: ${text}${rest ? ` (${rest})` : ''}`;
}

interface StueckProps { name: string; bild: React.ReactNode; hinweis: string; bedingung: Bedingung; offen: boolean; gewaehlt: boolean; anprobe: boolean; stand: KollektionStand; onWahl: () => void }
/** Ein Stück der Kollektion als Auswahlknopf. Gesperrte Stücke lassen sich anprobieren (Vorschau), aber nicht speichern. */
function Stueck({ name, bild, hinweis, bedingung, offen, gewaehlt, anprobe, stand, onWahl }: StueckProps) {
  return (
    <button type="button" role="radio" aria-checked={gewaehlt} data-gesperrt={!offen} data-anprobe={anprobe} className="tco-tour-zug tco-tour-outfit tco-tour-artikel"
            title={offen ? undefined : 'Noch gesperrt – ein Klick zeigt das Stück an deiner Figur'} onClick={onWahl}>
      {bild}
      <b>{!offen && <Icon name="locked" aria-hidden="true" />}{name}{anprobe && <span className="tco-tour-marke">Anprobe</span>}</b>
      <span>{hinweis}</span>
      <span>{zustand(bedingung, offen, stand)}</span>
    </button>
  );
}

export interface KollektionWahlProps {
  outfit: string; kopf: string | undefined;
  /** vom Server: Kennungen der freien Outfits und Kopfbedeckungen */ frei: string[]; kopfFrei: string[]; stand: KollektionStand;
  /** gesperrtes Stück, das gerade nur in der Vorschau getragen wird */ anprobe: { outfit?: string; kopf?: string } | null;
  onOutfit: (id: string) => void; onKopf: (id: string | undefined) => void; onAnprobe: (a: { outfit?: string; kopf?: string } | null) => void;
}
/**
 * Auswahl aus der Vereinskollektion: Shirts, Hoodies & Sweatshirts, Jacken, Kopfbedeckung. Ein Klick auf ein freies Stück
 * wählt es; ein Klick auf ein gesperrtes zeigt es an der Figur („Anprobe“), ohne die Auswahl zu ändern.
 */
export function KollektionWahl({ outfit, kopf, frei, kopfFrei, stand, anprobe, onOutfit, onKopf, onAnprobe }: KollektionWahlProps) {
  const gruppen = (Object.keys(KOLLEKTION_GRUPPEN) as GruppeId[]).filter((g) => g !== 'kopf');
  const alle = OUTFIT_IDS.length + KOPF_IDS.length, offen = OUTFIT_IDS.filter((id) => frei.includes(id)).length + KOPF_IDS.filter((id) => kopfFrei.includes(id)).length;
  // das Nächste: gesperrte Stücke mit dem kleinsten Rest (nur zählbare Bedingungen)
  const naechste = [...OUTFIT_IDS.filter((id) => !frei.includes(id)).map((id) => ({ name: KOLLEKTION[id].name, b: KOLLEKTION[id].bedingung as Bedingung })),
    ...KOPF_IDS.filter((id) => !kopfFrei.includes(id)).map((id) => ({ name: KOPF[id].name, b: KOPF[id].bedingung as Bedingung }))]
    .filter((x) => x.b.mass !== 'rang' && x.b.mass !== 'frei' && x.b.mass !== 'dezember')
    .map((x) => ({ ...x, fehlt: x.b.n - (stand[x.b.mass as 'siege'] ?? 0) })).sort((a, b) => a.fehlt - b.fehlt).slice(0, 2);
  return (
    <div className="tco-tour-wahl tco-tour-kollektion">
      <span className="tco-tour-wahl__titel">Vereinskollektion <span className="tco-tour-leise">{offen} von {alle} Stücken frei</span></span>
      <span className="tco-tour-klein tco-tour-leise">
        Zwei Shirts hast du von Anfang an. Alle anderen Stücke verdienst du dir auf der Tour.
        {naechste.length > 0 && <> Als Nächstes: {naechste.map((x, i) => <span key={x.name}>{i > 0 && ' und '}<b>{x.name}</b> ({fortschritt(x.b, stand)})</span>)}.</>}
        {' '}Gesperrte Stücke kannst du anklicken und an deiner Figur ansehen.
      </span>
      {gruppen.map((g) => {
        const ids = OUTFIT_IDS.filter((id) => KOLLEKTION[id].gruppe === g);
        return (
          <div key={g} className="tco-tour-kollektion__gruppe">
            <h4 className="tco-tour-zwischentitel" id={`tt-koll-${g}`}>{KOLLEKTION_GRUPPEN[g]} <span className="tco-tour-leise">{ids.filter((id) => frei.includes(id)).length} von {ids.length} frei</span></h4>
            <div className="tco-tour-zuege" role="radiogroup" aria-labelledby={`tt-koll-${g}`}>
              {ids.map((id) => {
                const a: Artikel = KOLLEKTION[id], istOffen = frei.includes(id);
                return <Stueck key={id} name={a.name} bild={<Druckbild a={a} />} hinweis={a.druck} bedingung={a.bedingung} offen={istOffen} stand={stand}
                               gewaehlt={outfit === id && !anprobe?.outfit} anprobe={anprobe?.outfit === id}
                               onWahl={() => { if (istOffen) { onAnprobe(null); onOutfit(id); } else onAnprobe(anprobe?.outfit === id ? null : { outfit: id }); }} />;
              })}
            </div>
          </div>
        );
      })}
      <div className="tco-tour-kollektion__gruppe">
        <h4 className="tco-tour-zwischentitel" id="tt-koll-kopf">{KOLLEKTION_GRUPPEN.kopf} <span className="tco-tour-leise">{KOPF_IDS.filter((id) => kopfFrei.includes(id)).length} von {KOPF_IDS.length} frei</span></h4>
        <div className="tco-tour-zuege" role="radiogroup" aria-labelledby="tt-koll-kopf">
          <Stueck name="Ohne" bild={<Kopfbild k={null} />} hinweis="keine Kopfbedeckung" bedingung={{ mass: 'frei', n: 0 }} offen stand={stand} gewaehlt={!kopf && !anprobe?.kopf} anprobe={false}
                  onWahl={() => { onAnprobe(null); onKopf(undefined); }} />
          {KOPF_IDS.map((id) => {
            const k: KopfArtikel = KOPF[id], istOffen = kopfFrei.includes(id);
            return <Stueck key={id} name={k.name} bild={<Kopfbild k={k} />} hinweis={k.druck} bedingung={k.bedingung} offen={istOffen} stand={stand}
                           gewaehlt={kopf === id && !anprobe?.kopf} anprobe={anprobe?.kopf === id}
                           onWahl={() => { if (istOffen) { onAnprobe(null); onKopf(id); } else onAnprobe(anprobe?.kopf === id ? null : { kopf: id }); }} />;
          })}
        </div>
      </div>
      <span className="tco-tour-klein tco-tour-leise">
        Die Figur trägt nachgezeichnete Stücke. Die echte Kollektion gibt es im Fanshop des Vereins:{' '}
        <a className="tco-tour-link" href={FANSHOP} target="_blank" rel="noopener noreferrer">Im Fanshop ansehen<span className="tco-tour-nurlesen"> (öffnet in einem neuen Tab)</span></a>
      </span>
    </div>
  );
}
/** Darf die lange Hose gewählt werden? (Der Server prüft dasselbe beim Speichern.) */
export const sweatpantsFrei = (stand: KollektionStand): boolean => erfuellt(SWEATPANTS.bedingung, stand);
/** Hinweis zur langen Hose, solange sie gesperrt ist */
export const sweatpantsHinweis = (stand: KollektionStand): string | null =>
  (sweatpantsFrei(stand) ? null : `${SWEATPANTS.name} (lange Hose): ${bedingungText(SWEATPANTS.bedingung)} – ${fortschritt(SWEATPANTS.bedingung, stand)}.`);
/** Name des Outfits für Texte; unbekannte Kennungen (ältere Fassungen) zeigen das Standard-Shirt */
export const outfitName = (id: string): string => artikel(id)?.name ?? KOLLEKTION.vereinsshirt.name;

// ---------- Sammelstücke ----------
export interface TasseStand extends Tasse { turnier: string; kategorie: Kategorie; woche: string; am: string }

/** Gezeichnete Tasse: Körper, Henkel und Motiv in den Farben der Ausgabe */
export function Tassenbild({ t, leer }: { t: Tasse; leer?: boolean }) {
  const f = hex(t.farbe), d = hex(t.druck), h = hex(t.henkel);
  const motiv = () => {
    switch (t.motiv) {
      case 'schlaeger': return <g fill="none" stroke={d} strokeWidth="2.2" strokeLinecap="round"><ellipse cx="24" cy="26" rx="6.5" ry="8.5" transform="rotate(-25 24 26)" /><path d="M27.5 33.5 L32 43" /></g>;
      case 'ball': return <g><circle cx="26" cy="31" r="8" fill={d} /><path d="M19.5 27 Q26 31 20.5 37 M32.5 26.5 Q27 31 31.5 36.5" fill="none" stroke={f} strokeWidth="1.4" /></g>;
      case 'platz': return <g fill="none" stroke={d} strokeWidth="1.6"><rect x="16" y="22" width="20" height="18" /><path d="M16 31 H36 M26 26.5 V35.5 M19.5 26.5 H32.5 M19.5 35.5 H32.5" /></g>;
      case 'zahl71': return <text x="26" y="37" textAnchor="middle" fontSize="16" fontWeight="900" fill={d}>71</text>;
      case 'pokal': return <g fill={d}><path d="M19 22 H33 C33 30 30 33 26 33.5 C22 33 19 30 19 22 Z" /><rect x="24.8" y="33" width="2.4" height="4" /><rect x="21" y="37" width="10" height="2.4" rx="1" /><path d="M19 24 C15 24 15 29 20 29.5 M33 24 C37 24 37 29 32 29.5" fill="none" stroke={d} strokeWidth="1.6" /></g>;
      default: return <g fill={d}><path d="M26 21 L28 27 L34 27 L29.2 30.6 L31 36.5 L26 33 L21 36.5 L22.8 30.6 L18 27 L24 27 Z" /><path d="M12 42 l3.5 -3 l3.5 3 l3.5 -3 l3.5 3 l3.5 -3 l3.5 3 l3.5 -3 l3.5 3" fill="none" stroke={d} strokeWidth="1.3" /></g>;
    }
  };
  return (
    <svg className="tco-tour-tasse__bild" viewBox="0 0 64 56" aria-hidden="true" data-leer={leer || undefined}>
      <path d="M40 22 C54 20 54 40 40 38" fill="none" stroke={leer ? 'currentColor' : h} strokeWidth="5" strokeLinecap="round" />
      {leer
        ? <path d="M10 14 H42 V44 Q42 48 38 48 H14 Q10 48 10 44 Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="4 3" />
        : <><path d="M10 14 H42 V44 Q42 48 38 48 H14 Q10 48 10 44 Z" fill={f} stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.2" /><ellipse cx="26" cy="14" rx="16" ry="2.6" fill="rgba(0,0,0,0.28)" />{motiv()}</>}
    </svg>
  );
}

/**
 * Regal der Sammelstücke: jede gewonnene Tasse mit Name, Turnier und Tag; dahinter leere Plätze für die Ausgaben, die noch
 * fehlen, mit dem Weg dorthin. Tassen gibt es nur für Turniersiege – der Server leitet sie aus den gewerteten Siegen ab.
 */
export function Sammelregal({ tassen }: { tassen: TasseStand[] }) {
  const fehlen = (Object.keys(TASSEN_AUSGABEN) as TassenAusgabe[]).filter((a) => !tassen.some((t) => t.ausgabe === a));
  return (
    <>
      <span className="tco-tour-leise">
        {tassen.length ? 'Jede Tasse steht für einen Turniersieg.' : 'Noch steht keine Tasse im Regal.'} Tassen gibt es nicht zu kaufen und nicht durch Training: Du gewinnst sie nur als Siegerin oder Sieger eines Turniers.
      </span>
      <ul className="tco-tour-regal" aria-label="Sammelstücke">
        {tassen.map((t) => (
          <li key={t.woche} className="tco-tour-tasse" title={`${t.name} – ${t.turnier}, gewonnen am ${datum(t.am)}`}>
            <Tassenbild t={t} />
            <b>{t.name}</b>
            <span className="tco-tour-leise tco-tour-klein">{t.ausgabe === 'weihnacht' || t.ausgabe === 'sammler' ? `${t.turnier} · ` : ''}{t.kategorie}er-Turnier · {datum(t.am)}</span>
          </li>
        ))}
        {fehlen.map((a) => (
          <li key={a} className="tco-tour-tasse" data-leer="true">
            <Tassenbild t={tassenMuster(a)} leer />
            <b>{TASSEN_AUSGABEN[a].name}</b>
            <span className="tco-tour-leise tco-tour-klein">{TASSEN_AUSGABEN[a].weg}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
