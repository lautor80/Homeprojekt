import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, Dialog, Link, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '../api';
import { DIALOG_BREITE } from '../geraet';
import { handbuchPfad, standText, type Block, type Kapitel, type KapitelKopf, type Zeile } from '../handbuch';
import type { HilfeVideo } from '../hilfe';
import { FussLeiste } from './DialogFuss';
import { useLoad } from './useLoad';
import './hilfe.css';

/**
 * Anwenderhandbuch anzeigen (Regeln in ../handbuch.ts, Format in server/src/lib/handbuch.ts): Kapiteltext aus Blöcken –
 * Überschriften, Schritte, Hinweise, Tabellen und die Skizze „wer ist wann dran“. Es entstehen nur React-Elemente, kein HTML
 * aus dem Text. KapitelAnzeige lädt ein Kapitel; HandbuchDialog zeigt es am Knopf „Hilfe“ einer App.
 */
function Stuecke({ z, onKapitel, onPfad }: { z: Zeile; onKapitel: (id: string) => void; onPfad: (pfad: string) => void }) {
  return (
    <>
      {z.map((s, i) => {
        if (s.kapitel) return <Link key={i} onClick={() => onKapitel(s.kapitel!)}>{s.t}</Link>;
        if (s.pfad) return <Link key={i} onClick={() => onPfad(s.pfad!)}>{s.t}</Link>;
        return s.fett ? <strong key={i}>{s.t}</strong> : <span key={i}>{s.t}</span>;
      })}
    </>
  );
}

export function HandbuchText({ bloecke, onKapitel, onPfad }: { bloecke: Block[]; onKapitel: (id: string) => void; onPfad: (pfad: string) => void }) {
  const st = (z: Zeile): ReactNode => <Stuecke z={z} onKapitel={onKapitel} onPfad={onPfad} />;
  return (
    <div className="portal-hb__text">
      {bloecke.map((b, i) => {
        if (b.art === 'titel') return b.stufe === 2 ? <h3 key={i}>{b.text}</h3> : <h4 key={i}>{b.text}</h4>;
        if (b.art === 'absatz') return <p key={i}>{st(b.z)}</p>;
        if (b.art === 'liste') {
          const punkte = b.punkte.map((z, k) => <li key={k}>{st(z)}</li>);
          return b.nummeriert ? <ol key={i} className="portal-hb__schritte">{punkte}</ol> : <ul key={i}>{punkte}</ul>;
        }
        if (b.art === 'hinweis') return <div key={i} className="portal-hb__hinweis">{st(b.z)}</div>;
        if (b.art === 'tabelle') {
          return (
            <div key={i} className="portal-tabrahmen">
              <table className="portal-hb__tabelle">
                <thead><tr>{b.kopf.map((k, j) => <th key={j}>{k}</th>)}</tr></thead>
                <tbody>{b.zeilen.map((z, k) => <tr key={k}>{z.map((c, j) => <td key={j} data-kopf={b.kopf[j]}>{st(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        if (b.art === 'bild') {
          // Bildschirmfoto: breite Aufnahmen (ab 1000 px) haben doppelte Pixeldichte und erscheinen mit halber Pixelbreite,
          // schmalere (Anleitungsbilder) in Originalgröße – höchstens so breit wie der Text
          const f = b.breite >= 1000 ? 2 : 1;
          return (
            <figure key={i} className="portal-hb__bild">
              <img src={`/api/hilfe/handbuch/bild/${encodeURIComponent(b.modul)}/${encodeURIComponent(b.datei)}`} alt={b.text} loading="lazy"
                   width={Math.round(b.breite / f) || undefined} height={Math.round(b.hoehe / f) || undefined} />
              {b.text && <figcaption>{b.text}</figcaption>}
            </figure>
          );
        }
        // Skizze: wer ist wann dran
        return (
          <ol key={i} className="portal-hb__ablauf" aria-label="Ablauf: wer ist wann dran">
            {b.schritte.map((s, k) => (
              <li key={k}><span className="portal-hb__wer"><b>{k + 1}</b>{s.wer}</span><span className="portal-hb__was">{s.was}</span></li>
            ))}
          </ol>
        );
      })}
    </div>
  );
}

/** ein Kapitel laden und anzeigen: Titel, für wen, Text, Stand */
export function KapitelAnzeige({ id, ohneTitel, onKapitel, onPfad }: { id: string; ohneTitel?: boolean; onKapitel: (id: string) => void; onPfad: (pfad: string) => void }) {
  const { data: k, error, loading } = useLoad(() => api.get<Kapitel>(`/api/hilfe/handbuch/kapitel/${encodeURIComponent(id)}`), [id]);
  if (error) return <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>;
  if (loading || !k) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  return (
    <article className="portal-hb__kapitel" data-kapitel={k.id}>
      {!ohneTitel && <h2>{k.titel}</h2>}
      <p className="portal-muted portal-hb__meta">{[k.fuer ? `Für ${k.fuer}` : null, `Stand ${standText(k.stand)}`].filter(Boolean).join(' · ')}</p>
      <HandbuchText bloecke={k.bloecke} onKapitel={onKapitel} onPfad={onPfad} />
    </article>
  );
}

/**
 * Kapitel zur App im Dialog (Knopf „Hilfe“ der App, Fragezeichen der Kopfzeile). Gibt es zur App auch Erklärvideos,
 * steht „Erklärvideo ansehen“ im Fuß; „Ganzes Handbuch“ führt in die Hilfe.
 */
export function HandbuchDialog({ kapitel, videos = [], onVideo, onClose }: { kapitel: KapitelKopf; videos?: HilfeVideo[]; onVideo?: () => void; onClose: () => void }) {
  const navigate = useNavigate();
  // Verweis auf ein anderes Kapitel: im Dialog bleiben
  const [id, setId] = useState(kapitel.id);
  const gehe = (pfad: string) => { onClose(); navigate(pfad); };
  return (
    <Dialog open headerText={id === kapitel.id ? `Hilfe: ${kapitel.titel}` : 'Hilfe'} onClose={onClose} style={{ width: DIALOG_BREITE.XL }} className="portal-hilfe-dialog"
            footer={<FussLeiste endContent={<>
              {/* auch eine Anleitung ohne Video (nur PDF) bleibt vom Kapitel aus erreichbar */}
              {videos.length > 0 && onVideo && (videos.some((v) => v.datei)
                ? <Button icon="play" onClick={onVideo}>Erklärvideo ansehen</Button>
                : <Button icon="pdf-attachment" onClick={onVideo}>Anleitung ansehen</Button>)}
              <Button icon="course-book" onClick={() => gehe(handbuchPfad(id))}>Ganzes Handbuch</Button>
              <Button design="Emphasized" onClick={onClose}>Schließen</Button>
            </>} />}>
      <KapitelAnzeige id={id} ohneTitel={id === kapitel.id} onKapitel={setId} onPfad={gehe} />
    </Dialog>
  );
}
