import { useEffect, useMemo, useState } from 'react';
import { BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Tab, TabContainer, Text, TextArea } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Filter, Filters } from '@core/components/Filters';
import { PdfDialog, download } from '@core/components/PdfDialog';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import { anlassText, filtern, stufenAusText, stufenText, type Art, type Stufen } from '../../server/jubilaeen/regeln';
import { grussHtml, MOTIVE } from '../../server/jubilaeen/grusskarte';
import './jubilaeen.css';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Mitglieder → Geburtstage und Jubiläen: Jahr wählen (Vorgabe laufendes Jahr), Reiter „Runde Geburtstage“, „Vereinsjubiläen“
 * (nach Eintrittsdatum), „Demnächst“ (alle Geburtstage der nächsten 30 Tage) und „Ehrungen“ (im Jahr festgehaltene Ehrungen,
 * auch sonstige wie die Ehrenmitgliedschaft). Nur aktive Mitglieder, nach Datum; Suche und Filter „noch nicht geehrt“ wirken
 * auch auf CSV und Druckliste. Je Anlass lässt sich die Ehrung festhalten (geehrt am, durch wen, Notiz), ändern und zurücknehmen.
 * Geburtsdaten zeigt der Server nur mit dem Recht „Mitglieder anzeigen“ – ohne es bleiben die Vereinsjubiläen.
 *
 * Reiter „Alle Geburtstage“ (Monat oder ganzes Jahr) und „Glückwünsche“; mit dem Recht „Gratulieren“ je Zeile der Dialog
 * „Gratulieren“ (HTML-E-Mail mit Vereinslogo, Motiv, änderbarem Text, Vorschau, Testmail) und „Allen heute gratulieren“;
 * in der Spalte „Glückwunsch“ je Mitglied „erwünscht“ (abwählen, wenn jemand keinen Geburtstagsglückwunsch möchte).
 * Versandart im Dialog „Gratulieren“: E-Mail (mit Push, wenn eingeschaltet) oder „Nur Push“ mit eigener Überschrift und eigenem Text.
 */
type Liste = 'alle' | 'geburtstage' | 'jubilaeen' | 'demnaechst';
type Reiter = Liste | 'ehrungen' | 'gruesse';
interface GrussKurz { id: number; gesendet_am: string; gesendet_von: string; an: string }
interface Glueckwunsch { id: number; adrnr: string; name: string; art: 'GEBURTSTAG' | 'JUBILAEUM'; zahl: number; an: string; betreff: string; gesendet_am: string; gesendet_von: string }
interface EhrungKurz { id: number; geehrt_am: string; geehrt_von: string; notiz: string }
interface Zeile { adrnr: string; name: string; mitglnrn: string; art: 'GEBURTSTAG' | 'JUBILAEUM'; zahl: number; datum: string; basis: string; tage: number; rund: boolean; ehrung: EhrungKurz | null; gruss: GrussKurz | null; email: string; keinGruss: boolean; push: boolean }
interface Ehrung extends EhrungKurz { adrnr: string; name: string; art: Art; zahl: number | null; jahr: number; anlass: string; text: string; erfasst_von: string }
interface Daten {
  jahr: number; heute: string; stufen: Stufen; tage: number; geburtsdatum: boolean; pflege: boolean; gratulieren: boolean;
  alle: Zeile[]; geburtstage: Zeile[]; jubilaeen: Zeile[]; demnaechst: Zeile[]; ehrungen: Ehrung[]; glueckwuensche: Glueckwunsch[];
}
/** was im Dialog festgehalten wird: ein Anlass aus der Liste, eine vorhandene Ehrung oder eine neue sonstige Ehrung */
interface Ziel { id?: number; adrnr: string; name: string; art: Art; zahl: number | null; anlass: string; geehrt_am?: string; geehrt_von?: string; notiz?: string }

const J = `${TCO}/jubilaeen`;
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const zeitpunkt = (t: string) => `${dat(t)}${t.length > 10 ? ` ${t.slice(11, 16)}` : ''}`;
/** Anlass, zu dem gratuliert wird */
interface GrussZiel { adrnr: string; name: string; art: 'GEBURTSTAG' | 'JUBILAEUM'; zahl: number }
interface GrussVorlage {
  adrnr: string; name: string; art: 'GEBURTSTAG' | 'JUBILAEUM'; zahl: number; datum: string; tage: number; rund: boolean; an: string; betreff: string; text: string;
  gruss: GrussKurz | null; ich: string | null; verein: string; portal: string | null; ehrungMoeglich: boolean; keinGruss: boolean;
  /** kann per Push empfangen; Vorbelegung für „Nur Push“ */
  push: boolean; pushTitel: string; pushText: string;
}

/** Gratulieren: Adresse, Bild, Betreff und Text (vorbelegt, änderbar), Vorschau der E-Mail, Testmail an sich selbst */
function GrussDialog({ ziel, onClose, onDone }: { ziel: GrussZiel; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState<GrussVorlage | null>(null);
  const [f, setF] = useState({ an: '', betreff: '', text: '', motiv: 'sandplatz', ehrung: false, titel: '', pushText: '' });
  const [modus, setModus] = useState<'mail' | 'push'>('mail');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.get<GrussVorlage>(`${J}/gruss${qs({ adrnr: ziel.adrnr, art: ziel.art, zahl: ziel.zahl })}`)
      .then((x) => { setV(x); setF((a) => ({ ...a, an: x.an, betreff: x.betreff, text: x.text, ehrung: x.ehrungMoeglich, titel: x.pushTitel, pushText: x.pushText })); if (!x.an && x.push) setModus('push'); })
      .catch((e) => setError((e as Error).message));
  }, []);
  // Vorschau: dieselbe Funktion wie beim Versand; Bilder relativ zum Portal (ohne Portal-Adresse gehen sie nicht mit)
  const vorschau = useMemo(() => (v ? grussHtml({ art: v.art, zahl: v.zahl, text: f.text, motiv: f.motiv, verein: v.verein, bilder: window.location.origin, portal: v.portal ?? '' }) : ''), [v, f.text, f.motiv]);

  async function senden(test: boolean) {
    setBusy(true); setError(null);
    try {
      const r = modus === 'push'
        ? await api.post<{ text: string }>(`${J}/gruss/push`, { adrnr: ziel.adrnr, art: ziel.art, zahl: ziel.zahl, titel: f.titel, text: f.pushText, ehrung: f.ehrung })
        : await api.post<{ text: string }>(`${J}/gruss`, { adrnr: ziel.adrnr, art: ziel.art, zahl: ziel.zahl, an: f.an, betreff: f.betreff, text: f.text, motiv: f.motiv, test, ehrung: !test && f.ehrung });
      toast(r.text, 6000);
      if (!test) onDone();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const nurPush = modus === 'push';
  const bereit = !!v && !v.keinGruss && (nurPush ? v.push && !!f.titel.trim() : !!f.an.trim() && !!f.betreff.trim() && !!f.text.trim());

  return (
    <Dialog open headerText={`Gratulieren: ${ziel.name}`} onClose={onClose} style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste startContent={nurPush ? undefined : <Button design="Transparent" icon="email" disabled={busy || !v?.ich || !f.text.trim()} tooltip={v?.ich ? `Testmail an ${v.ich}` : 'Zu deinem Benutzer ist keine E-Mail-Adresse hinterlegt'} onClick={() => senden(true)}>Testmail an mich</Button>}
              endContent={<>
                <Button design="Emphasized" icon="paper-plane" disabled={busy || !bereit} onClick={() => senden(false)}>Glückwunsch senden</Button>
                <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
              </>} />}>
      {!v ? (error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <div className="portal-jub__gruss">
          <div className="portal-jub__felder">
            <Text className="portal-muted">{anlassText(v.art, v.zahl)} am {dat(v.datum)} ({wann(v.tage)}){v.rund ? ' · rund' : ''}</Text>
            {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
            {v.keinGruss && <MessageStrip design="Critical" hideCloseButton>{v.name} möchte keinen Geburtstagsglückwunsch – senden geht nicht (Testmail schon). Umstellen in der Liste unter „Glückwunsch“.</MessageStrip>}
            {v.gruss && <MessageStrip design="Information" hideCloseButton>Bereits gratuliert am {zeitpunkt(v.gruss.gesendet_am)} von {v.gruss.gesendet_von} ({v.gruss.an}).</MessageStrip>}
            <SegmentedButton accessibleName="Versandart" onSelectionChange={(e) => setModus(((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.m as 'mail' | 'push') ?? 'mail')}>
              <SegmentedButtonItem data-m="mail" icon="email" selected={!nurPush}>E-Mail{v.push ? ' (mit Push)' : ''}</SegmentedButtonItem>
              <SegmentedButtonItem data-m="push" icon="iphone" selected={nurPush}>Nur Push</SegmentedButtonItem>
            </SegmentedButton>
            {nurPush && !v.push && <MessageStrip design="Critical" hideCloseButton>{v.name} kann keine Push-Nachricht empfangen: kein Portalzugang mit eingeschalteten Benachrichtigungen, oder der Glückwunsch ist dort abgeschaltet.</MessageStrip>}
            {!nurPush && v.push && <Text className="portal-muted portal-small">{v.name} bekommt zusätzlich einen kurzen Glückwunsch als Push-Nachricht aufs Handy.</Text>}
            {nurPush ? <>
              <Label for="gruss-titel" showColon required>Überschrift</Label>
              <Input id="gruss-titel" value={f.titel} maxlength={120} onInput={(e) => setF({ ...f, titel: e.target.value })} />
              <Label for="gruss-pushtext" showColon>Text</Label>
              <TextArea id="gruss-pushtext" rows={3} value={f.pushText} maxlength={300} onInput={(e) => setF({ ...f, pushText: e.target.value })} />
              <Text className="portal-muted portal-small">Auf dem Sperrbildschirm stehen nur wenige Zeilen – kurz halten. Nach dem Antippen öffnet sich das Portal.</Text>
            </> : <>
            {!v.portal && <MessageStrip design="Critical" hideCloseButton>Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – die E-Mail geht ohne Logo und Bild.</MessageStrip>}
            <Label for="gruss-an" showColon required>An</Label>
            <Input id="gruss-an" value={f.an} maxlength={300} placeholder={v.an ? '' : 'keine E-Mail-Adresse hinterlegt'} onInput={(e) => setF({ ...f, an: e.target.value })} />
            <Label showColon>Bild</Label>
            <div className="portal-jub__motive" role="radiogroup" aria-label="Bild">
              {MOTIVE.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={f.motiv === m.id} className={`portal-jub__motiv${f.motiv === m.id ? ' portal-jub__motiv--an' : ''}`} onClick={() => setF({ ...f, motiv: m.id })}>
                  {m.id ? <img src={`${J}/bild/${m.id}.png`} alt="" /> : <span className="portal-jub__ohne">ohne</span>}
                  <span>{m.text}</span>
                </button>
              ))}
            </div>
            <Label for="gruss-betreff" showColon required>Betreff</Label>
            <Input id="gruss-betreff" value={f.betreff} maxlength={200} onInput={(e) => setF({ ...f, betreff: e.target.value })} />
            <Label for="gruss-text" showColon required>Text</Label>
            <TextArea id="gruss-text" rows={12} value={f.text} maxlength={5000} onInput={(e) => setF({ ...f, text: e.target.value })} />
            <Text className="portal-muted portal-small">Vorlage je Anlass unter Administration → Einstellungen → TC Oberthal → E-Mail-Texte (Glückwünsche). Die erste Zeile erscheint groß als Anrede.</Text>
            </>}
            {v.ehrungMoeglich && <CheckBox text={`Zugleich als Ehrung „${anlassText(v.art, v.zahl)}“ festhalten`} checked={f.ehrung} onChange={(e) => setF({ ...f, ehrung: e.target.checked })} />}
          </div>
          <div className="portal-jub__vorschau">
            <Label showColon>Vorschau</Label>
            {nurPush
              ? <div className="portal-jub__push" aria-label="Vorschau der Push-Nachricht"><small>{v.verein}</small><b>{f.titel}</b><span>{f.pushText}</span></div>
              : <iframe title="Vorschau der E-Mail" srcDoc={vorschau} sandbox="" />}
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Allen heute gratulieren: Bild wählen, jeweils die Vorlage – nur wer noch keinen Glückwunsch hat */
function HeuteDialog({ zeilen, onClose, onDone }: { zeilen: Zeile[]; onClose: () => void; onDone: () => void }) {
  const [motiv, setMotiv] = useState('sandplatz');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offen = zeilen.filter((z) => !z.gruss && !z.keinGruss);
  async function los() {
    setBusy(true); setError(null);
    try { toast((await api.post<{ text: string }>(`${J}/gruss/heute`, { motiv })).text, 9000); onDone(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText="Allen heute gratulieren" onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="paper-plane" disabled={busy || !offen.some((z) => z.email || z.push)} onClick={los}>Glückwünsche senden</Button>
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-jub__felder">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <Text>Jeder bekommt den Text seiner Vorlage (passend zum Alter) mit dir als Absender – außer wer keinen Glückwunsch möchte. Wer im Portal Push-Nachrichten eingeschaltet hat, bekommt zusätzlich einen kurzen Glückwunsch aufs Handy, ohne E-Mail-Adresse nur diesen. Für eigene Worte einzeln gratulieren.</Text>
        <ul className="portal-jub__liste">
          {zeilen.map((z) => (
            <li key={z.adrnr}><b>{z.name}</b> ({z.zahl}) – {z.keinGruss ? 'möchte keinen Glückwunsch' : z.gruss ? `schon gratuliert (${z.gruss.gesendet_von})` : z.email ? `${z.email}${z.push ? ' + Push' : ''}` : z.push ? 'keine E-Mail-Adresse – nur Push' : 'keine E-Mail-Adresse, kein Push – bitte persönlich gratulieren'}</li>
          ))}
        </ul>
        <Label showColon>Bild</Label>
        <Select accessibleName="Bild" onChange={(e) => setMotiv((e.detail.selectedOption as HTMLElement).dataset.m ?? '')}>
          {MOTIVE.map((m) => <Option key={m.id} data-m={m.id} selected={m.id === motiv}>{m.text}</Option>)}
        </Select>
      </div>
    </Dialog>
  );
}
const wann = (tage: number) => (tage === 0 ? 'heute' : tage === 1 ? 'morgen' : tage > 0 ? `in ${tage} Tagen` : tage === -1 ? 'gestern' : `vor ${-tage} Tagen`);

function EhrungDialog({ ziel, heute, onClose, onDone }: { ziel: Ziel; heute: string; onClose: () => void; onDone: () => void }) {
  const neuSonst = ziel.art === 'SONSTIGES' && !ziel.id;
  const [f, setF] = useState({ adrnr: ziel.adrnr, anlass: ziel.anlass, geehrt_am: ziel.geehrt_am ?? heute, geehrt_von: ziel.geehrt_von ?? '', notiz: ziel.notiz ?? '' });
  const [mitglieder, setMitglieder] = useState<{ adrnr: string; name: string; mitglnrn: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [zurueck, setZurueck] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (neuSonst) api.get<{ adrnr: string; name: string; mitglnrn: string }[]>(`${J}/mitglieder`).then(setMitglieder).catch((e) => setError((e as Error).message)); }, []);

  async function sichern() {
    setBusy(true); setError(null);
    try {
      const r = ziel.id
        ? await api.put<{ text: string }>(`${J}/ehrungen/${ziel.id}`, { anlass: f.anlass, geehrt_am: f.geehrt_am, geehrt_von: f.geehrt_von, notiz: f.notiz })
        : await api.post<{ text: string }>(`${J}/ehrungen`, { adrnr: f.adrnr, art: ziel.art, zahl: ziel.zahl, anlass: f.anlass, geehrt_am: f.geehrt_am, geehrt_von: f.geehrt_von, notiz: f.notiz });
      toast(r.text, 5000); onDone();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function zuruecknehmen() {
    setZurueck(false);
    if (!ziel.id) return;
    setBusy(true); setError(null);
    try { toast((await api.del<{ text: string }>(`${J}/ehrungen/${ziel.id}`)).text, 5000); onDone(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const bereit = !!f.geehrt_am && (ziel.art !== 'SONSTIGES' || (!!f.adrnr && !!f.anlass.trim()));

  return (
    <>
    <Dialog open headerText={ziel.id ? 'Ehrung ändern' : neuSonst ? 'Sonstige Ehrung festhalten' : 'Ehrung festhalten'} onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste startContent={ziel.id ? <ChangeHistoryButton objectType="EHRUNG" objectKey={String(ziel.id)} /> : undefined} endContent={<>
              <Button design="Emphasized" icon="save" disabled={busy || !bereit} onClick={sichern}>Sichern</Button>
              {ziel.id && <Button design="Transparent" icon="undo" disabled={busy} onClick={() => setZurueck(true)}>Zurücknehmen</Button>}
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-jub__felder">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
        {neuSonst ? (
          <>
            <Label showColon required>Mitglied</Label>
            {!mitglieder ? <BusyIndicator active size="S" /> : (
              <AuswahlBox eintraege={mitglieder.map((m) => ({ key: m.adrnr, text: m.name, zusatz: m.mitglnrn ? `Nr. ${m.mitglnrn}` : m.adrnr }))} wert={f.adrnr} max={50}
                          placeholder="Name eingeben" style={{ width: '100%' }} onWaehle={(k) => setF({ ...f, adrnr: k ?? '' })} />
            )}
          </>
        ) : (
          <Text><b>{ziel.name}</b> · {anlassText(ziel.art, ziel.zahl, ziel.anlass)}</Text>
        )}
        {ziel.art === 'SONSTIGES' && (
          <>
            <Label for="jub-anlass" showColon required>Anlass</Label>
            <Input id="jub-anlass" value={f.anlass} maxlength={120} placeholder="z. B. Ehrenmitgliedschaft, Verdienstnadel" onInput={(e) => setF({ ...f, anlass: e.target.value })} />
          </>
        )}
        <Label showColon required>Geehrt am</Label>
        <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.geehrt_am} onChange={(e) => setF({ ...f, geehrt_am: e.detail.value })} />
        <Label for="jub-von" showColon>Geehrt durch</Label>
        <Input id="jub-von" value={f.geehrt_von} maxlength={120} placeholder={ziel.id ? '' : 'leer = eigener Name'} onInput={(e) => setF({ ...f, geehrt_von: e.target.value })} />
        <Label for="jub-notiz" showColon>Notiz</Label>
        <TextArea id="jub-notiz" rows={3} value={f.notiz} maxlength={1000} placeholder="z. B. Urkunde, Ehrennadel in Silber, Präsent" onInput={(e) => setF({ ...f, notiz: e.target.value })} />
      </div>
    </Dialog>
    <ConfirmDialog open={zurueck} title="Ehrung zurücknehmen" danger confirmText="Zurücknehmen"
                   text={`Die Ehrung „${anlassText(ziel.art, ziel.zahl, ziel.anlass)}“ von ${ziel.name} zurücknehmen? Der Anlass steht danach wieder als offen in der Liste.`}
                   onConfirm={zuruecknehmen} onCancel={() => setZurueck(false)} />
    </>
  );
}

export function Jubilaeen() {
  const [jahr, setJahr] = useState<number | null>(null);
  const [d, setD] = useState<Daten | null>(null);
  const [tab, setTab] = useState<Reiter | null>(null);
  const [suche, setSuche] = useState('');
  const [offen, setOffen] = useState(false);
  const [ungratuliert, setUngratuliert] = useState(false);
  const [monat, setMonat] = useState<number>(new Date().getMonth() + 1);
  const [ziel, setZiel] = useState<Ziel | null>(null);
  const [gruss, setGruss] = useState<GrussZiel | null>(null);
  const [heuteOffen, setHeuteOffen] = useState(false);
  const [wunschBusy, setWunschBusy] = useState<string | null>(null);
  const [pdf, setPdf] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const laden = (j: number | null = jahr) => api.get<Daten>(`${J}${qs({ jahr: j })}`)
    .then((x) => { setD(x); setJahr(x.jahr); setTab((t) => t ?? (x.geburtsdatum ? 'alle' : 'jubilaeen')); })
    .catch((e) => setError((e as Error).message));
  useEffect(() => { laden(null); }, []);

  const jetzt = d ? Number(d.heute.slice(0, 4)) : new Date().getFullYear();
  const jahre = useMemo(() => {
    const l = Array.from({ length: 10 }, (_, i) => jetzt + 3 - i);
    return jahr != null && !l.includes(jahr) ? [...l, jahr].sort((a, b) => b - a) : l;
  }, [jetzt, jahr]);
  const f = { suche, offen };
  const listen: Record<Liste, Zeile[]> = { alle: filtern<Zeile>(d?.alle ?? [], { suche, ungratuliert, monat }), geburtstage: filtern<Zeile>(d?.geburtstage ?? [], f), jubilaeen: filtern<Zeile>(d?.jubilaeen ?? [], f), demnaechst: filtern<Zeile>(d?.demnaechst ?? [], f) };
  const ehrungen = filtern<Ehrung>(d?.ehrungen ?? [], { suche });
  const gruesse = filtern<Glueckwunsch>(d?.glueckwuensche ?? [], { suche });
  const liste: Liste | null = tab && tab !== 'ehrungen' && tab !== 'gruesse' ? tab : null;
  const alleTab = liste === 'alle';
  const auswahl = liste && d ? qs({ jahr: d.jahr, liste, suche: suche.trim(), offen: !alleTab && offen ? 1 : undefined, ungratuliert: alleTab && ungratuliert ? 1 : undefined, monat: alleTab && monat ? monat : undefined }) : '';
  const dateiname = liste && d ? (liste === 'demnaechst' ? `Geburtstage_ab_${d.heute}` : liste === 'alle' ? `Geburtstage_${monat ? `${MONATE[monat - 1]}_` : ''}${d.jahr}` : `${liste === 'jubilaeen' ? 'Vereinsjubilaeen' : 'Runde_Geburtstage'}_${d.jahr}`) : 'Liste';
  // heutige Geburtstage (unabhängig von Jahr und Filter) für „Allen heute gratulieren“
  const heutige = (d?.demnaechst ?? []).filter((z) => z.tage === 0);
  const grussStand = (z: Zeile) => (z.gruss
    ? <ObjectStatus state="Positive" title={`an ${z.gruss.an}`}>gratuliert {dat(z.gruss.gesendet_am)}</ObjectStatus>
    : z.keinGruss
      ? <ObjectStatus state="Information">nicht erwünscht</ObjectStatus>
      : <ObjectStatus state={z.tage === 0 ? 'Critical' : 'None'}>{z.email ? 'offen' : z.push ? 'offen – nur Push' : 'keine E-Mail'}</ObjectStatus>);
  /** je Mitglied: Geburtstagsglückwunsch erwünscht oder nicht – direkt in der Liste */
  async function wunschSetzen(z: Zeile, gratulieren: boolean) {
    setWunschBusy(z.adrnr); setError(null);
    try { toast((await api.put<{ text: string }>(`${J}/wunsch`, { adrnr: z.adrnr, gratulieren })).text); await laden(); }
    catch (e) { setError((e as Error).message); } finally { setWunschBusy(null); }
  }

  const stand = (z: Zeile) => (z.ehrung
    ? <ObjectStatus state="Positive" title={[z.ehrung.geehrt_von, z.ehrung.notiz].filter(Boolean).join(' · ')}>geehrt am {dat(z.ehrung.geehrt_am)}</ObjectStatus>
    : <ObjectStatus state={z.tage < 0 ? 'Critical' : 'None'}>{z.tage < 0 ? 'offen – noch nicht geehrt' : 'offen'}</ObjectStatus>);

  const tabelle = (l: Liste) => {
    const zeilen = listen[l];
    const jub = l === 'jubilaeen';
    if (!d) return null;
    if (!jub && !d.geburtsdatum) {
      return <MessageStrip design="Information" hideCloseButton>Geburtsdaten sehen nur Benutzer mit dem Recht „Mitglieder anzeigen“ (Mitgliederverwaltung). Die Vereinsjubiläen stehen im Reiter daneben.</MessageStrip>;
    }
    if (!zeilen.length) {
      return <Text className="portal-muted" style={{ display: 'block', padding: '0.75rem 0' }}>
        {suche.trim() || (l === 'alle' ? ungratuliert : offen) ? 'Keine Einträge zu dieser Auswahl.' : l === 'demnaechst' ? `In den nächsten ${d.tage} Tagen hat kein aktives Mitglied Geburtstag.` : l === 'alle' ? `${monat ? `${MONATE[monat - 1]} ` : ''}${d.jahr}: kein Geburtstag unter den aktiven Mitgliedern.` : `${d.jahr}: ${jub ? 'kein Vereinsjubiläum' : 'kein runder Geburtstag'} unter den aktiven Mitgliedern.`}
      </Text>;
    }
    return (
      <div className="portal-tabrahmen portal-jub__rahmen">
        <table className="portal-jub__tabelle">
          <thead>
            <tr>
              <th>Datum</th><th>Name</th><th className="portal-jub__breit">Anlass</th><th className="portal-jub__breit">{jub ? 'Eintritt' : 'Geboren'}</th>
              {d.geburtsdatum && <th className="portal-jub__breit">E-Mail</th>}
              {l !== 'alle' && <th>Ehrung</th>}{d.geburtsdatum && <th>Glückwunsch</th>}<th className="portal-jub__aktion" aria-label="Aktionen" />
            </tr>
          </thead>
          <tbody>
            {zeilen.map((z) => (
              <tr key={`${z.adrnr}-${z.zahl}`} className={z.tage === 0 ? 'portal-jub__heute' : undefined}>
                <td className="portal-jub__datum"><b>{dat(z.datum)}</b>{(l === 'demnaechst' || Math.abs(z.tage) <= 30) && <div className="portal-muted portal-small">{wann(z.tage)}</div>}</td>
                <td>
                  <b>{z.name}</b>
                  {z.mitglnrn && <div className="portal-muted portal-small portal-jub__breit">Mitgl.-Nr. {z.mitglnrn}</div>}
                  <div className="portal-small portal-jub__zusatz">{anlassText(z.art, z.zahl)} · {jub ? 'Eintritt' : 'geb.'} {dat(z.basis)}</div>
                </td>
                <td className="portal-jub__breit">{z.rund ? <b>{anlassText(z.art, z.zahl)}</b> : anlassText(z.art, z.zahl)}</td>
                <td className="portal-jub__breit portal-jub__datum">{dat(z.basis)}</td>
                {d.geburtsdatum && <td className="portal-jub__breit portal-small">{z.email || <span className="portal-muted">keine</span>}</td>}
                {l !== 'alle' && <td>{stand(z)}{z.ehrung && (z.ehrung.geehrt_von || z.ehrung.notiz) && <div className="portal-muted portal-small">{[z.ehrung.geehrt_von, z.ehrung.notiz].filter(Boolean).join(' · ')}</div>}</td>}
                {d.geburtsdatum && (
                  <td>
                    {grussStand(z)}{z.gruss && <div className="portal-muted portal-small">{z.gruss.gesendet_von}</div>}
                    {d.gratulieren && z.art === 'GEBURTSTAG' && (
                      <div><CheckBox text="erwünscht" checked={!z.keinGruss} disabled={wunschBusy === z.adrnr}
                                     accessibleName={`Geburtstagsglückwunsch für ${z.name} erwünscht`} title="Abwählen, wenn das Mitglied keinen Geburtstagsglückwunsch möchte"
                                     onChange={(e) => wunschSetzen(z, e.target.checked)} /></div>
                    )}
                  </td>
                )}
                <td className="portal-jub__aktion">
                  {d.gratulieren && !z.keinGruss && (
                    <Button design={z.gruss || !(z.email || z.push) ? 'Transparent' : 'Default'} icon={!z.email && z.push ? 'iphone' : 'email'} tooltip={z.gruss ? 'Erneut gratulieren' : z.push ? 'Glückwunsch per E-Mail oder Push' : 'Glückwunsch per E-Mail'}
                            accessibleName={`${z.name} gratulieren`} onClick={() => setGruss({ adrnr: z.adrnr, name: z.name, art: z.art, zahl: z.zahl })}>{z.gruss ? '' : 'Gratulieren'}</Button>
                  )}
                  {d.pflege && l !== 'alle' && (z.ehrung
                    ? <Button design="Transparent" icon="edit" tooltip="Ehrung ändern oder zurücknehmen" accessibleName={`Ehrung von ${z.name} ändern`}
                              onClick={() => setZiel({ ...z.ehrung!, adrnr: z.adrnr, name: z.name, art: z.art, zahl: z.zahl, anlass: '' })} />
                    : <Button icon="accept" tooltip="Ehrung festhalten: geehrt am, durch wen, Notiz" accessibleName={`Ehrung von ${z.name} festhalten`}
                              onClick={() => setZiel({ adrnr: z.adrnr, name: z.name, art: z.art, zahl: z.zahl, anlass: '' })}>Geehrt</Button>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const ehrungsliste = () => {
    if (!d) return null;
    if (!ehrungen.length) return <Text className="portal-muted" style={{ display: 'block', padding: '0.75rem 0' }}>{suche.trim() ? 'Keine Ehrungen zu dieser Suche.' : `${d.jahr} ist noch keine Ehrung festgehalten.`}</Text>;
    return (
      <div className="portal-tabrahmen portal-jub__rahmen">
        <table className="portal-jub__tabelle">
          <thead><tr><th>Geehrt am</th><th>Name</th><th className="portal-jub__breit">Anlass</th><th className="portal-jub__breit">Geehrt durch</th><th className="portal-jub__breit">Notiz</th><th className="portal-jub__aktion" aria-label="Aktionen" /></tr></thead>
          <tbody>
            {ehrungen.map((e) => (
              <tr key={e.id}>
                <td className="portal-jub__datum"><b>{dat(e.geehrt_am)}</b></td>
                <td><b>{e.name}</b><div className="portal-small portal-jub__zusatz">{[e.text, e.geehrt_von, e.notiz].filter(Boolean).join(' · ')}</div></td>
                <td className="portal-jub__breit">{e.text}</td>
                <td className="portal-jub__breit">{e.geehrt_von}</td>
                <td className="portal-jub__breit">{e.notiz}</td>
                <td className="portal-jub__aktion">
                  {d.pflege && <Button design="Transparent" icon="edit" tooltip="Ehrung ändern oder zurücknehmen" accessibleName={`Ehrung von ${e.name} ändern`} onClick={() => setZiel({ ...e })} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const grussliste = () => {
    if (!d) return null;
    if (!d.geburtsdatum) return <MessageStrip design="Information" hideCloseButton>Glückwünsche sehen nur Benutzer mit dem Recht „Mitglieder anzeigen“.</MessageStrip>;
    if (!gruesse.length) return <Text className="portal-muted" style={{ display: 'block', padding: '0.75rem 0' }}>{suche.trim() ? 'Keine Glückwünsche zu dieser Suche.' : `Zu Anlässen ${d.jahr} ist noch kein Glückwunsch gesendet.`}</Text>;
    return (
      <div className="portal-tabrahmen portal-jub__rahmen">
        <table className="portal-jub__tabelle">
          <thead><tr><th>Gesendet</th><th>Name</th><th className="portal-jub__breit">Anlass</th><th className="portal-jub__breit">An</th><th className="portal-jub__breit">Von</th></tr></thead>
          <tbody>
            {gruesse.map((g) => (
              <tr key={g.id}>
                <td className="portal-jub__datum"><b>{zeitpunkt(g.gesendet_am)}</b></td>
                <td><b>{g.name}</b><div className="portal-muted portal-small">{g.betreff}</div><div className="portal-small portal-jub__zusatz">{anlassText(g.art, g.zahl)} · {g.gesendet_von}</div></td>
                <td className="portal-jub__breit">{anlassText(g.art, g.zahl)}</td>
                <td className="portal-jub__breit portal-small">{g.an}</td>
                <td className="portal-jub__breit">{g.gesendet_von}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const offeneZahl = (l: Zeile[]) => l.filter((z) => !z.ehrung).length;
  const zusatz = (l: Liste) => (d ? `${listen[l].length}${offeneZahl(listen[l]) && l !== 'demnaechst' && l !== 'alle' ? ` · ${offeneZahl(listen[l])} offen` : ''}` : '');

  return (
    <AppPage title="Geburtstage und Jubiläen" subtitle="Geburtstage, Vereinsjubiläen, Ehrungen und Glückwünsche der aktiven Mitglieder"
             actions={<>
               {d?.pflege && <Button icon="add" tooltip="Ehrung ohne runden Geburtstag oder Jubiläum, z. B. Ehrenmitgliedschaft" onClick={() => setZiel({ adrnr: '', name: '', art: 'SONSTIGES', zahl: null, anlass: '' })}>Sonstige Ehrung</Button>}
               {liste && <Button icon="excel-attachment" tooltip="Liste als CSV für Excel (mit Suche und Filter)" onClick={() => download(`${J}/csv${auswahl}`, `${dateiname}.csv`).catch((e) => setError((e as Error).message))}>CSV</Button>}
               {liste && <Button icon="print" tooltip="Druckliste als PDF im Vereinslayout (mit Suche und Filter)" onClick={() => setPdf(`${J}/pdf${auswahl}`)}>Druckliste</Button>}
             </>}
             header={(
               <Filters>
                 <Filter label="Jahr" width="7rem">
                   <Select accessibleName="Jahr" disabled={!d} onChange={(e) => { const j = Number((e.detail.selectedOption as HTMLElement).dataset.j); setJahr(j); laden(j); }}>
                     {jahre.map((j) => <Option key={j} data-j={j} selected={j === jahr}>{j}</Option>)}
                   </Select>
                 </Filter>
                 <Filter label="Suche" width="14rem">
                   <Input placeholder="Name oder Mitgl.-Nr." value={suche} showClearIcon style={{ width: '100%' }} onInput={(e) => setSuche(e.target.value)} />
                 </Filter>
                 {alleTab && (
                   <Filter label="Monat" width="10rem">
                     <Select accessibleName="Monat" onChange={(e) => setMonat(Number((e.detail.selectedOption as HTMLElement).dataset.m))}>
                       <Option data-m={0} selected={monat === 0}>ganzes Jahr</Option>
                       {MONATE.map((m, i) => <Option key={m} data-m={i + 1} selected={monat === i + 1}>{m}</Option>)}
                     </Select>
                   </Filter>
                 )}
                 {alleTab
                   ? <Filter label="Glückwunsch"><CheckBox text="nur noch nicht gratuliert" checked={ungratuliert} onChange={(e) => setUngratuliert(e.target.checked)} /></Filter>
                   : tab !== 'gruesse' && <Filter label="Ehrung"><CheckBox text="nur noch nicht geehrt" checked={offen} onChange={(e) => setOffen(e.target.checked)} /></Filter>}
               </Filters>
             )}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {!d || !tab ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <>
          {d.gratulieren && heutige.length > 0 && (tab === 'alle' || tab === 'demnaechst' || tab === 'geburtstage') && (
            <MessageStrip design="Information" hideCloseButton className="portal-jub__hinweis">
              <b>Heute {heutige.length === 1 ? 'hat 1 Mitglied' : `haben ${heutige.length} Mitglieder`} Geburtstag</b> – {heutige.map((z) => `${z.name} (${z.zahl})`).join(', ')}.
              {' '}{heutige.some((z) => !z.gruss && !z.keinGruss)
                ? <Button design="Emphasized" icon="email" onClick={() => setHeuteOffen(true)}>Allen heute gratulieren …</Button>
                : 'Allen ist schon gratuliert.'}
            </MessageStrip>
          )}
          <TabContainer tabLayout="Inline" contentBackgroundDesign="Transparent" onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key as Reiter)}>
            <Tab data-key="alle" text="Alle Geburtstage" icon="calendar" additionalText={d.geburtsdatum ? zusatz('alle') : ''} selected={tab === 'alle'}>
              {tab === 'alle' && tabelle('alle')}
            </Tab>
            <Tab data-key="geburtstage" text="Runde Geburtstage" icon="favorite" additionalText={d.geburtsdatum ? zusatz('geburtstage') : ''} selected={tab === 'geburtstage'}>
              {tab === 'geburtstage' && tabelle('geburtstage')}
            </Tab>
            <Tab data-key="jubilaeen" text="Vereinsjubiläen" icon="badge" additionalText={zusatz('jubilaeen')} selected={tab === 'jubilaeen'}>
              {tab === 'jubilaeen' && tabelle('jubilaeen')}
            </Tab>
            <Tab data-key="demnaechst" text="Demnächst" icon="date-time" additionalText={d.geburtsdatum ? zusatz('demnaechst') : ''} selected={tab === 'demnaechst'}>
              {tab === 'demnaechst' && tabelle('demnaechst')}
            </Tab>
            <Tab data-key="ehrungen" text="Ehrungen" icon="approvals" additionalText={String(ehrungen.length)} selected={tab === 'ehrungen'}>
              {tab === 'ehrungen' && ehrungsliste()}
            </Tab>
            <Tab data-key="gruesse" text="Glückwünsche" icon="email" additionalText={d.geburtsdatum ? String(gruesse.length) : ''} selected={tab === 'gruesse'}>
              {tab === 'gruesse' && grussliste()}
            </Tab>
          </TabContainer>
          <div className="portal-jub__stufen portal-muted portal-small">
            {tab === 'alle' && <span>Alle Geburtstage {monat ? `im ${MONATE[monat - 1]} ` : ''}{d.jahr} · runde Geburtstage fett</span>}
            {tab === 'gruesse' && <span>Per E-Mail gesendete Glückwünsche zu Anlässen {d.jahr} · Inhalt im E-Mail-Protokoll</span>}
            {tab === 'geburtstage' && <span>Runde Geburtstage: {stufenText(d.stufen.geburtstage, d.stufen.ab_jaehrlich)}</span>}
            {tab === 'jubilaeen' && <span>Jubiläen nach Eintrittsdatum: {stufenText(d.stufen.jubilaeen)} Jahre · Unterbrechungen der Mitgliedschaft sind im Mitgliederstamm nicht geführt und bleiben unberücksichtigt</span>}
            {tab === 'demnaechst' && <span>Alle Geburtstage von heute bis in {d.tage} Tagen, unabhängig vom gewählten Jahr · runde Geburtstage fett</span>}
            {tab === 'ehrungen' && <span>Im Jahr {d.jahr} festgehaltene Ehrungen (Geburtstage und Jubiläen nach dem Jahr des Anlasses, sonstige nach dem Tag der Ehrung)</span>}
            {tab !== 'ehrungen' && tab !== 'gruesse' && <span>Nur aktive Mitglieder · 29.02. ohne Schalttag: 01.03.</span>}
          </div>
        </>
      )}
      {gruss && <GrussDialog ziel={gruss} onClose={() => setGruss(null)} onDone={() => { setGruss(null); laden(); }} />}
      {heuteOffen && <HeuteDialog zeilen={heutige} onClose={() => setHeuteOffen(false)} onDone={() => { setHeuteOffen(false); laden(); }} />}
      {ziel && d && <EhrungDialog ziel={ziel} heute={d.heute} onClose={() => setZiel(null)} onDone={() => { setZiel(null); laden(); }} />}
      <PdfDialog url={pdf} title="Druckliste – Voransicht" filename={`${dateiname}.pdf`} onClose={() => setPdf(null)} />
    </AppPage>
  );
}

/** Kapitel „Geburtstage und Jubiläen“ der Einstellungen (Administration → Einstellungen → TC Oberthal): Stufen pflegen */
export function JubilaeenKapitel() {
  interface Cfg extends Stufen { vorgabe: Stufen; max: number; job_absender: string; job_motiv: string }
  const [c, setC] = useState<Cfg | null>(null);
  const [f, setF] = useState({ geburtstage: '', jaehrlich: true, ab: '', jubilaeen: '' });
  // Job „Geburtstagsglückwünsche per E-Mail und Push“ (Administration → System → Jobs)
  const [job, setJob] = useState({ absender: '', motiv: 'konfetti' });
  const [error, setError] = useState<string | null>(null);
  const can = useCan();
  const zeigen = (s: Stufen) => setF({ geburtstage: s.geburtstage.join(', '), jaehrlich: s.ab_jaehrlich != null, ab: s.ab_jaehrlich != null ? String(s.ab_jaehrlich) : '', jubilaeen: s.jubilaeen.join(', ') });
  useEffect(() => { api.get<Cfg>(`${J}/einstellungen`).then((x) => { setC(x); zeigen(x); setJob({ absender: x.job_absender, motiv: x.job_motiv }); }).catch((e) => setError((e as Error).message)); }, []);

  async function sichern() {
    if (!c) return;
    setError(null);
    const g = stufenAusText(f.geburtstage), j = stufenAusText(f.jubilaeen);
    if (g.fehler || j.fehler) { setError(g.fehler ? `Geburtstage: ${g.fehler}` : `Jubiläen: ${j.fehler}`); return; }
    const ab = f.jaehrlich ? Number(f.ab) : null;
    if (ab != null && (!Number.isInteger(ab) || ab < 1 || ab > c.max)) { setError(`„Danach jedes Jahr ab“: bitte ein Alter von 1 bis ${c.max} angeben.`); return; }
    try { toast((await api.put<{ text: string }>(`${J}/einstellungen`, { geburtstage: g.werte, ab_jaehrlich: ab, jubilaeen: j.werte, job_absender: job.absender, job_motiv: job.motiv })).text, 6000); }
    catch (e) { setError((e as Error).message); }
  }

  return (
    <div style={{ maxWidth: '44rem' }}>
      {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
      {!c ? <BusyIndicator active /> : (
        <div className="portal-bk__form">
          <MessageStrip design="Information" hideCloseButton>
            Stufen für die App Mitglieder → Geburtstage und Jubiläen. Zahlen mit Komma trennen. Festgehaltene Ehrungen bleiben bestehen, auch wenn eine Stufe entfällt.
          </MessageStrip>
          <Label for="jub-cfg-geb" showColon required>Runde Geburtstage (Alter)</Label>
          <Input id="jub-cfg-geb" value={f.geburtstage} maxlength={300} onInput={(e) => setF({ ...f, geburtstage: e.target.value })} />
          <CheckBox text="danach jedes Jahr" checked={f.jaehrlich} onChange={(e) => setF({ ...f, jaehrlich: e.target.checked, ab: f.ab || String(c.vorgabe.ab_jaehrlich ?? 90) })} />
          {f.jaehrlich && (
            <>
              <Label for="jub-cfg-ab" showColon>Jedes Jahr ab dem Alter</Label>
              <Input id="jub-cfg-ab" type="Number" value={f.ab} style={{ width: '8rem' }} onInput={(e) => setF({ ...f, ab: e.target.value })} />
            </>
          )}
          <Label for="jub-cfg-jub" showColon required>Vereinsjubiläen (Mitgliedsjahre nach Eintrittsdatum)</Label>
          <Input id="jub-cfg-jub" value={f.jubilaeen} maxlength={300} onInput={(e) => setF({ ...f, jubilaeen: e.target.value })} />
          <Text className="portal-muted portal-small">
            Vorgabe: Geburtstage {stufenText(c.vorgabe.geburtstage, c.vorgabe.ab_jaehrlich)} · Jubiläen {stufenText(c.vorgabe.jubilaeen)} Jahre.
          </Text>
          <MessageStrip design="Information" hideCloseButton style={{ marginTop: '1rem' }}>
            Automatische Geburtstagsglückwünsche: Job „Geburtstagsglückwünsche per E-Mail und Push“ (Administration → System → Jobs, Bereich Mitglieder). Er sendet erst, wenn hier eine Unterschrift eingetragen und der Job eingeplant ist. Der Text je Anlass kommt aus Einstellungen → E-Mail-Texte.
          </MessageStrip>
          <Label for="jub-cfg-absender" showColon>Unterschrift (Platzhalter {'{Absender}'})</Label>
          <Input id="jub-cfg-absender" value={job.absender} maxlength={200} placeholder="z. B. Torsten Laub" onInput={(e) => setJob({ ...job, absender: e.target.value })} />
          <Label for="jub-cfg-motiv" showColon>Bild</Label>
          <Select id="jub-cfg-motiv" style={{ width: '14rem' }} onChange={(e) => setJob({ ...job, motiv: (e.detail.selectedOption as HTMLElement).dataset.wert ?? '' })}>
            {MOTIVE.map((m) => <Option key={m.id} data-wert={m.id} selected={job.motiv === m.id}>{m.text}</Option>)}
          </Select>
        </div>
      )}
      <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
        <Button design="Emphasized" icon="save" disabled={!c || !can('tco.jubilaeen:edit')} onClick={sichern}>Sichern</Button>
        <Button design="Transparent" disabled={!c} onClick={() => c && zeigen(c.vorgabe)}>Vorgabe einsetzen</Button>
      </>} />
    </div>
  );
}
