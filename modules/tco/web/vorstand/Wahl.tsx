import { useCallback, useEffect, useState } from 'react';
import { Button, CheckBox, Input, Label, MessageStrip, ObjectStatus, StepInput, SuggestionItem, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { VS, type PersonWahl, type SitzungDetail } from './typen';
import { vorNach } from './namenSuche';

/**
 * Neuwahlen in der Generalversammlung als Blockwahl (Issue #806): Wahlvorschlag je Amt (vorbelegt aus der Vorstandsgruppe),
 * ein Wahlgang für den ganzen Vorstand, Einzelwahl auf Verlangen, Annahme, Übernahme in die Vorstandsgruppe.
 */
interface Ergebnis { ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: 'ANGENOMMEN' | 'ABGELEHNT' | null; nr: string | null }
interface Amt {
  id: number; amt: string; adrnr: string | null; name: string | null; bisher_name: string | null; einzel: boolean; eintrag_id: number | null;
  angenommen: boolean; annahme_text: string | null; ergebnis: Ergebnis | null; gewaehlt: boolean;
}
interface Wahl { id: number; status: 'ENTWURF' | 'ABSTIMMUNG' | 'UEBERNOMMEN'; wahlleiter: string | null; eintrag_id: number | null; block: Ergebnis | null; aemter: Amt[]; uebernommen_am: string | null; uebernommen_von: string | null }
interface Daten { moeglich: boolean; grund: string | null; wahl: Wahl | null; plan: { art: 'NEU' | 'ROLLE' | 'RAUS'; name: string; amt: string | null; bisher: string | null }[] }
type Zeile = { id: number | null; amt: string; adrnr: string | null; name: string; einzel: boolean };

const ergText = (e: Ergebnis | null) => (e && e.ja != null ? `${e.ja} Ja · ${e.nein ?? 0} Nein · ${e.enthaltung ?? 0} Enthaltung${e.nr ? ` (Beschluss ${e.nr})` : ''}` : 'noch kein Ergebnis');

function PersonFeld({ wert, onWahl }: { wert: string; onWahl: (p: { adrnr: string | null; name: string }) => void }) {
  const [text, setText] = useState(wert);
  const [treffer, setTreffer] = useState<PersonWahl[]>([]);
  useEffect(() => setText(wert), [wert]);
  useEffect(() => {
    if (text.trim().length < 2 || text === wert) { setTreffer([]); return; }
    const t = setTimeout(() => api.get<{ personen: PersonWahl[] }>(`${VS}/personen/suche?q=${encodeURIComponent(text.trim())}`)
      .then((r) => setTreffer(r.personen)).catch(() => setTreffer([])), 250);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Input value={text} showSuggestions placeholder="Mitglied suchen (leer = unbesetzt)" accessibleName="Person"
           onInput={(e) => { setText(e.target.value); if (!e.target.value.trim()) onWahl({ adrnr: null, name: '' }); }}
           onSelectionChange={(e) => {
             const a = (e.detail.item as HTMLElement | null)?.dataset.adrnr;
             const p = treffer.find((x) => x.adrnr === a);
             if (p) { setText(vorNach(p.name)); onWahl({ adrnr: p.adrnr, name: vorNach(p.name) }); }
           }}>
      {treffer.map((p) => <SuggestionItem key={p.adrnr} data-adrnr={p.adrnr} text={vorNach(p.name)} additionalText={p.rolle ?? undefined} />)}
    </Input>
  );
}

function ErgebnisEingabe({ e, onSichern, busy }: { e: Ergebnis | null; busy: boolean; onSichern: (ja: number, nein: number, enth: number) => void }) {
  const [ja, setJa] = useState(e?.ja ?? 0);
  const [nein, setNein] = useState(e?.nein ?? 0);
  const [enth, setEnth] = useState(e?.enthaltung ?? 0);
  return (
    <div className="portal-row" style={{ gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
      <Label>Ja</Label><StepInput value={ja} min={0} style={{ width: '7rem' }} onChange={(x) => setJa(Number(x.target.value))} />
      <Label>Nein</Label><StepInput value={nein} min={0} style={{ width: '7rem' }} onChange={(x) => setNein(Number(x.target.value))} />
      <Label>Enthaltung</Label><StepInput value={enth} min={0} style={{ width: '7rem' }} onChange={(x) => setEnth(Number(x.target.value))} />
      <Button disabled={busy} onClick={() => onSichern(ja, nein, enth)}>Ergebnis eintragen</Button>
    </div>
  );
}

export function WahlSection({ s, onGeaendert }: { s: SitzungDetail; onGeaendert: () => void }) {
  const [d, setD] = useState<Daten | null>(null);
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const [wahlleiter, setWahlleiter] = useState('');
  const [geaendert, setGeaendert] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const rw = s.pflege && s.status !== 'FREIGEGEBEN';
  const url = `${VS}/sitzungen/${s.id}/wahl`;

  const laden = useCallback(() => api.get<Daten>(url).then((x) => {
    setD(x);
    setZeilen((x.wahl?.aemter ?? []).map((a) => ({ id: a.id, amt: a.amt, adrnr: a.adrnr, name: a.name ?? '', einzel: a.einzel })));
    setWahlleiter(x.wahl?.wahlleiter ?? '');
    setGeaendert(false);
  }).catch((e) => setFehler(e.message)), [url]);
  useEffect(() => { laden(); }, [laden, s.geaendert_am]);

  async function tun(fn: () => Promise<{ text?: string }>, sitzungNeu = false) {
    setBusy(true); setFehler(null);
    try { const r = await fn(); if (r.text) toast(r.text, 6000); await laden(); if (sitzungNeu) onGeaendert(); }
    catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const upd = (i: number, z: Partial<Zeile>) => { setZeilen((l) => l.map((x, j) => (j === i ? { ...x, ...z } : x))); setGeaendert(true); };

  if (!d) return null;
  const w = d.wahl;
  if (!w && !d.moeglich) return null;
  const entwurf = w?.status === 'ENTWURF';

  return (
    <Section title="Neuwahlen (Blockwahl)"
             status={w ? <ObjectStatus state={w.status === 'UEBERNOMMEN' ? 'Positive' : w.status === 'ABSTIMMUNG' ? 'Information' : 'None'} inverted style={{ marginLeft: '0.5rem' }}>
               {w.status === 'UEBERNOMMEN' ? 'übernommen' : w.status === 'ABSTIMMUNG' ? 'Abstimmung' : 'Wahlvorschlag'}</ObjectStatus> : undefined}
             actions={rw && !w ? <Button design="Transparent" icon="add" disabled={busy} onClick={() => tun(() => api.post(url))}>Wahlvorschlag anlegen</Button> : undefined}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!w && <Empty>Noch kein Wahlvorschlag. Er wird mit den bisherigen Amtsinhabern der Vorstandsgruppe vorbelegt und in der Versammlung angepasst.</Empty>}
      {w && entwurf && (
        <div className="portal-bk__form">
          <Text className="portal-muted portal-small">Gewählt wird der ganze Vorstand in einem Wahlgang. Verlangt jemand die Einzelwahl für ein Amt, setze „einzeln wählen“.</Text>
          <Label showColon>Wahlleiter</Label>
          <Input value={wahlleiter} disabled={!rw} onInput={(e) => { setWahlleiter(e.target.value); setGeaendert(true); }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(8rem, 12rem) minmax(0, 1fr) auto auto', gap: '0.35rem 0.75rem', alignItems: 'center' }}>
            <Label>Amt</Label><Label>Person</Label><Label>einzeln wählen</Label><span />
            {zeilen.map((z, i) => (
              <div key={z.id ?? `neu${i}`} style={{ display: 'contents' }}>
                <Input value={z.amt} disabled={!rw} accessibleName="Amt" onInput={(e) => upd(i, { amt: e.target.value })} />
                <PersonFeld wert={z.name} onWahl={(p) => upd(i, { adrnr: p.adrnr, name: p.name })} />
                <CheckBox checked={z.einzel} disabled={!rw} accessibleName={`${z.amt} einzeln wählen`} onChange={(e) => upd(i, { einzel: e.target.checked })} />
                <Button design="Transparent" icon="delete" tooltip="Amt entfernen" disabled={!rw} onClick={() => { setZeilen((l) => l.filter((_, j) => j !== i)); setGeaendert(true); }} />
              </div>
            ))}
          </div>
          {rw && (
            <div className="portal-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
              <Button design="Transparent" icon="add" onClick={() => { setZeilen((l) => [...l, { id: null, amt: '', adrnr: null, name: '', einzel: false }]); setGeaendert(true); }}>Amt hinzufügen</Button>
              <Button icon="save" disabled={busy || !geaendert} onClick={() => tun(() => api.put(url, { wahlleiter, aemter: zeilen.map((z) => ({ id: z.id, amt: z.amt, adrnr: z.adrnr, einzel: z.einzel })) }))}>Wahlvorschlag sichern</Button>
              <Button design="Emphasized" icon="decision" disabled={busy || geaendert || !zeilen.length} tooltip={geaendert ? 'Bitte zuerst sichern' : undefined}
                      onClick={() => tun(() => api.post(`${url}/abstimmung`), true)}>Abstimmung vorbereiten</Button>
            </div>
          )}
        </div>
      )}
      {w && !entwurf && (
        <div className="portal-bk__form">
          {w.wahlleiter && <Text>Wahlleiter: {w.wahlleiter}</Text>}
          {w.eintrag_id && (
            <div>
              <Text><b>Blockwahl:</b> {ergText(w.block)}</Text>
              {rw && w.status === 'ABSTIMMUNG' && <ErgebnisEingabe key={`b${w.block?.ja}`} e={w.block} busy={busy} onSichern={(ja, nein, enthaltung) => tun(() => api.post(`${url}/ergebnis`, { eintrag_id: w.eintrag_id, ja, nein, enthaltung }), true)} />}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(8rem, 12rem) minmax(0, 1fr) auto', gap: '0.35rem 0.75rem', alignItems: 'start' }}>
            {w.aemter.map((a) => (
              <div key={a.id} style={{ display: 'contents' }}>
                <Text><b>{a.amt}</b></Text>
                <div>
                  <Text>{a.name ?? 'unbesetzt'}{a.einzel ? ` · Einzelwahl: ${ergText(a.ergebnis)}` : ''}</Text>
                  {a.einzel && rw && w.status === 'ABSTIMMUNG' && a.eintrag_id && (
                    <ErgebnisEingabe key={`e${a.id}${a.ergebnis?.ja}`} e={a.ergebnis} busy={busy}
                                     onSichern={(ja, nein, enthaltung) => tun(() => api.post(`${url}/ergebnis`, { eintrag_id: a.eintrag_id, ja, nein, enthaltung }), true)} />
                  )}
                  {a.adrnr && a.ergebnis?.ergebnis === 'ANGENOMMEN' && (
                    <CheckBox text={`nimmt die Wahl an${a.annahme_text ? ` (${a.annahme_text})` : ''}`} checked={a.angenommen} disabled={!rw || w.status !== 'ABSTIMMUNG' || busy}
                              onChange={(e) => tun(() => api.post(`${url}/annahme/${a.id}`, { angenommen: e.target.checked, text: null }))} />
                  )}
                </div>
                <ObjectStatus state={a.gewaehlt ? 'Positive' : a.ergebnis?.ergebnis === 'ABGELEHNT' ? 'Negative' : 'None'}>
                  {a.gewaehlt ? 'gewählt' : a.ergebnis?.ergebnis === 'ABGELEHNT' ? 'nicht gewählt' : a.ergebnis?.ergebnis === 'ANGENOMMEN' ? 'Annahme offen' : 'offen'}
                </ObjectStatus>
              </div>
            ))}
          </div>
          <Text className="portal-muted portal-small">Die Wahlgänge stehen als Beschlüsse am Punkt „Neuwahlen“ – dort ist auch die Abstimmung per QR-Code möglich.</Text>
          {w.status === 'ABSTIMMUNG' && d.plan.length > 0 && (
            <MessageStrip design="Information" hideCloseButton>
              <b>Übernahme in die Vorstandsgruppe:</b> {d.plan.map((p) => (p.art === 'NEU' ? `${p.name} neu (${p.amt})` : p.art === 'ROLLE' ? `${p.name}: ${p.bisher ?? '–'} → ${p.amt}` : `${p.name} scheidet aus`)).join(' · ')}
            </MessageStrip>
          )}
          {w.status === 'UEBERNOMMEN' && <MessageStrip design="Positive" hideCloseButton>Übernommen {w.uebernommen_am ? new Date(w.uebernommen_am).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : ''}{w.uebernommen_von ? ` von ${w.uebernommen_von}` : ''}.</MessageStrip>}
          {rw && w.status === 'ABSTIMMUNG' && (
            <div className="portal-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
              <Button design="Emphasized" icon="group" disabled={busy || !w.aemter.some((a) => a.gewaehlt)} onClick={() => tun(() => api.post(`${url}/uebernehmen`))}>Wahlergebnis übernehmen</Button>
              <Button design="Transparent" icon="undo" disabled={busy} onClick={() => tun(() => api.del(`${url}/abstimmung`), true)}>Abstimmung zurücksetzen</Button>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
