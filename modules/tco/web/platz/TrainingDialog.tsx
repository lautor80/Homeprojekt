import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Button, DatePicker, Dialog, Icon, Input, MessageStrip, MultiComboBox, MultiComboBoxItem, Option, SegmentedButton, SegmentedButtonItem, Select, StepInput, Switch, Text, Title, ToggleButton,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { heute as isoHeute } from '@core/datum';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { DIALOG_BREITE } from '@core/geraet';
import { SperrHinweis, useSperre } from '@core/sperre';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import { WT_KURZ } from './AboRaster';
import { ausgeben, BEZEICHNUNG, einzelTermine, MAX_EINZEL, min, plusTage, teilen, type BelegungsArt, type Einteilung, type Training, type TrainerWahl, type Wiederholung, type Zeitraum } from './training';

/**
 * Detaildialog eines Trainings bzw. einer festen Belegung (Wochenplan und Liste): gemeinsame Angaben oben, darunter beliebig viele
 * Zeiträume – jeder mit eigener Laufzeit, Wochentagen, Uhrzeit, Plätzen und eingeteilten Trainern. Unter jedem Zeitraum steht
 * gleich, welche Termine in den Ferien frei werden und wo sich etwas überschneidet (POST planer/pruefen, sichert nichts).
 *
 * Seit 26.12.2026 ist er auch der Teil „Training“ bzw. „Sperrzeit / Veranstaltung“ von „Feste Zeit anlegen“ (FesteZeitDialog): Dann
 * steht oben die Auswahl „Was ist es?“ (`kopf`), und die Abschnitte heißen wie bei der Serie (1 · Was ist es?, 2 · Wann und wo?).
 * Neu dazu: Wiederholung alle zwei Wochen oder monatlich (wird zu einzelnen Terminen) und „Freie Plätze suchen“.
 */
const PL = `${TCO}/platz/admin/planer`;
export const ARTEN: Record<BelegungsArt, string> = { TRAINING: 'Training', SCHNUPPER: 'Schnuppertraining', SPERRE: 'Sperrzeit', VERANSTALTUNG: 'Veranstaltung' };
const STATUS: Record<Training['status'], string> = { AKTIV: 'aktiv – Platz ist belegt', ENTWURF: 'Entwurf – nur im Wochenplan', INAKTIV: 'inaktiv' };
interface PruefZeitraum { termine: number; frei: { datum: string; grund: string; stunden: number }[]; konflikte: { datum: string; platz: string; von: string; bis: string; mit: string }[] }
interface Pruefung { bis: string; zeitraeume: PruefZeitraum[] }
interface Kombi { plaetze: number[]; namen: string[]; frei: number; vollstaendig: boolean; text: string }
interface Suche { index: number; anzahl: number; art: '' | 'HALLE' | 'FREI'; busy: boolean; ergebnis: { termine: number; kombinationen: Kombi[] } | null }
const WIEDERHOLUNG: Record<Wiederholung, string> = { W: 'jede Woche', '2W': 'alle zwei Wochen', M: 'monatlich (gleicher Wochentag im Monat)' };
/** einheitlicher Text des Ferienschalters – derselbe wie bei der Serie (Serienbuchung.tsx) */
export const FERIEN_LABEL = 'In den Ferien frei';
export const FERIEN_TEXT = 'Schulferien, Feiertage und freie Tage laut Trainingsplan: Der Platz bleibt frei, Mitglieder können normal buchen.';
/** Angaben, die beim Wechsel zwischen Training, Sperrzeit und Serie mitwandern (FesteZeitDialog) */
export interface GemeinsamerStand { ab: string; bis_datum: string; von: string; bis: string; wochentage: string; plaetze: number[] }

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

export function TrainingDialog({ start, plaetze, trainer, hinweis, kopf, arten, onStand, onClose, onFertig }: {
  start: Training; plaetze: { id: number; name: string; art?: 'HALLE' | 'FREI' }[]; trainer: TrainerWahl[];
  /** z. B. nach dem Ziehen im Wochenplan: was gerade geändert wurde */
  hinweis?: string | null;
  /** „Feste Zeit anlegen“: Auswahl „Was ist es?“ über den Feldern */
  kopf?: ReactNode;
  /** Arten zur Wahl (Kachel „Training“: Training und Schnuppertraining; „Sperrzeit / Veranstaltung“: diese beiden) – leer = alle */
  arten?: BelegungsArt[];
  onStand?: (g: GemeinsamerStand) => void;
  onClose: () => void; onFertig: () => void;
}) {
  const [t, setT] = useState<Training>(start);
  const [pruefung, setPruefung] = useState<Pruefung | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [weg, setWeg] = useState(false);
  const [suche, setSuche] = useState<Suche | null>(null);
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
  // „alle zwei Wochen“ und „monatlich“ gehen als einzelne Termine an den Server – die Vorschau fasst sie je Zeitraum wieder zusammen
  const aus = useMemo(() => ausgeben(t), [t]);
  const zuViele = t.zeitraeume.some((z) => z.wiederholung && z.wiederholung !== 'W' && einzelTermine(z, z.wiederholung).length > MAX_EINZEL) || aus.training.zeitraeume.length > 60;
  const ohneTermin = aus.training.zeitraeume.length === 0 || t.zeitraeume.some((_, i) => !aus.herkunft.includes(i));
  const anfrage = JSON.stringify({ ids: t.ids, bezeichnung: t.bezeichnung.trim() || '–', art: t.art, ferien_frei: t.ferien_frei, status: t.status, zeitraeume: aus.training.zeitraeume.map((z) => ({ ...z, trainer: [] })) });
  const herkunft = aus.herkunft.join(',');
  useEffect(() => {
    let alt = false;
    const w = setTimeout(() => {
      const quelle = herkunft ? herkunft.split(',').map(Number) : [];
      api.post<Pruefung>(`${PL}/pruefen`, JSON.parse(anfrage)).then((r) => {
        if (alt) return;
        const je: PruefZeitraum[] = [];
        r.zeitraeume.forEach((x, k) => {
          const i = quelle[k];
          je[i] = je[i] ? { termine: je[i].termine + x.termine, frei: [...je[i].frei, ...x.frei], konflikte: [...je[i].konflikte, ...x.konflikte] } : x;
        });
        setPruefung({ bis: r.bis, zeitraeume: je });
      }).catch(() => { if (!alt) setPruefung(null); });
    }, 400);
    return () => { alt = true; clearTimeout(w); };
  }, [anfrage, herkunft]);
  // Stand für den Wechsel der Art (Training ↔ Serie): der erste Zeitraum
  const z0 = t.zeitraeume[0];
  useEffect(() => {
    if (z0) onStand?.({ ab: z0.datum_von, bis_datum: z0.datum_bis, von: z0.zeit_von, bis: z0.zeit_bis, wochentage: z0.datum_von === z0.datum_bis ? '' : z0.wochentage, plaetze: z0.plaetze });
  }, [z0?.datum_von, z0?.datum_bis, z0?.zeit_von, z0?.zeit_bis, z0?.wochentage, z0?.plaetze.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  // die Kachel wechselt die Art (Training ↔ Sperrzeit / Veranstaltung): Art und Vorgaben nachziehen, Eingaben bleiben stehen
  const artWahl = arten?.length ? arten : (Object.keys(ARTEN) as BelegungsArt[]);
  useEffect(() => {
    if (!arten?.length || arten.includes(t.art)) return;
    const a = arten[0];
    setT((v) => ({ ...v, art: a, bezeichnung: Object.values(BEZEICHNUNG).includes(v.bezeichnung) || !v.bezeichnung ? BEZEICHNUNG[a] : v.bezeichnung, ferien_frei: a === 'TRAINING' || a === 'SCHNUPPER' }));
  }, [arten?.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  async function suchen(x: Suche) {
    const z = t.zeitraeume[x.index];
    setSuche({ ...x, busy: true, ergebnis: null }); setFehler(null);
    try {
      const r = await api.post<{ termine: number; kombinationen: Kombi[] }>(`${PL}/freie-plaetze`, {
        ids: t.ids, ferien_frei: t.ferien_frei, art: x.art || null, anzahl: x.anzahl,
        nur: z.datum_von !== z.datum_bis && z.wiederholung && z.wiederholung !== 'W' ? einzelTermine(z, z.wiederholung).slice(0, MAX_EINZEL) : null,
        zeitraum: { datum_von: z.datum_von, datum_bis: z.datum_bis, wochentage: z.wochentage || '1', zeit_von: z.zeit_von, zeit_bis: z.zeit_bis },
      });
      setSuche({ ...x, busy: false, ergebnis: r });
    } catch (e) { setFehler((e as Error).message); setSuche({ ...x, busy: false, ergebnis: null }); }
  }

  const offenerTrainer = t.zeitraeume.some((z) => z.trainer.some((x) => !x.adrnr));
  async function tun(fn: () => Promise<{ text: string }>) {
    setBusy(true); setFehler(null);
    try { const r = await fn(); toast(r.text, 6000); onFertig(); } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }

  return createPortal(
    <Dialog open headerText={t.ids.length ? `${ARTEN[t.art]} „${start.gruppe ? `${start.gruppe} · ` : ''}${start.bezeichnung}“` : 'Feste Zeit anlegen'} style={{ width: DIALOG_BREITE.XL }} onClose={onClose}
            footer={<FussLeiste startContent={t.ids.length ? <Button design="Negative" icon="delete" disabled={busy || !sperre.eigen} onClick={() => setWeg(true)}>Löschen</Button> : undefined}
                                endContent={<><Button design="Emphasized" disabled={busy || !sperre.eigen || !t.bezeichnung.trim() || offenerTrainer || zuViele || ohneTermin} onClick={() => tun(() => api.post(`${PL}/training`, aus.training))}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <SperrHinweis s={sperre} />
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {hinweis && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>{hinweis}</MessageStrip>}
      <Section title="1 · Was ist es?">
      {kopf}
      <FormGrid>
        <FieldBox label="Bezeichnung (im Kalender für alle sichtbar)" required><Input style={{ width: '100%' }} value={t.bezeichnung} maxlength={80} onInput={(e) => set({ bezeichnung: e.target.value })} /></FieldBox>
        <FieldBox label="Art">
          <Select style={{ width: '100%' }} onChange={(e) => {
            const a = (e.detail.selectedOption as HTMLElement).dataset.a as BelegungsArt;
            // Bezeichnung mitführen, solange sie noch die Vorgabe einer Art ist
            const vorgabe = [...Object.values(BEZEICHNUNG), ''];
            set({ art: a, bezeichnung: vorgabe.includes(t.bezeichnung) ? BEZEICHNUNG[a] : t.bezeichnung, ...(t.ids.length ? {} : { ferien_frei: a === 'TRAINING' || a === 'SCHNUPPER' }) });
          }}>
            {[...new Set([...artWahl, t.art])].map((a) => <Option key={a} data-a={a} selected={a === t.art}>{ARTEN[a]}</Option>)}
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
          <FieldBox label={FERIEN_LABEL} wide>
            <div className="portal-row">
              <Switch accessibleName={FERIEN_LABEL} checked={t.ferien_frei} onChange={(e) => set({ ferien_frei: e.target.checked })} />
              <Text className="portal-muted">{FERIEN_TEXT}</Text>
            </div>
          </FieldBox>
        )}
      </FormGrid>
      {t.art === 'TRAINING' && !/jugend/i.test(t.bezeichnung) && t.zeitraeume.some((z) => z.trainer.length) && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>Die Stundenprüfung der Abrechnung erkennt nur Trainings mit „Jugend…“ in der Bezeichnung.</MessageStrip>
      )}
      </Section>

      <Section title="2 · Wann und wo?">

      {t.zeitraeume.map((z, i) => {
        const p = pruefung?.zeitraeume[i] ?? null;
        const einmalig = z.datum_von === z.datum_bis;
        const einzeln = !einmalig && z.wiederholung && z.wiederholung !== 'W' ? einzelTermine(z, z.wiederholung) : null;
        const geteilt = z.datum_von <= heute && z.datum_bis > heute ? plusTage(heute, 1) : null;
        return (
          <section key={i} className="portal-tp__zeitraum" aria-label={`Zeitraum ${i + 1}`} style={i === 0 ? { marginTop: 0 } : undefined}>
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
              {!einmalig && (
                <FieldBox label="Wiederholung">
                  <Select accessibleName="Wiederholung" style={{ width: '100%' }} onChange={(e) => { setZ(i, { wiederholung: (e.detail.selectedOption as HTMLElement).dataset.w as Wiederholung }); if (suche?.index === i) setSuche({ ...suche, ergebnis: null }); }}>
                    {(Object.keys(WIEDERHOLUNG) as Wiederholung[]).map((w) => <Option key={w} data-w={w} selected={(z.wiederholung ?? 'W') === w}>{WIEDERHOLUNG[w]}</Option>)}
                  </Select>
                </FieldBox>
              )}
              <FieldBox label="Plätze (leer = alle)">
                <MultiComboBox style={{ width: '100%' }} placeholder="alle Plätze" onSelectionChange={(e) => setZ(i, { plaetze: e.detail.items.map((x) => Number((x as HTMLElement).dataset.id)) })}>
                  {plaetze.map((x) => <MultiComboBoxItem key={x.id} data-id={x.id} text={x.name} selected={z.plaetze.includes(x.id)} />)}
                </MultiComboBox>
              </FieldBox>
            </FormGrid>
            {einzeln && (
              <MessageStrip design={einzeln.length > MAX_EINZEL || !einzeln.length ? 'Negative' : 'Information'} hideCloseButton>
                {!einzeln.length ? 'Im Zeitraum liegt kein Termin.'
                  : einzeln.length > MAX_EINZEL ? `Das wären ${einzeln.length} einzelne Termine – höchstens ${MAX_EINZEL}. Bitte den Zeitraum verkürzen.`
                  : `Wird als ${einzeln.length} ${einzeln.length === 1 ? 'einzelner Termin' : 'einzelne Termine'} angelegt: ${einzeln.slice(0, 8).map(kurz).join(', ')}${einzeln.length > 8 ? ` und ${einzeln.length - 8} weitere` : ''}. Jeder Termin lässt sich danach einzeln ändern.`}
              </MessageStrip>
            )}
            {plaetze.length > 1 && (suche?.index === i ? (
              <div className="portal-tp__suche" role="group" aria-label="Freie Plätze suchen">
                <div className="portal-row">
                  <FieldBox label="Anzahl Plätze"><StepInput accessibleName="Anzahl Plätze" value={suche.anzahl} min={1} max={plaetze.length} onChange={(e) => setSuche({ ...suche, anzahl: Number(e.target.value), ergebnis: null })} /></FieldBox>
                  <FieldBox label="Platzart">
                    <SegmentedButton accessibleName="Platzart" onSelectionChange={(e) => setSuche({ ...suche, art: (e.detail.selectedItems[0] as HTMLElement).dataset.k as Suche['art'], ergebnis: null })}>
                      <SegmentedButtonItem data-k="" selected={suche.art === ''}>Alle</SegmentedButtonItem>
                      <SegmentedButtonItem data-k="HALLE" selected={suche.art === 'HALLE'}>Halle</SegmentedButtonItem>
                      <SegmentedButtonItem data-k="FREI" selected={suche.art === 'FREI'}>Freiplätze</SegmentedButtonItem>
                    </SegmentedButton>
                  </FieldBox>
                  <Button design="Emphasized" icon="search" disabled={suche.busy || !z.wochentage} onClick={() => suchen(suche)}>Suchen</Button>
                  <Button design="Transparent" onClick={() => setSuche(null)}>Schließen</Button>
                </div>
                {suche.ergebnis && (
                  <>
                    <Text className="portal-muted">{suche.ergebnis.termine} {suche.ergebnis.termine === 1 ? 'Termin' : 'Termine'} ab heute geprüft. Ein Klick übernimmt die Plätze in den Zeitraum.</Text>
                    <div className="portal-sb__kombis" style={{ marginTop: 0 }}>
                      {suche.ergebnis.kombinationen.map((k, n) => {
                        const aktiv = k.plaetze.length === z.plaetze.length && k.plaetze.every((id) => z.plaetze.includes(id));
                        return (
                          <button key={n} type="button" aria-pressed={aktiv} className={`portal-sb__kombi${aktiv ? ' portal-sb__kombi--aktiv' : ''}${k.vollstaendig ? '' : ' portal-sb__kombi--teil'}`} onClick={() => setZ(i, { plaetze: k.plaetze })}>
                            <Icon name={k.vollstaendig ? 'accept' : 'alert'} />
                            <span><b>{k.namen.join(', ')}</b><br /><small>{k.text}</small></span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <Button design="Transparent" icon="search" style={{ alignSelf: 'flex-start' }} tooltip="Du brauchst eine Anzahl Plätze, aber keine bestimmten (z. B. Medenspiel auf drei Freiplätzen): zeigt, welche im Zeitraum frei sind"
                      onClick={() => setSuche({ index: i, anzahl: Math.max(1, z.plaetze.length), art: '', busy: false, ergebnis: null })}>Freie Plätze suchen</Button>
            ))}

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
                <Text><b>3 · Prüfung:</b> {p.termine} {p.termine === 1 ? 'Termin' : 'Termine'} von heute bis {dat(z.datum_bis < pruefung!.bis ? z.datum_bis : pruefung!.bis)}.</Text>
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
      </Section>
      <ConfirmDialog open={weg} danger title="Training löschen" confirmText="Löschen"
                     text={`„${start.bezeichnung}“${start.ids.length > 1 ? ` mit allen ${start.ids.length} Zeiträumen` : ''} löschen? Die Zeiten werden wieder buchbar, auch rückwirkend verschwindet das Training aus Statistik und Stundenprüfung. Soll es nur enden, setze stattdessen das Bis-Datum.`}
                     onCancel={() => setWeg(false)} onConfirm={() => { setWeg(false); tun(() => api.post(`${PL}/training/loeschen`, { ids: start.ids })); }} />
    </Dialog>,
    document.body,
  );
}
