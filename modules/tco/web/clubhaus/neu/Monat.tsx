import { Button, Link, MessageStrip, Title } from '@ui5/webcomponents-react';
import { dat, eur } from '../../util';
import { BelegLinks } from './BelegLinks';
import { MONATE, type Monat, type Reiter } from './typen';

/** Reiter „Monat“: Abrechnung mit der Wirtin mit Herkunft je Zeile, daneben SumUp im Monat und die Barkasse */
export function MonatSicht({ m, gehe, busy, oeffnen, berechnen }: { m: Monat; gehe: (r: Reiter) => void; busy: boolean; oeffnen: (dok: string) => void; /** fehlt ohne Pflegerecht */ berechnen?: (jahre: number[]) => void }) {
  const s = m.sumup;
  const ungebucht = s ? Math.round((s.summe - s.gebucht) * 100) / 100 : 0;
  const klaer = s ? s.nurSumup.anzahl + s.nurPortal.anzahl : 0;
  const ein = (b: number) => <td className="portal-chn__ein">{eur(-b)}</td>;
  return (
    <>
    {!!m.vorjahrFehlt && (
      <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Der Vortrag aus {m.jahr - 1} passt nicht zu FI: Die Forderungsliste {m.jahr - 1} weicht bei den Einzahlungen um {eur(Math.abs(m.vorjahrFehlt))} von Konto {m.konto} ab.{' '}
        {berechnen ? <>Prüfe die Buchungen und berechne dann beide Jahre neu.
          <div style={{ marginTop: '0.5rem' }}><Button disabled={busy} icon="simulate" onClick={() => berechnen([m.jahr - 1, m.jahr])}>{`${m.jahr - 1} und ${m.jahr} neu berechnen`}</Button></div></>
          : 'Bitte jemanden mit Pflegerecht, die Forderungsliste neu zu berechnen.'}
      </MessageStrip>
    )}
    <div className="portal-chn__teilung">
      <section className="portal-chn__karte" aria-label="Abrechnung mit der Wirtin">
        <Title level="H5" style={{ padding: '0.875rem 0.875rem 0.5rem' }}>Abrechnung mit {m.wirt}</Title>
        <div className="portal-tabrahmen">
          <table className="portal-chn__tab">
            <thead><tr><th scope="col">Position</th><th scope="col">Betrag</th><th scope="col">Woher</th></tr></thead>
            <tbody>
              <tr><th scope="row">Verkaufswert der eingekauften Getränke</th><td>{eur(m.vk)}</td>
                <td>{m.rechnungen === 1 ? '1 Getränkerechnung' : `${m.rechnungen} Getränkerechnungen`}, VK laut Preisliste · <Link onClick={() => gehe('einkauf')}>Einkauf</Link></td></tr>
              <tr><th scope="row">Reinigung</th><td>{eur(m.reinigung)}</td><td>{m.montage} Montage zu {eur(m.reinigungJe)}</td></tr>
              <tr><th scope="row">Provision</th><td>{eur(m.provision)}</td><td>{m.provisionProz} % vom Verkaufswert</td></tr>
              <tr className="portal-chn__summe"><th scope="row">Forderung {MONATE[m.monat - 1]}</th><td>{eur(m.forderung)}</td><td /></tr>
              <tr><th scope="row"><Link onClick={() => gehe('geldeingang')}>Karte am SumUp-Leser</Link></th>{ein(m.eingang.karte)}
                <td>am Tag der Zahlung über 1360 gebucht, brutto</td></tr>
              <tr><th scope="row"><Link onClick={() => gehe('geldeingang')}>Bar eingezahlt</Link></th>{ein(m.eingang.bar)}<td>Buchungen über die Kasse auf Konto {m.konto}, zählen direkt</td></tr>
              {Math.abs(m.eingang.sonst) > 0.004 && <tr><th scope="row"><Link onClick={() => gehe('geldeingang')}>Übrige Buchungen</Link></th>{ein(m.eingang.sonst)}
                <td>auf Konto {m.konto}, z. B. Überweisung oder SumUp-Gutschrift ohne Auszahlungsdaten</td></tr>}
              <tr className="portal-chn__summe"><th scope="row">Offen aus {MONATE[m.monat - 1]}</th><td>{eur(m.offenMonat)}</td><td /></tr>
              <tr><th scope="row">Vortrag</th><td>{eur(m.vortrag)}</td><td>offener Posten bis Ende {m.monat === 1 ? `${m.jahr - 1}` : MONATE[m.monat - 2]}</td></tr>
              <tr className="portal-chn__ende"><th scope="row">{m.offen < -0.004 ? `Offen zugunsten ${m.wirt}` : 'Offen zugunsten Verein'}</th><td>{eur(Math.abs(m.offen))}</td>
                <td>{s && ungebucht > 0.004 ? `noch nicht gebucht: ${eur(ungebucht)} Karte` : ''}{m.abgelegt ? <>{s && ungebucht > 0.004 ? ' · ' : ''}abgelegt als Dokument <BelegLinks doks={[m.abgelegt]} oeffnen={oeffnen} /></> : ''}</td></tr>
            </tbody>
          </table>
        </div>
        <div className="portal-chn__leise portal-chn__klein" style={{ padding: '0.625rem 0.875rem' }}>
          Die Forderung rechnet wie bisher: Verkaufswert der eingekauften Getränke − Reinigung − Provision. Es zählt, was in FI auf Konto {m.konto} gebucht ist: Bargeld direkt, Kartenzahlungen am Tag der Zahlung, auch wenn SumUp sie noch nicht ausgezahlt hat.
        </div>
      </section>
      <div className="portal-chn__spalte">
        {s && (
          <section className="portal-chn__karte portal-chn__block" aria-label="SumUp im Monat">
            <Title level="H5">Kartenzahlungen im {MONATE[m.monat - 1]}</Title>
            {!s.da ? <span className="portal-chn__leise">{s.hinweis ?? 'SumUp ist nicht eingerichtet.'}</span> : <>
              <div className="portal-chn__drei">
                <div><span className="portal-chn__leise portal-chn__klein">Bezahlt</span><b className="portal-chn__zahl">{eur(s.summe)}</b></div>
                <div><span className="portal-chn__leise portal-chn__klein">Von SumUp ausgezahlt</span><b className="portal-chn__zahl">{eur(s.ausgezahlt)}</b></div>
                <div><span className="portal-chn__leise portal-chn__klein">Noch bei SumUp</span><b className="portal-chn__zahl">{eur(Math.round((s.summe - s.ausgezahlt) * 100) / 100)}</b></div>
              </div>
              <div className="portal-chn__paar"><span>{s.anzahl === 1 ? '1 Kartenzahlung' : `${s.anzahl} Kartenzahlungen`} der Theke, in FI gebucht</span><b className="portal-chn__zahl">{eur(s.gebucht)}</b></div>
              <div className="portal-chn__paar"><span>SumUp-Gebühren (trägt der Verein)</span><b className="portal-chn__zahl">{eur(s.gebuehren)}</b></div>
              {klaer > 0 && <div className="portal-chn__hinweis">
                <span><b>{klaer} zu klären:</b> {[s.nurSumup.anzahl ? `${eur(s.nurSumup.summe)} nur bei SumUp` : '', s.nurPortal.anzahl ? `${eur(s.nurPortal.summe)} nur im Portal` : ''].filter(Boolean).join(', ')}</span>
                <Link onClick={() => gehe('geldeingang')}>Ansehen</Link>
              </div>}
              {s.hinweis && <span className="portal-chn__leise portal-chn__klein">{s.hinweis}</span>}
            </>}
          </section>
        )}
        {m.kasse && (
          <section className="portal-chn__karte portal-chn__block" aria-label="Barkasse">
            <Title level="H5">Barkasse</Title>
            {m.kasse.letzter ? <>
              <div className="portal-chn__paar"><span>Letzter Abschluss {dat(m.kasse.letzter.datum)}</span><b className="portal-chn__zahl">Differenz {eur(m.kasse.letzter.differenz)}</b></div>
              <div className="portal-chn__paar"><span>Abgabe {eur(m.kasse.letzter.abgabe)}</span>
                {m.kasse.letzter.abgabe > 0 && !m.kasse.letzter.bestaetigt ? <span className="portal-chn__marke">noch nicht bestätigt</span> : <span className="portal-chn__leise">{m.kasse.letzter.abgabe > 0 ? 'bestätigt' : 'keine Abgabe'}</span>}</div>
            </> : <span className="portal-chn__leise">Noch kein Kassenabschluss an der Theke.</span>}
            {m.kasse.offen > 0 && <Button onClick={() => gehe('geldeingang')}>{m.kasse.offen === 1 ? '1 Abgabe bestätigen' : `${m.kasse.offen} Abgaben bestätigen`}</Button>}
          </section>
        )}
      </div>
    </div>
    </>
  );
}
