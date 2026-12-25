import { useState } from 'react';
import { Button, Input, Label, MessageStrip } from '@ui5/webcomponents-react';
import { STILE, type StilId } from '../logik/spieler';
import { OUTFITS } from '../szene/figur';
import { fehlerText, tourApi } from './api';
import { FRISUR, GROESSE, HAAR, HAUT, RUECKHAND, SCHLAEGER, STATUR, UNTERTEIL } from './aussehen';
import { GESCHLECHT, handWahl, istFrau, meinSpieler, spielerWort, stilName } from './geschlecht';
import { FigurVorschau } from './FigurVorschau';
import { KollektionWahl, outfitName, sweatpantsFrei, sweatpantsHinweis } from './KollektionWahl';
import { KEIN_STAND, kopfArtikel, kopfFrei as kopfFreiVon, outfitsFrei, type KollektionStand } from './kollektion';
import { GRUPPEN, HOECHST_WERT, START_PUNKTE, START_WERT, WERT_NAME, ZUEGE, neuerSpieler, preis, sterne, staerke, type Aussehen, type GruppeId, type TourSpieler, type WertId, type ZugId } from './regeln';
import { Karte, Wahl } from './teile';

const paare = <K extends string>(o: Record<K, string>) => Object.entries(o) as [K, string][];
export const NAME_MIN = 3, NAME_MAX = 24;
export const nameFehler = (name: string): string | null => {
  const n = name.trim();
  return n.length < NAME_MIN ? `Der Name braucht mindestens ${NAME_MIN} Zeichen.` : n.length > NAME_MAX ? `Der Name darf höchstens ${NAME_MAX} Zeichen haben.` : null;
};
/** Trainingspunkte, die es kostet, einen Wert vom Startwert auf `v` zu heben */
const kosten = (v: number): number => { let k = 0; for (let i = START_WERT; i < v; i++) k += preis(i); return k; };

export { FANSHOP } from './KollektionWahl';
/** Was ein neuer Spieler ohne Erfolge tragen darf */
const OUTFITS_ANFANG = outfitsFrei(KEIN_STAND), KOPF_ANFANG = kopfFreiVon(KEIN_STAND);
/** Ein gesperrtes Stück, das nur in der Vorschau getragen wird */
export type Anprobe = { outfit?: string; kopf?: string } | null;
/** Aussehen für die Vorschau: mit dem Stück, das gerade anprobiert wird */
export const mitAnprobe = (a: Aussehen, p: Anprobe): Aussehen => (p ? { ...a, ...p } : a);
/** Satz unter der Vorschau, solange ein gesperrtes Stück anprobiert wird */
export const anprobeText = (p: Anprobe): string | null => (!p ? null : `Anprobe: ${p.outfit ? outfitName(p.outfit) : kopfArtikel(p.kopf)?.name ?? ''} ist noch gesperrt und wird nicht gespeichert.`);

interface FelderProps {
  a: Aussehen; /** freigeschaltete Outfits und Kopfbedeckungen (vom Server); ohne Angabe: was ohne Erfolge frei ist */ frei?: string[]; kopfFrei?: string[];
  /** Erfolge und Ranglistenplatz – für den Fortschritt an gesperrten Stücken */ stand?: KollektionStand;
  mitGeschlecht?: boolean; anprobe: Anprobe; onAnprobe: (p: Anprobe) => void; onChange: (a: Aussehen) => void;
}
/**
 * Aussehen der Figur einstellen – beim Anlegen und später in der Umkleide. `mitGeschlecht`: Auswahl „Spielerin oder
 * Spieler“ hier zeigen (Umkleide; beim Anlegen steht sie im ersten Schritt). Der Rock wird nur einer Spielerin angeboten,
 * die lange Hose (Sweatpants), sobald sie freigeschaltet ist; ein Trainingsanzug hat immer die lange Hose.
 */
export function AussehenFelder({ a, frei = OUTFITS_ANFANG, kopfFrei = KOPF_ANFANG, stand = KEIN_STAND, mitGeschlecht, anprobe, onAnprobe, onChange }: FelderProps) {
  const frau = istFrau(a), lang = sweatpantsFrei(stand) || a.unterteil === 'lang', langHinweis = sweatpantsHinweis(stand);
  const unterteile = paare(UNTERTEIL).filter(([id]) => (id === 'rock' ? frau : id === 'lang' ? lang : true));
  return (
    <div className="tco-tour-felder">
      {mitGeschlecht && <Wahl titel="Spielerin oder Spieler" wert={a.geschlecht ?? 'mann'} werte={paare(GESCHLECHT)} onWahl={(geschlecht) => onChange({ ...a, geschlecht, unterteil: a.unterteil === 'lang' ? 'lang' : undefined })} />}
      <Wahl titel="Hautton" wert={a.haut} werte={HAUT.map((h, i) => [i, h.name])} farben={HAUT.map((h) => h.farbe)} onWahl={(haut) => onChange({ ...a, haut })} />
      <Wahl titel="Haarfarbe" wert={a.haar} werte={HAAR.map((h, i) => [i, h.name])} farben={HAAR.map((h) => h.farbe)} onWahl={(haar) => onChange({ ...a, haar })} />
      <Wahl titel="Frisur" wert={a.frisur} werte={paare(FRISUR)} onWahl={(frisur) => onChange({ ...a, frisur })} />
      <Wahl titel="Statur" wert={a.statur} werte={paare(STATUR)} onWahl={(statur) => onChange({ ...a, statur })} />
      <Wahl titel="Größe" wert={a.groesse} werte={paare(GROESSE)} onWahl={(groesse) => onChange({ ...a, groesse })} />
      <KollektionWahl outfit={a.outfit} kopf={a.kopf} frei={frei} kopfFrei={kopfFrei} stand={stand} anprobe={anprobe} onAnprobe={onAnprobe}
                      onOutfit={(outfit) => onChange({ ...a, outfit })} onKopf={(kopf) => { const { kopf: _alt, ...rest } = a; onChange(kopf ? { ...rest, kopf } : rest); }} />
      {OUTFITS[a.outfit]?.rock !== false && unterteile.length > 1 && <Wahl titel="Unterteil" wert={a.unterteil ?? (frau ? 'rock' : 'hose')} werte={unterteile} onWahl={(unterteil) => onChange({ ...a, unterteil })} />}
      {OUTFITS[a.outfit]?.rock !== false && langHinweis && <span className="tco-tour-klein tco-tour-leise">{langHinweis}</span>}
      <Wahl titel="Schläger" wert={a.schlaeger} werte={paare(SCHLAEGER)} onWahl={(schlaeger) => onChange({ ...a, schlaeger })} />
    </div>
  );
}

const SCHRITTE = ['Identität', 'Aussehen', 'Spielertyp'];

/** Spielerin oder Spieler anlegen in drei Schritten: Identität, Aussehen, Spielertyp mit frei verteilten Startpunkten */
export function Anlegen({ vorschlag, dunkel, onFertig }: { vorschlag: string; dunkel: boolean; onFertig: () => void }) {
  const [s, setS] = useState<TourSpieler>(() => neuerSpieler(vorschlag.slice(0, NAME_MAX)));
  const [schritt, setSchritt] = useState(0);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [anprobe, setAnprobe] = useState<Anprobe>(null);
  const verbraucht = (Object.keys(s.werte) as WertId[]).reduce((k, w) => k + kosten(s.werte[w]), 0), frei = START_PUNKTE - verbraucht;
  const nf = nameFehler(s.name), geschlecht = s.aussehen.geschlecht, frau = istFrau(s.aussehen);
  const zug = (z: ZugId) => setS({ ...s, zuege: s.zuege.includes(z) ? s.zuege.filter((x) => x !== z) : s.zuege.length < 3 ? [...s.zuege, z] : s.zuege });
  const wert = (w: WertId, d: 1 | -1) => setS({ ...s, werte: { ...s.werte, [w]: s.werte[w] + d } });
  const anlegen = () => {
    setLaeuft(true); setFehler(null);
    tourApi.spielerSichern({ ...s, name: s.name.trim(), skills: [] }).then(onFertig)
      .catch((e) => { setFehler(`${meinSpieler(frau, 'Dein')} konnte nicht angelegt werden: ${fehlerText(e)}`); setLaeuft(false); });
  };

  return (
    <div className="tco-tour-anlegen">
      <Karte className="tco-tour-anlegen__form">
        <ol className="tco-tour-schritte" aria-label="Schritte">
          {SCHRITTE.map((name, i) => (
            <li key={name} data-stand={i < schritt ? 'fertig' : i === schritt ? 'jetzt' : 'offen'} aria-current={i === schritt ? 'step' : undefined}>
              <span aria-hidden="true">{i < schritt ? '✓' : i + 1}</span> {name}
            </li>
          ))}
        </ol>
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}

        {schritt === 0 && (
          <div className="tco-tour-felder">
            <p className="tco-tour-leise">Du spielst die Club-Tour mit genau einer Figur: einer Spielerin oder einem Spieler. Sie gehört fest zu deinem Mitgliedskonto. Den Namen wählst du frei, zum Beispiel einen Spitznamen.</p>
            <Wahl titel="Spielerin oder Spieler" pflicht wert={geschlecht} werte={paare(GESCHLECHT)} onWahl={(g) => setS({ ...s, aussehen: { ...s.aussehen, geschlecht: g } })} />
            <div className="tco-tour-feld">
              <Label for="tt-name" required>Spielername</Label>
              <Input id="tt-name" value={s.name} maxlength={NAME_MAX} valueState={s.name && nf ? 'Negative' : 'None'} valueStateMessage={<span>{nf}</span>}
                     onInput={(e) => setS({ ...s, name: e.target.value })} />
              <span className="tco-tour-leise tco-tour-klein">{NAME_MIN} bis {NAME_MAX} Zeichen. Jeder Name kommt auf der Tour nur einmal vor.</span>
            </div>
            <Wahl titel="Schlaghand" wert={s.hand} werte={handWahl(frau)} onWahl={(hand) => setS({ ...s, hand })} />
            <Wahl titel="Rückhand" wert={s.rueckhand} werte={paare(RUECKHAND)} onWahl={(rueckhand) => setS({ ...s, rueckhand })} />
            <div className="tco-tour-wahl">
              <span className="tco-tour-wahl__titel" id="tt-zuege">Charakterzüge <span className="tco-tour-leise">{s.zuege.length} von 3 gewählt</span></span>
              <div className="tco-tour-zuege" role="group" aria-labelledby="tt-zuege">
                {(Object.keys(ZUEGE) as ZugId[]).map((z) => {
                  const an = s.zuege.includes(z);
                  return (
                    <button key={z} type="button" className="tco-tour-zug" aria-pressed={an} disabled={!an && s.zuege.length >= 3} onClick={() => zug(z)}>
                      <b>{ZUEGE[z].name}</b><span>{ZUEGE[z].text}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="tco-tour-leise tco-tour-klein">Schlaghand, Rückhand und Charakterzüge legst du jetzt fest. Sie lassen sich später nicht mehr ändern.</p>
          </div>
        )}

        {schritt === 1 && <AussehenFelder a={s.aussehen} anprobe={anprobe} onAnprobe={setAnprobe} onChange={(aussehen) => setS({ ...s, aussehen })} />}

        {schritt === 2 && (
          <div className="tco-tour-felder">
            <div className="tco-tour-wahl">
              <span className="tco-tour-wahl__titel" id="tt-stil">Spielstil</span>
              <div className="tco-tour-zuege" role="radiogroup" aria-labelledby="tt-stil">
                {(Object.keys(STILE) as StilId[]).map((st) => (
                  <button key={st} type="button" role="radio" aria-checked={s.stil === st} className="tco-tour-zug" onClick={() => setS({ ...s, stil: st })}>
                    <b>{stilName(st, frau)}</b><span>{STILE[st].text}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="tco-tour-punktestand" role="status">
              <b>{frei}</b> von {START_PUNKTE} Startpunkten frei
              <span className="tco-tour-leise"> · Stärke {sterne(staerke(s)).toLocaleString('de-DE')} von 5 Sternen</span>
            </div>
            <p className="tco-tour-leise tco-tour-klein">Alle starten mit gleich vielen Punkten. Jede Fähigkeit beginnt bei {START_WERT} und geht bis {HOECHST_WERT}. Die Stufen bis 12 kosten 1 Punkt, bis 16 kosten sie 2, darüber 3 Punkte. Punkte, die du jetzt nicht verteilst, verfallen.</p>
            <div className="tco-tour-gruppen">
              {(Object.keys(GRUPPEN) as GruppeId[]).map((g) => (
                <div key={g} className="tco-tour-gruppe">
                  <h4>{GRUPPEN[g].name}</h4>
                  {GRUPPEN[g].werte.map((w) => {
                    const v = s.werte[w], p = preis(v);
                    return (
                      <div key={w} className="tco-tour-verteilen">
                        <span>{WERT_NAME[w]}</span>
                        <Button icon="less" design="Transparent" disabled={v <= START_WERT} accessibleName={`${WERT_NAME[w]} senken`} tooltip="Eine Stufe zurück" onClick={() => wert(w, -1)} />
                        <b aria-label={`${WERT_NAME[w]}: ${v}`}>{v}</b>
                        <Button icon="add" design="Transparent" disabled={v >= HOECHST_WERT || p > frei} accessibleName={`${WERT_NAME[w]} steigern, kostet ${p} ${p === 1 ? 'Punkt' : 'Punkte'}`} tooltip={v >= HOECHST_WERT ? 'Höchstwert erreicht' : `Kostet ${p} ${p === 1 ? 'Punkt' : 'Punkte'}`} onClick={() => wert(w, 1)} />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="tco-tour-zeile tco-tour-zeile--enden">
          {schritt > 0 ? <Button onClick={() => setSchritt(schritt - 1)} disabled={laeuft}>Zurück</Button> : <span />}
          {schritt < 2
            ? <Button design="Emphasized" disabled={schritt === 0 && (!!nf || !geschlecht)} onClick={() => setSchritt(schritt + 1)}>Weiter</Button>
            : <Button design="Emphasized" disabled={laeuft || !!nf || !geschlecht || frei < 0} onClick={anlegen}>{laeuft ? 'Wird angelegt …' : `${spielerWort(frau)} anlegen`}</Button>}
        </div>
        {schritt === 0 && !geschlecht && <span className="tco-tour-leise tco-tour-klein" role="status">Wähle oben zuerst „Spielerin“ oder „Spieler“. Dann geht es weiter.</span>}
      </Karte>
      <Karte titel="Vorschau" className="tco-tour-anlegen__figur">
        <FigurVorschau aussehen={mitAnprobe(s.aussehen, schritt === 1 ? anprobe : null)} links={s.hand === 'links'} hoehe={360} dunkel={dunkel} />
        <b className="tco-tour-figurname">{s.name.trim() || (geschlecht ? meinSpieler(frau, 'Dein') : 'Deine Figur')}</b>
        {schritt === 1 && anprobe && <span className="tco-tour-anprobe" role="status">{anprobeText(anprobe)}</span>}
        <span className="tco-tour-leise tco-tour-klein">Die Figur dreht sich. Jede Änderung siehst du sofort.</span>
      </Karte>
    </div>
  );
}

/** Umkleide: Name und Aussehen später ändern */
export function Umkleide({ spieler, frei, kopfFrei, stand, dunkel, onGesichert, onZurueck }: { spieler: TourSpieler; /** freigeschaltete Outfits und Kopfbedeckungen */ frei?: string[]; kopfFrei?: string[]; /** Erfolge und Ranglistenplatz */ stand?: KollektionStand; dunkel: boolean; onGesichert: () => void; /** zurück zur Übersicht „Mein Spieler“ */ onZurueck: () => void }) {
  const [name, setName] = useState(spieler.name);
  const [a, setA] = useState<Aussehen>(spieler.aussehen);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const [anprobe, setAnprobe] = useState<Anprobe>(null);
  const nf = nameFehler(name), geaendert = name.trim() !== spieler.name || JSON.stringify(a) !== JSON.stringify(spieler.aussehen);
  const sichern = () => {
    setLaeuft(true); setFehler(null);
    tourApi.spielerSichern({ ...spieler, name: name.trim(), aussehen: a }).then(onGesichert)
      .catch((e) => setFehler(`Nicht gespeichert: ${fehlerText(e)}`)).finally(() => setLaeuft(false));
  };
  return (
    <>
    <div className="tco-tour-zeile"><Button icon="nav-back" onClick={onZurueck}>Zurück zu {name.trim() || spieler.name}</Button></div>
    <div className="tco-tour-anlegen">
      <Karte titel="Umkleide" zusatz="Name, Aussehen und Outfit ändern" className="tco-tour-anlegen__form">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <div className="tco-tour-felder">
          <div className="tco-tour-feld">
            <Label for="tt-uname" required>Spielername</Label>
            <Input id="tt-uname" value={name} maxlength={NAME_MAX} valueState={nf ? 'Negative' : 'None'} valueStateMessage={<span>{nf}</span>} onInput={(e) => setName(e.target.value)} />
          </div>
        </div>
        <AussehenFelder a={a} frei={frei} kopfFrei={kopfFrei} stand={stand} mitGeschlecht anprobe={anprobe} onAnprobe={setAnprobe} onChange={setA} />
        <p className="tco-tour-leise tco-tour-klein">Schlaghand, Rückhand, Spielstil und Charakterzüge bleiben, wie du sie beim Anlegen gewählt hast.</p>
        <div className="tco-tour-zeile tco-tour-zeile--enden">
          <Button disabled={!geaendert || laeuft} onClick={() => { setName(spieler.name); setA(spieler.aussehen); setAnprobe(null); }}>Zurücksetzen</Button>
          <Button design="Emphasized" disabled={!geaendert || !!nf || laeuft} onClick={sichern}>Speichern</Button>
        </div>
      </Karte>
      <Karte titel="Vorschau" className="tco-tour-anlegen__figur">
        <FigurVorschau aussehen={mitAnprobe(a, anprobe)} links={spieler.hand === 'links'} hoehe={360} dunkel={dunkel} />
        <b className="tco-tour-figurname">{name.trim() || spieler.name}</b>
        {anprobe && <span className="tco-tour-anprobe" role="status">{anprobeText(anprobe)}</span>}
        <span className="tco-tour-leise tco-tour-klein">Die Figur dreht sich. So siehst du auch den Druck auf dem Rücken.</span>
      </Karte>
    </div>
    </>
  );
}
