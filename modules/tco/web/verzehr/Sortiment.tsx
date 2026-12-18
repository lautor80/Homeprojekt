import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Label, MessageStrip, Option, Select, Text,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Section } from '@core/components/Section';
import { istKlein } from '@core/geraet';
import { zahlLesen } from '@core/zahlen';
import { dat, eur } from '../util';
import { fotoVerkleinern } from '../instandhaltung/foto';
import { ImmichAuswahl } from '../immich/ImmichAuswahl';
import { gruppenMitProdukten } from './Preiswahl';
import { BILD, isoHeute, VZ, type Auswahl, type Gruppe, type Preisliste, type Produkt, type Rubrik } from './typen';

/**
 * Sortiment der Theke (Sicht „Speisen“ in Produkte und Preise, Anzeige im Verzehrbuch): Preise wie bisher, dazu je Produkt
 * Anzeigegruppe, Bild (Foto hochladen oder aus Immich – das Portal speichert eine kleine Vorschau), Reihenfolge,
 * Beilagen/Extras, ausverkauft und wo es erscheint. Gruppen und Auswahlen (Beilage, Extras) werden hier verwaltet.
 * Getränke: Bezeichnung und Mitgliederpreis kommen aus der Clubhausabrechnung, alles andere geht auch hier.
 */
export type Aktion = (fn: () => Promise<unknown>, meldung?: string) => Promise<boolean>;
interface Form {
  prod_key: string | null; rubrik: Rubrik; text: string; preis: string; preis_gast: string; ab: string;
  gruppe_id: number | null; reihenfolge: string; ausverkauft: boolean; theke: boolean; mein_verzehr: boolean; auswahlen: number[]; bild: string | null;
}
const n = (s: string) => zahlLesen(s) ?? 0;
const komma = (x: number) => String(x).replace('.', ',');

export function Preise({ admin, busy, neu, aktion }: { admin: boolean; busy: boolean; neu: number; aktion: Aktion }) {
  const [liste, setListe] = useState<Preisliste | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [gruppenOffen, setGruppenOffen] = useState(false);
  const [auswahlOffen, setAuswahlOffen] = useState(false);
  const [stand, setStand] = useState(0);
  useEffect(() => { api.get<Preisliste>(`${VZ}/preisliste`).then(setListe).catch(() => setListe(null)); }, [neu, stand]);
  const neuLaden = () => setStand((x) => x + 1);
  const gruppeVon = (p: Produkt) => (liste ? gruppenMitProdukten(liste, [p])[0]?.gruppe : undefined);
  const zeilen = liste ? gruppenMitProdukten(liste, liste.produkte).flatMap((g) => g.produkte) : [];
  const bearbeiten = (p: Produkt) => setF({
    prod_key: p.prod_key, rubrik: p.rubrik, text: p.text, preis: komma(p.preis), preis_gast: p.preis_gast != null ? komma(p.preis_gast) : '', ab: isoHeute(),
    gruppe_id: p.gruppe_id ?? null, reihenfolge: String(p.reihenfolge ?? 0), ausverkauft: !!p.ausverkauft, theke: p.theke !== false, mein_verzehr: p.mein_verzehr !== false,
    auswahlen: p.auswahlen ?? [], bild: p.bild ?? null,
  });
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: '', id: 'bild', width: 64, disableSortBy: true, Cell: ({ row }: Cell) => {
      const p: Produkt = row.original;
      return p.bild ? <img src={BILD(p.bild)} alt="" className="portal-vz__mini" /> : <span className="portal-vz__mini portal-vz__mini--leer" aria-hidden>{gruppeVon(p)?.symbol || '·'}</span>;
    } },
    { Header: 'Gruppe', id: 'gruppe', width: 150, accessor: (p: Record<string, unknown>) => gruppeVon(p as unknown as Produkt)?.name ?? '' },
    { Header: 'Produkt', accessor: 'text', minWidth: 180, Cell: ({ row }: Cell) => {
      const p: Produkt = row.original;
      const extra = [p.ausverkauft && 'ausverkauft', p.theke === false && 'nicht an der Theke', p.mein_verzehr === false && 'nicht in Mein Verzehr', (p.auswahlen?.length ?? 0) > 0 && 'mit Auswahl'].filter(Boolean);
      return <span>{p.text}{extra.length ? <span className="portal-muted"> · {extra.join(' · ')}</span> : null}</span>;
    } },
    { Header: 'Preis Mitglied', accessor: 'preis', width: 120, hAlign: 'End', Cell: ({ value }: Cell) => eur(value) },
    { Header: 'Preis Gast', accessor: 'preis_gast', width: 120, hAlign: 'End', Cell: ({ row }: Cell) => (row.original.preis_gast != null ? eur(row.original.preis_gast) : <span className="portal-muted">wie Mitglied</span>) },
    { Header: 'Gültig ab', accessor: 'valid_from', width: 100, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Schlüssel', accessor: 'prod_key', width: 85 },
    ...(admin ? [{
      Header: '', id: 'akt', width: 100, disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const p: Produkt = row.original;
        return (
          <span style={{ display: 'inline-flex', gap: '0.25rem' }}>
            <Button icon="edit" design="Transparent" tooltip="Bearbeiten (Preis, Bild, Gruppe, Auswahl)" disabled={busy} onClick={() => bearbeiten(p)} />
            {p.rubrik !== 'G' && <Button icon="delete" design="Transparent" tooltip="Produkt beenden (ab heute)" disabled={busy} onClick={() => aktion(() => api.post(`${VZ}/produkte/beenden`, { prod_key: p.prod_key, ab: isoHeute() }), 'Produkt beendet.')} />}
          </span>
        );
      },
    } as AnalyticalTableColumnDefinition] : []),
  ];

  async function speichern(form: Form) {
    const alt = form.prod_key ? liste?.produkte.find((p) => p.prod_key === form.prod_key) : null;
    const preisGeaendert = !alt || alt.text !== form.text || alt.preis !== n(form.preis) || (alt.preis_gast ?? null) !== (form.preis_gast.trim() ? n(form.preis_gast) : null) || form.ab !== isoHeute();
    let key = form.prod_key;
    const ok = await aktion(async () => {
      if (preisGeaendert) key = (await api.put<{ prod_key: string }>(`${VZ}/produkte`, { prod_key: form.prod_key, rubrik: form.rubrik, text: form.text, preis: n(form.preis), preis_gast: form.preis_gast.trim() ? n(form.preis_gast) : null, ab: form.ab })).prod_key;
      await api.put(`${VZ}/artikel/${key}`, { gruppe_id: form.gruppe_id, reihenfolge: Math.max(0, Math.round(n(form.reihenfolge))), ausverkauft: form.ausverkauft, theke: form.theke, mein_verzehr: form.mein_verzehr, auswahlen: form.auswahlen });
    }, 'Produkt gespeichert.');
    if (ok) setF(null);
  }

  return (
    <>
      <MessageStrip design="Information" hideCloseButton style={{ margin: '0.75rem 0' }}>
        Getränke und ihre Mitgliederpreise stehen in der Sicht „Getränke“ von „Produkte und Preise“. Hier: Speisen und Sonstiges, Gästepreise sowie für alle Produkte
        Bild, Gruppe und Reihenfolge an der Theke und Beilagen/Extras.
      </MessageStrip>
      {!liste ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <Section title="Sortiment (aktuell gültig)" count={liste.produkte.length} flush actions={admin && (
          <span style={{ display: 'inline-flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <Button icon="group-2" onClick={() => setGruppenOffen(true)}>Gruppen</Button>
            <Button icon="list" onClick={() => setAuswahlOffen(true)}>Beilagen und Extras</Button>
            <Button icon="add" design="Emphasized" onClick={() => setF({ prod_key: null, rubrik: 'S', text: '', preis: '', preis_gast: '', ab: isoHeute(), gruppe_id: null, reihenfolge: '0', ausverkauft: false, theke: true, mein_verzehr: true, auswahlen: [], bild: null })}>Speise / Sonstiges anlegen</Button>
          </span>
        )}>
          <ResponsiveTable columns={columns} data={zeilen} visibleRows={Math.min(Math.max(zeilen.length, 1), 30)} noDataText="Keine Produkte" />
        </Section>
      )}
      {f && liste && <ProduktDialog f={f} setF={setF} liste={liste} busy={busy} aktion={aktion} onSpeichern={() => speichern(f)} onBild={neuLaden} />}
      {gruppenOffen && liste && <GruppenDialog gruppen={liste.gruppen ?? []} busy={busy} aktion={aktion} onClose={() => { setGruppenOffen(false); neuLaden(); }} onNeu={neuLaden} />}
      {auswahlOffen && liste && <AuswahlenDialog auswahlen={liste.auswahlen ?? []} busy={busy} aktion={aktion} onClose={() => { setAuswahlOffen(false); neuLaden(); }} onNeu={neuLaden} />}
    </>
  );
}

function ProduktDialog({ f, setF, liste, busy, aktion, onSpeichern, onBild }: {
  f: Form; setF: (f: Form | null) => void; liste: Preisliste; busy: boolean; aktion: Aktion; onSpeichern: () => void; onBild: () => void;
}) {
  const datei = useRef<HTMLInputElement>(null);
  const [immich, setImmich] = useState(false);
  const [vorschau, setVorschau] = useState<string | null>(f.bild ? BILD(f.bild) : null);
  const gruppen = liste.gruppen ?? [];
  const standard = gruppen.find((g) => g.rubrik === f.rubrik);
  async function hochladen(file: File) {
    const foto = await fotoVerkleinern(file, 400).catch((e: Error) => { aktion(() => Promise.reject(e)); return null; });
    if (!foto) return;
    if (await aktion(() => api.put(`${VZ}/artikel/${f.prod_key}/bild`, { data: foto.data }), 'Bild gespeichert.')) { setVorschau(foto.data); onBild(); }
  }
  return createPortal(
    <Dialog open stretch={istKlein()} headerText={f.prod_key ? `${f.text} bearbeiten` : 'Produkt anlegen'} onClose={() => setF(null)}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy || !f.text.trim() || !(n(f.preis) > 0)} onClick={onSpeichern}>Speichern</Button><Button onClick={() => setF(null)}>Abbrechen</Button></>} />}>
      <div className="portal-vz__form portal-vz__produktform">
        <div className="portal-vz__bildfeld">
          <span className="portal-vz__bildvorschau">{vorschau ? <img src={vorschau} alt="" /> : <span aria-hidden>{(gruppen.find((g) => g.id === f.gruppe_id) ?? standard)?.symbol || '🍽️'}</span>}</span>
          <div className="portal-vz__feld" style={{ flex: 1 }}>
            <Label>Bild an der Theke</Label>
            {f.prod_key ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                <Button icon="camera" disabled={busy} onClick={() => datei.current?.click()}>Foto hochladen</Button>
                <Button icon="picture" disabled={busy} onClick={() => setImmich(true)}>Aus Immich wählen</Button>
                {vorschau && <Button icon="delete" design="Transparent" disabled={busy} onClick={async () => { if (await aktion(() => api.del(`${VZ}/artikel/${f.prod_key}/bild`), 'Bild entfernt.')) { setVorschau(null); onBild(); } }}>Entfernen</Button>}
                <input ref={datei} type="file" accept="image/*" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) hochladen(x); }} />
              </div>
            ) : <Text className="portal-muted portal-small">Ein Bild kannst du nach dem Anlegen hinzufügen.</Text>}
            <Text className="portal-muted portal-small">Ohne Bild zeigt die Kachel das Symbol der Gruppe. Das Portal speichert nur eine kleine Vorschau.</Text>
          </div>
        </div>
        {!f.prod_key && (
          <div className="portal-vz__feld"><Label>Rubrik (Buchhaltung)</Label>
            <Select style={{ width: '100%' }} onChange={(e) => setF({ ...f, rubrik: (e.detail.selectedOption as HTMLElement).dataset.v as Rubrik })}>
              <Option data-v="S" selected={f.rubrik === 'S'}>Speisen</Option><Option data-v="X" selected={f.rubrik === 'X'}>Sonstiges</Option>
            </Select>
          </div>
        )}
        <div className="portal-vz__feld"><Label required>Bezeichnung</Label><Input value={f.text} disabled={f.rubrik === 'G'} onInput={(e) => setF({ ...f, text: e.target.value })} style={{ width: '100%' }} /></div>
        <div className="portal-vz__aktionen">
          <div className="portal-vz__feld"><Label required>Preis Mitglied €</Label><Input value={f.preis} disabled={f.rubrik === 'G'} inputMode="decimal" onInput={(e) => setF({ ...f, preis: e.target.value })} style={{ width: '100%' }} /></div>
          <div className="portal-vz__feld"><Label>Preis Gast € (leer = wie Mitglied)</Label><Input value={f.preis_gast} inputMode="decimal" onInput={(e) => setF({ ...f, preis_gast: e.target.value })} style={{ width: '100%' }} /></div>
        </div>
        <div className="portal-vz__feld"><Label>Neuer Preis gültig ab</Label><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.ab} minDate={isoHeute()} onChange={(e) => e.detail.value && setF({ ...f, ab: e.detail.value })} style={{ width: '100%' }} /></div>
        {f.rubrik === 'G' && <Text className="portal-muted portal-small">Bei Getränken kommen Bezeichnung und Mitgliederpreis aus der Clubhausabrechnung.</Text>}
        <div className="portal-vz__aktionen">
          <div className="portal-vz__feld"><Label>Gruppe an der Theke</Label>
            <Select style={{ width: '100%' }} onChange={(e) => { const v = (e.detail.selectedOption as HTMLElement).dataset.v ?? ''; setF({ ...f, gruppe_id: v ? Number(v) : null }); }}>
              <Option data-v="" selected={f.gruppe_id == null}>{standard ? `${standard.symbol} ${standard.name} (Standard)` : 'Standard der Rubrik'}</Option>
              {gruppen.filter((g) => g.id !== standard?.id).map((g) => <Option key={g.id} data-v={String(g.id)} selected={f.gruppe_id === g.id}>{g.symbol} {g.name}</Option>)}
            </Select>
          </div>
          <div className="portal-vz__feld"><Label>Reihenfolge in der Gruppe</Label><Input value={f.reihenfolge} inputMode="numeric" onInput={(e) => setF({ ...f, reihenfolge: e.target.value })} style={{ width: '100%' }} placeholder="0 = nach Name" /></div>
        </div>
        {(liste.auswahlen ?? []).length > 0 && (
          <div className="portal-vz__feld"><Label>Beilagen und Extras (beim Antippen wählen)</Label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 1rem' }}>
              {(liste.auswahlen ?? []).map((a) => (
                <CheckBox key={a.id} text={a.name} checked={f.auswahlen.includes(a.id)} onChange={(e) => setF({ ...f, auswahlen: e.target.checked ? [...f.auswahlen, a.id] : f.auswahlen.filter((x) => x !== a.id) })} />
              ))}
            </div>
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 1rem' }}>
          <CheckBox text="An der Theke zeigen" checked={f.theke} onChange={(e) => setF({ ...f, theke: e.target.checked })} />
          <CheckBox text="In „Mein Verzehr“ zeigen" checked={f.mein_verzehr} onChange={(e) => setF({ ...f, mein_verzehr: e.target.checked })} />
          <CheckBox text="Ausverkauft" checked={f.ausverkauft} onChange={(e) => setF({ ...f, ausverkauft: e.target.checked })} />
        </div>
      </div>
      {immich && <ImmichAuswahl hinweis="Das Portal speichert eine kleine Vorschau als Bild des Produkts; das Foto bleibt in Immich." onClose={() => setImmich(false)}
                                onWahl={async (foto) => { setImmich(false); if (await aktion(() => api.post(`${VZ}/artikel/${f.prod_key}/bild/immich`, { id: foto.id }), 'Bild aus Immich übernommen.')) { setVorschau(`${BILD(`bild/${f.prod_key}`)}?v=${Date.now()}`); onBild(); } }} />}
    </Dialog>,
    document.body,
  );
}

/** Gruppen an der Theke: Name, Symbol (ein Emoji), Reihenfolge; Standardgruppen der Rubriken lassen sich nicht löschen */
function GruppenDialog({ gruppen, busy, aktion, onClose, onNeu }: { gruppen: Gruppe[]; busy: boolean; aktion: Aktion; onClose: () => void; onNeu: () => void }) {
  const [liste, setListe] = useState(gruppen);
  const [neu, setNeu] = useState({ name: '', symbol: '' });
  useEffect(() => setListe(gruppen), [gruppen]);
  const schieben = async (i: number, d: -1 | 1) => {
    const l = [...liste]; const [x] = l.splice(i, 1); l.splice(i + d, 0, x); setListe(l);
    if (await aktion(() => api.post(`${VZ}/gruppen/reihenfolge`, { ids: l.map((g) => g.id) }))) onNeu();
  };
  const sichern = async (g: { id?: number; name: string; symbol: string }) => { if (await aktion(() => api.post(`${VZ}/gruppen`, g), 'Gruppe gespeichert.')) onNeu(); };
  return createPortal(
    <Dialog open stretch={istKlein()} headerText="Gruppen an der Theke" onClose={onClose} footer={<FussLeiste endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      <div className="portal-vz__form" style={{ maxWidth: '34rem' }}>
        <Text className="portal-muted portal-small">Die Gruppen sind nur für die Anzeige (Reiter an der Theke und in „Mein Verzehr“). Die Buchhaltung bleibt bei den Rubriken Getränke, Speisen, Sonstiges.</Text>
        {liste.map((g, i) => (
          <div key={g.id} className="portal-vz__gruppenzeile">
            <Input value={g.symbol} style={{ width: '4rem' }} accessibleName="Symbol" onInput={(e) => setListe(liste.map((x) => (x.id === g.id ? { ...x, symbol: e.target.value } : x)))} onChange={() => sichern(g)} />
            <Input value={g.name} style={{ flex: 1 }} accessibleName="Name" onInput={(e) => setListe(liste.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x)))} onChange={() => sichern(g)} />
            <Button icon="navigation-up-arrow" design="Transparent" tooltip="nach oben" disabled={busy || i === 0} onClick={() => schieben(i, -1)} />
            <Button icon="navigation-down-arrow" design="Transparent" tooltip="nach unten" disabled={busy || i === liste.length - 1} onClick={() => schieben(i, 1)} />
            <Button icon="delete" design="Transparent" tooltip={g.rubrik ? 'Standardgruppe – nur umbenennen' : 'Gruppe löschen (Produkte fallen in die Standardgruppe)'} disabled={busy || !!g.rubrik}
                    onClick={async () => { if (await aktion(() => api.del(`${VZ}/gruppen/${g.id}`), 'Gruppe gelöscht.')) onNeu(); }} />
          </div>
        ))}
        <div className="portal-vz__gruppenzeile">
          <Input value={neu.symbol} placeholder="Emoji" style={{ width: '4rem' }} accessibleName="Symbol der neuen Gruppe" onInput={(e) => setNeu({ ...neu, symbol: e.target.value })} />
          <Input value={neu.name} placeholder="Neue Gruppe, z. B. Bier" style={{ flex: 1 }} accessibleName="Name der neuen Gruppe" onInput={(e) => setNeu({ ...neu, name: e.target.value })} />
          <Button icon="add" disabled={busy || !neu.name.trim() || !neu.symbol.trim()} tooltip={neu.symbol.trim() ? undefined : 'Erst ein Symbol (Emoji) eintragen'}
                  onClick={async () => { await sichern(neu); setNeu({ name: '', symbol: '' }); }}>Hinzufügen</Button>
        </div>
        <div className="portal-vz__gruppenzeile" aria-label="Symbol übernehmen">
          {['🍺', '🍻', '🍷', '🥂', '🥤', '🧃', '☕', '🍽️', '🍟', '🌭', '🍦', '🎾'].map((e) => (
            <Button key={e} design="Transparent" tooltip={`${e} als Symbol der neuen Gruppe`} onClick={() => setNeu({ ...neu, symbol: e })}>{e}</Button>
          ))}
        </div>
        <Text className="portal-muted portal-small">Symbol ist Pflicht: antippen oder ein Emoji eintippen (Windows: Win + Punkt, Mac: Ctrl + Cmd + Leertaste).</Text>
      </div>
    </Dialog>,
    document.body,
  );
}

/** Auswahlgruppen für Speisen: z. B. „Beilage“ (genau eine) oder „Extras“ (beliebig), je Option mit Aufpreis */
function AuswahlenDialog({ auswahlen, busy, aktion, onClose, onNeu }: { auswahlen: Auswahl[]; busy: boolean; aktion: Aktion; onClose: () => void; onNeu: () => void }) {
  type F = { id: number | null; name: string; pflicht: boolean; mehrfach: boolean; optionen: { id: number | null; text: string; aufpreis: string }[] };
  const [f, setF] = useState<F | null>(null);
  const leer: F = { id: null, name: '', pflicht: false, mehrfach: true, optionen: [{ id: null, text: '', aufpreis: '' }] };
  const aus = (a: Auswahl): F => ({ id: a.id, name: a.name, pflicht: a.pflicht, mehrfach: a.mehrfach, optionen: a.optionen.map((o) => ({ id: o.id, text: o.text, aufpreis: o.aufpreis ? komma(o.aufpreis) : '' })) });
  const art = (a: { pflicht: boolean; mehrfach: boolean }) => (a.mehrfach ? (a.pflicht ? 'mindestens eine' : 'beliebig viele') : a.pflicht ? 'genau eine' : 'höchstens eine');
  return createPortal(
    <Dialog open stretch={istKlein()} headerText="Beilagen und Extras" onClose={onClose}
            footer={<FussLeiste endContent={f ? <>
              <Button design="Emphasized" disabled={busy || !f.name.trim() || !f.optionen.some((o) => o.text.trim())} onClick={async () => {
                if (await aktion(() => api.post(`${VZ}/auswahlen`, { ...f, optionen: f.optionen.filter((o) => o.text.trim()).map((o) => ({ id: o.id, text: o.text, aufpreis: n(o.aufpreis) })) }), 'Auswahl gespeichert.')) { setF(null); onNeu(); }
              }}>Speichern</Button><Button onClick={() => setF(null)}>Zurück</Button></> : <Button onClick={onClose}>Schließen</Button>} />}>
      <div className="portal-vz__form" style={{ maxWidth: '34rem' }}>
        {!f ? (
          <>
            <Text className="portal-muted portal-small">Eine Auswahl ordnest du im Produkt zu. Beim Antippen an der Theke öffnet sich dann die Wahl; Aufpreise kommen auf den Preis der Position.</Text>
            {auswahlen.map((a) => (
              <div key={a.id} className="portal-vz__gruppenzeile">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{a.name} <span className="portal-muted" style={{ fontWeight: 400 }}>· {art(a)}</span></div>
                  <div className="portal-muted portal-small">{a.optionen.map((o) => `${o.text}${o.aufpreis ? ` +${eur(o.aufpreis)}` : ''}`).join(' · ')}</div>
                </div>
                <Button icon="edit" design="Transparent" tooltip="Bearbeiten" disabled={busy} onClick={() => setF(aus(a))} />
                <Button icon="delete" design="Transparent" tooltip="Löschen" disabled={busy} onClick={async () => { if (await aktion(() => api.del(`${VZ}/auswahlen/${a.id}`), 'Auswahl gelöscht.')) onNeu(); }} />
              </div>
            ))}
            {!auswahlen.length && <Text className="portal-muted">Noch keine Auswahl angelegt – z. B. „Beilage“ mit Brötchen und Pommes.</Text>}
            <Button icon="add" style={{ alignSelf: 'flex-start' }} onClick={() => setF(leer)}>Auswahl anlegen</Button>
          </>
        ) : (
          <>
            <div className="portal-vz__feld"><Label required>Name</Label><Input value={f.name} placeholder="z. B. Beilage, Soße, Extras" onInput={(e) => setF({ ...f, name: e.target.value })} style={{ width: '100%' }} /></div>
            <div className="portal-vz__feld"><Label>Wie viele dürfen gewählt werden?</Label>
              <Select style={{ width: '100%' }} onChange={(e) => { const v = (e.detail.selectedOption as HTMLElement).dataset.v!; setF({ ...f, pflicht: v.startsWith('P'), mehrfach: v.endsWith('M') }); }}>
                <Option data-v="P1" selected={f.pflicht && !f.mehrfach}>genau eine (Pflicht, z. B. Beilage)</Option>
                <Option data-v="O1" selected={!f.pflicht && !f.mehrfach}>höchstens eine</Option>
                <Option data-v="OM" selected={!f.pflicht && f.mehrfach}>beliebig viele (z. B. Extras)</Option>
                <Option data-v="PM" selected={f.pflicht && f.mehrfach}>mindestens eine</Option>
              </Select>
            </div>
            <Label>Optionen</Label>
            {f.optionen.map((o, i) => (
              <div key={i} className="portal-vz__gruppenzeile">
                <Input value={o.text} placeholder="z. B. Pommes" style={{ flex: 1 }} accessibleName={`Option ${i + 1}`} onInput={(e) => setF({ ...f, optionen: f.optionen.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
                <Input value={o.aufpreis} placeholder="Aufpreis €" inputMode="decimal" style={{ width: '7rem' }} accessibleName={`Aufpreis Option ${i + 1}`} onInput={(e) => setF({ ...f, optionen: f.optionen.map((x, j) => (j === i ? { ...x, aufpreis: e.target.value } : x)) })} />
                <Button icon="delete" design="Transparent" tooltip="Option entfernen" onClick={() => setF({ ...f, optionen: f.optionen.filter((_, j) => j !== i) })} />
              </div>
            ))}
            <Button icon="add" design="Transparent" style={{ alignSelf: 'flex-start' }} onClick={() => setF({ ...f, optionen: [...f.optionen, { id: null, text: '', aufpreis: '' }] })}>Option hinzufügen</Button>
          </>
        )}
      </div>
    </Dialog>,
    document.body,
  );
}
