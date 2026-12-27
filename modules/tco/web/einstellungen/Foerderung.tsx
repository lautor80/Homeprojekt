import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, CheckBox, Dialog, Input, MessageStrip, ObjectStatus, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { Empty, Section } from '@core/components/Section';
import { api } from '@core/api';
import { dateiLesen } from '@core/datei';
import { toast } from '@core/toast';
import { TCO, dat, herunterladen } from '../util';
import '../haushalt/haushalt.css';
import '../projekte/projekte.css';
import { FoerderTexte } from './FoerderTexte';

/**
 * Kapitel „Förderung“ (docs/tco/foerderung.md): Förderstellen (Empfänger der Anträge), die Texte der Schreiben
 * (Textbausteine für PDF und Word im TCO-Layout, FoerderTexte.tsx) und eigene Word-Vorlagen, z. B. Formulare einer
 * Förderstelle. Eigene Vorlagen sind normale Word-Dateien mit Platzhaltern wie {{verein.name}} – dieselbe Schreibweise wie
 * in den Texten der Schreiben. Die früheren Word-Vorlagen des Vereins stehen als Ausgangspunkt zum Herunterladen bereit.
 */
type Art = 'ANTRAG' | 'NACHWEIS' | 'FREI';
interface Stelle {
  id: number; name: string; abteilung: string | null; anrede: '' | 'HERR' | 'FRAU'; ansprechpartner: string | null; strasse: string | null; plz_ort: string | null;
  email: string | null; telefon: string | null; notiz: string | null; aktiv: boolean; verwendet: number;
}
interface Vorlage { key: string; name: string; art: Art; stelle_id: number | null; dateiname: string; mitgeliefert: boolean; aktiv: boolean; hochgeladen_am: string | null; hochgeladen_von: string | null; platzhalter?: string[]; unbekannt?: string[] }
interface Platzhalter { name: string; text: string; gruppe: string; art: string }
type SE = Omit<Stelle, 'verwendet' | 'id'> & { id: number | null };
const leer: SE = { id: null, name: '', abteilung: '', anrede: '', ansprechpartner: '', strasse: '', plz_ort: '', email: '', telefon: '', notiz: '', aktiv: true };
const F = `${TCO}/foerderung`;
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function FoerderungKapitel() {
  const [stellen, setStellen] = useState<Stelle[] | null>(null);
  const [v, setV] = useState<{ vorlagen: Vorlage[]; platzhalter: Platzhalter[]; arten: Record<Art, string> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [se, setSe] = useState<SE | null>(null);
  const [weg, setWeg] = useState<{ art: 'stelle' | 'vorlage'; id: string; name: string } | null>(null);
  const [neu, setNeu] = useState<{ name: string; art: Art; stelle_id: number | null; datei: File | null } | null>(null);
  const [hilfe, setHilfe] = useState(false);
  const datei = useRef<HTMLInputElement>(null);

  const laden = useCallback(async () => {
    try {
      const [s, x] = await Promise.all([api.get<{ stellen: Stelle[] }>(`${F}/stellen`), api.get<{ vorlagen: Vorlage[]; platzhalter: Platzhalter[]; arten: Record<Art, string> }>(`${F}/vorlagen`)]);
      setStellen(s.stellen); setV(x);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { laden(); }, [laden]);

  async function tun(fn: () => Promise<{ text?: string }>, danach?: () => void) {
    setBusy(true); setError(null);
    try { const r = await fn(); if (r.text) toast(r.text, 5000); await laden(); danach?.(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const stelleName = (id: number | null) => { const s = stellen?.find((x) => x.id === id); return s ? [s.name, s.abteilung].filter(Boolean).join(', ') : 'alle Förderstellen'; };
  const gruppen = useMemo(() => {
    const m = new Map<string, Platzhalter[]>();
    for (const p of v?.platzhalter ?? []) m.set(p.gruppe, [...(m.get(p.gruppe) ?? []), p]);
    return [...m];
  }, [v]);

  if (!stellen || !v) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;
  const feld = (label: string, k: keyof SE, max = 200) => se && (
    <label className="hh-feld" style={{ flex: '1 1 14rem' }}><span>{label}</span>
      <Input value={String(se[k] ?? '')} maxlength={max} onInput={(ev) => setSe({ ...se, [k]: ev.target.value })} /></label>
  );

  return (
    <>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '1rem' }}>
        Im Projekt (Reiter „Förderung“) wählst du die Förderstelle und erstellst Antrag oder Verwendungsnachweis als PDF im Vereinslayout (oder als Word-Datei).
        Das Portal setzt alle Daten ein, die es kennt; fehlende Stellen sind gelb markiert. Den festen Wortlaut pflegst du hier unter „Texte der Schreiben“,
        Vereinsangaben wie Vereinszweck, Vereinsregister und Sportanlage unter „Verein und Bank“, Bescheide und Satzung unter „Vereinsunterlagen“.
      </MessageStrip>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}

      <Section title="Förderstellen" count={stellen.length} flush
               actions={<Button design="Transparent" icon="add" disabled={busy} onClick={() => setSe({ ...leer })}>Förderstelle</Button>}>
        {stellen.length === 0 ? <Empty>Noch keine Förderstelle.</Empty> : (
          <div className="hh-roll">
            <table className="hh-tab">
              <thead><tr><th>Förderstelle</th><th>Anschrift</th><th>Ansprechpartner</th><th className="z">Förderungen</th><th /></tr></thead>
              <tbody>
                {stellen.map((s) => (
                  <tr key={s.id}>
                    <td className="name"><b>{s.name}</b><small>{s.abteilung ?? ''}{!s.aktiv && <> <ObjectStatus state="None">nicht mehr aktiv</ObjectStatus></>}</small></td>
                    <td>{[s.strasse, s.plz_ort].filter(Boolean).join(', ') || <span className="portal-muted">fehlt</span>}</td>
                    <td>{[s.anrede === 'HERR' ? 'Herr' : s.anrede === 'FRAU' ? 'Frau' : '', s.ansprechpartner].filter(Boolean).join(' ') || '–'}</td>
                    <td className="z">{s.verwendet}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <Button design="Transparent" icon="edit" tooltip="Bearbeiten" onClick={() => setSe({ ...s, abteilung: s.abteilung ?? '', ansprechpartner: s.ansprechpartner ?? '', strasse: s.strasse ?? '', plz_ort: s.plz_ort ?? '', email: s.email ?? '', telefon: s.telefon ?? '', notiz: s.notiz ?? '' })} />
                      <Button design="Transparent" icon="delete" tooltip={s.verwendet ? 'Wird verwendet – bitte auf „nicht mehr aktiv“ setzen' : 'Löschen'} disabled={busy || s.verwendet > 0}
                              onClick={() => setWeg({ art: 'stelle', id: String(s.id), name: s.name })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <FoerderTexte stellen={stellen} onPlatzhalter={() => setHilfe(true)} />

      <Section title="Eigene Word-Vorlagen" count={v.vorlagen.filter((x) => !x.mitgeliefert).length} flush
               status={<Text className="portal-muted portal-small">für Formulare einer Förderstelle – sonst entstehen die Schreiben aus den Texten oben</Text>}
               actions={<>
                 <Button design="Transparent" icon="hint" onClick={() => setHilfe(true)}>Platzhalter</Button>
                 <Button design="Transparent" icon="upload" disabled={busy} onClick={() => setNeu({ name: '', art: 'ANTRAG', stelle_id: null, datei: null })}>Eigene Vorlage hochladen</Button>
               </>}>
        <div className="hh-roll">
          <table className="hh-tab">
            <thead><tr><th>Vorlage</th><th>Art</th><th>für</th><th>Platzhalter</th><th /></tr></thead>
            <tbody>
              {v.vorlagen.map((x) => (
                <tr key={x.key}>
                  <td className="name"><b>{x.name}</b><small>{x.mitgeliefert ? 'mitgeliefert – zum Herunterladen als Ausgangspunkt für eine eigene Vorlage' : `${x.dateiname} · ${x.hochgeladen_von ?? ''}, ${dat((x.hochgeladen_am ?? '').slice(0, 10))}${x.aktiv ? '' : ' · nicht aktiv'}`}</small></td>
                  <td>{v.arten[x.art]}</td>
                  <td>{stelleName(x.stelle_id)}</td>
                  <td>{x.platzhalter?.length ?? 0}{x.unbekannt?.length ? <> · <ObjectStatus state="Critical">unbekannt: {x.unbekannt.join(', ')}</ObjectStatus></> : ''}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <Button design="Transparent" icon="download" tooltip="Herunterladen (als Ausgangspunkt für eine eigene Vorlage)"
                            onClick={() => api.get<{ name: string; datei: string; mime: string }>(`${F}/vorlagen/${encodeURIComponent(x.key)}/datei`).then((r) => herunterladen(r.name, r.datei, r.mime || DOCX)).catch((e) => setError((e as Error).message))} />
                    {!x.mitgeliefert && <>
                      <Button design="Transparent" icon={x.aktiv ? 'hide' : 'show'} tooltip={x.aktiv ? 'Nicht mehr anbieten' : 'Wieder anbieten'} disabled={busy}
                              onClick={() => tun(() => api.put(`${F}/vorlagen/${x.key}`, { name: x.name, art: x.art, stelle_id: x.stelle_id, aktiv: !x.aktiv }))} />
                      <Button design="Transparent" icon="delete" tooltip="Löschen" disabled={busy} onClick={() => setWeg({ art: 'vorlage', id: x.key, name: x.name })} />
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Dialog open={!!se} headerText={se?.id ? 'Förderstelle bearbeiten' : 'Neue Förderstelle'} onClose={() => setSe(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" disabled={busy || !se?.name.trim()}
                        onClick={() => { if (!se) return; const { id, ...b } = se; tun(() => (id ? api.put(`${F}/stellen/${id}`, b) : api.post(`${F}/stellen`, b)), () => setSe(null)); }}>Sichern</Button>
                <Button onClick={() => setSe(null)}>Abbrechen</Button>
              </>} />}>
        {se && (
          <div className="hh-dialog" style={{ width: 'min(40rem, 90vw)' }}>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>{feld('Name (Behörde, Verband)', 'name')}{feld('Abteilung, Kommission', 'abteilung')}</div>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              <label className="hh-feld" style={{ flex: '0 0 8rem' }}><span>Anrede</span>
                <Select onChange={(ev) => setSe({ ...se, anrede: ((ev.detail.selectedOption as HTMLElement).dataset.k ?? '') as SE['anrede'] })}>
                  <Option data-k="" selected={!se.anrede}>–</Option><Option data-k="HERR" selected={se.anrede === 'HERR'}>Herr</Option><Option data-k="FRAU" selected={se.anrede === 'FRAU'}>Frau</Option>
                </Select></label>
              {feld('Ansprechpartner', 'ansprechpartner', 120)}
            </div>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>{feld('Straße', 'strasse', 120)}{feld('PLZ und Ort', 'plz_ort', 120)}</div>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>{feld('E-Mail', 'email')}{feld('Telefon', 'telefon', 60)}</div>
            <label className="hh-feld"><span>Notiz (z. B. Fristen, Formvorschriften)</span>
              <TextArea rows={2} growing value={se.notiz ?? ''} maxlength={2000} onInput={(ev) => setSe({ ...se, notiz: ev.target.value })} /></label>
            <CheckBox text="aktiv (bei neuen Förderungen auswählbar)" checked={se.aktiv} onChange={(ev) => setSe({ ...se, aktiv: ev.target.checked })} />
          </div>
        )}
      </Dialog>

      <Dialog open={!!neu} headerText="Eigene Word-Vorlage hochladen" onClose={() => setNeu(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" disabled={busy || !neu?.name.trim() || !neu?.datei}
                        onClick={() => { const n = neu; if (!n?.datei) return; const f = n.datei;
                          tun(async () => api.post<{ text: string }>(`${F}/vorlagen`, { name: n.name, art: n.art, stelle_id: n.stelle_id, dateiname: f.name, data: await dateiLesen(f) }), () => setNeu(null)); }}>Hochladen</Button>
                <Button onClick={() => setNeu(null)}>Abbrechen</Button>
              </>} />}>
        {neu && (
          <div className="hh-dialog" style={{ width: 'min(36rem, 90vw)' }}>
            <Text className="portal-muted">Am einfachsten eine mitgelieferte Vorlage herunterladen, in Word anpassen und wieder hochladen. Platzhalter wie {'{{verein.name}}'} setzt das Portal ein; Tabellen- und Listen-Platzhalter müssen allein in einer Zeile stehen.</Text>
            <label className="hh-feld"><span>Name</span><Input value={neu.name} maxlength={200} placeholder="z. B. Antrag LSVS Sportstättenbau" onInput={(ev) => setNeu({ ...neu, name: ev.target.value })} /></label>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              <label className="hh-feld" style={{ flex: '1 1 10rem' }}><span>Art</span>
                <Select onChange={(ev) => setNeu({ ...neu, art: (ev.detail.selectedOption as HTMLElement).dataset.k as Art })}>
                  {(Object.keys(v.arten) as Art[]).map((k) => <Option key={k} data-k={k} selected={neu.art === k}>{v.arten[k]}</Option>)}
                </Select></label>
              <label className="hh-feld" style={{ flex: '2 1 14rem' }}><span>nur für Förderstelle</span>
                <Select onChange={(ev) => { const k = (ev.detail.selectedOption as HTMLElement).dataset.k; setNeu({ ...neu, stelle_id: k ? Number(k) : null }); }}>
                  <Option data-k="" selected={neu.stelle_id === null}>alle Förderstellen</Option>
                  {stellen.filter((s) => s.aktiv).map((s) => <Option key={s.id} data-k={s.id} selected={neu.stelle_id === s.id}>{[s.name, s.abteilung].filter(Boolean).join(', ')}</Option>)}
                </Select></label>
            </div>
            <div className="hh-leiste" style={{ paddingBottom: 0, alignItems: 'center' }}>
              <Button icon="attachment" onClick={() => datei.current?.click()}>Word-Datei wählen</Button>
              <Text>{neu.datei ? neu.datei.name : 'noch keine Datei (.docx)'}</Text>
              <input ref={datei} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" style={{ display: 'none' }}
                     onChange={(ev) => { const f = ev.target.files?.[0] ?? null; ev.target.value = ''; setNeu({ ...neu, datei: f, name: neu.name || (f?.name.replace(/\.docx$/i, '') ?? '') }); }} />
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={hilfe} headerText="Platzhalter für Texte und Word-Vorlagen" onClose={() => setHilfe(false)}
              footer={<FussLeiste endContent={<Button onClick={() => setHilfe(false)}>Schließen</Button>} />}>
        {hilfe && (
          <div className="hh-dialog" style={{ width: 'min(48rem, 92vw)' }}>
            <Text className="portal-muted">In doppelten geschweiften Klammern in den Text bzw. die Word-Datei schreiben. „Tabelle“, „Liste“ und „Absätze“ müssen allein in einer Zeile bzw. einem Absatz stehen; sie werden zu einer Tabelle bzw. zu Aufzählungspunkten.</Text>
            {gruppen.map(([g, pp]) => (
              <div key={g}><h4>{g}</h4>
                <table className="hh-tab"><tbody>
                  {pp.map((p) => <tr key={p.name}><td style={{ whiteSpace: 'nowrap' }}><code>{`{{${p.name}}}`}</code></td><td>{p.text}</td><td className="portal-muted">{p.art === 'text' ? '' : p.art}</td></tr>)}
                </tbody></table>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      <ConfirmDialog open={!!weg} title={weg?.art === 'stelle' ? 'Förderstelle löschen' : 'Vorlage löschen'} confirmText="Löschen" danger
                     text={weg ? `„${weg.name}“ löschen?` : ''} onCancel={() => setWeg(null)}
                     onConfirm={() => { const w = weg; setWeg(null); if (w) tun(() => api.post(w.art === 'stelle' ? `${F}/stellen/${w.id}/loeschen` : `${F}/vorlagen/${w.id}/loeschen`, {})); }} />
    </>
  );
}
