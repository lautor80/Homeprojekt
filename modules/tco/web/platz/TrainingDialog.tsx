import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Button, DatePicker, Dialog, Input, MessageStrip, MultiComboBox, MultiComboBoxItem, Option, Select, Switch, Text, Title, ToggleButton,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { heute as isoHeute } from '@core/datum';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { DIALOG_BREITE } from '@core/geraet';
import { SperrHinweis, useSperre } from '@core/sperre';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import { WT_KURZ } from './AboRaster';
import { min, plusTage, teilen, type BelegungsArt, type Einteilung, type Training, type TrainerWahl, type Zeitraum } from './training';

/**
 * Detaildialog eines Trainings bzw. einer festen Belegung (Wochenplan und Liste): gemeinsame Angaben oben, darunter beliebig viele
 * Zeiträume – jeder mit eigener Laufzeit, Wochentagen, Uhrzeit, Plätzen und eingeteilten Trainern. Unter jedem Zeitraum steht
 * gleich, welche Termine in den Ferien frei werden und wo sich etwas überschneidet (POST planer/pruefen, sichert nichts).
 */
const PL = `${TCO}/platz/admin/planer`;
export const ARTEN: Record<BelegungsArt, string> = { TRAINING: 'Training', SCHNUPPER: 'Schnuppertraining', SPERRE: 'Sperrzeit', VERANSTALTUNG: 'Veranstaltung' };
const STATUS: Record<Training['status'], string> = { AKTIV: 'aktiv – Platz ist belegt', ENTWURF: 'Entwurf – nur im Wochenplan', INAKTIV: 'inaktiv' };
interface Pruefung { bis: string; zeitraeume: { termine: number; frei: { datum: string; grund: string; stunden: number }[]; konflikte: { datum: string; platz: string; von: string; bis: string; mit: string }[] }[] }

const zeiten = (() => { const o: string[] = []; for (let m = 0; m <= 1440; m += 15) o.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); return o; })();
const kurz = (iso: string) => dat(iso).slice(0, 6);
const zahl = (n: number) => n.toLocaleString('de-DE');

function ZeitWahl({ wert, von, bis, leer, name, onWahl }: { wert: string | null; von: string; bis: string; leer?: string; name: string; onWahl: (z: string | null) => void }) {
  return (
    <Select accessibleName={name} style={{ width: '100%' }} onChange={(e) => onWahl((e.detail.selectedOption as HTMLElement).dataset.z || null)}>
      {leer !== undefined && <Option data-z="" selected={!wert}>{leer}</Option>}
      {zeiten.filter((z) => (z >= von && z <= bis) || z === wert).map((z) => <Option key={z} data-z={z} selected={z === wert}>{z}</Option>)}
    </Select>
  );
}
const Datum = ({ wert, name, leer, onWahl }: { wert: string | null; name: string; leer?: string; onWahl: (d: string | null) => void }) => (
  <DatePicker accessibleName={name} style={{ width: '100%' }} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={wert ?? ''} placeholder={leer}
              onChange={(e) => { if (e.detail.value ? e.detail.valid : leer !== undefined) onWahl(e.detail.value || null); }} />
);

export function TrainingDialog({ start, plaetze, trainer, hinweis, onClose, onFertig }: {
  start: Training; plaetze: { id: number; name: string }[]; trainer: TrainerWahl[];
  /** z. B. nach dem Ziehen im Wochenplan: was gerade geändert wurde */
  hinweis?: string | null;
  onClose: () => void; onFertig: () => void;
}) {
  const [t, setT] = useState<Training>(start);
  const [pruefung, setPruefung] = useState<Pruefung | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [weg, setWeg] = useState(false);
  const sperre = useSperre('PLATZBELEGUNG', start.ids.length ? String(Math.min(...start.ids)) : null, true, { bezeichnung: start.bezeichnung });
  const heute = isoHeute();
  const set = (x: Partial<Training>) => setT((v) => ({ ...v, ...x }));
  const setZ = (i: number, x: Partial<Zeitraum>) => setT((v) => ({ ...v, zeitraeume: v.zeitraeume.map((z, k) => (k === i ? { ...z, ...x } : z)) }));
  const setTr = (i: number, n: number, x: Partial<Einteilung>) => setZ(i, { trainer: t.zeitraeume[i].trainer.map((y, k) => (k === n ? { ...y, ...x } : y)) });
  const serie = t.zeitraeume.some((z) => z.datum_von !== z.datum_bis);
  // Personen, die keine Trainer mehr sind, bleiben sichtbar
  const wahl = useMemo(() => {
    const bekannt = new Set(trainer.map((x) => x.adrnr));
    const fehlt = [...new Set(start.zeitraeume.flatMap((z) => z.trainer.map((x) => x.adrnr)))].filter((a) => !bekannt.has(a));
    return [...trainer.map((x) => ({ key: x.adrnr, text: x.name })), ...fehlt.map((a) => ({ key: a, text: `${a} (kein Trainer mehr)` }))];
  }, [trainer, start]);

  // Vorschau kurz nach der letzten Änderung – unvollständige Eingaben (z. B. Trainer noch leer) blockieren sie nicht
  const anfrage = JSON.stringify({ ids: t.ids, bezeichnung: t.bezeichnung.trim() || '–', art: t.art, ferien_frei: t.ferien_frei, status: t.status, zeitraeume: t.zeitraeume.map((z) => ({ ...z, trainer: [] })) });
  useEffect(() => {
    let alt = false;
    const w = setTimeout(() => {
      api.post<Pruefung>(`${PL}/pruefen`, JSON.parse(anfrage)).then((r) => { if (!alt) setPruefung(r); }).catch(() => { if (!alt) setPruefung(null); });
    }, 400);
    return () => { alt = true; clearTimeout(w); };
  }, [anfrage]);

  const offenerTrainer = t.zeitraeume.some((z) => z.trainer.some((x) => !x.adrnr));
  async function tun(fn: () => Promise<{ text: string }>) {
    setBusy(true); setFehler(null);
    try { const r = await fn(); toast(r.text, 6000); onFertig(); } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }

  return createPortal(
    <Dialog open headerText={t.ids.length ? `${ARTEN[t.art]} „${start.gruppe ? `${start.gruppe} · ` : ''}${start.bezeichnung}“` : 'Neue feste Belegung'} style={{ width: DIALOG_BREITE.XL }} onClose={onClose}
            footer={<FussLeiste startContent={t.ids.length ? <Button design="Negative" icon="delete" disabled={busy || !sperre.eigen} onClick={() => setWeg(true)}>Löschen</Button> : undefined}
                                endContent={<><Button design="Emphasized" disabled={busy || !sperre.eigen || !t.bezeichnung.trim() || offenerTrainer} onClick={() => tun(() => api.post(`${PL}/training`, t))}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <SperrHinweis s={sperre} />
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {hinweis && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>{hinweis}</MessageStrip>}
      <FormGrid>
        <FieldBox label="Bezeichnung (im Kalender für alle sichtbar)" required><Input style={{ width: '100%' }} value={t.bezeichnung} maxlength={80} onInput={(e) => set({ bezeichnung: e.target.value })} /></FieldBox>
        <FieldBox label="Art">
          <Select style={{ width: '100%' }} onChange={(e) => {
            const a = (e.detail.selectedOption as HTMLElement).dataset.a as BelegungsArt;
            // Bezeichnung mitführen, solange sie noch die Vorgabe einer Art ist
            const vorgabe = ['Jugendtraining', 'Schnuppertraining', 'Sperrzeit', 'Veranstaltung', ''];
            set({ art: a, bezeichnung: vorgabe.includes(t.bezeichnung) ? (a === 'TRAINING' ? 'Jugendtraining' : ARTEN[a]) : t.bezeichnung, ...(t.ids.length ? {} : { ferien_frei: a === 'TRAINING' || a === 'SCHNUPPER' }) });
          }}>
            {(Object.keys(ARTEN) as BelegungsArt[]).map((a) => <Option key={a} data-a={a} selected={a === t.art}>{ARTEN[a]}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Gruppe (nur für die Verwaltung)"><Input style={{ width: '100%' }} value={t.gruppe ?? ''} maxlength={80} placeholder="z. B. U12" onInput={(e) => set({ gruppe: e.target.value || null })} /></FieldBox>
        <FieldBox label="Status">
          <Select style={{ width: '100%' }} onChange={(e) => set({ status: (e.detail.selectedOption as HTMLElement).dataset.s as Training['status'] })}>
            {(Object.keys(STATUS) as Training['status'][]).map((s) => <Option key={s} data-s={s} selected={s === t.status}>{STATUS[s]}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Hinweis im Kalender (optional, für alle sichtbar)" wide>
          <Input style={{ width: '100%' }} value={t.hinweis ?? ''} maxlength={300} onInput={(e) => set({ hinweis: e.target.value || null })} />
        </FieldBox>
        {serie && (
          <FieldBox label="In den Ferien Platz freigeben" wide>
            <div className="portal-row">
              <Switch accessibleName="In den Ferien Platz freigeben" checked={t.ferien_frei} onChange={(e) => set({ ferien_frei: e.target.checked })} />
              <Text className="portal-muted">Schulferien, Feiertage und freie Tage laut Trainingsplan: Mitglieder können dann normal buchen.</Text>
            </div>
          </FieldBox>
        )}
      </FormGrid>
      {t.art === 'TRAINING' && !/jugend/i.test(t.bezeichnung) && t.zeitraeume.some((z) => z.trainer.length) && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>Die Stundenprüfung der Abrechnung erkennt nur Trainings mit „Jugend…“ in der Bezeichnung.</MessageStrip>
      )}

      {t.zeitraeume.map((z, i) => {
        const p = pruefung?.zeitraeume.length === t.zeitraeume.length ? pruefung.zeitraeume[i] : null;
        const einmalig = z.datum_von === z.datum_bis;
        const geteilt = z.datum_von <= heute && z.datum_bis > heute ? plusTage(heute, 1) : null;
        return (
          <section key={i} className="portal-tp__zeitraum" aria-label={`Zeitraum ${i + 1}`}>
            <div className="portal-row" style={{ justifyContent: 'space-between' }}>
              <Title level="H5">{t.zeitraeume.length > 1 ? `Zeitraum ${i + 1}` : 'Zeitraum'}</Title>
              <div className="portal-row">
                {geteilt && <Button design="Transparent" icon="split" tooltip="Bisherige Zeiten bis heute behalten und ab morgen einen neuen Zeitraum mit denselben Angaben anlegen"
                                    onClick={() => set({ zeitraeume: [...t.zeitraeume.slice(0, i), ...teilen(z, geteilt), ...t.zeitraeume.slice(i + 1)] })}>Ab morgen ändern</Button>}
                {t.zeitraeume.length > 1 && <Button design="Transparent" icon="delete" tooltip={`Zeitraum ${i + 1} entfernen`} onClick={() => set({ zeitraeume: t.zeitraeume.filter((_, k) => k !== i) })} />}
              </div>
            </div>
            <FormGrid>
              <FieldBox label="Von (Datum)" required><Datum name="Von" wert={z.datum_von} onWahl={(d) => d && setZ(i, { datum_von: d, datum_bis: z.datum_bis < d ? d : z.datum_bis })} /></FieldBox>
              <FieldBox label="Bis (Datum)" required><Datum name="Bis" wert={z.datum_bis} onWahl={(d) => d && setZ(i, { datum_bis: d })} /></FieldBox>
              <FieldBox label="Uhrzeit von" required><ZeitWahl name="Uhrzeit von" wert={z.zeit_von} von="00:00" bis="23:45" onWahl={(x) => x && setZ(i, { zeit_von: x })} /></FieldBox>
              <FieldBox label="Uhrzeit bis" required><ZeitWahl name="Uhrzeit bis" wert={z.zeit_bis} von="00:15" bis="24:00" onWahl={(x) => x && setZ(i, { zeit_bis: x })} /></FieldBox>
              {!einmalig && (
                <FieldBox label="Wochentage" required>
                  <div className="portal-row">
                    {[1, 2, 3, 4, 5, 6, 7].map((w) => {
                      const k = String(w), an = z.wochentage.includes(k);
                      return <ToggleButton key={k} pressed={an} onClick={() => setZ(i, { wochentage: an ? z.wochentage.replace(k, '') : [...z.wochentage, k].sort().join('') })}>{WT_KURZ[w]}</ToggleButton>;
                    })}
                  </div>
                </FieldBox>
              )}
              <FieldBox label="Plätze (leer = alle)">
                <MultiComboBox style={{ width: '100%' }} placeholder="alle Plätze" onSelectionChange={(e) => setZ(i, { plaetze: e.detail.items.map((x) => Number((x as HTMLElement).dataset.id)) })}>
                  {plaetze.map((x) => <MultiComboBoxItem key={x.id} data-id={x.id} text={x.name} selected={z.plaetze.includes(x.id)} />)}
                </MultiComboBox>
              </FieldBox>
            </FormGrid>

            {(t.art === 'TRAINING' || t.art === 'SCHNUPPER' || z.trainer.length > 0) && (
              <div className="portal-tp__trainer">
                {z.trainer.map((x, n) => (
                  <div key={n} className="portal-tp__trainerzeile">
                    <FieldBox label="Trainer" required><AuswahlBox style={{ width: '100%' }} wert={x.adrnr} placeholder="Trainer wählen" eintraege={wahl} leerErlaubt={false} onWaehle={(k) => setTr(i, n, { adrnr: k ?? '' })} /></FieldBox>
                    {!einmalig && <FieldBox label="ab Datum"><Datum name="Trainer ab Datum" wert={x.datum_von} leer="von Beginn an" onWahl={(d) => setTr(i, n, { datum_von: d })} /></FieldBox>}
                    {!einmalig && <FieldBox label="bis Datum"><Datum name="Trainer bis Datum" wert={x.datum_bis} leer="bis zum Ende" onWahl={(d) => setTr(i, n, { datum_bis: d })} /></FieldBox>}
                    <FieldBox label="von Uhr"><ZeitWahl name="Trainer von Uhr" wert={x.zeit_von} von={z.zeit_von} bis={z.zeit_bis} leer="ganze Zeit" onWahl={(v) => setTr(i, n, v ? { zeit_von: v, zeit_bis: x.zeit_bis && min(x.zeit_bis) > min(v) ? x.zeit_bis : z.zeit_bis } : { zeit_von: null, zeit_bis: null })} /></FieldBox>
                    <FieldBox label="bis Uhr"><ZeitWahl name="Trainer bis Uhr" wert={x.zeit_bis} von={z.zeit_von} bis={z.zeit_bis} leer="ganze Zeit" onWahl={(v) => setTr(i, n, v ? { zeit_bis: v, zeit_von: x.zeit_von && min(x.zeit_von) < min(v) ? x.zeit_von : z.zeit_von } : { zeit_von: null, zeit_bis: null })} /></FieldBox>
                    <Button design="Transparent" icon="delete" tooltip="Trainer entfernen" onClick={() => setZ(i, { trainer: z.trainer.filter((_, k) => k !== n) })} />
                  </div>
                ))}
                <Button design="Transparent" icon="add-employee" onClick={() => setZ(i, { trainer: [...z.trainer, { adrnr: '', datum_von: null, datum_bis: null, zeit_von: null, zeit_bis: null }] })}>Trainer hinzufügen</Button>
              </div>
            )}

            {p && (
              <div className="portal-tp__vorschau" aria-live="polite">
                <Text>{p.termine} {p.termine === 1 ? 'Termin' : 'Termine'} von heute bis {dat(z.datum_bis < pruefung!.bis ? z.datum_bis : pruefung!.bis)}.</Text>
                {p.frei.length > 0 && (
                  <MessageStrip design={t.ferien_frei ? 'Positive' : 'Information'} hideCloseButton>
                    {t.ferien_frei ? 'Platz ist frei' : 'Belegt, obwohl laut Trainingsplan kein Training ist'}: {p.frei.slice(0, 8).map((f) => `${kurz(f.datum)} (${f.grund})`).join(', ')}{p.frei.length > 8 ? ` und ${p.frei.length - 8} weitere` : ''}
                    {' '}– zusammen {zahl(p.frei.reduce((s, f) => s + f.stunden, 0))} Std.
                  </MessageStrip>
                )}
                {p.konflikte.length > 0 && (
                  <MessageStrip design="Critical" hideCloseButton>
                    {p.konflikte.length} {p.konflikte.length === 1 ? 'Überschneidung' : 'Überschneidungen'}: {p.konflikte.slice(0, 5).map((k) => `${dat(k.datum)} ${k.von}–${k.bis} ${k.mit} (${k.platz})`).join('; ')}{p.konflikte.length > 5 ? ' …' : ''}.
                    Sichern geht trotzdem – bestehende Buchungen bleiben und müssen einzeln verlegt oder storniert werden.
                  </MessageStrip>
                )}
              </div>
            )}
          </section>
        );
      })}
      <Button icon="add" style={{ marginTop: '0.75rem' }} onClick={() => {
        const l = t.zeitraeume[t.zeitraeume.length - 1];
        set({ zeitraeume: [...t.zeitraeume, { ...l, id: null, trainer: l.trainer.map((x) => ({ ...x })) }] });
      }}>Weiterer Zeitraum</Button>
      <ConfirmDialog open={weg} danger title="Training löschen" confirmText="Löschen"
                     text={`„${start.bezeichnung}“${start.ids.length > 1 ? ` mit allen ${start.ids.length} Zeiträumen` : ''} löschen? Die Zeiten werden wieder buchbar, auch rückwirkend verschwindet das Training aus Statistik und Stundenprüfung. Soll es nur enden, setze stattdessen das Bis-Datum.`}
                     onCancel={() => setWeg(false)} onConfirm={() => { setWeg(false); tun(() => api.post(`${PL}/training/loeschen`, { ids: start.ids })); }} />
    </Dialog>,
    document.body,
  );
}
