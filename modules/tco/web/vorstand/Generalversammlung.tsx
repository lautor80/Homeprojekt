import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button, CheckBox, DateTimePicker, Dialog, Input, Label, Link, MessageStrip, ObjectStatus, RadioButton, Text, TextArea,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { dat } from '../util';
import { VS, type GvDaten, type SitzungDetail } from './typen';
import { heute } from '@core/datum';
import { DIALOG_BREITE } from '@core/geraet';
import { WahlSection } from './Wahl';

/**
 * Zusatzbereiche einer Sitzung: Einladung per E-Mail (alle Sitzungsarten; als Rundschreiben, sofort oder terminiert),
 * bei Generalversammlungen außerdem die Checkliste zur Vorbereitung und die Ehrungsvorschläge (Vereinsjubiläen seit der
 * letzten Generalversammlung).
 */
const STAND: Record<string, { text: string; state: 'Positive' | 'Negative' | 'Critical' | 'None' }> = {
  ERLEDIGT: { text: 'erledigt', state: 'Positive' }, UEBERFAELLIG: { text: 'überfällig', state: 'Negative' }, BALD: { text: 'bald fällig', state: 'Critical' }, OFFEN: { text: 'offen', state: 'None' },
};
const RS_STATUS: Record<string, string> = { ENTWURF: 'Entwurf', VERSAND: 'wird gesendet', ANGEHALTEN: 'angehalten', FERTIG: 'gesendet' };
const zeit = (iso: string) => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });
/** „JJJJ-MM-TTTHH:MM“ (Ortszeit des Browsers) → ISO mit Zeitzone */
const isoAus = (lokal: string) => (lokal ? new Date(lokal).toISOString() : null);

export function SitzungZusatz({ s, onGeaendert }: { s: SitzungDetail; onGeaendert: () => void }) {
  const navigate = useNavigate();
  const [g, setG] = useState<GvDaten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [einladung, setEinladung] = useState(false);
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const rw = s.pflege && s.status !== 'FREIGEGEBEN';

  const laden = useCallback(() => api.get<GvDaten>(`${VS}/sitzungen/${s.id}/gv`).then(setG).catch((e) => setFehler(e.message)), [s.id]);
  useEffect(() => { laden(); }, [laden, s.geaendert_am]);

  async function tun(fn: () => Promise<{ text?: string } | void>, sitzungNeu = false) {
    setBusy(true); setFehler(null);
    try {
      const r = await fn();
      if (r && r.text) toast(r.text);
      await laden();
      if (sitzungNeu) onGeaendert();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  if (!g) return fehler ? <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip> : null;
  const rs = g.einladung.rundschreiben;
  const offen = g.ehrungen?.vorschlaege.filter((v) => !v.geehrt_am) ?? [];

  return (
    <>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}

      {/* ---- Einladung per E-Mail */}
      <Section title="Einladung per E-Mail"
               status={rs ? <ObjectStatus state={rs.status === 'FERTIG' ? 'Positive' : rs.geplant_am ? 'Information' : rs.status === 'ENTWURF' ? 'None' : 'Critical'} inverted style={{ marginLeft: '0.5rem' }}>
                 {rs.geplant_am ? 'terminiert' : RS_STATUS[rs.status] ?? rs.status}</ObjectStatus> : undefined}
               actions={s.pflege && g.darf.einladen && s.datum >= heute()
                 ? <Button design="Transparent" icon="email" onClick={() => setEinladung(true)}>{rs && rs.status === 'ENTWURF' ? 'Bearbeiten' : rs ? 'Neue Einladung' : 'Einladen'}</Button> : undefined}>
        {!rs && <Empty>Noch keine Einladung. {g.gv ? 'Empfänger: alle aktiven Mitglieder.' : 'Empfänger: Vorstand und Gäste der Sitzung.'}</Empty>}
        {rs && (
          <div className="portal-vs__klein">
            <div><b>{rs.betreff}</b></div>
            {rs.geplant_am && <div>Versand am {zeit(rs.geplant_am)} Uhr{rs.geplant_von ? ` (geplant von ${rs.geplant_von})` : ''}</div>}
            {rs.gesendet_am && <div>gesendet {zeit(rs.gesendet_am)} Uhr{rs.gesendet_von ? ` von ${rs.gesendet_von}` : ''}</div>}
            {rs.zaehler && rs.zaehler.gesamt > 0 && (
              <div className="portal-muted">{rs.zaehler.gesendet} gesendet · {rs.zaehler.offen} offen · {rs.zaehler.fehler} Fehler · {rs.zaehler.ohne_mail} ohne E-Mail-Adresse{rs.zaehler.unzustellbar ? ` · ${rs.zaehler.unzustellbar} unzustellbar (übersprungen)` : ''}</div>
            )}
            {rs.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.25rem' }}>{rs.hinweis}</MessageStrip>}
            <div style={{ marginTop: '0.25rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {g.darf.rundschreiben && <Link onClick={() => navigate(`/tco/rundschreiben?id=${rs.id}`)}>Rundschreiben {rs.id} öffnen</Link>}
              {rs.geplant_am && s.pflege && g.darf.senden && (
                <Link onClick={() => tun(() => api.del(`${VS}/sitzungen/${s.id}/einladung/plan`))}>Terminierung aufheben</Link>
              )}
            </div>
          </div>
        )}
      </Section>

      {/* ---- Checkliste (Generalversammlung) */}
      {(g.checkliste || g.gv) && (
        <Section title="Checkliste" count={g.checkliste ? `${g.checkliste.fortschritt.erledigt}/${g.checkliste.fortschritt.gesamt}` : undefined}
                 actions={!g.checkliste && s.pflege ? <Button design="Transparent" icon="add" onClick={() => tun(() => api.post(`${VS}/sitzungen/${s.id}/checkliste`))}>Zuordnen</Button> : undefined}>
          {!g.checkliste && <Empty>Keine Checkliste zugeordnet (Einstellungen der App bzw. App Checklisten).</Empty>}
          {g.checkliste && (
            <>
              <div className="portal-muted portal-vs__klein" style={{ marginBottom: '0.25rem' }}>
                {g.checkliste.titel} · <Link onClick={() => navigate('/tco/checklisten')}>in den Checklisten öffnen</Link>
              </div>
              {g.checkliste.schritte.map((x) => (
                <div key={x.id} className="portal-vs__person" style={{ paddingLeft: `${(x.ebene - 1) * 1}rem` }}>
                  {x.blatt
                    ? <CheckBox checked={!!x.erledigt} disabled={!s.pflege || busy} accessibleName={x.titel}
                                onChange={(e) => tun(() => api.post(`${VS}/sitzungen/${s.id}/checkliste/${x.id}`, { erledigt: e.target.checked }))} />
                    : <span style={{ width: '2.75rem' }} />}
                  <span className="portal-vs__pname">
                    <span className={x.erledigt ? 'portal-vs__erledigt' : undefined}>{x.titel}</span>
                    <span className="portal-muted">
                      {[x.verantwortlich, x.faellig ? `bis ${dat(x.faellig)}` : x.termin_text, x.erledigt ? `erledigt ${dat(x.erledigt.am.slice(0, 10))}${x.erledigt.von ? ` (${x.erledigt.von})` : ''}` : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {x.blatt && !x.erledigt && x.stand !== 'OFFEN' && <ObjectStatus state={STAND[x.stand]?.state ?? 'None'}>{STAND[x.stand]?.text ?? x.stand}</ObjectStatus>}
                </div>
              ))}
            </>
          )}
        </Section>
      )}

      {/* ---- Neuwahlen als Blockwahl (Generalversammlung, Issue #806) */}
      {g.gv && <WahlSection s={s} onGeaendert={onGeaendert} />}

      {/* ---- Ehrungen (Generalversammlung) */}
      {g.ehrungen && (
        <Section title="Ehrungen" count={g.ehrungen.vorschlaege.length}
                 actions={rw ? <Button design="Transparent" icon="arrow-right" disabled={busy}
                                       tooltip="Zu Ehrende in den Tagesordnungspunkt „Ehrungen …“ übernehmen (Liste wird erneuert, übriger Text bleibt)"
                                       onClick={() => tun(() => api.post(`${VS}/sitzungen/${s.id}/ehrungen/top`), true)}>In Tagesordnung</Button> : undefined}>
          <div className="portal-muted portal-vs__klein" style={{ marginBottom: '0.25rem' }}>
            Vereinsjubiläen vom {dat(g.ehrungen.zeitraum.von)} bis {dat(g.ehrungen.zeitraum.bis)}
            {g.ehrungen.letzte_gv ? ` (seit ${g.ehrungen.letzte_gv.nr} am ${dat(g.ehrungen.letzte_gv.datum)})` : ' (keine frühere Generalversammlung im Portal – ein Jahr zurück)'}
          </div>
          {!g.ehrungen.vorschlaege.length && <Empty>Keine Vereinsjubiläen in diesem Zeitraum.</Empty>}
          {[...g.ehrungen.vorschlaege].sort((a, b) => b.jahre - a.jahre || a.name.localeCompare(b.name, 'de')).map((v) => (
            <div key={`${v.adrnr}|${v.jahre}`} className="portal-vs__person">
              {g.ehrungen!.vermerkbar && g.darf.ehren && s.pflege && !v.geehrt_am
                ? <CheckBox checked={wahl.has(v.adrnr)} accessibleName={v.name}
                            onChange={(e) => { const n = new Set(wahl); if (e.target.checked) n.add(v.adrnr); else n.delete(v.adrnr); setWahl(n); }} />
                : null}
              <span className="portal-vs__pname">
                <span>{v.name}</span>
                <span className="portal-muted">{v.jahre} Jahre Mitglied am {dat(v.datum)} · Eintritt {dat(v.eintritt)}{v.mitglnrn ? ` · Nr. ${v.mitglnrn}` : ''}</span>
              </span>
              {v.geehrt_am ? <ObjectStatus state="Positive">geehrt {dat(v.geehrt_am)}</ObjectStatus> : <ObjectStatus state="Critical">offen</ObjectStatus>}
            </div>
          ))}
          {g.ehrungen.vermerkbar && g.darf.ehren && s.pflege && offen.length > 0 && (
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
              <Button design="Transparent" onClick={() => setWahl(new Set(offen.map((v) => v.adrnr)))}>Alle offenen wählen</Button>
              <Button disabled={!wahl.size || busy} onClick={() => tun(async () => {
                const r = await api.post<{ text: string }>(`${VS}/sitzungen/${s.id}/ehrungen/vermerken`, { adrnrs: [...wahl] });
                setWahl(new Set());
                return r;
              })}>Als geehrt vermerken ({wahl.size})</Button>
            </div>
          )}
          {!g.ehrungen.vermerkbar && offen.length > 0 && (
            <div className="portal-muted portal-vs__klein" style={{ marginTop: '0.25rem' }}>Nach der Versammlung lassen sich die Geehrten hier vermerken (App „Geburtstage und Jubiläen“).</div>
          )}
        </Section>
      )}

      {einladung && <EinladungDialog s={s} g={g} onClose={() => setEinladung(false)} onFertig={() => { setEinladung(false); laden(); }} />}
    </>
  );
}

function EinladungDialog({ s, g, onClose, onFertig }: { s: SitzungDetail; g: GvDaten; onClose: () => void; onFertig: () => void }) {
  const v = g.einladung.vorschlag;
  const rs = g.einladung.rundschreiben;
  const [f, setF] = useState({
    an: v.an, betreff: rs && rs.status === 'ENTWURF' ? rs.betreff : v.betreff, text: v.text,
    versand: (g.darf.senden ? 'GEPLANT' : 'ENTWURF') as 'ENTWURF' | 'SOFORT' | 'GEPLANT', zeitpunkt: '',
  });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  // Frist vor einer Generalversammlung: spätester Versandtag
  const spaetestens = (() => {
    const d = new Date(`${g.einladung.datum}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - g.einladung.frist_tage);
    return d.toISOString().slice(0, 10);
  })();
  const zuSpaet = g.gv && g.einladung.frist_tage > 0 && (f.versand === 'SOFORT' ? heute() : f.zeitpunkt.slice(0, 10)) > spaetestens;
  const ok = f.betreff.trim() && f.text.trim() && (f.versand !== 'GEPLANT' || !!f.zeitpunkt);

  async function sichern() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string; hinweis: string | null }>(`${VS}/sitzungen/${s.id}/einladung`, {
        an: f.an, betreff: f.betreff, text: f.text, versand: f.versand, zeitpunkt: f.versand === 'GEPLANT' ? isoAus(f.zeitpunkt) : null,
      });
      toast(r.hinweis ? `${r.text} Hinweis: ${r.hinweis}` : r.text);
      onFertig();
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }

  return (
    <Dialog open headerText={`Einladung – ${s.titel}`} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!ok || busy} onClick={sichern}>
                {f.versand === 'SOFORT' ? 'Jetzt senden' : f.versand === 'GEPLANT' ? 'Terminieren' : 'Als Entwurf sichern'}
              </Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {rs && rs.status !== 'ENTWURF' && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Die Einladung ist schon gesendet – hier entsteht eine weitere (z. B. Erinnerung).</MessageStrip>}
      <FormGrid>
        <FieldBox label="Empfänger" wide>
          <div className="portal-vs__radios">
            <RadioButton name="vs-ein-an" text="alle aktiven Mitglieder (je E-Mail-Adresse eine Nachricht)" checked={f.an === 'MITGLIEDER'} onChange={() => setF({ ...f, an: 'MITGLIEDER' })} />
            <RadioButton name="vs-ein-an" text="Vorstand und Gäste der Sitzung" checked={f.an === 'TEILNEHMER'} onChange={() => setF({ ...f, an: 'TEILNEHMER' })} />
          </div>
        </FieldBox>
        <FieldBox label="Betreff" required wide><Input value={f.betreff} maxlength={300} onInput={(e) => setF({ ...f, betreff: e.target.value })} /></FieldBox>
        <FieldBox label="Text" required wide>
          <TextArea rows={14} value={f.text} onInput={(e) => setF({ ...f, text: e.target.value })} />
          <Text className="portal-muted">Platzhalter: {'{Anrede}'}, {'{Vorname}'}, {'{Nachname}'}, {'{Verein}'}. Die Tagesordnung ist aus der Sitzung übernommen; Anhänge im Rundschreiben ergänzen.</Text>
        </FieldBox>
        <FieldBox label="Versand" wide>
          <div className="portal-vs__radios">
            <RadioButton name="vs-ein-v" text="zu einem Zeitpunkt (terminiert)" disabled={!g.darf.senden} checked={f.versand === 'GEPLANT'} onChange={() => setF({ ...f, versand: 'GEPLANT' })} />
            <RadioButton name="vs-ein-v" text="jetzt senden" disabled={!g.darf.senden} checked={f.versand === 'SOFORT'} onChange={() => setF({ ...f, versand: 'SOFORT' })} />
            <RadioButton name="vs-ein-v" text="nur als Entwurf sichern (in der App Rundschreiben prüfen und senden)" checked={f.versand === 'ENTWURF'} onChange={() => setF({ ...f, versand: 'ENTWURF' })} />
          </div>
          {!g.darf.senden && <Text className="portal-muted">Senden und Terminieren erfordern das Recht „Rundschreiben senden“.</Text>}
        </FieldBox>
        {f.versand === 'GEPLANT' && (
          <FieldBox label="Versand am" required>
            <DateTimePicker displayFormat="dd.MM.yyyy HH:mm" valueFormat="yyyy-MM-dd'T'HH:mm" value={f.zeitpunkt} onChange={(e) => setF({ ...f, zeitpunkt: e.detail.value })} />
          </FieldBox>
        )}
      </FormGrid>
      {g.gv && g.einladung.frist_tage > 0 && (
        <MessageStrip design={zuSpaet ? 'Critical' : 'Information'} hideCloseButton style={{ marginTop: '0.5rem' }}>
          Einladungsfrist {g.einladung.frist_tage} Tage: spätestens am {dat(spaetestens)} versenden.{zuSpaet ? ' Der gewählte Versand liegt danach.' : ''}
        </MessageStrip>
      )}
      <Label style={{ display: 'block', marginTop: '0.5rem' }} wrappingType="Normal">
        Die Einladung entsteht als Rundschreiben: Empfängerliste beim Versand, Protokoll je Empfänger und Mitglieder ohne E-Mail-Adresse stehen in der App „Rundschreiben“.
      </Label>
    </Dialog>
  );
}
