import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Link, MessageStrip, MultiComboBox, MultiComboBoxItem, ObjectStatus, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { PdfDialog } from '@core/components/PdfDialog';
import { Empty, Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { dat, eur, TCO } from '../util';
import '../haushalt/haushalt.css';
import { DIALOG_BREITE } from '@core/geraet';
import { SollHaben } from '../abschluss/SollHaben';
import type { Abgleich } from '../abschluss/typen';
import { BelegeDialog } from '../fi/FiDialoge';
import { KontoblattDialog } from '../fi/FiKontoblatt';
import '../fi/fi.css';

/**
 * Finanzen → Kassenprüfung: je Geschäftsjahr eine Prüfung. Die Kassenprüfer gleichen die Bestände der Geldkonten mit Auszug
 * bzw. Zählung ab, ziehen eine Stichprobe der Belege (größte Beträge plus Zufall), halten Feststellungen fest und schließen
 * mit Ergebnis und Empfehlung zur Entlastung ab. Der Kassenwart nimmt zu Feststellungen Stellung. Bericht als PDF.
 * Die Prüfung liest die Buchhaltung nur.
 */
const KP = `${TCO}/kassenpruefung`;
type Ergebnis = 'OFFEN' | 'OK' | 'BEANSTANDET';
interface Person { adrnr: string; name: string }
/** Gruppe „Kassenprüfer“ mit ihren Mitgliedern; name = null: es gibt sie nicht */
interface PrueferGruppe { name: string | null; personen: Person[] }
interface Kopf { id: number; jahr: number; status: 'OFFEN' | 'ABGESCHLOSSEN'; pruefer: string; pruefer_adrnr: string[]; datum: string | null; ergebnis: 'OHNE' | 'MIT' | null; entlastung: boolean | null; bericht: string | null }
interface Rechte { darf_pruefen: boolean; darf_stellung: boolean }
interface Uebersicht extends Rechte { pruefungen: Kopf[]; jahre: number[]; pruefer_vorschlag: Person[]; pruefer_gruppe: PrueferGruppe }
interface Bestand {
  konto: string; name: string; saldo_anfang: number | null; bewegung: number | null; endbestand_vorjahr: number | null; endbestand_vorjahr_quelle: string; anfang_stimmt: boolean | null;
  anfang_folgejahr: number | null; ende_stimmt: boolean | null; saldo_portal: number; saldo_beleg: number | null; bemerkung: string | null; stimmt: boolean | null; differenz: number | null }
interface Beleg { /** „Kein Beleg nötig“: Grund, Name, Datum */ kein_beleg?: string | null; id: number; internenr: string; datum: string | null; text: string; betrag: number; konto: string; grund_text: string; ergebnis: Ergebnis; ergebnis_text: string; bemerkung: string | null; geprueft_von: string | null; anhaenge: number }
interface Feststellung { id: number; text: string; schwere: 'HINWEIS' | 'MANGEL'; stellungnahme: string | null; erledigt: boolean; erfasst_von: string | null }
interface Fortschritt { bestaende: number; bestaende_offen: number; bestaende_abweichend: number; belege: number; belege_offen: number; belege_beanstandet: number; maengel_offen: number; hinweise: number }
interface Bestaetigung { adrnr: string; name: string; weg: 'PORTAL' | 'QR' | null; am: string | null }
interface Detail extends Kopf, Rechte {
  pruefer_liste: Person[]; bestaetigungen: Bestaetigung[]; ich_adrnr: string | null; link: string | null; qr: string | null; versand_am: string | null; versand_text: string | null;
  bestaende: Bestand[]; belege: Beleg[]; feststellungen: Feststellung[]; fortschritt: Fortschritt; belege_im_jahr: number; kassenstuerze: Kassensturz[]; abgleich: Abgleich }
/** Kassensturz aus den FI-Belegen (Zählprotokoll der Kasse) */
interface Kassensturz { id: number; konto: string; konto_name: string; stichtag: string; soll: number; gezaehlt: number; differenz: number; bemerkung: string | null; gezaehlt_von: string; zeuge: string | null; doc_id: number | null }

const ERG_STATE: Record<Ergebnis, 'None' | 'Positive' | 'Negative'> = { OFFEN: 'None', OK: 'Positive', BEANSTANDET: 'Negative' };
const zahlText = (v: number | null) => (v === null ? '' : v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export function Kassenpruefung() {
  const [u, setU] = useState<Uebersicht | null>(null);
  const [id, setId] = useState<number | null>(null);
  const [d, setD] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [neu, setNeu] = useState<{ jahr: number; pruefer: Person[] } | null>(null);
  const [kopf, setKopf] = useState<{ pruefer: Person[]; datum: string; bericht: string } | null>(null);
  const [abschluss, setAbschluss] = useState<{ ergebnis: 'OHNE' | 'MIT'; entlastung: boolean } | null>(null);
  const [beanstanden, setBeanstanden] = useState<Beleg | null>(null);
  const [stichprobe, setStichprobe] = useState({ groesste: '5', zufall: '15', nummer: '' });
  const [fest, setFest] = useState<{ text: string; schwere: 'HINWEIS' | 'MANGEL' }>({ text: '', schwere: 'HINWEIS' });
  const [pdf, setPdf] = useState(false);
  const [blatt, setBlatt] = useState(false);
  const [sturzPdf, setSturzPdf] = useState<Kassensturz | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  const [dokumente, setDokumente] = useState<string | null>(null);
  const [qr, setQr] = useState(false);
  // Aufruf über den QR-Code: …/tco/kassenpruefung?bestaetigen=<id> öffnet die Prüfung mit dem Bestätigen-Dialog
  const [bestaetigen, setBestaetigen] = useState<'PORTAL' | 'QR' | null>(() => (new URLSearchParams(window.location.search).get('bestaetigen') ? 'QR' : null));

  const ausLink = Number(new URLSearchParams(window.location.search).get('bestaetigen')) || null;
  const ladeUebersicht = () => api.get<Uebersicht>(KP).then((r) => { setU(r); setId((alt) => alt ?? (ausLink && r.pruefungen.some((p) => p.id === ausLink) ? ausLink : null) ?? r.pruefungen[0]?.id ?? null); }).catch((e) => setError((e as Error).message));
  const ladeDetail = (n: number | null = id) => (n ? api.get<Detail>(`${KP}/${n}`).then(setD).catch((e) => setError((e as Error).message)) : Promise.resolve(setD(null)));
  useEffect(() => { ladeUebersicht(); }, []);
  useEffect(() => { ladeDetail(id); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** `ziel`: danach diese Prüfung zeigen (neu angelegt) bzw. keine (gelöscht) – sonst bleibt die gewählte */
  async function lauf(fn: () => Promise<{ text?: string; id?: number }>, danach?: () => void, ziel?: (r: { id?: number }) => number | null) {
    setBusy(true); setError(null);
    try {
      const r = await fn(); if (r?.text) toast(r.text, 5000);
      const n = ziel ? ziel(r) : id;
      if (ziel) setId(n);
      danach?.(); await ladeUebersicht(); await ladeDetail(n);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const offen = d?.status === 'OFFEN';
  const rw = !!d && d.darf_pruefen && offen;
  const f = d?.fortschritt;

  return (
    <AppPage title="Kassenprüfung" subtitle="Je Geschäftsjahr: Bestände abgleichen, Stichprobe der Belege prüfen, Feststellungen, Prüfbericht für die Generalversammlung"
             actions={u ? <>
               {u.pruefungen.length > 0 && (
                 <Select accessibleName="Geschäftsjahr" style={{ width: '9rem' }} onChange={(x) => setId(Number((x.detail.selectedOption as HTMLElement).dataset.p))}>
                   {u.pruefungen.map((p) => <Option key={p.id} data-p={p.id} selected={p.id === id}>{p.jahr}{p.status === 'ABGESCHLOSSEN' ? ' ✓' : ''}</Option>)}
                 </Select>
               )}
               {u.darf_pruefen && u.jahre.length > 0 && <Button icon="add" design={u.pruefungen.length ? 'Default' : 'Emphasized'} onClick={() => { setError(null); setNeu({ jahr: u.jahre[0], pruefer: u.pruefer_vorschlag }); }}>Neue Prüfung</Button>}
               {d && <Button icon="pdf-attachment" onClick={() => setPdf(true)}>Prüfbericht</Button>}
               {d && <Button icon="pdf-attachment" tooltip="Alle Einzelposten je Konto nach Buchungsdatum als PDF" onClick={() => setBlatt(true)}>Kontoblätter</Button>}
             </> : undefined}>
      {error && !neu && !kopf && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!u ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : !d ? (
        <Empty>{u.pruefungen.length ? 'Bitte ein Geschäftsjahr wählen.' : u.darf_pruefen ? 'Noch keine Kassenprüfung angelegt – mit „Neue Prüfung“ beginnen.' : 'Noch keine Kassenprüfung angelegt.'}</Empty>
      ) : (
        <>
          <Section title={`Geschäftsjahr ${d.jahr}`}
                   status={<ObjectStatus state={offen ? 'Critical' : d.ergebnis === 'OHNE' ? 'Positive' : 'Negative'}>{offen ? 'in Arbeit' : d.ergebnis === 'OHNE' ? 'abgeschlossen – ohne Beanstandungen' : 'abgeschlossen – mit Beanstandungen'}</ObjectStatus>}
                   actions={<>
                     <ChangeHistoryButton objectType="KASSENPRUEFUNG" objectKey={String(d.id)} />
                     {rw && <Button design="Transparent" icon="edit" onClick={() => { setError(null); setKopf({ pruefer: d.pruefer_liste, datum: d.datum ?? '', bericht: d.bericht ?? '' }); }}>Prüfer, Datum, Bericht</Button>}
                     {rw && <Button design="Emphasized" disabled={busy} onClick={() => setAbschluss({ ergebnis: f && (f.belege_beanstandet || f.bestaende_abweichend || f.maengel_offen) ? 'MIT' : 'OHNE', entlastung: true })}>Abschließen</Button>}
                     {d.darf_pruefen && !offen && <Button design="Transparent" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${KP}/${d.id}/oeffnen`, {}))}>Wieder öffnen</Button>}
                     {rw && <Button design="Transparent" icon="delete" disabled={busy} onClick={() => setLoeschen(true)}>Löschen</Button>}
                   </>}>
            <Text>
              Kassenprüfer: <strong>{d.pruefer || '–'}</strong> · geprüft am {d.datum ? dat(d.datum) : '–'}
              {d.entlastung !== null && !offen ? ` · Empfehlung: ${d.entlastung ? 'Entlastung des Vorstands' : 'keine Entlastung'}` : ''}
            </Text>
            {f && (
              <Text className="portal-muted" style={{ display: 'block', marginTop: '0.25rem' }}>
                Bestände: {f.bestaende - f.bestaende_offen} von {f.bestaende} abgeglichen{f.bestaende_abweichend ? `, ${f.bestaende_abweichend} mit Abweichung` : ''} ·
                Stichprobe: {f.belege - f.belege_offen} von {f.belege} geprüft{f.belege_beanstandet ? `, ${f.belege_beanstandet} beanstandet` : ''} ({d.belege_im_jahr} Belege im Jahr)
                {f.maengel_offen ? ` · ${f.maengel_offen} offene${f.maengel_offen === 1 ? 'r Mangel' : ' Mängel'}` : ''}
              </Text>
            )}
            {d.bestaetigungen.length > 0 && (
              <div style={{ display: 'flex', gap: '0.5rem 1rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.5rem' }}>
                <Text>Bestätigung:</Text>
                {d.bestaetigungen.map((b) => (
                  <ObjectStatus key={b.adrnr} state={b.am ? 'Positive' : 'Critical'} showDefaultIcon>
                    {b.am ? `${b.name} – ${new Date(b.am).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })} ${b.weg === 'QR' ? 'per QR-Code' : 'im Portal'}` : `${b.name} – offen`}
                  </ObjectStatus>
                ))}
                {offen && d.ich_adrnr && d.bestaetigungen.some((b) => b.adrnr === d.ich_adrnr && !b.am) && (
                  <Button design="Emphasized" icon="signature" disabled={busy} onClick={() => setBestaetigen('PORTAL')}>Prüfung bestätigen</Button>
                )}
                {offen && d.qr && <Button design="Transparent" icon="qr-code" onClick={() => setQr(true)}>QR-Code zum Bestätigen</Button>}
              </div>
            )}
            {!offen && d.versand_text && <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>{d.versand_text}</Text>}
            {d.bericht && <Text style={{ display: 'block', marginTop: '0.5rem', whiteSpace: 'pre-wrap' }}>{d.bericht}</Text>}
          </Section>

          <Section title="Bestände der Geldkonten" count={d.bestaende.length} flush
                   status={<span className="portal-muted portal-small">Nur Geldkonten, die im Kontenstamm für {d.jahr} verwendet werden</span>}
                   actions={rw ? <Button design="Transparent" icon="refresh" disabled={busy} tooltip="Salden zum 01.01. und 31.12. neu aus der Buchhaltung lesen (eingetragene Auszugswerte bleiben)"
                                         onClick={() => lauf(() => api.post<{ text: string }>(`${KP}/${d.id}/bestaende/aktualisieren`, {}))}>Salden neu lesen</Button> : undefined}>
            {d.bestaende.length === 0 ? <Empty>Im Kontenstamm ist für {d.jahr} kein Geldkonto (Kennzahl BA oder BK) in Verwendung.</Empty> : (
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr>
                    <th>Konto</th><th className="z">Anfangsbestand 01.01.</th><th className="z">Bewegungen</th><th className="z">Endbestand 31.12.</th>
                    <th className="z">Laut Auszug / Zählung</th><th className="z">Differenz</th><th>Bemerkung</th>
                  </tr></thead>
                  <tbody>
                    {d.bestaende.map((b) => <BestandZeile key={`${b.konto}|${b.saldo_beleg}|${b.bemerkung}`} b={b} rw={rw} busy={busy} jahr={d.jahr}
                      onUebernehmen={() => lauf(() => api.post<{ text: string }>(`${KP}/${d.id}/bestaende/${encodeURIComponent(b.konto)}/uebernehmen`, {}))}
                      onSichern={(saldo, bemerkung) => lauf(() => api.put<{ text: string }>(`${KP}/${d.id}/bestaende/${encodeURIComponent(b.konto)}`, { saldo_beleg: saldo, bemerkung }))} />)}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <SollHaben a={d.abgleich} jahr={d.jahr} />

          <Section title="Stichprobe der Belege" count={d.belege.length} flush>
            {rw && (
              <div className="hh-leiste">
                <label className="hh-feld"><span>Größte Beträge</span><Input type="Number" style={{ width: '6rem' }} value={stichprobe.groesste} onInput={(x) => setStichprobe({ ...stichprobe, groesste: x.target.value })} /></label>
                <label className="hh-feld"><span>Zufällige</span><Input type="Number" style={{ width: '6rem' }} value={stichprobe.zufall} onInput={(x) => setStichprobe({ ...stichprobe, zufall: x.target.value })} /></label>
                <Button disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${KP}/${d.id}/stichprobe`, { groesste: Number(stichprobe.groesste) || 0, zufall: Number(stichprobe.zufall) || 0 }))}>Stichprobe ziehen</Button>
                <label className="hh-feld"><span>Beleg von Hand (interne Nr.)</span><Input style={{ width: '10rem' }} value={stichprobe.nummer} onInput={(x) => setStichprobe({ ...stichprobe, nummer: x.target.value })} /></label>
                <Button design="Transparent" disabled={busy || !stichprobe.nummer.trim()} onClick={() => lauf(() => api.post<{ text: string }>(`${KP}/${d.id}/belege`, { internenr: stichprobe.nummer }), () => setStichprobe({ ...stichprobe, nummer: '' }))}>Hinzufügen</Button>
              </div>
            )}
            {d.belege.length === 0 ? <Empty>Noch keine Belege gezogen.</Empty> : (
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Beleg</th><th>Dokumente</th><th>Datum</th><th>Text</th><th className="z">Betrag</th><th>Grund</th><th>Ergebnis</th><th /></tr></thead>
                  <tbody>
                    {d.belege.map((b) => (
                      <tr key={b.id}>
                        <td>{b.internenr}</td>
                        <td><Button design={b.anhaenge ? 'Positive' : 'Negative'} icon="attachment" tooltip={b.anhaenge ? 'Dokumente zum Beleg anzeigen' : 'Kein Dokument zugeordnet'}
                                    accessibleName={`${b.anhaenge} Dokument(e) zu Beleg ${b.internenr}`} onClick={() => setDokumente(b.internenr)}>{b.anhaenge}</Button></td>
                        <td>{b.datum ? dat(b.datum) : ''}</td>
                        <td className="name">{b.text}{b.kein_beleg && <small>Kein Beleg nötig: {b.kein_beleg}</small>}{b.bemerkung && <small>{b.bemerkung}</small>}</td>
                        <td className="z">{eur(b.betrag)}</td><td>{b.grund_text}</td>
                        <td><ObjectStatus state={ERG_STATE[b.ergebnis]}>{b.ergebnis_text}</ObjectStatus></td>
                        <td>{rw && (
                          <div style={{ display: 'flex', gap: '0.25rem', justifyContent: 'flex-end' }}>
                            {b.ergebnis !== 'OK' && <Button design="Transparent" icon="accept" tooltip="In Ordnung" accessibleName="In Ordnung" disabled={busy} onClick={() => lauf(() => api.put<{ text: string }>(`${KP}/belege/${b.id}`, { ergebnis: 'OK', bemerkung: null }))} />}
                            {b.ergebnis !== 'BEANSTANDET' && <Button design="Transparent" icon="decline" tooltip="Beanstanden" accessibleName="Beanstanden" disabled={busy} onClick={() => setBeanstanden(b)} />}
                            {b.ergebnis !== 'OFFEN' && <Button design="Transparent" icon="undo" tooltip="Wieder offen" accessibleName="Wieder offen" disabled={busy} onClick={() => lauf(() => api.put<{ text: string }>(`${KP}/belege/${b.id}`, { ergebnis: 'OFFEN', bemerkung: null }))} />}
                            {b.ergebnis === 'OFFEN' && <Button design="Transparent" icon="delete" tooltip="Aus der Stichprobe nehmen" accessibleName="Aus der Stichprobe nehmen" disabled={busy} onClick={() => lauf(() => api.del<{ text: string }>(`${KP}/belege/${b.id}`))} />}
                          </div>
                        )}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title="Kassenstürze" count={d.kassenstuerze.length} flush>
            {d.kassenstuerze.length === 0 ? <Empty>Im Geschäftsjahr {d.jahr} wurde in den FI-Belegen kein Kassensturz gespeichert.</Empty> : (
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Stichtag</th><th>Konto</th><th>Gezählt von / Zeuge</th><th className="z">Buchbestand</th><th className="z">Gezählt</th><th className="z">Differenz</th><th>Protokoll</th></tr></thead>
                  <tbody>
                    {d.kassenstuerze.map((k) => (
                      <tr key={k.id}>
                        <td>{dat(k.stichtag)}</td>
                        <td>{k.konto} {k.konto_name}</td>
                        <td className="name">{k.gezaehlt_von}{k.zeuge ? ` / ${k.zeuge}` : ''}{k.bemerkung && <small>{k.bemerkung}</small>}</td>
                        <td className="z">{eur(k.soll)}</td><td className="z">{eur(k.gezaehlt)}</td>
                        <td className="z"><ObjectStatus state={Math.abs(k.differenz) < 0.01 ? 'Positive' : 'Critical'}>{Math.abs(k.differenz) < 0.01 ? 'stimmt' : `${k.differenz > 0 ? '+' : ''}${eur(k.differenz)}`}</ObjectStatus></td>
                        <td><Button design="Transparent" icon="pdf-attachment" tooltip="Protokoll des Kassensturzes als PDF" onClick={() => setSturzPdf(k)}>PDF</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title="Feststellungen" count={d.feststellungen.length}>
            {d.feststellungen.length === 0 && <Empty>Keine Feststellungen.</Empty>}
            {d.feststellungen.map((x) => <FeststellungZeile key={`${x.id}|${x.stellungnahme}`} x={x} rw={rw} stellung={d.darf_stellung} busy={busy}
              onErledigt={(erledigt) => lauf(() => api.put<{ text: string }>(`${KP}/feststellungen/${x.id}`, { erledigt }))}
              onLoeschen={() => lauf(() => api.del<{ text: string }>(`${KP}/feststellungen/${x.id}`))}
              onStellung={(t) => lauf(() => api.put<{ text: string }>(`${KP}/feststellungen/${x.id}/stellungnahme`, { stellungnahme: t || null }))} />)}
            {rw && (
              <div className="hh-leiste" style={{ alignItems: 'flex-end' }}>
                <label className="hh-feld" style={{ flex: '1 1 18rem' }}><span>Neue Feststellung</span><Input style={{ width: '100%' }} value={fest.text} maxlength={4000} onInput={(x) => setFest({ ...fest, text: x.target.value })} /></label>
                <Select accessibleName="Schwere" style={{ width: '9rem' }} onChange={(x) => setFest({ ...fest, schwere: (x.detail.selectedOption as HTMLElement).dataset.s as 'HINWEIS' | 'MANGEL' })}>
                  <Option data-s="HINWEIS" selected={fest.schwere === 'HINWEIS'}>Hinweis</Option><Option data-s="MANGEL" selected={fest.schwere === 'MANGEL'}>Mangel</Option>
                </Select>
                <Button disabled={busy || !fest.text.trim()} onClick={() => lauf(() => api.post<{ text: string }>(`${KP}/${d.id}/feststellungen`, fest), () => setFest({ text: '', schwere: 'HINWEIS' }))}>Erfassen</Button>
              </div>
            )}
          </Section>
        </>
      )}

      {neu && u && (
        <Dialog open headerText="Neue Kassenprüfung" onClose={() => setNeu(null)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy} onClick={() => lauf(() => api.post<{ text: string; id: number }>(KP, { jahr: neu.jahr, pruefer_adrnr: neu.pruefer.map((p) => p.adrnr) }), () => setNeu(null), (r) => r.id ?? null)}>Anlegen</Button>
                  <Button design="Transparent" onClick={() => setNeu(null)}>Abbrechen</Button>
                </>} />}>
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
            <label className="hh-feld"><span>Geschäftsjahr</span>
              <Select onChange={(x) => setNeu({ ...neu, jahr: Number((x.detail.selectedOption as HTMLElement).dataset.j) })}>
                {u.jahre.map((j) => <Option key={j} data-j={j} selected={j === neu.jahr}>{j}</Option>)}
              </Select></label>
            <PrueferWahl wert={neu.pruefer} gruppe={u.pruefer_gruppe} onChange={(pruefer) => setNeu({ ...neu, pruefer })} />
            <Text className="portal-muted portal-small">
              Mehrere sind möglich. Vorgeschlagen sind die Kassenprüfer der letzten Prüfung. Beim Anlegen werden die Salden der Geldkonten zum 01.01. und 31.12. aus der
              Buchhaltung festgehalten – nur Konten, die im Kontenstamm für das Jahr verwendet werden.
            </Text>
          </div>
        </Dialog>
      )}
      {kopf && d && u && (
        <Dialog open headerText={`Kassenprüfung ${d.jahr}`} onClose={() => setKopf(null)} style={{ width: DIALOG_BREITE.M }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy} onClick={() => lauf(() => api.put<{ text: string }>(`${KP}/${d.id}`, { pruefer_adrnr: kopf.pruefer.map((p) => p.adrnr), datum: kopf.datum || null, bericht: kopf.bericht || null }), () => setKopf(null))}>Sichern</Button>
                  <Button design="Transparent" onClick={() => setKopf(null)}>Abbrechen</Button>
                </>} />}>
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
            <PrueferWahl wert={kopf.pruefer} gruppe={u.pruefer_gruppe} onChange={(pruefer) => setKopf({ ...kopf, pruefer })}
                         bisher={!d.pruefer_adrnr.length && d.pruefer ? d.pruefer : undefined} />
            <label className="hh-feld"><span>Tag der Prüfung</span><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={kopf.datum} onChange={(x) => setKopf({ ...kopf, datum: x.detail.value })} /></label>
            <label className="hh-feld"><span>Bericht (freier Text für den Prüfbericht)</span><TextArea rows={8} value={kopf.bericht} maxlength={20000} onInput={(x) => setKopf({ ...kopf, bericht: x.target.value })} /></label>
          </div>
        </Dialog>
      )}
      {abschluss && d && (
        <Dialog open headerText={`Kassenprüfung ${d.jahr} abschließen`} onClose={() => setAbschluss(null)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy} onClick={() => lauf(() => api.post<{ text: string }>(`${KP}/${d.id}/abschliessen`, abschluss), () => setAbschluss(null))}>Abschließen</Button>
                  <Button design="Transparent" onClick={() => setAbschluss(null)}>Abbrechen</Button>
                </>} />}>
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            <label className="hh-feld"><span>Ergebnis</span>
              <Select onChange={(x) => setAbschluss({ ...abschluss, ergebnis: (x.detail.selectedOption as HTMLElement).dataset.e as 'OHNE' | 'MIT' })}>
                <Option data-e="OHNE" selected={abschluss.ergebnis === 'OHNE'}>ohne Beanstandungen</Option><Option data-e="MIT" selected={abschluss.ergebnis === 'MIT'}>mit Beanstandungen</Option>
              </Select></label>
            <CheckBox text="Die Kassenprüfer empfehlen, den Vorstand zu entlasten" checked={abschluss.entlastung} onChange={(x) => setAbschluss({ ...abschluss, entlastung: x.target.checked })} />
            <Text className="portal-muted portal-small">
              Abschließen geht erst, wenn alle Bestände abgeglichen, alle Belege der Stichprobe geprüft und die Prüfung von jedem Kassenprüfer bestätigt ist.
              Danach ist die Prüfung gesperrt, bis sie wieder geöffnet wird. Die Kassenprüfer erhalten den Prüfbericht als PDF mit einem Dank per E-Mail.
            </Text>
          </div>
        </Dialog>
      )}
      <ConfirmDialog open={!!beanstanden} title="Beleg beanstanden" askReason confirmText="Beanstanden" danger
                     text={beanstanden ? `Beleg ${beanstanden.internenr} (${eur(beanstanden.betrag)}) beanstanden? Bitte kurz festhalten, was nicht stimmt.` : ''}
                     onConfirm={(g) => { const b = beanstanden!; setBeanstanden(null); lauf(() => api.put<{ text: string }>(`${KP}/belege/${b.id}`, { ergebnis: 'BEANSTANDET', bemerkung: g })); }}
                     onCancel={() => setBeanstanden(null)} />
      <ConfirmDialog open={loeschen} title="Kassenprüfung löschen" confirmText="Löschen" danger text={d ? `Die Kassenprüfung ${d.jahr} samt Stichprobe und Feststellungen löschen?` : ''}
                     onConfirm={() => { setLoeschen(false); if (d) lauf(() => api.del<{ text: string }>(`${KP}/${d.id}`), undefined, () => null); }} onCancel={() => setLoeschen(false)} />
      {bestaetigen && d && (
        <Dialog open headerText={`Kassenprüfung ${d.jahr} bestätigen`} onClose={() => setBestaetigen(null)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy || !offen} onClick={() => { const weg = bestaetigen; setBestaetigen(null); lauf(() => api.post<{ text: string }>(`${KP}/${d.id}/bestaetigen`, { weg })); }}>Bestätigen</Button>
                  <Button design="Transparent" onClick={() => setBestaetigen(null)}>Abbrechen</Button>
                </>} />}>
          <div style={{ display: 'grid', gap: '0.5rem' }}>
            {!offen && <MessageStrip design="Information" hideCloseButton>Die Prüfung ist bereits abgeschlossen.</MessageStrip>}
            <Text>Kassenprüfer: <strong>{d.pruefer || '–'}</strong></Text>
            {f && <Text className="portal-muted">Bestände {f.bestaende - f.bestaende_offen}/{f.bestaende} abgeglichen{f.bestaende_abweichend ? `, ${f.bestaende_abweichend} mit Abweichung` : ''} ·
              Stichprobe {f.belege - f.belege_offen}/{f.belege} geprüft{f.belege_beanstandet ? `, ${f.belege_beanstandet} beanstandet` : ''}
              {f.maengel_offen ? ` · ${f.maengel_offen} offene Mängel` : ''}</Text>}
            <Text>Mit dem Bestätigen erklärst du als Kassenprüfer, dass du die Prüfung wie dargestellt durchgeführt haben. Zeitpunkt und Weg
              ({bestaetigen === 'QR' ? 'per QR-Code' : 'im Portal'}) stehen im Prüfbericht.</Text>
          </div>
        </Dialog>
      )}
      {qr && d?.qr && (
        <Dialog open headerText={`Kassenprüfung ${d.jahr} am Handy bestätigen`} onClose={() => setQr(false)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<Button onClick={() => setQr(false)}>Schließen</Button>} />}>
          <div style={{ display: 'grid', gap: '0.5rem', justifyItems: 'center' }}>
            <img src={d.qr} alt="QR-Code zum Bestätigen" style={{ width: 'min(20rem, 100%)' }} />
            <Text className="portal-muted portal-small">Jeder Kassenprüfer scannt den Code, meldet sich mit seinem eigenen Zugang an und bestätigt.</Text>
            {d.link && <Text className="portal-small" style={{ wordBreak: 'break-all' }}>{d.link}</Text>}
          </div>
        </Dialog>
      )}
      {/* Dokumente wie in FI Belege – hier nur ansehen */}
      <BelegeDialog internenr={dokumente} edit={false} onClose={() => setDokumente(null)} onChanged={() => undefined} />
      {sturzPdf && <PdfDialog url={`${KP}/kassensturz/${sturzPdf.id}/pdf`} title={`Kassensturz ${sturzPdf.konto} ${dat(sturzPdf.stichtag)}`} filename={`Kassensturz_${sturzPdf.konto}_${sturzPdf.stichtag}.pdf`} onClose={() => setSturzPdf(null)} />}
      {blatt && d && <KontoblattDialog basis={KP} start={{ jahr: d.jahr }} onClose={() => setBlatt(false)} />}
      {pdf && d && <PdfDialog url={`${KP}/${d.id}/pdf`} title={`Bericht der Kassenprüfer ${d.jahr}`} filename={`Bericht der Kassenprüfer ${d.jahr}.pdf`} onClose={() => setPdf(false)} />}
    </AppPage>
  );
}

function BestandZeile({ b, rw, busy, jahr, onSichern, onUebernehmen }: {
  b: Bestand; rw: boolean; busy: boolean; jahr: number; onSichern: (saldo: string | null, bemerkung: string | null) => void; onUebernehmen: () => void;
}) {
  const [saldo, setSaldo] = useState(zahlText(b.saldo_beleg));
  const [bem, setBem] = useState(b.bemerkung ?? '');
  const geaendert = saldo !== zahlText(b.saldo_beleg) || bem !== (b.bemerkung ?? '');
  return (
    <tr>
      <td className="name"><b>{b.konto}</b> {b.name}</td>
      <td className="z">
        {b.saldo_anfang === null ? '–' : eur(b.saldo_anfang)}
        {b.endbestand_vorjahr !== null && (
          <div className="portal-small" title={`Quelle: ${b.endbestand_vorjahr_quelle}`}>
            <ObjectStatus state={b.anfang_stimmt ? 'Positive' : 'Critical'} showDefaultIcon={!b.anfang_stimmt}>
              {`${b.anfang_stimmt ? '=' : 'weicht ab –'} Endbestand 31.12.${jahr - 1}: ${eur(b.endbestand_vorjahr)}`}
            </ObjectStatus>
          </div>
        )}
      </td>
      <td className="z">{b.bewegung === null ? '' : eur(b.bewegung)}</td>
      <td className="z">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', whiteSpace: 'nowrap' }}>
          {eur(b.saldo_portal)}
          {rw && b.stimmt !== true && (
            <Button design="Transparent" icon="accept" disabled={busy} tooltip="Stimmt mit Auszug bzw. Zählung überein – Endbestand übernehmen und sichern"
                    accessibleName={`Endbestand ${b.konto} übernehmen`} onClick={onUebernehmen} />
          )}
        </span>
        <div className="portal-small">
          {b.anfang_folgejahr === null
            ? <span className="portal-muted">{`Anfangsbestand 01.01.${jahr + 1} nicht gepflegt`}</span>
            : <ObjectStatus state={b.ende_stimmt ? 'Positive' : 'Critical'} showDefaultIcon={!b.ende_stimmt}>
                {`${b.ende_stimmt ? '=' : 'weicht ab –'} Anfangsbestand 01.01.${jahr + 1}: ${eur(b.anfang_folgejahr)}`}
              </ObjectStatus>}
        </div>
      </td>
      <td className="z">{rw ? <Input style={{ width: '9rem' }} value={saldo} accessibleName={`Saldo laut Auszug ${b.konto}`} placeholder="nicht abgeglichen" onInput={(x) => setSaldo(x.target.value)} /> : b.saldo_beleg === null ? '–' : eur(b.saldo_beleg)}</td>
      <td className="z">{b.stimmt === null ? '' : b.stimmt ? <ObjectStatus state="Positive">stimmt</ObjectStatus> : <ObjectStatus state="Negative">{eur(b.differenz ?? 0)}</ObjectStatus>}</td>
      <td>{rw ? (
        <div style={{ display: 'flex', gap: '0.25rem' }}>
          <Input style={{ flex: 1, minWidth: '8rem' }} value={bem} maxlength={500} accessibleName={`Bemerkung ${b.konto}`} onInput={(x) => setBem(x.target.value)} />
          <Button disabled={busy || !geaendert} onClick={() => onSichern(saldo.trim() || null, bem.trim() || null)}>Sichern</Button>
        </div>
      ) : b.bemerkung}</td>
    </tr>
  );
}

function FeststellungZeile({ x, rw, stellung, busy, onErledigt, onLoeschen, onStellung }: {
  x: Feststellung; rw: boolean; stellung: boolean; busy: boolean; onErledigt: (e: boolean) => void; onLoeschen: () => void; onStellung: (t: string) => void;
}) {
  const [t, setT] = useState(x.stellungnahme ?? '');
  return (
    <div style={{ borderBottom: '1px solid var(--sapList_BorderColor)', padding: '0.5rem 0', display: 'grid', gap: '0.25rem' }}>
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <ObjectStatus state={x.schwere === 'MANGEL' ? (x.erledigt ? 'Positive' : 'Negative') : 'Information'}>{x.schwere === 'MANGEL' ? (x.erledigt ? 'Mangel – erledigt' : 'Mangel') : 'Hinweis'}</ObjectStatus>
        <span style={{ flex: '1 1 16rem' }}>{x.text}</span>
        {rw && <Button design="Transparent" disabled={busy} onClick={() => onErledigt(!x.erledigt)}>{x.erledigt ? 'Wieder offen' : 'Erledigt'}</Button>}
        {rw && <Button design="Transparent" icon="delete" tooltip="Feststellung löschen" accessibleName="Feststellung löschen" disabled={busy} onClick={onLoeschen} />}
      </div>
      {stellung ? (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Input style={{ flex: '1 1 16rem' }} value={t} maxlength={4000} placeholder="Stellungnahme des Kassenwarts" accessibleName="Stellungnahme" onInput={(e) => setT(e.target.value)} />
          <Button disabled={busy || t === (x.stellungnahme ?? '')} onClick={() => onStellung(t)}>Stellungnahme sichern</Button>
        </div>
      ) : x.stellungnahme ? <Text className="portal-muted">Stellungnahme: {x.stellungnahme}</Text> : null}
    </div>
  );
}

/**
 * Kassenprüfer aus der Gruppe „Kassenprüfer“ (Mitgliedergruppen): Mehrfachauswahl, beim Tippen wird gesucht. Wer schon eingetragen,
 * aber nicht mehr in der Gruppe ist, bleibt in der Liste und lässt sich abwählen.
 */
function PrueferWahl({ wert, gruppe, onChange, bisher }: { wert: Person[]; gruppe: PrueferGruppe; onChange: (p: Person[]) => void; bisher?: string }) {
  const navigate = useNavigate();
  const darfGruppen = useCan()('tco.gruppen:display');
  const ehemalige = wert.filter((p) => !gruppe.personen.some((g) => g.adrnr === p.adrnr));
  const alle = [...gruppe.personen, ...ehemalige];
  return (
    <div className="hh-feld" style={{ display: 'grid', gap: '0.25rem' }}>
      <span>Kassenprüfer (aus der Gruppe „{gruppe.name ?? 'Kassenprüfer'}“)</span>
      {alle.length > 0 && (
        <MultiComboBox accessibleName="Kassenprüfer" style={{ width: '100%' }} filter="Contains" noTypeahead showClearIcon placeholder={wert.length ? '' : 'Name suchen oder auswählen'}
                       onSelectionChange={(e) => { const k = new Set(e.detail.items.map((x) => (x as HTMLElement).dataset.k)); onChange(alle.filter((p) => k.has(p.adrnr))); }}>
          {alle.map((p) => <MultiComboBoxItem key={p.adrnr} data-k={p.adrnr} text={p.name} additionalText={ehemalige.includes(p) ? 'nicht mehr in der Gruppe' : alle.some((x) => x !== p && x.name === p.name) ? `Nr. ${p.adrnr}` : undefined}
                                              selected={wert.some((x) => x.adrnr === p.adrnr)} />)}
        </MultiComboBox>
      )}
      {!gruppe.personen.length && (
        <MessageStrip design="Critical" hideCloseButton>
          {gruppe.name ? `In der Gruppe „${gruppe.name}“ ist noch niemand eingetragen.` : 'Es gibt noch keine Gruppe „Kassenprüfer“.'} Nimm die gewählten Kassenprüfer
          unter {darfGruppen ? <Link onClick={() => navigate('/tco/gruppen')}>Mitgliedergruppen</Link> : 'Mitgliedergruppen'} auf, dann stehen sie hier zur Auswahl.
        </MessageStrip>
      )}
      {bisher && !wert.length && <Text className="portal-muted portal-small">Bisher frei erfasst: {bisher} – bitte die Prüfer aus der Gruppe wählen.</Text>}
    </div>
  );
}
