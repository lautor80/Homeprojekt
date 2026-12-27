import { useState } from 'react';
import { Button, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { Attribute, Attributes } from '@core/components/Attributes';
import { Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { BelegeDialog } from '../fi/FiDialoge';
import { TKontenDialog } from '../fi/FiTKonten';
import '../haushalt/haushalt.css';
import { dat, eur } from '../util';
import type { Abgleich } from './typen';

/** Prüfung Soll = Haben – in Jahresabschluss und Kassenprüfung gleich */
export function SollHaben({ a, jahr }: { a: Abgleich; jahr: number }) {
  const [nr, setNr] = useState<string | null>(null);
  const [beleg, setBeleg] = useState<string | null>(null);
  const fi = useCan()('tco.fi:display');
  const n = a.buchungen.length;
  return (
    <Section title="Prüfung Soll = Haben">
      <Attributes>
        <Attribute label={`Ergebnis ${jahr}`} strong>{eur(a.ergebnis)}</Attribute>
        <Attribute label="Veränderung Konten, Kasse, Darlehen" strong>{eur(a.geld)}</Attribute>
        <Attribute label="Differenz" strong><ObjectStatus state={a.differenz === 0 ? 'Positive' : 'Negative'}><b>{a.differenz === 0 ? 'stimmt' : eur(a.differenz)}</b></ObjectStatus></Attribute>
      </Attributes>
      {a.konten.length > 0 && (
        <div className="hh-roll" style={{ margin: '0.5rem 0' }}>
          <table className="hh-tab" aria-label={`Aufstellung der Konten, Kasse und Darlehen ${jahr}`}>
            <thead><tr><th>Konto</th><th className="z">Anfangsbestand 01.01.{jahr}</th><th className="z">Endbestand 31.12.{jahr}</th><th className="z">Veränderung</th></tr></thead>
            <tbody>
              {a.konten.map((k) => (
                <tr key={k.konto}>
                  <td className="name">{k.konto} {k.name}{k.kennzahl === 'BK' && <small>Darlehen</small>}</td>
                  <td className="z">{eur(k.anfang)}</td><td className="z">{eur(k.ende)}</td><td className="z">{eur(k.delta)}</td>
                </tr>
              ))}
              <tr className="hh-summe"><td>Summe Konten, Kasse, Darlehen</td><td className="z">{eur(a.anfang)}</td><td className="z">{eur(a.ende)}</td><td className="z">{eur(a.geld)}</td></tr>
              <tr><td>Ergebnis {jahr} (Einnahmen − Ausgaben)</td><td /><td /><td className="z">{eur(a.ergebnis)}</td></tr>
              <tr className="hh-summe"><td>Saldo (Ergebnis − Veränderung)</td><td /><td />
                <td className="z"><ObjectStatus state={a.differenz === 0 ? 'Positive' : 'Negative'}><b>{eur(a.differenz)}</b></ObjectStatus></td></tr>
            </tbody>
          </table>
        </div>
      )}
      {n > 0 && (
        <MessageStrip design="Critical" hideCloseButton style={{ margin: '0.5rem 0' }}>
          {n === 1 ? 'Bei einer Buchung sind' : `Bei ${n} Buchungen sind`} Soll und Haben nicht gleich hoch. Ergänze die fehlenden Gegenkonten in den FI-Belegen mit „Kontierung ändern“. In einer abgeschlossenen Periode musst du sie dafür zuerst wieder öffnen.
        </MessageStrip>
      )}
      {n > 0 && (
        <div className="hh-roll">
          <table className="hh-tab">
            <thead><tr><th>Buchung</th><th>Datum</th><th>Text</th><th className="z">Soll</th><th className="z">Haben</th><th className="z">Differenz</th></tr></thead>
            <tbody>
              {a.buchungen.map((b) => (
                <tr key={b.internenr}>
                  <td>{fi ? <Button design="Transparent" tooltip="Buchungssatz als T-Konten anzeigen" onClick={() => setNr(b.internenr)}>{b.internenr}</Button> : b.internenr}</td>
                  <td>{b.datum ? dat(b.datum) : ''}</td><td className="name">{b.text}</td>
                  <td className="z">{eur(b.soll)}</td><td className="z">{eur(b.haben)}</td><td className="z">{eur(b.differenz)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {a.rest !== 0 && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>
          {eur(a.rest)} der Differenz {n > 0 ? 'kommen nicht aus diesen Buchungen' : 'kommen nicht aus einzelnen Buchungen'}. Prüfe die Kennzahl der Konten im Kontenstamm und die von Hand gepflegten Anfangsbestände.
        </MessageStrip>
      )}
      <TKontenDialog internenr={nr} onClose={() => setNr(null)} onBeleg={setBeleg} />
      <BelegeDialog internenr={beleg} edit={false} onClose={() => setBeleg(null)} onChanged={() => undefined} />
    </Section>
  );
}
