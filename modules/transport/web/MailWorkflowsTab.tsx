import { useEffect, useState } from 'react';
import { Button, CheckBox, FlexBox, Input, Label, MessageStrip, Option, Select, Text, TimePicker, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { useCan, useFunktion } from '@core/session';
import { SperrHinweis, useSperre } from '@core/sperre';
import { toast } from '@core/toast';
import { T } from './util';
import { mb, type AufraeumErgebnis, type Speicher } from './eingang/typen';

/**
 * Administration → Einstellungen → Euroflex → Mail-Workflows: Eingang (Posteingang über n8n, Eingangspostfächer) und Versand
 * (Vorauswahl, Modus, Absender-Postfach je Dokumentart, BCC für Rechnungen).
 * GET/PUT /workflow-einstellungen, Belegung über GET /eingang/speicher. Vertrag und Bedeutung der Felder:
 * docs/euroflex-mailworkflows.md, Abschnitt „Einstellungen“; Typen in modules/transport/server/mailworkflows.ts.
 */
type Art = 'T' | 'L' | 'R';
interface Eingang {
  ablageziel: 'lokal' | 'paperless'; schwelle: number; ordnerZugeordnet: string; ordnerPruefen: string;
  mailAlsPdf: boolean; ocr: boolean; speicherWarnungMb: number;
  /** Inhalte nach der Übernahme so viele Tage für „Erneut ablegen“ behalten (0 = sofort löschen) */
  aufbewahrenTage?: number;
  /** zugeordnete Dateien dauerhaft im Portal behalten (Standard) – jederzeit wieder herunterladbar; aus = nach aufbewahrenTage löschen */
  aufbewahrenDauerhaft?: boolean;
  /** in Paperless abgelegte Dateien nicht zusätzlich im Portal behalten – sie werden bei Bedarf aus Paperless geladen (Standard aus) */
  paperlessLoeschen?: boolean;
  /** Eingangspostfächer mit Bezeichnung (Anzeige und Filter im Posteingang) */
  postfaecher: Postfach[];
  /** Eingangsrechnungen: PDF mit Rechnung, Ablieferbelegen und eigenem Transportauftrag aufteilen */
  rechnungAufteilen?: boolean;
  /** Rechnungsempfänger gegen Firmendaten und frühere Firmierungen prüfen */
  firmierungPruefen?: boolean;
  /** Rechnung an frühere Firmierung: nur markieren oder zusätzlich die Reklamation als Entwurf anlegen */
  firmierungAktion?: 'markieren' | 'entwurf';
  fruehereFirmierungen?: Firmierung[];
}
/** nurAbsender: Domains/Adressen, die der Posteingang von diesem Postfach zeigt (leer = alle); beim Tippen der rohe Text als ein Eintrag */
interface Postfach { adresse: string; bezeichnung: string; nurAbsender?: string[] }
interface Firmierung { name: string; ustid: string }
/** je Dokumentart: Vorauswahl, Modus, festes Absender-Postfach und BCC (BCC nur bei Rechnung angeboten; Funktion transport.versand.rechnung) */
interface ArtEinstellung { vorauswahl: boolean; modus: 'entwurf' | 'senden'; absender: string; bcc: string }
/** Eingangsrechnungen der Unternehmer an DATEV (Dialog „Versenden…“, weitere Auftragsdateien); an leer = nicht angeboten */
interface Datev { an: string; absender: string; modus: 'entwurf' | 'senden' }
/** Erinnerung an die Frachtführer am Lade- und Entladetag; ohne Absender ruht sie. Die Uhrzeit ist der Plan des Jobs „Frachtführer an Update erinnern“ */
interface Erinnerung { laden: boolean; entladen: boolean; modus: 'entwurf' | 'senden'; absender: string }
interface Einstellungen { eingang: Eingang; versand: Record<Art, ArtEinstellung>; datev?: Datev; erinnerung?: Erinnerung; erinnerungPlan?: { eingeplant: boolean; uhrzeit: string | null }; portalAdresse?: boolean }

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const absenderOk = (l: string[] = []) => l.join(',').split(/[,;\s]+/).filter(Boolean).every((a) => /^([^\s@]*@)?[^\s@]+\.[^\s@]+$/.test(a));
const adressenOk = (s: string) => s.split(/[,;\s]+/).filter(Boolean).every((a) => EMAIL_RE.test(a));

const ARTEN: { art: Art; text: string }[] = [
  { art: 'T', text: 'Transportauftrag' },
  { art: 'L', text: 'Lieferschein' },
  { art: 'R', text: 'Rechnung' },
];

export function MailWorkflowsTab() {
  const can = useCan();
  const funktion = useFunktion();
  const [e, setE] = useState<Einstellungen | null>(null);
  // Zahlen als Text bearbeiten, damit ein leeres Feld beim Tippen möglich ist
  const [schwelle, setSchwelle] = useState('');
  const [warnMb, setWarnMb] = useState('');
  const [tage, setTage] = useState('');
  const [speicher, setSpeicher] = useState<Speicher | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // nur eine hier geänderte Uhrzeit schreibt den Plan des Jobs
  const [uhrzeitNeu, setUhrzeitNeu] = useState(false);
  const sperre = useSperre('MAILWORKFLOW', '1', true, { bezeichnung: 'Mail-Workflows Euroflex' });
  const ro = !sperre.eigen;

  useEffect(() => {
    api.get<Einstellungen>(`${T}/workflow-einstellungen`).then((x) => {
      setE(x); setSchwelle(String(x.eingang.schwelle)); setWarnMb(String(x.eingang.speicherWarnungMb)); setTage(String(x.eingang.aufbewahrenTage ?? 90));
    }).catch((x) => setError((x as Error).message));
  }, []);
  const speicherLaden = () => api.get<Speicher>(`${T}/eingang/speicher`).then(setSpeicher).catch(() => setSpeicher(null));
  useEffect(() => { if (can('transport.eingang:display')) speicherLaden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!e) return error ? <MessageStrip design="Negative">{error}</MessageStrip> : null;

  const ein = <K extends keyof Eingang>(k: K) => (v: Eingang[K]) => setE({ ...e, eingang: { ...e.eingang, [k]: v } });
  const art = (a: Art, x: Partial<ArtEinstellung>) => setE({ ...e, versand: { ...e.versand, [a]: { ...e.versand[a], ...x } } });
  const zahl = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
  const schwelleOk = zahl(schwelle) >= 1 && zahl(schwelle) <= 100;
  const warnOk = zahl(warnMb) >= 10 && zahl(warnMb) <= 100_000;
  const dauerhaft = e.eingang.aufbewahrenDauerhaft ?? true;
  const tageOk = dauerhaft || (zahl(tage) >= 0 && zahl(tage) <= 3650);
  const paperlessLoeschen = e.eingang.paperlessLoeschen ?? false;
  const automatischSenden = funktion('transport.versand.automatisch');
  const absenderFunktion = funktion('transport.versand.rechnung');
  const postfaecher = e.eingang.postfaecher ?? [];
  const setPostfaecher = (l: Postfach[]) => setE({ ...e, eingang: { ...e.eingang, postfaecher: l } });
  const postfachOk = (p: Postfach) => EMAIL_RE.test(p.adresse.trim());
  const postfaecherOk = postfaecher.every((p) => postfachOk(p) && absenderOk(p.nurAbsender))
    && new Set(postfaecher.map((p) => p.adresse.trim().toLowerCase())).size === postfaecher.length;
  const firmierungen = e.eingang.fruehereFirmierungen ?? [];
  const setFirmierungen = (l: Firmierung[]) => setE({ ...e, eingang: { ...e.eingang, fruehereFirmierungen: l } });
  const firmierungenOk = firmierungen.every((f) => f.name.trim() || f.ustid.trim());
  const datev: Datev = e.datev ?? { an: '', absender: '', modus: 'entwurf' };
  const setDatev = (x: Partial<Datev>) => setE({ ...e, datev: { ...datev, ...x } });
  const datevOk = (s: string) => !s.trim() || EMAIL_RE.test(s.trim());
  const erinnerung: Erinnerung = e.erinnerung ?? { laden: true, entladen: true, modus: 'entwurf', absender: '' };
  const setErinnerung = (x: Partial<Erinnerung>) => setE({ ...e, erinnerung: { ...erinnerung, ...x } });
  const plan = e.erinnerungPlan;
  const versandOk = datevOk(erinnerung.absender) && datevOk(datev.an) && datevOk(datev.absender) && ARTEN.every(({ art: a }) => (!e.versand[a].absender?.trim() || EMAIL_RE.test(e.versand[a].absender.trim())) && adressenOk(e.versand[a].bcc ?? ''));

  async function speichern() {
    if (!e || !schwelleOk || !warnOk || !tageOk || !postfaecherOk || !firmierungenOk || !versandOk) return;
    setBusy(true); setError(null);
    try {
      const body: Einstellungen = { ...e, eingang: { ...e.eingang, schwelle: zahl(schwelle), speicherWarnungMb: zahl(warnMb), aufbewahrenTage: Number.isFinite(zahl(tage)) ? zahl(tage) : 90, aufbewahrenDauerhaft: dauerhaft, paperlessLoeschen } };
      const { erinnerungPlan, portalAdresse: _p, ...rest } = body;
      await api.put(`${T}/workflow-einstellungen`, { ...rest, ...(uhrzeitNeu && erinnerungPlan?.uhrzeit ? { erinnerungUhrzeit: erinnerungPlan.uhrzeit } : {}) });
      setUhrzeitNeu(false);
      setE(body);
      toast('Einstellungen der Mail-Workflows gesichert');
      // „In Paperless abgelegte Dateien im Portal löschen“ sofort auf den Bestand anwenden (sonst erst mit der nächsten E-Mail)
      if (paperlessLoeschen && can('transport.eingang:edit')) {
        try {
          const r = await api.post<AufraeumErgebnis>(`${T}/eingang/speicher/aufraeumen`);
          setSpeicher(r.speicher);
          if (r.geloescht || r.offen) toast(r.text, 8000);
        } catch (x) { setError(`Gesichert – das Aufräumen ist aber gescheitert: ${(x as Error).message}`); if (can('transport.eingang:display')) speicherLaden(); }
      } else if (can('transport.eingang:display')) speicherLaden();
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <>
      <SperrHinweis s={sperre} />
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '1rem' }}>{error}</MessageStrip>}

      <Section title="Eingang (Posteingang)">
        <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
          n8n holt die E-Mails aus dem Outlook-365-Postfach. Das Portal liest die Anhänge (OCR), ordnet sie einem Auftrag zu und legt sie ab
          oder stellt sie in die Prüfliste der App „Posteingang“.
        </Text>
        <FormGrid>
          <FieldBox label="Ablageziel">
            <Select disabled={ro} onChange={(x) => ein('ablageziel')(((x.detail.selectedOption as HTMLElement).dataset.k ?? 'lokal') as Eingang['ablageziel'])}>
              <Option data-k="lokal" selected={e.eingang.ablageziel === 'lokal'}>Lokal – Ablageordner des PCs (Unterordner „Eingang“)</Option>
              <Option data-k="paperless" selected={e.eingang.ablageziel === 'paperless'}>Paperless</Option>
            </Select>
          </FieldBox>
          <FieldBox label="Schwelle für einen sicheren Vorschlag (1–100)" required>
            <Input type="Number" value={schwelle} readonly={ro} valueState={schwelleOk ? 'None' : 'Negative'} data-kein-autofill
                   onInput={(x) => setSchwelle(x.target.value)} style={{ width: '8rem' }} />
          </FieldBox>
          <FieldBox label="Outlook-Ordner nach Zuordnung (nicht mehr verwendet – E-Mails bleiben im Ordner, nur „gelesen“)" required>
            <Input value={e.eingang.ordnerZugeordnet} readonly={ro} data-kein-autofill style={{ width: '100%' }}
                   valueState={e.eingang.ordnerZugeordnet.trim() ? 'None' : 'Negative'} onInput={(x) => ein('ordnerZugeordnet')(x.target.value)} />
          </FieldBox>
          <FieldBox label="Outlook-Ordner zum Prüfen (nicht mehr verwendet)" required>
            <Input value={e.eingang.ordnerPruefen} readonly={ro} data-kein-autofill style={{ width: '100%' }}
                   valueState={e.eingang.ordnerPruefen.trim() ? 'None' : 'Negative'} onInput={(x) => ein('ordnerPruefen')(x.target.value)} />
          </FieldBox>
          <FieldBox label="Verarbeitung">
            <CheckBox text="E-Mail selbst zusätzlich als PDF ablegen" checked={e.eingang.mailAlsPdf} readonly={ro} onChange={(x) => ein('mailAlsPdf')(x.target.checked)} />
            <CheckBox text="Texterkennung (OCR) für Anhänge" checked={e.eingang.ocr} readonly={ro} onChange={(x) => ein('ocr')(x.target.checked)} />
          </FieldBox>
          <FieldBox label="Eingangspostfächer">
            <FlexBox direction="Column" style={{ gap: '0.5rem', width: '100%' }}>
              {postfaecher.map((p, i) => (
                <FlexBox key={i} alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem' }}>
                  <Input style={{ flex: '2 1 14rem' }} type="Email" value={p.adresse} readonly={ro} placeholder="info@firma.de" accessibleName={`Eingangspostfach ${i + 1}`}
                         valueState={postfachOk(p) ? 'None' : 'Negative'} data-kein-autofill
                         onInput={(x) => setPostfaecher(postfaecher.map((q, j) => (j === i ? { ...q, adresse: x.target.value } : q)))} />
                  <Input style={{ flex: '1 1 9rem' }} value={p.bezeichnung} readonly={ro} placeholder="Bezeichnung, z. B. Buchhaltung" maxlength={60}
                         accessibleName={`Bezeichnung Postfach ${i + 1}`} data-kein-autofill
                         onInput={(x) => setPostfaecher(postfaecher.map((q, j) => (j === i ? { ...q, bezeichnung: x.target.value } : q)))} />
                  {!ro && <Button design="Transparent" icon="delete" tooltip="Postfach entfernen" accessibleName={`Postfach ${i + 1} entfernen`}
                                  onClick={() => setPostfaecher(postfaecher.filter((_, j) => j !== i))} />}
                  <Label style={{ flex: '1 1 100%' }}>Nur diese Absender anzeigen (leer = alle)</Label>
                  <Input style={{ flex: '1 1 100%' }} value={(p.nurAbsender ?? []).join(', ')} readonly={ro} placeholder="z. B. kunde.de, info@holz.de"
                         accessibleName={`Nur diese Absender anzeigen, Postfach ${i + 1}`} valueState={absenderOk(p.nurAbsender) ? 'None' : 'Negative'} data-kein-autofill
                         onInput={(x) => setPostfaecher(postfaecher.map((q, j) => (j === i ? { ...q, nurAbsender: [x.target.value] } : q)))} />
                </FlexBox>
              ))}
              {!ro && <div><Button icon="add" onClick={() => setPostfaecher([...postfaecher, { adresse: '', bezeichnung: '', nurAbsender: [] }])}>Postfach hinzufügen</Button></div>}
              <Text className="portal-muted" style={{ fontSize: 'var(--sapFontSmallSize)' }}>
                Z. B. info@… und buchhaltung@… – im Posteingang steht bei jeder E-Mail, in welchem Postfach sie ankam, und es lässt sich danach filtern.{' '}
                <b>Nur diese Absender anzeigen:</b> „Zu prüfen“ zeigt von diesem Postfach dann nur E-Mails dieser Domains oder Adressen. Alle anderen
                bleiben erhalten und lassen sich im Posteingang mit einem Klick einblenden.{' '}
                Abgerufen werden die Postfächer, die im n8n-Workflow „Euroflex Maileingang“ unter POSTFAECHER stehen.
              </Text>
            </FlexBox>
          </FieldBox>
          <FieldBox label="Eingangsrechnungen">
            <FlexBox direction="Column" style={{ gap: '0.25rem', width: '100%' }}>
              <CheckBox text="PDF aufteilen: Rechnung und Ablieferbelege trennen, eigenen Transportauftrag entfernen" checked={e.eingang.rechnungAufteilen ?? true} readonly={ro}
                        onChange={(x) => ein('rechnungAufteilen')(x.target.checked)} />
              <CheckBox text="Rechnungsempfänger prüfen (Firmendaten aus Stammdaten → Firma)" checked={e.eingang.firmierungPruefen ?? true} readonly={ro}
                        onChange={(x) => ein('firmierungPruefen')(x.target.checked)} />
              <Text className="portal-muted" style={{ fontSize: 'var(--sapFontSmallSize)' }}>
                Beides braucht die Texterkennung. Aufgeteilt wird ohne Rückfrage nur, wenn jede Seite eindeutig ist – sonst steht im Posteingang
                „Aufteilen…“ mit Vorschlag. Das Original bleibt unverändert im Portal, solange einer seiner Teile dort liegt; E-Rechnungen (ZUGFeRD/XRechnung) werden nie zerlegt.
              </Text>
            </FlexBox>
          </FieldBox>
          <FieldBox label="Rechnung an frühere Firmierung">
            <FlexBox direction="Column" style={{ gap: '0.5rem', width: '100%' }}>
              <Select disabled={ro || !(e.eingang.firmierungPruefen ?? true)} accessibleName="Rechnung an frühere Firmierung" style={{ maxWidth: '34rem' }}
                      onChange={(x) => ein('firmierungAktion')((x.detail.selectedOption as HTMLElement).dataset.k as 'markieren' | 'entwurf')}>
                <Option data-k="markieren" selected={(e.eingang.firmierungAktion ?? 'markieren') === 'markieren'}>Nur markieren – Reklamation bei Bedarf von Hand anlegen</Option>
                <Option data-k="entwurf" selected={e.eingang.firmierungAktion === 'entwurf'}>Markieren und Reklamation sofort als Entwurf vorbereiten</Option>
              </Select>
              {firmierungen.map((f, i) => (
                <FlexBox key={i} alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem' }}>
                  <Input style={{ flex: '2 1 14rem' }} value={f.name} readonly={ro} placeholder="Frühere Firmierung" maxlength={200} accessibleName={`Frühere Firmierung ${i + 1}`}
                         valueState={f.name.trim() || f.ustid.trim() ? 'None' : 'Negative'} data-kein-autofill
                         onInput={(x) => setFirmierungen(firmierungen.map((q, j) => (j === i ? { ...q, name: x.target.value } : q)))} />
                  <Input style={{ flex: '1 1 9rem' }} value={f.ustid} readonly={ro} placeholder="USt-IdNr. (optional)" maxlength={30}
                         accessibleName={`USt-IdNr. der früheren Firmierung ${i + 1}`} data-kein-autofill
                         onInput={(x) => setFirmierungen(firmierungen.map((q, j) => (j === i ? { ...q, ustid: x.target.value } : q)))} />
                  {!ro && <Button design="Transparent" icon="delete" tooltip="Firmierung entfernen" accessibleName={`Frühere Firmierung ${i + 1} entfernen`}
                                  onClick={() => setFirmierungen(firmierungen.filter((_, j) => j !== i))} />}
                </FlexBox>
              ))}
              {!ro && <div><Button icon="add" onClick={() => setFirmierungen([...firmierungen, { name: '', ustid: '' }])}>Frühere Firmierung hinzufügen</Button></div>}
              <Text className="portal-muted" style={{ fontSize: 'var(--sapFontSmallSize)' }}>
                Der Entwurf geht an den Absender der E-Mail, liegt im Ordner „Entwürfe“ des Eingangspostfachs und enthält die aktuellen
                Firmendaten und die beanstandete Rechnung. Gesendet wird immer von Hand. Im Posteingang gibt es dafür zusätzlich „Reklamation als Entwurf“.
              </Text>
            </FlexBox>
          </FieldBox>
          <FieldBox label="Speicherwarnung ab (MB)" required>
            <Input type="Number" value={warnMb} readonly={ro} valueState={warnOk ? 'None' : 'Negative'} data-kein-autofill
                   onInput={(x) => setWarnMb(x.target.value)} style={{ width: '8rem' }} />
          </FieldBox>
          <FieldBox label="Zugeordnete Dateien aufbewahren">
            <FlexBox direction="Column" style={{ gap: '0.25rem' }}>
              <CheckBox text="Dauerhaft – jederzeit wieder herunterladbar" checked={dauerhaft} readonly={ro}
                        onChange={(x) => ein('aufbewahrenDauerhaft')(x.target.checked)} />
              {!dauerhaft && (
                <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}>
                  <Input type="Number" value={tage} readonly={ro} valueState={tageOk ? 'None' : 'Negative'} data-kein-autofill
                         onInput={(x) => setTage(x.target.value)} style={{ width: '8rem' }} accessibleName="Aufbewahren (Tage)"
                         title="So lange behält das Portal zugeordnete Dateien (übernommen, in Paperless, Dublette) – 0 = sofort löschen" />
                  <Text>Tage, danach löschen</Text>
                </FlexBox>
              )}
              <CheckBox text="In Paperless abgelegte Dateien im Portal löschen" checked={paperlessLoeschen} readonly={ro}
                        onChange={(x) => ein('paperlessLoeschen')(x.target.checked)} />
              <Text className="portal-muted portal-small">
                Gelöscht wird erst, wenn Paperless das Dokument bestätigt. Vorschau und Herunterladen holen die Datei danach aus Paperless.
                Das Original eines aufgeteilten PDFs wird mitgelöscht, sobald keiner seiner Teile mehr im Portal liegt. Was nicht in
                Paperless liegt (mit Ablageziel „Lokal“ in den Ordner des PCs geschriebene Dateien, Dubletten), bleibt nach der Regel darüber.
              </Text>
            </FlexBox>
          </FieldBox>
        </FormGrid>
        <MessageStrip hideCloseButton design="Information" style={{ marginTop: '0.75rem' }}>
          Es wird nie automatisch abgelegt: Ab der Schwelle steht der Auftrag als grüner Vorschlag im Posteingang, darunter als Vorschlag
          mit Hinweis – jede Ablage bestätigt jemand mit „Ablage bestätigen“.
        </MessageStrip>
        {speicher && (
          <div style={{ marginTop: '0.75rem' }}>
            {speicher.warnung ? (
              <MessageStrip hideCloseButton design="Critical">
                {mb(speicher.bytes)} MB in {speicher.dateien} Datei(en) warten auf Übernahme – mehr als die Warnschwelle von {speicher.warnungMb} MB.
                Die Dateien werden übernommen, sobald jemand den Auftrag mit verbundenem Ablageordner öffnet; sie werden nie automatisch gelöscht.
              </MessageStrip>
            ) : (
              <Text className="portal-muted">
                Belegter Speicher: {mb(speicher.bytes)} MB in {speicher.dateien} Datei(en) warten auf Übernahme (Warnung ab {speicher.warnungMb} MB).
              </Text>
            )}
            {!!speicher.aufbewahrtDateien && (
              <Text className="portal-muted" style={{ display: 'block' }}>
                Zugeordnet und aufbewahrt (Herunterladen, „Erneut ablegen“): {mb(speicher.aufbewahrtBytes ?? 0)} MB in {speicher.aufbewahrtDateien} Datei(en)
                {speicher.aufbewahrenDauerhaft === false ? ` – werden nach ${speicher.aufbewahrenTage ?? 90} Tagen gelöscht.` : ' – dauerhaft.'}
              </Text>
            )}
            {!!speicher.originalDateien && (
              <Text className="portal-muted" style={{ display: 'block' }}>
                Originale aufgeteilter PDFs: {mb(speicher.originalBytes ?? 0)} MB in {speicher.originalDateien} Datei(en) – bleiben, solange einer ihrer Teile im Portal liegt.
              </Text>
            )}
            {!!speicher.paperlessDateien && (
              <Text className="portal-muted" style={{ display: 'block' }}>
                Davon liegen auch in Paperless: {mb(speicher.paperlessBytes ?? 0)} MB in {speicher.paperlessDateien} Datei(en)
                {speicher.paperlessLoeschen
                  ? ' – von Paperless noch nicht bestätigt (Papierkorb, gelöscht oder nicht erreichbar), deshalb weiter im Portal.'
                  : ' – mit „In Paperless abgelegte Dateien im Portal löschen“ werden sie hier gelöscht.'}
              </Text>
            )}
          </div>
        )}
      </Section>

      <Section title="Versand">
        <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
          Je Dokumentart: Vorauswahl im Dialog „Versenden…“, ob die E-Mail als Entwurf in Outlook landet oder direkt gesendet wird, und aus welchem
          Postfach sie hinausgeht. Absender und BCC gelten für jede E-Mail dieser Art – im Dialog „E-Mail mit Anhängen…“ (passende Vorlage), bei
          „Versenden…“ und in der E-Mail-Datei. Leer = Postfach des Benutzers bzw. kein BCC. Arten mit verschiedenem Absender gehen nie in
          einer E-Mail zusammen; eine Rechnung mit Absender oder BCC immer als eigene E-Mail, ohne weitere Dokumente.
        </Text>
        <div style={{ overflowX: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(8rem, max-content) max-content minmax(10rem, 13rem) minmax(13rem, 1fr) minmax(13rem, 1fr)', gap: '0.5rem 1.25rem', alignItems: 'center', minWidth: '52rem' }}>
            <Label>Dokumentart</Label><Label>Vorausgewählt</Label><Label>Modus</Label><Label>Absender-Postfach</Label><Label>BCC</Label>
            {ARTEN.map(({ art: a, text }) => {
              const v = e.versand[a];
              return [
                <Text key={`${a}t`}><b>{a}</b> {text}</Text>,
                <CheckBox key={`${a}v`} checked={v.vorauswahl} readonly={ro} accessibleName={`${text} vorausgewählt`}
                          onChange={(x) => art(a, { vorauswahl: x.target.checked })} />,
                <Select key={`${a}m`} disabled={ro} accessibleName={`Modus ${text}`}
                        onChange={(x) => art(a, { modus: ((x.detail.selectedOption as HTMLElement).dataset.k ?? 'entwurf') as ArtEinstellung['modus'] })}>
                  <Option data-k="entwurf" selected={v.modus === 'entwurf'}>Entwurf in Outlook</Option>
                  <Option data-k="senden" selected={v.modus === 'senden'}>Senden</Option>
                </Select>,
                <Input key={`${a}a`} style={{ width: '100%' }} type="Email" value={v.absender ?? ''} readonly={ro} data-kein-autofill
                       placeholder={a === 'R' ? 'buchhaltung@firma.de' : 'Postfach des Benutzers'} accessibleName={`Absender-Postfach ${text}`}
                       valueState={!v.absender?.trim() || EMAIL_RE.test(v.absender.trim()) ? 'None' : 'Negative'}
                       onInput={(x) => art(a, { absender: x.target.value })} />,
                a === 'R'
                  ? <Input key={`${a}b`} style={{ width: '100%' }} value={v.bcc ?? ''} readonly={ro} data-kein-autofill placeholder="…@uploadmail.datev.de"
                           accessibleName="BCC Rechnung – erhält jede Rechnung (z. B. DATEV-Upload)" valueState={adressenOk(v.bcc ?? '') ? 'None' : 'Negative'}
                           onInput={(x) => art(a, { bcc: x.target.value })} />
                  : <Text key={`${a}b`} className="portal-muted">–</Text>,
              ];
            })}
          </div>
        </div>
        <Title level="H6" style={{ marginTop: '1.25rem' }}>Eingangsrechnungen an DATEV</Title>
        <Text className="portal-muted" style={{ display: 'block', margin: '0.25rem 0 0.75rem' }}>
          Wählst du im Dialog „Versenden…“ unter „Weitere Auftragsdateien“ die Rechnung des Unternehmers, geht sie als eigene E-Mail an diese Adresse.
          Hast du bei DATEV für Eingangs- und Ausgangsrechnungen verschiedene Upload-Adressen, gehört hier die für Eingangsrechnungen hinein. Lässt DATEV
          nur bestimmte Absender zu, muss das Absender-Postfach dabei sein. Ohne Adresse wird DATEV im Dialog nicht angeboten.
        </Text>
        <FormGrid>
          <FieldBox label="DATEV-Upload-Adresse">
            <Input style={{ width: '100%' }} type="Email" value={datev.an} readonly={ro} data-kein-autofill placeholder="…@uploadmail.datev.de"
                   accessibleName="DATEV-Upload-Adresse für Eingangsrechnungen" valueState={datevOk(datev.an) ? 'None' : 'Negative'} onInput={(x) => setDatev({ an: x.target.value })} />
          </FieldBox>
          <FieldBox label="Modus">
            <Select disabled={ro} accessibleName="Modus Eingangsrechnungen an DATEV"
                    onChange={(x) => setDatev({ modus: ((x.detail.selectedOption as HTMLElement).dataset.k ?? 'entwurf') as Datev['modus'] })}>
              <Option data-k="entwurf" selected={datev.modus === 'entwurf'}>Entwurf in Outlook</Option>
              <Option data-k="senden" selected={datev.modus === 'senden'}>Senden</Option>
            </Select>
          </FieldBox>
          <FieldBox label="Absender-Postfach">
            <Input style={{ width: '100%' }} type="Email" value={datev.absender} readonly={ro} data-kein-autofill placeholder="wie bei Rechnungen"
                   accessibleName="Absender-Postfach Eingangsrechnungen an DATEV" valueState={datevOk(datev.absender) ? 'None' : 'Negative'} onInput={(x) => setDatev({ absender: x.target.value })} />
          </FieldBox>
        </FormGrid>
        <MessageStrip hideCloseButton design={automatischSenden ? 'Information' : 'Critical'} style={{ marginTop: '0.75rem' }}>
          „Senden“ greift nur, wenn die Funktion „Automatisch senden“ an ist (und der Benutzer das Recht dazu hat).
          {!automatischSenden && ' Die Funktion ist zurzeit aus (Administration → Funktionen) – alle E-Mails werden als Entwurf in Outlook abgelegt.'}
        </MessageStrip>
        <MessageStrip hideCloseButton design={absenderFunktion ? 'Information' : 'Critical'} style={{ marginTop: '0.5rem' }}>
          {absenderFunktion
            ? 'Jedes Absender-Postfach muss in Microsoft 365 für die n8n-App freigegeben sein (wie die Postfächer der Benutzer). BCC (z. B. DATEV-Upload) erhält jede Rechnung.'
            : 'Die Funktion „Versand: Absender je Dokumentart und BCC“ ist aus (Administration → Funktionen) – alle E-Mails gehen aus dem Postfach des Benutzers und ohne BCC hinaus.'}
        </MessageStrip>
      </Section>

      {funktion('transport.erinnerung') && (
        <Section title="Erinnerung an Frachtführer">
          <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
            Jeder Frachtführer, der heute lädt oder entlädt, bekommt eine E-Mail mit der Bitte um ein kurzes Update – eine für alle seine Fahrten.
            Wer schon „in Ordnung“ ist, wird nicht mehr gefragt. Den Text änderst du unter E-Mail-Texte.
          </Text>
          <FormGrid>
            <FieldBox label="Erinnern">
              <FlexBox wrap="Wrap" style={{ gap: '0 1rem' }}>
                <CheckBox text="am Ladetag" checked={erinnerung.laden} readonly={ro} onChange={(x) => setErinnerung({ laden: x.target.checked })} />
                <CheckBox text="am Entladetag" checked={erinnerung.entladen} readonly={ro} onChange={(x) => setErinnerung({ entladen: x.target.checked })} />
              </FlexBox>
            </FieldBox>
            <FieldBox label="Uhrzeit">
              {plan?.uhrzeit
                ? <TimePicker formatPattern="HH:mm" value={plan.uhrzeit} readonly={ro} accessibleName="Uhrzeit der Erinnerung" style={{ width: '8rem' }}
                              onChange={(x) => { if (x.detail.value && x.detail.valid) { setUhrzeitNeu(true); setE({ ...e, erinnerungPlan: { ...plan, uhrzeit: x.detail.value } }); } }} />
                : <Text>laut Plan unter Administration → System → Jobs</Text>}
            </FieldBox>
            <FieldBox label="Modus">
              <Select disabled={ro} accessibleName="Modus Erinnerung an Frachtführer"
                      onChange={(x) => setErinnerung({ modus: ((x.detail.selectedOption as HTMLElement).dataset.k ?? 'entwurf') as Erinnerung['modus'] })}>
                <Option data-k="entwurf" selected={erinnerung.modus === 'entwurf'}>Entwurf in Outlook</Option>
                <Option data-k="senden" selected={erinnerung.modus === 'senden'}>Senden</Option>
              </Select>
            </FieldBox>
            <FieldBox label="Absender-Postfach">
              <Input style={{ width: '100%' }} type="Email" value={erinnerung.absender} readonly={ro} data-kein-autofill placeholder="dispo@firma.de"
                     accessibleName="Absender-Postfach Erinnerung an Frachtführer" valueState={datevOk(erinnerung.absender) ? 'None' : 'Negative'} onInput={(x) => setErinnerung({ absender: x.target.value })} />
            </FieldBox>
          </FormGrid>
          <MessageStrip hideCloseButton design={erinnerung.absender.trim() && plan?.eingeplant !== false ? 'Information' : 'Critical'} style={{ marginTop: '0.75rem' }}>
            {!erinnerung.absender.trim() ? 'Noch nicht aktiv: Trage ein Absender-Postfach ein, dann geht die erste Erinnerung zur nächsten eingestellten Uhrzeit hinaus. '
              : plan?.eingeplant === false ? 'Der Job „Frachtführer an Update erinnern“ ist ausgeplant (Administration → System → Jobs). ' : ''}
            {funktion('transport.erinnerung.antwort')
              ? `Die E-Mail enthält ${e.portalAdresse === false ? 'ein Antwortformular. Der persönliche Link fehlt noch, weil unter Administration → Einstellungen keine Portal-Adresse steht' : 'einen persönlichen Link zur Antwortseite und ein Antwortformular'}. Ausgefüllte Formulare liest das Portal, wenn n8n dieses Postfach für den Posteingang abruft. `
              : 'Antworten landen in diesem Postfach. '}„Senden“ greift nur, wenn die Funktion „Automatisch senden“ an ist{automatischSenden ? '.' : ' – sie ist zurzeit aus, es entstehen Entwürfe.'}
          </MessageStrip>
        </Section>
      )}

      <FussLeiste endContent={<Button design="Emphasized" icon="save" disabled={ro || busy || !schwelleOk || !warnOk || !tageOk
        || !e.eingang.ordnerZugeordnet.trim() || !e.eingang.ordnerPruefen.trim() || !postfaecherOk || !firmierungenOk || !versandOk} onClick={speichern}>Sichern</Button>} />
    </>
  );
}
