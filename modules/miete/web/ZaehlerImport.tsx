import { useState } from 'react';
import { Button, CheckBox, Dialog, Input, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AblageFlaeche } from '@core/ablage';
import { dateiLesen } from '@core/datei';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { AuswahlFeld, dat, M } from './util';
import { hausText, useHaus } from './haus';

/** Ergebnis der Vorschau je Zähler aus den Dateien (Server: zaehler-import.ts) */
interface Import {
  name: string; art: string; masseinheit: string; dateien: string[];
  ablesungen: { datum: string; stand: number; notiz: string | null }[];
  doppelt: { datum: string; stand: number; genommen: number }[]; gleich: number;
  fallend: { datum: string; vorher: number; stand: number }[]; fehler: string[];
  vorschlag: number | null;
  /** je vorhandenem Zähler: Datum → Stand */
  vorhanden: Record<number, Record<string, number>>;
}
interface Vorschau { zaehler: { id: number; bezeichnung: string; art: string; masseinheit: string }[]; importe: Import[] }
interface Wahl { an: boolean; zaehler_id: number | null; bezeichnung: string; art: string; masseinheit: string }

const ARTEN = [{ key: 'strom', text: 'Strom' }, { key: 'waerme', text: 'Wärme' }, { key: 'wasser', text: 'Wasser' }, { key: 'gas', text: 'Gas' }, { key: 'sonstig', text: 'Sonstiges' }];
const stand = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 3 });
/** „gas sls“ → „Gas sls“, „Strom | Einspeisung SLS“ → „Strom – Einspeisung SLS“ */
const schoen = (n: string) => n.replace(/\s*\|\s*/g, ' – ').replace(/^./, (c) => c.toUpperCase());

/**
 * Zählerstände importieren (20.12.2026): CSV-Dateien oder ZIPs (z. B. Export der Energy-Tracker-App) hineinziehen, je Datei
 * den Zähler wählen oder neu anlegen, Vorschau mit Anzahl, Zeitraum, Doppelten und schon vorhandenen Ablesungen, dann
 * übernehmen ins oben gewählte Haus. Vorhandene Ablesungen werden nie überschrieben.
 */
export function ZaehlerImportDialog({ onClose }: { onClose: (geaendert: boolean) => void }) {
  const { haus } = useHaus();
  const [dateien, setDateien] = useState<{ name: string; data: string }[]>([]);
  const [v, setV] = useState<Vorschau | null>(null);
  const [wahl, setWahl] = useState<Wahl[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function annehmen(files: File[]) {
    const neu = [...dateien, ...await Promise.all(files.map(async (f) => ({ name: f.name, data: await dateiLesen(f) })))];
    setFehler(null);
    try {
      const r = await api.post<Vorschau>(`${M}/zaehler/import/vorschau`, { dateien: neu });
      setDateien(neu);
      setV(r);
      setWahl(r.importe.map((i) => {
        const z = r.zaehler.find((x) => x.id === i.vorschlag);
        return { an: true, zaehler_id: i.vorschlag, bezeichnung: z?.bezeichnung ?? schoen(i.name), art: z?.art ?? i.art, masseinheit: z?.masseinheit ?? i.masseinheit };
      }));
      return `${files.length} Datei(en) gelesen`;
    } catch (e) { setFehler((e as Error).message); return 'Nicht lesbar'; }
  }
  const setze = (i: number, w: Partial<Wahl>) => setWahl((ws) => ws.map((x, j) => (j === i ? { ...x, ...w } : x)));
  const zahlen = (i: Import, w: Wahl) => {
    const da = w.zaehler_id ? i.vorhanden[w.zaehler_id] ?? {} : {};
    const vorhanden = i.ablesungen.filter((a) => da[a.datum] !== undefined);
    return { neu: i.ablesungen.length - vorhanden.length, vorhanden: vorhanden.length, abweichend: vorhanden.filter((a) => Math.abs(da[a.datum] - a.stand) > 0.0005).length };
  };
  async function uebernehmen() {
    if (!v) return;
    setBusy(true);
    try {
      const r = await api.post<{ ergebnis: { bezeichnung: string; neu: boolean; uebernommen: number; vorhanden: number }[] }>(`${M}/zaehler/import`, {
        zaehler: v.importe.map((i, j) => ({ i, w: wahl[j] })).filter((x) => x.w.an).map(({ i, w }) => ({
          zaehler_id: w.zaehler_id, bezeichnung: w.bezeichnung, art: w.art, masseinheit: w.masseinheit, ablesungen: i.ablesungen,
        })),
      });
      toast(r.ergebnis.map((e) => `${e.bezeichnung}${e.neu ? ' (neu)' : ''}: ${e.uebernommen} übernommen${e.vorhanden ? `, ${e.vorhanden} schon vorhanden` : ''}`).join(' · '), 8000);
      onClose(true);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const gewaehlt = wahl.filter((w) => w.an);
  const zielOptionen = [{ key: 0, text: '+ Neuen Zähler anlegen' }, ...(v?.zaehler ?? []).map((z) => ({ key: z.id, text: z.bezeichnung }))];

  return (
    <Dialog open headerText="Zählerstände importieren" style={{ width: DIALOG_BREITE.XL }} onClose={() => onClose(false)}
      footer={<FussLeiste endContent={<>
        <Button design="Emphasized" disabled={!v || busy || !gewaehlt.length || gewaehlt.some((w) => !w.zaehler_id && !w.bezeichnung.trim())} onClick={uebernehmen}>
          Übernehmen{v ? ` (${v.importe.reduce((s, i, j) => s + (wahl[j]?.an ? zahlen(i, wahl[j]).neu : 0), 0)} Ablesungen)` : ''}
        </Button>
        <Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {haus && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Ziel: Haus <b>{hausText(haus)}</b> – anderes Haus oben in der App wählen. Je Datei ein Zähler; vorhandene Ablesungen werden nicht überschrieben,
        bei mehreren Ablesungen am selben Tag zählt die spätere.
      </MessageStrip>}
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <AblageFlaeche ziel={{ titel: 'Zählerstände', annehmen }} accept=".zip,.csv,.txt" groesse="Dot" deaktiviert={busy}
        titel={dateien.length ? 'Weitere Dateien hier ablegen' : 'ZIP- oder CSV-Dateien hier ablegen'}
        text={dateien.length ? `${dateien.length} Datei(en) gelesen: ${dateien.map((d) => d.name).join(', ')}`
          : 'z. B. Export der Energy-Tracker-App (Datum;Zählerstand;Beschreibung) – mehrere ZIPs gleichzeitig möglich, gleiche Zähler werden zusammengeführt.'} />
      {v && v.importe.map((i, j) => {
        const w = wahl[j];
        if (!w) return null;
        const n = zahlen(i, w);
        return (
          <div key={i.name} className="portal-karte" style={{ marginTop: '0.75rem', padding: '0.75rem', border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', opacity: w.an ? 1 : 0.6 }}>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <CheckBox checked={w.an} text={i.name} onChange={(e) => setze(j, { an: e.target.checked })} style={{ fontWeight: 'bold' }} />
              <span className="portal-muted">{i.ablesungen.length} Ablesungen · {i.ablesungen.length ? `${dat(i.ablesungen[0].datum)} – ${dat(i.ablesungen.at(-1)!.datum)}` : ''}
                {i.ablesungen.length ? ` · letzter Stand ${stand(i.ablesungen.at(-1)!.stand)}` : ''} · aus {i.dateien.length} Datei(en)</span>
            </div>
            {w.an && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))', gap: '0.5rem', marginTop: '0.5rem' }}>
              <AuswahlFeld label="Zähler" value={w.zaehler_id ?? 0} optionen={zielOptionen}
                onChange={(x) => { const z = v.zaehler.find((y) => y.id === x); setze(j, z ? { zaehler_id: z.id, bezeichnung: z.bezeichnung, art: z.art, masseinheit: z.masseinheit } : { zaehler_id: null, bezeichnung: schoen(i.name), art: i.art, masseinheit: i.masseinheit }); }} />
              {!w.zaehler_id && <>
                <div><div className="portal-muted" style={{ fontSize: '0.8rem' }}>Bezeichnung</div><Input style={{ width: '100%' }} value={w.bezeichnung} onInput={(e) => setze(j, { bezeichnung: e.target.value })} /></div>
                <AuswahlFeld label="Art" value={w.art} optionen={ARTEN} onChange={(x) => setze(j, { art: x ?? 'sonstig' })} />
                <div><div className="portal-muted" style={{ fontSize: '0.8rem' }}>Einheit</div><Input style={{ width: '100%' }} value={w.masseinheit} onInput={(e) => setze(j, { masseinheit: e.target.value })} /></div>
              </>}
            </div>}
            {w.an && <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
              <ObjectStatus state="Positive">{n.neu} neu</ObjectStatus>
              {n.vorhanden > 0 && <ObjectStatus state="Information">{n.vorhanden} schon vorhanden{n.abweichend ? ` (davon ${n.abweichend} mit anderem Stand – bleibt)` : ''}</ObjectStatus>}
              {i.doppelt.length > 0 && <ObjectStatus state="Critical" title={i.doppelt.map((d) => `${dat(d.datum)}: ${stand(d.stand)} → ${stand(d.genommen)}`).join('\n')}>
                {i.doppelt.length}× zwei Werte am selben Tag – spätere genommen ({i.doppelt.map((d) => dat(d.datum)).join(', ')})</ObjectStatus>}
              {i.gleich > 0 && <ObjectStatus>{i.gleich} doppelte Zeilen übersprungen</ObjectStatus>}
              {i.fallend.map((f) => <ObjectStatus key={f.datum} state="Negative">Stand fällt am {dat(f.datum)}: {stand(f.vorher)} → {stand(f.stand)} (Zählerwechsel?)</ObjectStatus>)}
              {i.fehler.slice(0, 3).map((f) => <ObjectStatus key={f} state="Negative">{f}</ObjectStatus>)}
            </div>}
          </div>
        );
      })}
    </Dialog>
  );
}
