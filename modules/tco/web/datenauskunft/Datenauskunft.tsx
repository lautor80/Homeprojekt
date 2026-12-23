import { useEffect, useState } from 'react';
import { BusyIndicator, Button, CheckBox, Input, Label, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem, Tab, TabContainer, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Filters, HeaderKpi } from '@core/components/Filters';
import { PdfDialog, download } from '@core/components/PdfDialog';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { TCO } from '../util';
import { anzeige, datText } from '../../server/datenauskunft/anzeige';
import type { SchrittStatus, Zeile } from '../../server/datenauskunft/bereinigen';
import type { Abschnitt, Auskunft, Texte } from '../../server/datenauskunft/regeln';
import './datenauskunft.css';

/**
 * Mitglieder → Datenauskunft: Auskunft nach Art. 15 DSGVO zu einem Mitglied (Ansicht, PDF, JSON), Übersicht der Löschfristen
 * ausgetretener Mitglieder mit Bereinigung auf Knopfdruck (Regeln: server/datenauskunft/bereinigen.ts) und Protokoll der erzeugten Auskünfte.
 */
const D = `${TCO}/datenauskunft`;
type Reiter = 'auskunft' | 'fristen' | 'protokoll';
interface Kopf { mitglieder: { adrnr: string; name: string; info: string }[]; frist_jahre: number; darf: { admin: boolean; bankdaten: boolean } }
interface Fristen { heute: string; frist_jahre: number; wartezeit_monate: number; darf: boolean; zeilen: Zeile[]; bereit: { schritt1: number; schritt2: number }; anzahl: { gesamt: number } }
interface Protokoll { id: number; zeit: string; benutzer: string; adrnr: string; name: string; art: string; format: string; bankdaten_klar: boolean; quellen: number; zeilen: number }
const FORMAT_TEXT: Record<string, string> = { ANSICHT: 'Ansicht im Portal', JSON: 'JSON-Datei', PDF: 'PDF' };
const meldung = (e: unknown) => (e as Error).message;

export function Datenauskunft() {
  const [kopf, setKopf] = useState<Kopf | null>(null);
  const [tab, setTab] = useState<Reiter>('auskunft');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<Kopf>(D).then(setKopf).catch((e) => setError(meldung(e))); }, []);
  return (
    <AppPage title="Datenauskunft" subtitle="Auskunft über gespeicherte Daten (Art. 15 DSGVO) und Löschfristen"
             header={<Filters><HeaderKpi label="Aufbewahrung nach Austritt" value={kopf ? `Jahresende + ${kopf.frist_jahre} Jahre` : '–'} /></Filters>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!kopf ? (!error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <TabContainer contentBackgroundDesign="Transparent" onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key as Reiter)}>
          <Tab data-key="auskunft" text="Auskunft" selected={tab === 'auskunft'}>
            {tab === 'auskunft' && <AuskunftTab kopf={kopf} onError={setError} />}
          </Tab>
          <Tab data-key="fristen" text="Löschfristen" selected={tab === 'fristen'}>
            {tab === 'fristen' && <FristenTab onError={setError} />}
          </Tab>
          <Tab data-key="protokoll" text="Protokoll" selected={tab === 'protokoll'}>
            {tab === 'protokoll' && <ProtokollTab onError={setError} />}
          </Tab>
        </TabContainer>
      )}
    </AppPage>
  );
}

function AuskunftTab({ kopf, onError }: { kopf: Kopf; onError: (t: string | null) => void }) {
  const [adrnr, setAdrnr] = useState<string | null>(null);
  const [a, setA] = useState<Auskunft | null>(null);
  const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState<string | null>(null);
  async function erzeugen() {
    if (!adrnr) return;
    setBusy(true); onError(null); setA(null);
    try { setA(await api.get<Auskunft>(`${D}/auskunft/${encodeURIComponent(adrnr)}`)); } catch (e) { onError(meldung(e)); }
    setBusy(false);
  }
  const datei = (endung: string) => `Datenauskunft_${adrnr}.${endung}`;
  return (
    <>
      <div className="portal-da__kopf">
        <div className="portal-da__wahl">
          <Label showColon>Mitglied</Label>
          <AuswahlBox eintraege={kopf.mitglieder.map((m) => ({ key: m.adrnr, text: m.name, zusatz: m.info }))} wert={adrnr ?? ''} max={50}
                      placeholder="Name eingeben" style={{ width: '100%' }} onWaehle={(k) => { setAdrnr(k); setA(null); }} />
        </div>
        <div className="portal-da__knoepfe">
          <Button design="Emphasized" icon="show" disabled={!adrnr || busy} onClick={erzeugen}>Auskunft anzeigen</Button>
          <Button icon="pdf-attachment" disabled={!adrnr} onClick={() => setPdf(`${D}/auskunft/${encodeURIComponent(adrnr!)}/datei.pdf`)}>PDF</Button>
          <Button icon="download" disabled={!adrnr} tooltip="Alle Daten maschinenlesbar als JSON-Datei"
                  onClick={() => download(`${D}/auskunft/${encodeURIComponent(adrnr!)}/datei.json`, datei('json')).catch((e) => onError(meldung(e)))}>JSON</Button>
        </div>
      </div>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Jede erzeugte Auskunft (Ansicht, PDF, JSON) wird protokolliert.{' '}
        {kopf.darf.bankdaten ? 'Bankdaten stehen im Klartext in der Auskunft.' : 'Bankdaten sind maskiert – eine Auskunft mit vollständiger IBAN erzeugt, wer das Recht „Bankdaten im Klartext“ hat.'}
      </MessageStrip>
      {busy && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
      {!a && !busy && <Empty>Mitglied wählen und „Auskunft anzeigen“ – oder direkt als PDF bzw. JSON abrufen.</Empty>}
      {a && <AuskunftAnsicht a={a} />}
      {pdf && <PdfDialog url={pdf} title="Datenauskunft" filename={datei('pdf')} onClose={() => setPdf(null)} />}
    </>
  );
}

/** Auskunft als Abschnitte je Quelle – auch für die Selbstauskunft in „Meine Daten“ */
export function AuskunftAnsicht({ a }: { a: Auskunft }) {
  const mitDaten = a.abschnitte.filter((s) => s.anzahl > 0);
  const ohne = a.abschnitte.filter((s) => s.anzahl === 0);
  const gruppen = mitDaten.map((s) => s.gruppe).filter((g, i, l) => l.indexOf(g) === i);
  return (
    <>
      <Section title={a.person.name} status={<ObjectStatus state="Information">{a.summe.mit_daten} von {a.summe.quellen} Quellen mit Daten · {a.summe.zeilen} Datensätze</ObjectStatus>}>
        <Text className="portal-muted portal-small">
          Adressnummer {a.person.adrnr}{a.person.geburtsdatum ? ` · geboren am ${datText(a.person.geburtsdatum)}` : ''}{a.person.anschrift ? ` · ${a.person.anschrift}` : ''}
          {' · '}Verantwortlicher: {a.verantwortlicher.name}{a.bankdaten_klar ? '' : ' · Bankdaten maskiert'}
        </Text>
      </Section>
      {gruppen.map((g) => (
        <div key={g}>
          <h3 className="portal-da__gruppe">{g}</h3>
          {mitDaten.filter((s) => s.gruppe === g).map((s) => <AbschnittKarte key={s.id} s={s} />)}
        </div>
      ))}
      <Section title="Quellen ohne Daten zu dieser Person" count={ohne.length}>
        <Text className="portal-muted">{ohne.length ? ohne.map((s) => s.titel).join(' · ') : '–'}</Text>
      </Section>
      {a.auf_anfrage.length > 0 && (
        <Section title="Auf Anfrage beim Vorstand">
          <Text>Folgende Angaben gibt der Vorstand nach Sichtung heraus: {a.auf_anfrage.join(' · ')}.</Text>
        </Section>
      )}
      <Section title="In dieser Auskunft nicht enthalten">
        <ul className="portal-da__liste">{a.nicht_enthalten.map((n) => <li key={n}>{n}</li>)}</ul>
      </Section>
    </>
  );
}

function AbschnittKarte({ s }: { s: Abschnitt }) {
  const [alle, setAlle] = useState(false);
  const GRENZE = 50;
  const zeilen = alle ? s.zeilen : s.zeilen.slice(0, GRENZE);
  // nur Spalten zeigen, die in mindestens einer Zeile gefüllt sind
  const felder = s.felder.filter((f) => s.zeilen.some((z) => z[f.spalte] !== null && z[f.spalte] !== undefined));
  const rechts = (art: string) => (art === 'betrag' || art === 'zahl' ? 'portal-da__rechts' : undefined);
  return (
    <Section title={s.titel} count={`${s.anzahl}${s.gekuerzt ? '+' : ''}`} flush>
      <div className="portal-tabrahmen">
        <table className="portal-da__tabelle">
          <thead><tr>{felder.map((f) => <th key={f.spalte} className={rechts(f.art)}>{f.titel}</th>)}</tr></thead>
          <tbody>
            {zeilen.map((z, i) => (
              <tr key={i}>{felder.map((f) => <td key={f.spalte} data-label={f.titel} className={rechts(f.art)}>{anzeige(z[f.spalte], f.art)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      {(s.zeilen.length > GRENZE || s.gekuerzt || s.hinweis) && (
        <div style={{ padding: '0.5rem 0.75rem' }}>
          {s.zeilen.length > GRENZE && <Button design="Transparent" onClick={() => setAlle(!alle)}>{alle ? 'Weniger zeigen' : `Alle ${s.zeilen.length} Zeilen zeigen`}</Button>}
          {s.gekuerzt && <Text className="portal-muted portal-small" style={{ display: 'block' }}>Es gibt mehr Datensätze als hier ausgegeben; die Liste wurde gekürzt.</Text>}
          {s.hinweis && <Text className="portal-muted portal-small" style={{ display: 'block' }}>{s.hinweis}</Text>}
        </div>
      )}
    </Section>
  );
}

const SCHRITT_TEXT: Record<SchrittStatus, string> = { BEREIT: 'möglich', WARTET: 'noch nicht', HINDERNIS: 'gesperrt', ERLEDIGT: 'erledigt' };
const SCHRITT_STATE: Record<SchrittStatus, 'Information' | 'None' | 'Critical' | 'Positive'> = { BEREIT: 'Information', WARTET: 'None', HINDERNIS: 'Critical', ERLEDIGT: 'Positive' };
type Sicht = 'schritt1' | 'schritt2' | 'alle';

function Schritt({ status, zusatz }: { status: SchrittStatus; zusatz: string }) {
  return <><ObjectStatus state={SCHRITT_STATE[status]}>{SCHRITT_TEXT[status]}</ObjectStatus>{zusatz && <Text className="portal-muted portal-small" style={{ display: 'block' }}>{zusatz}</Text>}</>;
}

function FristenTab({ onError }: { onError: (t: string | null) => void }) {
  const [f, setF] = useState<Fristen | null>(null);
  const [sicht, setSicht] = useState<Sicht>('schritt1');
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const [fragen, setFragen] = useState(false);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<Fristen>(`${D}/fristen`).then(setF).catch((e) => onError(meldung(e)));
  useEffect(() => { laden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!f) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  const zeilen = sicht === 'alle' ? f.zeilen : f.zeilen.filter((z) => z[sicht] === 'BEREIT');
  const waehlbar = f.darf && sicht !== 'alle';
  const n = `${wahl.size} ${wahl.size === 1 ? 'Mitglied' : 'Mitglieder'}`;
  const umschalten = (a: string) => setWahl((w) => { const x = new Set(w); if (!x.delete(a)) x.add(a); return x; });
  async function ausfuehren() {
    setFragen(false); setBusy(true); onError(null);
    try {
      toast((await api.post<{ text: string }>(`${D}/bereinigen`, { schritt: sicht === 'schritt2' ? 2 : 1, adrnrs: [...wahl] })).text, 6000);
      setWahl(new Set()); await laden();
    } catch (e) { onError(meldung(e)); }
    setBusy(false);
  }
  return (
    <>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Nach dem Austritt in zwei Schritten: {f.wartezeit_monate ? `${f.wartezeit_monate} Monate nach dem Austritt, wenn` : 'Sobald'} nichts mehr offen ist, entfernst du Kontakt- und Bankdaten; Name und Mitgliedsnummer bleiben für die Rechnungen.
        Nach dem 31.12. des Austrittsjahres + {f.frist_jahre} Jahre anonymisierst du auch diese. Von selbst passiert nichts.
      </MessageStrip>
      <SegmentedButton accessibleName="Ansicht" onSelectionChange={(e) => { setSicht((e.detail.selectedItems[0] as HTMLElement).dataset.s as Sicht); setWahl(new Set()); }}>
        <SegmentedButtonItem data-s="schritt1" selected={sicht === 'schritt1'}>{`Kontaktdaten entfernen (${f.bereit.schritt1})`}</SegmentedButtonItem>
        <SegmentedButtonItem data-s="schritt2" selected={sicht === 'schritt2'}>{`Anonymisieren (${f.bereit.schritt2})`}</SegmentedButtonItem>
        <SegmentedButtonItem data-s="alle" selected={sicht === 'alle'}>{`Alle (${f.anzahl.gesamt})`}</SegmentedButtonItem>
      </SegmentedButton>
      <Section title={sicht === 'schritt1' ? 'Kontakt- und Bankdaten entfernen' : sicht === 'schritt2' ? 'Name und Nummer anonymisieren' : 'Ausgetretene Mitglieder'} count={zeilen.length} flush
               actions={<>
                 {waehlbar && zeilen.length > 0 && <Button design="Transparent" disabled={busy} onClick={() => setWahl(wahl.size ? new Set() : new Set(zeilen.slice(0, 200).map((z) => z.adrnr)))}>{wahl.size ? 'Auswahl aufheben' : 'Alle wählen'}</Button>}
                 {waehlbar && <Button design="Negative" disabled={busy || !wahl.size} onClick={() => setFragen(true)}>{sicht === 'schritt1' ? 'Daten entfernen' : 'Anonymisieren'}{wahl.size ? ` (${wahl.size})` : ''}</Button>}
                 <Button icon="excel-attachment" tooltip="Alle ausgetretenen Mitglieder mit Frist als CSV-Datei (Excel)"
                         onClick={() => download(`${D}/fristen.csv`, `loeschfristen_${f.heute}.csv`).catch((e) => onError(meldung(e)))}>CSV-Export</Button>
               </>}>
        {!zeilen.length ? <Empty>{sicht === 'alle' ? 'Es gibt keine ausgetretenen Mitglieder.' : 'Zurzeit ist hier nichts zu tun. Unter „Alle“ siehst du, was noch im Weg steht.'}</Empty> : (
          <div className="portal-tabrahmen">
            <table className="portal-da__tabelle">
              <thead><tr>{waehlbar && <th aria-label="Auswahl" />}<th>Mitglied</th><th>Austritt</th><th>Kontaktdaten</th><th>Name und Nummer</th><th>Aufbewahren bis</th></tr></thead>
              <tbody>
                {zeilen.map((z) => (
                  <tr key={z.adrnr}>
                    {waehlbar && <td data-label="Auswahl"><CheckBox accessibleName={`${z.name} wählen`} checked={wahl.has(z.adrnr)} disabled={busy} onChange={() => umschalten(z.adrnr)} /></td>}
                    <td data-label="Mitglied"><strong>{z.name}</strong>{z.mitglnrn ? ` · ${z.mitglnrn}` : ''}</td>
                    <td data-label="Austritt">{datText(z.austritt)}</td>
                    <td data-label="Kontaktdaten"><Schritt status={z.schritt1} zusatz={z.schritt1 === 'ERLEDIGT' ? `am ${datText(z.bereinigt_am!)}` : z.schritt1 === 'WARTET' ? `ab ${datText(z.ab1)}` : z.gruende1.join(', ')} /></td>
                    <td data-label="Name und Nummer"><Schritt status={z.schritt2} zusatz={z.schritt2 === 'ERLEDIGT' ? `am ${datText(z.anonymisiert_am!)}` : z.schritt2 === 'WARTET' ? `ab ${datText(z.abgelaufen_ab)}` : z.schritt2 === 'HINDERNIS' ? [...z.gruende2, ...z.gruende1].join(', ') : ''} /></td>
                    <td data-label="Aufbewahren bis">{datText(z.aufbewahren_bis)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <ConfirmDialog open={fragen} danger title={sicht === 'schritt1' ? 'Kontakt- und Bankdaten entfernen' : 'Anonymisieren'} confirmText="Endgültig entfernen" onCancel={() => setFragen(false)} onConfirm={ausfuehren}
                     text={sicht === 'schritt1'
                       ? `${n}: Anschrift, Telefon, E-Mail, Geburtsdatum, Bankverbindung, Mandat, Notizen und Gruppen werden gelöscht, der Portal-Zugang gesperrt. Name, Mitgliedsnummer, Ein- und Austritt bleiben. Das lässt sich nicht rückgängig machen.`
                       : `${n}: Name und Mitgliedsnummer werden im Stammsatz und an den gespeicherten Rechnungen ersetzt. Danach lässt sich im Portal nicht mehr feststellen, wer das war. Das lässt sich nicht rückgängig machen.`} />
    </>
  );
}

function ProtokollTab({ onError }: { onError: (t: string | null) => void }) {
  const [p, setP] = useState<Protokoll[] | null>(null);
  useEffect(() => { api.get<Protokoll[]>(`${D}/protokoll`).then(setP).catch((e) => onError(meldung(e))); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  return (
    <Section title="Erzeugte Auskünfte" count={p.length} flush>
      {!p.length ? <Empty>Bisher wurde keine Auskunft erzeugt.</Empty> : (
        <div className="portal-tabrahmen">
          <table className="portal-da__tabelle">
            <thead><tr><th>Zeitpunkt</th><th>Erzeugt von</th><th>Für</th><th>Art</th><th>Format</th><th>Bankdaten</th><th className="portal-da__rechts">Datensätze</th></tr></thead>
            <tbody>
              {p.map((z) => (
                <tr key={z.id}>
                  <td data-label="Zeitpunkt">{anzeige(z.zeit, 'zeitpunkt')}</td>
                  <td data-label="Erzeugt von">{z.benutzer}</td>
                  <td data-label="Für">{z.name} ({z.adrnr})</td>
                  <td data-label="Art">{z.art === 'SELBST' ? 'Selbstauskunft' : 'Verwaltung'}</td>
                  <td data-label="Format">{FORMAT_TEXT[z.format] ?? z.format}</td>
                  <td data-label="Bankdaten">{z.bankdaten_klar ? 'Klartext' : 'maskiert'}</td>
                  <td data-label="Datensätze" className="portal-da__rechts">{z.zeilen}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

/** Abschnitt „Selbstauskunft“ in Mein Bereich → Meine Daten: die eigenen Daten als PDF oder JSON (nur die eigene Person) */
export function SelbstauskunftAbschnitt() {
  const [pdf, setPdf] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Section title="Selbstauskunft (Art. 15 DSGVO)"
             actions={<>
               <Button icon="pdf-attachment" onClick={() => { setError(null); setPdf(`${D}/meine/datei.pdf`); }}>PDF</Button>
               <Button icon="download" tooltip="Alle Daten maschinenlesbar als JSON-Datei"
                       onClick={() => { setError(null); download(`${D}/meine/datei.json`, 'Datenauskunft.json').catch((e) => setError(meldung(e))); }}>JSON</Button>
             </>}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <Text>
        Hier rufst du ab, welche Daten das Vereinsportal über dich gespeichert hat. Bankdaten sind in dieser Fassung maskiert; eine Auskunft mit
        vollständiger IBAN sowie weitere Angaben (z. B. Dokumente im Archiv) erhältst du auf Anfrage beim Vorstand. Der Abruf wird protokolliert.
      </Text>
      {pdf && <PdfDialog url={pdf} title="Selbstauskunft" filename="Datenauskunft.pdf" onClose={() => setPdf(null)} />}
    </Section>
  );
}

/** Kapitel „Datenauskunft“ der App Einstellungen: Aufbewahrungsfrist und Texte des Deckblatts */
export function DatenauskunftKapitel() {
  interface Cfg extends Texte { frist_jahre: number; wartezeit_monate: number; standard: Texte }
  const [c, setC] = useState<Cfg | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<Cfg>(`${D}/einstellungen/daten`).then(setC).catch((e) => setError(meldung(e))); }, []);
  async function sichern() {
    if (!c) return;
    setError(null);
    try {
      toast((await api.put<{ text: string }>(`${D}/einstellungen/daten`, {
        frist_jahre: Number(c.frist_jahre), wartezeit_monate: Number(c.wartezeit_monate), zwecke: c.zwecke, empfaenger: c.empfaenger, speicherdauer: c.speicherdauer, hinweis: c.hinweis,
      })).text);
    } catch (e) { setError(meldung(e)); }
  }
  const FELDER: [keyof Texte, string][] = [
    ['zwecke', 'Zwecke der Verarbeitung'], ['empfaenger', 'Empfänger'], ['speicherdauer', 'Speicherdauer'], ['hinweis', 'Hinweise'],
  ];
  return (
    <div style={{ maxWidth: '44rem' }}>
      {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
      {!c ? <BusyIndicator active /> : (
        <div className="portal-da__form">
          <MessageStrip design="Information" hideCloseButton>
            Die Texte stehen auf dem Deckblatt jeder Datenauskunft. Die Vorgaben sind allgemein gehalten und ersetzen keine rechtliche Prüfung – bitte an den Verein anpassen.
          </MessageStrip>
          <Label showColon>Aufbewahrung nach dem Austritt: Ende des Austrittsjahres + … Jahre</Label>
          <Input type="Number" value={String(c.frist_jahre)} onInput={(e) => setC({ ...c, frist_jahre: Number(e.target.value) })} />
          <Text className="portal-muted portal-small">Vorgabe 10 Jahre (Buchungsbelege). Erst danach lassen sich Name und Mitgliedsnummer anonymisieren.</Text>
          <Label showColon>Kontakt- und Bankdaten entfernen: frühestens … Monate nach dem Austritt</Label>
          <Input type="Number" value={String(c.wartezeit_monate)} onInput={(e) => setC({ ...c, wartezeit_monate: Number(e.target.value) })} />
          <Text className="portal-muted portal-small">Vorgabe 14 Monate: So lange kann eine Lastschrift noch zurückgegeben werden und das Mandat muss nachweisbar sein.</Text>
          {FELDER.map(([k, titel]) => (
            <div key={k} className="portal-da__form">
              <Label showColon>{titel}</Label>
              <TextArea rows={5} maxlength={3000} value={c[k]} placeholder={c.standard[k]} onInput={(e) => setC({ ...c, [k]: e.target.value })} />
            </div>
          ))}
          <Text className="portal-muted portal-small">Leer = Vorgabetext (wird als Platzhalter angezeigt).</Text>
        </div>
      )}
      <FussLeiste style={{ marginTop: '1rem' }} endContent={<Button design="Emphasized" icon="save" disabled={!c} onClick={sichern}>Sichern</Button>} />
    </div>
  );
}
