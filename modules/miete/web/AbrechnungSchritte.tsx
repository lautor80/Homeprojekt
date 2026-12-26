import { useState, type ReactNode } from 'react';
import { Button, Dialog, Icon, Link, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { FormGrid, TextField } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { heute } from '@core/datum';
import { DIALOG_BREITE } from '@core/geraet';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import type { Abr, Daten, Pruefpunkt, Versand, VergleichZeile } from './abrechnungTypen';
import { dat, DatumFeld, eur, M, summe, Tabelle, zahl, ZahlFeld, zahlText } from './util';

/** Die Schritte der Jahresabrechnung; Festschreiben (3) steht mit den Einzelabrechnungen in Abrechnung.tsx */
export const SCHRITTE = ['Vollständig?', 'Vergleich', 'Festschreiben', 'Neuer Abschlag', 'Versenden'] as const;
const EDIT = 'miete.abrechnung:edit';
const zeile = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem 1rem', padding: '0.6rem 0.75rem', borderBottom: '1px solid var(--sapList_BorderColor)' } as const;
const klein = { fontSize: '0.8rem' } as const;

export function ergebnisStatus(v: number): ReactNode {
  return <ObjectStatus state={v > 0.005 ? 'Critical' : v < -0.005 ? 'Positive' : 'None'}>{v > 0.005 ? `Nachzahlung ${eur(v)}` : v < -0.005 ? `Guthaben ${eur(-v)}` : 'ausgeglichen'}</ObjectStatus>;
}
/** auffällig gegenüber dem Vorjahr */
export const auffaellig = (z: VergleichZeile) => z.stand !== 'gleich';
/** Mietverhältnisse, für die ein neuer Abschlag zu entscheiden ist */
export const mitAbschlag = (x: Daten) => x.abrechnungen.filter((a) => !a.beendet);

/** Welche Schritte sind erledigt? Der Vergleich gilt als angesehen, sobald etwas festgeschrieben ist oder nichts auffällt. */
export function erledigt(x: Daten, angesehen: boolean): boolean[] {
  const alle = x.abrechnungen;
  const fest = alle.length > 0 && alle.every((a) => a.festgeschrieben);
  const einige = alle.some((a) => a.festgeschrieben);
  const versendet = fest && alle.every((a) => a.festgeschrieben!.versendet_am);
  return [
    fest || !(x.punkte ?? []).some((p) => p.stand === 'offen'),
    einige || angesehen || !(x.vergleich?.zeilen ?? []).some(auffaellig),
    fest,
    versendet || (fest && mitAbschlag(x).every((a) => a.festgeschrieben!.abschlag_neu !== null)),
    versendet,
  ];
}

const BILD: Record<Pruefpunkt['stand'], { icon: string; farbe: string; text: string }> = {
  offen: { icon: 'error', farbe: 'var(--sapNegativeColor)', text: 'offen' },
  hinweis: { icon: 'alert', farbe: 'var(--sapCriticalColor)', text: 'bitte ansehen' },
  ok: { icon: 'sys-enter-2', farbe: 'var(--sapPositiveColor)', text: 'erledigt' },
};

export function SchrittVollstaendig({ x }: { x: Daten }) {
  const can = useCan();
  const nav = useNavigate();
  return (
    <Section title={`Ist für ${x.jahr} alles da?`} flush>
      {(x.punkte ?? []).map((p, i) => (
        <div key={i} style={zeile}>
          <Icon name={BILD[p.stand].icon} style={{ color: BILD[p.stand].farbe }} accessibleName={BILD[p.stand].text} mode="Image" />
          <div style={{ flex: '1 1 16rem' }}><b>{p.titel}</b><div className="portal-muted" style={klein}>{p.text}</div></div>
          {p.pfad && p.stand !== 'ok' && (!p.recht || can(p.recht)) && <Button design={p.stand === 'offen' ? 'Emphasized' : 'Default'} onClick={() => nav(p.pfad!)}>{p.knopf}</Button>}
        </div>
      ))}
    </Section>
  );
}

const STAND: Record<VergleichZeile['stand'], (z: VergleichZeile) => ReactNode> = {
  gleich: (z) => <ObjectStatus state="None">{prozent(z)}</ObjectStatus>,
  hoeher: (z) => <ObjectStatus state="Critical">{prozent(z)}</ObjectStatus>,
  niedriger: (z) => <ObjectStatus state="Critical">{prozent(z)}</ObjectStatus>,
  neu: () => <ObjectStatus state="Information">neu</ObjectStatus>,
  fehlt: () => <ObjectStatus state="Negative">fehlt</ObjectStatus>,
};
const prozent = (z: VergleichZeile) => (z.prozent === null ? '' : z.prozent === 0 ? 'unverändert' : `${z.prozent > 0 ? '+' : '−'}${Math.abs(z.prozent)} %`);

export function SchrittVergleich({ x }: { x: Daten }) {
  const v = x.vergleich;
  if (!v) return <Section title="Vergleich mit dem Vorjahr"><div className="portal-empty">Für {x.jahr - 1} gibt es keine Kosten zum Vergleichen.</div></Section>;
  const n = v.zeilen.filter(auffaellig).length;
  const angepasst = Math.abs(v.tage - v.tageJetzt) > 1;
  return (
    <Section title={`Vergleich mit ${x.jahr - 1}`} flush status={n ? <ObjectStatus state="Critical">{n} auffällig</ObjectStatus> : <ObjectStatus state="Positive">keine Auffälligkeiten</ObjectStatus>}>
      <div className="portal-muted" style={{ ...klein, padding: '0.5rem 0.75rem' }}>
        {angepasst ? `${x.jahr - 1} hatte ${v.tage} Tage, ${x.jahr} hat ${v.tageJetzt}. Der Vorjahreswert ist deshalb auf ${v.tageJetzt} Tage umgerechnet. ` : ''}
        Auffällig ist eine Abweichung ab 20 % und 20 €, eine neue oder eine fehlende Kostenart. Prüfe sie, bevor du festschreibst.
      </div>
      <Tabelle<VergleichZeile> schluessel={(z) => z.kostenart_id} zeilen={v.zeilen} spalten={[
        { titel: 'Kostenart', wert: (z) => <>{z.bezeichnung}{!z.umlagefaehig && <div className="portal-muted" style={klein}>nicht umlagefähig</div>}</>, summe: () => 'Summe' },
        { titel: angepasst ? `${x.jahr - 1} umgerechnet` : String(x.jahr - 1), rechts: true, wert: (z) => eur(z.vorherAngepasst), summe: summe((z) => z.vorherAngepasst) },
        { titel: String(x.jahr), rechts: true, wert: (z) => eur(z.jetzt), summe: summe((z) => z.jetzt) },
        { titel: 'Abweichung', wert: (z) => STAND[z.stand](z) },
      ]} />
    </Section>
  );
}

export function SchrittAbschlag({ x, neu }: { x: Daten; neu: () => void }) {
  const liste = mitAbschlag(x);
  return (
    <Section title="Neuer Abschlag" flush>
      <div className="portal-muted" style={{ ...klein, padding: '0.5rem 0.75rem' }}>
        Der Vorschlag sind die tatsächlichen Kosten des Zeitraums je Monat, aufgerundet. Der neue Abschlag steht in der Abrechnung und in der E-Mail an den Mieter und wird mit dem Versand beim Mietverhältnis (Reiter „Mieter“) eingetragen.
      </div>
      {!liste.length && <div className="portal-empty">Kein laufendes Mietverhältnis in diesem Zeitraum.</div>}
      {liste.map((a) => <AbschlagZeile key={`${a.vertrag_id}/${a.festgeschrieben?.id}`} a={a} ab={x.abschlagAb!} neu={neu} />)}
    </Section>
  );
}
function AbschlagZeile({ a, ab, neu }: { a: Abr; ab: string; neu: () => void }) {
  const can = useCan();
  const f = a.festgeschrieben;
  const entschieden = !!f && f.abschlag_neu !== null;
  const [wert, setWert] = useState(zahlText(a.neuerAbschlag));
  const [beginn, setBeginn] = useState(ab);
  const [busy, setBusy] = useState(false);
  const darf = can(EDIT) && can('miete.stammdaten:edit') && !!f && !f.versendet_am;
  const [aendern, setAendern] = useState(false);
  async function sichern(betrag: number, abDatum: string | null) {
    setBusy(true);
    try { const r = await api.put<{ hinweis: string | null }>(`${M}/abrechnungen/${f!.id}/abschlag`, { betrag, ab: abDatum }); toast(r.hinweis ?? 'Abschlag gesichert', r.hinweis ? 7000 : undefined); setAendern(false); neu(); } catch (e) { toast((e as Error).message, 6000); } finally { setBusy(false); }
  }
  const bisher = a.abschlagHeute ?? 0;
  return (
    <div style={{ ...zeile, alignItems: 'flex-end' }}>
      <div style={{ flex: '1 1 14rem' }}><b>{a.name}</b> ({a.einheit})
        <div className="portal-muted" style={klein}>bisher {eur(bisher)} · Vorschlag {eur(a.neuerAbschlag)} ({a.neuerAbschlag >= bisher ? '+' : '−'}{eur(Math.abs(a.neuerAbschlag - bisher))})</div></div>
      {entschieden && !aendern ? <>
        <ObjectStatus state="Positive">{f.abschlag_ab ? `${eur(f.abschlag_neu!)} ab ${dat(f.abschlag_ab)}` : `bleibt bei ${eur(f.abschlag_neu!)}`}</ObjectStatus>
        {darf && <Button design="Transparent" onClick={() => setAendern(true)}>Ändern</Button>}
      </> : !f ? <span className="portal-muted">erst festschreiben</span>
        : f.versendet_am ? <span className="portal-muted">ohne Änderung versendet</span>
        : !darf ? <span className="portal-muted">Das darf nur, wer auch Mietverhältnisse pflegt.</span>
        : <>
          <div style={{ width: '8rem' }}><ZahlFeld label="Abschlag" value={wert} onChange={setWert} /></div>
          <div style={{ width: '10rem' }}><DatumFeld label="gilt ab" value={beginn} onChange={(v) => setBeginn(v ? `${v.slice(0, 7)}-01` : v)} /></div>
          <Button design="Emphasized" loading={busy} disabled={!beginn || !wert.trim()} onClick={() => sichern(zahl(wert), beginn)}>Übernehmen</Button>
          <Button disabled={busy} onClick={() => sichern(bisher, null)}>Bleibt bei {eur(bisher)}</Button>
          {aendern && <Button design="Transparent" disabled={busy} onClick={() => setAendern(false)}>Abbrechen</Button>}
        </>}
    </div>
  );
}

export function SchrittVersenden({ x, neu, pdf }: { x: Daten; neu: () => void; pdf: (id: number) => void }) {
  const can = useCan();
  const [mail, setMail] = useState<Abr | null>(null);
  const [uebergabe, setUebergabe] = useState<Abr | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  async function paperless(a: Abr) {
    setBusy(a.vertrag_id);
    try { const r = await api.post<{ text: string; warnungen: string[] }>(`${M}/abrechnungen/${a.festgeschrieben!.id}/paperless`); toast([r.text, ...r.warnungen].join(' '), 5000); neu(); } catch (e) { toast((e as Error).message, 6000); } finally { setBusy(null); }
  }
  return (
    <Section title="Versenden" flush>
      <div className="portal-muted" style={{ ...klein, padding: '0.5rem 0.75rem' }}>
        Die Abrechnung muss bis zum {dat(x.frist)} beim Mieter sein, sonst entfällt eine Nachzahlung. Verschickte Abrechnungen hebt das Portal unverändert auf{x.paperless ? ' und legt sie in Paperless ab' : ''}.
      </div>
      {x.abrechnungen.map((a) => {
        const f = a.festgeschrieben;
        const unentschieden = !!f && !f.versendet_am && !a.beendet && f.abschlag_neu === null;
        return (
          <div key={a.vertrag_id} style={zeile}>
            <div style={{ flex: '1 1 16rem' }}>
              <b>{a.name}</b> ({a.einheit}) {ergebnisStatus(f?.ergebnis ?? a.ergebnis)}
              {unentschieden && <div className="portal-muted" style={klein}>Der neue Abschlag ist noch offen. In der Abrechnung steht dann nur ein Vorschlag.</div>}
              {(a.versand ?? []).map((v) => <VersandZeile key={v.id} v={v} aktuell={v.abrechnung_id === f?.id} />)}
            </div>
            {!f ? <span className="portal-muted">erst festschreiben</span> : <>
              {f.versendet_am && <ObjectStatus state="Positive">versendet {dat(f.versendet_am)}</ObjectStatus>}
              <Button icon="pdf-attachment" onClick={() => pdf(f.id)}>PDF</Button>
              {can(EDIT) && <Button design={f.versendet_am ? 'Default' : 'Emphasized'} icon="email" onClick={() => setMail(a)}>{f.versendet_am ? 'Erneut senden' : 'E-Mail senden'}</Button>}
              {can(EDIT) && !f.versendet_am && <Button onClick={() => setUebergabe(a)}>Übergeben</Button>}
              {can(EDIT) && x.paperless && f.versendet_am && !f.paperless_id && <Button icon="upload-to-cloud" loading={busy === a.vertrag_id} onClick={() => paperless(a)}>In Paperless ablegen</Button>}
              {f.paperless_id && <Link onClick={() => window.open(`${M}/paperless/${f.paperless_id}/datei`, '_blank')}>Paperless {f.paperless_id}</Link>}
            </>}
          </div>
        );
      })}
      {mail && <MailDialog a={mail} eigene={x.eigeneMail ?? null} onClose={(n) => { setMail(null); if (n) neu(); }} />}
      {uebergabe && <UebergabeDialog a={uebergabe} onClose={(n) => { setUebergabe(null); if (n) neu(); }} />}
    </Section>
  );
}
function VersandZeile({ v, aktuell }: { v: Versand; aktuell: boolean }) {
  const was = v.art === 'vermerk' ? 'als versendet vermerkt' : v.art === 'uebergabe' ? 'übergeben oder per Post' : `E-Mail an ${v.an}`;
  const stand = v.status === 'gesendet' ? (v.fehler ? ` – ${v.fehler}` : '') : v.status === 'fehler' ? ` – nicht gesendet: ${v.fehler ?? ''}` : ' – Ergebnis unklar, die E-Mail kann angekommen sein';
  return (
    <div className="portal-muted" style={klein}>
      {dat(v.datum)} {was}{v.absender ? ` (Absender ${v.absender})` : ''}{stand}{v.benutzer ? ` · ${v.benutzer}` : ''}
      {!aktuell && v.status === 'gesendet' && <> · frühere Fassung{v.hat_pdf && <> <Link onClick={() => window.open(`${M}/abrechnung/versand/${v.id}/pdf`, '_blank')}>ansehen</Link></>}</>}
    </div>
  );
}

function MailDialog({ a, eigene, onClose }: { a: Abr; eigene: string | null; onClose: (neu: boolean) => void }) {
  const f = a.festgeschrieben!;
  const [m, setM] = useState({ an: a.email ?? '', betreff: a.mail?.betreff ?? '', text: a.mail?.text ?? '' });
  const [fehler, setFehler] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState<'probe' | 'senden' | null>(null);
  const [versucht, setVersucht] = useState(false);
  async function senden(probe: boolean) {
    setBusy(probe ? 'probe' : 'senden'); setFehler(null); setInfo(null);
    try {
      const r = await api.post<{ text: string }>(`${M}/abrechnungen/${f.id}/senden`, { ...m, probe, nochmal: !!f.versendet_am });
      if (probe) setInfo(r.text); else { toast(r.text, 6000); onClose(true); }
    } catch (e) { setFehler((e as Error).message); if (!probe) setVersucht(true); } finally { setBusy(null); }
  }
  return (
    <Dialog open headerText={`Abrechnung an ${a.name} senden`} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(versucht)}
      footer={<FussLeiste startContent={eigene ? <Button design="Transparent" loading={busy === 'probe'} disabled={!!busy || !m.betreff.trim() || !m.text.trim()} onClick={() => senden(true)}>Probe an mich</Button> : undefined}
        endContent={<><Button design="Emphasized" icon="email" loading={busy === 'senden'} disabled={!!busy || !m.an.trim() || !m.betreff.trim() || !m.text.trim()} onClick={() => senden(false)}>Senden</Button><Button onClick={() => onClose(versucht)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      {info && <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.75rem' }}>{info}</MessageStrip>}
      {f.versendet_am && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>Diese Abrechnung wurde am {dat(f.versendet_am)} schon versendet. {(a.versand ?? []).some((v) => v.abrechnung_id === f.id && v.hat_pdf && v.status === 'gesendet') ? 'Es geht dasselbe Dokument noch einmal hinaus.' : 'Das Dokument von damals ist nicht gespeichert; das Portal erzeugt es mit den heutigen Angaben zu Haus und Mieter neu.'}</MessageStrip>}
      <FormGrid>
        <TextField label="An" required wide value={m.an} onChange={(v) => setM({ ...m, an: v })} placeholder="E-Mail-Adresse des Mieters" />
        <TextField label="Betreff" required wide value={m.betreff} onChange={(v) => setM({ ...m, betreff: v })} />
        <TextField label="Text" required wide multiline rows={14} value={m.text} onChange={(v) => setM({ ...m, text: v })} />
      </FormGrid>
      <p className="portal-muted" style={klein}>Im Anhang: die Abrechnung als PDF.{eigene ? ' Mit „Probe an mich“ siehst du vorher, wie die E-Mail ankommt und welcher Absender darin steht.' : ''}</p>
    </Dialog>
  );
}

function UebergabeDialog({ a, onClose }: { a: Abr; onClose: (neu: boolean) => void }) {
  const [datum, setDatum] = useState(heute());
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function sichern() {
    setBusy(true); setFehler(null);
    try { const r = await api.post<{ text: string }>(`${M}/abrechnungen/${a.festgeschrieben!.id}/versendet`, { datum }); toast(r.text, 5000); onClose(true); } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText={`Abrechnung an ${a.name} übergeben`} style={{ width: DIALOG_BREITE.S }} onClose={() => onClose(false)}
      footer={<FussLeiste endContent={<><Button design="Emphasized" loading={busy} disabled={!datum} onClick={sichern}>Vermerken</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <DatumFeld label="Übergeben oder zur Post gebracht am" required value={datum} onChange={setDatum} />
      <p className="portal-muted" style={klein}>Drucke vorher das PDF. Das Portal hebt die Fassung auf, die es jetzt anzeigt. Ändere deshalb zwischen Druck und Vermerk nichts mehr.</p>
    </Dialog>
  );
}

/** Schritt 3: alle offenen Mietverhältnisse zusammen festschreiben */
export function FestschreibenLeiste({ x, neu }: { x: Daten; neu: () => void }) {
  const can = useCan();
  const [frage, setFrage] = useState(false);
  const [busy, setBusy] = useState(false);
  const offen = x.abrechnungen.filter((a) => !a.festgeschrieben);
  const sperren = (x.punkte ?? []).filter((p) => p.stand === 'offen');
  const auf = (x.vergleich?.zeilen ?? []).filter(auffaellig);
  async function los() {
    setFrage(false); setBusy(true);
    try { await api.post(`${M}/abrechnung/festschreiben`, { jahr: x.jahr }); toast('Abrechnung festgeschrieben'); neu(); } catch (e) { toast((e as Error).message, 6000); } finally { setBusy(false); }
  }
  if (!can(EDIT) || !offen.length) return null;
  return (
    <>
      {sperren.length > 0 && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>Festschreiben geht noch nicht: {sperren.map((p) => p.titel).join(', ')} (Schritt 1).</MessageStrip>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.75rem' }}>
        <Button design="Emphasized" icon="locked" loading={busy} disabled={sperren.length > 0} onClick={() => setFrage(true)}>{x.abrechnungen.length === 1 ? 'Festschreiben' : offen.length === x.abrechnungen.length ? `Alle ${offen.length} festschreiben` : `Restliche ${offen.length} festschreiben`}</Button>
      </div>
      <ConfirmDialog open={frage} title={`Abrechnung ${x.jahr} festschreiben`} confirmText="Festschreiben"
        text={`${offen.map((a) => `${a.name}: ${a.ergebnis > 0.005 ? `Nachzahlung ${eur(a.ergebnis)}` : a.ergebnis < -0.005 ? `Guthaben ${eur(-a.ergebnis)}` : 'ausgeglichen'}`).join(' · ')}. Der Stand wird gespeichert; du kannst ihn mit Begründung wieder öffnen.${auf.length ? ` Auffällig gegenüber dem Vorjahr: ${auf.map((z) => z.bezeichnung).join(', ')}.` : ''}`}
        onConfirm={los} onCancel={() => setFrage(false)} />
    </>
  );
}
