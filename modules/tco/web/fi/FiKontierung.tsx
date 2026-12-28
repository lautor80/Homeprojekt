import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, Dialog, Input, Label, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem, Text, Title } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { SperrHinweis, useSperre } from '@core/sperre';
import { dat, eur } from '../util';
import { gebuehrText, gebuehrZuHoch } from '../../server/fi/sumup-gebuehr';
import { BelegVorschau } from './FiDialoge';
import { PositionFelder } from './PositionFelder';
import { restVon, zuSenden, type KontierungZeile } from './kontierung';
import { F, betragText, type Konto } from './typen';
import './neu/neu.css';

interface Kontierung {
  internenr: string; datum: string; text: string; belnr: string; konto: string; konto_name: string; eingang: boolean; betrag: number; rest: number;
  positionen: { konto: string; posnr: number; betrag: number; text: string; fest: string | null }[];
  gesperrt: string | null; stand: string; belege: number[]; konten: Konto[];
}

/**
 * Kontierung einer gebuchten Buchung ändern (Torsten, 27.12.2026): dieselben Positionszeilen wie bei der manuellen Buchung, daneben
 * die Belege. Die Bankseite steht fest; gespeichert wird erst bei Rest 0 und mit Grund. Der Server prüft Soll = Haben noch einmal.
 */
export function KontierungDialog({ internenr, onClose, onDone }: { internenr: string | null; onClose: () => void; onDone: (text: string) => void }) {
  const sperre = useSperre('FIBELEG', internenr, !!internenr, { bezeichnung: `FI-Buchung ${internenr ?? ''}` });
  const [d, setD] = useState<Kontierung | null>(null);
  const [pos, setPos] = useState<KontierungZeile[]>([]);
  const [grund, setGrund] = useState('');
  const [dok, setDok] = useState<number | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setD(null); setPos([]); setGrund(''); setDok(null); setFehler(null);
    if (!internenr) return;
    let weg = false;
    api.get<Kontierung>(`${F}/kontierung/${internenr}`).then((r) => {
      if (weg) return;
      setD(r); setDok(r.belege[0] ?? null);
      setPos(r.positionen.filter((p) => !p.fest).map((p) => ({ zeile: { konto: p.konto, posnr: p.posnr }, gkonto: p.konto, eingabe: betragText(p.betrag), text: p.text })));
    }).catch((e) => { if (!weg) setFehler((e as Error).message); });
    return () => { weg = true; };
  }, [internenr]);

  const fest = d?.positionen.filter((p) => p.fest) ?? [];
  const rest = d ? restVon(d.betrag, fest, pos) : 0;
  const gebuehr = d?.eingang ? gebuehrZuHoch(d.betrag, d.text, [...fest, ...zuSenden(pos)]) : null;
  const luecke = pos.some((p) => !p.gkonto || !p.eingabe.trim());
  const darf = !!d && !d.gesperrt && sperre.eigen;
  const upd = (i: number, x: Partial<KontierungZeile>) => setPos((l) => l.map((p, j) => (j === i ? { ...p, ...x } : p)));
  const ok = darf && rest === 0 && !luecke && pos.length + fest.length > 0 && !!grund.trim();

  async function sichern() {
    if (!d || !ok || busy) return;
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${F}/kontierung`, { internenr: d.internenr, stand: d.stand, grund: grund.trim(), positionen: zuSenden(pos) });
      onDone(r.text); onClose();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  return createPortal(
    <Dialog open={!!internenr} headerText={`Kontierung ändern – Buchung ${internenr ?? ''}`} onClose={onClose} resizable style={{ width: DIALOG_BREITE.XXL, height: '90vh' }}
            footer={<FussLeiste startContent={d && !d.gesperrt ? (
              <ObjectStatus state={rest === 0 ? 'Positive' : 'Negative'} showDefaultIcon>
                {rest === 0 ? 'Soll = Haben' : rest > 0 ? `${eur(rest)} offen` : `${eur(-rest)} zu viel verteilt`}
              </ObjectStatus>) : undefined} endContent={<>
              <Button design="Emphasized" disabled={!ok} loading={busy} onClick={sichern}>Speichern</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{fehler}</MessageStrip>}
      <SperrHinweis s={sperre} />
      {!d ? !fehler && <BusyIndicator active /> : (
        <div className="portal-teilung" style={{ display: 'flex', gap: '1rem' }}>
          <div className="fi-n" style={{ flex: '1 1 50%' }}>
            <div className="fi-n__kopf">
              <div><Title level="H5" wrappingType="Normal">{d.text}</Title><span className="fi-n__leise">{dat(d.datum)} · {d.konto} {d.konto_name}{d.belnr ? ` · ext. ${d.belnr}` : ''}</span></div>
              <span className={`fi-n__betrag fi-n__betrag--gross fi-n__betrag--${d.eingang ? 'ein' : 'aus'}`}>{d.eingang ? '+' : '−'}{eur(d.betrag)}</span>
            </div>
            {d.gesperrt ? <MessageStrip design="Critical" hideCloseButton>Die Kontierung lässt sich hier nicht ändern. {d.gesperrt}</MessageStrip> : <>
              <Text className="fi-n__leise">Verteile den Betrag auf die Gegenkonten. Ein Minus steht vor Beträgen, die gegen die Buchung laufen, z. B. einer Gebühr. Betrag, Datum und Belegnummer auf dem Geldkonto bleiben.</Text>
              {fest.map((p) => (
                <div key={`${p.konto}|${p.posnr}`} className="fi-n__feld">
                  <div className="fi-n__angabe-teil"><span>{p.konto} {d.konten.find((k) => k.konto === p.konto)?.name ?? ''}</span><span className="fi-n__zahlen">{eur(p.betrag)}</span></div>
                  <span className="fi-n__leise fi-n__klein">{p.text} · fest wegen {p.fest}</span>
                </div>
              ))}
              {pos.map((p, i) => (
                <div key={i} className="fi-n__feld">
                  <Label>{`Position ${i + 1}`}</Label>
                  <PositionFelder nr={i + 1} konten={d.konten} wert={p} mehrere onChange={({ gkonto, eingabe, text }) => upd(i, { ...(gkonto !== undefined && { gkonto }), ...(eingabe !== undefined && { eingabe }), ...(text !== undefined && { text }) })}
                                  onEntfernen={() => setPos((l) => l.filter((_, j) => j !== i))} />
                </div>
              ))}
              {gebuehr && <MessageStrip design="Critical" hideCloseButton>{gebuehrText(gebuehr)}</MessageStrip>}
              <div className="fi-n__knoepfe">
                <Button design="Transparent" icon="add" disabled={!darf}
                        onClick={() => setPos((l) => [...l, { zeile: null, gkonto: '', eingabe: rest ? betragText(rest) : '', text: '' }])}>{rest > 0 ? `Weitere Position über ${eur(rest)}` : 'Weitere Position'}</Button>
              </div>
              <div className="fi-n__feld">
                <Label required for="fi-kontierung-grund">Grund</Label>
                <Input id="fi-kontierung-grund" value={grund} maxlength={200} placeholder="z. B. zwei Belege fehlten in der Kontierung" style={{ width: '100%' }} onInput={(e) => setGrund(e.target.value)} />
                <span className="fi-n__leise fi-n__klein">Der Grund steht danach als Notiz an der Buchung, alte und neue Werte in der Änderungshistorie.</span>
              </div>
            </>}
          </div>
          <div className="fi-n" style={{ flex: '1 1 50%', minWidth: 0 }}>
            {d.belege.length > 1 && (
              <SegmentedButton accessibleName="Vorschau" onSelectionChange={(e) => setDok(Number((e.detail.selectedItems[0] as HTMLElement).dataset.key))}>
                {d.belege.map((id) => <SegmentedButtonItem key={id} data-key={id} selected={id === dok}>{`Beleg ${id}`}</SegmentedButtonItem>)}
              </SegmentedButton>
            )}
            <BelegVorschau id={dok} hoehe="calc(90vh - 11rem)" />
          </div>
        </div>
      )}
    </Dialog>, document.body);
}
