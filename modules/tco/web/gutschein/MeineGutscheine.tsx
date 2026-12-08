import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, Dialog, Input, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Empty, Section } from '@core/components/Section';
import { PdfDialog } from '@core/components/PdfDialog';
import { JetztBezahlen, useAngebot } from '../zahlung/JetztBezahlen';
import { toast } from '@core/toast';
import { dat, eur } from '../util';
import { GS, menge, type Gutschein } from './typen';
import '../haushalt/haushalt.css';
import { zahlLesen } from '@core/zahlen';

/**
 * Mein Bereich → Meine Gutscheine: Guthaben aus Gutscheinen und Zehnerkarten sehen und einen Gutschein mit dem Code einlösen.
 * Der QR-Code auf dem Gutschein öffnet diese Seite mit vorbelegtem Code. Verrechnet wird automatisch mit den Hallenrechnungen.
 * Online kaufen (SumUp bzw. PayPal, wenn eingeschaltet): Gutschein mit frei gewähltem Wert oder Zehnerkarte – für sich selbst
 * (gleich eingelöst) oder zum Verschenken (Code und PDF stehen dann unter „Online gekauft“).
 */
interface Ueberweisung { nummer: string; rgnr: string; betrag: number; empfaenger: string; iban: string; bic: string | null; zweck: string; qr: string }
interface Daten { person: string | null; hinweis: string | null; gutscheine: Gutschein[]; gekauft: (Gutschein & { code: string | null })[]; zehnerkarte_preis: number | null; text?: string }

export function MeineGutscheine() {
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Daten | null>(null);
  const [code, setCode] = useState(params.get('code') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const angebot = useAngebot();
  const [kauf, setKauf] = useState<{ art: 'WERT' | 'STUNDEN'; wert: string; fuer: string; von: string; widmung: string; fuer_mich: boolean }>({ art: 'WERT', wert: '', fuer: '', von: '', widmung: '', fuer_mich: false });
  const [pdf, setPdf] = useState<{ id: number; nummer: string } | null>(null);
  /** Bestellung mit Überweisung: Daten und GiroCode zum Bezahlen */
  const [ueb, setUeb] = useState<Ueberweisung | null>(null);
  const kaufbar = !!angebot && (angebot.gutschein_ueberweisung || angebot.GUTSCHEIN.length > 0);
  const wunsch = () => ({ art: kauf.art, wert: kauf.art === 'WERT' ? wertZahl : null, fuer: kauf.fuer || null, von: kauf.von || null, widmung: kauf.widmung || null, fuer_mich: kauf.fuer_mich });
  async function bestellen() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<Daten & { ueberweisung: Ueberweisung }>(`${GS}/meine/bestellen`, wunsch());
      setD(r); setUeb(r.ueberweisung); setKauf({ ...kauf, wert: '', fuer: '', von: '', widmung: '' });
      if (r.text) toast(r.text, 7000);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const ueberweisungZeigen = (id: number) => api.get<Ueberweisung>(`${GS}/meine/${id}/ueberweisung`).then(setUeb).catch((e) => setError((e as Error).message));
  const wertZahl = (zahlLesen(kauf.wert) ?? 0);
  const wertOk = kauf.art === 'STUNDEN' || (angebot ? Number.isInteger(wertZahl) && wertZahl >= angebot.gutschein_min && wertZahl <= angebot.gutschein_max : false);
  useEffect(() => { api.get<Daten>(`${GS}/meine`).then(setD).catch((e) => setError((e as Error).message)); }, []);
  async function einloesen() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<Daten>(`${GS}/meine/einloesen`, { code });
      setD(r); setCode(''); if (r.text) toast(r.text, 7000);
      if (params.has('code')) { params.delete('code'); setParams(params, { replace: true }); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <AppPage title="Meine Gutscheine" subtitle="Guthaben aus Gutscheinen und Zehnerkarten – wird automatisch mit den Hallenbuchungen verrechnet">
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <>
          {d.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>{d.hinweis}</MessageStrip>}
          {!d.hinweis && (
            <Section title="Gutschein einlösen">
              <div className="hh-leiste" style={{ alignItems: 'flex-end' }}>
                <label className="hh-feld" style={{ flex: '0 1 18rem' }}><span>Einlösecode vom Gutschein (drei Gruppen mit je vier Zeichen)</span>
                  <Input style={{ width: '100%' }} value={code} maxlength={40} placeholder="XXXX-XXXX-XXXX" accessibleName="Einlösecode" onInput={(x) => setCode(x.target.value)} /></label>
                <Button design="Emphasized" disabled={busy || !code.trim()} onClick={einloesen}>Einlösen</Button>
              </div>
              <Text className="portal-muted portal-small">Eingelöst wird für {d.person}. Das Guthaben erscheint danach unten und auf Ihrer nächsten Hallenrechnung als eigene Zeile.</Text>
            </Section>
          )}
          {!d.hinweis && kaufbar && angebot && (kauf.art === 'WERT' || d.zehnerkarte_preis) && (
            <Section title="Gutschein kaufen">
              <div className="hh-leiste" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
                {d.zehnerkarte_preis ? (
                  <SegmentedButton accessibleName="Was kaufen" onSelectionChange={(x) => setKauf({ ...kauf, art: ((x.detail.selectedItems[0] as HTMLElement).dataset.a ?? 'WERT') as 'WERT' | 'STUNDEN' })}>
                    <SegmentedButtonItem data-a="WERT" selected={kauf.art === 'WERT'}>Gutschein</SegmentedButtonItem>
                    <SegmentedButtonItem data-a="STUNDEN" selected={kauf.art === 'STUNDEN'}>Zehnerkarte · {eur(d.zehnerkarte_preis)}</SegmentedButtonItem>
                  </SegmentedButton>
                ) : null}
                {kauf.art === 'WERT' && (
                  <label className="hh-feld" style={{ flex: '0 1 10rem' }}><span>Wert in Euro ({angebot.gutschein_min}–{angebot.gutschein_max})</span>
                    <Input style={{ width: '100%' }} value={kauf.wert} maxlength={6} accessibleName="Wert in Euro" onInput={(x) => setKauf({ ...kauf, wert: x.target.value })} /></label>
                )}
                <CheckBox text="Für mich – gleich als mein Guthaben einlösen" checked={kauf.fuer_mich} onChange={(x) => setKauf({ ...kauf, fuer_mich: x.target.checked })} />
              </div>
              {!kauf.fuer_mich && (
                <div className="hh-leiste" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <label className="hh-feld" style={{ flex: '1 1 12rem' }}><span>Für (steht auf dem Gutschein)</span><Input style={{ width: '100%' }} value={kauf.fuer} maxlength={120} onInput={(x) => setKauf({ ...kauf, fuer: x.target.value })} /></label>
                  <label className="hh-feld" style={{ flex: '1 1 12rem' }}><span>Von</span><Input style={{ width: '100%' }} value={kauf.von} maxlength={120} onInput={(x) => setKauf({ ...kauf, von: x.target.value })} /></label>
                  <label className="hh-feld" style={{ flex: '2 1 20rem' }}><span>Widmung (optional)</span><TextArea rows={2} style={{ width: '100%' }} value={kauf.widmung} maxlength={400} onInput={(x) => setKauf({ ...kauf, widmung: x.target.value })} /></label>
                </div>
              )}
              <div style={{ marginTop: '0.5rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                {angebot.gutschein_ueberweisung && (
                  <Button design="Emphasized" icon="qr-code" disabled={busy || !wertOk} onClick={bestellen}>
                    Bestellen und überweisen{kauf.art === 'STUNDEN' ? ` · ${eur(d.zehnerkarte_preis ?? 0)}` : wertOk ? ` · ${eur(wertZahl)}` : ''}
                  </Button>
                )}
                <JetztBezahlen ziel="GUTSCHEIN" bezug={null} disabled={!wertOk} kompakt={angebot.gutschein_ueberweisung} betrag={kauf.art === 'STUNDEN' ? d.zehnerkarte_preis : wertOk ? wertZahl : null}
                               onError={setError} gutschein={wunsch()} />
              </div>
              <Text className="portal-muted portal-small">
                {kauf.art === 'STUNDEN' ? 'Zehn Hallenstunden, egal zu welcher Tageszeit. ' : 'Der Gutschein gilt für alles auf der Hallenrechnung. '}
                Gültig bis Ende des dritten Jahres.
                {angebot.gutschein_ueberweisung ? ' Bei der Bestellung erhalten Sie einen QR-Code für die Überweisung; gültig wird der Gutschein, sobald die Zahlung eingegangen ist.' : ''}
                {' '}Danach {kauf.fuer_mich ? 'steht das Guthaben unten.' : 'stehen Code und Gutschein (PDF) unter „Gekauft“ – zum Ausdrucken oder Weiterschicken.'}
                {angebot.hinweis ? ` ${angebot.hinweis}` : ''}
              </Text>
            </Section>
          )}
          {d.gekauft.length > 0 && (
            <Section title="Gekauft" count={d.gekauft.length} flush>
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Gutschein</th><th className="z">Wert</th><th>Code</th><th>Stand</th><th /></tr></thead>
                  <tbody>
                    {d.gekauft.map((g) => (
                      <tr key={g.id}>
                        <td className="name"><b>{g.art_text} {g.nummer}</b><small>{g.fuer ? `für ${g.fuer} · ` : ''}gekauft {dat(g.ausgestellt_am.slice(0, 10))}</small></td>
                        <td className="z">{menge(g.art, g.wert)}</td>
                        <td>{g.code ? <b>{g.code}</b> : g.status === 'BESTELLT' ? <span className="portal-muted">nach Zahlungseingang</span>
                          : <span className="portal-muted">eingelöst{g.inhaber ? ` von ${g.inhaber}` : ''}</span>}</td>
                        <td>{g.status === 'STORNIERT' ? <ObjectStatus state="Negative">storniert</ObjectStatus>
                          : g.status === 'BESTELLT' ? <ObjectStatus state="Critical">wartet auf Zahlung</ObjectStatus> : g.status_text}</td>
                        <td>{g.status === 'BESTELLT'
                          ? <Button design="Transparent" icon="qr-code" onClick={() => ueberweisungZeigen(g.id)}>Überweisung</Button>
                          : g.status !== 'STORNIERT' && <Button design="Transparent" icon="pdf-attachment" onClick={() => setPdf({ id: g.id, nummer: g.nummer })}>PDF</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
          <Section title="Mein Guthaben" count={d.gutscheine.length} flush>
            {d.gutscheine.length === 0 ? <Empty>Noch kein Gutschein eingelöst.</Empty> : (
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Gutschein</th><th className="z">Wert</th><th className="z">Verbraucht</th><th className="z">Rest</th><th>Gültig bis</th></tr></thead>
                  <tbody>
                    {d.gutscheine.map((g) => (
                      <tr key={g.id}>
                        <td className="name"><b>{g.art_text} {g.nummer}</b>{g.von && <small>von {g.von}</small>}</td>
                        <td className="z">{menge(g.art, g.wert)}</td><td className="z">{g.verbraucht ? menge(g.art, g.verbraucht) : ''}</td>
                        <td className="z"><b>{menge(g.art, g.rest)}</b></td>
                        <td>{dat(g.gueltig_bis)}{g.abgelaufen && <> <ObjectStatus state="Negative">abgelaufen</ObjectStatus></>}{!g.abgelaufen && g.rest === 0 && <> <ObjectStatus state="None">aufgebraucht</ObjectStatus></>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </>
      )}
      {ueb && (
        <Dialog open headerText={`Gutschein ${ueb.nummer} – bitte überweisen`} onClose={() => setUeb(null)}
                footer={<div style={{ display: 'flex', justifyContent: 'flex-end', width: '100%' }}><Button design="Emphasized" onClick={() => setUeb(null)}>Fertig</Button></div>}>
          <div style={{ display: 'grid', gap: '0.5rem', maxWidth: '24rem' }}>
            <img src={ueb.qr} alt="QR-Code für die Überweisung (GiroCode)" style={{ width: 'min(15rem, 70vw)', height: 'auto', justifySelf: 'center', background: '#fff', padding: '0.5rem', borderRadius: '0.5rem' }} />
            <Text className="portal-muted portal-small" style={{ textAlign: 'center' }}>GiroCode – mit der Banking-App scannen, alle Angaben sind vorausgefüllt.</Text>
            <table className="hh-tab"><tbody>
              <tr><td>Empfänger</td><td><b>{ueb.empfaenger}</b></td></tr>
              <tr><td>IBAN</td><td><b>{ueb.iban.replace(/(.{4})/g, '$1 ').trim()}</b></td></tr>
              {ueb.bic && <tr><td>BIC</td><td>{ueb.bic}</td></tr>}
              <tr><td>Betrag</td><td><b>{eur(ueb.betrag)}</b></td></tr>
              <tr><td>Verwendungszweck</td><td><b>{ueb.zweck}</b></td></tr>
            </tbody></table>
            <Text>Gültig wird der Gutschein, sobald die Zahlung beim Verein eingegangen ist – dann stehen Code und PDF hier unter „Gekauft“. Die Angaben finden Sie dort jederzeit wieder.</Text>
          </div>
        </Dialog>
      )}
      {pdf && <PdfDialog url={`${GS}/meine/${pdf.id}/pdf`} title={`Gutschein ${pdf.nummer}`} filename={`Gutschein ${pdf.nummer}.pdf`} onClose={() => setPdf(null)} />}
    </AppPage>
  );
}
