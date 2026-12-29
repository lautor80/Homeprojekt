import { useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, MessageStrip, RatingIndicator } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { STILE } from '../logik/spieler';
import { fehlerText, tagKurz, tourApi, zahl, type ProfilSpiel, type SpielerProfil } from './api';
import { FigurVorschau } from './FigurVorschau';
import { handName, istFrau, stilName } from './geschlecht';
import { Netzdiagramm } from './MeinSpieler';
import { ansehbar, PLAENE, ZUEGE } from './regeln';
import { KatMarke } from './teile';

/**
 * Club-Tour – Gegnerprofil: Stärke, Stärken und Schwächen, Rang und letzte Ergebnisse eines Teilnehmers (auch Computergegner).
 * Geöffnet aus Rangliste, Teilnehmerliste und „Dein nächstes Spiel“. Matchplan, Kraft und Form zeigt es bewusst nicht
 * (Gründe in server/tour/profil.ts).
 */
function Marken({ titel, liste, art, leer }: { titel: string; liste: string[]; art?: 'gut' | 'marke'; leer: string }) {
  return (
    <div className="tco-tour-felder">
      <h4 className="tco-tour-zwischentitel">{titel}</h4>
      {liste.length ? <div className="tco-tour-chips">{liste.map((x) => <span key={x} className="tco-tour-marke" data-art={art}>{x}</span>)}</div> : <span className="tco-tour-leise">{leer}</span>}
    </div>
  );
}

function Ergebnisse({ liste, onSpiel }: { liste: ProfilSpiel[]; onSpiel: (id: string) => void }) {
  return (
    <ul className="tco-tour-liste">
      {liste.map((g) => (
        <li key={g.id}>
          <span>
            <span className="tco-tour-marke" data-art={g.gewonnen ? 'gut' : undefined}>{g.gewonnen ? 'Sieg' : 'Niederlage'}</span> gegen <b>{g.gegner}</b> {g.saetze ? g.saetze.map((s) => `${s[0]}:${s[1]}`).join(' ') : 'kampflos'}
            <br /><span className="tco-tour-leise tco-tour-klein">{g.kategorie && <><KatMarke kat={g.kategorie} /> </>}{g.turnier} · {g.runde} · {tagKurz(g.termin)}</span>
          </span>
          {g.saetze && ansehbar(g.termin) && <Button icon="play" design="Transparent" accessibleName={`Spiel gegen ${g.gegner} ansehen`} tooltip="Spiel ansehen" onClick={() => onSpiel(g.id)} />}
        </li>
      ))}
    </ul>
  );
}

function Inhalt({ p, dunkel, onSpiel }: { p: SpielerProfil; dunkel: boolean; onSpiel: (id: string) => void }) {
  const frau = istFrau(p.aussehen), v = p.vergleich;
  return (
    <div className="tco-tour-profil">
      <section className="tco-tour-spieler tco-tour-profil__breit" style={{ display: 'flex' }} aria-label="Überblick">
        <div className="tco-tour-spieler__figur"><FigurVorschau aussehen={p.aussehen} links={p.hand === 'links'} hoehe={170} dunkel={dunkel} /></div>
        <div className="tco-tour-spieler__wer">
          <span className="tco-tour-leise">{p.cpu ? 'Computergegner' : p.mitglied ?? ''}{p.ich ? ' · So sehen dich die anderen' : ''}</span>
          <span>{handName(p.hand, frau)}{p.rueckhand && ` · ${p.rueckhand === 'beid' ? 'beidhändige' : 'einhändige'} Rückhand`}</span>
          <div className="tco-tour-chips">
            <span className="tco-tour-marke" data-art="marke">{stilName(p.stil, frau)}</span>
            {p.zuege.map((z) => <span key={z} className="tco-tour-marke" title={ZUEGE[z].text}>{ZUEGE[z].name}</span>)}
          </div>
          <span className="tco-tour-leise tco-tour-klein">{STILE[p.stil].text}</span>
        </div>
        <div className="tco-tour-kennzahl"><span>Rangliste</span><b>{p.rang ?? '–'}</b><span>{zahl(p.punkte)} Punkte</span></div>
        <div className="tco-tour-kennzahl"><span>Stärke</span><RatingIndicator readonly max={5} value={p.sterne} accessibleName={`Stärke ${p.sterne.toLocaleString('de-DE')} von 5 Sternen`} /><span>Turniere {p.turniere} · Titel {p.titel} · Bilanz {p.bilanz[0]}:{p.bilanz[1]}</span></div>
      </section>
      <section aria-label="Profil"><Netzdiagramm werte={p.achsen} vergleich={v?.achsen} />
        {v && <span className="tco-tour-legende"><span>{p.name}</span><span data-wer="du">du ({v.sterne.toLocaleString('de-DE')} Sterne)</span></span>}
      </section>
      <section aria-label="Stärken und Schwächen">
        <Marken titel="Stärken" liste={p.staerken} art="gut" leer="Keine auffällige Stärke, alles gleich gut." />
        <Marken titel="Schwächen" liste={p.schwaechen} leer="Keine auffällige Schwäche." />
        {p.spezial.length > 0 && <Marken titel="Spezial-Skills" liste={p.spezial} art="marke" leer="" />}
        <span className="tco-tour-leise tco-tour-klein">Gemessen am eigenen Schnitt: Hier ist {p.name} besser oder schlechter als sonst. Wie stark {frau ? 'sie' : 'er'} insgesamt ist, zeigen die Sterne.</span>
      </section>
      {v && (
        <section className="tco-tour-profil__breit" aria-label="Tipp zum Matchplan">
          <h4 className="tco-tour-zwischentitel">Tipp zum Matchplan</h4>
          <span><b>{PLAENE[v.tipp.plan].name}.</b> {v.tipp.grund}</span>
          <span className="tco-tour-leise tco-tour-klein">{v.tipp.coach ? `Das rät ${v.tipp.coach}, dein Coach. ` : ''}Ein Rat, keine Garantie: Kraft, Form und Matchplan deines Gegners bleiben geheim.</span>
        </section>
      )}
      {v && (
        <section className="tco-tour-profil__breit" aria-label="Eure Spiele gegeneinander">
          <h4 className="tco-tour-zwischentitel">Eure Spiele gegeneinander{v.spiele.length > 0 && ` · du ${v.bilanz[0]}:${v.bilanz[1]}`}</h4>
          {v.spiele.length ? <Ergebnisse liste={v.spiele} onSpiel={onSpiel} /> : <span className="tco-tour-leise">Ihr habt noch nicht gegeneinander gespielt.</span>}
        </section>
      )}
      <section className="tco-tour-profil__breit" aria-label="Letzte Ergebnisse">
        <h4 className="tco-tour-zwischentitel">Letzte Ergebnisse</h4>
        {p.spiele.length ? (
          <Ergebnisse liste={p.spiele} onSpiel={onSpiel} />
        ) : <span className="tco-tour-leise">Noch kein Turnierspiel beendet.</span>}
        <span className="tco-tour-leise tco-tour-klein">Bis zu zehn Turnierspiele, das neueste oben. Forderungsspiele stehen nur unter „Eure Spiele gegeneinander“. Matchplan, Kraft und Form bleiben geheim.</span>
      </section>
    </div>
  );
}

export function Gegnerprofil({ wer, dunkel, onClose, onSpiel }: { /** Kennung: s<Nummer> oder c<Name> */ wer: string; dunkel: boolean; onClose: () => void; onSpiel: (id: string) => void }) {
  const [p, setP] = useState<SpielerProfil | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    let alt = false;
    tourApi.profil(wer).then((r) => { if (!alt) setP(r); }).catch((e) => { if (!alt) setFehler(`Das Profil konnte nicht geladen werden: ${fehlerText(e)}`); });
    return () => { alt = true; };
  }, [wer]);
  return (
    <Dialog open headerText={p?.name ?? 'Profil'} style={{ width: DIALOG_BREITE.M }} onClose={onClose} footer={<FussLeiste endContent={<Button design="Emphasized" onClick={onClose}>Schließen</Button>} />}>
      <div className="tco-tour-dialog">
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        {!p && !fehler && <BusyIndicator active delay={300} />}
        {p && <Inhalt p={p} dunkel={dunkel} onSpiel={onSpiel} />}
      </div>
    </Dialog>
  );
}
