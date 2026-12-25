import { useState, type ReactNode } from 'react';
import { Button, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FormGrid, TextField } from '@core/components/FormFields';
import { Schritte } from '@core/components/Schritte';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { StandErfassenDialog } from '@core/components/zaehler/StandErfassung';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { FestHinweis } from './festgeschrieben';
import { AuswahlFeld, aktuell, dat, DatumFeld, eur, heute, M, Tabelle, TEXT_IN_TABELLENKARTE, zahl, ZahlFeld, zahlText, type Einheit, type Vertrag } from './util';
import { VertragDialog } from './VertragDialog';
import { ADRESSEN, ARTEN } from './ZaehlerErfassen';

type KautionArt = 'eingang' | 'zinsen' | 'abzug' | 'rueckzahlung';
const KAUTION_ARTEN: { key: KautionArt; text: string }[] = [
  { key: 'eingang', text: 'Eingang' }, { key: 'zinsen', text: 'Zinsen' }, { key: 'abzug', text: 'Abzug' }, { key: 'rueckzahlung', text: 'Rückzahlung' },
];
interface KautionBuchung { id: number; datum: string; art: KautionArt; betrag: number; notiz: string | null }
interface Wechsel {
  vertrag: Vertrag; heute: string;
  kaution: { soll: number | null; anlage: string | null; buchungen: KautionBuchung[]; saldo: number; hoechstens: number };
  zugang: { user_id: string; name: string; gesperrt_ab: string | null }[];
  zaehler: { id: number; bezeichnung: string; nummer: string | null; masseinheit: string; stand: { datum: string; stand: number } | null; geschaetzt: number | null }[];
  nachmieter: { id: number; name: string; beginn: string; leerTage: number } | null;
  abrechnung: { jahr: number; bis: string; frist: string; stand: 'offen' | 'festgeschrieben' | 'versendet'; versendet_am: string | null } | null;
}

const SCHRITTE = ['Auszug', 'Zählerstände', 'Nachmieter', 'Abrechnung', 'Kaution', 'Zugang'];
const plusTag = (d: string) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10);

/** was erledigt ist – ergibt sich aus den Daten, nichts wird abgehakt */
function erledigt(x: Wechsel): boolean[] {
  const { vertrag: v, kaution: k } = x;
  return [
    !!v.ende,
    !!v.ende && x.zaehler.every((z) => z.stand),
    !!x.nachmieter,
    x.abrechnung?.stand === 'versendet',
    k.buchungen.length ? k.saldo === 0 : k.soll === 0,
    !!v.ende && x.zugang.every((z) => z.gesperrt_ab),
  ];
}

/** Mieterwechsel: vom Mietende bis zur Kaution in sechs Schritten, in beliebiger Reihenfolge */
export function Mieterwechsel({ id, zurueck }: { id: number; zurueck: () => void }) {
  const d = useLoad(() => api.get<Wechsel>(`${M}/vertraege/${id}/wechsel`), [id]);
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const kopf = <Button icon="nav-back" design="Transparent" onClick={zurueck}>Alle Mietverhältnisse</Button>;
  if (d.error) return <>{kopf}<MessageStrip design="Negative" hideCloseButton>{d.error}</MessageStrip></>;
  const x = d.data;
  if (!x) return null;
  const fertig = erledigt(x);
  const schritt = gewaehlt ?? (fertig.indexOf(false) + 1 || SCHRITTE.length);
  const v = x.vertrag;
  const ohneEnde = <MessageStrip design="Information" hideCloseButton>Trage zuerst im Schritt „Auszug“ das Mietende ein.</MessageStrip>;
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
        {kopf}<strong>Mieterwechsel: {v.name} ({v.einheit})</strong>
        <span className="portal-muted">{dat(v.beginn)} – {v.ende ? dat(v.ende) : 'unbefristet'}</span>
      </div>
      <Schritte name="Mieterwechsel" aktiv={schritt} onWahl={setGewaehlt} schritte={SCHRITTE.map((text, i) => ({ text, fertig: fertig[i] }))} />
      {schritt === 1 && <Auszug x={x} neu={() => { setGewaehlt(null); d.reload(); }} />}
      {schritt === 2 && (v.ende ? <Staende x={x} neu={d.reload} /> : ohneEnde)}
      {schritt === 3 && (v.ende ? <Nachmieter x={x} neu={d.reload} /> : ohneEnde)}
      {schritt === 4 && (x.abrechnung ? <Schlussabrechnung a={x.abrechnung} name={v.name} /> : ohneEnde)}
      {schritt === 5 && <Section title="Kaution"><KautionPflege id={id} geaendert={d.reload} /></Section>}
      {schritt === 6 && <Zugang x={x} neu={d.reload} />}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', margin: '0.75rem 0' }}>
        <span>{schritt > 1 && <Button icon="slim-arrow-left" onClick={() => setGewaehlt(schritt - 1)}>{SCHRITTE[schritt - 2]}</Button>}</span>
        {schritt < SCHRITTE.length && <Button design={fertig[schritt - 1] ? 'Emphasized' : 'Default'} endIcon="slim-arrow-right" onClick={() => setGewaehlt(schritt + 1)}>Weiter: {SCHRITTE[schritt]}</Button>}
      </div>
    </>
  );
}

const Fehler = ({ text }: { text: string | null }) => (text ? <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{text}</MessageStrip> : null);
const Text = ({ children }: { children: ReactNode }) => <p className="portal-muted" style={{ margin: '0 0 0.75rem' }}>{children}</p>;

function Auszug({ x, neu }: { x: Wechsel; neu: () => void }) {
  const v = x.vertrag;
  const [f, setF] = useState({ ende: v.ende ?? '', anschrift: v.anschrift ?? '', email: v.email ?? '' });
  const [fehler, setFehler] = useState<string | null>(null);
  async function sichern() {
    setFehler(null);
    try { await api.put(`${M}/vertraege/${v.id}/auszug`, f); toast(f.ende ? 'Auszug gesichert' : 'Mietende entfernt'); neu(); } catch (e) { setFehler((e as Error).message); }
  }
  return (
    <Section title="Auszug">
      <Fehler text={fehler} />
      <FestHinweis von={f.ende && plusTag(f.ende)} bis={f.ende && `${+f.ende.slice(0, 4) + 1}-12-31`} vertragId={v.id} />
      <Text>Ab dem Tag nach dem Mietende bucht das Portal keine Miete mehr. Der letzte Monat wird tageweise gerechnet.</Text>
      <FormGrid>
        <DatumFeld label="Letzter Miettag" value={f.ende} onChange={(ende) => setF({ ...f, ende })} />
        <TextField label="E-Mail (für die Abrechnung)" type="Email" value={f.email} onChange={(email) => setF({ ...f, email })} />
        <TextField label="Neue Anschrift" wide multiline value={f.anschrift} onChange={(anschrift) => setF({ ...f, anschrift })} />
      </FormGrid>
      <Button design="Emphasized" style={{ marginTop: '0.75rem' }} disabled={!f.ende && !v.ende} onClick={sichern}>Sichern</Button>
    </Section>
  );
}

function Staende({ x, neu }: { x: Wechsel; neu: () => void }) {
  const ende = x.vertrag.ende!;
  const can = useCan();
  const [ablesen, setAblesen] = useState<Wechsel['zaehler'][number] | null>(null);
  const kuenftig = ende > heute();
  return (
    <Section title={`Zählerstände am ${dat(ende)}`} flush>
      <div style={{ padding: '0.75rem 0.75rem 0', ...TEXT_IN_TABELLENKARTE }}><Text>Mit einem abgelesenen Stand zahlt jeder Mieter genau seinen Verbrauch. Ohne Zwischenstand schätzt die Abrechnung gleichmäßig nach Tagen.
        {kuenftig && ' Eintragen kannst du die Stände ab dem Auszugstag.'}</Text></div>
      <Tabelle schluessel={(z) => z.id} zeilen={x.zaehler} leer="Zu dieser Wohnung gibt es keine Zähler" spalten={[
        { titel: 'Zähler', wert: (z) => <>{z.bezeichnung}{z.nummer && <div className="portal-muted" style={{ fontSize: '0.75rem' }}>Nr. {z.nummer}</div>}</> },
        { titel: 'Stand', wert: (z) => (z.stand ? <ObjectStatus state="Positive">{zahlText(z.stand.stand)} {z.masseinheit} am {dat(z.stand.datum)}</ObjectStatus>
          : <ObjectStatus state="Critical">{z.geschaetzt === null ? 'fehlt' : `geschätzt ${Math.round(z.geschaetzt).toLocaleString('de-DE')} ${z.masseinheit}`}</ObjectStatus>) },
        { titel: '', rechts: true, wert: (z) => !z.stand && (can('miete.zaehler:edit') || can('miete.ablesung:edit')) && <Button icon="add" disabled={kuenftig} onClick={() => setAblesen(z)}>Ablesen</Button> },
      ]} />
      {ablesen && <StandErfassenDialog zaehler={[{ id: ablesen.id, titel: ablesen.bezeichnung, ort: x.vertrag.einheit, geraetNr: ablesen.nummer, einheit: ablesen.masseinheit, aktiv: true, letzte: null }]}
        zaehlerId={ablesen.id} datum={ende} adressen={ADRESSEN} arten={ARTEN} onClose={() => setAblesen(null)} onGespeichert={() => { setAblesen(null); neu(); }} />}
    </Section>
  );
}

function Nachmieter({ x, neu }: { x: Wechsel; neu: () => void }) {
  const v = x.vertrag, n = x.nachmieter, a = aktuell(v, v.ende!);
  const es = useLoad(() => api.get<Einheit[]>(`${M}/einheiten`), []);
  const [dialog, setDialog] = useState(false);
  return (
    <Section title="Nachmieter">
      {n ? <p style={{ margin: 0 }}><b>{n.name}</b> zieht am {dat(n.beginn)} ein.{n.leerTage > 0 && ` Dazwischen steht die Wohnung ${n.leerTage} ${n.leerTage === 1 ? 'Tag' : 'Tage'} leer; diese Kosten trägst du.`}</p>
        : <><Text>Ohne Nachmieter steht die Wohnung ab dem {dat(plusTag(v.ende!))} leer. Die Nebenkosten dieser Zeit trägst du.</Text>
          <Button design="Emphasized" icon="add" disabled={!es.data} onClick={() => setDialog(true)}>Nachmieter anlegen</Button></>}
      {dialog && <VertragDialog v={{ einheit_id: v.einheit_id, beginn: plusTag(v.ende!), personen: 1 }} miete={a} einheiten={es.data ?? []} onClose={(ok) => { setDialog(false); if (ok) neu(); }} />}
    </Section>
  );
}

function Schlussabrechnung({ a, name }: { a: NonNullable<Wechsel['abrechnung']>; name: string }) {
  const navigate = useNavigate();
  return (
    <Section title={`Nebenkostenabrechnung ${a.jahr}`} status={a.stand === 'versendet' ? <ObjectStatus state="Positive">verschickt am {dat(a.versendet_am)}</ObjectStatus>
      : a.stand === 'festgeschrieben' ? <ObjectStatus state="Information">festgeschrieben</ObjectStatus> : <ObjectStatus>offen</ObjectStatus>}>
      <Text>{a.stand === 'versendet' ? `${name} hat die letzte Abrechnung bekommen.`
        : a.stand === 'offen' && a.bis >= heute() ? `Die letzte Abrechnung für ${name} machst du mit der Jahresabrechnung nach dem ${dat(a.bis)}, spätestens bis ${dat(a.frist)}. Bis dahin ist hier nichts zu tun.`
          : `Schicke ${name} die letzte Abrechnung bis ${dat(a.frist)}.`}</Text>
      <Button onClick={() => navigate(`/miete/abrechnung?jahr=${a.jahr}`)}>Nebenkostenabrechnung öffnen</Button>
    </Section>
  );
}

/** Kaution eines Mietverhältnisses: vereinbart, Eingänge, Zinsen, Abzüge und Rückzahlung */
export function KautionPflege({ id, geaendert }: { id: number; geaendert?: () => void }) {
  const d = useLoad(() => api.get<Wechsel>(`${M}/vertraege/${id}/wechsel`), [id]);
  if (d.error) return <Fehler text={d.error} />;
  return d.data ? <KautionInhalt key={d.data.kaution.buchungen.length} x={d.data} neu={() => { d.reload(); geaendert?.(); }} /> : null;
}

function KautionInhalt({ x, neu }: { x: Wechsel; neu: () => void }) {
  const k = x.kaution, v = x.vertrag;
  const [soll, setSoll] = useState({ kaution: k.soll === null ? '' : zahlText(k.soll), anlage: k.anlage ?? '' });
  const eingang = k.buchungen.filter((b) => b.art === 'eingang').reduce((s, b) => s + b.betrag, 0);
  const zurueck = !!v.ende && k.saldo > 0;
  const [b, setB] = useState({ datum: heute(), art: (zurueck ? 'rueckzahlung' : 'eingang') as KautionArt, betrag: zahlText(zurueck ? k.saldo : Math.max(0, (k.soll ?? 0) - eingang) || null), notiz: '' });
  const [fehler, setFehler] = useState<string | null>(null);
  const [weg, setWeg] = useState<KautionBuchung | null>(null);
  const tun = async (f: () => Promise<unknown>, text: string) => { setFehler(null); try { await f(); toast(text); neu(); } catch (e) { setFehler((e as Error).message); } };
  const url = `${M}/vertraege/${v.id}/kaution`;
  const zuHoch = zahl(soll.kaution) > k.hoechstens && k.hoechstens > 0;
  return (
    <>
      <Fehler text={fehler} />
      <FormGrid>
        <ZahlFeld label="Vereinbarte Kaution (0 = keine)" value={soll.kaution} onChange={(kaution) => setSoll({ ...soll, kaution })} />
        <TextField label="Angelegt bei" value={soll.anlage} placeholder="z. B. Kautionssparbuch" onChange={(anlage) => setSoll({ ...soll, anlage })} />
      </FormGrid>
      {zuHoch && <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>Erlaubt sind höchstens drei Kaltmieten, hier {eur(k.hoechstens)} (§ 551 BGB).</MessageStrip>}
      <Button style={{ margin: '0.5rem 0 1rem' }} onClick={() => tun(() => api.put(url, { kaution: soll.kaution.trim() ? zahl(soll.kaution) : null, kaution_anlage: soll.anlage }), 'Kaution gesichert')}>Sichern</Button>
      <Tabelle schluessel={(z) => z.id} zeilen={k.buchungen} leer="Noch keine Zahlung erfasst" spalten={[
        { titel: 'Datum', fest: true, wert: (z) => dat(z.datum), summe: () => 'Du hältst noch' },
        { titel: 'Art', wert: (z) => <>{KAUTION_ARTEN.find((a) => a.key === z.art)?.text}{z.notiz && <div className="portal-muted" style={{ fontSize: '0.75rem' }}>{z.notiz}</div>}</> },
        { titel: 'Betrag', rechts: true, wert: (z) => eur(z.art === 'eingang' || z.art === 'zinsen' ? z.betrag : -z.betrag), summe: () => eur(k.saldo) },
        { titel: '', rechts: true, wert: (z) => <Button design="Transparent" icon="delete" tooltip="Löschen" onClick={() => setWeg(z)} /> },
      ]} />
      <h4 style={{ margin: '1rem 0 0.5rem' }}>Zahlung erfassen</h4>
      <FormGrid>
        <AuswahlFeld label="Art" value={b.art} optionen={KAUTION_ARTEN} onChange={(art) => setB({ ...b, art: art ?? 'eingang' })} />
        <DatumFeld label="Datum" required value={b.datum} onChange={(datum) => setB({ ...b, datum })} />
        <ZahlFeld label="Betrag" required value={b.betrag} onChange={(betrag) => setB({ ...b, betrag })} />
        <TextField label={b.art === 'abzug' ? 'Grund des Abzugs' : 'Notiz'} required={b.art === 'abzug'} value={b.notiz} onChange={(notiz) => setB({ ...b, notiz })} />
      </FormGrid>
      <Button icon="add" design="Emphasized" style={{ marginTop: '0.5rem' }} disabled={!b.datum || zahl(b.betrag) <= 0 || (b.art === 'abzug' && !b.notiz.trim())}
        onClick={() => tun(() => api.post(url, { ...b, betrag: zahl(b.betrag) }), 'Gebucht')}>Buchen</Button>
      <ConfirmDialog open={!!weg} danger askReason title="Buchung löschen" confirmText="Löschen" text={weg ? `${KAUTION_ARTEN.find((a) => a.key === weg.art)?.text} vom ${dat(weg.datum)} über ${eur(weg.betrag)} löschen?` : ''}
        onConfirm={(reason) => { const w = weg!; setWeg(null); void tun(() => api.del(`${M}/kautionen/${w.id}`, { reason }), 'Buchung gelöscht'); }} onCancel={() => setWeg(null)} />
    </>
  );
}

function Zugang({ x, neu }: { x: Wechsel; neu: () => void }) {
  const v = x.vertrag;
  const bisher = x.zugang.find((z) => z.gesperrt_ab)?.gesperrt_ab ?? null;
  const [ab, setAb] = useState(bisher ?? (x.abrechnung ? plusTag(x.abrechnung.frist) : ''));
  const [fehler, setFehler] = useState<string | null>(null);
  async function sichern(d: string | null) {
    setFehler(null);
    try { await api.put(`${M}/vertraege/${v.id}/zugang`, { gesperrt_ab: d }); toast(d === null ? 'Zugang bleibt offen' : d <= heute() ? 'Zugang beendet' : `Zugang endet am ${dat(d)}`); neu(); } catch (e) { setFehler((e as Error).message); }
  }
  if (!x.zugang.length) return <Section title="Zugang zum Portal"><Text>{v.name} hat keinen Zugang zum Portal. Hier ist nichts zu tun.</Text></Section>;
  return (
    <Section title="Zugang zum Portal" status={bisher && <ObjectStatus state={bisher <= heute() ? 'None' : 'Information'}>{bisher <= heute() ? 'beendet' : `endet am ${dat(bisher)}`}</ObjectStatus>}>
      <Fehler text={fehler} />
      <Text>{x.zugang.map((z) => z.name).join(', ')} {x.zugang.length === 1 ? 'sieht' : 'sehen'} nur die eigene Mietzeit, nichts vom Nachmieter. Der Vorschlag lässt den Zugang offen, bis die letzte Abrechnung da sein muss.</Text>
      <FormGrid><DatumFeld label="Zugang beenden ab" value={ab} onChange={setAb} /></FormGrid>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.75rem' }}>
        <Button design="Emphasized" disabled={!ab} onClick={() => sichern(ab)}>Sichern</Button>
        <Button onClick={() => sichern(heute())}>Sofort beenden</Button>
        {bisher && <Button design="Transparent" onClick={() => sichern(null)}>Wieder öffnen</Button>}
      </div>
    </Section>
  );
}
