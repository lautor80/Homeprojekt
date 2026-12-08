import { useEffect, useMemo, useState } from 'react';
import { feld } from '@core/components/Varianten';
import {
  Button, BusyIndicator, CheckBox, DatePicker, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Text,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '@core/api';
import { AppPage, Eingebettet } from '@core/components/AppPage';
import { Hallenpreise } from '../Hallenpreise';
import { Getraenke } from '../clubhaus/Getraenke';
import { VerzehrPreisePflege } from '../verzehr/Verzehrbuch';
import { Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { TCO, dat, eur } from '../util';
import { zahlLesen } from '@core/zahlen';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Produkte pflegen (Einstellungen → Produkte): alle Produkte mit Preisen je Zeitraum, Gästepreis und Erlöskonto.
 * Hallenprodukte (000–099) haben Zeitfenster – deren Zeiträume werden weiter in den Hallenpreisen gepflegt.
 */
const P = `${TCO}/produkte`;
type Bereich = 'HALLE' | 'GETRAENK' | 'SPEISE' | 'SONSTIGES' | 'ANDERE';
interface Zeile {
  prod_key: string; bereich: Bereich; valid_from: string; valid_to: string; text: string; preis: number | null; preis_gast: number | null;
  typ: string | null; menge: string | null; erloeskonto: string | null; aktuell: boolean; zukunft: boolean;
}
interface Daten { produkte: Zeile[]; konten: { konto: string; name: string }[]; bereiche: { key: Bereich; text: string; von: number; bis: number }[] }
interface Form { text: string; preis: string; preis_gast: string; erloeskonto: string; menge: string; ab: string }
type Modus = { art: 'aendern' | 'preis' | 'beenden'; z: Zeile } | { art: 'neu'; bereich: Bereich };

const zelle = { padding: '0.3rem 0.5rem', verticalAlign: 'middle' } as const;
const kopf = { ...zelle, textAlign: 'left', whiteSpace: 'nowrap', borderBottom: '1px solid var(--sapList_BorderColor)' } as const;
const heute = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 10);
const zahl = (s: string) => (s.trim() === '' ? null : (zahlLesen(s) ?? 0));
const zahlText = (v: number | null) => (v == null ? '' : String(v).replace('.', ','));

/** Adresse einer Sicht – für „Preise pflegen“ in den Fach-Apps; die Namen stehen in SICHTEN */
export const PREISE_PFAD = '/tco/produkte';
export const preiseLink = (sicht: 'alle' | 'halle' | 'getraenke' | 'speisen') => `${PREISE_PFAD}?sicht=${sicht}`;

/**
 * Produkte und Preise (#232, N4 Variante A): alle Preise des Vereins werden in dieser einen App gepflegt. Die Sichten
 * sind die bisherigen Pflegestellen – jede mit ihrem bisherigen Recht, damit niemand die Pflege verliert:
 *   alle        alle Produkte mit Preis je Zeitraum, Gästepreis, Erlöskonto        tco.produkte:*
 *   halle       Wochenplan der Hallenpreise (bisher App „Hallenpreise“)            tco.halle:display / :preise
 *   getraenke   Getränke mit Gebinde (bisher Clubhausabrechnung → Getränke)        tco.clubhaus:display / :edit
 *   speisen     Speisen, Sonstiges, Gästepreise (bisher Verzehrbuch → Preisliste)  tco.verzehr:display / :admin
 * Das Verzehrbuch zeigt seine Preise nur an und verweist hierher; die Clubhausabrechnung pflegt die Getränke im Reiter
 * „Getränke und Preise“ mit derselben Komponente und demselben Recht (tco.clubhaus:edit).
 */
/** alte Adresse der App „Hallenpreise“ */
export function ZuHallenpreisen() { return <Navigate to={preiseLink('halle')} replace />; }

const SICHTEN = [
  { key: 'alle', text: 'Alle Produkte', recht: 'tco.produkte:display' },
  { key: 'halle', text: 'Hallenpreise (Wochenplan)', recht: 'tco.halle:display' },
  { key: 'getraenke', text: 'Getränke', recht: 'tco.clubhaus:display' },
  { key: 'speisen', text: 'Speisen und Gästepreise', recht: 'tco.verzehr:display' },
] as const;

export function Produkte() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const sichten = SICHTEN.filter((s) => can(s.recht));
  const sicht = sichten.find((s) => s.key === params.get('sicht')) ?? sichten[0];
  if (!sicht) return <AppPage title="Produkte und Preise"><MessageStrip design="Information" hideCloseButton>Für keine der Sichten liegt eine Berechtigung vor.</MessageStrip></AppPage>;
  return (
    <AppPage title="Produkte und Preise" subtitle="Alle Preise des Vereins an einer Stelle – Halle, Getränke, Speisen und Sonstiges">
      {sichten.length > 1 && (
        <SegmentedButton style={{ marginBottom: '0.75rem', maxWidth: '100%' }} accessibleName="Sicht"
                         onSelectionChange={(e) => setParams({ sicht: (e.detail.selectedItems[0] as HTMLElement).dataset.s ?? 'alle' }, { replace: true })}>
          {sichten.map((s) => <SegmentedButtonItem key={s.key} data-s={s.key} selected={s.key === sicht.key}>{s.text}</SegmentedButtonItem>)}
        </SegmentedButton>
      )}
      <Eingebettet>
        {sicht.key === 'alle' && <ProdukteTabelle />}
        {sicht.key === 'halle' && <Hallenpreise />}
        {sicht.key === 'getraenke' && <Getraenke edit={can('tco.clubhaus:edit')} />}
        {sicht.key === 'speisen' && <VerzehrPreisePflege />}
      </Eingebettet>
    </AppPage>
  );
}

function ProdukteTabelle() {
  const can = useCan();
  const edit = can('tco.produkte:edit');
  const navigate = useNavigate();
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bereich, setBereich] = useState<string>('');
  const [suche, setSuche] = useState('');
  const [nurAktuell, setNurAktuell] = useState(true);
  const [modus, setModus] = useState<Modus | null>(null);
  const [f, setF] = useState<Form>({ text: '', preis: '', preis_gast: '', erloeskonto: '', menge: '', ab: heute() });
  const [busy, setBusy] = useState(false);
  const [masse, setMasse] = useState(false);

  const laden = () => api.get<Daten>(P).then(setD).catch((e) => setError(e.message));
  useEffect(() => { laden(); }, []);

  const bereichText = (b: Bereich) => d?.bereiche.find((x) => x.key === b)?.text ?? b;
  const kontoText = (k: string | null) => (k ? `${k} ${d?.konten.find((x) => x.konto === k)?.name ?? ''}`.trim() : 'Standard');
  const liste = useMemo(() => (d?.produkte ?? []).filter((z) =>
    (!bereich || z.bereich === bereich)
    && (!nurAktuell || z.aktuell || z.zukunft)
    && (!suche || `${z.prod_key} ${z.text}`.toLowerCase().includes(suche.toLowerCase()))), [d, bereich, suche, nurAktuell]);

  function oeffnen(m: Modus) {
    const z = m.art === 'neu' ? null : m.z;
    setF({
      text: z?.text ?? '', preis: zahlText(z?.preis ?? null), preis_gast: zahlText(z?.preis_gast ?? null),
      erloeskonto: z?.erloeskonto ?? '', menge: z?.menge ?? '', ab: heute(),
    });
    setModus(m);
  }

  async function speichern() {
    if (!modus) return;
    setBusy(true); setError(null);
    const body = { text: f.text, preis: zahl(f.preis), preis_gast: zahl(f.preis_gast), erloeskonto: f.erloeskonto || null, menge: f.menge || null };
    try {
      let r: { text: string };
      if (modus.art === 'neu') r = await api.post(P, { ...body, bereich: modus.bereich, ab: f.ab });
      else if (modus.art === 'aendern') r = await api.put(`${P}/${modus.z.prod_key}/${modus.z.valid_from}`, body);
      else if (modus.art === 'preis') r = await api.post(`${P}/${modus.z.prod_key}/preis`, { ...body, ab: f.ab });
      else r = await api.post(`${P}/${modus.z.prod_key}/beenden`, { ab: f.ab });
      toast(r.text, 5000);
      setModus(null);
      await laden();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const status = (z: Zeile) => (z.aktuell ? <ObjectStatus state="Positive">gültig</ObjectStatus>
    : z.zukunft ? <ObjectStatus state="Information">ab {dat(z.valid_from)}</ObjectStatus> : <ObjectStatus state="None">abgelaufen</ObjectStatus>);
  const titel = !modus ? '' : modus.art === 'neu' ? `Neues Produkt – ${bereichText(modus.bereich)}`
    : modus.art === 'aendern' ? `Produkt ${modus.z.prod_key} ändern (Zeitraum ab ${dat(modus.z.valid_from)})`
      : modus.art === 'preis' ? `Neuer Preis für ${modus.z.prod_key} ${modus.z.text}` : `Produkt ${modus.z.prod_key} ${modus.z.text} beenden`;
  const halle = !!modus && modus.art !== 'neu' && modus.z.bereich === 'HALLE';

  return (
    <AppPage varianten={{ repid: 'tco.produkte', ansicht: { bereich, suche, nurAktuell }, onAnwenden: (a) => { setBereich(feld(a, 'bereich', bereich)); setSuche(feld(a, 'suche', suche)); setNurAktuell(feld(a, 'nurAktuell', nurAktuell)); } }} title="Produkte" subtitle="Produkte, Preise je Zeitraum und Erlöskonten"
             actions={<>
               {edit && <Button icon="batch-payments" design="Transparent" onClick={() => setMasse(true)}>Erlöskonto je Bereich</Button>}
               {can('tco.halle:preise') && <Button icon="lead" design="Transparent" onClick={() => navigate(preiseLink('halle'))}>Hallenpreise (Wochenplan)</Button>}
               {edit && (
                 <Select key={modus ? 'offen' : 'zu'} style={{ width: '14rem' }} onChange={(e) => {
                   const b = (e.detail.selectedOption as HTMLElement).dataset.b as Bereich | undefined;
                   if (b) oeffnen({ art: 'neu', bereich: b });
                 }}>
                   <Option data-b="" selected>+ Produkt anlegen …</Option>
                   {(d?.bereiche ?? []).filter((b) => b.key !== 'HALLE').map((b) => <Option key={b.key} data-b={b.key}>{b.text}</Option>)}
                 </Select>
               )}
             </>}>
      {error && !modus && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <Section title="Produkte" count={liste.length} flush status={
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <Select style={{ width: '12rem' }} onChange={(e) => setBereich((e.detail.selectedOption as HTMLElement).dataset.b ?? '')}>
              <Option data-b="" selected={!bereich}>alle Bereiche</Option>
              {d.bereiche.map((b) => <Option key={b.key} data-b={b.key} selected={bereich === b.key}>{b.text}</Option>)}
            </Select>
            <Input placeholder="Suchen" value={suche} onInput={(e) => setSuche(e.target.value)} style={{ width: '12rem' }} />
            <CheckBox text="nur gültige und künftige" checked={nurAktuell} onChange={(e) => setNurAktuell(e.target.checked)} />
          </div>
        }>
          <div className="portal-tabrahmen">
            <table style={{ borderCollapse: 'collapse', width: '100%' }}>
              <thead><tr>{['Schlüssel', 'Bereich', 'Bezeichnung', 'Gültig ab', 'Gültig bis', 'Preis', 'Gästepreis', 'Erlöskonto', 'Status', ''].map((h) =>
                <th key={h} style={kopf}><Label>{h}</Label></th>)}</tr></thead>
              <tbody>
                {liste.map((z) => (
                  <tr key={`${z.prod_key}|${z.valid_from}`} style={{ borderTop: '1px solid var(--sapList_BorderColor)' }}>
                    <td style={zelle}><Text>{z.prod_key}</Text></td>
                    <td style={zelle}><Text>{bereichText(z.bereich)}</Text></td>
                    <td style={zelle}><Text>{z.text}</Text></td>
                    <td style={zelle}><Text>{dat(z.valid_from)}</Text></td>
                    <td style={zelle}><Text>{z.valid_to === '9999-12-31' ? 'unbegrenzt' : dat(z.valid_to)}</Text></td>
                    <td style={{ ...zelle, textAlign: 'right' }}><Text>{z.preis == null ? '–' : eur(z.preis)}</Text></td>
                    <td style={{ ...zelle, textAlign: 'right' }}><Text>{z.preis_gast == null ? '–' : eur(z.preis_gast)}</Text></td>
                    <td style={zelle}><Text>{kontoText(z.erloeskonto)}</Text></td>
                    <td style={zelle}>{status(z)}</td>
                    <td style={{ ...zelle, whiteSpace: 'nowrap' }}>
                      {edit && <Button design="Transparent" icon="edit" tooltip="Zeitraum ändern" onClick={() => oeffnen({ art: 'aendern', z })} />}
                      {edit && z.bereich !== 'HALLE' && (z.aktuell || z.zukunft) && <>
                        <Button design="Transparent" icon="lead" tooltip="Neuer Preis ab Stichtag" onClick={() => oeffnen({ art: 'preis', z })} />
                        <Button design="Transparent" icon="decline" tooltip="Produkt beenden" onClick={() => oeffnen({ art: 'beenden', z })} />
                      </>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      {modus && (
        <Dialog open headerText={titel} style={{ width: DIALOG_BREITE.S }} onClose={() => setModus(null)}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy} onClick={speichern}>{modus.art === 'beenden' ? 'Beenden' : 'Speichern'}</Button>
                  <Button design="Transparent" onClick={() => setModus(null)}>Abbrechen</Button>
                </>} />}>
          {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
          <div style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.5rem 1rem', alignItems: 'center' }}>
            {modus.art !== 'aendern' && <>
              <Label required>{modus.art === 'beenden' ? 'Nicht mehr gültig ab' : 'Gültig ab'}</Label>
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.ab} onChange={(e) => setF({ ...f, ab: e.detail.value })} />
            </>}
            {modus.art !== 'beenden' && <>
              <Label required>Bezeichnung</Label>
              <Input value={f.text} maxlength={60} onInput={(e) => setF({ ...f, text: e.target.value })} />
              <Label>Preis (EUR)</Label>
              <Input value={f.preis} onInput={(e) => setF({ ...f, preis: e.target.value })} style={{ width: '8rem' }} />
              {(modus.art === 'neu' ? modus.bereich : modus.z.bereich) !== 'HALLE' && <>
                <Label>Gästepreis (EUR)</Label>
                <Input value={f.preis_gast} placeholder="wie Mitglieder" onInput={(e) => setF({ ...f, preis_gast: e.target.value })} style={{ width: '8rem' }} />
              </>}
              {(modus.art === 'neu' ? modus.bereich : modus.z.bereich) === 'GETRAENK' && <>
                <Label>Menge (Liter)</Label>
                <Input value={f.menge} onInput={(e) => setF({ ...f, menge: e.target.value })} style={{ width: '8rem' }} />
              </>}
              <Label>Erlöskonto</Label>
              <Select onChange={(e) => setF({ ...f, erloeskonto: (e.detail.selectedOption as HTMLElement).dataset.k ?? '' })}>
                <Option data-k="" selected={!f.erloeskonto}>Standard{halle || (modus.art === 'neu' && modus.bereich === 'HALLE') ? ' (8003 Hallenmiete)' : ''}</Option>
                {(d?.konten ?? []).map((k) => <Option key={k.konto} data-k={k.konto} selected={f.erloeskonto === k.konto}>{k.konto} {k.name}</Option>)}
              </Select>
            </>}
          </div>
          <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.75rem' }}>
            {modus.art === 'aendern' ? 'Ändert diesen Zeitraum ohne neue Gültigkeit. Das Erlöskonto gilt für alle Zeiträume des Produkts.'
              : modus.art === 'preis' ? 'Der laufende Zeitraum endet am Vortag, ab dem Stichtag gilt der neue Preis.'
                : modus.art === 'beenden' ? 'Das Produkt gilt bis zum Vortag; spätere Zeiträume entfallen.'
                  : 'Der Schlüssel wird im Bereich automatisch vergeben.'}
            {halle ? ' Zeitfenster und neue Zeiträume von Hallenprodukten: Hallenpreise.' : ''}
          </Text>
        </Dialog>
      )}
      {masse && d && <BereichKonto d={d} onClose={() => setMasse(false)} onDone={() => { setMasse(false); laden(); }} />}
    </AppPage>
  );
}

/** Massenpflege: Erlöskonto je Produktbereich (alle Produkte, wahlweise nur die ohne eigenes Konto) */
function BereichKonto({ d, onClose, onDone }: { d: Daten; onClose: () => void; onDone: () => void }) {
  const [wahl, setWahl] = useState<Record<string, string>>({});
  const [nurOhne, setNurOhne] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // aktuelles Konto je Bereich: einheitlich → vorbelegt, sonst „gemischt“
  const stand = (b: Bereich) => {
    const k = [...new Set(d.produkte.filter((p) => p.bereich === b).map((p) => p.erloeskonto ?? ''))];
    return k.length === 1 ? k[0] : k.length ? null : '';
  };
  async function speichern() {
    setBusy(true); setError(null);
    try {
      const texte: string[] = [];
      for (const [bereich, konto] of Object.entries(wahl)) {
        const r = await api.post<{ text: string }>(`${P}/bereich-konto`, { bereich, erloeskonto: konto || null, nurOhne });
        texte.push(r.text);
      }
      toast(texte.join(' '), 8000);
      onDone();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText="Erlöskonto je Produktbereich" style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" loading={busy} disabled={!Object.keys(wahl).length} onClick={speichern}>Übernehmen</Button>
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <div className="portal-tabrahmen">
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr><th style={kopf}><Label>Bereich</Label></th><th style={kopf}><Label>Produkte</Label></th><th style={kopf}><Label>bisher</Label></th><th style={kopf}><Label>neues Erlöskonto</Label></th></tr></thead>
        <tbody>
          {d.bereiche.map((b) => {
            const anzahl = new Set(d.produkte.filter((p) => p.bereich === b.key).map((p) => p.prod_key)).size;
            const s = stand(b.key);
            return (
              <tr key={b.key} style={{ borderTop: '1px solid var(--sapList_BorderColor)' }}>
                <td style={zelle}><Text>{b.text}</Text></td>
                <td style={zelle}><Text>{anzahl}</Text></td>
                <td style={zelle}><Text>{s === null ? 'gemischt' : s || 'Standard'}</Text></td>
                <td style={zelle}>
                  <Select disabled={!anzahl} style={{ width: '15rem' }} onChange={(e) => {
                    const k = (e.detail.selectedOption as HTMLElement).dataset.k ?? '~';
                    setWahl((w) => { const n = { ...w }; if (k === '~') delete n[b.key]; else n[b.key] = k; return n; });
                  }}>
                    <Option data-k="~" selected={!(b.key in wahl)}>unverändert</Option>
                    <Option data-k="" selected={wahl[b.key] === ''}>Standard{b.key === 'HALLE' ? ' (8003 Hallenmiete)' : ''}</Option>
                    {d.konten.map((k) => <Option key={k.konto} data-k={k.konto} selected={wahl[b.key] === k.konto}>{k.konto} {k.name}</Option>)}
                  </Select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <CheckBox text="nur Produkte ohne eigenes Erlöskonto" checked={nurOhne} onChange={(e) => setNurOhne(e.target.checked)} style={{ marginTop: '0.5rem' }} />
      <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>
        Gilt für alle Zeiträume der Produkte. Einzelne Produkte lassen sich danach weiterhin abweichend pflegen.
      </Text>
    </Dialog>
  );
}
