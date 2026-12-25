import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Dialog, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { FormGrid } from '@core/components/FormFields';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { Section } from '@core/components/Section';
import { Schritte } from '@core/components/Schritte';
import { useLoad } from '@core/components/useLoad';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import type { Abr, APos, Daten, Position } from './abrechnungTypen';
import { erledigt, ergebnisStatus, FestschreibenLeiste, SCHRITTE, SchrittAbschlag, SchrittVergleich, SchrittVersenden, SchrittVollstaendig } from './AbrechnungSchritte';
import { dat, DatumFeld, eur, JahrAuswahl, M, SCHLUESSEL, summe, Tabelle, type Schluessel } from './util';
import { HausAuswahl, hausParam, mitHaus } from './haus';
import { heute } from '@core/datum';
import { DIALOG_BREITE } from '@core/geraet';

const EDIT = 'miete.abrechnung:edit';
const schluesselText = (s: Schluessel) => SCHLUESSEL.find((x) => x.key === s)?.text ?? s;

/**
 * Nebenkostenabrechnung je Abrechnungsjahr mit Start- und Enddatum (Voreinstellung 01.01.–31.12., z. B. erstes Jahr ab
 * Einzug): Verteilung aller Kosten auf die Wohnungen, je Mietverhältnis die Abrechnung
 * gegen die geleisteten Abschläge. Fünf Schritte: Vollständig? · Vergleich mit dem Vorjahr · Festschreiben · Neuer Abschlag ·
 * Versenden (AbrechnungSchritte.tsx). Wer nur seine Wohnung sieht, bekommt die Abrechnung ohne Schritte.
 */
export const Abrechnung = mitHaus(AbrechnungSeite, { titel: 'Nebenkostenabrechnung', text: 'Eine Nebenkostenabrechnung gibt es nur für vermietete Häuser.' });

function AbrechnungSeite() {
  const can = useCan();
  const [params] = useSearchParams();
  const [jahr, setJahr] = useState(Number(params.get('jahr')) || new Date().getFullYear() - 1);
  const d = useLoad(() => api.get<Daten>(`${M}/abrechnung?jahr=${jahr}`), [jahr]);
  const [oeffnen, setOeffnen] = useState<Abr | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [zeitraum, setZeitraum] = useState(false);
  const x = d.data;
  const von = x?.von ?? `${jahr}-01-01`, bis = x?.bis ?? `${jahr}-12-31`;
  const abgeschlossen = bis < heute();
  const fest = (x?.abrechnungen ?? []).some((a) => a.festgeschrieben);

  /** vom Benutzer gewählter Schritt; ohne Wahl der erste, der noch nicht erledigt ist */
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const [angesehen, setAngesehen] = useState(false);
  const fertig = x && !x.nurEigene ? erledigt(x, angesehen) : [];
  const schritt = !x || x.nurEigene ? 3 : gewaehlt ?? (fertig.indexOf(false) + 1 || SCHRITTE.length);
  const gehe = (n: number) => { if (schritt === 2) setAngesehen(true); setGewaehlt(n); };
  const pdf = (id: number) => window.open(`${M}/abrechnungen/${id}/pdf`, '_blank');
  async function wiederOeffnen(reason: string) {
    const a = oeffnen!;
    setOeffnen(null);
    setBusy(a.vertrag_id);
    try { await api.del(`${M}/abrechnungen/${a.festgeschrieben!.id}`, { reason }); toast('Abrechnung wieder geöffnet'); d.reload(); } catch (e) { toast((e as Error).message, 5000); } finally { setBusy(null); }
  }

  const einheiten = x?.einheiten ?? [];
  return (
    <AppPage title="Nebenkostenabrechnung" subtitle={x ? `Abrechnungszeitraum ${dat(von)} – ${dat(bis)} · Frist ${dat(x.frist)}` : undefined}
      actions={<><HausAuswahl />{can(EDIT) && x && <Button icon="date-time" disabled={fest} tooltip={fest ? 'Zum Ändern erst die festgeschriebenen Abrechnungen wieder öffnen' : 'Start- und Enddatum der Abrechnung'} onClick={() => setZeitraum(true)}>Zeitraum</Button>}</>}
      header={<Filters>
        <Filter label="Jahr"><JahrAuswahl jahr={jahr} onChange={(j) => { setJahr(j); setGewaehlt(null); setAngesehen(false); }} /></Filter>
        <HeaderKpi label="Kosten umlagefähig" value={eur((x?.verteilung.positionen ?? []).filter((p) => p.umlagefaehig).reduce((s, p) => s + p.gesamt, 0))} />
        <HeaderKpi label={x?.nurEigene ? 'Dein Anteil' : 'Auf Mieter umgelegt'} value={eur((x?.abrechnungen ?? []).reduce((s, a) => s + a.kosten, 0))} />
        {!x?.nurEigene && <HeaderKpi label="Vermieteranteil" value={eur(x?.vermieter ?? 0)} />}
      </Filters>}>
      {d.error && <MessageStrip design="Negative" hideCloseButton>{d.error}</MessageStrip>}
      {!abgeschlossen && !x?.nurEigene && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>Der Abrechnungszeitraum {jahr} ist noch nicht abgeschlossen – Vorschau. Festschreiben geht erst nach dem {dat(bis)}.</MessageStrip>}
      {x && !x.nurEigene && <Schritte name="Jahresabrechnung" aktiv={schritt} onWahl={gehe} schritte={SCHRITTE.map((text, i) => ({ text, fertig: fertig[i] }))} />}
      {x && schritt === 1 && <SchrittVollstaendig x={x} />}
      {x && schritt === 2 && <SchrittVergleich x={x} />}
      {x && schritt === 4 && <SchrittAbschlag x={x} neu={d.reload} />}
      {x && schritt === 5 && <SchrittVersenden x={x} neu={d.reload} pdf={pdf} />}

      {schritt === 3 && <>
      {x && !x.nurEigene && <FestschreibenLeiste x={x} neu={() => { setGewaehlt(null); d.reload(); }} />}
      {(x?.verteilung.hinweise ?? []).map((h) => <MessageStrip key={h} design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{h}</MessageStrip>)}

      {x?.nurEigene && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>{x.abrechnungen.length ? 'Du siehst die Gesamtkosten je Kostenart und den Anteil deiner Wohnung.' : `Für ${jahr} hast du noch keine Abrechnung bekommen. Sie erscheint hier, sobald sie verschickt ist.`}</MessageStrip>}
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
              {f && <Button icon="pdf-attachment" onClick={() => pdf(f.id)}>PDF</Button>}
              {f && can(EDIT) && <Button design="Transparent" icon="unlocked" loading={busy === a.vertrag_id} onClick={() => setOeffnen(a)}>Wieder öffnen</Button>}
            </>} flush>
            <div className="portal-muted" style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem' }}>
              {a.nummer} · Nutzungszeitraum {dat(a.von)} – {dat(a.bis)} ({a.tage} Tage){f && f.ergebnis !== a.ergebnis ? ` · Achtung: Neu berechnet ergäbe sich ${eur(a.kosten)} Kosten und ${eur(a.vorauszahlungen)} Vorauszahlung statt ${eur(f.kosten)} und ${eur(f.vorauszahlungen)}. Die Daten wurden nach dem Festschreiben geändert.` : ''}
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
              <span>{f?.abschlag_ab ? <>Neuer Abschlag ab {dat(f.abschlag_ab)}: <b>{eur(f.abschlag_neu ?? 0)}</b> / Monat</> : <>Kosten je Monat: <b>{eur(a.neuerAbschlag)}</b></>}</span>
            </div>
          </Section>
        );
      })}
      </>}
      {x && !x.nurEigene && <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', margin: '0.75rem 0' }}>
        <span>{schritt > 1 && <Button icon="slim-arrow-left" onClick={() => gehe(schritt - 1)}>{SCHRITTE[schritt - 2]}</Button>}</span>
        {schritt < SCHRITTE.length && <Button design={fertig[schritt - 1] || schritt === 2 ? 'Emphasized' : 'Default'} endIcon="slim-arrow-right" onClick={() => gehe(schritt + 1)}>Weiter: {SCHRITTE[schritt]}</Button>}
      </div>}
      {zeitraum && <ZeitraumDialog jahr={jahr} von={von} bis={bis} onClose={(neu) => { setZeitraum(false); if (neu) d.reload(); }} />}
      <ConfirmDialog open={!!oeffnen} askReason title="Abrechnung wieder öffnen" confirmText="Wieder öffnen"
        text="Der festgeschriebene Stand wird verworfen und die Abrechnung neu berechnet. Eine schon verschickte Fassung bleibt im Portal und in Paperless erhalten; schicke dem Mieter danach die korrigierte Abrechnung."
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
