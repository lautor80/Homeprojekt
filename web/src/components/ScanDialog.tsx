import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { BusyIndicator, Button, CheckBox, Dialog, Icon, Input, Label, RadioButton } from '@ui5/webcomponents-react';
import { FussLeiste } from './DialogFuss';
import { DIALOG_BREITE } from '../geraet';
import { nachgeladen } from '../nachladen';
import { dateiName, scanName } from '../scan';
import type { Ecken } from '../scan-ecken';
import { blattErkennen, fotoLaden, seiteJpeg, vorschau } from '../scan-bild';
import './scan.css';

/**
 * Scannen mit der Kamera (20.12.2026, Wunsch Torsten): Seiten nacheinander fotografieren (oder Bilder auswählen), ordnen,
 * drehen, löschen und als **ein PDF** ablegen – mehrseitig. Abgelegt wird über dasselbe Ziel wie beim Hineinziehen
 * (AblageFlaeche → Paperless). Wahlweise bleiben die Fotos Bilder (z. B. Schadensfotos), dann je Seite eine JPEG-Datei.
 *
 * Blattränder gerade ziehen (Standard an): Das Portal sucht die vier Ecken des Blatts (scan-ecken.ts) und entzerrt das
 * Foto zu einem geraden Blatt. Liegt die Erkennung daneben, zieht man die Ecken je Seite von Hand nach („Ecken“).
 *
 * Aufbereitung im Browser (scan-bild.ts): entzerren, verkleinern auf höchstens 2000 px, drehen, optional
 * Dokument-Optimierung (Graustufen, Kontrast), JPEG. pdf-lib wird erst beim Ablegen nachgeladen.
 */
interface Seite {
  id: number; datei: File; url: string; drehung: 0 | 90 | 180 | 270;
  bild?: ImageBitmap;
  /** automatisch gefundene Ecken (null = kein Blatt erkannt) */
  auto?: Ecken | null;
  /** von Hand gesetzte Ecken (null = ganzes Foto), undefined = automatische nehmen */
  hand?: Ecken | null;
  vorschau?: string;
  fehler?: string;
}

let naechste = 1;
const VOLL: Ecken = [{ x: 0.04, y: 0.04 }, { x: 0.96, y: 0.04 }, { x: 0.96, y: 0.96 }, { x: 0.04, y: 0.96 }];

/** welche Ecken gelten für die Seite */
const eckenVon = (s: Seite, gerade: boolean): Ecken | null => (s.hand !== undefined ? s.hand : gerade ? s.auto ?? null : null);

/** Ecken von Hand nachziehen: Foto mit Viereck und vier Griffen */
function EckenEditor({ url, ecken, onFertig, onAbbrechen, onAuto }: {
  url: string; ecken: Ecken; onFertig: (e: Ecken | null) => void; onAbbrechen: () => void; onAuto: () => Ecken | null;
}) {
  const [e, setE] = useState<Ecken>(ecken);
  const rahmen = useRef<HTMLDivElement>(null);
  const zieht = useRef<number | null>(null);
  const bewegen = (ev: RPointerEvent) => {
    if (zieht.current === null || !rahmen.current) return;
    const r = rahmen.current.getBoundingClientRect();
    const p = { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
    setE((alt) => alt.map((q, i) => (i === zieht.current ? p : q)) as Ecken);
  };
  return (
    <div className="portal-scan__editor">
      <span className="portal-muted portal-small">Zieh die vier Punkte auf die Ecken des Blatts. Das Viereck wird zum geraden Blatt.</span>
      <div className="portal-scan__editorbild" ref={rahmen} onPointerMove={bewegen} onPointerUp={() => { zieht.current = null; }}>
        <img src={url} alt="Foto der Seite" draggable={false} />
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={e.map((p) => `${p.x},${p.y}`).join(' ')} />
        </svg>
        {e.map((p, i) => (
          <span key={i} className="portal-scan__griff" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                role="slider" aria-label={['Ecke oben links', 'Ecke oben rechts', 'Ecke unten rechts', 'Ecke unten links'][i]}
                aria-valuetext={`${Math.round(p.x * 100)} %, ${Math.round(p.y * 100)} %`} tabIndex={0}
                onPointerDown={(ev) => { ev.preventDefault(); (ev.target as HTMLElement).setPointerCapture?.(ev.pointerId); zieht.current = i; }}
                onPointerMove={bewegen} onPointerUp={() => { zieht.current = null; }}
                onKeyDown={(ev) => {
                  const d = ({ ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] } as Record<string, number[]>)[ev.key];
                  if (!d) return; ev.preventDefault();
                  setE((alt) => alt.map((q, j) => (j === i ? { x: Math.min(1, Math.max(0, q.x + d[0])), y: Math.min(1, Math.max(0, q.y + d[1])) } : q)) as Ecken);
                }} />
        ))}
      </div>
      <div className="portal-scan__knoepfe">
        <Button design="Emphasized" icon="accept" onClick={() => onFertig(e)}>Übernehmen</Button>
        <Button icon="synchronize" onClick={() => { const a = onAuto(); setE(a ?? VOLL); }}>Automatisch erkennen</Button>
        <Button icon="full-screen" onClick={() => onFertig(null)}>Ganzes Foto</Button>
        <Button design="Transparent" onClick={onAbbrechen}>Abbrechen</Button>
      </div>
    </div>
  );
}

export function ScanDialog({ titel, ersteSeiten, onAblegen, onClose }: {
  /** wohin abgelegt wird, z. B. „Thema „Flutlicht““ */
  titel: string;
  /** fotografierte Seiten – auch nachgereicht, solange der Dialog offen ist (Kamera am Provider) */
  ersteSeiten: File[];
  onAblegen: (files: File[]) => void;
  onClose: () => void;
}) {
  const neueSeiten = (files: File[]): Seite[] => files.filter((f) => f.type.startsWith('image/'))
    .map((datei) => ({ id: naechste++, datei, url: URL.createObjectURL(datei), drehung: 0 as const }));
  const [seiten, setSeiten] = useState<Seite[]>(() => neueSeiten(ersteSeiten));
  const [alsPdf, setAlsPdf] = useState(true);
  const [optimieren, setOptimieren] = useState(true);
  const [gerade, setGerade] = useState(true);
  const [bearbeiten, setBearbeiten] = useState<number | null>(null);
  const [name, setName] = useState(() => scanName().replace(/\.pdf$/, ''));
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const kamera = useRef<HTMLInputElement>(null);
  const auswahl = useRef<HTMLInputElement>(null);
  const aktuell = useRef(seiten);
  aktuell.current = seiten;

  const dazu = (files: File[]) => { const n = neueSeiten(files); if (n.length) setSeiten((l) => [...l, ...n]); };
  // Fotos, die nach dem Öffnen kommen (Kamera am Provider, ScanKnopf): je Datei einmal übernehmen
  const uebernommen = useRef(new WeakSet<File>(ersteSeiten));
  useEffect(() => {
    const neu = ersteSeiten.filter((f) => !uebernommen.current.has(f));
    if (!neu.length) return;
    neu.forEach((f) => uebernommen.current.add(f));
    dazu(neu);
  }, [ersteSeiten]); // eslint-disable-line react-hooks/exhaustive-deps
  const setzen = (id: number, teil: Partial<Seite>) => setSeiten((l) => l.map((s) => (s.id === id ? { ...s, ...teil } : s)));

  // neue Seiten: Foto laden und Blatt erkennen (einmal je Seite)
  const inArbeit = useRef(new Set<number>());
  useEffect(() => {
    for (const s of seiten) {
      if (s.bild || s.fehler || inArbeit.current.has(s.id)) continue;
      inArbeit.current.add(s.id);
      (async () => {
        try {
          const bild = await fotoLaden(s.datei);
          let auto: Ecken | null = null;
          try { auto = blattErkennen(bild); } catch { auto = null; }
          setzen(s.id, { bild, auto });
        } catch (e) { setzen(s.id, { fehler: (e as Error).message || 'Foto nicht lesbar' }); }
      })();
    }
  }, [seiten]);
  // Vorschau des (entzerrten) Blatts, wenn sich die Ecken ändern
  const vorschauFuer = useRef(new Map<number, string>());
  useEffect(() => {
    for (const s of seiten) {
      if (!s.bild) continue;
      const e = eckenVon(s, gerade);
      const schluessel = JSON.stringify(e);
      if (vorschauFuer.current.get(s.id) === schluessel) continue;
      vorschauFuer.current.set(s.id, schluessel);
      vorschau(s.bild, e).then((url) => setSeiten((l) => l.map((x) => {
        if (x.id !== s.id) { return x; }
        if (x.vorschau) URL.revokeObjectURL(x.vorschau);
        return { ...x, vorschau: url };
      }))).catch((e: Error) => setzen(s.id, { fehler: `Vorschau nicht möglich: ${e.message}` }));
    }
  }, [seiten, gerade]);

  const freigeben = (s: Seite) => { URL.revokeObjectURL(s.url); if (s.vorschau) URL.revokeObjectURL(s.vorschau); s.bild?.close(); };
  // Vorschaubilder freigeben, wenn der Dialog endet
  const schliessen = () => { aktuell.current.forEach(freigeben); onClose(); };

  const aendern = (id: number, fn: (s: Seite) => Seite | null) =>
    setSeiten((l) => l.flatMap((s) => { if (s.id !== id) return [s]; const n = fn(s); if (!n) freigeben(s); return n ? [n] : []; }));
  const schieben = (i: number, um: number) => setSeiten((l) => {
    const j = i + um; if (j < 0 || j >= l.length) return l;
    const n = [...l]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });

  const bereit = seiten.length > 0 && seiten.every((s) => s.bild || s.fehler);
  async function ablegen() {
    setBusy(true); setFehler(null);
    try {
      const jpegs: Uint8Array[] = [];
      for (const s of seiten) if (s.bild) jpegs.push(await seiteJpeg(s.bild, eckenVon(s, gerade), s.drehung, optimieren));
      if (!jpegs.length) throw new Error('Keine lesbare Seite');
      let files: File[];
      if (alsPdf) {
        const { seitenZuPdf } = await nachgeladen(() => import('../scan-pdf'));
        const pdf = await seitenZuPdf(jpegs.map((jpeg) => ({ jpeg })), name.trim() || undefined);
        files = [new File([pdf as BlobPart], dateiName(name, 'pdf'), { type: 'application/pdf' })];
      } else {
        const basis = dateiName(name, 'jpg').replace(/\.jpg$/, '');
        files = jpegs.map((j, i) => new File([j as BlobPart], `${basis}${jpegs.length > 1 ? ` (${i + 1})` : ''}.jpg`, { type: 'image/jpeg' }));
      }
      seiten.forEach(freigeben);
      onAblegen(files);
    } catch (e) {
      setFehler((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const eingabe = (ref: typeof kamera, capture: boolean) => (
    <input ref={ref} type="file" accept="image/*" hidden multiple={!capture} {...(capture ? { capture: 'environment' } : {})}
           onChange={(e) => { dazu(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
  );
  const inBearbeitung = seiten.find((s) => s.id === bearbeiten);

  return (
    <Dialog open headerText={`Scannen – ${titel}`} style={{ width: DIALOG_BREITE.L }} onClose={schliessen} className="portal-scan"
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="upload-to-cloud" disabled={!bereit || busy || !!inBearbeitung} onClick={ablegen}>
                {alsPdf ? `Als PDF ablegen (${seiten.length} ${seiten.length === 1 ? 'Seite' : 'Seiten'})` : `${seiten.length} ${seiten.length === 1 ? 'Bild' : 'Bilder'} ablegen`}
              </Button>
              <Button design="Transparent" onClick={schliessen}>Abbrechen</Button>
            </>} />}>
      {eingabe(kamera, true)}
      {eingabe(auswahl, false)}
      {inBearbeitung ? (
        <EckenEditor url={inBearbeitung.url} ecken={eckenVon(inBearbeitung, true) ?? VOLL}
                     onAuto={() => inBearbeitung.auto ?? null}
                     onAbbrechen={() => setBearbeiten(null)}
                     onFertig={(e) => { setzen(inBearbeitung.id, { hand: e }); setBearbeiten(null); }} />
      ) : (
      <div className="portal-scan__inhalt">
        <div className="portal-scan__knoepfe">
          <Button design="Emphasized" icon="camera" disabled={busy} onClick={() => kamera.current?.click()}>
            {seiten.length ? 'Nächste Seite fotografieren' : 'Seite fotografieren'}
          </Button>
          <Button icon="add-photo" disabled={busy} onClick={() => auswahl.current?.click()}>Bilder auswählen</Button>
        </div>
        {!seiten.length && <span className="portal-muted">Noch keine Seite. Fotografiere die erste Seite oder wähle Bilder aus; mehrere Seiten werden zu einem PDF.</span>}
        <div className="portal-scan__seiten">
          {seiten.map((s, i) => {
            const e = eckenVon(s, gerade);
            return (
              <figure key={s.id} className="portal-scan__seite">
                <div className="portal-scan__bildrahmen">
                  {s.fehler ? <span className="portal-scan__fehler"><Icon name="error" /> {s.fehler}</span>
                    : s.vorschau ? <img src={s.vorschau} alt={`Seite ${i + 1}`} style={{ transform: `rotate(${s.drehung}deg)` }}
                                        className={optimieren ? 'portal-scan__bild portal-scan__bild--dok' : 'portal-scan__bild'} />
                      : <BusyIndicator active size="S" />}
                </div>
                <span className="portal-muted portal-small portal-scan__stand">
                  {!s.bild ? (s.fehler ? '' : 'wird erkannt …') : e ? (s.hand ? 'Ecken von Hand' : 'Blatt erkannt, gerade gezogen') : gerade && s.hand === undefined ? 'kein Blatt erkannt – ganzes Foto' : 'ganzes Foto'}
                </span>
                <figcaption>
                  <span className="portal-scan__nr">{i + 1}</span>
                  <Button design="Transparent" icon="navigation-left-arrow" tooltip="nach vorne" disabled={!i || busy} onClick={() => schieben(i, -1)} />
                  <Button design="Transparent" icon="navigation-right-arrow" tooltip="nach hinten" disabled={i === seiten.length - 1 || busy} onClick={() => schieben(i, 1)} />
                  <Button design="Transparent" icon="refresh" tooltip="drehen" disabled={busy}
                          onClick={() => aendern(s.id, (x) => ({ ...x, drehung: ((x.drehung + 90) % 360) as Seite['drehung'] }))} />
                  <Button design="Transparent" icon="crop" tooltip="Ecken anpassen" disabled={busy || !s.bild} onClick={() => setBearbeiten(s.id)} />
                  <Button design="Transparent" icon="delete" tooltip="Seite löschen" disabled={busy} onClick={() => aendern(s.id, () => null)} />
                </figcaption>
              </figure>
            );
          })}
        </div>
        <div className="portal-scan__optionen">
          <Label for="portal-scan-name">Name</Label>
          <Input id="portal-scan-name" value={name} onInput={(e) => setName(e.target.value)} accessibleName="Name der Datei" style={{ width: '100%' }} />
          <span className="portal-scan__wahl" role="radiogroup" aria-label="Ablegen als">
            <RadioButton name="portal-scan-art" text="Ein PDF (Dokument, mehrere Seiten)" checked={alsPdf} onChange={() => setAlsPdf(true)} />
            <RadioButton name="portal-scan-art" text="Einzelne Bilder (z. B. Schadensfoto)" checked={!alsPdf} onChange={() => setAlsPdf(false)} />
          </span>
          <CheckBox text="Blattränder gerade ziehen (Blatt erkennen und entzerren)" checked={gerade} onChange={(e) => setGerade(e.target.checked)} />
          <CheckBox text="Dokument-Optimierung (Graustufen, mehr Kontrast – besser lesbar, kleinere Datei)" checked={optimieren}
                    onChange={(e) => setOptimieren(e.target.checked)} />
        </div>
        {busy && <span className="portal-scan__busy"><BusyIndicator active size="S" /> Seiten werden aufbereitet …</span>}
        {fehler && <span className="portal-scan__fehler"><Icon name="error" /> {fehler}</span>}
      </div>
      )}
    </Dialog>
  );
}
