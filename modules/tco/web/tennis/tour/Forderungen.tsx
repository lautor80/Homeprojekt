import { useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, Label, MessageStrip, Option, Select } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import type { PlanId } from '../logik/spieler';
import { fehlerText, termin, tourApi, type ForderungZeile, type ForderungenStand } from './api';
import { ansehbar, FORDERUNG, PLAENE } from './regeln';
import { Karte } from './teile';

/**
 * Club-Tour – Forderungsspiele außer der Reihe (Reiter „Turniere“, dazu der Knopf „Fordern“ in der Rangliste).
 * Man fordert den Tour-Spieler eines anderen Mitglieds und wählt den Matchplan; der Geforderte nimmt an oder lehnt ab.
 * Das Spiel rechnet der Server wie ein Turnierspiel – niemand muss dabei sein. Alle Grenzen prüft der Server; die
 * Oberfläche zeigt nur, was gerade geht.
 */
const PLAN_IDS = Object.keys(PLAENE) as PlanId[];
const REGELN = `Ein Forderungsspiel wird wie ein Turnierspiel von selbst gerechnet. Es kostet halb so viel Kraft, bringt Form (Sieg +${FORDERUNG.formSieg}, Niederlage +${FORDERUNG.formNiederlage.toLocaleString('de-DE')}) und Trainingspunkte (Sieg ${FORDERUNG.punkteSieg}, Niederlage ${FORDERUNG.punkteNiederlage}). Für die Rangliste zählt es nicht.`;

function PlanWahl({ id, plan, onPlan, gesperrt }: { id: string; plan: PlanId; onPlan: (p: PlanId) => void; gesperrt: boolean }) {
  return (
    <div className="tco-tour-feld">
      <Label for={id}>Dein Matchplan</Label>
      <Select id={id} disabled={gesperrt} onChange={(e) => onPlan(e.detail.selectedOption.dataset.id as PlanId)}>
        {PLAN_IDS.map((p) => <Option key={p} data-id={p} selected={plan === p}>{PLAENE[p].name}</Option>)}
      </Select>
      <span className="tco-tour-klein">{PLAENE[plan].text} Während das Spiel läuft, kannst du den Plan noch wechseln.</span>
    </div>
  );
}

/** Dialog „Jemanden fordern“: Gegner (vorbelegt aus der Rangliste) und Matchplan */
export function FordernDialog({ gegnerId, onClose, onFertig }: { /** vorgewählter Gegner (Nummer des Tour-Spielers) */ gegnerId?: string; onClose: () => void; onFertig: () => void }) {
  const [d, setD] = useState<ForderungenStand | null>(null);
  const [gegner, setGegner] = useState(gegnerId ?? '');
  const [plan, setPlan] = useState<PlanId>('sicher');
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => {
    let alt = false;
    tourApi.forderungen().then((r) => {
      if (alt) return;
      setD(r);
      // ohne Vorwahl: der erste, den man gerade fordern kann
      setGegner((g) => g || (r.gegner.find((x) => !x.sperre)?.id ?? ''));
    }).catch((e) => { if (!alt) setFehler(`Die Gegner konnten nicht geladen werden: ${fehlerText(e)}`); });
    return () => { alt = true; };
  }, []);
  const wahl = d?.gegner.find((g) => g.id === gegner) ?? null;
  const voll = !!d && d.woche.gewertet >= d.woche.hoechstens, muede = !!d && d.kraft < d.kraftMin;
  const grund = !d ? null : !d.gegner.length ? 'Es gibt noch keine anderen Tour-Spieler.'
    : voll ? `Du hast diese Woche schon ${d.woche.hoechstens} gewertete Forderungsspiele. Nächste Woche geht es wieder.`
      : muede ? `Zum Fordern brauchst du mindestens ${d.kraftMin} % Kraft. Du hast ${d.kraft} %.`
        : wahl?.sperre ? `${wahl.name}: ${wahl.sperre}.` : null;
  const senden = () => {
    if (!wahl || grund) return;
    setLaeuft(true); setFehler(null);
    tourApi.fordern(wahl.id, plan).then(() => { toast(`Du hast ${wahl.name} gefordert`); onFertig(); })
      .catch((e) => setFehler(`Die Forderung wurde nicht gesendet: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  return (
    <Dialog open headerText="Jemanden fordern" style={{ width: DIALOG_BREITE.S }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={laeuft || !wahl || !!grund} onClick={senden}>Fordern</Button>
              <Button disabled={laeuft} onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="tco-tour-felder tco-tour-dialog">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        {!d && !fehler && <BusyIndicator active delay={300} />}
        {d && (
          <>
            {grund && <MessageStrip design="Information" hideCloseButton>{grund}</MessageStrip>}
            {d.gegner.length > 0 && (
              <div className="tco-tour-feld">
                <Label for="tt-fordern-gegner">Gegner</Label>
                <Select id="tt-fordern-gegner" disabled={laeuft} onChange={(e) => setGegner(e.detail.selectedOption.dataset.id ?? '')}>
                  {d.gegner.map((g) => <Option key={g.id} data-id={g.id} selected={g.id === gegner} additionalText={g.sperre ?? undefined}>{g.name}</Option>)}
                </Select>
              </div>
            )}
            <PlanWahl id="tt-fordern-plan" plan={plan} onPlan={setPlan} gesperrt={laeuft} />
            <span className="tco-tour-klein">{REGELN} Dein Gegner hat {FORDERUNG.tageOffen} Tage Zeit zu antworten. Nimmt er an, beginnt das Spiel zur nächsten vollen Viertelstunde.</span>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Dialog „Forderung annehmen“: Matchplan wählen, dann wird das Spiel angesetzt */
function AnnehmenDialog({ f, onClose, onFertig }: { f: ForderungZeile; onClose: () => void; onFertig: () => void }) {
  const [plan, setPlan] = useState<PlanId>('sicher');
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const senden = () => {
    setLaeuft(true); setFehler(null);
    tourApi.forderungAnnehmen(f.id, plan).then((r) => { toast(`Angenommen. Das Spiel gegen ${f.gegner} beginnt am ${termin(r.termin)}.`, 6000); onFertig(); })
      .catch((e) => setFehler(`Die Forderung wurde nicht angenommen: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  return (
    <Dialog open headerText="Forderung annehmen" style={{ width: DIALOG_BREITE.S }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={laeuft} onClick={senden}>Annehmen</Button>
              <Button disabled={laeuft} onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="tco-tour-felder tco-tour-dialog">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <span><b>{f.gegner}</b> fordert dich.</span>
        <PlanWahl id="tt-annehmen-plan" plan={plan} onPlan={setPlan} gesperrt={laeuft} />
        <span className="tco-tour-klein">{REGELN} Das Spiel beginnt zur nächsten vollen Viertelstunde, frühestens in {FORDERUNG.vorlaufMin} Minuten. Du musst nicht dabei sein.</span>
      </div>
    </Dialog>
  );
}

const saetze = (s: [number, number][]) => s.map((x) => `${x[0]}:${x[1]}`).join(' ');
const punkte = (n: number) => `+${n} ${n === 1 ? 'Trainingspunkt' : 'Trainingspunkte'}`;
/** Marke und Text einer Forderung aus eigener Sicht */
function lage(f: ForderungZeile): { marke: string; art?: 'marke' | 'gut' | 'live'; text: string } {
  const g = f.spiel;
  switch (f.status) {
    case 'offen': return f.rolle === 'an'
      ? { marke: 'du bist gefordert', art: 'marke', text: `Antworte bis ${termin(f.verfaellt)}. Danach verfällt die Forderung.` }
      : { marke: 'wartet auf Antwort', text: `Antwort bis ${termin(f.verfaellt)}. Dein Matchplan: ${f.meinPlan ? PLAENE[f.meinPlan].name : '–'}.` };
    case 'angenommen':
      if (g?.status === 'offen') return { marke: 'angesetzt', art: 'gut', text: `Beginnt am ${termin(g.termin)}. Dein Matchplan: ${f.meinPlan ? PLAENE[f.meinPlan].name : '–'}.` };
      return { marke: 'Live', art: 'live', text: 'Das Spiel läuft gerade. Das Ergebnis steht hier, sobald es zu Ende ist.' };
    case 'gespielt': {
      const sieg = g?.gewonnen === true, was = g?.saetze ? saetze(g.saetze) : 'kampflos';
      return { marke: g?.gewonnen === null || !g ? 'gespielt' : sieg ? 'Sieg' : 'Niederlage', art: sieg ? 'gut' : undefined, text: `${g ? `${termin(g.termin)} · ` : ''}${was}${f.punkte ? ` · ${punkte(f.punkte)}` : ''}` };
    }
    case 'abgelehnt': return { marke: 'abgelehnt', text: f.rolle === 'an' ? 'Du hast abgelehnt.' : 'Die Forderung wurde abgelehnt. Das kostet niemanden etwas.' };
    case 'zurueckgezogen': return { marke: 'zurückgezogen', text: f.rolle === 'von' ? 'Du hast die Forderung zurückgezogen.' : 'Die Forderung wurde zurückgezogen.' };
    case 'verfallen': return { marke: 'verfallen', text: 'Ohne Antwort verfallen.' };
    default: return { marke: 'abgesagt', text: 'Vom Vorstand abgesagt.' };
  }
}

export function Forderungen({ stand, spieler, onSpiel, onNeu }: { /** ändert sich, wenn neu geladen werden soll */ stand: number; /** false: noch kein eigener Tour-Spieler */ spieler: boolean; onSpiel: (id: string) => void; onNeu: () => void }) {
  const [d, setD] = useState<ForderungenStand | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [fordern, setFordern] = useState(false);
  const [annehmen, setAnnehmen] = useState<ForderungZeile | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => {
    if (!spieler) return;
    let alt = false;
    tourApi.forderungen().then((r) => { if (!alt) { setD(r); setFehler(null); } }).catch((e) => { if (!alt) setFehler(`Die Forderungen konnten nicht geladen werden: ${fehlerText(e)}`); });
    return () => { alt = true; };
  }, [stand, spieler]);
  const tun = (was: string, aufruf: () => Promise<unknown>, gut: string) => {
    setLaeuft(true); setFehler(null);
    aufruf().then(() => { toast(gut); onNeu(); }).catch((e) => setFehler(`${was}: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  const frei = d ? Math.max(0, d.woche.hoechstens - d.woche.gewertet) : 0;
  return (
    <Karte titel="Forderungen" zusatz={d ? `außer der Reihe · diese Woche noch ${frei} von ${d.woche.hoechstens} gewerteten Spielen` : 'außer der Reihe'} className="tco-tour-forderungen"
           rechts={spieler ? <Button design="Emphasized" icon="competitor" disabled={!d} onClick={() => setFordern(true)}>Jemanden fordern</Button> : undefined}>
      <span className="tco-tour-leise">Fordere die Spielerin oder den Spieler eines anderen Mitglieds zu einem Spiel außer der Reihe. {REGELN} Gegen dieselbe Person geht eines je Woche.</span>
      {!spieler && <span className="tco-tour-leise">Fordern kannst du, sobald du deinen Tour-Spieler angelegt hast.</span>}
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {spieler && !d && !fehler && <BusyIndicator active delay={300} />}
      {d && !d.liste.length && <span className="tco-tour-leise">Du hast noch niemanden gefordert, und niemand hat dich gefordert.</span>}
      {d && d.liste.length > 0 && (
        <ul className="tco-tour-liste">
          {d.liste.map((f) => {
            const l = lage(f), g = f.spiel;
            return (
              <li key={f.id} className="tco-tour-forderung">
                <span className="tco-tour-forderung__wer">
                  <span><b>{f.rolle === 'an' && f.status === 'offen' ? `${f.gegner} fordert dich` : `Gegen ${f.gegner}`}</b> <span className="tco-tour-marke" data-art={l.art}>{l.marke}</span></span>
                  <span className="tco-tour-leise tco-tour-klein">{l.text}</span>
                </span>
                <span className="tco-tour-zeile">
                  {f.status === 'offen' && f.rolle === 'an' && (
                    <>
                      <Button design="Emphasized" disabled={laeuft} accessibleName={`Forderung von ${f.gegner} annehmen`} onClick={() => setAnnehmen(f)}>Annehmen</Button>
                      <Button disabled={laeuft} accessibleName={`Forderung von ${f.gegner} ablehnen`} onClick={() => tun('Ablehnen hat nicht geklappt', () => tourApi.forderungAblehnen(f.id), 'Forderung abgelehnt')}>Ablehnen</Button>
                    </>
                  )}
                  {f.status === 'offen' && f.rolle === 'von' && <Button disabled={laeuft} accessibleName={`Forderung an ${f.gegner} zurückziehen`} onClick={() => tun('Zurückziehen hat nicht geklappt', () => tourApi.forderungZurueck(f.id), 'Forderung zurückgezogen')}>Zurückziehen</Button>}
                  {g && (g.status === 'laeuft' || (g.status === 'fertig' && ansehbar(g.termin))) && <Button icon="play" design={g.status === 'laeuft' ? 'Emphasized' : 'Default'} accessibleName={`Spiel gegen ${f.gegner} ${g.status === 'laeuft' ? 'live zuschauen' : 'ansehen'}`} onClick={() => onSpiel(g.id)}>{g.status === 'laeuft' ? 'Live zuschauen' : 'Spiel ansehen'}</Button>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {fordern && <FordernDialog onClose={() => setFordern(false)} onFertig={() => { setFordern(false); onNeu(); }} />}
      {annehmen && <AnnehmenDialog f={annehmen} onClose={() => setAnnehmen(null)} onFertig={() => { setAnnehmen(null); onNeu(); }} />}
    </Karte>
  );
}
