import { useEffect, useMemo, useState } from 'react';
import { BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, Select, Tab, TabContainer, Text, TextArea } from '@ui5/webcomponents-react';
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
import './jubilaeen.css';

/**
 * Mitglieder → Geburtstage und Jubiläen: Jahr wählen (Vorgabe laufendes Jahr), Reiter „Runde Geburtstage“, „Vereinsjubiläen“
 * (nach Eintrittsdatum), „Demnächst“ (alle Geburtstage der nächsten 30 Tage) und „Ehrungen“ (im Jahr festgehaltene Ehrungen,
 * auch sonstige wie die Ehrenmitgliedschaft). Nur aktive Mitglieder, nach Datum; Suche und Filter „noch nicht geehrt“ wirken
 * auch auf CSV und Druckliste. Je Anlass lässt sich die Ehrung festhalten (geehrt am, durch wen, Notiz), ändern und zurücknehmen.
 * Geburtsdaten zeigt der Server nur mit dem Recht „Mitglieder anzeigen“ – ohne es bleiben die Vereinsjubiläen.
 */
type Liste = 'geburtstage' | 'jubilaeen' | 'demnaechst';
type Reiter = Liste | 'ehrungen';
interface EhrungKurz { id: number; geehrt_am: string; geehrt_von: string; notiz: string }
interface Zeile { adrnr: string; name: string; mitglnrn: string; art: 'GEBURTSTAG' | 'JUBILAEUM'; zahl: number; datum: string; basis: string; tage: number; rund: boolean; ehrung: EhrungKurz | null }
interface Ehrung extends EhrungKurz { adrnr: string; name: string; art: Art; zahl: number | null; jahr: number; anlass: string; text: string; erfasst_von: string }
interface Daten {
  jahr: number; heute: string; stufen: Stufen; tage: number; geburtsdatum: boolean; pflege: boolean;
  geburtstage: Zeile[]; jubilaeen: Zeile[]; demnaechst: Zeile[]; ehrungen: Ehrung[];
}
/** was im Dialog festgehalten wird: ein Anlass aus der Liste, eine vorhandene Ehrung oder eine neue sonstige Ehrung */
interface Ziel { id?: number; adrnr: string; name: string; art: Art; zahl: number | null; anlass: string; geehrt_am?: string; geehrt_von?: string; notiz?: string }

const J = `${TCO}/jubilaeen`;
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
    <Dialog open headerText={ziel.id ? 'Ehrung ändern' : neuSonst ? 'Sonstige Ehrung festhalten' : 'Ehrung festhalten'} onClose={onClose} style={{ width: 'min(30rem, 96vw)' }}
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
  const [ziel, setZiel] = useState<Ziel | null>(null);
  const [pdf, setPdf] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const laden = (j: number | null = jahr) => api.get<Daten>(`${J}${qs({ jahr: j })}`)
    .then((x) => { setD(x); setJahr(x.jahr); setTab((t) => t ?? (x.geburtsdatum ? 'geburtstage' : 'jubilaeen')); })
    .catch((e) => setError((e as Error).message));
  useEffect(() => { laden(null); }, []);

  const jetzt = d ? Number(d.heute.slice(0, 4)) : new Date().getFullYear();
  const jahre = useMemo(() => {
    const l = Array.from({ length: 10 }, (_, i) => jetzt + 3 - i);
    return jahr != null && !l.includes(jahr) ? [...l, jahr].sort((a, b) => b - a) : l;
  }, [jetzt, jahr]);
  const f = { suche, offen };
  const listen: Record<Liste, Zeile[]> = { geburtstage: filtern<Zeile>(d?.geburtstage ?? [], f), jubilaeen: filtern<Zeile>(d?.jubilaeen ?? [], f), demnaechst: filtern<Zeile>(d?.demnaechst ?? [], f) };
  const ehrungen = filtern<Ehrung>(d?.ehrungen ?? [], { suche });
  const liste: Liste | null = tab && tab !== 'ehrungen' ? tab : null;
  const auswahl = liste && d ? qs({ jahr: d.jahr, liste, suche: suche.trim(), offen: offen ? 1 : undefined }) : '';
  const dateiname = liste && d ? (liste === 'demnaechst' ? `Geburtstage_ab_${d.heute}` : `${liste === 'jubilaeen' ? 'Vereinsjubilaeen' : 'Runde_Geburtstage'}_${d.jahr}`) : 'Liste';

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
        {suche.trim() || offen ? 'Keine Einträge zu dieser Auswahl.' : l === 'demnaechst' ? `In den nächsten ${d.tage} Tagen hat kein aktives Mitglied Geburtstag.` : `${d.jahr}: ${jub ? 'kein Vereinsjubiläum' : 'kein runder Geburtstag'} unter den aktiven Mitgliedern.`}
      </Text>;
    }
    return (
      <div className="portal-tabrahmen portal-jub__rahmen">
        <table className="portal-jub__tabelle">
          <thead>
            <tr>
              <th>Datum</th><th>Name</th><th className="portal-jub__breit">Anlass</th><th className="portal-jub__breit">{jub ? 'Eintritt' : 'Geboren'}</th>
              <th>Ehrung</th><th className="portal-jub__aktion" aria-label="Aktionen" />
            </tr>
          </thead>
          <tbody>
            {zeilen.map((z) => (
              <tr key={`${z.adrnr}-${z.zahl}`}>
                <td className="portal-jub__datum"><b>{dat(z.datum)}</b>{(l === 'demnaechst' || Math.abs(z.tage) <= 30) && <div className="portal-muted portal-small">{wann(z.tage)}</div>}</td>
                <td>
                  <b>{z.name}</b>
                  {z.mitglnrn && <div className="portal-muted portal-small portal-jub__breit">Mitgl.-Nr. {z.mitglnrn}</div>}
                  <div className="portal-small portal-jub__zusatz">{anlassText(z.art, z.zahl)} · {jub ? 'Eintritt' : 'geb.'} {dat(z.basis)}</div>
                </td>
                <td className="portal-jub__breit">{z.rund ? <b>{anlassText(z.art, z.zahl)}</b> : anlassText(z.art, z.zahl)}</td>
                <td className="portal-jub__breit portal-jub__datum">{dat(z.basis)}</td>
                <td>{stand(z)}{z.ehrung && (z.ehrung.geehrt_von || z.ehrung.notiz) && <div className="portal-muted portal-small">{[z.ehrung.geehrt_von, z.ehrung.notiz].filter(Boolean).join(' · ')}</div>}</td>
                <td className="portal-jub__aktion">
                  {d.pflege && (z.ehrung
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

  const offeneZahl = (l: Zeile[]) => l.filter((z) => !z.ehrung).length;
  const zusatz = (l: Liste) => (d ? `${listen[l].length}${offeneZahl(listen[l]) && l !== 'demnaechst' ? ` · ${offeneZahl(listen[l])} offen` : ''}` : '');

  return (
    <AppPage title="Geburtstage und Jubiläen" subtitle="Runde Geburtstage, Vereinsjubiläen und Ehrungen der aktiven Mitglieder"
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
                 <Filter label="Ehrung">
                   <CheckBox text="nur noch nicht geehrt" checked={offen} onChange={(e) => setOffen(e.target.checked)} />
                 </Filter>
               </Filters>
             )}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {!d || !tab ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <>
          <TabContainer tabLayout="Inline" contentBackgroundDesign="Transparent" onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key as Reiter)}>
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
          </TabContainer>
          <div className="portal-jub__stufen portal-muted portal-small">
            {tab === 'geburtstage' && <span>Runde Geburtstage: {stufenText(d.stufen.geburtstage, d.stufen.ab_jaehrlich)}</span>}
            {tab === 'jubilaeen' && <span>Jubiläen nach Eintrittsdatum: {stufenText(d.stufen.jubilaeen)} Jahre · Unterbrechungen der Mitgliedschaft sind im Mitgliederstamm nicht geführt und bleiben unberücksichtigt</span>}
            {tab === 'demnaechst' && <span>Alle Geburtstage von heute bis in {d.tage} Tagen, unabhängig vom gewählten Jahr · runde Geburtstage fett</span>}
            {tab === 'ehrungen' && <span>Im Jahr {d.jahr} festgehaltene Ehrungen (Geburtstage und Jubiläen nach dem Jahr des Anlasses, sonstige nach dem Tag der Ehrung)</span>}
            {tab !== 'ehrungen' && <span>Nur aktive Mitglieder · 29.02. ohne Schalttag: 01.03.</span>}
          </div>
        </>
      )}
      {ziel && d && <EhrungDialog ziel={ziel} heute={d.heute} onClose={() => setZiel(null)} onDone={() => { setZiel(null); laden(); }} />}
      <PdfDialog url={pdf} title="Druckliste – Voransicht" filename={`${dateiname}.pdf`} onClose={() => setPdf(null)} />
    </AppPage>
  );
}

/** Kapitel „Geburtstage und Jubiläen“ der Einstellungen (Administration → Einstellungen → TC Oberthal): Stufen pflegen */
export function JubilaeenKapitel() {
  interface Cfg extends Stufen { vorgabe: Stufen; max: number }
  const [c, setC] = useState<Cfg | null>(null);
  const [f, setF] = useState({ geburtstage: '', jaehrlich: true, ab: '', jubilaeen: '' });
  const [error, setError] = useState<string | null>(null);
  const can = useCan();
  const zeigen = (s: Stufen) => setF({ geburtstage: s.geburtstage.join(', '), jaehrlich: s.ab_jaehrlich != null, ab: s.ab_jaehrlich != null ? String(s.ab_jaehrlich) : '', jubilaeen: s.jubilaeen.join(', ') });
  useEffect(() => { api.get<Cfg>(`${J}/einstellungen`).then((x) => { setC(x); zeigen(x); }).catch((e) => setError((e as Error).message)); }, []);

  async function sichern() {
    if (!c) return;
    setError(null);
    const g = stufenAusText(f.geburtstage), j = stufenAusText(f.jubilaeen);
    if (g.fehler || j.fehler) { setError(g.fehler ? `Geburtstage: ${g.fehler}` : `Jubiläen: ${j.fehler}`); return; }
    const ab = f.jaehrlich ? Number(f.ab) : null;
    if (ab != null && (!Number.isInteger(ab) || ab < 1 || ab > c.max)) { setError(`„Danach jedes Jahr ab“: bitte ein Alter von 1 bis ${c.max} angeben.`); return; }
    try { toast((await api.put<{ text: string }>(`${J}/einstellungen`, { geburtstage: g.werte, ab_jaehrlich: ab, jubilaeen: j.werte })).text, 6000); }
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
        </div>
      )}
      <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
        <Button design="Emphasized" icon="save" disabled={!c || !can('tco.jubilaeen:edit')} onClick={sichern}>Sichern</Button>
        <Button design="Transparent" disabled={!c} onClick={() => c && zeigen(c.vorgabe)}>Vorgabe einsetzen</Button>
      </>} />
    </div>
  );
}
