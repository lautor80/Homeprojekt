import { useEffect, useState } from 'react';
import { istKlein } from '@core/geraet';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, Dialog, Input, Label, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem, Text, TextArea, ToggleButton } from '@ui5/webcomponents-react';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { betragLesen, runden } from '@core/zahlen';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { Empty, Section } from '@core/components/Section';
import { PdfDialog } from '@core/components/PdfDialog';
import { toast } from '@core/toast';
import { useCan } from '@core/session';
import { dat, eur } from '../util';
import { Preiswahl } from './Preiswahl';
import { pdfOeffnen, STATUS_STATE, STATUS_TEXT, VZ, wuensche, ZAHLART_TEXT, type Beleg, type Mengen, type Posten, type Preisliste, type Produkt, type Zahlart, type KasseStand, type Stueckelung, STUECKE } from './typen';
import './verzehr.css';

/**
 * Theke: Gastbelege anlegen, erweitern und kassieren (Bar/Karte/PayPal, Gutschein, Rückgeld), Beleg als PDF, E-Mail oder WhatsApp;
 * „Sofort kassieren“ ohne Namen (Laufkundschaft); Verzehr für Mitglieder ohne Handy anschreiben; heutige Positionen stornieren
 * (mit Rückfrage); Kassenbericht der Barkasse (Wechselgeld, Bareinnahmen, gezählt, Abgabe, Differenz).
 */
interface Karte { id: number; rgnr: string; betrag: number; status: 'OFFEN' | 'BEZAHLT' | 'FEHLGESCHLAGEN' | 'ABGEBROCHEN'; transaktion: string | null; hinweis: string | null; beleg?: Beleg | null }
interface Init { offen: Beleg[]; heute: Beleg[]; mitglieder: { adrnr: string; name: string }[]; paperless: boolean; mail: boolean; leser: string | null; karten: Karte[] }
type Modus = 'GAST' | 'MITGLIED';
interface HeutePosten extends Posten { person: string; status: string; gast: boolean; beleg_rgnr: string | null }

export function Theke() {
  const can = useCan();
  const admin = can('tco.verzehr:admin');
  const [liste, setListe] = useState<Preisliste | null>(null);
  const [init, setInit] = useState<Init | null>(null);
  const [heute, setHeute] = useState<HeutePosten[]>([]);
  const [modus, setModus] = useState<Modus>('GAST');
  const [mengen, setMengen] = useState<Mengen>({});
  const [gast, setGast] = useState({ rgnr: '' as string, gast_name: '', gast_gruppe: '', email: '', mobil: '' });
  const [adrnr, setAdrnr] = useState('');
  const [kasse, setKasse] = useState<Beleg | null>(null);
  const [detail, setDetail] = useState<{ beleg: Beleg; posten: Posten[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState<{ url: string; titel: string } | null>(null);
  const [stornoPos, setStornoPos] = useState<HeutePosten | null>(null);
  const [stornoBeleg, setStornoBeleg] = useState<Beleg | null>(null);
  const [kassenbericht, setKassenbericht] = useState(false);
  const [karte, setKarte] = useState<Karte | null>(null);
  const [kasseStand, setKasseStand] = useState<KasseStand | null>(null);
  const kasseLaden = () => api.get<KasseStand>(`${VZ}/theke/kasse`).then(setKasseStand).catch(() => setKasseStand(null));
  useEffect(() => { kasseLaden(); }, []);

  const laden = () => Promise.all([api.get<Preisliste>(`${VZ}/preisliste`), api.get<Init>(`${VZ}/theke`), api.get<HeutePosten[]>(`${VZ}/theke/heute`)])
    .then(([l, i, h]) => { setListe(l); setInit(i); setHeute(h); })
    .catch((e) => setError(e.message));
  useEffect(() => { laden(); }, []);

  async function aktion(fn: () => Promise<unknown>, meldung?: string) {
    setBusy(true); setError(null);
    try { await fn(); if (meldung) toast(meldung, 5000); await laden(); kasseLaden(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  const pdfZeigen = (rgnr: string) => (istKlein() ? pdfOeffnen(`${VZ}/belege/${rgnr}/pdf`, setError) : setPdf({ url: `${VZ}/belege/${rgnr}/pdf`, titel: `Beleg ${rgnr}` }));
  const belegOeffnen = (rgnr: string) => api.get<{ beleg: Beleg; posten: Posten[] }>(`${VZ}/belege/${rgnr}`).then(setDetail).catch((e) => setError(e.message));
  const warnen = (w: string[]) => { if (w?.length) setError(w.join('\n')); };

  async function buchen() {
    if (modus === 'GAST') {
      let rgnr = '';
      const ok = await aktion(async () => {
        const r = await api.post<{ rgnr: string }>(`${VZ}/theke/gast`, { rgnr: gast.rgnr || null, gast_name: gast.gast_name, gast_gruppe: gast.gast_gruppe || null, email: gast.email || null, mobil: gast.mobil || null, positionen: wuensche(mengen) });
        rgnr = r.rgnr;
      });
      if (ok) { setMengen({}); setGast({ ...gast, rgnr }); toast(`Auf Gastbeleg ${rgnr} gebucht.`); }
    } else {
      let text = '';
      const ok = await aktion(async () => { text = (await api.post<{ text: string }>(`${VZ}/theke/mitglied`, { adrnr, positionen: wuensche(mengen) })).text; });
      if (ok) { setMengen({}); toast(text, 5000); }
    }
  }
  /** Laufkundschaft: Beleg anlegen und gleich kassieren – ohne Namen heißt der Gast „Laufkundschaft“ */
  async function sofortKassieren() {
    let neu: Beleg | null = null;
    const ok = await aktion(async () => {
      const r = await api.post<{ rgnr: string; beleg: Beleg }>(`${VZ}/theke/gast`, { rgnr: null, gast_name: gast.gast_name || (gast.gast_gruppe ? '' : 'Laufkundschaft'), gast_gruppe: gast.gast_gruppe || null, email: gast.email || null, mobil: gast.mobil || null, positionen: wuensche(mengen) });
      neu = r.beleg;
    });
    if (ok && neu) { const b = neu as Beleg; setMengen({}); gastWaehlen(b); setKasse(b); }
  }
  /** Kartenzahlung am SumUp-Leser starten: der Kassieren-Dialog schließt, der Wartedialog fragt den Stand ab */
  async function karteSenden(b: Beleg, gutschein: string | null) {
    let k: Karte | null = null;
    const ok = await aktion(async () => { k = await api.post<Karte>(`${VZ}/theke/karte`, { rgnr: b.rgnr, gutschein }); });
    if (ok && k) { setKasse(null); setKarte(k); }
  }
  async function karteFertig(k: Karte) {
    setKarte(null);
    await laden(); kasseLaden();
    if (k.status === 'BEZAHLT') {
      toast(`${eur(k.betrag)} per Karte bezahlt (${k.rgnr}).`, 5000);
      if (k.hinweis) setError(k.hinweis);
      gastWaehlen(null);
      belegOeffnen(k.rgnr);
    } else if (k.status === 'FEHLGESCHLAGEN') setError(`Die Kartenzahlung für ${k.rgnr} ist nicht durchgegangen – der Beleg ist weiter offen. Nochmal versuchen oder anders kassieren.`);
    else if (k.status === 'OFFEN') toast('Die Kartenzahlung läuft weiter – unter Offene Gastbelege mit „Kartenzahlung prüfen“ nachsehen.', 6000);
    else toast('Kartenzahlung abgebrochen – der Beleg ist weiter offen.', 5000);
  }
  /** Thekendienst: Produkt ausverkauft bzw. wieder verfügbar */
  const ausverkauft = (p: Produkt, wert: boolean) => aktion(() => api.post(`${VZ}/artikel/${p.prod_key}/ausverkauft`, { ausverkauft: wert }), wert ? `${p.text}: ausverkauft.` : `${p.text}: wieder verfügbar.`);
  const gastWaehlen = (b: Beleg | null) => setGast(b ? { rgnr: b.rgnr, gast_name: b.gast_name ?? '', gast_gruppe: b.gast_gruppe ?? '', email: b.email ?? '', mobil: b.mobil ?? '' } : { rgnr: '', gast_name: '', gast_gruppe: '', email: '', mobil: '' });
  const offenerBeleg = init?.offen.find((b) => b.rgnr === gast.rgnr) ?? null;

  return (
    <AppPage title="Theke" subtitle="Gäste kassieren, Verzehr für Mitglieder anschreiben">
      <div className="portal-vz portal-vz--theke">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
        {!liste || !init ? (!error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
          <BusyIndicator active={busy} delay={300} style={{ display: 'block', width: '100%' }}>
            <div className="portal-busy-inhalt">
              <div className="portal-vz__kopf">
                <SegmentedButton onSelectionChange={(e) => { setModus((e.detail.selectedItems[0] as HTMLElement).dataset.m as Modus); setMengen({}); }}>
                  <SegmentedButtonItem data-m="GAST" icon="customer" selected={modus === 'GAST'}>Gast</SegmentedButtonItem>
                  <SegmentedButtonItem data-m="MITGLIED" icon="employee" selected={modus === 'MITGLIED'}>Mitglied</SegmentedButtonItem>
                </SegmentedButton>
                <div><div className="portal-vz__kopf-label">Offene Gastbelege</div><div className="portal-vz__kopf-wert">{init.offen.length} · {eur(init.offen.reduce((s, b) => s + b.betrag, 0))}</div></div>
              </div>

              {modus === 'GAST' ? (
                <Section title={offenerBeleg ? `Gastbeleg ${offenerBeleg.rgnr} erweitern` : 'Neuer Gastbeleg'} actions={offenerBeleg && <Button design="Transparent" icon="add" onClick={() => gastWaehlen(null)}>Neuer Gast</Button>}>
                  {init.offen.length > 0 && !offenerBeleg && (
                    <div className="portal-vz__feld" style={{ marginBottom: '0.75rem' }}>
                      <Label>Offenen Beleg fortsetzen</Label>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                        {init.offen.map((b) => (
                          <ToggleButton key={b.rgnr} pressed={false} onClick={() => gastWaehlen(b)}>{b.gast_name || b.gast_gruppe} · {eur(b.betrag)}</ToggleButton>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="portal-vz__aktionen" style={{ marginBottom: '0.75rem' }}>
                    <div className="portal-vz__feld"><Label>Name des Gastes</Label><Input value={gast.gast_name} onInput={(e) => setGast({ ...gast, gast_name: e.target.value })} style={{ width: '100%' }} placeholder={offenerBeleg ? '' : 'für „Sofort kassieren“ nicht nötig'} /></div>
                    <div className="portal-vz__feld"><Label>Gruppe / Verein</Label><Input value={gast.gast_gruppe} onInput={(e) => setGast({ ...gast, gast_gruppe: e.target.value })} style={{ width: '100%' }} placeholder="z. B. Gastverein Medenspiel" /></div>
                    <div className="portal-vz__feld"><Label>E-Mail (für den Beleg)</Label><Input type="Email" value={gast.email} onInput={(e) => setGast({ ...gast, email: e.target.value })} style={{ width: '100%' }} /></div>
                    <div className="portal-vz__feld"><Label>Mobil (WhatsApp)</Label><Input type="Tel" value={gast.mobil} onInput={(e) => setGast({ ...gast, mobil: e.target.value })} style={{ width: '100%' }} /></div>
                  </div>
                  <Preiswahl liste={liste} mengen={mengen} setMengen={setMengen} gast busy={busy} aktion={buchen} aktionText={offenerBeleg ? 'Hinzufügen' : 'Beleg anlegen'} seitlich onAusverkauft={ausverkauft}
                             zweiteAktion={!offenerBeleg && <Button icon="payment-approval" disabled={!wuensche(mengen).length || busy} onClick={sofortKassieren} tooltip="Beleg anlegen und gleich bezahlen lassen – ohne Namen als Laufkundschaft">Sofort kassieren</Button>}
                             zusatz={offenerBeleg && (
                               <div className="portal-vz__zeile" style={{ alignItems: 'center' }}>
                                 <span>Bisher auf dem Beleg: <strong>{eur(offenerBeleg.betrag)}</strong></span>
                                 <Button design="Emphasized" icon="payment-approval" disabled={busy || !offenerBeleg.betrag} onClick={() => setKasse(offenerBeleg)}>Kassieren</Button>
                               </div>
                             )} />
                </Section>
              ) : (
                <Section title="Verzehr für ein Mitglied anschreiben">
                  <div className="portal-vz__feld" style={{ marginBottom: '0.75rem' }}>
                    <Label required>Mitglied</Label>
                    <AuswahlBox eintraege={init.mitglieder.map((x) => ({ key: x.adrnr, text: x.name }))} wert={adrnr} onWaehle={(k) => setAdrnr(k ?? '')} placeholder="Name eingeben …" style={{ width: '100%' }} />
                  </div>
                  <Preiswahl liste={liste} mengen={mengen} setMengen={setMengen} gast={false} busy={busy || !adrnr} aktion={buchen} aktionText="Auf Konto anschreiben" seitlich onAusverkauft={ausverkauft} />
                </Section>
              )}

              <Section title="Offene Gastbelege" count={init.offen.length} flush>
                {init.offen.length ? (
                  <div className="portal-vz__liste">
                    {init.offen.map((b) => (
                      <div key={b.rgnr} className="portal-vz__eintrag">
                        <div style={{ minWidth: 0 }}>
                          <div className="portal-vz__eintrag-titel">{b.gast_name || b.gast_gruppe}{b.gast_name && b.gast_gruppe ? ` · ${b.gast_gruppe}` : ''}</div>
                          <div className="portal-vz__eintrag-info"><span>{b.rgnr}</span><span>{dat(b.datum)}</span><span>{b.posten} Pos.</span>{b.datum < new Date().toLocaleDateString('sv-SE') && <ObjectStatus state="Critical">von einem früheren Abend</ObjectStatus>}
                            {init.karten.some((k) => k.rgnr === b.rgnr) && <ObjectStatus state="Information">Kartenzahlung läuft</ObjectStatus>}</div>
                        </div>
                        <div className="portal-vz__eintrag-rechts">
                          <span>{eur(b.betrag)}</span>
                          <Button icon="detail-view" design="Transparent" tooltip="Positionen" onClick={() => belegOeffnen(b.rgnr)} />
                          {init.karten.find((k) => k.rgnr === b.rgnr)
                            ? <Button icon="synchronize" design="Emphasized" disabled={busy} onClick={() => setKarte(init.karten.find((k) => k.rgnr === b.rgnr)!)}>Kartenzahlung prüfen</Button>
                            : <Button icon="payment-approval" design="Emphasized" disabled={busy || !b.betrag} onClick={() => setKasse(b)}>Kassieren</Button>}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : <Empty>Keine offenen Gastbelege.</Empty>}
              </Section>

              <Section title="Heute" count={heute.length} flush>
                {heute.length ? (
                  <div className="portal-vz__liste">
                    {heute.map((p) => (
                      <div key={p.id} className="portal-vz__eintrag" style={p.storniert_am ? { opacity: 0.55 } : undefined}>
                        <div style={{ minWidth: 0 }}>
                          <div className="portal-vz__eintrag-titel">{p.anzahl} × {p.text} <span style={{ fontWeight: 400 }}>· {p.person}</span></div>
                          <div className="portal-vz__eintrag-info">
                            <span>{p.zeit}</span><span>{p.gast ? `Gast ${p.beleg_rgnr ?? ''}` : 'Mitgliedskonto'}</span>
                            <ObjectStatus state={STATUS_STATE[p.status]}>{STATUS_TEXT[p.status]}</ObjectStatus>
                            {p.storno_grund && <span>{p.storno_grund}</span>}
                          </div>
                        </div>
                        <div className="portal-vz__eintrag-rechts">
                          <span>{eur(p.betrag)}</span>
                          {p.status === 'OFFEN' && (
                            <Button icon="delete" design="Transparent" tooltip="Stornieren" disabled={busy} onClick={() => setStornoPos(p)} />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : <Empty>Heute noch keine Positionen.</Empty>}
              </Section>
              {init.heute.some((b) => b.status === 'BEZAHLT') && (
                <Section title="Heute kassiert" count={init.heute.filter((b) => b.status === 'BEZAHLT').length} flush>
                  <div className="portal-vz__liste">
                    {init.heute.filter((b) => b.status === 'BEZAHLT').map((b) => (
                      <div key={b.rgnr} className="portal-vz__eintrag">
                        <div style={{ minWidth: 0 }}>
                          <div className="portal-vz__eintrag-titel">{b.gast_name || b.gast_gruppe}</div>
                          <div className="portal-vz__eintrag-info"><span>{b.rgnr}</span><span>{b.zahlart ? ZAHLART_TEXT[b.zahlart] : ''}</span>{b.versand_art && <span>gesendet ({b.versand_art === 'MAIL' ? 'E-Mail' : 'WhatsApp'})</span>}</div>
                        </div>
                        <div className="portal-vz__eintrag-rechts"><span>{eur(b.betrag)}</span><Button icon="pdf-attachment" design="Transparent" tooltip="Beleg" onClick={() => belegOeffnen(b.rgnr)} /></div>
                      </div>
                    ))}
                  </div>
                </Section>
              )}
              {kasseStand && (
                <Section title="Barkasse" actions={<Button icon="money-bills" onClick={() => setKassenbericht(true)} disabled={busy}>Kassensturz</Button>} flush>
                  <div className="portal-vz__liste">
                    <div className="portal-vz__eintrag"><span>Wechselgeld (nach dem letzten Abschluss)</span><span>{eur(kasseStand.stand.anfang)}</span></div>
                    <div className="portal-vz__eintrag"><span>Bar kassiert seitdem ({kasseStand.stand.belege.length} {kasseStand.stand.belege.length === 1 ? 'Beleg' : 'Belege'})</span><span>{eur(kasseStand.stand.einnahmen)}</span></div>
                    <div className="portal-vz__eintrag"><strong>Soll in der Kasse</strong><strong>{eur(kasseStand.stand.anfang + kasseStand.stand.einnahmen)}</strong></div>
                    {kasseStand.berichte.slice(0, 5).map((k) => (
                      <div key={k.id} className="portal-vz__eintrag">
                        <div style={{ minWidth: 0 }}>
                          <div className="portal-vz__eintrag-titel">{k.art === 'ZWISCHEN' ? 'Zwischensturz' : 'Abschluss'} {k.erfasst_am.slice(8, 10)}.{k.erfasst_am.slice(5, 7)}. {k.erfasst_am.slice(11)} · {k.erfasst_von}</div>
                          <div className="portal-vz__eintrag-info"><span>bar {eur(k.einnahmen)}</span>{k.abgabe > 0 && <span>abgegeben {eur(k.abgabe)}{k.bestaetigt_am ? ' (Kassenwart hat bestätigt)' : ''}</span>}{k.bemerkung && <span>{k.bemerkung}</span>}</div>
                        </div>
                        <div className="portal-vz__eintrag-rechts">
                          <span>{eur(k.gezaehlt)}</span>
                          <ObjectStatus state={Math.abs(k.differenz) < 0.01 ? 'Positive' : 'Critical'}>{Math.abs(k.differenz) < 0.01 ? 'stimmt' : `${k.differenz > 0 ? '+' : ''}${eur(k.differenz)}`}</ObjectStatus>
                        </div>
                      </div>
                    ))}
                  </div>
                </Section>
              )}
            </div>
          </BusyIndicator>
        )}
      </div>

      {karte && <KarteDialog karte={karte} onFertig={karteFertig} />}
      {kasse && <KasseDialog beleg={kasse} busy={busy} leser={init?.leser ?? null} onKarte={(code) => karteSenden(kasse, code)} onClose={() => setKasse(null)} onKassieren={async (zahlart, gutschein) => {
        let erg: { text: string; warnungen: string[]; beleg: Beleg } | null = null;
        const ok = await aktion(async () => { erg = await api.post(`${VZ}/theke/kassieren`, { rgnr: kasse.rgnr, zahlart, gutschein: gutschein || null }); });
        setKasse(null);
        if (ok && erg) { const e = erg as { text: string; warnungen: string[]; beleg: Beleg }; toast(e.text, 5000); warnen(e.warnungen); gastWaehlen(null); setDetail({ beleg: e.beleg, posten: await api.get<{ posten: Posten[] }>(`${VZ}/belege/${kasse.rgnr}`).then((r) => r.posten) }); }
      }} />}
      {detail && <BelegDialog d={detail} busy={busy} mail={init?.mail ?? false} paperless={init?.paperless ?? false} admin={admin} onClose={() => setDetail(null)}
                              onPdf={() => pdfZeigen(detail.beleg.rgnr)}
                              onMail={async (an) => { let t = ''; if (await aktion(async () => { const r = await api.post<{ text: string; warnungen: string[] }>(`${VZ}/belege/${detail.beleg.rgnr}/mail`, { an: an || null }); t = r.text; warnen(r.warnungen); })) { toast(t, 5000); setDetail(null); } }}
                              onWhatsapp={async (mobil) => {
                                const win = window.open('about:blank', '_blank');
                                try { const r = await api.post<{ url: string }>(`${VZ}/belege/${detail.beleg.rgnr}/whatsapp`, { mobil: mobil || null }); if (win) win.location.href = r.url; else window.open(r.url, '_blank'); laden(); }
                                catch (e) { win?.close(); setError((e as Error).message); }
                              }}
                              onStorno={() => setStornoBeleg(detail.beleg)} />}
      <ConfirmDialog open={!!stornoPos} title="Position stornieren" confirmText="Stornieren" danger
                     text={stornoPos ? `${stornoPos.anzahl} × ${stornoPos.text} (${eur(stornoPos.betrag)}) von ${stornoPos.person} stornieren? Sie zählt danach nicht mehr.` : ''}
                     onCancel={() => setStornoPos(null)}
                     onConfirm={() => { const p = stornoPos!; setStornoPos(null); aktion(() => api.post(`${VZ}/theke/storno`, { id: p.id, grund: 'Theke' }), 'Position storniert.'); }} />
      <ConfirmDialog open={!!stornoBeleg} title="Beleg stornieren" confirmText="Beleg stornieren" danger askReason
                     text={stornoBeleg ? `Beleg ${stornoBeleg.rgnr} über ${eur(stornoBeleg.betrag)} mit allen Positionen stornieren?${stornoBeleg.gutschein_betrag ? ` Der eingelöste Gutschein (${eur(stornoBeleg.gutschein_betrag)}) bekommt sein Guthaben zurück.` : ''}` : ''}
                     onCancel={() => setStornoBeleg(null)}
                     onConfirm={async (grund) => { const b = stornoBeleg!; setStornoBeleg(null); if (await aktion(() => api.post(`${VZ}/belege/${b.rgnr}/storno`, { grund: grund || 'Theke' }), 'Beleg storniert.')) setDetail(null); }} />
      {kassenbericht && kasseStand && <KassenberichtDialog stand={kasseStand.stand} busy={busy} onClose={() => setKassenbericht(false)}
                                                           onSichern={async (d) => { let t = ''; if (await aktion(async () => { t = (await api.post<{ text: string }>(`${VZ}/theke/kasse`, d)).text; })) { toast(t, 6000); setKassenbericht(false); } }} />}
      {pdf && <PdfDialog url={pdf.url} title={pdf.titel} filename={`${pdf.titel.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.pdf`} onClose={() => setPdf(null)} />}
    </AppPage>
  );
}

/** Betrag aus der Eingabe (gemeinsame Umwandlung, deutsches Komma); leer oder ungültig = NaN */
const betrag = (t: string) => betragLesen(t) ?? NaN;
const r2 = runden;

function KasseDialog({ beleg, busy, leser, onKarte, onClose, onKassieren }: {
  beleg: Beleg; busy: boolean; leser: string | null; onKarte: (gutschein: string | null) => void; onClose: () => void; onKassieren: (z: Zahlart, gutschein: string | null) => void;
}) {
  const [zahlart, setZahlart] = useState<Zahlart>('BAR');
  const [gegeben, setGegeben] = useState('');
  const [code, setCode] = useState('');
  const [gs, setGs] = useState<{ nummer: string; rest: number; abzug: number } | null>(null);
  const [gsFehler, setGsFehler] = useState<string | null>(null);
  const [gsOffen, setGsOffen] = useState(false);
  const zuZahlen = r2(beleg.betrag - (gs?.abzug ?? 0));
  const [ohneLeser, setOhneLeser] = useState(false);
  const leserNutzen = !!leser && zahlart === 'KARTE' && zuZahlen > 0 && !ohneLeser;
  const geg = betrag(gegeben);
  const rueckgeld = gegeben && Number.isFinite(geg) ? r2(geg - zuZahlen) : null;
  // Schnellknöpfe: passend und die nächsten Scheine darüber
  const scheine = [...new Set([zuZahlen, ...[5, 10, 20, 50, 100].filter((x) => x > zuZahlen)].slice(0, 4))];
  async function pruefen() {
    setGsFehler(null); setGs(null);
    try { const r = await api.post<{ nummer: string; rest: number; abzug: number }>(`${VZ}/theke/gutschein`, { code, rgnr: beleg.rgnr }); setGs(r); }
    catch (e) { setGsFehler((e as Error).message); }
  }
  return createPortal(
    <Dialog open stretch={istKlein()} headerText={`${eur(beleg.betrag)} kassieren`} onClose={onClose}
            footer={<FussLeiste endContent={<>
              {leserNutzen
                ? <Button design="Emphasized" icon="credit-card" disabled={busy || (!!code && !gs)} onClick={() => onKarte(gs ? code : null)}>An Kartenleser senden</Button>
                : <Button design="Emphasized" icon="payment-approval" disabled={busy || (!!code && !gs)} onClick={() => onKassieren(zahlart, gs ? code : null)}>Kassiert – Beleg erstellen</Button>}
              <Button onClick={onClose}>Abbrechen</Button></>} />}>
      <div className="portal-vz__form" style={{ maxWidth: '26rem' }}>
        <Text>{beleg.gast_name || beleg.gast_gruppe}{beleg.gast_name && beleg.gast_gruppe ? ` · ${beleg.gast_gruppe}` : ''} · {beleg.rgnr}</Text>
        {!gsOffen && !gs ? (
          <Button design="Transparent" icon="credit-card" onClick={() => setGsOffen(true)} style={{ alignSelf: 'flex-start' }}>Gutschein einlösen</Button>
        ) : (
          <div className="portal-vz__feld">
            <Label>Gutschein-Code</Label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <Input value={code} placeholder="XXXX-XXXX-XXXX" style={{ flex: 1 }} onInput={(e) => { setCode(e.target.value); setGs(null); setGsFehler(null); }} />
              <Button disabled={busy || code.replace(/[^A-Za-z0-9]/g, '').length < 12} onClick={pruefen}>Prüfen</Button>
            </div>
            {gs && <MessageStrip design="Positive" hideCloseButton>{gs.nummer}: Guthaben {eur(gs.rest)} – davon {eur(gs.abzug)} auf diesen Beleg{gs.rest > gs.abzug ? `, ${eur(r2(gs.rest - gs.abzug))} bleiben für später` : ''}.</MessageStrip>}
            {gsFehler && <MessageStrip design="Negative" hideCloseButton>{gsFehler}</MessageStrip>}
          </div>
        )}
        {zuZahlen > 0 ? (
          <>
            <div className="portal-vz__feld">
              <Label>{gs ? `Rest ${eur(zuZahlen)} bezahlt per` : 'Bezahlt per'}</Label>
              <div className="portal-vz__aktionen portal-vz__aktionen--3">
                {(['BAR', 'KARTE', 'PAYPAL'] as Zahlart[]).map((z) => (
                  <ToggleButton key={z} pressed={zahlart === z} design={zahlart === z ? 'Emphasized' : 'Default'} onClick={() => setZahlart(z)}>{ZAHLART_TEXT[z]}</ToggleButton>
                ))}
              </div>
            </div>
            {zahlart === 'KARTE' && leser && (
              <div className="portal-vz__feld">
                <Text>{ohneLeser ? 'Die Karte wurde schon anders bezahlt – nur als Karte vermerken.' : `${eur(zuZahlen)} gehen an den Kartenleser „${leser}“. Der Gast hält die Karte an den Leser; der Beleg wird kassiert, sobald SumUp die Zahlung meldet.`}</Text>
                <Button design="Transparent" style={{ alignSelf: 'flex-start' }} onClick={() => setOhneLeser(!ohneLeser)}>{ohneLeser ? 'Doch über den Kartenleser' : 'Ohne Kartenleser vermerken'}</Button>
              </div>
            )}
            {zahlart === 'BAR' && (
              <div className="portal-vz__feld">
                <Label>Gegeben</Label>
                <div className="portal-vz__schnell">
                  {scheine.map((x) => <Button key={x} design={geg === x ? 'Emphasized' : 'Default'} onClick={() => setGegeben(String(x).replace('.', ','))}>{x === zuZahlen ? 'passend' : `${x} €`}</Button>)}
                  <Input value={gegeben} placeholder="Betrag" type="Text" inputMode="decimal" style={{ width: '7rem' }} onInput={(e) => setGegeben(e.target.value)} />
                </div>
                {rueckgeld !== null && (rueckgeld >= 0
                  ? <div className="portal-vz__zeile"><span>Rückgeld</span><span className="portal-vz__rueckgeld">{eur(rueckgeld)}</span></div>
                  : <MessageStrip design="Critical" hideCloseButton>Es fehlen noch {eur(-rueckgeld)}.</MessageStrip>)}
              </div>
            )}
          </>
        ) : <MessageStrip design="Positive" hideCloseButton>Der Gutschein deckt den ganzen Beleg.</MessageStrip>}
        <Text className="portal-muted portal-small">Nach dem Kassieren kannst du den Beleg als PDF zeigen oder per E-Mail/WhatsApp senden.</Text>
      </div>
    </Dialog>,
    document.body,
  );
}

/** Warten auf den Kartenleser: fragt alle 2 Sekunden den Stand ab; Abbrechen am Leser, solange er auf die Karte wartet */
function KarteDialog({ karte, onFertig }: { karte: Karte; onFertig: (k: Karte) => void }) {
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => {
    let aus = false;
    const t = setInterval(async () => {
      if (aus) return;
      try { const k = await api.get<Karte>(`${VZ}/theke/karte/${karte.id}`); if (k.status !== 'OFFEN' && !aus) { aus = true; onFertig(k); } setFehler(null); }
      catch (e) { setFehler((e as Error).message); }
    }, 2000);
    return () => { aus = true; clearInterval(t); };
  }, [karte.id]);
  async function abbrechen() {
    setLaeuft(true);
    try { onFertig(await api.post<Karte>(`${VZ}/theke/karte/${karte.id}/abbrechen`, {})); } catch (e) { setFehler((e as Error).message); setLaeuft(false); }
  }
  return createPortal(
    <Dialog open headerText={`${eur(karte.betrag)} am Kartenleser`} onClose={() => onFertig({ ...karte, status: 'OFFEN' })}
            footer={<FussLeiste endContent={<>
              <Button design="Negative" disabled={laeuft} onClick={abbrechen}>Zahlung abbrechen</Button>
              <Button onClick={() => onFertig({ ...karte, status: 'OFFEN' })}>Im Hintergrund weiter</Button></>} />}>
      <div className="portal-vz__form" style={{ maxWidth: '24rem', alignItems: 'center', textAlign: 'center' }}>
        <BusyIndicator active size="L" />
        <Text>Bitte die Karte oder das Handy an den Kartenleser halten.</Text>
        <Text className="portal-muted portal-small">Beleg {karte.rgnr}. Sobald SumUp die Zahlung meldet, ist der Beleg kassiert – auch wenn du diesen Dialog schließt.</Text>
        {fehler && <MessageStrip design="Critical" hideCloseButton>{fehler}</MessageStrip>}
      </div>
    </Dialog>,
    document.body,
  );
}


export type KasseDaten = { art: 'ABSCHLUSS' | 'ZWISCHEN'; anfang: number; gezaehlt: number; abgabe: number; bemerkung: string | null; stueckelung: Stueckelung | null };

/**
 * Kassensturz: Bargeld nach Scheinen und Münzen zählen (oder nur die Summe), Soll und Ist je Zahlart (Karte am SumUp-Leser ist
 * von SumUp bestätigt, ohne Leser vermerkte Karte bitte in SumUp prüfen), Differenz mit Grund. Zwischensturz = nur zählen und
 * festhalten (Übergabe an den nächsten Thekendienst), Abschluss = Kassenbericht mit Abgabe an den Kassenwart.
 */
function KassenberichtDialog({ stand, busy, onClose, onSichern }: { stand: KasseStand['stand']; busy: boolean; onClose: () => void; onSichern: (d: KasseDaten) => void }) {
  const [anfang, setAnfang] = useState(String(stand.anfang).replace('.', ','));
  const [zaehlliste, setZaehlliste] = useState(!istKlein());
  const [stueck, setStueck] = useState<Record<string, string>>({});
  const [gezaehltText, setGezaehltText] = useState('');
  const [abgabe, setAbgabe] = useState<string | null>(null);
  const [bemerkung, setBemerkung] = useState('');
  const anzahl = (w: string) => { const x = Number((stueck[w] ?? '').trim() || 0); return Number.isInteger(x) && x >= 0 ? x : NaN; };
  const klein = stueck.kleingeld?.trim() ? betrag(stueck.kleingeld) : 0;
  const listeSumme = r2(STUECKE.reduce((s, w) => s + w * anzahl(String(w)), 0) + klein);
  const listeOk = STUECKE.every((w) => Number.isFinite(anzahl(String(w)))) && Number.isFinite(klein) && klein >= 0;
  const hatListe = zaehlliste && (STUECKE.some((w) => (stueck[String(w)] ?? '').trim()) || !!stueck.kleingeld?.trim());
  const g = zaehlliste ? (hatListe && listeOk ? listeSumme : NaN) : betrag(gezaehltText);
  const a = betrag(anfang);
  const soll = r2((Number.isFinite(a) ? a : 0) + stand.einnahmen);
  const diff = Number.isFinite(g) ? r2(g - soll) : null;
  // Vorschlag: alles über dem Wechselgeld geht an den Kassenwart
  const abgabeVorschlag = Number.isFinite(g) && Number.isFinite(a) ? Math.max(0, r2(g - a)) : 0;
  const ab = abgabe === null ? abgabeVorschlag : abgabe.trim() ? betrag(abgabe) : 0;
  const grundFehlt = diff !== null && Math.abs(diff) >= 0.01 && !bemerkung.trim();
  const basisOk = Number.isFinite(a) && a >= 0 && Number.isFinite(g) && g >= 0 && !grundFehlt;
  const abschlussOk = basisOk && Number.isFinite(ab) && ab >= 0 && ab <= g;
  const z = stand.zahlarten;
  const daten = (art: 'ABSCHLUSS' | 'ZWISCHEN'): KasseDaten => ({
    art, anfang: a, gezaehlt: g, abgabe: art === 'ABSCHLUSS' ? ab : 0, bemerkung: bemerkung.trim() || null,
    stueckelung: hatListe ? { ...Object.fromEntries(STUECKE.filter((w) => anzahl(String(w)) > 0).map((w) => [String(w), anzahl(String(w))])), ...(klein ? { kleingeld: klein } : {}) } : null,
  });
  return createPortal(
    <Dialog open stretch={istKlein()} headerText="Kassensturz" onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="save" disabled={busy || !abschlussOk} onClick={() => onSichern(daten('ABSCHLUSS'))}>Abschluss – Kassenbericht</Button>
              <Button icon="history" disabled={busy || !basisOk} onClick={() => onSichern(daten('ZWISCHEN'))} tooltip="Nur zählen und festhalten, z. B. bei der Übergabe an den nächsten Thekendienst – ohne Abgabe">Zwischensturz</Button>
              <Button onClick={onClose}>Abbrechen</Button></>} />}>
      <div className="portal-vz__sturz">
        <div className="portal-vz__form">
          <div className="portal-vz__feld"><Label>Wechselgeld zu Beginn</Label><Input value={anfang} inputMode="decimal" onInput={(e) => setAnfang(e.target.value)} style={{ width: '100%' }} /></div>
          <div className="portal-vz__feld">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Label required>Bargeld zählen</Label>
              <Button design="Transparent" onClick={() => setZaehlliste(!zaehlliste)}>{zaehlliste ? 'Nur Summe eingeben' : 'Nach Scheinen und Münzen'}</Button>
            </div>
            {zaehlliste ? (
              <div className="portal-vz__zaehl">
                {STUECKE.map((w) => (
                  <div key={w} className="portal-vz__zaehlzeile">
                    <span>{w} €</span>
                    <Input value={stueck[String(w)] ?? ''} inputMode="numeric" placeholder="0" accessibleName={`Anzahl ${w} €`} style={{ width: '5rem' }}
                           valueState={Number.isFinite(anzahl(String(w))) ? 'None' : 'Negative'} onInput={(e) => setStueck({ ...stueck, [String(w)]: e.target.value })} />
                    <span className="portal-vz__zaehlbetrag">{Number.isFinite(anzahl(String(w))) && anzahl(String(w)) ? eur(w * anzahl(String(w))) : ''}</span>
                  </div>
                ))}
                <div className="portal-vz__zaehlzeile">
                  <span>Kleingeld (50 ct … 1 ct)</span>
                  <Input value={stueck.kleingeld ?? ''} inputMode="decimal" placeholder="0,00 €" accessibleName="Kleingeld in Euro" style={{ width: '5rem' }} onInput={(e) => setStueck({ ...stueck, kleingeld: e.target.value })} />
                  <span />
                </div>
                <div className="portal-vz__zaehlzeile portal-vz__zeile--summe"><span>Gezählt</span><span /><span className="portal-vz__zaehlbetrag">{hatListe && listeOk ? eur(listeSumme) : '–'}</span></div>
              </div>
            ) : <Input value={gezaehltText} inputMode="decimal" placeholder="Bargeld in der Kasse" onInput={(e) => setGezaehltText(e.target.value)} style={{ width: '100%' }} />}
          </div>
        </div>
        <div className="portal-vz__form">
          <div className="portal-vz__feld">
            <Label>Soll und Ist je Zahlart (seit dem letzten Abschluss)</Label>
            <div className="portal-vz__sollist">
              <span className="portal-vz__sollist-kopf">Zahlart</span><span className="portal-vz__sollist-kopf">Soll</span><span className="portal-vz__sollist-kopf">Ist</span>
              <span>Bar (Wechselgeld + {eur(stand.einnahmen)})</span><span>{eur(soll)}</span>
              <span>{Number.isFinite(g) ? eur(g) : '–'}{diff !== null && <ObjectStatus state={Math.abs(diff) < 0.01 ? 'Positive' : 'Critical'} style={{ marginLeft: '0.375rem' }}>{Math.abs(diff) < 0.01 ? 'stimmt' : `${diff > 0 ? '+' : ''}${eur(diff)}`}</ObjectStatus>}</span>
              {z.karte_leser > 0 && <><span>Karte am SumUp-Leser</span><span>{eur(z.karte_leser)}</span><span><ObjectStatus state="Positive">von SumUp bestätigt</ObjectStatus></span></>}
              {z.karte_vermerkt > 0 && <><span>Karte ohne Leser vermerkt</span><span>{eur(z.karte_vermerkt)}</span><span><ObjectStatus state="Critical">in SumUp prüfen</ObjectStatus></span></>}
              {z.paypal > 0 && <><span>PayPal</span><span>{eur(z.paypal)}</span><span><ObjectStatus state="Critical">in PayPal prüfen</ObjectStatus></span></>}
              {z.gutschein > 0 && <><span>Gutschein</span><span>{eur(z.gutschein)}</span><span className="portal-muted">–</span></>}
            </div>
          </div>
          {diff !== null && Math.abs(diff) >= 0.01 && <MessageStrip design="Critical" hideCloseButton>Differenz {diff > 0 ? '+' : ''}{eur(diff)} – bitte unten kurz den Grund eintragen.</MessageStrip>}
          <div className="portal-vz__feld"><Label required={diff !== null && Math.abs(diff) >= 0.01}>Grund / Bemerkung</Label><TextArea value={bemerkung} rows={2} onInput={(e) => setBemerkung(e.target.value)} /></div>
          <div className="portal-vz__feld">
            <Label>Beim Abschluss an den Kassenwart abgegeben</Label>
            <Input value={abgabe ?? (abgabeVorschlag ? String(abgabeVorschlag).replace('.', ',') : '')} inputMode="decimal" placeholder="0,00" onInput={(e) => setAbgabe(e.target.value)} style={{ width: '100%' }} />
            {Number.isFinite(g) && Number.isFinite(ab) && <Text className="portal-muted portal-small">Bleibt als Wechselgeld in der Kasse: {eur(Math.max(0, r2(g - ab)))}</Text>}
          </div>
          <Text className="portal-muted portal-small">Zwischensturz: nur zählen und festhalten (z. B. Übergabe an den nächsten Thekendienst), ohne Abgabe. Abschluss: Kassenbericht mit Abgabe; der Kassenwart bestätigt den Empfang im Verzehrbuch.</Text>
        </div>
      </div>
    </Dialog>,
    document.body,
  );
}

function BelegDialog({ d, busy, mail, paperless, admin, onClose, onPdf, onMail, onWhatsapp, onStorno }: {
  d: { beleg: Beleg; posten: Posten[] }; busy: boolean; mail: boolean; paperless: boolean; admin: boolean; onClose: () => void;
  onPdf: () => void; onMail: (an: string) => void; onWhatsapp: (mobil: string) => void; onStorno: () => void;
}) {
  const b = d.beleg;
  const [an, setAn] = useState(b.email ?? '');
  const [mobil, setMobil] = useState(b.mobil ?? '');
  return createPortal(
    <Dialog open stretch={istKlein()} headerText={`Beleg ${b.rgnr}`} onClose={onClose}
            footer={<FussLeiste startContent={admin && b.status !== 'STORNIERT' ? <Button design="Negative" icon="delete" disabled={busy} onClick={onStorno}>Beleg stornieren</Button> : undefined}
                         endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      <div className="portal-vz__form">
        <div className="portal-vz__zeile"><span><strong>{b.gast_name || b.gast_gruppe || b.person}</strong>{b.gast_name && b.gast_gruppe ? ` · ${b.gast_gruppe}` : ''}</span><ObjectStatus state={STATUS_STATE[b.status]} inverted>{STATUS_TEXT[b.status]}{b.zahlart ? ` · ${ZAHLART_TEXT[b.zahlart]}` : ''}</ObjectStatus></div>
        <div className="portal-vz__liste" style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem' }}>
          {d.posten.filter((p) => !p.storniert_am).map((p) => (
            <div key={p.id} className="portal-vz__eintrag"><span>{p.anzahl} × {p.text}</span><span>{eur(p.betrag)}</span></div>
          ))}
          <div className="portal-vz__eintrag"><strong>Gesamt</strong><strong>{eur(b.betrag)}</strong></div>
          {!!b.gutschein_betrag && <div className="portal-vz__eintrag"><span>davon mit Gutschein</span><span>{eur(b.gutschein_betrag)}</span></div>}
        </div>
        <div className="portal-vz__aktionen portal-vz__aktionen--3">
          <Button icon="pdf-attachment" onClick={onPdf}>PDF</Button>
          <Button icon="email" disabled={!mail || busy} tooltip={mail ? undefined : 'E-Mail-Versand (n8n) nicht eingerichtet'} onClick={() => onMail(an)}>E-Mail</Button>
          <Button icon="discussion" disabled={!paperless || busy} tooltip={paperless ? undefined : 'Für WhatsApp wird Paperless benötigt'} onClick={() => onWhatsapp(mobil)}>WhatsApp</Button>
        </div>
        <div className="portal-vz__aktionen">
          <div className="portal-vz__feld"><Label>E-Mail an</Label><Input type="Email" value={an} onInput={(e) => setAn(e.target.value)} style={{ width: '100%' }} /></div>
          <div className="portal-vz__feld"><Label>Mobilnummer</Label><Input type="Tel" value={mobil} onInput={(e) => setMobil(e.target.value)} style={{ width: '100%' }} /></div>
        </div>
      </div>
    </Dialog>,
    document.body,
  );
}
