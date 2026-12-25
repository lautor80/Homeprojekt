import { useState } from 'react';
import { Button, Icon, MessageStrip } from '@ui5/webcomponents-react';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { fehlerText, tourApi } from './api';
import { AESTE, BAUM, WERT_NAME, freischaltbar, knoten, skillPreis, trainingSterne, type AstId, type CoachId, type Knoten, type TourSpieler } from './regeln';
import { Karte } from './teile';

type Stand = 'frei' | 'moeglich' | 'gesperrt';
const STAND_TEXT: Record<Stand, string> = { frei: 'freigeschaltet', moeglich: 'freischaltbar', gesperrt: 'gesperrt' };
const STAND_ICON: Record<Stand, string> = { frei: 'accept', moeglich: 'add', gesperrt: 'locked' };
const stand = (s: TourSpieler, k: Knoten): Stand => (s.skills.includes(k.id) ? 'frei' : freischaltbar(s, k) ? 'moeglich' : 'gesperrt');
/** Mitte eines Knotens in der Zeichenfläche 300 × 440 */
const X = (k: Knoten) => 50 + k.spalte * 100, Y = (k: Knoten) => 44 + k.zeile * 88;
const punkte = (n: number) => `${n} ${n === 1 ? 'Trainingspunkt' : 'Trainingspunkte'}`;

/** Skill-Baum: je Ast zehn Knoten, die Rauten am Ende sind Spezial-Skills */
export function Skills({ spieler: s, punkteFrei, coach, wocheHoechstens, onNeu }: { spieler: TourSpieler; punkteFrei: number; /** eigener Coach: kann Spezial-Skills billiger machen */ coach: CoachId | null; /** Trainingspunkte je Woche aus Übungen */ wocheHoechstens: number; onNeu: () => void }) {
  const [ast, setAst] = useState<AstId>('aufschlag');
  const [wahl, setWahl] = useState<string>('aufschlag.start');
  const [frage, setFrage] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const liste = BAUM.filter((k) => k.ast === ast), k = knoten(wahl) ?? liste[0], ks = stand(s, k), kp = skillPreis(k, coach);
  const aeste = Object.keys(AESTE) as AstId[];
  const astWahl = (a: AstId) => { setAst(a); setWahl(`${a}.start`); };
  const taste = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = (aeste.indexOf(ast) + d + aeste.length) % aeste.length;
    astWahl(aeste[i]);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('button')[i]?.focus();
  };
  const freischalten = () => {
    setFrage(false); setLaeuft(true); setFehler(null);
    tourApi.skill(k.id).then(onNeu).catch((e) => setFehler(`„${k.name}“ wurde nicht freigeschaltet: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };

  return (
    <div className="tco-tour-skills">
      <div className="tco-tour-unterreiter" role="tablist" aria-label="Ast des Skill-Baums" onKeyDown={taste}>
        {aeste.map((a) => {
          const n = BAUM.filter((x) => x.ast === a && s.skills.includes(x.id)).length;
          return <button key={a} type="button" role="tab" aria-selected={a === ast} tabIndex={a === ast ? 0 : -1} onClick={() => astWahl(a)}>{AESTE[a]} <span className="tco-tour-leise">{n}/10</span></button>;
        })}
        <span className="tco-tour-marke tco-tour-unterreiter__rechts" data-art="marke" role="status">{punkte(punkteFrei)} frei</span>
      </div>

      <Karte titel={AESTE[ast]} zusatz="Knoten heben Werte, die Rauten am Ende sind Spezial-Skills">
        <div className="tco-tour-baum" role="group" aria-label={`Skill-Baum ${AESTE[ast]}`}>
          <svg viewBox="0 0 300 440" aria-hidden="true" focusable="false">
            {liste.flatMap((x) => x.nach.map((v) => {
              const von = knoten(v);
              if (!von) return null;
              const an = s.skills.includes(von.id) && s.skills.includes(x.id);
              return <line key={`${v}-${x.id}`} x1={X(von)} y1={Y(von)} x2={X(x)} y2={Y(x)} data-an={an} />;
            }))}
          </svg>
          {liste.map((x) => {
            const st = stand(s, x);
            return (
              <button key={x.id} type="button" className="tco-tour-knoten" data-stand={st} data-spezial={!!x.spezial} aria-pressed={x.id === k.id}
                      aria-label={`${x.name}${x.spezial ? ' (Spezial-Skill)' : ''}, ${STAND_TEXT[st]}`} title={x.name}
                      style={{ left: `${(X(x) / 300) * 100}%`, top: `${(Y(x) / 440) * 100}%` }} onClick={() => setWahl(x.id)}>
                <span><Icon name={STAND_ICON[st]} /></span>
              </button>
            );
          })}
        </div>
        <ul className="tco-tour-legende" aria-label="Legende">
          {(Object.keys(STAND_TEXT) as Stand[]).map((st) => <li key={st}><span className="tco-tour-knoten tco-tour-knoten--klein" data-stand={st} aria-hidden="true"><span><Icon name={STAND_ICON[st]} /></span></span>{STAND_TEXT[st]}</li>)}
          <li><span className="tco-tour-knoten tco-tour-knoten--klein" data-stand="moeglich" data-spezial="true" aria-hidden="true"><span /></span>Spezial-Skill</li>
        </ul>
      </Karte>

      <div className="tco-tour-spalte">
        <Karte className="tco-tour-skill" titel={k.spezial ? 'Spezial-Skill' : 'Skill'} rechts={<span className="tco-tour-marke" data-art={ks === 'frei' ? 'gut' : ks === 'moeglich' ? 'marke' : undefined}>{STAND_TEXT[ks]}</span>}>
          <h2>{k.name}</h2>
          <p>{k.text}</p>
          {k.wert && <span className="tco-tour-leise">Wirkt auf: {WERT_NAME[k.wert]} +{k.plus ?? 1}</span>}
          {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
          {ks === 'gesperrt' && <span className="tco-tour-leise">Schalte zuerst frei: {k.nach.map((n) => knoten(n)?.name).filter(Boolean).join(' oder ')}.</span>}
          {ks !== 'frei' && kp < k.preis && <span className="tco-tour-leise">Dein Coach macht diesen Spezial-Skill günstiger: {kp} statt {k.preis} Trainingspunkte.</span>}
          {ks === 'moeglich' && punkteFrei < kp && <span className="tco-tour-leise">Dir fehlen noch {punkte(kp - punkteFrei)}.</span>}
          {ks !== 'frei' && (
            <div className="tco-tour-zeile">
              <Button design="Emphasized" disabled={laeuft || ks !== 'moeglich' || punkteFrei < kp} onClick={() => setFrage(true)}>Freischalten für {punkte(kp)}</Button>
            </div>
          )}
        </Karte>
        <Karte titel="So bekommst du Trainingspunkte">
          <ul className="tco-tour-liste">
            <li><span>Übung im Reiter „Training“ mit mindestens {trainingSterne(s, coach) === 1 ? 'einem Stern' : 'zwei Sternen'}</span><b>+1 Punkt</b></li>
            <li><span>Höchstens je Woche</span><b>{wocheHoechstens} Punkte</b></li>
            <li><span>Jede Übung zählt</span><b>einmal am Tag</b></li>
          </ul>
          <span className="tco-tour-leise tco-tour-klein">Mit denselben Punkten steigerst du auf „Mein Spieler“ einzelne Fähigkeiten.</span>
        </Karte>
      </div>

      <ConfirmDialog open={frage} title="Skill freischalten" confirmText="Freischalten" onCancel={() => setFrage(false)} onConfirm={freischalten}
                     text={`„${k.name}“ für ${punkte(kp)} freischalten? Das lässt sich nicht rückgängig machen. Du hast danach noch ${punkte(Math.max(0, punkteFrei - kp))}.`} />
    </div>
  );
}
