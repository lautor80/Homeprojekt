import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, CheckBox, Dialog, MessageStrip, Option, SegmentedButton, SegmentedButtonItem, Select, Text } from '@ui5/webcomponents-react';
import './platz.css';
import { api } from '@core/api';
import { useKlein, DIALOG_BREITE } from '@core/geraet';
import { useCan } from '@core/session';
import { FussLeiste } from '@core/components/DialogFuss';
import { Section } from '@core/components/Section';
import { TCO, dat } from '../util';
import { WT_KURZ, WT_LANG } from './AboRaster';
import { WeiterrollenDialog } from './WeiterrollenDialog';
import { AboTermineDialog } from './AboTermine';
import { TrainingDialog } from './TrainingDialog';
import type { FesteZeitVorgabe } from './FesteZeitDialog';
import { min, spuren, trainingAus, uhr, verschieben, type Belegungszeile, type Training, type TrainerWahl } from './training';

/**
 * Trainingsplaner (Platzverwaltung → Feste Zeiten → Wochenplan, 25.12.2026): Training, Serien der Mannschaften und
 * Mitglieder-Abos einer Saison in einem Wochenbild. Block anklicken = Detaildialog (Zeiträume, Trainer, Ferien); mit der Maus
 * ziehen = verschieben, unteren Rand ziehen = verlängern – danach öffnet sich der Dialog, gesichert wird erst dort.
 * Neues entsteht über „Feste Zeit anlegen“ (Kopf der App bzw. Doppelklick auf eine freie Zeit): `onNeu` öffnet den Dialog,
 * `onKontext` meldet Saison und Plätze nach oben, damit der Knopf im Kopf sie vorbelegt.
 */
const PL = `${TCO}/platz/admin/planer`;
type Aktion = (fn: () => Promise<unknown>, nachher?: () => unknown) => Promise<boolean>;
interface Block extends Belegungszeile { termine: number; frei: { datum: string; grund: string; stunden: number }[]; konflikte: { datum: string; platz: string; von: string; bis: string; mit: string }[] }
interface Serie { bid: string; kunde: string; platz: string; wochentag: number; von: string; bis: string; erster: string; letzter: string; termine: number; serie: boolean }
interface AltAbo { bid: string; kunde: string; wochentag: number; von: string; bis: string; letzter: string; termine: number; ohneTraining: number }
interface Saison { key: string; name: string; von: string; bis: string }
interface Plan {
  heute: string; saison: Saison; saisonen: Saison[]; art: 'HALLE' | 'FREI'; plaetze: { id: number; name: string; zeit_von: string; zeit_bis: string }[]; allePlaetze: { id: number; name: string }[];
  kennzahlen: { woche: number; ferien: number; ferienMoeglich: number }; trainer: TrainerWahl[]; bloecke: Block[]; serien: Serie[]; altabos: AltAbo[]; ferienFehlen: boolean;
}
/** Kachel im Raster: Training (ziehbar) oder Serie/Abo aus dem Buchungskalender */
interface Kachel { schluessel: string; tag: number; von: number; bis: number; block?: Block; serie?: Serie }
interface Zug { schluessel: string; vonTag: number; tag: number; von: number; bis: number; art: 'schieben' | 'dehnen'; startY: number; startX: number; startVon: number; startBis: number; bewegt: boolean }

const RASTER = 15;
/** Höhe einer Stunde (rem) – muss zu .portal-tp__spalte passen (Hintergrundlinien) */
const STUNDE = 2.75;
const zahl = (n: number) => n.toLocaleString('de-DE');
const tage = [1, 2, 3, 4, 5, 6, 7];

export function Trainingsplaner({ aktion, neu, onNeu, onKontext }: {
  aktion: Aktion;
  /** zählt hoch, wenn über „Feste Zeit anlegen“ etwas gesichert wurde – dann neu laden */
  neu: number; onNeu: (v: FesteZeitVorgabe) => void; onKontext: (v: FesteZeitVorgabe | null) => void;
}) {
  const [p, setP] = useState<Plan | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [art, setArt] = useState<'HALLE' | 'FREI'>('HALLE');
  const [saison, setSaison] = useState<string | null>(null);
  const [trainer, setTrainer] = useState('');
  const [form, setForm] = useState<{ t: Training; hinweis?: string } | null>(null);
  const [ferien, setFerien] = useState(false);
  const [rollen, setRollen] = useState(false);
  const [abo, setAbo] = useState<string | null>(null);
  const [zug, setZug] = useState<Zug | null>(null);
  const [tag, setTag] = useState(() => ((new Date().getDay() + 6) % 7) + 1);
  const raster = useRef<HTMLDivElement>(null);
  /** nach dem Ziehen folgt noch ein Klick – der öffnet nichts. Der Klick selbst sagt nicht überall, ob er vom Finger kommt (iPhone) */
  const gezogen = useRef(false);
  const klein = useKlein();
  const darfTermine = useCan()('tco.platz:abotermine');
  const laden = () => api.get<Plan>(`${PL}?art=${art}${saison ? `&saison=${saison}` : ''}`).then((x) => { setP(x); setFehler(null); }).catch((e) => setFehler((e as Error).message));
  useEffect(() => { laden(); }, [art, saison, neu]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Vorbelegung für „Feste Zeit anlegen“: Saison, Plätze der gewählten Platzart; künftige Saison = Entwurf */
  const vorgabe = (x: Plan, wochentag?: number, von?: number): FesteZeitVorgabe => ({
    was: 'TRAINING', ab: x.saison.von > x.heute ? x.saison.von : x.heute, bis_datum: x.saison.bis, wochentage: wochentag ? String(wochentag) : undefined,
    von: von !== undefined ? uhr(von) : undefined, bis: von !== undefined ? uhr(Math.min(von + 60, 1440)) : undefined,
    plaetze: x.plaetze.length === 1 ? [x.plaetze[0].id] : [], status: x.saison.von > x.heute ? 'ENTWURF' : 'AKTIV',
  });
  useEffect(() => { onKontext(p ? vorgabe(p) : null); return () => onKontext(null); }, [p]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!p) return fehler ? <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip> : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;

  const s = p.saison;
  const name = (a: string) => p.trainer.find((t) => t.adrnr === a)?.name ?? a;
  const beginn = Math.floor(Math.min(...p.plaetze.map((x) => min(x.zeit_von)), 8 * 60) / 60) * 60;
  const schluss = Math.ceil(Math.max(...p.plaetze.map((x) => min(x.zeit_bis)), 21 * 60) / 60) * 60;
  const platzText = (ids: number[]) => (p.plaetze.length < 2 ? '' : ids.length ? p.plaetze.filter((x) => ids.includes(x.id)).map((x) => x.name.replace(/^Platz /, 'P')).join(', ') : 'alle Plätze');
  const kacheln: Kachel[] = [
    ...p.bloecke.filter((b) => !trainer || b.trainer.some((t) => t.adrnr === trainer))
      .flatMap((b) => [...b.wochentage].map((w) => ({ schluessel: `b${b.id}-${w}`, tag: Number(w), von: min(b.zeit_von), bis: min(b.zeit_bis) || 1440, block: b }))),
    ...(trainer ? [] : p.serien.map((x, i) => ({ schluessel: `s${i}`, tag: x.wochentag, von: min(x.von), bis: min(x.bis), serie: x }))),
  ];
  const entwuerfe = p.bloecke.filter((b) => b.entwurf).length;
  const konflikte = p.bloecke.filter((b) => b.konflikte.length).length;
  const ohneFreigabe = p.bloecke.filter((b) => b.aktiv && !b.ferien_frei && b.frei.length && (b.art === 'TRAINING' || b.art === 'SCHNUPPER'));

  const oeffnen = (b: Block) => setForm({ t: trainingAus(b, p.bloecke) });
  const anlegen = (wochentag: number, von: number) => onNeu(vorgabe(p, wochentag, von));

  // ---- Ziehen mit der Maus (am Touchgerät rollt die Seite; dort ändert der Dialog die Zeiten)
  const pxJeMinute = () => (raster.current?.querySelector('.portal-tp__spalte')?.getBoundingClientRect().height ?? 1) / (schluss - beginn);
  const runter = (k: Kachel, artZug: Zug['art']) => (e: PointerEvent<HTMLElement>) => {
    gezogen.current = false;
    if (e.pointerType === 'touch' || e.button !== 0 || !k.block) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setZug({ schluessel: k.schluessel, vonTag: k.tag, tag: k.tag, von: k.von, bis: k.bis, art: artZug, startX: e.clientX, startY: e.clientY, startVon: k.von, startBis: k.bis, bewegt: false });
  };
  const bewegen = (e: PointerEvent<HTMLElement>) => {
    if (!zug) return;
    const bewegt = zug.bewegt || Math.abs(e.clientY - zug.startY) > 5 || Math.abs(e.clientX - zug.startX) > 5;
    if (!bewegt) return;
    gezogen.current = true;
    const delta = Math.round((e.clientY - zug.startY) / pxJeMinute() / RASTER) * RASTER;
    if (zug.art === 'dehnen') { setZug({ ...zug, bewegt, bis: Math.min(schluss, Math.max(zug.startVon + RASTER, zug.startBis + delta)) }); return; }
    const dauer = zug.startBis - zug.startVon;
    const von = Math.min(schluss - dauer, Math.max(beginn, zug.startVon + delta));
    const spalte = [...(raster.current?.querySelectorAll<HTMLElement>('.portal-tp__spalte') ?? [])].find((x) => { const r = x.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right; });
    setZug({ ...zug, bewegt, von, bis: von + dauer, tag: spalte ? Number(spalte.dataset.tag) : zug.tag });
  };
  const hoch = (b: Block) => () => {
    const z = zug;
    setZug(null);
    if (!z?.bewegt || (z.tag === z.vonTag && z.von === z.startVon && z.bis === z.startBis)) return;
    const t = trainingAus(b, p.bloecke);
    const n = verschieben(t, t.zeitraeume.findIndex((x) => x.id === b.id), { vonTag: z.vonTag, tag: z.tag, zeit_von: uhr(z.von), zeit_bis: uhr(z.bis) }, p.heute);
    setForm({ t: n, hinweis: `Neu: ${WT_LANG[z.tag]} ${uhr(z.von)}–${uhr(z.bis)} Uhr (bisher ${WT_LANG[z.vonTag]} ${uhr(z.startVon)}–${uhr(z.startBis)} Uhr).${b.datum_von <= p.heute ? ' Das Training läuft schon, darum gilt die Änderung ab morgen in einem eigenen Zeitraum.' : ''} Gesichert wird erst mit „Sichern“.` });
  };

  const kachel = (k: Kachel & { spur: number; spuren: number }): ReactNode => {
    const z = zug?.bewegt && zug.schluessel === k.schluessel && zug.tag === k.tag ? zug : null;
    const von = z?.von ?? k.von, bis = z?.bis ?? k.bis;
    const stil = {
      top: `${((von - beginn) / 60) * STUNDE}rem`, height: `calc(${((bis - von) / 60) * STUNDE}rem - 3px)`,
      left: z ? 0 : `${(k.spur / k.spuren) * 100}%`, width: `calc(${z ? 100 : 100 / k.spuren}% - 2px)`,
    };
    if (k.serie) {
      const x = k.serie;
      const text = `${x.kunde}, ${WT_LANG[x.wochentag]} ${x.von}–${x.bis} Uhr, ${x.platz}, ${x.termine} Termine vom ${dat(x.erster)} bis ${dat(x.letzter)}`;
      return (
        <button key={k.schluessel} type="button" className={`portal-tp__block portal-tp__block--${x.serie ? 'serie' : 'abo'}`} style={stil} title={text} aria-label={`${x.serie ? 'Serie' : 'Abo'} ${text}`}
                disabled={!darfTermine} onClick={() => setAbo(x.bid)}>
          <b>{x.kunde}</b><span>{x.serie ? 'Serie' : 'Abo'}{p.plaetze.length > 1 ? ` · ${x.platz.replace(/^Platz /, 'P')}` : ''}</span>
        </button>
      );
    }
    const b = k.block!;
    const wer = [...new Set(b.trainer.map((t) => name(t.adrnr)))];
    const teil = b.datum_von > s.von || b.datum_bis < s.bis;
    const text = [`${b.gruppe ? `${b.gruppe}, ` : ''}${b.bezeichnung}, ${WT_LANG[k.tag]} ${uhr(k.von)}–${uhr(k.bis)} Uhr`, wer.length ? `Trainer: ${wer.join(', ')}` : 'kein Trainer eingeteilt', `${dat(b.datum_von)} bis ${dat(b.datum_bis)}`,
      b.ferien_frei ? 'in den Ferien frei' : 'auch in den Ferien belegt', ...(b.konflikte.length ? [`${b.konflikte.length} Überschneidung(en), z. B. ${dat(b.konflikte[0].datum)} ${b.konflikte[0].mit}`] : [])].join('\n');
    const klasse = b.konflikte.length ? 'konflikt' : b.entwurf ? 'entwurf' : b.art === 'TRAINING' || b.art === 'SCHNUPPER' ? 'training' : 'sperre';
    return (
      <button key={k.schluessel} type="button" className={`portal-tp__block portal-tp__block--${klasse}${z ? ' portal-tp__block--zug' : ''}`} style={stil} title={z ? undefined : text} aria-label={text}
              onPointerDown={runter(k, 'schieben')} onPointerMove={bewegen} onPointerUp={hoch(b)} onPointerCancel={() => setZug(null)}
              onClick={() => { if (gezogen.current) gezogen.current = false; else oeffnen(b); }}>
        <b>{b.konflikte.length ? '⚠ ' : ''}{b.gruppe || b.bezeichnung}</b>
        <span>{z ? `${uhr(von)}–${uhr(bis)}` : wer.length ? wer.join(', ') : 'ohne Trainer'}</span>
        {(platzText(b.plaetze) || teil || b.entwurf) && <span>{[b.entwurf ? 'Entwurf' : '', platzText(b.plaetze), teil ? `${dat(b.datum_von).slice(0, 6)}–${dat(b.datum_bis).slice(0, 6)}` : ''].filter(Boolean).join(' · ')}</span>}
        <i className="portal-tp__griff" onPointerDown={runter(k, 'dehnen')} />
      </button>
    );
  };
  const spalte = (t: number) => {
    const liste = spuren(kacheln.filter((k) => k.tag === t));
    // beim Ziehen über Tage bleibt der Block in seiner Spalte eingehängt (sonst verliert er den Zeiger) – gezeigt wird das Ziel als Rahmen
    const ziel = zug?.bewegt && zug.tag === t && zug.vonTag !== t ? zug : null;
    return (
      <div key={t} data-tag={t} className={`portal-tp__spalte${ziel ? ' portal-tp__spalte--ziel' : ''}`} style={{ height: `${((schluss - beginn) / 60) * STUNDE}rem` }}
           onDoubleClick={(e) => { if (e.target === e.currentTarget) anlegen(t, beginn + Math.floor(e.nativeEvent.offsetY / pxJeMinute() / 30) * 30); }}>
        {liste.map(kachel)}
        {ziel && <div className="portal-tp__ziel" style={{ top: `${((ziel.von - beginn) / 60) * STUNDE}rem`, height: `${((ziel.bis - ziel.von) / 60) * STUNDE}rem` }}>{uhr(ziel.von)}–{uhr(ziel.bis)}</div>}
      </div>
    );
  };
  const achse = (
    <div className="portal-tp__achse" style={{ height: `${((schluss - beginn) / 60) * STUNDE}rem` }}>
      {Array.from({ length: (schluss - beginn) / 60 }, (_, i) => <span key={i} style={{ top: `${i * STUNDE}rem` }}>{uhr(beginn + i * 60)}</span>)}
    </div>
  );

  return (
    <>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      {(ohneFreigabe.length > 0 || p.altabos.length > 0) && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          {ohneFreigabe.length > 0 && <>{ohneFreigabe.length} {ohneFreigabe.length === 1 ? 'Training belegt' : 'Trainings belegen'} den Platz auch an trainingsfreien Tagen. </>}
          {p.altabos.length > 0 && <>{p.altabos.length} {p.altabos.length === 1 ? 'altes Abo' : 'alte Abos'} „Jugendtraining“ {p.altabos.length === 1 ? 'belegt' : 'belegen'} die Halle zusätzlich, auch in den Ferien. </>}
          <Button design="Transparent" onClick={() => setFerien(true)}>Ferienfreigabe einrichten …</Button>
        </MessageStrip>
      )}
      {p.ferienFehlen && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>Für {s.name} sind noch keine Schulferien geladen – bis dahin wird in den Ferien nichts frei. Laden: Jugend → Trainingsplan erstellen.</MessageStrip>}
      <Section title={`Wochenplan ${s.name}`} flush actions={<>
        <Button icon="forward" tooltip="Trainings und Serien in die gleiche Saison des nächsten Jahres übernehmen" onClick={() => setRollen(true)}>Ins Folgejahr weiterrollen</Button>
        {entwuerfe > 0 && <Button design="Emphasized" icon="accept" onClick={() => aktion(() => api.post(`${PL}/veroeffentlichen`, { saison: s.key, art }), laden)}>Entwürfe veröffentlichen ({entwuerfe})</Button>}
      </>}>
        <div className="portal-abo__kopfzeile">
          <Select accessibleName="Saison" style={{ width: '11rem' }} onChange={(e) => setSaison((e.detail.selectedOption as HTMLElement).dataset.k!)}>
            {p.saisonen.map((x) => <Option key={x.key} data-k={x.key} selected={x.key === s.key}>{x.name}</Option>)}
          </Select>
          <SegmentedButton accessibleName="Plätze" onSelectionChange={(e) => setArt((e.detail.selectedItems[0] as HTMLElement).dataset.k as 'HALLE' | 'FREI')}>
            <SegmentedButtonItem data-k="HALLE" selected={art === 'HALLE'}>Halle</SegmentedButtonItem>
            <SegmentedButtonItem data-k="FREI" selected={art === 'FREI'}>Freiplätze</SegmentedButtonItem>
          </SegmentedButton>
          <Select accessibleName="Trainer" style={{ width: '13rem' }} onChange={(e) => setTrainer((e.detail.selectedOption as HTMLElement).dataset.k ?? '')}>
            <Option data-k="" selected={!trainer}>Alle Trainer</Option>
            {p.trainer.map((x) => <Option key={x.adrnr} data-k={x.adrnr} selected={x.adrnr === trainer}>{x.name}</Option>)}
          </Select>
          <Text className="portal-muted">{dat(s.von)} bis {dat(s.bis)}</Text>
        </div>
        <div className="portal-abo__kpis">
          <div className="portal-abo__kpi"><b>{zahl(p.kennzahlen.woche)} Std.</b>Training in der Woche</div>
          <div className="portal-abo__kpi"><b>{zahl(p.kennzahlen.ferien)} Std.</b>in den Ferien frei bis {dat(s.bis).slice(0, 6)}</div>
          <div className="portal-abo__kpi"><b>{p.serien.filter((x) => x.serie).length}</b>Serien</div>
          <div className="portal-abo__kpi"><b>{konflikte}</b>{konflikte === 1 ? 'Zeit' : 'Zeiten'} mit Überschneidung</div>
        </div>
        <div className="portal-abo__legende">
          <span><i className="portal-tp__block--training" />Training</span><span><i className="portal-tp__block--entwurf" />Entwurf</span><span><i className="portal-tp__block--serie" />Serie (Mannschaft, Verein)</span>
          <span><i className="portal-tp__block--abo" />Mitglieder-Abo</span><span><i className="portal-tp__block--sperre" />Sperrzeit, Veranstaltung</span><span><i className="portal-tp__block--konflikt" />Überschneidung</span>
        </div>
        {klein ? (
          <div style={{ padding: '0.5rem 0.75rem 0.75rem' }}>
            <SegmentedButton accessibleName="Wochentag" className="portal-abo__tagwahl" onSelectionChange={(e) => setTag(Number((e.detail.selectedItems[0] as HTMLElement).dataset.tag))}>
              {tage.map((t) => <SegmentedButtonItem key={t} data-tag={t} selected={t === tag} tooltip={WT_LANG[t]}>{WT_KURZ[t]}</SegmentedButtonItem>)}
            </SegmentedButton>
            <div className="portal-tp__raster portal-tp__raster--tag" ref={raster}>{achse}{spalte(tag)}</div>
          </div>
        ) : (
          <div className="portal-tp__rollen">
            <div className="portal-tp__raster" ref={raster}>
              <div />{tage.map((t) => <div key={t} className="portal-abo__kopf">{WT_KURZ[t]}</div>)}
              {achse}{tage.map(spalte)}
            </div>
          </div>
        )}
        <Text className="portal-muted portal-small" style={{ display: 'block', padding: '0 0.75rem 0.75rem' }}>
          Klick öffnet Zeiträume und Trainer.{klein ? '' : ' Mit der Maus ziehen verschiebt, am unteren Rand ziehen verlängert; Doppelklick auf eine freie Zeit öffnet dort „Feste Zeit anlegen“.'} Neues legst du über „Feste Zeit anlegen“ oben an. Einzelne Tage (z. B. Veranstaltungen) stehen in der Liste und in der Belegung.
        </Text>
      </Section>
      {form && <TrainingDialog start={form.t} hinweis={form.hinweis} plaetze={p.allePlaetze} trainer={p.trainer} onClose={() => setForm(null)} onFertig={() => { setForm(null); laden(); }} />}
      {ferien && <FerienfreigabeDialog trainings={ohneFreigabe} altabos={p.altabos} moeglich={p.kennzahlen.ferienMoeglich} bis={s.bis} onClose={() => setFerien(false)}
                                       onSichern={async (e) => { if (await aktion(() => api.post(`${PL}/ferienfreigabe`, e), laden)) setFerien(false); }} />}
      {rollen && <WeiterrollenDialog art={art} saison={s} saisonen={p.saisonen} leer={!p.bloecke.length && !p.serien.some((x) => x.serie)} onClose={() => setRollen(false)}
                                     onFertig={(ziel) => { setRollen(false); if (ziel === s.key) laden(); else setSaison(ziel); }} />}
      {abo && <AboTermineDialog bid={abo} onClose={() => setAbo(null)} onGeaendert={() => laden()} />}
    </>
  );
}

/** Bestehende Trainings in den Ferien freigeben und die doppelten alten Abos beenden – mit Vorschau, was passiert */
function FerienfreigabeDialog({ trainings, altabos, moeglich, bis, onClose, onSichern }: {
  trainings: Block[]; altabos: AltAbo[]; moeglich: number; bis: string; onClose: () => void; onSichern: (e: { belegungen: number[]; abos: string[] }) => Promise<void>;
}) {
  const [bel, setBel] = useState<number[]>(trainings.map((b) => b.id));
  const [abos, setAbos] = useState<string[]>(altabos.filter((a) => !a.ohneTraining).map((a) => a.bid));
  const [busy, setBusy] = useState(false);
  const um = <T,>(l: T[], x: T, an: boolean) => (an ? [...l, x] : l.filter((y) => y !== x));
  return createPortal(
    <Dialog open headerText="Ferienfreigabe einrichten" style={{ width: DIALOG_BREITE.L }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy || (!bel.length && !abos.length)} onClick={async () => { setBusy(true); await onSichern({ belegungen: bel, abos }); setBusy(false); }}>Übernehmen</Button>
              <Button onClick={onClose}>Abbrechen</Button></>} />}>
      <Text>An trainingsfreien Tagen laut Trainingsplan (Schulferien, Feiertage, freie Samstage) können Mitglieder die Trainingszeiten danach normal buchen. Bis {dat(bis)} sind das bis zu {zahl(moeglich)} Stunden.</Text>
      {trainings.length > 0 && (
        <section className="portal-tp__zeitraum">
          <b>1 · In den Ferien freigeben</b>
          {trainings.map((b) => <CheckBox key={b.id} checked={bel.includes(b.id)} onChange={(e) => setBel(um(bel, b.id, e.target.checked))}
                                          text={`${b.gruppe || b.bezeichnung}, ${[...b.wochentage].map((w) => WT_KURZ[Number(w)]).join(', ')} ${b.zeit_von}–${b.zeit_bis} (${b.frei.length} ${b.frei.length === 1 ? 'Tag' : 'Tage'} frei)`} />)}
        </section>
      )}
      {altabos.length > 0 && (
        <section className="portal-tp__zeitraum">
          <b>{trainings.length ? '2 · ' : ''}Doppelte alte Abos ab heute beenden</b>
          <Text className="portal-muted">Diese Abos stammen aus der Zeit vor „Training &amp; Sperrzeiten“ und belegen dieselben Stunden noch einmal. Solange sie bestehen, bleibt der Platz auch in den Ferien belegt. Vergangene Termine bleiben erhalten; es geht keine Nachricht hinaus.</Text>
          {altabos.map((a) => (
            <div key={a.bid}>
              <CheckBox checked={abos.includes(a.bid)} onChange={(e) => setAbos(um(abos, a.bid, e.target.checked))} text={`${WT_KURZ[a.wochentag]} ${a.von}–${a.bis}, ${a.termine} Termine bis ${dat(a.letzter)} (Abo ${a.bid})`} />
              {a.ohneTraining > 0 && <MessageStrip design="Critical" hideCloseButton>An {a.ohneTraining} {a.ohneTraining === 1 ? 'Termin' : 'Terminen'} steht dafür kein Training im Plan – diese Zeit würde ganz frei. Lege zuerst das Training an oder beende das Abo bewusst.</MessageStrip>}
            </div>
          ))}
        </section>
      )}
    </Dialog>,
    document.body,
  );
}
