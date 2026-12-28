import { useEffect, useState } from 'react';
import { BusyIndicator, Button, MessageStrip } from '@ui5/webcomponents-react';
import { fehlerText, tourApi, wocheKurz, zahl, type RangZeile, type TurnierKurz } from './api';
import { FordernDialog } from './Forderungen';
import { GEWERTET, WOCHEN_GUELTIG } from './regeln';
import { Karte, Formkurve, KatMarke, ProfilKnopf } from './teile';

function Bewegung({ z }: { z: RangZeile }) {
  if (z.vorher === null) return <span className="tco-tour-bewegung" aria-label="neu in der Rangliste">neu</span>;
  const d = z.vorher - z.platz;
  if (d === 0) return <span className="tco-tour-bewegung" aria-label="unverändert">–</span>;
  return <span className="tco-tour-bewegung" data-richtung={d > 0 ? 'auf' : 'ab'} aria-label={`${Math.abs(d)} ${Math.abs(d) === 1 ? 'Platz' : 'Plätze'} ${d > 0 ? 'gestiegen' : 'gefallen'}`}>{d > 0 ? '▲' : '▼'}{Math.abs(d)}</span>;
}

export function Rangliste({ stand, punkte, onProfil, onNeu }: { /** Profil eines Teilnehmers öffnen */ onProfil: (wer: string) => void; stand: number; punkte: number; /** nach einer Forderung: Stand neu laden */ onNeu: () => void }) {
  const [zeilen, setZeilen] = useState<RangZeile[] | null>(null);
  const [turniere, setTurniere] = useState<TurnierKurz[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  /** Zeile, deren Spieler gerade gefordert wird (Dialog) */
  const [fordern, setFordern] = useState<RangZeile | null>(null);
  useEffect(() => {
    let alt = false;
    tourApi.rangliste().then((r) => { if (!alt) setZeilen(r); }).catch((e) => { if (!alt) setFehler(`Die Rangliste konnte nicht geladen werden: ${fehlerText(e)}`); });
    tourApi.turniere().then((t) => { if (!alt) setTurniere(t); }).catch((e) => { if (!alt) setFehler(`Deine Ergebnisse konnten nicht geladen werden: ${fehlerText(e)}`); });
    return () => { alt = true; };
  }, [stand]);
  const meine = turniere.filter((t) => t.meinErgebnis).sort((a, b) => b.woche.localeCompare(a.woche));
  const ich = zeilen?.find((z) => z.ich), forderbar = !!zeilen?.some((z) => z.spieler);

  return (
    <div className="tco-tour-rangliste">
      <Karte titel="Club-Rangliste" zusatz={`es zählen die besten ${GEWERTET} Turniere der letzten ${WOCHEN_GUELTIG} Wochen`}>
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        {!zeilen && !fehler && <BusyIndicator active delay={300} />}
        {zeilen && !zeilen.length && <span className="tco-tour-leise">Noch hat niemand Punkte gesammelt. Melde dich zum nächsten Turnier an.</span>}
        {zeilen && zeilen.length > 0 && (
          <div className="tco-tour-tabelle" tabIndex={0} role="group" aria-label="Rangliste">
            <div className="portal-tabrahmen"><table>
              <thead><tr><th scope="col">Platz</th><th scope="col"><span className="tco-tour-nurlesen">Veränderung</span></th><th scope="col">Spieler</th><th scope="col" className="tco-tour-ab-tablet">Mitglied</th><th scope="col" className="tco-tour-ab-tablet">Zuletzt</th><th scope="col" className="tco-tour-zahl">Punkte</th><th scope="col" className="tco-tour-zahl tco-tour-ab-tablet">Turniere</th><th scope="col" className="tco-tour-zahl tco-tour-ab-tablet" title="Sammelstücke: eine Tasse je Turniersieg">Tassen</th>{forderbar && <th scope="col"><span className="tco-tour-nurlesen">Fordern</span></th>}</tr></thead>
              <tbody>
                {zeilen.map((z) => (
                  <tr key={`${z.platz}-${z.name}`} data-ich={z.ich} aria-current={z.ich ? 'true' : undefined}>
                    <td><b>{z.platz}</b></td><td><Bewegung z={z} /></td>
                    <th scope="row"><ProfilKnopf wer={z.wer} name={z.name} onProfil={onProfil} />{z.ich && <span className="tco-tour-marke" data-art="marke">du</span>}<span className="tco-tour-leise tco-tour-klein tco-tour-nur-handy">{z.mitglied} <Formkurve kurve={z.kurve} /></span></th>
                    <td className="tco-tour-leise tco-tour-ab-tablet">{z.mitglied}</td><td className="tco-tour-ab-tablet"><Formkurve kurve={z.kurve} /></td><td className="tco-tour-zahl"><b>{zahl(z.punkte)}</b></td><td className="tco-tour-zahl tco-tour-ab-tablet">{z.turniere}</td><td className="tco-tour-zahl tco-tour-ab-tablet">{z.tassen || '–'}</td>
                    {forderbar && <td className="tco-tour-fordern-zelle">{z.spieler && <Button className="tco-tour-fordern" icon="competitor" design="Transparent" accessibleName={`${z.name} fordern`} tooltip={`${z.name} zu einem Spiel außer der Reihe fordern`} onClick={() => setFordern(z)} />}</td>}
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        )}
        {zeilen && zeilen.length > 0 && <span className="tco-tour-leise tco-tour-klein">Tippe auf einen Namen, um Stärken, Schwächen und Ergebnisse zu sehen.</span>}
      </Karte>
      <div className="tco-tour-spalte">
        <Karte titel="Deine Punkte">
          <div className="tco-tour-kennzahl tco-tour-kennzahl--gross"><b>{zahl(punkte)}</b><span>{ich ? `Platz ${ich.platz} der Rangliste` : 'noch nicht in der Rangliste'}</span></div>
        </Karte>
        <Karte titel="Deine gewerteten Ergebnisse" zusatz="letzte Wochen">
          {meine.length ? (
            <ul className="tco-tour-liste">
              {meine.map((t) => <li key={t.woche}><span><KatMarke kat={t.kategorie} /> {t.name} <span className="tco-tour-leise tco-tour-klein">ab {wocheKurz(t.woche)}</span></span><span>{t.meinErgebnis!.runde} · <b>{zahl(t.meinErgebnis!.punkte)}</b></span></li>)}
            </ul>
          ) : <span className="tco-tour-leise">Du hast in den letzten Wochen noch kein Turnier gespielt.</span>}
          <span className="tco-tour-leise tco-tour-klein">Punkte je Runde und Kategorie nach dem Muster der ATP-Tour. Ein Ergebnis zählt {WOCHEN_GUELTIG} Wochen lang.</span>
        </Karte>
      </div>
      {fordern?.spieler && <FordernDialog gegnerId={fordern.spieler} onClose={() => setFordern(null)} onFertig={() => { setFordern(null); onNeu(); }} />}
    </div>
  );
}
