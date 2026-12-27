import { Fragment, useState } from 'react';
import { Button, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { Attribute, Attributes } from '@core/components/Attributes';
import { Section } from '@core/components/Section';
import { useKlein } from '@core/geraet';
import { useCan } from '@core/session';
import { BelegeDialog } from '../fi/FiDialoge';
import { TKontenDialog } from '../fi/FiTKonten';
import '../haushalt/haushalt.css';
import { dat, eur } from '../util';
import type { Abgleich, Bankbestand } from './typen';

const GRUPPEN = [{ titel: 'Konten und Kasse', darlehen: false }, { titel: 'Darlehen (negativ = Schulden)', darlehen: true }];

const summe = (k: Bankbestand[], f: 'anfang' | 'ende' | 'delta') => eur(Math.round(k.reduce((s, x) => s + x[f], 0) * 100) / 100);
/** Am Handy stehen Anfang und Ende unter dem Namen, sonst in eigenen Spalten */
const Bestand = ({ k, klein }: { k: Bankbestand[]; klein: boolean }) => (klein ? <small>01.01.: {summe(k, 'anfang')}<br />31.12.: {summe(k, 'ende')}</small> : null);

/** Anfang, Ende und Veränderung eines Kontos oder die Summe mehrerer */
function Betraege({ k, klein }: { k: Bankbestand[]; klein: boolean }) {
  if (klein) return <td className="z">{summe(k, 'delta')}</td>;
  return <><td className="z">{summe(k, 'anfang')}</td><td className="z">{summe(k, 'ende')}</td><td className="z">{summe(k, 'delta')}</td></>;
}

/** Konten, Kasse und Darlehen mit Anfangs- und Endbestand; ihre Veränderung muss dem Gewinn entsprechen – in Jahresabschluss und Kassenprüfung gleich */
export function SollHaben({ a, jahr }: { a: Abgleich; jahr: number }) {
  const [nr, setNr] = useState<string | null>(null);
  const [beleg, setBeleg] = useState<string | null>(null);
  const fi = useCan()('tco.fi:display');
  const n = a.buchungen.length;
  const klein = useKlein();
  return (
    <Section title="Konten, Kasse und Darlehen zum Gewinn">
      <Attributes>
        <Attribute label={`Gewinn ${jahr}`} strong>{eur(a.ergebnis)}</Attribute>
        <Attribute label="Veränderung Konten, Kasse, Darlehen" strong>{eur(a.geld)}</Attribute>
        <Attribute label="Saldo zum Gewinn" strong><ObjectStatus state={a.differenz === 0 ? 'Positive' : 'Negative'}><b>{eur(a.differenz)}{a.stimmt ? ' – stimmt' : ''}</b></ObjectStatus></Attribute>
      </Attributes>
      <div className="hh-roll" style={{ marginTop: '0.75rem' }}>
        <table className="hh-tab">
          <thead><tr><th>Konto</th>{!klein && <><th className="z">Anfangsbestand 01.01.{jahr}</th><th className="z">Endbestand 31.12.{jahr}</th></>}<th className="z">Veränderung</th></tr></thead>
          <tbody>
            {GRUPPEN.map((g) => {
              const konten = a.konten.filter((k) => (k.kennzahl === 'BK') === g.darlehen);
              if (!konten.length) return null;
              return (
                <Fragment key={g.titel}>
                  <tr className="hh-bereich"><td className="name">{g.titel}<Bestand k={konten} klein={klein} /></td><Betraege k={konten} klein={klein} /></tr>
                  {konten.map((k) => (
                    <tr key={k.konto}><td className="name">{k.konto} {k.name}<Bestand k={[k]} klein={klein} />{!klein && <small>Herkunft Anfangsbestand: {k.quelle}</small>}</td><Betraege k={[k]} klein={klein} /></tr>
                  ))}
                </Fragment>
              );
            })}
            <tr className="hh-summe"><td className="name">Summe aller Konten<Bestand k={a.konten} klein={klein} /></td><Betraege k={a.konten} klein={klein} /></tr>
            <tr><td className="name" colSpan={klein ? 1 : 3}>Gewinn {jahr} (Einnahmen − Ausgaben)</td><td className="z">{eur(a.ergebnis)}</td></tr>
            <tr className="hh-summe"><td className="name" colSpan={klein ? 1 : 3}>Saldo (Gewinn − Veränderung), muss 0,00 € sein</td>
              <td className="z"><ObjectStatus state={a.differenz === 0 ? 'Positive' : 'Negative'}><b>{eur(a.differenz)}</b></ObjectStatus></td></tr>
          </tbody>
        </table>
      </div>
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
          {eur(a.rest)} des Saldos {n > 0 ? 'kommen nicht aus diesen Buchungen' : 'kommen nicht aus einzelnen Buchungen'}. Prüfe die Kennzahl der Konten im Kontenstamm und die von Hand gepflegten Anfangsbestände.
        </MessageStrip>
      )}
      <TKontenDialog internenr={nr} onClose={() => setNr(null)} onBeleg={setBeleg} />
      <BelegeDialog internenr={beleg} edit={false} onClose={() => setBeleg(null)} onChanged={() => undefined} />
    </Section>
  );
}
