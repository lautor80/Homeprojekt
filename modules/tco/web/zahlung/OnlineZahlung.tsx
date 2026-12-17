import { useEffect, useState } from 'react';
import { Button, CheckBox, DatePicker, Link, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FieldBox, FormGrid, TextField } from '@core/components/FormFields';
import { Empty, Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { dat, eur } from '../util';
import { OZ, type Anbieter } from './JetztBezahlen';
import '../haushalt/haushalt.css';
import { zahlLesen } from '@core/zahlen';
import { ConfirmDialog } from '@core/components/ConfirmDialog';

/**
 * Kapitel „Online-Zahlung“ (Administration → Einstellungen → TC Oberthal): SumUp und PayPal ein- und ausschalten, je Anbieter
 * das Verrechnungskonto (FI), wofür online bezahlt werden kann, Grenzen für Gutscheine. Die Zugangsdaten stehen unter
 * Administration → Schnittstellen → Online-Zahlung. Darunter die Übersicht aller Zahlversuche mit Klärungsfällen und auf Knopfdruck
 * alle Transaktionen des SumUp-Kontos (live beim Anbieter abgefragt, auch Kartenterminal und Zahlungslinks).
 */
interface Cfg {
  sumup_aktiv: boolean; paypal_aktiv: boolean; konto_sumup: string | null; konto_paypal: string | null;
  rechnung: boolean; gutschein: boolean; veranstaltung: boolean; gutschein_min: number; gutschein_max: number; hinweis: string | null; gutschein_ueberweisung: boolean;
  /** Vorkasse für Hallenbuchungen (Erstkunden) und Zahlungsfrist in Minuten */
  vorkasse: 'AUS' | 'ERSTKUNDEN' | 'EXTERN'; vorkasse_minuten: number;
}
interface Stand {
  cfg: Cfg; anbieter: { anbieter: Anbieter; text: string; zugang: boolean; modus: string; webhook: string | null }[]; portal_url: string | null;
  vorkasse_arten: Record<Cfg['vorkasse'], string>;
}
/** Vorkasse einer Hallenbuchung (Übersicht für den Kassenwart) */
interface Vorkasse {
  bid: string; betrag: number; status: 'OFFEN' | 'BEZAHLT' | 'BESTAETIGT' | 'VERFALLEN' | 'STORNIERT'; status_text: string; bis: string; datum: string;
  von: string | null; bis_uhr: string | null; platz: string | null; kunde: string; erledigt_von: string | null; rgnr: string | null; bemerkung: string | null; zahlung: string | null;
}
const VK_STATE: Record<Vorkasse['status'], 'None' | 'Positive' | 'Negative' | 'Information' | 'Critical'> = {
  OFFEN: 'Critical', BEZAHLT: 'Positive', BESTAETIGT: 'Positive', VERFALLEN: 'None', STORNIERT: 'None',
};
interface Zahlung {
  id: number; referenz: string; anbieter_text: string; ziel_text: string; bezug: string | null; name: string | null; betrag: number; text: string;
  status: string; status_text: string; angelegt_am: string; bezahlt_am: string | null; internenr: string | null; ergebnis: string | null;
  klaerung: string | null; geklaert: boolean; fehler: string | null; transaktion: string | null;
}
/** Transaktion aus der Historie des SumUp-Kontos */
interface SuTx {
  id: string; code: string | null; zeitpunkt: string | null; betrag: number; waehrung: string; status: string; status_text: string;
  art: string; art_text: string; weg_text: string; karte: string | null; benutzer: string | null; beschreibung: string | null;
  portal: { referenz: string; text: string } | null;
}
interface SuListe { von: string; bis: string; haendler: string; mehr: boolean; transaktionen: SuTx[]; summen: { zahlungen: number; erstattungen: number; rueckbuchungen: number } }
const SU_STATE: Record<string, 'None' | 'Positive' | 'Negative' | 'Information' | 'Critical'> = { SUCCESSFUL: 'Positive', FAILED: 'Negative', CANCELLED: 'None', PENDING: 'Information' };
const isoTag = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
const zeitpunktText = (ts: string | null) => (ts ? new Date(ts).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' }) : '–');

const STATE: Record<string, 'None' | 'Positive' | 'Negative' | 'Information' | 'Critical'> = {
  NEU: 'None', OFFEN: 'Information', BEZAHLT: 'Positive', FEHLGESCHLAGEN: 'Negative', ABGELAUFEN: 'None', ABGEBROCHEN: 'None',
};

export function OnlineZahlungKapitel() {
  const can = useCan();
  const admin = can('tco.onlinezahlung:admin');
  const [s, setS] = useState<Stand | null>(null);
  const [c, setC] = useState<Cfg | null>(null);
  const [liste, setListe] = useState<{ zahlungen: Zahlung[]; von: string; bis: string } | null>(null);
  const [vorkassen, setVorkassen] = useState<Vorkasse[] | null>(null);
  const [bestaetigen, setBestaetigen] = useState<Vorkasse | null>(null);
  const [filter, setFilter] = useState('');
  const [su, setSu] = useState<SuListe | null>(null);
  const [suZeit, setSuZeit] = useState(() => ({ von: isoTag(new Date(Date.now() - 90 * 86_400_000)), bis: isoTag(new Date()) }));
  const [suBusy, setSuBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ladenStand = () => (admin ? api.get<Stand>(`${OZ}/einstellungen`).then((x) => { setS(x); setC(x.cfg); }) : Promise.resolve()).catch((e) => setError((e as Error).message));
  const ladenListe = (f = filter) => api.get<{ zahlungen: Zahlung[]; von: string; bis: string }>(`${OZ}/liste${f ? `?status=${f}` : ''}`).then(setListe).catch((e) => setError((e as Error).message));
  const ladenVorkasse = () => api.get<{ liste: Vorkasse[] }>(`${OZ}/vorkasse`).then((x) => setVorkassen(x.liste)).catch((e) => setError((e as Error).message));
  useEffect(() => { ladenStand(); ladenListe(); ladenVorkasse(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setz = <K extends keyof Cfg>(k: K) => (v: Cfg[K]) => c && setC({ ...c, [k]: v });

  async function lauf<T extends { text?: string }>(fn: () => Promise<T>) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r?.text) toast(r.text, 7000); await Promise.all([ladenListe(), ladenVorkasse()]); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const sichern = () => c && lauf(async () => {
    const r = await api.put<Stand & { text: string }>(`${OZ}/einstellungen`, {
      ...c, gutschein_min: String(zahlLesen(c.gutschein_min) ?? ''), gutschein_max: String(zahlLesen(c.gutschein_max) ?? ''),
      vorkasse_minuten: String(zahlLesen(c.vorkasse_minuten) ?? ''),
    });
    setS(r); setC(r.cfg);
    return r;
  });
  const sumupAbrufen = async () => {
    setSuBusy(true); setError(null);
    try { setSu(await api.get<SuListe>(`${OZ}/sumup/transaktionen?von=${suZeit.von}&bis=${suZeit.bis}`)); } catch (e) { setError((e as Error).message); } finally { setSuBusy(false); }
  };
  const klaeren = (liste?.zahlungen ?? []).filter((z) => z.klaerung && !z.geklaert);

  return (
    <div style={{ maxWidth: '64rem' }}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {admin && s && c && (
        <>
          <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
            Mitglieder und Hallennutzer bezahlen Hallenrechnungen, Teilnahmegebühren und Gutscheine sofort über die Bezahlseite von SumUp bzw. PayPal.
            Bezahlt ist eine Zahlung erst, wenn der Anbieter sie bestätigt – dann bucht das Portal sie in FI auf das Verrechnungskonto des Anbieters
            (Gegenkonto: Erlöskonto der Rechnung, der Veranstaltung bzw. des Gutscheins). Die Auszahlung des Anbieters auf das Vereinskonto bucht der
            Bankimport gegen dieses Verrechnungskonto, die Gebühr auf „Kosten des Geldverkehrs“. Zugangsdaten: <Link onClick={() => window.location.assign('/admin/schnittstellen')}>Administration → Schnittstellen → Online-Zahlung</Link>.
          </MessageStrip>
          {!s.portal_url && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>Die Adresse des Portals ist nicht eingetragen – ohne sie findet der Anbieter nicht zurück.</MessageStrip>}

          <Section title="Anbieter und Verrechnungskonten">
            {s.anbieter.map((a) => {
              const aktiv = a.anbieter === 'SUMUP' ? c.sumup_aktiv : c.paypal_aktiv;
              const konto = a.anbieter === 'SUMUP' ? c.konto_sumup : c.konto_paypal;
              return (
                <div key={a.anbieter} style={{ marginBottom: '1rem' }}>
                  <FormGrid>
                    <FieldBox label={a.text}>
                      <CheckBox text={`${a.text} anbieten`} checked={aktiv} onChange={(e) => (a.anbieter === 'SUMUP' ? setz('sumup_aktiv') : setz('paypal_aktiv'))(e.target.checked)} />
                    </FieldBox>
                    <TextField label="Verrechnungskonto (Kontenstamm)" value={konto ?? ''} placeholder="z. B. Konto „SumUp online“"
                               onChange={(v) => (a.anbieter === 'SUMUP' ? setz('konto_sumup') : setz('konto_paypal'))(v || null)} />
                  </FormGrid>
                  <Text className="portal-muted portal-small" style={{ display: 'block' }}>
                    {a.zugang ? `Zugangsdaten eingetragen · ${a.modus}` : 'Zugangsdaten fehlen noch (Schnittstellen)'}
                    {a.webhook ? ` · Webhook-Adresse beim Anbieter: ${a.webhook}` : ''}
                  </Text>
                  {a.zugang && <Button design="Transparent" icon="connected" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${OZ}/einstellungen/test/${a.anbieter}`, {}))}>Verbindung prüfen</Button>}
                </div>
              );
            })}
          </Section>

          <Section title="Wofür online bezahlt werden kann">
            <FormGrid>
              <FieldBox label="Ziele" wide>
                <CheckBox text="Hallenrechnungen (Platz buchen → Rechnungen)" checked={c.rechnung} onChange={(e) => setz('rechnung')(e.target.checked)} />
                <CheckBox text="Teilnahmegebühren von Veranstaltungen (Vereinskalender)" checked={c.veranstaltung} onChange={(e) => setz('veranstaltung')(e.target.checked)} />
              </FieldBox>
            </FormGrid>
          </Section>

          <Section title="Vorkasse für Hallenbuchungen (Platz buchen)">
            <FormGrid>
              <FieldBox label="Vorkasse verlangen von">
                <Select onChange={(e) => setz('vorkasse')((e.detail.selectedOption as HTMLElement).dataset.v as Cfg['vorkasse'])}>
                  {(Object.keys(s.vorkasse_arten) as Cfg['vorkasse'][]).map((k) => <Option key={k} data-v={k} selected={c.vorkasse === k}>{s.vorkasse_arten[k]}</Option>)}
                </Select>
              </FieldBox>
              <TextField label="Zahlungsfrist (Minuten)" value={String(c.vorkasse_minuten)} onChange={(v) => setz('vorkasse_minuten')(v as unknown as number)} />
            </FormGrid>
            <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>
              Hallennutzer ohne Mitgliedschaft – bei „nur Erstkunden“ nur, solange sie noch keine bezahlte Hallenrechnung haben – buchen eine Hallenstunde
              zunächst vorläufig und bezahlen sie sofort online. Erst mit der bestätigten Zahlung gilt die Buchung; das Portal legt dann die Rechnung an und
              bucht sie wie „Jetzt bezahlen“. Wird bis zum Ende der Frist nicht bezahlt, gibt das Portal die Stunde wieder frei (Job „Online-Zahlungen prüfen“).
              Mitglieder und Buchungen durch Platzverwaltung oder Hallenwart sind ausgenommen. Ohne bereiten Anbieter gilt keine Vorkasse.
            </Text>
            {c.vorkasse !== 'AUS' && !s.anbieter.some((a) => a.zugang && (a.anbieter === 'SUMUP' ? c.sumup_aktiv && c.konto_sumup : c.paypal_aktiv && c.konto_paypal)) && (
              <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>
                Kein Anbieter ist vollständig eingerichtet (eingeschaltet, Verrechnungskonto, Zugangsdaten) – solange gilt keine Vorkasse und Erstkunden buchen wie bisher auf Rechnung.
              </MessageStrip>
            )}
          </Section>

          <Section title="Gutschein-Kauf in „Meine Gutscheine“">
            <FormGrid>
              <FieldBox label="Angebotene Wege" wide>
                <CheckBox text="Bestellen und überweisen – QR-Code (GiroCode), gültig nach Zahlungseingang" checked={c.gutschein_ueberweisung} onChange={(e) => setz('gutschein_ueberweisung')(e.target.checked)} />
                <CheckBox text="Online bezahlen (SumUp / PayPal, sofort gültig)" checked={c.gutschein} onChange={(e) => setz('gutschein')(e.target.checked)} />
              </FieldBox>
              <TextField label="Gutschein: kleinster Wert (€)" value={String(c.gutschein_min)} onChange={(v) => setz('gutschein_min')(v as unknown as number)} />
              <TextField label="Gutschein: größter Wert (€)" value={String(c.gutschein_max)} onChange={(v) => setz('gutschein_max')(v as unknown as number)} />
              <TextField label="Hinweis beim Kauf (optional)" value={c.hinweis ?? ''} wide onChange={(v) => setz('hinweis')(v || null)} />
            </FormGrid>
            <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>
              Bei der Bestellung legt das Portal im Hintergrund eine Rechnung an; der Käufer überweist mit der Rechnungsnummer im Verwendungszweck.
              Ordnet der Bankimport die Zahlung im FI-Beleg dieser Rechnung zu, wird der Gutschein gültig. Unbezahlte Bestellungen werden nicht gemahnt –
              unter Gutscheine stornieren (die Rechnung wird ausgebucht).
            </Text>
            <Button design="Emphasized" disabled={busy} onClick={sichern} style={{ marginTop: '0.5rem' }}>Sichern</Button>
          </Section>
        </>
      )}

      {vorkassen && (vorkassen.length > 0 || (c && c.vorkasse !== 'AUS')) && (
        <Section title="Vorkasse Hallenbuchungen" count={vorkassen.filter((v) => v.status === 'OFFEN').length || undefined} flush>
          {vorkassen.length === 0 ? <Empty>Noch keine Hallenbuchung mit Vorkasse.</Empty> : (
            <div className="hh-roll">
              <table className="hh-tab">
                <thead><tr><th>Termin</th><th>Wer</th><th className="z">Betrag</th><th>Stand</th><th>Rechnung / Zahlung</th><th /></tr></thead>
                <tbody>
                  {vorkassen.map((v) => (
                    <tr key={v.bid}>
                      <td className="name"><b>{dat(v.datum)} {v.von ?? ''}{v.bis_uhr ? `–${v.bis_uhr}` : ''}</b><small>{v.platz ?? ''} · Buchung {v.bid}</small></td>
                      <td>{v.kunde}</td>
                      <td className="z">{eur(v.betrag)}</td>
                      <td><ObjectStatus state={VK_STATE[v.status]}>{v.status === 'OFFEN' ? `${v.status_text} bis ${v.bis} Uhr` : v.status_text}</ObjectStatus>
                        {v.erledigt_von && v.status === 'BESTAETIGT' && <small style={{ display: 'block' }} className="portal-muted">von {v.erledigt_von}{v.bemerkung ? ` – ${v.bemerkung}` : ''}</small>}</td>
                      <td className="name">{v.rgnr ? `Rechnung ${v.rgnr}` : ''}{v.zahlung && <small>{v.zahlung}</small>}</td>
                      <td>
                        {admin && v.status === 'OFFEN' && (
                          <Button design="Transparent" icon="accept" disabled={busy}
                                  onClick={() => setBestaetigen(v)}>
                            Zahlungseingang bestätigen
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      )}

      <Section title="Online-Zahlungen" count={liste ? liste.zahlungen.length : undefined} flush>
        <div className="hh-leiste" style={{ alignItems: 'flex-end', padding: '0 1rem' }}>
          <label className="hh-feld"><span>Stand</span>
            <Select onChange={(e) => { const f = (e.detail.selectedOption as HTMLElement).dataset.f ?? ''; setFilter(f); ladenListe(f); }}>
              <Option data-f="" selected={!filter}>alle (letzte 90 Tage)</Option>
              <Option data-f="KLAEREN" selected={filter === 'KLAEREN'}>zu klären</Option>
              <Option data-f="BEZAHLT" selected={filter === 'BEZAHLT'}>bezahlt</Option>
              <Option data-f="OFFEN" selected={filter === 'OFFEN'}>wartet auf Zahlung</Option>
              <Option data-f="FEHLGESCHLAGEN" selected={filter === 'FEHLGESCHLAGEN'}>fehlgeschlagen</Option>
            </Select></label>
          {klaeren.length > 0 && <ObjectStatus state="Critical" showDefaultIcon>{klaeren.length} zu klären</ObjectStatus>}
        </div>
        {!liste ? null : liste.zahlungen.length === 0 ? <Empty>Keine Online-Zahlung in diesem Zeitraum.</Empty> : (
          <div className="hh-roll">
            <table className="hh-tab">
              <thead><tr><th>Referenz</th><th>Wofür</th><th>Wer</th><th className="z">Betrag</th><th>Stand</th><th>Ergebnis</th><th /></tr></thead>
              <tbody>
                {liste.zahlungen.map((z) => (
                  <tr key={z.id}>
                    <td className="name"><b>{z.referenz}</b><small>{z.anbieter_text} · {dat(z.angelegt_am.slice(0, 10))}</small></td>
                    <td className="name">{z.ziel_text}{z.bezug ? ` ${z.bezug}` : ''}<small>{z.text}</small></td>
                    <td>{z.name ?? '–'}</td>
                    <td className="z">{eur(z.betrag)}</td>
                    <td><ObjectStatus state={z.klaerung && !z.geklaert ? 'Critical' : STATE[z.status] ?? 'None'}>{z.klaerung && !z.geklaert ? 'bezahlt – zu klären' : z.status_text}</ObjectStatus>
                      {z.fehler && <small style={{ display: 'block' }} className="portal-muted">{z.fehler}</small>}</td>
                    <td className="name">{z.klaerung ? <>{z.klaerung}{z.geklaert && <small>geklärt</small>}</> : z.ergebnis ?? ''}{z.internenr && <small>FI-Beleg {Number(z.internenr)}{z.transaktion ? ` · ${z.transaktion}` : ''}</small>}</td>
                    <td>
                      {(z.status === 'OFFEN' || z.status === 'NEU') && <Button design="Transparent" icon="refresh" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${OZ}/${z.id}/pruefen`, {}))}>Prüfen</Button>}
                      {admin && z.klaerung && !z.geklaert && <Button design="Transparent" icon="accept" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${OZ}/${z.id}/geklaert`, {}))}>Geklärt</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section title="Alle Zahlungen bei SumUp" count={su ? su.transaktionen.length : undefined} flush>
        <div className="hh-leiste" style={{ alignItems: 'flex-end', padding: '0 1rem' }}>
          <label className="hh-feld"><span>Von</span><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={suZeit.von} onChange={(e) => setSuZeit({ ...suZeit, von: e.detail.value })} /></label>
          <label className="hh-feld"><span>Bis</span><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={suZeit.bis} onChange={(e) => setSuZeit({ ...suZeit, bis: e.detail.value })} /></label>
          <Button design="Emphasized" icon="download-from-cloud" disabled={suBusy} onClick={sumupAbrufen}>{suBusy ? 'Wird abgerufen …' : 'Von SumUp abrufen'}</Button>
        </div>
        <Text className="portal-muted portal-small" style={{ display: 'block', padding: '0.25rem 1rem 0.5rem' }}>
          Alle Transaktionen des SumUp-Kontos – auch Kartenterminal und Zahlungslinks, nicht nur „Jetzt bezahlen“ im Portal. Die Liste wird bei jedem Abruf
          live bei SumUp abgefragt und nicht gespeichert; höchstens ein Jahr auf einmal. Zahlungen aus dem Portal zeigen ihre Referenz.
        </Text>
        {su && su.mehr && <MessageStrip design="Critical" hideCloseButton style={{ margin: '0 1rem 0.5rem' }}>Es gibt mehr Transaktionen, als auf einmal abgerufen werden – bitte den Zeitraum verkleinern.</MessageStrip>}
        {!su ? <Empty>Noch nicht abgerufen.</Empty> : su.transaktionen.length === 0 ? <Empty>Keine Transaktion bei SumUp in diesem Zeitraum (Händler {su.haendler}).</Empty> : (
          <>
            <Text className="portal-small" style={{ display: 'block', padding: '0 1rem 0.5rem' }}>
              Händler {su.haendler} · erfolgreich eingenommen <b>{eur(su.summen.zahlungen)}</b>
              {su.summen.erstattungen ? <> · erstattet {eur(su.summen.erstattungen)}</> : null}
              {su.summen.rueckbuchungen ? <> · Rückbuchungen {eur(su.summen.rueckbuchungen)}</> : null}
            </Text>
            <div className="hh-roll">
              <table className="hh-tab">
                <thead><tr><th>Zeitpunkt</th><th>Art</th><th className="z">Betrag</th><th>Stand</th><th>Transaktion</th><th>Im Portal</th></tr></thead>
                <tbody>
                  {su.transaktionen.map((t) => (
                    <tr key={t.id || t.code || `${t.zeitpunkt}-${t.betrag}`}>
                      <td>{zeitpunktText(t.zeitpunkt)}</td>
                      <td className="name">{t.art_text}<small>{[t.weg_text, t.karte, t.beschreibung].filter(Boolean).join(' · ')}</small></td>
                      <td className="z">{t.art === 'PAYMENT' ? '' : '−'}{eur(t.betrag)}{t.waehrung !== 'EUR' ? ` ${t.waehrung}` : ''}</td>
                      <td><ObjectStatus state={SU_STATE[t.status] ?? 'None'}>{t.status_text}</ObjectStatus></td>
                      <td className="name">{t.code ?? '–'}{t.benutzer && <small>{t.benutzer}</small>}</td>
                      <td className="name">{t.portal ? <><b>{t.portal.referenz}</b><small>{t.portal.text}</small></> : <span className="portal-muted">–</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>
      {!admin && <Text className="portal-muted portal-small">Einstellungen pflegt, wer „Online-Zahlung einrichten“ darf.</Text>}
      <ConfirmDialog open={!!bestaetigen} title="Zahlungseingang bestätigen" askReason confirmText="Bestätigen"
                     text={bestaetigen ? `Hallenbuchung ${dat(bestaetigen.datum)} ${bestaetigen.von ?? ''} Uhr von ${bestaetigen.kunde} über ${eur(bestaetigen.betrag)}: Die Buchung gilt damit und wird wie jede andere über die Hallenabrechnung abgerechnet – eine Online-Zahlung ist dann nicht mehr möglich.\n\nBitte angeben, wie bezahlt wurde (z. B. „bar beim Hallenwart“).` : ''}
                     onCancel={() => setBestaetigen(null)}
                     onConfirm={(grund) => { const v = bestaetigen!; setBestaetigen(null); lauf(() => api.post<{ text: string }>(`${OZ}/vorkasse/${v.bid}/bestaetigen`, { bemerkung: grund })); }} />
    </div>
  );
}
