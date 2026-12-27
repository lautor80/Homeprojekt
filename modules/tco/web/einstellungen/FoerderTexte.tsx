import { useCallback, useEffect, useState } from 'react';
import { Button, CheckBox, Input, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { Section } from '@core/components/Section';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { TCO } from '../util';
import { FormatEditor, FormatText } from '../vorstand/FormatText';
import '../vorstand/vorstand.css';

/**
 * „Texte der Schreiben“ im Kapitel Förderung (docs/tco/foerderung.md): der feste Wortlaut von Antrag und Verwendungsnachweis
 * als geordnete Abschnitte. Jeder Abschnitt wird mit dem Editor der Protokolle gepflegt (fett, kursiv, Farben, Listen) und
 * darf Platzhalter wie {{verein.name}} enthalten; Tabellen, Listen und die Freitexte des Projekts stehen allein in einer Zeile.
 * Daraus entstehen das PDF im TCO-Layout und die Word-Datei. Ohne eigene Texte gelten die mitgelieferten; für eine
 * Förderstelle kann ein abweichender Satz gepflegt werden.
 */
type Art = 'ANTRAG' | 'NACHWEIS';
interface Baustein { schluessel: string; ueberschrift: string; text: string; neue_seite: boolean; aktiv: boolean }
interface Daten {
  art: Art; stelle_id: number | null; bausteine: Baustein[]; quelle: 'STELLE' | 'ALLE' | 'STANDARD'; eigen: boolean; arten: Record<Art, string>;
  betreff: string; unbekannt: string[]; pflege: boolean;
}
const T = `${TCO}/foerderung/textbausteine`;
const gleich = (a: Baustein[], b: Baustein[]) => JSON.stringify(a) === JSON.stringify(b);

export function FoerderTexte({ stellen, onPlatzhalter }: { stellen: { id: number; name: string; abteilung: string | null; aktiv: boolean }[]; onPlatzhalter: () => void }) {
  const [art, setArt] = useState<Art>('ANTRAG');
  const [stelle, setStelle] = useState<number | null>(null);
  const [d, setD] = useState<Daten | null>(null);
  const [liste, setListe] = useState<Baustein[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [zurueck, setZurueck] = useState(false);
  const [weg, setWeg] = useState<number | null>(null);

  const laden = useCallback(async () => {
    try {
      const r = await api.get<Daten>(`${T}?art=${art}${stelle ? `&stelle_id=${stelle}` : ''}`);
      setD(r); setListe(r.bausteine); setError(null);
    } catch (e) { setError((e as Error).message); }
  }, [art, stelle]);
  useEffect(() => { laden(); }, [laden]);

  async function tun(fn: () => Promise<{ text?: string }>) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r.text) toast(r.text, 5000); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  if (!d) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;

  const geaendert = !gleich(liste, d.bausteine);
  const setze = (i: number, x: Partial<Baustein>) => setListe((l) => l.map((b, k) => (k === i ? { ...b, ...x } : b)));
  const schieben = (i: number, um: number) => setListe((l) => {
    const z = i + um;
    if (z < 0 || z >= l.length) return l;
    const n = [...l]; [n[i], n[z]] = [n[z], n[i]];
    return n;
  });
  const neu = () => setListe((l) => {
    let n = 1;
    while (l.some((b) => b.schluessel === `eigen_${n}`)) n += 1;
    return [...l, { schluessel: `eigen_${n}`, ueberschrift: '', text: '', neue_seite: false, aktiv: true }];
  });
  const herkunft = d.quelle === 'STANDARD' ? 'mitgelieferte Texte' : d.quelle === 'ALLE' ? (stelle ? 'es gelten die Texte für alle Förderstellen' : 'eigene Texte') : 'eigene Texte dieser Förderstelle';

  return (
    <Section title="Texte der Schreiben" count={liste.filter((b) => b.aktiv).length}
             status={<ObjectStatus state={d.eigen ? 'Information' : 'None'}>{herkunft}</ObjectStatus>}
             actions={<>
               <Button design="Transparent" icon="hint" onClick={onPlatzhalter}>Platzhalter</Button>
               {d.pflege && <Button design="Transparent" icon="add" disabled={busy} onClick={neu}>Abschnitt</Button>}
               {d.pflege && d.eigen && <Button design="Transparent" icon="reset" disabled={busy} onClick={() => setZurueck(true)}>Zurücksetzen</Button>}
               {d.pflege && <Button design="Emphasized" icon="save" disabled={busy || !geaendert}
                 onClick={() => tun(() => api.put<{ text: string }>(T, { art, stelle_id: stelle, bausteine: liste }))}>Texte sichern</Button>}
             </>}>
      <div className="hh-dialog" style={{ width: '100%' }}>
        <Text className="portal-muted">
          Aus diesen Abschnitten entstehen Antrag und Verwendungsnachweis als PDF im Vereinslayout (und als Word-Datei). Anschrift, Datum, Kopf- und Fußzeile setzt das
          Portal selbst. Platzhalter wie {'{{projekt.bezeichnung}}'} ersetzt es durch die Daten des Projekts; Tabellen, Listen und die Freitexte des Projekts
          ({'{{text.anlass}}'} …) stehen allein in einer Zeile, {'{{unterschrift}}'} lässt Platz für die Unterschrift. Fehlt ein Wert, ist die Stelle im Schreiben gelb markiert.
        </Text>
        <div className="hh-leiste" style={{ paddingBottom: 0 }}>
          <label className="hh-feld" style={{ flex: '1 1 14rem' }}><span>Schreiben</span>
            <Select accessibleName="Schreiben" disabled={geaendert} onChange={(ev) => setArt((ev.detail.selectedOption as HTMLElement).dataset.k as Art)}>
              {(Object.keys(d.arten) as Art[]).map((k) => <Option key={k} data-k={k} selected={art === k}>{d.arten[k]}</Option>)}
            </Select></label>
          <label className="hh-feld" style={{ flex: '2 1 18rem' }}><span>gilt für</span>
            <Select accessibleName="gilt für" disabled={geaendert} onChange={(ev) => { const k = (ev.detail.selectedOption as HTMLElement).dataset.k; setStelle(k ? Number(k) : null); }}>
              <Option data-k="" selected={stelle === null}>alle Förderstellen</Option>
              {stellen.filter((s) => s.aktiv || s.id === stelle).map((s) => <Option key={s.id} data-k={s.id} selected={stelle === s.id}>nur {[s.name, s.abteilung].filter(Boolean).join(', ')}</Option>)}
            </Select></label>
        </div>
        {geaendert && <Text className="portal-muted">Es gibt ungesicherte Änderungen – zum Wechseln von Schreiben oder Förderstelle bitte zuerst sichern.</Text>}
        {stelle !== null && !d.eigen && <MessageStrip design="Information" hideCloseButton>Für diese Förderstelle gibt es keine eigenen Texte. Mit „Texte sichern“ entsteht ein abweichender Satz nur für sie.</MessageStrip>}
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        {d.unbekannt.length > 0 && <MessageStrip design="Critical" hideCloseButton>Platzhalter, die das Portal nicht kennt: {d.unbekannt.join(', ')}. Sie bleiben im Schreiben gelb markiert stehen.</MessageStrip>}
        {liste.map((b, i) => {
          const betreff = b.schluessel === d.betreff;
          return (
            <div key={b.schluessel} className="pj-foe-karte" style={{ opacity: b.aktiv ? 1 : 0.6 }}>
              <div className="hh-leiste" style={{ padding: 0, alignItems: 'flex-end' }}>
                <label className="hh-feld" style={{ flex: '2 1 16rem' }}><span>{betreff ? 'Betreff (Pflicht, ohne Überschrift)' : 'Überschrift (leer = ohne)'}</span>
                  {betreff ? <Text>steht über der Anrede</Text>
                    : <Input value={b.ueberschrift} maxlength={200} readonly={!d.pflege} accessibleName={`Überschrift Abschnitt ${i + 1}`} onInput={(ev) => setze(i, { ueberschrift: ev.target.value })} />}</label>
                {!betreff && <CheckBox text="neue Seite davor" checked={b.neue_seite} disabled={!d.pflege} onChange={(ev) => setze(i, { neue_seite: ev.target.checked })} />}
                {!betreff && <CheckBox text="im Schreiben" checked={b.aktiv} disabled={!d.pflege} onChange={(ev) => setze(i, { aktiv: ev.target.checked })} />}
                {d.pflege && <span style={{ whiteSpace: 'nowrap' }}>
                  <Button design="Transparent" icon="navigation-up-arrow" tooltip="Nach oben" disabled={i === 0} onClick={() => schieben(i, -1)} />
                  <Button design="Transparent" icon="navigation-down-arrow" tooltip="Nach unten" disabled={i === liste.length - 1} onClick={() => schieben(i, 1)} />
                  {!betreff && <Button design="Transparent" icon="delete" tooltip="Abschnitt löschen" onClick={() => setWeg(i)} />}
                </span>}
              </div>
              {d.pflege
                ? <FormatEditor label={betreff ? 'Betreff' : b.ueberschrift || `Abschnitt ${i + 1}`} rows={betreff ? 2 : 5} value={b.text} onChange={(t) => setze(i, { text: t })} />
                : <FormatText text={b.text} />}
            </div>
          );
        })}
      </div>
      <ConfirmDialog open={zurueck} title="Texte zurücksetzen" confirmText="Zurücksetzen" danger
                     text={stelle ? 'Die eigenen Texte dieser Förderstelle verwerfen? Danach gelten wieder die Texte für alle Förderstellen.' : 'Die eigenen Texte verwerfen und zur mitgelieferten Fassung zurückkehren?'}
                     onCancel={() => setZurueck(false)}
                     onConfirm={() => { setZurueck(false); tun(() => api.post<{ text: string }>(`${T}/zuruecksetzen`, { art, stelle_id: stelle })); }} />
      <ConfirmDialog open={weg !== null} title="Abschnitt löschen" confirmText="Löschen" danger
                     text={weg !== null && liste[weg] ? `Abschnitt „${liste[weg].ueberschrift || `Abschnitt ${weg + 1}`}“ löschen? Wirksam wird es mit „Texte sichern“.` : ''}
                     onCancel={() => setWeg(null)} onConfirm={() => { const w = weg; setWeg(null); setListe((l) => l.filter((_, k) => k !== w)); }} />
    </Section>
  );
}
