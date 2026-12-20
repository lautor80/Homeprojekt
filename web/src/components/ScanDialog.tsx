import { useRef, useState } from 'react';
import { BusyIndicator, Button, CheckBox, Dialog, Icon, Input, Label, RadioButton } from '@ui5/webcomponents-react';
import { FussLeiste } from './DialogFuss';
import { DIALOG_BREITE } from '../geraet';
import { nachgeladen } from '../nachladen';
import { dateiName, dokumentFilter, scanName } from '../scan';
import './scan.css';

/**
 * Scannen mit der Kamera (20.12.2026, Wunsch Torsten): Seiten nacheinander fotografieren (oder Bilder auswählen), ordnen,
 * drehen, löschen und als **ein PDF** ablegen – mehrseitig. Abgelegt wird über dasselbe Ziel wie beim Hineinziehen
 * (AblageFlaeche → Paperless). Wahlweise bleiben die Fotos Bilder (z. B. Schadensfotos), dann je Seite eine JPEG-Datei.
 *
 * Aufbereitung im Browser: verkleinern auf höchstens 2000 px, drehen, optional Dokument-Optimierung (Graustufen, Kontrast),
 * JPEG. pdf-lib wird erst beim Ablegen nachgeladen.
 */
interface Seite { id: number; datei: File; url: string; drehung: 0 | 90 | 180 | 270 }

const MAX_PX = 2000;
let naechste = 1;

/** Foto laden, drehen, verkleinern, optional Dokument-Optimierung – Ergebnis JPEG */
async function aufbereiten(s: Seite, optimieren: boolean): Promise<Uint8Array> {
  const bild = await createImageBitmap(s.datei, { imageOrientation: 'from-image' });
  const f = Math.min(1, MAX_PX / Math.max(bild.width, bild.height));
  const b = Math.round(bild.width * f), h = Math.round(bild.height * f);
  const quer = s.drehung === 90 || s.drehung === 270;
  const c = document.createElement('canvas');
  c.width = quer ? h : b; c.height = quer ? b : h;
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((s.drehung * Math.PI) / 180);
  ctx.drawImage(bild, -b / 2, -h / 2, b, h);
  bild.close();
  if (optimieren) {
    const d = ctx.getImageData(0, 0, c.width, c.height);
    dokumentFilter(d.data);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.putImageData(d, 0, 0);
  }
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', optimieren ? 0.75 : 0.85));
  if (!blob) throw new Error('Bild konnte nicht aufbereitet werden');
  return new Uint8Array(await blob.arrayBuffer());
}

export function ScanDialog({ titel, ersteSeiten, onAblegen, onClose }: {
  /** wohin abgelegt wird, z. B. „Thema „Flutlicht““ */
  titel: string;
  /** bereits fotografierte Seiten (der Knopf öffnet die Kamera sofort) */
  ersteSeiten: File[];
  onAblegen: (files: File[]) => void;
  onClose: () => void;
}) {
  const neueSeiten = (files: File[]): Seite[] => files.filter((f) => f.type.startsWith('image/'))
    .map((datei) => ({ id: naechste++, datei, url: URL.createObjectURL(datei), drehung: 0 as const }));
  const [seiten, setSeiten] = useState<Seite[]>(() => neueSeiten(ersteSeiten));
  const [alsPdf, setAlsPdf] = useState(true);
  const [optimieren, setOptimieren] = useState(true);
  const [name, setName] = useState(() => scanName().replace(/\.pdf$/, ''));
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const kamera = useRef<HTMLInputElement>(null);
  const auswahl = useRef<HTMLInputElement>(null);

  const dazu = (files: File[]) => { const n = neueSeiten(files); if (n.length) setSeiten((l) => [...l, ...n]); };
  // Vorschaubilder freigeben, wenn der Dialog endet
  const schliessen = () => { seiten.forEach((s) => URL.revokeObjectURL(s.url)); onClose(); };

  const aendern = (id: number, fn: (s: Seite) => Seite | null) =>
    setSeiten((l) => l.flatMap((s) => { if (s.id !== id) return [s]; const n = fn(s); if (!n) URL.revokeObjectURL(s.url); return n ? [n] : []; }));
  const schieben = (i: number, um: number) => setSeiten((l) => {
    const j = i + um; if (j < 0 || j >= l.length) return l;
    const n = [...l]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });

  async function ablegen() {
    setBusy(true); setFehler(null);
    try {
      const jpegs: Uint8Array[] = [];
      for (const s of seiten) jpegs.push(await aufbereiten(s, optimieren));
      let files: File[];
      if (alsPdf) {
        const { seitenZuPdf } = await nachgeladen(() => import('../scan-pdf'));
        const pdf = await seitenZuPdf(jpegs.map((jpeg) => ({ jpeg })), name.trim() || undefined);
        files = [new File([pdf as BlobPart], dateiName(name, 'pdf'), { type: 'application/pdf' })];
      } else {
        const basis = dateiName(name, 'jpg').replace(/\.jpg$/, '');
        files = jpegs.map((j, i) => new File([j as BlobPart], `${basis}${jpegs.length > 1 ? ` (${i + 1})` : ''}.jpg`, { type: 'image/jpeg' }));
      }
      seiten.forEach((s) => URL.revokeObjectURL(s.url));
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

  return (
    <Dialog open headerText={`Scannen – ${titel}`} style={{ width: DIALOG_BREITE.L }} onClose={schliessen} className="portal-scan"
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="upload-to-cloud" disabled={!seiten.length || busy} onClick={ablegen}>
                {alsPdf ? `Als PDF ablegen (${seiten.length} ${seiten.length === 1 ? 'Seite' : 'Seiten'})` : `${seiten.length} ${seiten.length === 1 ? 'Bild' : 'Bilder'} ablegen`}
              </Button>
              <Button design="Transparent" onClick={schliessen}>Abbrechen</Button>
            </>} />}>
      {eingabe(kamera, true)}
      {eingabe(auswahl, false)}
      <div className="portal-scan__inhalt">
        <div className="portal-scan__knoepfe">
          <Button design="Emphasized" icon="camera" disabled={busy} onClick={() => kamera.current?.click()}>
            {seiten.length ? 'Nächste Seite fotografieren' : 'Seite fotografieren'}
          </Button>
          <Button icon="add-photo" disabled={busy} onClick={() => auswahl.current?.click()}>Bilder auswählen</Button>
        </div>
        {!seiten.length && <span className="portal-muted">Noch keine Seite. Fotografiere die erste Seite oder wähle Bilder aus; mehrere Seiten werden zu einem PDF.</span>}
        <div className="portal-scan__seiten">
          {seiten.map((s, i) => (
            <figure key={s.id} className="portal-scan__seite">
              <div className="portal-scan__bildrahmen">
                <img src={s.url} alt={`Seite ${i + 1}`} style={{ transform: `rotate(${s.drehung}deg)` }}
                     className={optimieren ? 'portal-scan__bild portal-scan__bild--dok' : 'portal-scan__bild'} />
              </div>
              <figcaption>
                <span className="portal-scan__nr">{i + 1}</span>
                <Button design="Transparent" icon="navigation-left-arrow" tooltip="nach vorne" disabled={!i || busy} onClick={() => schieben(i, -1)} />
                <Button design="Transparent" icon="navigation-right-arrow" tooltip="nach hinten" disabled={i === seiten.length - 1 || busy} onClick={() => schieben(i, 1)} />
                <Button design="Transparent" icon="refresh" tooltip="drehen" disabled={busy}
                        onClick={() => aendern(s.id, (x) => ({ ...x, drehung: ((x.drehung + 90) % 360) as Seite['drehung'] }))} />
                <Button design="Transparent" icon="delete" tooltip="Seite löschen" disabled={busy} onClick={() => aendern(s.id, () => null)} />
              </figcaption>
            </figure>
          ))}
        </div>
        <div className="portal-scan__optionen">
          <Label for="portal-scan-name">Name</Label>
          <Input id="portal-scan-name" value={name} onInput={(e) => setName(e.target.value)} accessibleName="Name der Datei" style={{ width: '100%' }} />
          <span className="portal-scan__wahl" role="radiogroup" aria-label="Ablegen als">
            <RadioButton name="portal-scan-art" text="Ein PDF (Dokument, mehrere Seiten)" checked={alsPdf} onChange={() => setAlsPdf(true)} />
            <RadioButton name="portal-scan-art" text="Einzelne Bilder (z. B. Schadensfoto)" checked={!alsPdf} onChange={() => setAlsPdf(false)} />
          </span>
          <CheckBox text="Dokument-Optimierung (Graustufen, mehr Kontrast – besser lesbar, kleinere Datei)" checked={optimieren}
                    onChange={(e) => setOptimieren(e.target.checked)} />
        </div>
        {busy && <span className="portal-scan__busy"><BusyIndicator active size="S" /> Seiten werden aufbereitet …</span>}
        {fehler && <span className="portal-scan__fehler"><Icon name="error" /> {fehler}</span>}
      </div>
    </Dialog>
  );
}
