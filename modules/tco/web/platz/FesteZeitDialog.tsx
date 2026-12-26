import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, Dialog, Icon, MessageStrip, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { Section } from '@core/components/Section';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { TCO } from '../util';
import './platz.css';
import { SerienbuchungDialog, type SerienVorgabe } from './Serienbuchung';
import { TrainingDialog, type GemeinsamerStand } from './TrainingDialog';
import { neuesTraining, type BelegungsArt, type Training, type TrainerWahl } from './training';

/**
 * „Feste Zeit anlegen“ (26.12.2026): ein Einstieg für alles, was einen Platz wiederkehrend oder fest belegt – vorher zwei Dialoge
 * („Serie buchen“ im Kopf und „Training hinzufügen“ im Wochenplan) mit eigenen Begriffen.
 *
 *   1 · Was ist es?   Training · Sperrzeit / Veranstaltung · Mannschaft · Mitglied
 *   2 · Wann und wo?  Zeitraum, Wochentage, Wiederholung, Uhrzeit, Plätze (feste oder „freie suchen“), Ferien
 *   3 · Prüfung       Termine, Überschneidungen bzw. freie Plätze
 *
 * Die Daten bleiben getrennt, nur die Oberfläche ist eine:
 * - Training und Sperrzeit / Veranstaltung sind feste Belegungen (tco.platzbelegungen): Sie haben Vorrang, Überschneidungen sind ein Hinweis.
 * - Mannschaft und Mitglied sind Serien (tco.bookings): Gebucht wird nur, was frei ist; das Mitglied bekommt eine Rechnung.
 * - „Verein (ohne Rechnung)“ als Serie gibt es nicht mehr: Vereinseigenes ist eine Sperrzeit bzw. Veranstaltung. Wer n Plätze braucht,
 *   aber keine bestimmten (Medenspiel), nutzt dort „Freie Plätze suchen“.
 */
export type Was = 'TRAINING' | 'SPERRE' | 'MANNSCHAFT' | 'MITGLIED';
export interface FesteZeitVorgabe extends SerienVorgabe {
  /** vorgewählte Kachel; ohne Angabe ergibt sie sich aus der Vorbelegung oder der Dialog fragt zuerst */
  was?: Was;
  /** neue Trainings einer künftigen Saison beginnen als Entwurf (Wochenplan) */
  status?: Training['status'];
}
interface Stamm { heute: string; saison: { bis: string }; plaetze: { id: number; name: string; art: 'HALLE' | 'FREI' }[]; trainer: TrainerWahl[] }

const KACHELN: { was: Was; icon: string; titel: string; text: string; serie: boolean }[] = [
  { was: 'TRAINING', icon: 'physical-activity', titel: 'Training', text: 'Jugend- oder Schnuppertraining mit Trainern, in den Ferien frei', serie: false },
  { was: 'SPERRE', icon: 'private', titel: 'Sperrzeit / Veranstaltung', text: 'Platzpflege, Turnier, Medenspiel, Vereinstermin – ohne Rechnung', serie: false },
  { was: 'MANNSCHAFT', icon: 'group', titel: 'Mannschaft', text: 'Serie für eine Mannschaft oder Gruppe – ohne Rechnung', serie: true },
  { was: 'MITGLIED', icon: 'person-placeholder', titel: 'Mitglied', text: 'Abo oder Serie für ein Mitglied – mit Rechnung', serie: true },
];
const ARTEN: Record<'TRAINING' | 'SPERRE', BelegungsArt[]> = { TRAINING: ['TRAINING', 'SCHNUPPER'], SPERRE: ['VERANSTALTUNG', 'SPERRE'] };
const isoWt = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

export function FesteZeitDialog({ vorgabe, darfSerie, onClose, onFertig }: {
  vorgabe: FesteZeitVorgabe;
  /** Recht „Serie buchen“: ohne es fehlen die Kacheln Mannschaft und Mitglied */
  darfSerie: boolean;
  onClose: () => void;
  /** nach dem Sichern bzw. Buchen – die Meldung ist schon gezeigt */
  onFertig: () => void;
}) {
  const [stamm, setStamm] = useState<Stamm | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [was, setWas] = useState<Was | null>(() => vorgabe.was
    ?? (vorgabe.gruppe_id ? 'MANNSCHAFT' : vorgabe.adrnr || vorgabe.kunde ? 'MITGLIED' : vorgabe.intern ? 'SPERRE' : null));
  /** Bezeichnung aus einer vereinsinternen Vorbelegung (z. B. Abo „Vorabreservierung Halle“ verlängern) */
  const [bezeichnung, setBezeichnung] = useState<string | null>(vorgabe.intern ?? null);
  /** was im gerade offenen Teil eingegeben ist – wandert beim Wechsel der Kachel mit */
  const stand = useRef<GemeinsamerStand | null>(null);
  const [wechsel, setWechsel] = useState(0);
  useEffect(() => { api.get<Stamm>(`${TCO}/platz/admin/planer/stamm`).then(setStamm).catch((e) => setFehler((e as Error).message)); }, []);

  const kacheln = KACHELN.filter((k) => darfSerie || !k.serie);
  const waehlen = (w: Was) => { if (w !== was) { setWas(w); setWechsel((n) => n + 1); } };
  const kopf = (
    <div className="portal-fz__wahl" role="group" aria-label="Was ist es?">
      {kacheln.map((k) => (
        <button key={k.was} type="button" aria-pressed={was === k.was} className={`portal-fz__kachel${was === k.was ? ' portal-fz__kachel--aktiv' : ''}`} onClick={() => waehlen(k.was)}>
          <Icon name={k.icon} />
          <span><b>{k.titel}</b><small>{k.text}</small></span>
        </button>
      ))}
    </div>
  );

  // Vorbelegung des gewählten Teils: Absprung (vorgabe) und, nach einem Wechsel der Kachel, die bisherigen Eingaben
  const serienVorgabe = useMemo((): SerienVorgabe => {
    const g = stand.current;
    return g ? { ...vorgabe, ab: g.ab, bis_datum: g.bis_datum, von: g.von, bis: g.bis, wochentage: g.wochentage, plaetze: g.plaetze.length ? g.plaetze : vorgabe.plaetze, rhythmus: g.wochentage ? vorgabe.rhythmus ?? 'WOECHENTLICH' : 'EINMALIG' } : vorgabe;
  }, [wechsel]); // eslint-disable-line react-hooks/exhaustive-deps
  const training = useMemo((): Training | null => {
    if (!stamm || (was !== 'TRAINING' && was !== 'SPERRE')) return null;
    const g = stand.current;
    const von = g?.ab ?? (vorgabe.ab && vorgabe.ab > stamm.heute ? vorgabe.ab : stamm.heute);
    const einmalig = g ? !g.wochentage : vorgabe.rhythmus === 'EINMALIG';
    const ende = g?.bis_datum ?? vorgabe.bis_datum ?? stamm.saison.bis;
    const plaetze = g?.plaetze ?? (vorgabe.plaetze?.length ? vorgabe.plaetze
      : (vorgabe.platzNamen ?? []).map((n) => stamm.plaetze.find((p) => p.name === n)?.id).filter((x): x is number => !!x));
    return neuesTraining(stamm.heute, {
      art: ARTEN[was][0], bezeichnung: was === 'SPERRE' && bezeichnung ? bezeichnung : undefined,
      von, bis: einmalig ? von : ende > von ? ende : von, wochentage: g?.wochentage || vorgabe.wochentage || String(isoWt(von)),
      zeit_von: g?.von ?? vorgabe.von, zeit_bis: g?.bis ?? vorgabe.bis, plaetze, status: was === 'TRAINING' ? vorgabe.status : undefined,
    });
  }, [stamm, was, wechsel, bezeichnung]); // eslint-disable-line react-hooks/exhaustive-deps

  if (was === 'MANNSCHAFT' || was === 'MITGLIED') {
    return (
      <SerienbuchungDialog key="serie" vorgabe={serienVorgabe} fuer={was} kopf={kopf} onFuer={setWas}
                           onIntern={(b) => { setBezeichnung(b); setWas('SPERRE'); }} onStand={(g) => { stand.current = g; }}
                           onClose={onClose} onFertig={(text) => { toast(text, 8000); onFertig(); }} />
    );
  }
  if (training && stamm) {
    return (
      <TrainingDialog key="fest" start={training} plaetze={stamm.plaetze} trainer={stamm.trainer} kopf={kopf} arten={ARTEN[was as 'TRAINING' | 'SPERRE']}
                      onStand={(g) => { stand.current = g; }} onClose={onClose} onFertig={onFertig} />
    );
  }
  return createPortal(
    <Dialog open headerText="Feste Zeit anlegen" style={{ width: DIALOG_BREITE.XL }} onClose={onClose} footer={<FussLeiste endContent={<Button onClick={onClose}>Abbrechen</Button>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <Section title="1 · Was ist es?">
        {kopf}
        {was ? <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} />
          : <Text className="portal-muted">Training und Sperrzeit / Veranstaltung belegen den Platz fest und haben Vorrang.{darfSerie ? ' Mannschaft und Mitglied sind Serien: Gebucht wird nur, was frei ist.' : ''}</Text>}
      </Section>
    </Dialog>,
    document.body,
  );
}
