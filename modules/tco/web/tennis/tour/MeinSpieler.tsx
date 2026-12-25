import { useState } from 'react';
import { Button, Label, MessageStrip, Option, RatingIndicator, Select } from '@ui5/webcomponents-react';
import type { PlanId } from '../logik/spieler';
import { datum, fehlerText, STATUS_TEXT, tagKurz, termin, tourApi, wocheKurz, zahl, type EchtZeile, type SpielKurz, type TourStand, type TurnierKurz } from './api';
import { handName, istFrau, meinSpieler, stilName } from './geschlecht';
import { FigurVorschau } from './FigurVorschau';
import { BAUM, ECHT_WOCHE, FORM_MAX, GRUPPEN, HOECHST_WERT, PLAENE, TRAINER, TRAINER_SPERRE_TAGE, WERT_NAME, ZUEGE, gruppeVon, preis, sterne, staerke, werteMitSkills, type GruppeId, type TourSpieler, type TrainerId, type WertId } from './regeln';
import { Balken, Karte, KatMarke } from './teile';

const punkte = (n: number) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;

/** Anmelden, Abmelden und Matchplan eines Turniers – auf „Mein Spieler“ und im Reiter „Turniere“ */
export function TurnierMeldung({ t, onGeaendert }: { t: TurnierKurz; onGeaendert: () => void }) {
  const [plan, setPlan] = useState<PlanId>(t.meinPlan ?? 'sicher');
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const id = t.id, offen = t.status === 'anmeldung', planbar = !!id && (offen || (t.status === 'laeuft' && t.ichGemeldet));
  const tun = (was: string, aufruf: () => Promise<unknown>) => {
    setLaeuft(true); setFehler(null);
    aufruf().then(onGeaendert).catch((e) => setFehler(`${was}: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  const feldId = `tt-plan-${t.woche}`;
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
          <div className="tco-tour-feld">
            <Label for={feldId}>{t.status === 'laeuft' ? 'Matchplan für deine nächste Runde' : 'Matchplan'}</Label>
            <Select id={feldId} disabled={laeuft} onChange={(e) => setPlan(e.detail.selectedOption.dataset.id as PlanId)}>
              {(Object.keys(PLAENE) as PlanId[]).map((p) => <Option key={p} data-id={p} selected={plan === p}>{PLAENE[p].name}</Option>)}
            </Select>
            <span className="tco-tour-leise tco-tour-klein">{PLAENE[plan].text}</span>
          </div>
          <div className="tco-tour-zeile">
            {!t.ichGemeldet
              ? <Button design="Emphasized" disabled={laeuft} onClick={() => tun('Anmelden hat nicht geklappt', () => tourApi.melden(id, plan))}>Anmelden</Button>
              : <Button design="Emphasized" disabled={laeuft || plan === t.meinPlan} onClick={() => tun('Der Matchplan wurde nicht gespeichert', () => tourApi.melden(id, plan))}>Matchplan speichern</Button>}
            {t.ichGemeldet && offen && <Button disabled={laeuft} onClick={() => tun('Abmelden hat nicht geklappt', () => tourApi.abmelden(id))}>Abmelden</Button>}
          </div>
          <span className="tco-tour-leise tco-tour-klein">Gespielt wird nach diesem Plan, auch wenn du nicht zuschaust. Vor jeder eigenen Runde kannst du den Plan bis zum Spielbeginn ändern.</span>
        </>
      )}
      {!planbar && t.status === 'geplant' && <span className="tco-tour-leise">Die Anmeldung öffnet in der Woche davor.</span>}
      {!planbar && offen && <span className="tco-tour-leise">Die Anmeldung ist noch nicht freigeschaltet. Schau später noch einmal vorbei.</span>}
      {t.status === 'laeuft' && !t.ichGemeldet && <span className="tco-tour-leise">Die Anmeldung ist geschlossen. Du kannst bei den Spielen zuschauen.</span>}
      {t.meinErgebnis && <span>Dein Ergebnis: <b>{t.meinErgebnis.runde}</b> · {punkte(t.meinErgebnis.punkte)}</span>}
      {t.sieger && <span className="tco-tour-leise">Sieger: {t.sieger}</span>}
    </div>
  );
}

/** Gegner und Zeit des eigenen nächsten Spiels */
function MeinSpiel({ s, frau, onSpiel }: { s: SpielKurz; frau: boolean; onSpiel: (id: string) => void }) {
  const gegner = s.a?.ich ? s.b : s.a, name = gegner ? `${gegner.name}${gegner.cpu ? ' (Computer)' : ''}` : 'Gegner steht noch nicht fest';
  return (
    <Karte titel="Dein nächstes Spiel" className="tco-tour-spielkarte" rechts={s.status === 'laeuft' ? <span className="tco-tour-marke" data-art="live">Live</span> : undefined}>
      <b>{gegner ? `Gegen ${name}` : name}</b>
      <span className="tco-tour-leise">{s.status === 'offen' ? `Beginnt am ${termin(s.termin)}` : s.status === 'laeuft' ? 'Das Spiel läuft gerade. Du steigst mitten im Spiel ein.' : `Gespielt am ${termin(s.termin)}. Du kannst es dir noch einmal ansehen.`}</span>
      {s.status === 'offen'
        ? <span className="tco-tour-leise tco-tour-klein">{meinSpieler(frau, 'Dein')} tritt von selbst an. Du musst nicht dabei sein.</span>
        : <div className="tco-tour-zeile"><Button design="Emphasized" icon="play" onClick={() => onSpiel(s.id)}>Zum Spiel</Button></div>}
    </Karte>
  );
}

const ACHSEN: [string, WertId[]][] = [
  ['Aufschlag', ['aufschlag']], ['Return', ['return']], ['Vorhand', ['vorhand', 'topspin']], ['Rückhand', ['rueckhand', 'slice']],
  ['Laufarbeit', ['tempo', 'beinarbeit']], ['Ausdauer', ['ausdauer', 'erholung']], ['Kopf', ['nerven', 'uebersicht', 'taktik', 'kampfgeist', 'konzentration']], ['Netz', ['volley', 'stopp']],
];
/** Netzdiagramm: acht Achsen aus den Fähigkeiten, Skala 4 bis 22 */
function Netzdiagramm({ s }: { s: TourSpieler }) {
  const w = werteMitSkills(s), n = ACHSEN.length, R = 78, M = 130;
  const werte = ACHSEN.map(([name, ids]) => ({ name, v: ids.reduce((a, i) => a + w[i], 0) / ids.length }));
  const ort = (i: number, r: number): [number, number] => { const a = (i / n) * Math.PI * 2 - Math.PI / 2; return [M + Math.cos(a) * r, M + Math.sin(a) * r]; };
  const linie = (r: (i: number) => number) => werte.map((_, i) => ort(i, r(i)).map((x) => x.toFixed(1)).join(',')).join(' ');
  const anteil = (v: number) => Math.max(0.06, Math.min(1, (v - 4) / (HOECHST_WERT + 2 - 4)));
  return (
    <svg className="tco-tour-netz" viewBox="0 0 260 260" role="img" aria-label={`Profil: ${werte.map((x) => `${x.name} ${x.v.toLocaleString('de-DE', { maximumFractionDigits: 1 })}`).join(', ')}`}>
      {[0.25, 0.5, 0.75, 1].map((f) => <polygon key={f} className="tco-tour-netz__ring" points={linie(() => R * f)} />)}
      {werte.map((_, i) => { const [x, y] = ort(i, R); return <line key={i} className="tco-tour-netz__ring" x1={M} y1={M} x2={x} y2={y} />; })}
      <polygon className="tco-tour-netz__flaeche" points={linie((i) => R * anteil(werte[i].v))} />
      {werte.map((x, i) => { const [tx, ty] = ort(i, R + 16); return <text key={x.name} x={tx} y={ty} textAnchor={Math.abs(tx - M) < 8 ? 'middle' : tx > M ? 'start' : 'end'} dominantBaseline="middle">{x.name}</text>; })}
    </svg>
  );
}

/** Trainer wählen: einer von dreien, seine Gruppe wird beim Steigern billiger; Wechsel erst nach der Sperrfrist */
function TrainerKarte({ d, onNeu }: { d: TourStand; onNeu: () => void }) {
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const ab = d.trainerWechselAb, gesperrt = !!d.trainer && !!ab && Date.parse(ab) > Date.now();
  const waehlen = (t: TrainerId) => {
    if (t === d.trainer || gesperrt) return;
    setLaeuft(true); setFehler(null);
    tourApi.trainer(t).then(onNeu).catch((e) => setFehler(`Der Trainer wurde nicht gewechselt: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  return (
    <Karte titel="Trainer" zusatz={d.trainer ? TRAINER[d.trainer].name : 'noch keiner gewählt'} className="tco-tour-zwei">
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      <div className="tco-tour-zuege" role="radiogroup" aria-label="Trainer wählen">
        {(Object.keys(TRAINER) as TrainerId[]).map((t) => {
          const an = d.trainer === t, zu = !an && (gesperrt || laeuft);
          return (
            <button key={t} type="button" role="radio" aria-checked={an} aria-disabled={zu} data-gesperrt={zu} className="tco-tour-zug" onClick={() => waehlen(t)}>
              <b>{TRAINER[t].name}{an && <span className="tco-tour-marke" data-art="marke">dein Trainer</span>}</b>
              <span>{TRAINER[t].text}</span>
            </button>
          );
        })}
      </div>
      <span className="tco-tour-leise tco-tour-klein">
        {!d.trainer ? `Ohne Trainer gibt es keinen Rabatt. Nach der Wahl kannst du frühestens nach ${TRAINER_SPERRE_TAGE} Tagen wechseln.`
          : gesperrt && ab ? `Wechsel gesperrt bis ${datum(ab)}. Den Trainer kannst du frühestens ${TRAINER_SPERRE_TAGE} Tage nach der Wahl wechseln.`
            : `Du kannst den Trainer jetzt wechseln. Danach bleibt er wieder ${TRAINER_SPERRE_TAGE} Tage.`}
      </span>
    </Karte>
  );
}

const ECHT_ART: Record<EchtZeile['art'], string> = { buchung: 'Platz gebucht und gespielt', trainer: 'Trainerstunde', sieg: 'Sieg im Spielbericht', lk: 'Leistungsklasse verbessert' };
/** Gutschriften aus echtem Tennis – nur für das eigene Mitglied */
function EchtKarte({ d }: { d: TourStand }) {
  const e = d.echt, hoechstens = e.hoechstens || ECHT_WOCHE;
  const plus = (z: EchtZeile) => [z.punkte ? `+${z.punkte} ${z.punkte === 1 ? 'Trainingspunkt' : 'Trainingspunkte'}` : '', z.form ? `Form +${z.form.toLocaleString('de-DE')}` : ''].filter(Boolean).join(' · ');
  return (
    <Karte titel="Echtes Tennis" zusatz={`${e.woche} von ${hoechstens} Punkten diese Woche`} className="tco-tour-zwei">
      <Balken name="Platzbuchungen und Trainerstunden" anteil={e.woche / hoechstens} text={`${e.woche} / ${hoechstens}`} art="gut" />
      <span className="tco-tour-leise">Wer wirklich Tennis spielt, kommt auch auf der Club-Tour voran. Das Portal schreibt einmal am Tag von selbst gut:</span>
      <ul className="tco-tour-punkte tco-tour-leise">
        <li>gespielte Platzbuchung (Freiplatz oder Halle, als Bucher oder Mitspieler): 1 Trainingspunkt</li>
        <li>Trainerstunde als Teilnehmer: 1 Trainingspunkt</li>
        <li>Sieg in einem Spielbericht (Einzel oder Doppel): Form +2</li>
        <li>verbesserte Leistungsklasse: 2 Trainingspunkte</li>
      </ul>
      <span className="tco-tour-leise tco-tour-klein">Buchungen und Trainerstunden bringen zusammen höchstens {hoechstens} Punkte in der Woche, zusätzlich zu den Punkten aus dem Training. Diese Liste siehst nur du.</span>
      <h4 className="tco-tour-zwischentitel">Gutschriften der letzten 14 Tage</h4>
      {e.liste.length ? (
        <ul className="tco-tour-liste">
          {e.liste.map((z, i) => <li key={`${z.tag}-${z.art}-${i}`}><span>{z.text || ECHT_ART[z.art]} <span className="tco-tour-leise tco-tour-klein">{tagKurz(`${z.tag}T12:00:00Z`)}</span></span><b className="tco-tour-plus">{plus(z)}</b></li>)}
        </ul>
      ) : <span className="tco-tour-leise">In den letzten 14 Tagen gab es keine Gutschrift.</span>}
    </Karte>
  );
}

export function MeinSpieler({ d, spieler: s, dunkel, onNeu, onSpiel, onSkills, onTraining }: { d: TourStand; spieler: TourSpieler; dunkel: boolean; onNeu: () => void; onSpiel: (id: string) => void; onSkills: () => void; /** zum Reiter „Training“ */ onTraining: () => void }) {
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
        </div>
        <div className="tco-tour-kennzahl"><span>Rangliste</span><b>{d.rang ?? '–'}</b><span>{zahl(d.ranglistenPunkte)} Punkte</span></div>
        <div className="tco-tour-kennzahl"><span>Stärke</span><RatingIndicator readonly max={5} value={st} accessibleName={`Stärke ${st.toLocaleString('de-DE')} von 5 Sternen`} /><span>Titel {d.titel} · Bilanz {d.bilanz[0]}:{d.bilanz[1]}</span></div>
        <div className="tco-tour-spieler__balken">
          <Balken name="Kraft" anteil={d.kraft / 100} text={`${Math.round(d.kraft)} %`} art="gut" />
          <Balken name="Form" anteil={(d.form + FORM_MAX) / (2 * FORM_MAX)} text={form} />
          <span className="tco-tour-leise tco-tour-klein">Jede Runde kostet Kraft, Pausen bringen sie zurück. Siege heben die Form.</span>
        </div>
      </Karte>

      <Karte titel="Fähigkeiten" zusatz={`bis ${HOECHST_WERT} · ${punkte(d.punkteFrei)} frei`} className="tco-tour-zwei">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <div className="tco-tour-gruppen">
          {(Object.keys(GRUPPEN) as GruppeId[]).map((g) => (
            <div key={g} className="tco-tour-gruppe">
              <h4>{GRUPPEN[g].name}{d.trainer === g && <span className="tco-tour-marke" data-art="marke">Trainer: 1 Punkt günstiger</span>}</h4>
              {GRUPPEN[g].werte.map((id) => {
                const rabatt = !!d.trainer && gruppeVon(id) === d.trainer;
                const basis = s.werte[id], voll = basis >= HOECHST_WERT, voller = preis(basis), p = preis(basis, rabatt), billiger = !voll && p < voller;
                return (
                  <div key={id} className="tco-tour-wert">
                    <span>{WERT_NAME[id]}</span><b>{w[id]}</b>
                    <Button design="Transparent" disabled={laeuft || voll || p > d.punkteFrei} onClick={() => steigern(id)}
                            accessibleName={voll ? `${WERT_NAME[id]}: Höchstwert erreicht` : `${WERT_NAME[id]} um 1 steigern, kostet ${punkte(p)}${billiger ? ` statt ${voller} (Rabatt deines Trainers)` : ''}`}
                            tooltip={voll ? 'Höchstwert erreicht' : `Kostet ${punkte(p)}${billiger ? ` statt ${voller} – Rabatt deines Trainers` : ''}${p > d.punkteFrei ? `. Du hast ${d.punkteFrei}.` : ''}`}>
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

      <Karte titel="Profil"><Netzdiagramm s={s} /></Karte>

      <TrainerKarte d={d} onNeu={onNeu} />

      {d.meinSpiel && <MeinSpiel s={d.meinSpiel} frau={frau} onSpiel={onSpiel} />}

      {turniere.map((t) => (
        <Karte key={t.woche} titel={t.status === 'laeuft' ? 'Turnier dieser Woche' : 'Nächstes Turnier'}><TurnierMeldung key={`${t.id}-${t.meinPlan}`} t={t} onGeaendert={onNeu} /></Karte>
      ))}
      {!turniere.length && <Karte titel="Nächstes Turnier"><span className="tco-tour-leise">Im Augenblick steht kein Turnier an.</span></Karte>}

      <Karte titel="Training diese Woche" zusatz={`${d.woche.gesammelt} von ${d.woche.hoechstens} Punkten`}>
        <Balken name="Übungen im Training" anteil={d.woche.hoechstens ? d.woche.gesammelt / d.woche.hoechstens : 0} text={`${d.woche.gesammelt} / ${d.woche.hoechstens}`} art="ruhig" />
        <span className="tco-tour-leise">Jede Übung im Reiter „Training“ mit mindestens {s.zuege.includes('trainingsfleissig') ? 'einem Stern' : 'zwei Sternen'} bringt einen Trainingspunkt, je Übung einmal am Tag. Mit Trainingspunkten steigerst du Fähigkeiten und schaltest Skills frei.</span>
        <div className="tco-tour-zeile"><Button icon="target-group" onClick={onTraining}>Zum Training</Button></div>
      </Karte>

      {d.echt && <EchtKarte d={d} />}
    </div>
  );
}
