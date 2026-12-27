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
 * Administration → Schnittstellen → Online-Zahlung. Darunter die Übersicht aller Zahlversuche mit Klärungsfällen; alle Transaktionen
 * des SumUp-Kontos stehen in der App „Zahlungen“ (Finanzen → Zahlungen, zahlung/Zahlungen.tsx).
 */
interface Cfg {
  sumup_aktiv: boolean; paypal_aktiv: boolean; konto_sumup: string | null; konto_paypal: string | null;
  rechnung: boolean; gutschein: boolean; veranstaltung: boolean; gutschein_min: number; gutschein_max: number; hinweis: string | null; gutschein_ueberweisung: boolean; gutschein_mail: boolean;
  /** Vorkasse für Hallenbuchungen (Erstkunden) und Zahlungsfrist in Minuten */
  vorkasse: 'AUS' | 'ERSTKUNDEN' | 'EXTERN'; vorkasse_minuten: number;
  /** Vorkasse für alle Buchenden in diesem Zeitraum (Tag der Buchung, JJJJ-MM-TT; beide leer = aus) und „gleich online bezahlen“ als Option */
  vorkasse_alle_von: string | null; vorkasse_alle_bis: string | null; vorkasse_wahl: boolean;
  sumup_buchung: 'SOFORT' | 'AUSZAHLUNG';
}
interface Stand {
  cfg: Cfg; anbieter: { anbieter: Anbieter; text: string; zugang: boolean; modus: string; webhook: string | null }[]; portal_url: string | null;
  vorkasse_arten: Record<Cfg['vorkasse'], string>;
}
/** Vorkasse einer Hallenbuchung (Übersicht für den Kassenwart) */
interface Vorkasse {
  bid: string; betrag: number; status: 'OFFEN' | 'BEZAHLT' | 'BESTAETIGT' | 'VERFALLEN' | 'STORNIERT'; status_text: string; bis: string; datum: string;
  freiwillig?: boolean;
  von: string | null; bis_uhr: string | null; platz: string | null; kunde: string; erledigt_von: string | null; rgnr: string | null; bemerkung: string | null; zahlung: string | null;
}
const VK_STATE: Record<Vorkasse['status'], 'None' | 'Positive' | 'Negative' | 'Information' | 'Critical'> = {
  OFFEN: 'Critical', BEZAHLT: 'Positive', BESTAETIGT: 'Positive', VERFALLEN: 'None', STORNIERT: 'None',
};
interface Zahlung {
  id: number; referenz: string; anbieter_text: string; ziel_text: string; bezug: string | null; name: string | null; betrag: number; text: string;
  status: string; status_text: string; angelegt_am: string; bezahlt_am: string | null; internenr: string | null; ergebnis: string | null;
  klaerung: string | null; geklaert: boolean; fehler: string | null; transaktion: string | null; nachbuchung?: boolean;
}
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Fehler beim Sichern – steht an der Sichern-Leiste, nicht nur oben im Kapitel */
  const [sichernFehler, setSichernFehler] = useState<string | null>(null);

  const ladenStand = () => (admin ? api.get<Stand>(`${OZ}/einstellungen`).then((x) => { setS(x); setC(x.cfg); }) : Promise.resolve()).catch((e) => setError((e as Error).message));
  const ladenListe = (f = filter) => api.get<{ zahlungen: Zahlung[]; von: string; bis: string }>(`${OZ}/liste${f ? `?status=${f}` : ''}`).then(setListe).catch((e) => setError((e as Error).message));
  const ladenVorkasse = () => api.get<{ liste: Vorkasse[] }>(`${OZ}/vorkasse`).then((x) => setVorkassen(x.liste)).catch((e) => setError((e as Error).message));
  useEffect(() => { ladenStand(); ladenListe(); ladenVorkasse(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const setz = <K extends keyof Cfg>(k: K) => (v: Cfg[K]) => c && setC({ ...c, [k]: v });

  async function lauf<T extends { text?: string }>(fn: () => Promise<T>) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r?.text) toast(r.text, 7000); await Promise.all([ladenListe(), ladenVorkasse()]); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const sichern = async () => {
    if (!c) return;
    setBusy(true); setSichernFehler(null);
    try {
      const r = await api.put<Stand & { text: string }>(`${OZ}/einstellungen`, {
        ...c, gutschein_min: String(zahlLesen(c.gutschein_min) ?? ''), gutschein_max: String(zahlLesen(c.gutschein_max) ?? ''),
        vorkasse_minuten: String(zahlLesen(c.vorkasse_minuten) ?? ''),
      });
      setS(r); setC(r.cfg);
      if (r.text) toast(r.text, 7000);
      await Promise.all([ladenListe(), ladenVorkasse()]);
    } catch (e) { setSichernFehler((e as Error).message); } finally { setBusy(false); }
  };
  /** gilt „Vorkasse für alle“ heute? (gesicherter Stand; Tag in Oberthal) */
  const heuteTag = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const alleHeute = !!s && (!!s.cfg.vorkasse_alle_von || !!s.cfg.vorkasse_alle_bis)
    && (!s.cfg.vorkasse_alle_von || heuteTag >= s.cfg.vorkasse_alle_von) && (!s.cfg.vorkasse_alle_bis || heuteTag <= s.cfg.vorkasse_alle_bis);
  /** ungesicherte Änderung in einem der Abschnitte */
  const geaendert = !!s && !!c && JSON.stringify(c) !== JSON.stringify(s.cfg);
  const klaeren = (liste?.zahlungen ?? []).filter((z) => z.klaerung && !z.geklaert);

  return (
    <div style={{ maxWidth: '64rem' }}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {admin && s && c && (
        <div>
          <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
            Mitglieder und Hallennutzer bezahlen Hallenrechnungen, Teilnahmegebühren und Gutscheine sofort über die Bezahlseite von SumUp bzw. PayPal.
            Bezahlt ist eine Zahlung erst, wenn der Anbieter sie bestätigt – dann bucht das Portal sie in FI auf das Verrechnungskonto des Anbieters
            (Gegenkonto: Erlöskonto der Rechnung, der Veranstaltung bzw. des Gutscheins) oder, bei SumUp wahlweise, erst mit der Auszahlung. Die Auszahlung
            des Anbieters auf das Vereinskonto teilt der Bankimport auf (Theke, online, Gebühren; Konten in der Kontenfindung). Zugangsdaten: <Link onClick={() => window.location.assign('/admin/schnittstellen')}>Administration → Schnittstellen → Online-Zahlung</Link>.
          </MessageStrip>
          {!s.portal_url && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>Die Adresse des Portals ist nicht eingetragen – ohne sie findet der Anbieter nicht zurück.</MessageStrip>}

          <Section title="1. Anbieter und Verbuchung">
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
            <FormGrid>
              <FieldBox label="SumUp-Zahlungen in FI buchen" wide>
                <Select onChange={(e) => setz('sumup_buchung')((e.detail.selectedOption as HTMLElement).dataset.v as Cfg['sumup_buchung'])}>
                  <Option data-v="SOFORT" selected={c.sumup_buchung !== 'AUSZAHLUNG'}>sofort bei der Zahlung (Verrechnungskonto)</Option>
                  <Option data-v="AUSZAHLUNG" selected={c.sumup_buchung === 'AUSZAHLUNG'}>erst mit der SumUp-Auszahlung (Sammelgutschrift im Bankimport)</Option>
                </Select>
              </FieldBox>
            </FormGrid>
            <Text className="portal-muted portal-small" style={{ display: 'block' }}>
              „Erst mit der Auszahlung“: Rechnung, Gutschein oder Teilnahmegebühr sind sofort bezahlt, in FI bucht der Bankimport die Zahlung mit der
              wöchentlichen Sammelgutschrift von SumUp – zusammen mit den Kartenzahlungen der Theke und den Gebühren. Ein Verrechnungskonto braucht
              SumUp dann nicht. PayPal bucht immer sofort.
            </Text>
          </Section>

          <Section title="2. Was online bezahlt werden kann">
            <FormGrid>
              <FieldBox label="Mitglieder und Hallennutzer bezahlen online" wide>
                <CheckBox text="Hallenrechnungen (Platz buchen → Rechnungen)" checked={c.rechnung} onChange={(e) => setz('rechnung')(e.target.checked)} />
                <CheckBox text="Teilnahmegebühren von Veranstaltungen (Vereinskalender)" checked={c.veranstaltung} onChange={(e) => setz('veranstaltung')(e.target.checked)} />
                <CheckBox text="Gutscheine in „Meine Gutscheine“ (sofort gültig)" checked={c.gutschein} onChange={(e) => setz('gutschein')(e.target.checked)} />
              </FieldBox>
            </FormGrid>
            <Text className="portal-muted portal-small" style={{ display: 'block' }}>
              Hallenstunden schon beim Buchen bezahlen: siehe „3. Hallenbuchungen“. Grenzen und Überweisung für Gutscheine: siehe „4. Gutscheine“.
            </Text>
          </Section>

          <Section title="3. Hallenbuchungen: gleich online bezahlen (Vorkasse)">
            <FormGrid>
              <FieldBox label="Pflicht nach Personengruppe">
                <Select onChange={(e) => setz('vorkasse')((e.detail.selectedOption as HTMLElement).dataset.v as Cfg['vorkasse'])}>
                  {(Object.keys(s.vorkasse_arten) as Cfg['vorkasse'][]).map((k) => <Option key={k} data-v={k} selected={c.vorkasse === k}>{s.vorkasse_arten[k]}</Option>)}
                </Select>
              </FieldBox>
              <TextField label="Zahlungsfrist (Minuten)" value={String(c.vorkasse_minuten)} onChange={(v) => setz('vorkasse_minuten')(v as unknown as number)} />
              <FieldBox label="Pflicht für alle Buchenden – von">
                <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={c.vorkasse_alle_von ?? ''} accessibleName="Vorkasse für alle Buchenden ab"
                            onChange={(e) => setz('vorkasse_alle_von')(e.detail.value || null)} />
              </FieldBox>
              <FieldBox label="Pflicht für alle Buchenden – bis">
                <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={c.vorkasse_alle_bis ?? ''} accessibleName="Vorkasse für alle Buchenden bis"
                            onChange={(e) => setz('vorkasse_alle_bis')(e.detail.value || null)} />
              </FieldBox>
              <FieldBox label="Freiwillig" wide>
                <CheckBox text="„Gleich online bezahlen“ bei jeder Hallenbuchung als Option neben der Rechnung anbieten" checked={c.vorkasse_wahl} onChange={(e) => setz('vorkasse_wahl')(e.target.checked)} />
              </FieldBox>
            </FormGrid>
            <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>
              <b>Personengruppe:</b> Hallennutzer ohne Mitgliedschaft – bei „nur Erstkunden“ nur, solange sie noch keine bezahlte Hallenrechnung haben – buchen
              eine Hallenstunde zunächst vorläufig und bezahlen sie sofort online. <b>Für alle:</b> Wer zwischen „von“ und „bis“ bucht (maßgeblich ist der Tag
              der Buchung, nicht der Spieltermin), zahlt gleich online – auch Mitglieder; beide Felder leer = aus, nur „von“ = ohne Ende.
              <b> Freiwillig:</b> Wer nicht muss, wählt im Buchungsdialog zwischen Rechnung und sofortiger Zahlung.
            </Text>
            <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>
              In allen Fällen gilt die Buchung erst mit der bestätigten Zahlung; das Portal legt dann die Rechnung an und bucht sie wie „Jetzt bezahlen“. Wird
              bis zum Ende der Frist nicht bezahlt, gibt das Portal die Stunde wieder frei (Job „Online-Zahlungen prüfen“). Ausgenommen von der Pflicht sind
              Personen mit dem Kennzeichen „nie Vorkasse“, Abos sowie Buchungen durch Platzverwaltung oder Hallenwart. Ohne bereiten Anbieter gilt keine Vorkasse.
            </Text>
            {alleHeute && <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.5rem' }}>Vorkasse für alle Buchenden gilt heute (gesicherter Stand).</MessageStrip>}
            {(c.vorkasse !== 'AUS' || c.vorkasse_alle_von || c.vorkasse_alle_bis || c.vorkasse_wahl) && !s.anbieter.some((a) => a.zugang && (a.anbieter === 'SUMUP' ? c.sumup_aktiv && (c.konto_sumup || c.sumup_buchung === 'AUSZAHLUNG') : c.paypal_aktiv && c.konto_paypal)) && (
              <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>
                Kein Anbieter ist vollständig eingerichtet (eingeschaltet, Verrechnungskonto, Zugangsdaten) – solange gilt keine Vorkasse und alle buchen wie bisher auf Rechnung.
              </MessageStrip>
            )}
          </Section>

          <Section title="4. Gutscheine">
            <FormGrid>
              <FieldBox label="Weiterer Weg neben der Online-Zahlung" wide>
                <CheckBox text="Bestellen und überweisen – QR-Code (GiroCode), gültig nach Zahlungseingang" checked={c.gutschein_ueberweisung} onChange={(e) => setz('gutschein_ueberweisung')(e.target.checked)} />
              </FieldBox>
              <FieldBox label="E-Mails an den Käufer" wide>
                <CheckBox text="Zahlungsdaten nach der Bestellung, Gutschein mit Code nach dem Zahlungseingang" checked={c.gutschein_mail} onChange={(e) => setz('gutschein_mail')(e.target.checked)} />
              </FieldBox>
              <TextField label="Gutschein: kleinster Wert (€)" value={String(c.gutschein_min)} onChange={(v) => setz('gutschein_min')(v as unknown as number)} />
              <TextField label="Gutschein: größter Wert (€)" value={String(c.gutschein_max)} onChange={(v) => setz('gutschein_max')(v as unknown as number)} />
              <TextField label="Hinweis beim Kauf (optional)" value={c.hinweis ?? ''} wide onChange={(v) => setz('hinweis')(v || null)} />
            </FormGrid>
            <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>
              Bei der Bestellung legt das Portal im Hintergrund eine Rechnung an; der Käufer überweist mit der Rechnungsnummer im Verwendungszweck.
              Ordnet der Bankimport die Zahlung im FI-Beleg dieser Rechnung zu, wird der Gutschein gültig. Unbezahlte Bestellungen werden nicht gemahnt –
              unter Gutscheine stornieren (die Rechnung wird ausgebucht). Texte der beiden E-Mails: Einstellungen → E-Mail-Texte, Bereich Tennishalle.
            </Text>
          </Section>
          {/* eine Leiste für alle Abschnitte: bleibt am unteren Rand stehen, solange die Einstellungen im Bild sind */}
          <div className="portal-oz__sichern">
            {sichernFehler && <MessageStrip design="Negative" onClose={() => setSichernFehler(null)} style={{ marginBottom: '0.5rem' }}>{sichernFehler}</MessageStrip>}
            <Button design="Emphasized" disabled={busy} onClick={sichern}>Sichern</Button>
            <Text className="portal-muted portal-small" style={{ marginLeft: '0.75rem' }}>
              {geaendert ? 'Ungesicherte Änderungen – gilt für alle Abschnitte dieser Seite.' : 'Gilt für alle Abschnitte dieser Seite.'}
            </Text>
          </div>
        </div>
      )}

      {vorkassen && (vorkassen.length > 0 || (c && (c.vorkasse !== 'AUS' || c.vorkasse_alle_von || c.vorkasse_alle_bis || c.vorkasse_wahl))) && (
        <Section title="Vorkasse Hallenbuchungen" count={vorkassen.filter((v) => v.status === 'OFFEN').length || undefined} flush>
          {vorkassen.length === 0 ? <Empty>Noch keine Hallenbuchung mit Vorkasse.</Empty> : (
            <div className="hh-roll">
              <table className="hh-tab">
                <thead><tr><th>Termin</th><th>Wer</th><th className="z">Betrag</th><th>Stand</th><th>Rechnung / Zahlung</th><th /></tr></thead>
                <tbody>
                  {vorkassen.map((v) => (
                    <tr key={v.bid}>
                      <td className="name"><b>{dat(v.datum)} {v.von ?? ''}{v.bis_uhr ? `–${v.bis_uhr}` : ''}</b><small>{v.platz ?? ''} · Buchung {v.bid}</small></td>
                      <td className="name">{v.kunde}{v.freiwillig && <small>freiwillig online</small>}</td>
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
                    <td className="name">{z.klaerung ? <>{z.klaerung}{z.geklaert && <small>geklärt</small>}{z.nachbuchung && <small>Das Geld ist da, nur die Buchung fehlt. Das Portal bucht selbst nach, sobald die Einstellung stimmt (alle 10 Minuten und nach „Sichern“).</small>}</> : z.ergebnis ?? ''}{z.internenr && <small>FI-Beleg {Number(z.internenr)}{z.transaktion ? ` · ${z.transaktion}` : ''}</small>}</td>
                    <td>
                      {(z.status === 'OFFEN' || z.status === 'NEU') && <Button design="Transparent" icon="refresh" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${OZ}/${z.id}/pruefen`, {}))}>Prüfen</Button>}
                      {admin && z.klaerung && !z.geklaert && z.status === 'BEZAHLT' && !z.internenr && <Button design="Transparent" icon="journey-arrive" disabled={busy} tooltip="Verbuchung jetzt erneut versuchen: Rechnung, FI-Buchung bzw. Vormerkung wie beim Zahlungseingang" onClick={() => lauf(() => api.post<{ text: string }>(`${OZ}/${z.id}/verbuchen`, {}))}>Erneut verbuchen</Button>}
                      {admin && z.klaerung && !z.geklaert && <Button design="Transparent" icon="accept" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${OZ}/${z.id}/geklaert`, {}))}>Geklärt</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <MessageStrip design="Information" hideCloseButton style={{ margin: '0.5rem 0' }}>
        Alle Zahlungen des SumUp-Kontos (auch Kartenleser an der Theke und Zahlungslinks), PayPal und Kartenzahlungen der Theke in einer Tabelle mit Abgleich:{' '}
        <Link onClick={() => window.location.assign('/tco/zahlungen')}>Finanzen → Zahlungen</Link>.
      </MessageStrip>
      {!admin && <Text className="portal-muted portal-small">Einstellungen pflegt, wer „Online-Zahlung einrichten“ darf.</Text>}
      <ConfirmDialog open={!!bestaetigen} title="Zahlungseingang bestätigen" askReason confirmText="Bestätigen"
                     text={bestaetigen ? `Hallenbuchung ${dat(bestaetigen.datum)} ${bestaetigen.von ?? ''} Uhr von ${bestaetigen.kunde} über ${eur(bestaetigen.betrag)}: Die Buchung gilt damit und wird wie jede andere über die App „Rechnungen verwalten“ abgerechnet – eine Online-Zahlung ist dann nicht mehr möglich.\n\nBitte angeben, wie bezahlt wurde (z. B. „bar beim Hallenwart“).` : ''}
                     onCancel={() => setBestaetigen(null)}
                     onConfirm={(grund) => { const v = bestaetigen!; setBestaetigen(null); lauf(() => api.post<{ text: string }>(`${OZ}/vorkasse/${v.bid}/bestaetigen`, { bemerkung: grund })); }} />
    </div>
  );
}
