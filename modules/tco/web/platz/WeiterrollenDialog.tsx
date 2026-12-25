import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, CheckBox, Dialog, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox } from '@core/components/FormFields';
import { TCO, dat } from '../util';
import { WT_KURZ } from './AboRaster';

/**
 * Ins Folgejahr weiterrollen: Trainings (als Entwürfe) und Serien der Mannschaften bzw. des Vereins (gleich gebucht) in die
 * gleiche Saison ein Jahr später – mit Vorschau der freien und belegten Termine. Mitglieder-Abos laufen über die Abo-Saison.
 */
const PL = `${TCO}/platz/admin/planer/weiterrollen`;
interface Saison { key: string; name: string; von: string; bis: string }
interface TrainingZeile { schluessel: string; name: string; zeiten: { wochentage: string; zeit_von: string; zeit_bis: string }[] }
interface SerieZeile {
  bid: string; kunde: string; platz: string; wochentag: number; von: string; bis: string; grund: string | null;
  ab: string | null; letzter: string | null; termine: number; belegt: { datum: string; grund: string }[];
}
interface Vorschau { von: Saison; nach: Saison; trainings: TrainingZeile[]; laufen: (TrainingZeile & { bis: string; luecke: boolean })[]; serien: SerieZeile[]; darfSerien: boolean }

const jahr = (key: string, n: number) => `${key[0]}${Number(key.slice(1)) + n}`;
const zeiten = (t: TrainingZeile) => t.zeiten.map((z) => `${[...z.wochentage].map((w) => WT_KURZ[Number(w)]).join(', ')} ${z.zeit_von}–${z.zeit_bis}`).join(' und ');
const um = (l: string[], x: string, an: boolean) => (an ? [...l, x] : l.filter((y) => y !== x));

export function WeiterrollenDialog({ art, saison, saisonen, leer, onClose, onFertig }: {
  art: 'HALLE' | 'FREI'; saison: Saison; saisonen: Saison[];
  /** in der gezeigten Saison steht noch nichts: dann ist sie das Ziel, nicht die Vorlage */
  leer: boolean; onClose: () => void; onFertig: (ziel: string) => void;
}) {
  // wählbar: gezeigte Saison → nächstes Jahr und voriges Jahr → gezeigte Saison
  const folge = saisonen.find((s) => s.key === jahr(saison.key, 1));
  const [ziel, setZiel] = useState(folge && !leer ? folge.key : saison.key);
  const [ohneFerien, setOhneFerien] = useState(false);
  const [v, setV] = useState<Vorschau | null>(null);
  const [trainings, setTrainings] = useState<string[]>([]);
  const [serien, setSerien] = useState<string[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alt = false;
    setV(null); setFehler(null);
    api.get<Vorschau>(`${PL}?saison=${ziel}&art=${art}&ferien_auslassen=${ohneFerien ? 1 : 0}`).then((r) => {
      if (alt) return;
      setV(r); setTrainings(r.trainings.map((t) => t.schluessel)); setSerien(r.serien.filter((s) => !s.grund).map((s) => s.bid));
    }).catch((e) => { if (!alt) setFehler((e as Error).message); });
    return () => { alt = true; };
  }, [ziel, art, ohneFerien]);
  const sichern = async () => {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(PL, { saison: ziel, art, trainings, serien, ferien_auslassen: ohneFerien });
      toast(r.text, 8000); onFertig(ziel);
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  };
  const vorname = (key: string) => { const s = saisonen.find((x) => x.key === key); const j = Number(key.slice(1)); return s?.name ?? (key[0] === 'W' ? `Winter ${j}/${String(j + 1).slice(2)}` : `Sommer ${j}`); };
  const luecken = v?.laufen.filter((l) => l.luecke) ?? [];

  return createPortal(
    <Dialog open headerText="Ins Folgejahr weiterrollen" style={{ width: DIALOG_BREITE.L }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy || !v || (!trainings.length && !serien.length)} onClick={sichern}>Übernehmen{trainings.length + serien.length ? ` (${trainings.length + serien.length})` : ''}</Button>
              <Button onClick={onClose}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <FieldBox label="Saison">
        <Select accessibleName="Saisonwechsel" style={{ width: '100%' }} onChange={(e) => setZiel((e.detail.selectedOption as HTMLElement).dataset.k!)}>
          {[...(folge ? [folge.key] : []), saison.key].map((k) => <Option key={k} data-k={k} selected={k === ziel}>{`${vorname(jahr(k, -1))} → ${vorname(k)}`}</Option>)}
        </Select>
      </FieldBox>
      {!v && !fehler && <BusyIndicator active style={{ display: 'block', padding: '1.5rem 0' }} />}
      {v && (
        <>
          <section className="portal-tp__zeitraum">
            <b>Trainings als Entwurf für {v.nach.name}</b>
            <Text className="portal-muted">Gleiche Tage, Zeiten, Plätze und Trainer, {dat(v.nach.von)} bis {dat(v.nach.bis)}. Belegt sind die Plätze erst, wenn du die Entwürfe veröffentlichst.</Text>
            {v.trainings.map((t) => <CheckBox key={t.schluessel} wrappingType="Normal" checked={trainings.includes(t.schluessel)} onChange={(e) => setTrainings(um(trainings, t.schluessel, e.target.checked))} text={`${t.name}, ${zeiten(t)}`} />)}
            {!v.trainings.length && <Text>Kein Training zu übernehmen.</Text>}
            {v.laufen.length > 0 && (
              <MessageStrip design={luecken.length ? 'Critical' : 'Information'} hideCloseButton>
                {v.laufen.length} {v.laufen.length === 1 ? 'Trainingszeit läuft' : 'Trainingszeiten laufen'} ohnehin weiter und {v.laufen.length === 1 ? 'fehlt' : 'fehlen'} darum hier.
                {luecken.length > 0 && <> Vor dem Saisonende ({dat(v.nach.bis)}) {luecken.length === 1 ? 'endet' : 'enden'}: {luecken.slice(0, 6).map((l) => `${l.name} ${zeiten(l)} am ${dat(l.bis)}`).join('; ')}{luecken.length > 6 ? ' …' : ''}. Das Bis-Datum änderst du im Training.</>}
              </MessageStrip>
            )}
          </section>
          <section className="portal-tp__zeitraum">
            <b>Serien von Mannschaften und Verein</b>
            {v.darfSerien ? (
              <>
                <Text className="portal-muted">Gleicher Wochentag, Platz und gleiche Uhrzeit. Serien werden sofort gebucht, belegte Termine bleiben aus. Mitglieder-Abos gehen über die Abo-Saison weiter.</Text>
                <CheckBox text="Ferien und Feiertage auslassen – der Platz bleibt frei" checked={ohneFerien} onChange={(e) => setOhneFerien(e.target.checked)} />
                {v.serien.map((s) => (
                  <div key={s.bid}>
                    <CheckBox wrappingType="Normal" disabled={!!s.grund} checked={serien.includes(s.bid)} onChange={(e) => setSerien(um(serien, s.bid, e.target.checked))}
                              text={`${s.kunde}, ${WT_KURZ[s.wochentag]} ${s.von}–${s.bis}, ${s.platz}: ${s.grund ?? `${s.termine} ${s.termine === 1 ? 'Termin' : 'Termine'} vom ${dat(s.ab!)} bis ${dat(s.letzter!)}`}`} />
                    {!s.grund && s.belegt.length > 0 && (
                      <MessageStrip design="Critical" hideCloseButton>Bleibt aus: {s.belegt.slice(0, 5).map((b) => `${dat(b.datum)} ${b.grund}`).join('; ')}{s.belegt.length > 5 ? ` und ${s.belegt.length - 5} weitere` : ''}</MessageStrip>
                    )}
                  </div>
                ))}
                {!v.serien.length && <Text>In {v.von.name} gibt es keine Serien.</Text>}
              </>
            ) : <Text>Für Serien brauchst du das Recht „Serie buchen“.</Text>}
          </section>
        </>
      )}
    </Dialog>,
    document.body,
  );
}
