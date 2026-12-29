import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { BusyIndicator, Button, Label, MessageStrip, Option, Select, Switch } from '@ui5/webcomponents-react';
import { AppPage } from '@core/components/AppPage';
import { useKlein } from '@core/geraet';
import { useCan, useSession } from '@core/session';
import { toast } from '@core/toast';
import { Anlegen, Umkleide } from './Anlegen';
import { fehlerText, termin, tourApi, type SpielVoll, type TourStand } from './api';
import { Gegnerprofil } from './Gegnerprofil';
import { istFrau, meinSpieler } from './geschlecht';
import { MeinSpieler } from './MeinSpieler';
import { Rangliste } from './Rangliste';
import type { PlanId } from '../logik/spieler';
import { Pflege } from './Pflege';
import { ANSEHEN_TAGE, COACHES, LIVE_TEMPO, PLAENE, ansehbar, coachTipp } from './regeln';
import { Skills } from './Skills';
import { Tennis } from '../Tennis';
import { TourHilfe } from './Hilfe';
import { Karte } from './teile';
import { Turniere } from './Turniere';
import { Zuschauen } from './Zuschauen';
import './tour.css';

/**
 * App „Club-Tour“: Jedes Mitglied führt genau einen Tour-Spieler durch eine Saison mit einem Turnier pro Woche. Gespielt wird
 * nicht selbst: Der Matchplan steht vorab, der Server rechnet das Spiel, der Browser spielt es in 3D nach. Im Reiter „Training“
 * steckt der Tennissimulator (Training, Coaching, Match). Auf dem Platz steht dort der eigene Tour-Spieler – ein zweites Profil
 * gibt es nicht; ohne Tour-Spieler übt man mit einer Standardfigur und sieht den Hinweis „Spieler anlegen“. Trainingspunkte aus
 * seinen Übungen steigern Fähigkeiten und schalten Skills frei. Die alte Adresse /tco/tennis öffnet die Club-Tour in diesem Reiter. Zwei Darstellungen mit gleichem Aufbau: hell im
 * Portal-Look und dunkel als „Stadion-Ansicht“ – umgeschaltet nur über CSS-Variablen am Wurzel-Element.
 */
const REITER = { spieler: 'Mein Spieler', training: 'Training', skills: 'Skills', turniere: 'Turniere', rangliste: 'Rangliste', pflege: 'Pflege' } as const;
/** frühere Adresse des Tennissimulators (alte Links, Favoriten): öffnet den Reiter „Training“ */
const PFAD_TRAINING = '/tco/tennis';
/** Recht des Vorstands: Spielernamen ändern (Reiter „Pflege“) */
const RECHT_PFLEGE = 'tco.tour:pflege';
type ReiterId = keyof typeof REITER;
const MERKER = 'tco.tour.ansicht';
type Ansicht = 'hell' | 'dunkel';
function ansichtLesen(): Ansicht {
  // Standard ist die dunkle Stadion-Ansicht; wer umschaltet, behält die helle Portal-Ansicht
  try { return localStorage.getItem(MERKER) === 'hell' ? 'hell' : 'dunkel'; } catch { return 'dunkel'; }
}

/** Spielzeit in Sekunden, die ein laufendes Spiel jetzt schon dauert (so rechnet auch der Server die Live-Stelle) */
const liveStelle = (v: SpielVoll): number | undefined => (v.status === 'laeuft' ? Math.max(0, ((Date.now() - Date.parse(v.termin)) / 1000) * LIVE_TEMPO) : undefined);
const STAND_FRAGEN_MS = 20_000;

/** Ergebnis eines Spiels, das sich nicht mehr nachspielen lässt (ältere Fassung des Motors oder länger als zwei Tage her) */
function ErgebnisKarte({ v, onZu }: { v: SpielVoll; onZu: () => void }) {
  const e = v.ergebnis;
  const zeile = (name: string, w: [number, number]) => <tr><td>{w[0]}</td><th scope="row">{name}</th><td>{w[1]}</td></tr>;
  return (
    <div className="tco-tennis tco-tour-buehne__karte">
      <div className="tco-tennis__karte tco-tennis__karte--ende" data-sieg="true">
        <span className="tco-tennis__leise">{v.turnier.name}</span>
        {e ? (
          <>
            <strong>{v.namen[e.sieger]}</strong>
            <span className="tco-tennis__leise">Sieg gegen {v.namen[e.sieger === 0 ? 1 : 0]}</span>
            <p className="tco-tennis__ergebnis">{e.saetze.map((x) => `${x[0]}:${x[1]}`).join('  ')}</p>
            <div className="portal-tabrahmen"><table className="tco-tennis__statistik">
              <thead><tr><th scope="col">{v.namen[0]}</th><td /><th scope="col">{v.namen[1]}</th></tr></thead>
              <tbody>
                {zeile('Punkte', e.punkte)}{zeile('Asse', e.asse)}{zeile('Doppelfehler', e.doppelfehler)}{zeile('Gewinnschläge', e.gewinner)}{zeile('Fehler', e.fehler)}{zeile('Lange Ballwechsel', e.lange)}
              </tbody>
            </table></div>
          </>
        ) : <strong>{v.namen[0]} gegen {v.namen[1]}</strong>}
        <p>{ansehbar(v.termin) ? 'Dieses Spiel stammt aus einer älteren Fassung und kann nicht mehr nachgespielt werden.' : `Ansehen kannst du ein Spiel ${ANSEHEN_TAGE} Tage lang. Das Ergebnis bleibt stehen.`}</p>
        <Button design="Emphasized" onClick={onZu}>Schließen</Button>
      </div>
    </div>
  );
}

/**
 * Spiel als Überlagerung über die ganze Fläche; Esc schließt. Läuft das Spiel gerade, fragt die Bühne alle 20 Sekunden nach,
 * ob es neu gerechnet wurde (Matchplan-Wechsel), lädt es dann neu und setzt an der Live-Stelle fort. Im eigenen laufenden
 * Spiel steht darüber die Leiste „Matchplan wechseln“. `Zuschauen` selbst weiß davon nichts: Es startet über `key` neu.
 */
function Buehne({ v: anfang, onZu }: { v: SpielVoll; onZu: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // `ab`: Einstieg in ein laufendes Spiel – einmal je Start bestimmt; `lauf` zählt die Neustarts (Schlüssel für Zuschauen)
  const [s, setS] = useState(() => ({ v: anfang, ab: liveStelle(anfang), lauf: 0 }));
  const [plan, setPlan] = useState<PlanId>(anfang.wechsel?.plan ?? 'sicher');
  const [hinweis, setHinweis] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [vorbei, setVorbei] = useState(false);
  const { v } = s, live = v.status === 'laeuft', w = v.wechsel;
  const neu = useCallback((n: SpielVoll, text: string) => {
    setS((alt) => ({ v: n, ab: liveStelle(n), lauf: alt.lauf + 1 }));
    if (n.wechsel) setPlan(n.wechsel.plan);
    setVorbei(false); setHinweis(text);
  }, []);

  useEffect(() => {
    ref.current?.focus();
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape') onZu(); };
    document.addEventListener('keydown', taste);
    return () => document.removeEventListener('keydown', taste);
  }, [onZu]);
  // Nachfragen, solange das Spiel läuft: Hat der Server neu gerechnet, das Spiel neu laden
  useEffect(() => {
    if (!live) return;
    let weg = false;
    const fragen = () => {
      tourApi.spielStand(v.id).then((r) => {
        if (weg || r.stand === v.stand) return undefined;
        return tourApi.spiel(v.id).then((n) => { if (!weg) neu(n, 'Der Matchplan wurde gewechselt.'); });
      }).catch((e) => { if (!weg) setFehler(`Der Stand des Spiels konnte nicht abgefragt werden: ${fehlerText(e)}`); });
    };
    const takt = window.setInterval(fragen, STAND_FRAGEN_MS);
    return () => { weg = true; window.clearInterval(takt); };
  }, [live, v.id, v.stand, neu]);
  useEffect(() => {
    if (!hinweis) return;
    const frist = window.setTimeout(() => setHinweis(null), 8000);
    return () => window.clearTimeout(frist);
  }, [hinweis]);

  const wechseln = () => {
    setLaeuft(true); setFehler(null);
    tourApi.wechsel(v.id, plan).then((n) => neu(n, `Neuer Matchplan: ${PLAENE[plan].name}. Er gilt ab dem nächsten Spiel.`))
      .catch((e) => setFehler(`Der Matchplan wurde nicht gewechselt: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  const nachspielbar = v.nachspielbar !== false && !!v.duell;
  const moeglich = !!w && w.moeglich && !vorbei;
  return createPortal(
    <div ref={ref} className="tco-tour-buehne" role="dialog" aria-modal="true" tabIndex={-1} aria-label={`${v.turnier.name}: ${v.namen[0]} gegen ${v.namen[1]}`}>
      {nachspielbar && (w || hinweis || fehler) && (
        <div className="tco-tour-wechsel">
          {w && (
            <>
              <Label for="tt-wechsel" showColon={false}>Matchplan</Label>
              <Select id="tt-wechsel" disabled={laeuft || !moeglich} accessibleName="Matchplan für den Rest des Spiels" onChange={(e) => setPlan(e.detail.selectedOption.dataset.id as PlanId)}>
                {(Object.keys(PLAENE) as PlanId[]).map((p) => <Option key={p} data-id={p} selected={plan === p}>{PLAENE[p].name}</Option>)}
              </Select>
              <Button design="Emphasized" disabled={laeuft || !moeglich || plan === w.plan} onClick={wechseln}>Matchplan wechseln</Button>
              <span className="tco-tour-wechsel__text">
                <b>{w.uebrig > 0 ? `noch ${w.uebrig} Wechsel` : 'kein Wechsel mehr übrig'}</b>
                {moeglich ? ' · gilt ab dem nächsten Spiel' : w.uebrig > 0 ? ' · das Spiel ist schon zu Ende' : ''}
              </span>
            </>
          )}
          <span className="tco-tour-wechsel__meldung" role="status">{fehler ?? hinweis ?? ''}</span>
          {fehler && <Button design="Transparent" icon="decline" accessibleName="Meldung schließen" tooltip="Meldung schließen" onClick={() => setFehler(null)} />}
        </div>
      )}
      {nachspielbar && v.duell
        ? <Zuschauen key={s.lauf} duell={v.duell} namen={v.namen} aussehen={v.aussehen} ab={s.ab} tempo={s.ab === undefined ? 1 : LIVE_TEMPO} onEnde={() => setVorbei(true)} onSchliessen={onZu} />
        : <ErgebnisKarte v={v} onZu={onZu} />}
    </div>,
    document.body,
  );
}

/**
 * Über der Startseite des Trainings: ohne Tour-Spieler der Hinweis mit dem Weg zum Anlegen (ein eigenes Profil hat das
 * Training nicht mehr), mit Coach dessen Spruch des Tages.
 */
function TrainingKopf({ d, onAnlegen }: { d: TourStand; onAnlegen: () => void }) {
  const s = d.spieler, c = d.trainer && COACHES[d.trainer] ? d.trainer : null;
  if (!s) {
    return (
      <Karte titel="Du übst mit einer Standardfigur">
        {d.mitglied
          ? <><span>Im Training steht deine Spielerin oder dein Spieler von der Club-Tour auf dem Platz: mit deinem Namen, deinem Outfit und deinen Stärken. Du hast noch keinen angelegt. Bis dahin übst du mit einer Standardfigur, und Übungen bringen noch keine Trainingspunkte.</span>
            <div className="tco-tour-zeile"><Button design="Emphasized" icon="add-employee" onClick={onAnlegen}>Spieler anlegen</Button></div></>
          : <span>Im Training steht sonst die eigene Spielerin oder der eigene Spieler von der Club-Tour auf dem Platz. Deinem Benutzer ist noch kein Mitglied zugeordnet, deshalb übst du mit einer Standardfigur. Melde dich beim Vorstand, wenn du mitspielen möchtest.</span>}
      </Karte>
    );
  }
  return (
    <Karte>
      <span><b>{s.name}</b> steht auf dem Platz. <span className="tco-tour-leise">Name, Aussehen und Stärken sind die von der Club-Tour. Du änderst sie im Reiter „{meinSpieler(istFrau(s.aussehen), 'Mein')}“ und in der „Umkleide“.</span></span>
      {c && <span className="tco-tour-leise">{COACHES[c].name}, dein Coach: „{coachTipp(c)}“</span>}
    </Karte>
  );
}

export function Tour() {
  const { me } = useSession();
  const [d, setD] = useState<TourStand | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const training = useLocation().pathname.startsWith(PFAD_TRAINING);
  const [reiter, setReiter] = useState<ReiterId>(training ? 'training' : 'spieler');
  /** Umkleide (Name, Aussehen, Outfit) statt der Übersicht im Reiter „Mein Spieler“ */
  const [umkleide, setUmkleide] = useState(false);
  /** Training: Es wird gerade gespielt – auf dem Handy weicht dann der Untertitel, der Platz braucht die Höhe */
  const [aufPlatz, setAufPlatz] = useState(false);
  const knapp = useKlein() && aufPlatz && reiter === 'training';
  useEffect(() => { if (training) setReiter('training'); }, [training]);
  const [ansicht, setAnsicht] = useState<Ansicht>(ansichtLesen);
  const [stand, setStand] = useState(0);
  const [spiel, setSpiel] = useState<SpielVoll | null>(null);
  /** Kennung des Teilnehmers, dessen Profil offen ist */
  const [profil, setProfil] = useState<string | null>(null);
  const [hilfe, setHilfe] = useState(false);
  const dunkel = ansicht === 'dunkel';

  const laden = useCallback(() => {
    tourApi.stand().then((r) => { setD(r); setFehler(null); setStand((n) => n + 1); })
      .catch((e) => setFehler(`Die Club-Tour konnte nicht geladen werden: ${fehlerText(e)}`));
  }, []);
  useEffect(laden, [laden]);
  const umschalten = (an: boolean) => {
    const neu: Ansicht = an ? 'dunkel' : 'hell';
    setAnsicht(neu);
    try { localStorage.setItem(MERKER, neu); } catch { /* privater Modus: die Wahl gilt dann nur für diesen Besuch */ }
  };
  const spielOeffnen = useCallback((id: string) => {
    tourApi.spiel(id).then((v) => {
      if (v.duell || v.nachspielbar === false) setSpiel(v);
      else toast(`Das Spiel hat noch nicht begonnen. Es beginnt am ${termin(v.termin)}.`, 5000);
    }).catch((e) => toast(`Das Spiel konnte nicht geöffnet werden: ${fehlerText(e)}`, 7000));
  }, []);
  const spielZu = useCallback(() => { setSpiel(null); laden(); }, [laden]);
  const darfPflegen = useCan()(RECHT_PFLEGE);
  const taste = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const i = (ids.indexOf(reiter) + dir + ids.length) % ids.length;
    setReiter(ids[i]);
    const knopf = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[i];
    knopf?.focus(); knopf?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const s = d?.spieler ?? null, frau = istFrau(s?.aussehen), gefordert = d?.forderungen?.offen ?? 0;
  // ohne eigenen Spieler: anlegen, dazu Training, Turniere und Rangliste
  const ids = (Object.keys(REITER) as ReiterId[]).filter((r) => (r !== 'pflege' || darfPflegen) && (s || r !== 'skills'));
  const vorschlag = me.user.vorname || me.user.displayName || '';

  return (
    <AppPage title="Club-Tour" subtitle={knapp ? undefined : 'Eigene Spielerin oder eigener Spieler, Training, ein Turnier pro Woche, eine Rangliste für den ganzen Verein'}
             actions={knapp ? undefined : <><Button icon="sys-help" tooltip="So funktioniert die Club-Tour" accessibleName="So funktioniert die Club-Tour" onClick={() => setHilfe(true)} /><Label for="tt-ansicht" showColon={false}>Stadion-Ansicht</Label><Switch id="tt-ansicht" checked={dunkel} onChange={(e) => umschalten(e.target.checked)} accessibleName="Stadion-Ansicht" tooltip="Dunkle Stadion-Ansicht an oder aus" /></>}>
      <div className="tco-tour" data-ansicht={ansicht}>
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler} <Button design="Transparent" onClick={laden}>Noch einmal versuchen</Button></MessageStrip>}
        {!d && !fehler && <BusyIndicator active delay={300} />}

        {d && (
          <>
            <div className="tco-tour-kopf">
              <div className="tco-tour-reiter" role="tablist" aria-label="Bereiche der Club-Tour" onKeyDown={taste}>
                {ids.map((r) => <button key={r} type="button" role="tab" id={`tt-reiter-${r}`} aria-selected={r === reiter} aria-controls="tt-inhalt" tabIndex={r === reiter ? 0 : -1} onClick={() => setReiter(r)}>{r !== 'spieler' ? REITER[r] : !s ? 'Spieler anlegen' : meinSpieler(frau, 'Mein')}{r === 'turniere' && gefordert > 0 && <span className="tco-tour-marke" data-art="marke" title="Offene Forderungen an dich" aria-label={`${gefordert} offene ${gefordert === 1 ? 'Forderung' : 'Forderungen'} an dich`}>{gefordert}</span>}</button>)}
              </div>
              {s && (
                <div className="tco-tour-stand" aria-label="Dein Stand">
                  <span className="tco-tour-marke">Kraft {Math.round(d.kraft)} %</span>
                  <span className="tco-tour-marke">Form {d.form > 0 ? '+' : d.form < 0 ? '−' : ''}{Math.abs(d.form).toLocaleString('de-DE')}</span>
                  <span className="tco-tour-marke" data-art="marke">{d.punkteFrei} {d.punkteFrei === 1 ? 'Trainingspunkt' : 'Trainingspunkte'}</span>
                </div>
              )}
            </div>
            <div id="tt-inhalt" role="tabpanel" aria-labelledby={`tt-reiter-${reiter}`}>
              {reiter === 'spieler' && !s && !d.mitglied && (
                <Karte titel="Noch kein Mitglied zugeordnet">
                  <p>Auf der Club-Tour spielt jedes Mitglied mit genau einem eigenen Spieler. Deinem Benutzer ist im Portal noch kein Mitglied zugeordnet, deshalb kannst du noch keinen Spieler anlegen.</p>
                  <p className="tco-tour-leise">Melde dich beim Vorstand. Sobald dein Benutzer mit deinem Mitgliedskonto verbunden ist, kannst du hier loslegen. Die Turniere und die Rangliste kannst du dir schon ansehen.</p>
                </Karte>
              )}
              {reiter === 'spieler' && !s && d.mitglied && (
                <>
                  <Karte titel="Spielerin oder Spieler anlegen" zusatz="in drei Schritten">
                    <p>Willkommen auf der Club-Tour. Leg zuerst deine Spielerin oder deinen Spieler an: Name, Aussehen und Spielertyp. Danach meldest du dich zu den Turnieren an. Gespielt wird von selbst nach deinem Matchplan, du kannst live zuschauen oder das Spiel später ansehen. Turniere und Rangliste findest du schon jetzt in den Reitern oben.</p>
                  </Karte>
                  <Anlegen vorschlag={vorschlag} dunkel={dunkel} onFertig={laden} />
                </>
              )}
              {reiter === 'spieler' && s && !umkleide && <MeinSpieler d={d} spieler={s} dunkel={dunkel} onNeu={laden} onSpiel={spielOeffnen} onProfil={setProfil} onSkills={() => setReiter('skills')} onTraining={() => setReiter('training')} onUmkleide={() => setUmkleide(true)} />}
              {reiter === 'spieler' && s && umkleide && <Umkleide key={stand} spieler={s} frei={d.outfits} kopfFrei={d.kopf} stand={{ ...d.erfolge, rang: d.rang }} dunkel={dunkel} onZurueck={() => setUmkleide(false)} onGesichert={() => { toast('Gespeichert'); laden(); }} />}
              {reiter === 'training' && <Tennis eingebettet onTrainingspunkt={laden} onAufPlatz={setAufPlatz} tourSpieler={s} wocheHoechstens={d.woche.hoechstens} kopf={<TrainingKopf d={d} onAnlegen={() => setReiter('spieler')} />} />}
              {reiter === 'skills' && s && <Skills spieler={s} punkteFrei={d.punkteFrei} coach={d.trainer} wocheHoechstens={d.woche.hoechstens} onNeu={laden} />}
              {reiter === 'turniere' && <Turniere stand={stand} spieler={!!s} onSpiel={spielOeffnen} onProfil={setProfil} onNeu={laden} />}
              {reiter === 'rangliste' && <Rangliste stand={stand} punkte={d.ranglistenPunkte} onProfil={setProfil} onNeu={laden} />}
              {reiter === 'pflege' && darfPflegen && <Pflege onGeaendert={laden} />}
            </div>
          </>
        )}
        {profil && <Gegnerprofil key={profil} wer={profil} dunkel={dunkel} onClose={() => setProfil(null)} onSpiel={(id) => { setProfil(null); spielOeffnen(id); }} />}
      </div>
      {spiel && <Buehne v={spiel} onZu={spielZu} />}
      {hilfe && <TourHilfe onClose={() => setHilfe(false)} />}
    </AppPage>
  );
}
