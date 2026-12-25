import { useState } from 'react';
import { Button, Dialog, Link, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { FormGrid } from '@core/components/FormFields';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { dat, DatumFeld, eur, JahrAuswahl, M, SCHLUESSEL, summe, Tabelle, type Einheit, type Schluessel } from './util';
import { HausAuswahl, hausParam, mitHaus } from './haus';
import { heute } from '@core/datum';
import { DIALOG_BREITE } from '@core/geraet';

interface Position { kostenart_id: number; bezeichnung: string; umlagefaehig: boolean; schluessel: Schluessel; gesamt: number; einheiten: Record<number, number>; hinweise: string[] }
interface APos { kostenart_id: number; bezeichnung: string; schluessel: Schluessel; gesamt: number; anteil: number; basis: string; p35a: boolean }
interface Fest { id: number; kosten: number; vorauszahlungen: number; ergebnis: number; erstellt_von: string; erstellt_am: string; versendet_am: string | null; paperless_id: number | null }
interface Abr {
  vertrag_id: number; nummer: string; name: string; einheit: string; von: string; bis: string; tage: number; positionen: APos[];
  kosten: number; vorauszahlungen: number; sollNk: number; angenommenNk: number; ergebnis: number; p35a: number; neuerAbschlag: number; festgeschrieben: Fest | null;
}
interface Daten {
  jahr: number; von: string; bis: string; kalenderjahr: boolean; frist: string; einheiten: Einheit[]; verteilung: { positionen: Position[]; hinweise: string[] }; abrechnungen: Abr[];
  /** null, wenn auf Wohnungen beschränkt (nurEigene) */
  vermieter: number | null; nurEigene?: boolean;
}

const EDIT = 'miete.abrechnung:edit';
const schluesselText = (s: Schluessel) => SCHLUESSEL.find((x) => x.key === s)?.text ?? s;
const ergebnisStatus = (v: number) => <ObjectStatus state={v > 0.005 ? 'Critical' : v < -0.005 ? 'Positive' : 'None'}>{v > 0.005 ? `Nachzahlung ${eur(v)}` : v < -0.005 ? `Guthaben ${eur(-v)}` : 'ausgeglichen'}</ObjectStatus>;

/**
 * Nebenkostenabrechnung je Abrechnungsjahr mit Start- und Enddatum (Voreinstellung 01.01.–31.12., z. B. erstes Jahr ab
 * Einzug): Verteilung aller Kosten auf die Wohnungen, je Mietverhältnis die Abrechnung
 * gegen die geleisteten Abschläge. Festschreiben speichert den Stand; danach PDF und Ablage in Paperless.
 */
export const Abrechnung = mitHaus(AbrechnungSeite, { titel: 'Nebenkostenabrechnung', text: 'Eine Nebenkostenabrechnung gibt es nur für vermietete Häuser.' });

function AbrechnungSeite() {
  const can = useCan();
  const [jahr, setJahr] = useState(new Date().getFullYear() - 1);
  const d = useLoad(() => api.get<Daten>(`${M}/abrechnung?jahr=${jahr}`), [jahr]);
  const [oeffnen, setOeffnen] = useState<Abr | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [zeitraum, setZeitraum] = useState(false);
  const x = d.data;
  const von = x?.von ?? `${jahr}-01-01`, bis = x?.bis ?? `${jahr}-12-31`;
  const abgeschlossen = bis < heute();
  const fest = (x?.abrechnungen ?? []).some((a) => a.festgeschrieben);

  async function aktion(a: Abr, f: () => Promise<unknown>) {
    setBusy(a.vertrag_id);
    try { await f(); d.reload(); } catch (e) { toast((e as Error).message, 5000); } finally { setBusy(null); }
  }
  const festschreiben = (a: Abr) => aktion(a, async () => { await api.post(`${M}/abrechnung/festschreiben`, { jahr, vertrag_id: a.vertrag_id }); toast('Abrechnung festgeschrieben'); });
  const paperless = (a: Abr) => aktion(a, async () => { const r = await api.post<{ text: string; warnungen: string[] }>(`${M}/abrechnungen/${a.festgeschrieben!.id}/paperless`); toast([r.text, ...r.warnungen].join(' '), 5000); });
  const versendet = (a: Abr) => aktion(a, async () => { await api.post(`${M}/abrechnungen/${a.festgeschrieben!.id}/versendet`, { datum: heute() }); toast('Als versendet vermerkt'); });
  async function wiederOeffnen(reason: string) {
    const a = oeffnen!;
    setOeffnen(null);
    await aktion(a, async () => { await api.del(`${M}/abrechnungen/${a.festgeschrieben!.id}`, { reason }); toast('Abrechnung wieder geöffnet'); });
  }

  const einheiten = x?.einheiten ?? [];
  return (
    <AppPage title="Nebenkostenabrechnung" subtitle={x ? `Abrechnungszeitraum ${dat(von)} – ${dat(bis)} · Frist ${dat(x.frist)}` : undefined}
      actions={<><HausAuswahl />{can(EDIT) && x && <Button icon="date-time" disabled={fest} tooltip={fest ? 'Zum Ändern erst die festgeschriebenen Abrechnungen wieder öffnen' : 'Start- und Enddatum der Abrechnung'} onClick={() => setZeitraum(true)}>Zeitraum</Button>}</>}
      header={<Filters>
        <Filter label="Jahr"><JahrAuswahl jahr={jahr} onChange={setJahr} /></Filter>
        <HeaderKpi label="Kosten umlagefähig" value={eur((x?.verteilung.positionen ?? []).filter((p) => p.umlagefaehig).reduce((s, p) => s + p.gesamt, 0))} />
        <HeaderKpi label={x?.nurEigene ? 'Dein Anteil' : 'Auf Mieter umgelegt'} value={eur((x?.abrechnungen ?? []).reduce((s, a) => s + a.kosten, 0))} />
        {!x?.nurEigene && <HeaderKpi label="Vermieteranteil" value={eur(x?.vermieter ?? 0)} />}
      </Filters>}>
      {d.error && <MessageStrip design="Negative" hideCloseButton>{d.error}</MessageStrip>}
      {!abgeschlossen && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>Der Abrechnungszeitraum {jahr} ist noch nicht abgeschlossen – Vorschau. Festschreiben geht erst nach dem {dat(bis)}.</MessageStrip>}
      {(x?.verteilung.hinweise ?? []).map((h) => <MessageStrip key={h} design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{h}</MessageStrip>)}

      {x?.nurEigene && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>Du siehst die Gesamtkosten je Kostenart und den Anteil deiner Wohnung.</MessageStrip>}
      <Section title={x?.nurEigene ? 'Gesamtkosten und dein Anteil' : 'Verteilung auf die Wohnungen'} flush
        actions={!x?.nurEigene && <Button icon="print" disabled={!x?.verteilung.positionen.length} onClick={() => window.open(`${M}/abrechnung/aufteilung/pdf?jahr=${jahr}&${hausParam()}`, '_blank')}>Kostenaufteilung drucken</Button>}>
        <Tabelle<Position> schluessel={(p) => p.kostenart_id} zeilen={x?.verteilung.positionen ?? []} leer="Keine Kosten in diesem Jahr" spalten={[
          { titel: 'Kostenart', wert: (p) => <>{p.bezeichnung}{!p.umlagefaehig && <div className="portal-muted" style={{ fontSize: '0.75rem' }}>nicht umlagefähig</div>}</>, summe: () => 'Summe' },
          { titel: 'Schlüssel', wert: (p) => schluesselText(p.schluessel) },
          { titel: 'Gesamt', rechts: true, wert: (p) => eur(p.gesamt), summe: summe((p) => p.gesamt) },
          ...einheiten.map((e) => ({ titel: `${e.kuerzel}${e.eigennutzung ? ' (eigen)' : ''}`, rechts: true, wert: (p: Position) => eur(p.einheiten[e.id] ?? 0), summe: summe((p: Position) => p.einheiten[e.id] ?? 0) })),
        ]} />
      </Section>

      {(x?.abrechnungen ?? []).map((a) => {
        const f = a.festgeschrieben;
        return (
          <Section key={a.vertrag_id} title={`${a.name} – ${a.einheit}`} status={<>{ergebnisStatus(f?.ergebnis ?? a.ergebnis)}
            {f ? <ObjectStatus state="Positive">festgeschrieben {dat(f.erstellt_am)}</ObjectStatus> : <ObjectStatus state="Information">Entwurf</ObjectStatus>}
            {f?.versendet_am && <ObjectStatus state="Positive">versendet {dat(f.versendet_am)}</ObjectStatus>}</>}
            actions={<>
              <ChangeHistoryButton objectType="NKABRECHNUNG" objectKey={`${jahr}/${a.vertrag_id}`} />
              {can(EDIT) && !f && <Button design="Emphasized" icon="locked" disabled={!abgeschlossen} loading={busy === a.vertrag_id} onClick={() => festschreiben(a)}>Festschreiben</Button>}
              {f && <Button icon="pdf-attachment" onClick={() => window.open(`${M}/abrechnungen/${f.id}/pdf`, '_blank')}>PDF</Button>}
              {f && can(EDIT) && !f.paperless_id && <Button icon="upload-to-cloud" loading={busy === a.vertrag_id} onClick={() => paperless(a)}>In Paperless ablegen</Button>}
              {f?.paperless_id && <Link onClick={() => window.open(`${M}/paperless/${f.paperless_id}/datei`, '_blank')}>Paperless {f.paperless_id}</Link>}
              {f && can(EDIT) && !f.versendet_am && <Button icon="paper-plane" onClick={() => versendet(a)}>Versendet</Button>}
              {f && can(EDIT) && <Button design="Transparent" icon="unlocked" onClick={() => setOeffnen(a)}>Wieder öffnen</Button>}
            </>} flush>
            <div className="portal-muted" style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem' }}>
              {a.nummer} · Nutzungszeitraum {dat(a.von)} – {dat(a.bis)} ({a.tage} Tage){f && f.kosten !== a.kosten ? ` · Achtung: Neu berechnet ergäbe sich ${eur(a.kosten)} statt ${eur(f.kosten)} – Daten wurden nach dem Festschreiben geändert.` : ''}
            </div>
            <Tabelle<APos> schluessel={(p) => p.kostenart_id} zeilen={a.positionen} leer="Keine umlagefähigen Kosten" spalten={[
              { titel: 'Kostenart', wert: (p) => `${p.bezeichnung}${p.p35a ? ' *' : ''}`, summe: () => 'Kosten des Mieters' },
              { titel: 'Verteilerschlüssel / Anteil', wert: (p) => <>{schluesselText(p.schluessel)}<div className="portal-muted" style={{ fontSize: '0.75rem' }}>{p.basis}</div></> },
              { titel: 'Gesamtkosten', rechts: true, wert: (p) => eur(p.gesamt) },
              { titel: 'Anteil Mieter', rechts: true, wert: (p) => eur(p.anteil), summe: summe((p) => p.anteil) },
            ]} />
            <div style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap', padding: '0.5rem 0.75rem', justifyContent: 'flex-end' }}>
              <span>Vorauszahlungen geleistet: <b>{eur(a.vorauszahlungen)}</b> <span className="portal-muted">(Soll {eur(a.sollNk)}{!a.festgeschrieben && a.angenommenNk > 0 ? `, davon ${eur(a.angenommenNk)} nur angenommen – vor dem Festschreiben unter Mieteinnahmen bestätigen` : ''})</span></span>
              <span>Ergebnis: <b>{ergebnisStatus(a.ergebnis)}</b></span>
              {a.p35a > 0 && <span>* davon § 35a EStG: {eur(a.p35a)}</span>}
              <span>Vorschlag neuer Abschlag: <b>{eur(a.neuerAbschlag)}</b> / Monat</span>
            </div>
          </Section>
        );
      })}
      {zeitraum && <ZeitraumDialog jahr={jahr} von={von} bis={bis} onClose={(neu) => { setZeitraum(false); if (neu) d.reload(); }} />}
      <ConfirmDialog open={!!oeffnen} askReason title="Abrechnung wieder öffnen" confirmText="Wieder öffnen"
        text="Der festgeschriebene Stand wird verworfen und die Abrechnung neu berechnet. Ein bereits in Paperless abgelegtes PDF bleibt dort erhalten."
        onConfirm={wiederOeffnen} onCancel={() => setOeffnen(null)} />
    </AppPage>
  );
}

/** Start- und Enddatum des Abrechnungsjahres ändern; 01.01.–31.12. stellt die Voreinstellung wieder her */
function ZeitraumDialog({ jahr, von, bis, onClose }: { jahr: number; von: string; bis: string; onClose: (neu: boolean) => void }) {
  const [f, setF] = useState({ von, bis });
  const [fehler, setFehler] = useState<string | null>(null);
  async function sichern() {
    try { await api.put(`${M}/abrechnung/zeitraum`, { jahr, ...f }); toast('Abrechnungszeitraum gesichert'); onClose(true); } catch (e) { setFehler((e as Error).message); }
  }
  return (
    <Dialog open headerText={`Abrechnungszeitraum ${jahr}`} style={{ width: DIALOG_BREITE.S }} onClose={() => onClose(false)}
      footer={<FussLeiste startContent={<Button design="Transparent" onClick={() => setF({ von: `${jahr}-01-01`, bis: `${jahr}-12-31` })}>Kalenderjahr</Button>}
        endContent={<><Button design="Emphasized" disabled={!f.von || !f.bis} onClick={sichern}>Sichern</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <DatumFeld label="Beginn" required value={f.von} onChange={(v) => setF({ ...f, von: v })} />
        <DatumFeld label="Ende" required value={f.bis} onChange={(v) => setF({ ...f, bis: v })} />
      </FormGrid>
      <p className="portal-muted">Kosten, Zählerverbrauch und Vorauszahlungen zählen nur in diesem Zeitraum. Zu Beginn und Ende alle Zähler ablesen – sonst wird der Stand geschätzt.</p>
    </Dialog>
  );
}
