import { useState, type ReactNode } from 'react';
import { Button, Icon, MessageStrip, RatingIndicator } from '@ui5/webcomponents-react';
import { toast } from '@core/toast';
import { PushSchalter } from '@core/components/PushSchalter';
import type { PlanId, Profil } from '../logik/spieler';
import { datum, fehlerText, STATUS_TEXT, tagKurz, termin, tourApi, wocheKurz, zahl, type EchtZeile, type SpielKurz, type TourStand, type TurnierKurz } from './api';
import { handName, istFrau, meinSpieler, stilName } from './geschlecht';
import { Sammelregal } from './KollektionWahl';
import { FigurVorschau } from './FigurVorschau';
import { HalleScannen } from './HalleScan';
import { BAUM, COACHES, COACH_IDS, ECHT_WOCHE, FORM_MAX, GRUPPEN, HOECHST_WERT, PLAENE, TRAINER_SPERRE_TAGE, WERT_NAME, ZUEGE, achsenVon, coachRabatt, coachTipp, preis, profil, sterne, staerke, trainingSterne, werteMitSkills, type Achse, type CoachId, type GruppeId, type TourSpieler, type WertId } from './regeln';
import { PlanWahl } from './PlanWahl';
import { Balken, Karte, KatMarke } from './teile';

const punkte = (n: number) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;

/** Anmelden, Abmelden und Matchplan eines Turniers – auf „Mein Spieler“ und im Reiter „Turniere“ */
export function TurnierMeldung({ t, onGeaendert, planImSpiel = false }: { t: TurnierKurz; onGeaendert: () => void; /** der Matchplan steht schon in „Dein nächstes Spiel“ */ planImSpiel?: boolean }) {
  const [plan, setPlan] = useState<PlanId>(t.meinPlan ?? 'sicher');
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const id = t.id, offen = t.status === 'anmeldung', planbar = !!id && (offen || (t.status === 'laeuft' && t.ichGemeldet && !t.meinErgebnis && !planImSpiel));
  const tun = (was: string, aufruf: () => Promise<unknown>) => {
    setLaeuft(true); setFehler(null);
    aufruf().then(onGeaendert).catch((e) => setFehler(`${was}: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  return (
    <div className="tco-tour-meldung">
      <div className="tco-tour-turnierkopf"><KatMarke kat={t.kategorie} /><b>{t.name}</b></div>
      <span className="tco-tour-leise">
        Woche ab {wocheKurz(t.woche)} · {STATUS_TEXT[t.status]}
        {offen && ` bis ${termin(t.meldeschluss)}`}{t.gemeldet > 0 && ` · ${t.gemeldet} gemeldet`}{t.status !== 'anmeldung' && t.status !== 'geplant' && ` · ${t.feld}er-Feld`}
      </span>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {t.ichGemeldet && <span className="tco-tour-marke" data-art="gut">Du bist dabei</span>}
      {planbar && id && (
        <>
          <PlanWahl id={`tt-plan-${t.woche}`} titel={t.status === 'laeuft' ? 'Matchplan für deine nächste Runde' : 'Matchplan'} plan={plan} onPlan={setPlan} gesperrt={laeuft} />
          <div className="tco-tour-zeile">
            {!t.ichGemeldet
              ? <Button design="Emphasized" disabled={laeuft} onClick={() => tun('Anmelden hat nicht geklappt', () => tourApi.melden(id, plan))}>Anmelden</Button>
              : <Button design="Emphasized" disabled={laeuft || plan === t.meinPlan} onClick={() => tun('Der Matchplan wurde nicht gespeichert', () => tourApi.melden(id, plan))}>Matchplan speichern</Button>}
            {t.ichGemeldet && offen && <Button disabled={laeuft} onClick={() => tun('Abmelden hat nicht geklappt', () => tourApi.abmelden(id))}>Abmelden</Button>}
          </div>
          <span className="tco-tour-leise tco-tour-klein">Gespielt wird nach diesem Plan, auch wenn du nicht zuschaust. Vor jeder eigenen Runde kannst du den Plan bis zum Spielbeginn ändern.</span>
        </>
      )}
      {planImSpiel && <span className="tco-tour-leise tco-tour-klein">Deinen Matchplan änderst du unter „Dein nächstes Spiel“.</span>}
      {!planbar && t.status === 'geplant' && <span className="tco-tour-leise">Die Anmeldung öffnet in der Woche davor.</span>}
      {!planbar && offen && <span className="tco-tour-leise">Die Anmeldung ist noch nicht freigeschaltet. Schau später noch einmal vorbei.</span>}
      {t.status === 'laeuft' && !t.ichGemeldet && <span className="tco-tour-leise">Die Anmeldung ist geschlossen. Du kannst bei den Spielen zuschauen.</span>}
      {t.meinErgebnis && <span>Dein Ergebnis: <b>{t.meinErgebnis.runde}</b> · {punkte(t.meinErgebnis.punkte)}</span>}
      {t.sieger && <span className="tco-tour-leise">Sieger: {t.sieger}</span>}
    </div>
  );
}

/** Vor dem eigenen Spiel: Matchplan ändern, mit Tipp gegen diesen Gegner */
function Vorbereitung({ s, vor, onNeu }: { s: SpielKurz; vor: NonNullable<TourStand['vorbereitung']>; onNeu: () => void }) {
  const [plan, setPlan] = useState<PlanId>(vor.plan);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const tipp = vor.tipp;
  const sichern = () => {
    setLaeuft(true); setFehler(null);
    tourApi.plan(s.id, plan).then(() => { toast(`Matchplan gespeichert: ${PLAENE[plan].name}`); onNeu(); })
      .catch((e) => setFehler(`Der Matchplan wurde nicht gespeichert: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  return (
    <>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      <PlanWahl id="tt-plan-spiel" titel="Matchplan für dieses Spiel" plan={plan} onPlan={setPlan} gesperrt={laeuft} />
      {tipp
        ? <span className="tco-tour-klein"><b>{tipp.klar ? `Tipp: ${PLAENE[tipp.plan].name}.` : 'Tipp:'}</b> {tipp.grund}</span>
        : <span className="tco-tour-leise tco-tour-klein">Den Tipp zum Matchplan bekommst du, sobald dein Gegner feststeht.</span>}
      <div className="tco-tour-zeile">
        <Button design="Emphasized" disabled={laeuft || plan === vor.plan} onClick={sichern}>Matchplan speichern</Button>
        {tipp?.klar && plan !== tipp.plan && <Button disabled={laeuft} onClick={() => setPlan(tipp.plan)}>Tipp auswählen</Button>}
      </div>
      <span className="tco-tour-leise tco-tour-klein">Änderbar bis zum Spielbeginn.{!s.forderung && ' Der Plan gilt auch für die nächsten Runden, bis du ihn wieder änderst.'}</span>
    </>
  );
}

/** Gegner und Zeit des eigenen nächsten Spiels, davor der Matchplan */
function MeinSpiel({ s, vor, frau, gegnerPush, onSpiel, onProfil, onNeu }: { s: SpielKurz; /** Schalter für die Nachricht zum nächsten Gegner */ gegnerPush: ReactNode; vor: TourStand['vorbereitung']; frau: boolean; onNeu: () => void; onSpiel: (id: string) => void; onProfil: (wer: string) => void }) {
  const gegner = s.a?.ich ? s.b : s.a, name = gegner ? `${gegner.name}${gegner.cpu ? ' (Computer)' : ''}` : 'Gegner steht noch nicht fest';
  return (
    <Karte titel="Dein nächstes Spiel" zusatz={s.forderung ? 'Forderungsspiel außer der Reihe' : undefined} className="tco-tour-spielkarte" rechts={s.status === 'laeuft' ? <span className="tco-tour-marke" data-art="live">Live</span> : undefined}>
      <b>{gegner ? `Gegen ${name}` : name}</b>
      <span className="tco-tour-leise">{s.status === 'offen' ? `Beginnt am ${termin(s.termin)}` : s.status === 'laeuft' ? 'Das Spiel läuft gerade. Du steigst mitten im Spiel ein.' : `Gespielt am ${termin(s.termin)}. Du kannst es dir noch einmal ansehen.`}</span>
      {s.status === 'offen'
        ? <span className="tco-tour-leise tco-tour-klein">{meinSpieler(frau, 'Dein')} tritt von selbst an. Du musst nicht dabei sein.</span>
        : null}
      {vor && <Vorbereitung key={`${s.id}-${vor.plan}`} s={s} vor={vor} onNeu={onNeu} />}
      {(s.status !== 'offen' || gegner?.wer) && (
        <div className="tco-tour-zeile">
          {s.status !== 'offen' && <Button design="Emphasized" icon="play" onClick={() => onSpiel(s.id)}>Zum Spiel</Button>}
          {gegner?.wer && <Button icon="customer" onClick={() => onProfil(gegner.wer!)}>Gegner ansehen</Button>}
        </div>
      )}
      {gegnerPush}
    </Karte>
  );
}

/** Netzdiagramm: eine Achse je Bereich, Skala 4 bis 22 (auch im Gegnerprofil) */
export function Netzdiagramm({ werte, vergleich }: { werte: Achse[]; /** zweite Fläche zum Vergleich, gleiche Achsen */ vergleich?: Achse[] }) {
  const n = werte.length, R = 78, M = 130;
  const ort = (i: number, r: number): [number, number] => { const a = (i / n) * Math.PI * 2 - Math.PI / 2; return [M + Math.cos(a) * r, M + Math.sin(a) * r]; };
  const linie = (r: (i: number) => number) => werte.map((_, i) => ort(i, r(i)).map((x) => x.toFixed(1)).join(',')).join(' ');
  const anteil = (v: number) => Math.max(0.06, Math.min(1, (v - 4) / (HOECHST_WERT + 2 - 4)));
  return (
    <svg className="tco-tour-netz" viewBox="0 0 260 260" role="img" aria-label={`Profil: ${werte.map((x) => `${x.name} ${x.v.toLocaleString('de-DE', { maximumFractionDigits: 1 })}${vergleich ? ` (du ${vergleich[werte.indexOf(x)].v.toLocaleString('de-DE', { maximumFractionDigits: 1 })})` : ''}`).join(', ')}`}>
      {[0.25, 0.5, 0.75, 1].map((f) => <polygon key={f} className="tco-tour-netz__ring" points={linie(() => R * f)} />)}
      {werte.map((_, i) => { const [x, y] = ort(i, R); return <line key={i} className="tco-tour-netz__ring" x1={M} y1={M} x2={x} y2={y} />; })}
      <polygon className="tco-tour-netz__flaeche" points={linie((i) => R * anteil(werte[i].v))} />
      {vergleich && <polygon className="tco-tour-netz__vergleich" points={linie((i) => R * anteil(vergleich[i].v))} />}
      {werte.map((x, i) => { const [tx, ty] = ort(i, R + 16); return <text key={x.name} x={tx} y={ty} textAnchor={Math.abs(tx - M) < 8 ? 'middle' : tx > M ? 'start' : 'end'} dominantBaseline="middle">{x.name}</text>; })}
    </svg>
  );
}

/** Emblem eines Coachs: die Anfangsbuchstaben im Kreis (keine Fotos) */
function CoachBild({ id }: { id: CoachId }) {
  return <span className="tco-tour-coach__bild" aria-hidden="true">{COACHES[id].name.split(' ').map((t) => t[0]).join('')}</span>;
}
const gebiet = (id: CoachId): string => (COACHES[id].werte as readonly WertId[]).map((w) => WERT_NAME[w]).join(', ');

/**
 * Coach: der eigene mit Emblem, Spezialgebiet, Wirkung und Spruch des Tages; „Coach wechseln“ klappt die Liste aller
 * Coaches auf. Gesperrte zeigen ihre Bedingung. Welche frei sind und ob die Sperrfrist läuft, sagt und prüft der Server.
 */
function CoachKarte({ d, onNeu }: { d: TourStand; onNeu: () => void }) {
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [offen, setOffen] = useState(!d.trainer);
  const [wahl, setWahl] = useState<CoachId | null>(null);
  const ab = d.trainerWechselAb, gesperrt = !!d.trainer && !!ab && Date.parse(ab) > Date.now(), frei = d.coaches ?? [];
  const mein = d.trainer && COACHES[d.trainer] ? d.trainer : null, c = mein ? COACHES[mein] : null;
  const nehmen = () => {
    if (!wahl || gesperrt) return;
    setLaeuft(true); setFehler(null);
    tourApi.trainer(wahl).then(() => { setWahl(null); setOffen(false); onNeu(); })
      .catch((e) => setFehler(`Der Coach wurde nicht gewechselt: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  return (
    <Karte titel="Coach" zusatz={c ? c.rolle : 'noch keiner gewählt'} className="tco-tour-zwei">
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {mein && c ? (
        <div className="tco-tour-coach">
          <CoachBild id={mein} />
          <div className="tco-tour-coach__wer">
            <h4>{c.name}</h4>
            <span className="tco-tour-leise">{c.art}</span>
            <blockquote className="tco-tour-coach__spruch">„{coachTipp(mein)}“</blockquote>
          </div>
          <dl className="tco-tour-coach__was">
            <dt>Spezialgebiet</dt><dd>{gebiet(mein)}: Steigern kostet 1 Punkt weniger.</dd>
            <dt>Wirkung</dt><dd>{c.wirkung}</dd>
          </dl>
        </div>
      ) : <span className="tco-tour-leise">Ein Coach macht sein Spezialgebiet beim Steigern günstiger und bringt eine kleine Wirkung mit. Drei Coaches sind von Anfang an frei, die anderen schaltest du mit Erfolgen frei.</span>}
      <span className="tco-tour-leise tco-tour-klein">
        {!mein ? `Nach der Wahl bleibt dein Coach mindestens ${TRAINER_SPERRE_TAGE} Tage. So lange kannst du nicht wechseln.`
          : gesperrt && ab ? `Wechsel gesperrt bis ${datum(ab)}. Einen Coach behältst du mindestens ${TRAINER_SPERRE_TAGE} Tage, damit sich die Wahl lohnt.`
            : `Du kannst den Coach jetzt wechseln. Der neue bleibt dann wieder mindestens ${TRAINER_SPERRE_TAGE} Tage.`}
      </span>
      <div className="tco-tour-zeile">
        <Button icon={offen ? 'navigation-up-arrow' : 'navigation-down-arrow'} aria-expanded={offen} aria-controls="tt-coaches" onClick={() => { setOffen(!offen); setWahl(null); }}>
          {offen ? 'Liste schließen' : !mein ? 'Coach wählen' : gesperrt ? 'Alle Coaches ansehen' : 'Coach wechseln'}
        </Button>
        <span className="tco-tour-leise tco-tour-klein">{frei.length} von {COACH_IDS.length} Coaches frei</span>
      </div>
      {offen && (
        <div id="tt-coaches" className="tco-tour-felder">
          <div className="tco-tour-zuege tco-tour-coaches" role="radiogroup" aria-label="Coach wählen">
            {COACH_IDS.map((id) => {
              const x = COACHES[id], an = mein === id, zu = !frei.includes(id), fest = an || zu || gesperrt || laeuft;
              return (
                <button key={id} type="button" role="radio" aria-checked={wahl ? wahl === id : an} aria-disabled={fest} data-gesperrt={zu} className="tco-tour-zug tco-tour-coachwahl"
                        title={zu ? `Noch gesperrt: ${x.bedingung}` : undefined} onClick={() => { if (!fest) setWahl(id); }}>
                  <CoachBild id={id} />
                  <b>{zu && <Icon name="locked" aria-hidden="true" />}{x.name}{an && <span className="tco-tour-marke" data-art="marke">dein Coach</span>}</b>
                  <span>{x.rolle} · günstiger: {gebiet(id)}</span>
                  <span>{x.wirkung}</span>
                  <span>{zu ? `Gesperrt – so schaltest du ihn frei: ${x.bedingung}` : x.bedingung === 'Von Anfang an frei' ? x.bedingung : `Freigeschaltet: ${x.bedingung}`}</span>
                </button>
              );
            })}
          </div>
          {wahl && (
            <div className="tco-tour-zeile" role="status">
              <Button design="Emphasized" disabled={laeuft} onClick={nehmen}>{COACHES[wahl].name} nehmen</Button>
              <Button disabled={laeuft} onClick={() => setWahl(null)}>Abbrechen</Button>
              <span className="tco-tour-leise tco-tour-klein">Die Wahl gilt mindestens {TRAINER_SPERRE_TAGE} Tage.</span>
            </div>
          )}
        </div>
      )}
    </Karte>
  );
}

const STUFE = ['sehr schwach', 'eher schwach', 'normal', 'eher stark', 'sehr stark'];
const SEITEN: [keyof Pick<Profil, 'vorhand' | 'rueckhand' | 'laufen' | 'netz' | 'aufschlag'>, string][] = [['aufschlag', 'Aufschlag'], ['vorhand', 'Vorhand'], ['rueckhand', 'Rückhand'], ['laufen', 'Laufen'], ['netz', 'Netzspiel']];
/**
 * So steht die Figur im Training auf dem Platz: Spielstärke und Stärken aus den Fähigkeiten (`profil()`), ausgeruht und in
 * normaler Form. Ersetzt das frühere „Mein Profil“ des Simulators – eingestellt wird nur noch hier, über die Fähigkeiten.
 */
function TrainingsProfil({ s }: { s: TourSpieler }) {
  const p = profil(s);
  return (
    <>
      <h4 className="tco-tour-zwischentitel">Deine Figur im Training</h4>
      <ul className="tco-tour-liste tco-tour-klein">
        <li><span>Spielstärke</span><b>wie LK {Math.round(p.lk)}</b></li>
        {SEITEN.map(([k, name]) => <li key={k}><span>{name}</span><b>{STUFE[Math.round(p[k]) + 2]}</b></li>)}
      </ul>
      <span className="tco-tour-leise tco-tour-klein">Mit diesen Werten spielt deine Figur im Reiter „Training“, und danach richtet der Coach dort seine Empfehlungen. Sie folgen deinen Fähigkeiten und Skills: Steigerst du die Vorhand, wird sie auch im Training stärker.</span>
    </>
  );
}

const ECHT_ART: Record<EchtZeile['art'], string> = { halle: 'In der Halle gespielt', buchung: 'Platz gebucht und gespielt', trainer: 'Trainerstunde', sieg: 'Sieg im Spielbericht', lk: 'Leistungsklasse verbessert' };
/** Gutschriften aus echtem Tennis – nur für das eigene Mitglied */
function EchtKarte({ d }: { d: TourStand }) {
  const e = d.echt, hoechstens = e.hoechstens || ECHT_WOCHE;
  const plus = (z: EchtZeile) => [z.punkte ? `+${z.punkte} ${z.punkte === 1 ? 'Trainingspunkt' : 'Trainingspunkte'}` : '', z.form ? `Form +${z.form.toLocaleString('de-DE')}` : ''].filter(Boolean).join(' · ');
  return (
    <Karte titel="Echtes Tennis" zusatz={`${e.woche} von ${hoechstens} Punkten diese Woche`} className="tco-tour-zwei">
      <Balken name="Halle, Platzbuchungen und Trainerstunden" anteil={e.woche / hoechstens} text={`${e.woche} / ${hoechstens}`} art="gut" />
      <span className="tco-tour-leise">Wer wirklich Tennis spielt, kommt auch auf der Club-Tour voran. Den QR-Code in der Halle scannst du selbst, alles andere schreibt das Portal einmal am Tag gut:</span>
      <ul className="tco-tour-punkte tco-tour-leise">
        <li>QR-Code in der Halle gescannt, auch beim Abo, Jugend- oder Mannschaftstraining: 1 Trainingspunkt, sofort</li>
        <li>gespielte Einzelbuchung (Freiplatz oder Halle) für dich selbst: 1 Trainingspunkt</li>
        <li>Trainerstunde als Teilnehmer: 1 Trainingspunkt</li>
        <li>Sieg in einem Spielbericht (Einzel oder Doppel): Form +2</li>
        <li>verbesserte Leistungsklasse: 2 Trainingspunkte</li>
      </ul>
      <span className="tco-tour-leise tco-tour-klein">QR-Code, Buchungen und Trainerstunden bringen zusammen höchstens {hoechstens} Punkte in der Woche, zusätzlich zu den Punkten aus dem Training. Diese Liste siehst nur du.</span>
      <HalleScannen />
      <h4 className="tco-tour-zwischentitel">Gutschriften der letzten 14 Tage</h4>
      {e.liste.length ? (
        <ul className="tco-tour-liste">
          {e.liste.map((z, i) => <li key={`${z.tag}-${z.art}-${i}`}><span>{z.text || ECHT_ART[z.art]} <span className="tco-tour-leise tco-tour-klein">{tagKurz(`${z.tag}T12:00:00Z`)}</span></span><b className="tco-tour-plus">{plus(z)}</b></li>)}
        </ul>
      ) : <span className="tco-tour-leise">In den letzten 14 Tagen gab es keine Gutschrift.</span>}
    </Karte>
  );
}

export function MeinSpieler({ d, spieler: s, dunkel, onNeu, onSpiel, onProfil, onSkills, onTraining, onUmkleide }: { d: TourStand; spieler: TourSpieler; dunkel: boolean; onNeu: () => void; onSpiel: (id: string) => void; /** Profil eines Teilnehmers öffnen */ onProfil: (wer: string) => void; onSkills: () => void; /** zum Reiter „Training“ */ onTraining: () => void; /** Umkleide öffnen: Name, Aussehen, Outfit */ onUmkleide: () => void }) {
  const frau = istFrau(s.aussehen);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const w = werteMitSkills(s), st = sterne(staerke(s));
  const steigern = (wert: WertId) => {
    setLaeuft(true); setFehler(null);
    tourApi.steigern(wert).then(onNeu).catch((e) => setFehler(`${WERT_NAME[wert]} wurde nicht gesteigert: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  const spezial = BAUM.filter((k) => k.spezial && s.skills.includes(k.id));
  const turniere = [d.turnier, d.naechstes].filter((t, i, l): t is TurnierKurz => !!t && l.findIndex((x) => x?.woche === t.woche) === i);
  // steht in „Dein nächstes Spiel“, ohne eigenes Spiel beim nächsten Turnier
  const gegnerPush = <PushSchalter art="tco:TOUR_GEGNER" text="Nachricht aufs Handy, sobald mein nächster Gegner feststeht" />;
  const form = `${d.form > 0 ? '+' : d.form < 0 ? '−' : ''}${Math.abs(d.form).toLocaleString('de-DE')}`;

  return (
    <div className="tco-tour-raster">
      <Karte className="tco-tour-spieler tco-tour-breit">
        <div className="tco-tour-spieler__figur"><FigurVorschau aussehen={s.aussehen} links={s.hand === 'links'} hoehe={200} dunkel={dunkel} /></div>
        <div className="tco-tour-spieler__wer">
          <h2>{s.name}</h2>
          <span className="tco-tour-leise">{handName(s.hand, frau)} · {s.rueckhand === 'beid' ? 'beidhändige' : 'einhändige'} Rückhand</span>
          <div className="tco-tour-chips">
            <span className="tco-tour-marke" data-art="marke">{stilName(s.stil, frau)}</span>
            {s.zuege.map((z) => <span key={z} className="tco-tour-marke" title={ZUEGE[z].text}>{ZUEGE[z].name}</span>)}
          </div>
          <div><Button icon="edit" tooltip="Name, Aussehen und Outfit ändern" onClick={onUmkleide}>Umkleide</Button></div>
        </div>
        <div className="tco-tour-kennzahl"><span>Rangliste</span><b>{d.rang ?? '–'}</b><span>{zahl(d.ranglistenPunkte)} Punkte</span></div>
        <div className="tco-tour-kennzahl"><span>Stärke</span><RatingIndicator readonly max={5} value={st} accessibleName={`Stärke ${st.toLocaleString('de-DE')} von 5 Sternen`} /><span>Titel {d.titel} · Tassen {d.tassen?.length ?? 0} · Bilanz {d.bilanz[0]}:{d.bilanz[1]}</span></div>
        <div className="tco-tour-spieler__balken">
          <Balken name="Kraft" anteil={d.kraft / 100} text={`${Math.round(d.kraft)} %`} art="gut" />
          <Balken name="Form" anteil={(d.form + FORM_MAX) / (2 * FORM_MAX)} text={form} />
          <span className="tco-tour-leise tco-tour-klein">Jede Runde kostet Kraft, Pausen bringen sie zurück. Siege heben die Form.</span>
        </div>
      </Karte>

      {d.meinSpiel && <MeinSpiel gegnerPush={gegnerPush} s={d.meinSpiel} vor={d.vorbereitung} frau={frau} onNeu={onNeu} onSpiel={onSpiel} onProfil={onProfil} />}

      <Karte titel="Fähigkeiten" zusatz={`bis ${HOECHST_WERT} · ${punkte(d.punkteFrei)} frei`} className="tco-tour-zwei">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <div className="tco-tour-gruppen">
          {(Object.keys(GRUPPEN) as GruppeId[]).map((g) => (
            <div key={g} className="tco-tour-gruppe">
              <h4>{GRUPPEN[g].name}{GRUPPEN[g].werte.every((id) => coachRabatt(d.trainer, id)) && <span className="tco-tour-marke" data-art="marke">Coach: 1 Punkt günstiger</span>}</h4>
              {GRUPPEN[g].werte.map((id) => {
                const rabatt = coachRabatt(d.trainer, id);
                const basis = s.werte[id], voll = basis >= HOECHST_WERT, voller = preis(basis), p = preis(basis, rabatt), billiger = !voll && p < voller;
                return (
                  <div key={id} className="tco-tour-wert">
                    <span>{WERT_NAME[id]}</span><b>{w[id]}</b>
                    <Button design="Transparent" disabled={laeuft || voll || p > d.punkteFrei} onClick={() => steigern(id)}
                            accessibleName={voll ? `${WERT_NAME[id]}: Höchstwert erreicht` : `${WERT_NAME[id]} um 1 steigern, kostet ${punkte(p)}${billiger ? ` statt ${voller} (Rabatt deines Coachs)` : ''}`}
                            tooltip={voll ? 'Höchstwert erreicht' : `Kostet ${punkte(p)}${billiger ? ` statt ${voller} – Rabatt deines Coachs` : ''}${p > d.punkteFrei ? `. Du hast ${d.punkteFrei}.` : ''}`}>
                      {voll ? 'max.' : billiger ? <>+1 · <s className="tco-tour-alt">{voller}</s> {p} P.</> : `+1 · ${p} P.`}
                    </Button>
                    <div className="tco-tour-wert__bahn" aria-hidden="true"><div style={{ width: `${Math.min(100, (w[id] / (HOECHST_WERT + 2)) * 100)}%` }} data-hoch={w[id] >= 13} /></div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="tco-tour-zeile tco-tour-zeile--mitte">
          <span className="tco-tour-leise">Spezial-Skills:</span>
          {spezial.length ? spezial.map((k) => <span key={k.id} className="tco-tour-marke" data-art="marke" title={k.text}>◆ {k.name}</span>) : <span className="tco-tour-leise">noch keiner</span>}
          <Button design="Transparent" onClick={onSkills}>Zum Skill-Baum</Button>
        </div>
      </Karte>

      <Karte titel="Profil"><Netzdiagramm werte={achsenVon(s)} /><TrainingsProfil s={s} /></Karte>

      <CoachKarte key={d.trainer ?? ''} d={d} onNeu={onNeu} />

      {turniere.map((t, i) => (
        <Karte key={t.woche} titel={t.status === 'laeuft' ? 'Turnier dieser Woche' : 'Nächstes Turnier'}><TurnierMeldung key={`${t.id}-${t.meinPlan}`} t={t} onGeaendert={onNeu} planImSpiel={t.status === 'laeuft' && !!d.vorbereitung && !d.meinSpiel?.forderung} />{!d.meinSpiel && i === turniere.length - 1 && gegnerPush}</Karte>
      ))}
      {!turniere.length && <Karte titel="Nächstes Turnier"><span className="tco-tour-leise">Im Augenblick steht kein Turnier an.</span></Karte>}

      <Karte titel="Training diese Woche" zusatz={`${d.woche.gesammelt} von ${d.woche.hoechstens} Punkten`}>
        <Balken name="Übungen im Training" anteil={d.woche.hoechstens ? d.woche.gesammelt / d.woche.hoechstens : 0} text={`${d.woche.gesammelt} / ${d.woche.hoechstens}`} art="ruhig" />
        <span className="tco-tour-leise">Jede Übung im Reiter „Training“ mit mindestens {trainingSterne(s, d.trainer) === 1 ? 'einem Stern' : 'zwei Sternen'} bringt einen Trainingspunkt, je Übung einmal am Tag. Mit Trainingspunkten steigerst du Fähigkeiten und schaltest Skills frei.</span>
        <div className="tco-tour-zeile"><Button icon="target-group" onClick={onTraining}>Zum Training</Button></div>
      </Karte>

      {d.echt && <EchtKarte d={d} />}

      <Karte titel="Sammelstücke" zusatz={`${d.tassen?.length ?? 0} ${(d.tassen?.length ?? 0) === 1 ? 'Tasse' : 'Tassen'}`} className="tco-tour-breit"><Sammelregal tassen={d.tassen ?? []} /></Karte>
    </div>
  );
}
