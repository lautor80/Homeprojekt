import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Dialog, Icon, Input, Label, MessageStrip, ObjectStatus, Option, RatingIndicator, Select, StepInput, Switch, Title } from '@ui5/webcomponents-react';
import { api, ApiError } from '@core/api';
import { AppPage, Eingebettet } from '@core/components/AppPage';
import { FussLeiste } from '@core/components/DialogFuss';
import { useRestHoehe } from '@core/components/restHoehe';
import { DIALOG_BREITE, useKlein } from '@core/geraet';
import { useSession } from '@core/session';
import { toast } from '@core/toast';
import { TCO } from '../util';
import { ANLEITUNG } from './anleitung';
import { AnleitungSeite, SchwerpunktRegeln } from './Anleitung';
import { NOTEN, type Bilanz, type Note } from './logik/coach';
import { GRADE, GRAD_IDS, gradNr, type GradId } from './logik/grad';
import { BELAEGE, type BelagId } from './logik/platz';
import type { Modus, Spiel, SpielOpt } from './logik/spiel';
import { GEGNER, STILE, type Profil, type StilId } from './logik/spieler';
import { FORM_IDS, SPIELFORMEN, type FormId } from './logik/spielformen';
import { DURCHGAENGE, UEBUNGEN, uebungsGegner, type Uebung } from './logik/uebungen';
import { FORMATE, type FormatId } from './logik/zaehlen';
import { Platz } from './Platz';
import { ZEITEN, vorgabe, zusammen, type Speicher, type Zeit } from './speicher';
import { handName, stilName } from './tour/geschlecht';
import { cpuFrau, profil as tourProfil, type TourSpieler } from './tour/regeln';
import './tennis.css';

/**
 * Rollt die Spielfläche so weit nach oben, wie es geht, und liefert, wo sie am Bildschirm sichtbar beginnt (px). Ein
 * stehender Seitenkopf liegt über dem gerollten Inhalt: Dann beginnt die Fläche erst unter ihm.
 */
function unterKopfRollen(e: HTMLElement): number {
  let abstand = 0, oben = 0;
  // Der Rollbereich der Seite liegt im Schatten-DOM und beginnt über dem stehenden Kopf: Abstand (scroll-margin) so lange
  // vergrößern, bis die Oberkante der Fläche wirklich zu sehen ist
  for (let i = 0; i < 4; i++) {
    e.style.scrollMarginTop = `${abstand}px`;
    e.scrollIntoView({ block: 'start' });
    const r = e.getBoundingClientRect(), x = r.left + Math.min(24, r.width / 2);
    let frei = Math.max(0, r.top);
    for (let y = frei + 1; y < r.top + 240; y += 4) { const el = document.elementFromPoint(x, y); if (el && e.contains(el)) { frei = y - 1; break; } }
    oben = Math.max(0, r.top);
    if (frei - r.top <= 4) break;
    abstand += Math.ceil(frei - r.top);
  }
  return oben;
}

/**
 * Tennissimulator – Reiter „Training“ der Club-Tour (`eingebettet`): Taktik am Bildschirm üben. Match gegen Gegner mit eigenem Spielstil, Coaching (der Coach hält vor
 * jedem Schlag an und zeigt die guten Lösungen) und Training (Übungen zu typischen Spielsituationen). Bewertet wird die
 * Entscheidung, nicht das Ergebnis. Läuft ganz im Browser; das Portal merkt nur Profil, Einstellungen und Übungsstände.
 * Eingebettet gibt es keinen eigenen Seitenrahmen: Der Ton steht in einer Kopfzeile, ein laufendes Spiel nutzt die Resthöhe
 * des Fensters. `onTrainingspunkt` meldet der Club-Tour, dass eine Übung einen Trainingspunkt gebracht hat.
 * Eingebettet gibt es kein eigenes „Mein Profil“: Die Figur ist der Tour-Spieler (`tourSpieler`) – Name, Hand, Rückhand,
 * Spielstil, Stärken aus den Fähigkeiten (`profil()` der Club-Tour, ausgeruht und in normaler Form) und sein Aussehen. Ohne
 * Tour-Spieler übt man mit einer Standardfigur; `kopf` zeigt die Club-Tour über der Startseite (Hinweis „Spieler anlegen“
 * oder der Spruch des eigenen Coachs). Das gespeicherte Profil aus tco.tennis_stand gilt nur noch ohne Einbettung.
 * Schwierigkeitsgrad (Einsteiger, Fortgeschritten, Profi) für alle drei Spielarten: auf der Startseite gewählt, je Benutzer
 * gemerkt. Die Anleitung (`anleitung.ts`) startet beim ersten Besuch von selbst und jederzeit über den Knopf „Anleitung“.
 */
const MODI: Record<Modus, { name: string; text: string; icon: string }> = {
  training: { name: 'Training', text: 'Übungen zu typischen Spielsituationen. Du entscheidest in Ruhe, der Coach bewertet die Schlüsselentscheidung.', icon: 'learning-assistant' },
  coach: { name: 'Coaching', text: 'Ein Match mit dem Coach an deiner Seite: Er hält vor jedem Schlag an, zeigt Zielzonen und begründet seine Empfehlung.', icon: 'lightbulb' },
  match: { name: 'Match', text: 'Freies Spiel gegen einen Gegner deiner Wahl. Der Coach bewertet im Hintergrund und wertet am Ende aus.', icon: 'competitor' },
};
/** Reiter der Startseite: die drei Spielarten und die Spielformen aus dem Vereinstraining */
type Ansicht = Modus | 'form';
const ANSICHTEN: Record<Ansicht, { name: string; text: string; icon: string }> = {
  training: MODI.training,
  form: { name: 'Spielformen', text: 'Spiele aus dem Vereinstraining mit eigener Zählweise: Die 8, die lacht, 5 up 5 down, 11er und Bestätigen.', icon: 'group' },
  coach: MODI.coach, match: MODI.match,
};
const STAERKEN: [keyof Pick<Profil, 'vorhand' | 'rueckhand' | 'laufen' | 'netz' | 'aufschlag'>, string][] = [['vorhand', 'Vorhand'], ['rueckhand', 'Rückhand'], ['laufen', 'Laufen'], ['netz', 'Netzspiel'], ['aufschlag', 'Aufschlag']];
const STUFE = ['sehr schwach', 'eher schwach', 'normal', 'eher stark', 'sehr stark'];
interface Ergebnis { opt: SpielOpt; bilanz: Bilanz; titel: string; text: string; sterne: number | null; schnitt: number }

export function Tennis({ eingebettet = false, onTrainingspunkt, onAufPlatz, tourSpieler = null, kopf, wocheHoechstens = 6 }: {
  eingebettet?: boolean; onTrainingspunkt?: () => void; /** meldet, ob gerade gespielt wird (die Club-Tour kürzt dann auf dem Handy den Seitenkopf) */ onAufPlatz?: (an: boolean) => void; /** eingebettet: der Tour-Spieler als eigene Figur */ tourSpieler?: TourSpieler | null; /** eingebettet: Inhalt über der Startseite */ kopf?: ReactNode;
  /** Trainingspunkte je Woche aus Übungen (Club-Tour: 6, mit dem passenden Coach 7) */ wocheHoechstens?: number;
}) {
  const { me } = useSession();
  const [d, setD] = useState<Speicher | null>(null);
  const [modus, setModus] = useState<Ansicht>('training');
  const [spiel, setSpiel] = useState<{ opt: SpielOpt; nr: number } | null>(null);
  const [ergebnis, setErgebnis] = useState<Ergebnis | null>(null);
  const [profil, setProfil] = useState<'ich' | 'gegner' | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  /** Anleitung: laufender Schritt (null: keine Anleitung) */
  const [anl, setAnl] = useState<number | null>(null);
  const [regeln, setRegeln] = useState(false);
  const aufPlatz = !!spiel || (anl !== null && !!ANLEITUNG[anl]?.platz);
  const { ref, hoehe } = useRestHoehe<HTMLDivElement>([aufPlatz], { unten: eingebettet ? 32 : 12, min: 360 });
  // Handy: Der Platz füllt fast den ganzen Bildschirm (Kopf der Seite rollt weg), damit Spielstand, Coach und Schlagwahl
  // über und unter dem Platz stehen und nichts die Sicht versperrt
  const klein = useKlein();
  const [oben, setOben] = useState<number | null>(null);
  const platzHoehe = klein && oben !== null ? Math.max(360, window.innerHeight - oben - 8) : hoehe;
  useEffect(() => { onAufPlatz?.(aufPlatz); return () => onAufPlatz?.(false); }, [aufPlatz, onAufPlatz]);
  useEffect(() => {
    if (!klein || !aufPlatz) { setOben(null); return; }
    // erst nach dem Kürzen des Seitenkopfs messen (zweimal, falls der Kopf noch nachrückt): Fläche direkt unter den
    // stehenden Kopf der Seite rollen und die Resthöhe des Bildschirms nehmen
    const messen = () => { const e = ref.current; if (e) setOben(unterKopfRollen(e)); };
    const t = [window.setTimeout(messen, 80), window.setTimeout(messen, 600)];
    return () => t.forEach((x) => window.clearTimeout(x));
  }, [klein, aufPlatz, ref]);
  const name = me.user.vorname || me.user.displayName || 'Du';
  const verein = String(me.settings['org.name'] ?? 'Tennisclub');

  useEffect(() => {
    // beim ersten Besuch (noch keine Anleitung gesehen) startet die Anleitung von selbst
    api.get<{ daten: Partial<Speicher> | null }>(`${TCO}/tennis`).then((r) => { const neu = zusammen(name, r.daten); setD(neu); if (!neu.tutorial) setAnl(0); })
      .catch((e) => { setFehler(`Dein Stand konnte nicht geladen werden: ${(e as Error).message}`); setD(zusammen(name, null)); });
  }, [name]);
  const sichern = (neu: Speicher) => {
    setD(neu);
    api.put(`${TCO}/tennis`, { daten: neu }).catch((e) => toast(`Nicht gespeichert: ${(e as Error).message}`));
  };
  const gegnerListe = useMemo(() => [...GEGNER, ...(d?.eigener ? [{ id: 'eigener', ...d.eigener }] : [])], [d?.eigener]);
  /** eigene Seite oder – im Reiter der Club-Tour – nur Kopfzeile und Inhalt (Baustein „Eingebettet“ des Seitenrahmens) */
  const rahmen = (inhalt: ReactNode, untertitel?: string, knoepfe?: ReactNode) => {
    const seite = <AppPage title="Tennissimulator" subtitle={klein && aufPlatz ? undefined : untertitel} actions={knoepfe}>{inhalt}</AppPage>;
    return eingebettet ? <Eingebettet>{seite}</Eingebettet> : seite;
  };
  if (!d) return rahmen(<div />);
  const gegner = gegnerListe.find((g) => g.id === d.einst.gegner) ?? GEGNER[0];
  // eigene Figur: in der Club-Tour der Tour-Spieler (ohne ihn eine Standardfigur), sonst das gespeicherte Profil
  const ich: Profil = !eingebettet ? d.profil : tourSpieler ? tourProfil(tourSpieler) : vorgabe(name).profil;
  const einst = (e: Partial<Speicher['einst']>) => sichern({ ...d, einst: { ...d.einst, ...e } });
  const starten = (m: Modus, uebung?: Uebung, form?: FormId) => {
    setErgebnis(null);
    setSpiel({ opt: { modus: m, ich, gegner, belag: d.einst.belag, format: d.einst.format, uebung, form, grad: d.einst.grad }, nr: Date.now() });
  };
  const fertig = (s: Spiel) => {
    const o = s.o, b = s.bilanz();
    if (o.uebung) {
      const alt = d.uebungen[o.uebung.id], st = s.sterne;
      // gemerkt wird auch der höchste Schwierigkeitsgrad, auf dem die Übung mit mindestens zwei Sternen gelang
      const g = Math.max(alt?.grad ?? -1, st >= 2 ? gradNr(o.grad ?? 'einsteiger') : -1);
      sichern({ ...d, uebungen: { ...d.uebungen, [o.uebung.id]: { beste: Math.max(alt?.beste ?? 0, s.schnitt), sterne: Math.max(alt?.sterne ?? 0, st), versuche: (alt?.versuche ?? 0) + 1, ...(g >= 0 ? { grad: g } : {}) } } });
      setErgebnis({ opt: o, bilanz: b, titel: o.uebung.name, text: `${s.gewonnen} von ${DURCHGAENGE} Punkten gewonnen`, sterne: st, schnitt: s.schnitt });
      // Club-Tour: Übungen bringen Trainingspunkte. Ob es einen Punkt gibt (Sterne, Wochengrenze, einmal je Übung und Tag), entscheidet der Server.
      if (st >= 1) {
        api.post<{ punkt: boolean; gesammelt: number }>(`${TCO}/tour/training`, { uebung: o.uebung.id, sterne: st })
          .then((r) => { if (r.punkt) { toast(`Club-Tour: +1 Trainingspunkt (${r.gesammelt} von ${wocheHoechstens} in dieser Woche)`, 5000); onTrainingspunkt?.(); } })
          .catch((e) => {
            // Wer keinen Tour-Spieler anlegen kann (oder das Recht gerade verloren hat), übt einfach ohne Trainingspunkte weiter
            if (e instanceof ApiError && [403, 404, 409].includes(e.status)) return;
            toast(`Der Trainingspunkt für die Club-Tour wurde nicht gemeldet: ${(e as Error).message}`, 7000);
          });
      }
    } else {
      const sieg = s.stand.sieger === 0, satz = `${o.form ? `${SPIELFORMEN[o.form].name} ` : ''}${s.stand.saetze.map((x) => `${x[0]}:${x[1]}`).join(' ')}`;
      sichern({ ...d, spiele: [{ am: new Date().toISOString(), modus: o.modus as 'match' | 'coach', gegner: s.gegner.name, ergebnis: satz, sieg, taktik: s.schnitt }, ...d.spiele].slice(0, 30) });
      setErgebnis({ opt: o, bilanz: b, titel: sieg ? `Sieg gegen ${s.gegner.name}` : `Niederlage gegen ${s.gegner.name}`, text: satz, sterne: null, schnitt: s.schnitt });
    }
    setSpiel(null);
  };

  const anlEnde = () => { setAnl(null); if (!d.tutorial) sichern({ ...d, tutorial: true }); };
  const anlWeiter = () => setAnl((n) => (n === null || n >= ANLEITUNG.length - 1 ? n : n + 1));
  if (anl !== null && !spiel) {
    const sch = ANLEITUNG[anl], pl = sch.platz;
    if (pl) {
      return rahmen(
        <div ref={ref} className="tco-tennis-flaeche" style={{ height: platzHoehe }}>
          <Platz key={`anleitung-${anl}`} opt={{ modus: 'training', ich, gegner: uebungsGegner(pl.uebung), belag: d.einst.belag, format: 'kurz', uebung: pl.uebung, grad: pl.grad }} zeit="halt" ton={d.einst.ton} verein={verein}
                 aussehen={eingebettet ? tourSpieler?.aussehen ?? null : undefined}
                 lektion={{ schritt: `Schritt ${anl + 1} von ${ANLEITUNG.length}`, titel: sch.titel, text: pl.aufgabe, kurz: pl.kurz, ziel: pl.ziel, geschafft: pl.geschafft }}
                 onLektion={anlWeiter} onFertig={anlWeiter} onAbbruch={anlEnde} />
        </div>,
        `Anleitung: ${sch.titel}`,
      );
    }
    return rahmen(<AnleitungSeite nr={anl} onWeiter={anlWeiter} onZurueck={() => setAnl(Math.max(0, anl - 1))} onEnde={anlEnde} />, 'Anleitung');
  }
  if (spiel) {
    return rahmen(
      <div ref={ref} className="tco-tennis-flaeche" style={{ height: platzHoehe }}>
        <Platz key={spiel.nr} opt={spiel.opt} zeit={d.einst.zeit} ton={d.einst.ton} verein={verein} aussehen={eingebettet ? tourSpieler?.aussehen ?? null : undefined} onFertig={fertig} onAbbruch={() => setSpiel(null)} />
      </div>,
      spiel.opt.uebung ? `Training: ${spiel.opt.uebung.name}` : `${spiel.opt.form ? SPIELFORMEN[spiel.opt.form].name : MODI[spiel.opt.modus].name} gegen ${gegner.name}`,
    );
  }
  const sterneGesamt = UEBUNGEN.reduce((a, u) => a + (d.uebungen[u.id]?.sterne ?? 0), 0);
  return rahmen(
    <>
      {fehler && <MessageStrip design="Critical" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {eingebettet && kopf}
      {ergebnis && <Auswertung e={ergebnis} onNochmal={() => starten(ergebnis.opt.modus, ergebnis.opt.uebung, ergebnis.opt.form)} onZu={() => setErgebnis(null)} />}
      <div className="tco-tennis-start">
        <div className="tco-tennis-modi" role="tablist" aria-label="Spielart">
          {(Object.keys(ANSICHTEN) as Ansicht[]).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={modus === m} className="tco-tennis-modus" onClick={() => setModus(m)}>
              <Icon name={ANSICHTEN[m].icon} /><b>{ANSICHTEN[m].name}</b><span>{ANSICHTEN[m].text}</span>
            </button>
          ))}
        </div>

        <section className="tco-tennis-block">
          <Title level="H5">Schwierigkeitsgrad <span className="portal-muted portal-small">gilt für alle Spielarten</span></Title>
          <div className="tco-tennis-grade" role="radiogroup" aria-label="Schwierigkeitsgrad">
            {GRAD_IDS.map((g: GradId) => (
              <button key={g} type="button" role="radio" aria-checked={d.einst.grad === g} className="tco-tennis-grad" onClick={() => einst({ grad: g })}>
                <b>{GRADE[g].name} <span>· {GRADE[g].kurz}</span></b><span>{GRADE[g].text}</span>
              </button>
            ))}
          </div>
        </section>

        {modus === 'training' ? (
          <section className="tco-tennis-block">
            <Title level="H5">Übungen <span className="portal-muted portal-small">{sterneGesamt} von {UEBUNGEN.length * 3} Sternen</span></Title>
            <p className="portal-muted">Jede Übung hat einen Schwerpunkt. Dein Partner hält sich den ganzen Ballwechsel daran. Verlässt du ihn, ist der Punkt weg. <Button design="Transparent" onClick={() => setRegeln(true)}>Alle Regeln ansehen</Button></p>
            <div className="tco-tennis-uebungen">
              {UEBUNGEN.map((u) => {
                const st = d.uebungen[u.id];
                return (
                  <div key={u.id} className="tco-tennis-uebung">
                    <div><b>{u.name}</b><span className="portal-muted portal-small"> · {u.kurz} · Stufe {u.stufe}</span></div>
                    <p>{u.text}</p>
                    <p className="portal-small"><b>Schwerpunkt {u.schwerpunkt.name}:</b> {u.schwerpunkt.regel}</p>
                    <div className="tco-tennis-uebung__fuss">
                      <RatingIndicator readonly max={3} value={st?.sterne ?? 0} accessibleName={`${st?.sterne ?? 0} von 3 Sternen`} />
                      <span className="portal-muted portal-small">{st ? `Bestwert ${st.beste} · ${st.versuche}× gespielt${st.grad !== undefined && GRAD_IDS[st.grad] ? ` · geschafft als ${GRADE[GRAD_IDS[st.grad]].name}` : ''}` : 'noch nicht gespielt'}</span>
                      <Button design="Emphasized" onClick={() => starten('training', u)}>Üben</Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="tco-tennis-block">
            {modus === 'form' && (
              <><Title level="H5">Spielformen</Title>
                <p className="portal-muted">Ohne Aufschlag: Ihr spielt den Ball abwechselnd ruhig ein, danach läuft der Ballwechsel. Wähle unten Gegner und Platz und starte ein Spiel. Der Coach zeigt Empfehlungen, wenn du die Lampe einschaltest.</p>
                <div className="tco-tennis-uebungen">
                  {FORM_IDS.map((f) => (
                    <div key={f} className="tco-tennis-uebung">
                      <div><b>{SPIELFORMEN[f].name}</b><span className="portal-muted portal-small"> · {SPIELFORMEN[f].kurz}</span></div>
                      <p>{SPIELFORMEN[f].text}</p>
                      <ul className="portal-small">{SPIELFORMEN[f].regeln.map((x) => <li key={x}>{x}</li>)}</ul>
                      <div className="tco-tennis-uebung__fuss"><Button design="Emphasized" accessibleName={`${SPIELFORMEN[f].name} spielen`} onClick={() => starten('coach', undefined, f)}>Spielen</Button></div>
                    </div>
                  ))}
                </div></>
            )}
            <Title level="H5">Gegner</Title>
            <div className="tco-tennis-gegner" role="radiogroup" aria-label="Gegner">
              {gegnerListe.map((g) => (
                <button key={g.id} type="button" role="radio" aria-checked={g.id === gegner.id} className="tco-tennis-gegner__karte" onClick={() => einst({ gegner: g.id })}>
                  <b>{g.name}</b><span>LK {g.lk} · {stilName(g.stil, cpuFrau(g.name))}{g.hand === 'links' ? ` · ${handName('links', cpuFrau(g.name))}` : ''}</span><small>{STILE[g.stil].text}</small>
                </button>
              ))}
              <button type="button" className="tco-tennis-gegner__karte tco-tennis-gegner__karte--neu" onClick={() => setProfil('gegner')}>
                <b>{d.eigener ? 'Eigenen Gegner ändern' : 'Eigenen Gegner anlegen'}</b><small>Stell dir deinen nächsten Gegner zusammen, zum Beispiel vor einem Medenspiel.</small>
              </button>
            </div>
            <p className="portal-muted"><b>So spielst du gegen {gegner.name}:</b> {STILE[gegner.stil].tipp}</p>
            <div className="tco-tennis-wahl">
              <div><Label for="tn-belag">Platz</Label>
                <Select id="tn-belag" onChange={(e) => einst({ belag: e.detail.selectedOption.dataset.id as BelagId })}>
                  {(Object.keys(BELAEGE) as BelagId[]).map((b) => <Option key={b} data-id={b} selected={d.einst.belag === b}>{BELAEGE[b].name}</Option>)}
                </Select></div>
              {modus !== 'form' && <div><Label for="tn-format">Länge</Label>
                <Select id="tn-format" onChange={(e) => einst({ format: e.detail.selectedOption.dataset.id as FormatId })}>
                  {(Object.keys(FORMATE) as FormatId[]).map((f) => <Option key={f} data-id={f} selected={d.einst.format === f} additionalText={FORMATE[f].text}>{FORMATE[f].name}</Option>)}
                </Select></div>}
              {modus === 'match' && <div><Label for="tn-zeit">Zeit zum Entscheiden</Label>
                <Select id="tn-zeit" onChange={(e) => einst({ zeit: e.detail.selectedOption.dataset.id as Zeit })}>
                  {(Object.keys(ZEITEN) as Zeit[]).map((x) => <Option key={x} data-id={x} selected={d.einst.zeit === x} additionalText={ZEITEN[x].text}>{ZEITEN[x].name}</Option>)}
                </Select></div>}
              {modus !== 'form' && <Button design="Emphasized" icon="play" onClick={() => starten(modus)}>{MODI[modus].name} starten</Button>}
            </div>
            {d.spiele.length > 0 && (
              <><Title level="H6">Letzte Spiele</Title>
                <ul className="tco-tennis-spiele">
                  {d.spiele.slice(0, 5).map((s, i) => (
                    <li key={i}><ObjectStatus state={s.sieg ? 'Positive' : 'Negative'}>{s.sieg ? 'Sieg' : 'Niederlage'}</ObjectStatus> {s.ergebnis} gegen {s.gegner}
                      <span className="portal-muted portal-small"> · {s.modus === 'coach' ? 'Coaching' : 'Match'} · Taktik-Wert {s.taktik} · {new Date(s.am).toLocaleDateString('de-DE')}</span></li>
                  ))}
                </ul></>
            )}
          </section>
        )}

        <section className="tco-tennis-block tco-tennis-so">
          <Title level="H5">So spielst du</Title>
          <ol>
            <li><b>Schlag wählen:</b> Topspin, Druckschlag, Slice, Stopp oder Lob (Tasten 1 bis 5).</li>
            <li><b>Ziel antippen:</b> auf die Hälfte des Gegners. Laufen und Treffen übernimmt deine Figur.</li>
            <li><b>Ans Netz:</b> einschalten, wenn du dem Ball nachrücken willst (Leertaste).</li>
            <li><b>Stellung:</b> Fliegt der Ball zum Gegner, tippst du auf deine Hälfte, wohin du dich stellst.</li>
            <li><b>Fortgeschritten und Profi:</b> Du triffst selbst (auf den Platz oder den Kreis tippen, Leertaste), als Profi läufst du auch selbst los (eigene Hälfte antippen, Pfeiltasten).</li>
          </ol>
          <div className="tco-tennis-zeile" style={{ justifyContent: 'flex-start' }}><Button icon="sys-help" onClick={() => setAnl(0)}>Anleitung am Platz starten</Button></div>
          <p className="portal-muted">Der Coach bewertet deine Entscheidung, nicht das Ergebnis: Ein guter Plan bleibt gut, auch wenn der Ball knapp im Aus landet.</p>
        </section>
      </div>
      {regeln && (
        <Dialog open headerText="Schwerpunkte der Übungen" onClose={() => setRegeln(false)} style={{ width: DIALOG_BREITE.L }} footer={<FussLeiste endContent={<Button design="Emphasized" onClick={() => setRegeln(false)}>Schließen</Button>} />}>
          <SchwerpunktRegeln />
        </Dialog>
      )}
      {profil && <ProfilDialog art={profil} p={profil === 'ich' ? d.profil : d.eigener ?? { ...GEGNER[3], name: 'Mein Gegner' }} onClose={() => setProfil(null)}
                               onLoeschen={profil === 'gegner' && d.eigener ? () => { sichern({ ...d, eigener: null, einst: { ...d.einst, gegner: d.einst.gegner === 'eigener' ? 'bruno' : d.einst.gegner } }); setProfil(null); } : undefined}
                               onSichern={(p) => { sichern(profil === 'ich' ? { ...d, profil: p } : { ...d, eigener: p, einst: { ...d.einst, gegner: 'eigener' } }); setProfil(null); }} />}
    </>,
    'Taktik üben: Du entscheidest, die Figur läuft und schlägt',
    <><Button icon="sys-help" onClick={() => setAnl(0)}>Anleitung</Button>{!eingebettet && <Button icon="customer" onClick={() => setProfil('ich')}>Mein Profil</Button>}<Label for="tn-ton" showColon={false}>Ton</Label><Switch id="tn-ton" checked={d.einst.ton} onChange={(e) => einst({ ton: e.target.checked })} accessibleName="Ton" tooltip="Ton an oder aus" /></>,
  );
}

function Auswertung({ e, onNochmal, onZu }: { e: Ergebnis; onNochmal: () => void; onZu: () => void }) {
  const b = e.bilanz, n = Math.max(1, b.schlaege);
  return (
    <section className="tco-tennis-block tco-tennis-auswertung" aria-label="Auswertung">
      <div className="tco-tennis-auswertung__kopf">
        <div><Title level="H4">{e.titel}</Title><span className="portal-muted">{e.text}</span></div>
        <div className="tco-tennis-wert"><b>{b.schlaege ? e.schnitt : '–'}</b><span>Taktik-Wert</span></div>
        {e.sterne !== null && <RatingIndicator readonly max={3} value={e.sterne} accessibleName={`${e.sterne} von 3 Sternen`} />}
      </div>
      {b.schlaege > 0 && (
        <div className="tco-tennis-noten" role="img" aria-label={(Object.keys(NOTEN) as Note[]).map((k) => `${NOTEN[k].name}: ${b.noten[k]}`).join(', ')}>
          {(Object.keys(NOTEN) as Note[]).filter((k) => b.noten[k] > 0).map((k) => <div key={k} data-note={k} style={{ flexGrow: b.noten[k] / n }}><b>{b.noten[k]}</b> {NOTEN[k].name}</div>)}
        </div>
      )}
      <Title level="H6">Das nimmst du mit</Title>
      <ul>{b.hinweise.map((h, i) => <li key={i}>{h}</li>)}</ul>
      {e.opt.uebung && <p><b>Merksatz:</b> {e.opt.uebung.merksatz}</p>}
      <div className="tco-tennis-zeile"><Button design="Emphasized" onClick={onNochmal}>Noch einmal</Button><Button onClick={onZu}>Schließen</Button></div>
      <span className="portal-muted portal-small">{b.schlaege} Entscheidungen bewertet. Der Taktik-Wert (0 bis 100) sagt, wie nah deine Wahl an der besten Lösung war. {e.opt.uebung ? 'Ab 50 gibt es einen Stern, ab 70 zwei, ab 85 drei.' : ''} Gespielt als {GRADE[e.opt.grad ?? 'einsteiger'].name}.</span>
    </section>
  );
}

function ProfilDialog({ art, p, onSichern, onLoeschen, onClose }: { art: 'ich' | 'gegner'; p: Profil; onSichern: (p: Profil) => void; onLoeschen?: () => void; onClose: () => void }) {
  const [v, setV] = useState<Profil>(p);
  return (
    <Dialog open headerText={art === 'ich' ? 'Mein Profil' : 'Eigener Gegner'} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>{onLoeschen && <Button design="Negative" onClick={onLoeschen}>Löschen</Button>}<Button design="Emphasized" disabled={!v.name.trim()} onClick={() => onSichern({ ...v, name: v.name.trim().slice(0, 30) })}>Speichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <div className="tco-tennis-form">
        <p className="portal-muted">{art === 'ich' ? 'Stell die Figur so ein, wie du selbst spielst. Dann passen die Empfehlungen des Coachs zu deinen Schlägen.' : 'Bau dir den Gegner, auf den du dich vorbereiten willst: Spielstärke, Spielstil, Stärken und Schwächen.'}</p>
        <Label for="tp-name" required>Name</Label>
        <Input id="tp-name" value={v.name} maxlength={30} onInput={(e) => setV({ ...v, name: e.target.value })} />
        <Label for="tp-lk">Leistungsklasse (25 = Einsteiger, 1 = sehr stark)</Label>
        <StepInput id="tp-lk" min={1} max={25} value={v.lk} onChange={(e) => setV({ ...v, lk: Math.max(1, Math.min(25, Math.round(e.target.value ?? 15))) })} />
        <Label for="tp-hand">Schlaghand</Label>
        <Select id="tp-hand" onChange={(e) => setV({ ...v, hand: e.detail.selectedOption.dataset.id as Profil['hand'] })}>
          <Option data-id="rechts" selected={v.hand === 'rechts'}>Rechtshänder</Option><Option data-id="links" selected={v.hand === 'links'}>Linkshänder</Option>
        </Select>
        {art === 'gegner' && <><Label for="tp-stil">Spielstil</Label>
          <Select id="tp-stil" onChange={(e) => setV({ ...v, stil: e.detail.selectedOption.dataset.id as StilId })}>
            {(Object.keys(STILE) as StilId[]).map((s) => <Option key={s} data-id={s} selected={v.stil === s} additionalText={STILE[s].text}>{STILE[s].name}</Option>)}
          </Select></>}
        {STAERKEN.map(([k, text]) => (
          <div key={k} className="tco-tennis-form__zeile"><Label for={`tp-${k}`}>{text}</Label>
            <Select id={`tp-${k}`} onChange={(e) => setV({ ...v, [k]: Number(e.detail.selectedOption.dataset.id) })}>
              {STUFE.map((s, i) => <Option key={i} data-id={String(i - 2)} selected={v[k] === i - 2}>{s}</Option>)}
            </Select></div>
        ))}
      </div>
    </Dialog>
  );
}
