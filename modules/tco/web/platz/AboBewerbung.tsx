import { useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, Label, Link, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import '../sport/spielerdaten.css';
import './platz.css';
import { api } from '@core/api';
import { Empty, Section } from '@core/components/Section';
import { FussLeiste } from '@core/components/DialogFuss';
import { toast } from '@core/toast';
import { useCan } from '@core/session';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO, dat, eur } from '../util';
import { AboRaster, SaisonUmschalter, WT_KURZ, hm, type SaisonInfo, type ZellAnsicht } from './AboRaster';

/**
 * Abo-Bewerbung für die Halle (#11): sieben Tage auf einen Blick, je Stunde der Stand aus Sicht des Benutzers.
 * Seit 20.12.2026: laufende Saison (Rest, Festbetrag) und Folgesaison umschaltbar, Bewerbung jederzeit; Klick auf eine Stunde öffnet
 * einen Dialog – dort auch das Vorjahres-Abo bestätigen, nur einen Teil behalten oder abgeben.
 * Nichts davon bucht – ein Abo entsteht erst mit der Freigabe durch den Kassenwart (Platzverwaltung → Abos).
 */
const PB = `${TCO}/platz`;

export type Saison = SaisonInfo;
interface Feld { platz_id: number; wochentag: number; von: number; bis: number; status: string; wartende: number; position: number | null; wunsch_id: number | null; preis: number | null; einheiten: number; gesamt: number; hinweis: string | null }
interface Mein { id: number; saison_id: number; saison: string; art: string; platz: string; platz_id: number; wochentag: number; von: string; bis: string; status: string; text: string; wartende: number; position: number | null; annehmen_bis: string | null; kosten: string | null }
interface Raster { saison: (Saison & { start_am: string | null }) | null; saisonen: SaisonInfo[]; unterjaehrig: boolean; plaetze: { id: number; name: string }[]; felder: Feld[]; meine: Mein[]; maxBewerbungen: number }

const FELD: Record<string, { titel: string; klasse: string }> = {
  frei: { titel: 'Frei', klasse: 'frei' }, vergeben: { titel: 'Vergeben', klasse: 'vergeben' }, offen: { titel: 'Mein Abo', klasse: 'offen' },
  bestaetigt: { titel: 'Mein Abo', klasse: 'mein' }, freigegeben: { titel: 'Mein Abo', klasse: 'mein' }, bewerbung: { titel: 'Beworben', klasse: 'bewerbung' },
  angebot: { titel: 'Angebot', klasse: 'offen' }, angenommen: { titel: 'Angenommen', klasse: 'mein' }, gesperrt: { titel: 'Belegt', klasse: 'gesperrt' },
  bisher: { titel: 'Mein Abo', klasse: 'bisher' },
};
export const STATUS: Record<string, string> = {
  OFFEN: 'Bestätigung offen', BESTAETIGT: 'bestätigt – wartet auf Freigabe', ABGEGEBEN: 'abgegeben', VERFALLEN: 'verfallen', WARTET: 'auf der Warteliste',
  ANGEBOTEN: 'angeboten', ANGENOMMEN: 'angenommen – wartet auf Freigabe', ABGELEHNT: 'abgelehnt', ZURUECKGEZOGEN: 'zurückgezogen', FREIGEGEBEN: 'freigegeben',
  UEBERNOMMEN: 'übernommen – Abo läuft weiter', VORGEMERKT: 'vom Verein vorgemerkt', RESERVIERT: 'reserviert (ohne Frist)',
};
export const REIHENFOLGE = 'Mitglieder vor Nichtmitgliedern, dann höherer Hallenumsatz der letzten drei Jahre, dann früherer Eingang';

export function AboBewerbung() {
  const can = useCan();
  const navigate = useNavigate();
  const admin = can('tco.platz:admin');
  const [r, setR] = useState<Raster | null>(null);
  const [saisonId, setSaisonId] = useState<number | null>(null);
  const [platz, setPlatz] = useState<number | null>(null);
  const [wahl, setWahl] = useState<Feld | null>(null);
  const [bis, setBis] = useState<number | null>(null);
  const [option, setOption] = useState<'bestaetigen' | 'teilen' | 'abgeben'>('bestaetigen');
  const [teil, setTeil] = useState<{ von: number; bis: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const laden = async (id = saisonId) => {
    try {
      const x = await api.get<Raster>(`${PB}/abowunsch${id ? `?saison=${id}` : ''}`);
      setR(x);
      setSaisonId(x.saison?.id ?? null);
      setPlatz((p) => p ?? x.plaetze[0]?.id ?? null);
    } catch (e) { setFehler((e as Error).message); }
  };
  useEffect(() => { laden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const schliessen = () => { setWahl(null); setBis(null); setTeil(null); setOption('bestaetigen'); };
  const tun = async (fn: () => Promise<{ text?: string }>) => {
    setBusy(true); setFehler(null);
    try { const x = await fn(); toast(x.text ?? 'Gespeichert.', 7000); schliessen(); await laden(); }
    catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  };
  const aktion = (id: number, a: string, body: object = {}) => tun(() => api.post<{ text?: string }>(`${PB}/abowunsch/${id}/${a}`, body));

  if (!r) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  const s = r.saison;
  const felder = r.felder.filter((f) => f.platz_id === platz);
  // mehrere Stunden am Stück: ab der gewählten Stunde, solange der Tag weitergeht
  const enden = wahl ? felder.filter((f) => f.wochentag === wahl.wochentag && f.von >= wahl.von).sort((a, b) => a.von - b.von)
    .filter((f, i, l) => i === 0 || l[i - 1].bis === f.von).filter((f, i, l) => l.slice(0, i + 1).every((x) => x.status !== 'gesperrt')).map((f) => f.bis) : [];
  const mein = wahl?.wunsch_id ? r.meine.find((m) => m.id === wahl.wunsch_id) ?? null : null;
  const minuten = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const zeigeAktionen = (m: Mein) => (
    <span style={{ display: 'inline-flex', gap: '0.5rem', flexWrap: 'wrap' }}>
      {m.status === 'OFFEN' && <Button design="Emphasized" disabled={busy} onClick={() => aktion(m.id, 'bestaetigen')}>Abo bestätigen</Button>}
      {(m.status === 'OFFEN' || m.status === 'BESTAETIGT') && <Button disabled={busy} onClick={() => aktion(m.id, 'abgeben')}>Abo nicht verlängern</Button>}
      {m.status === 'WARTET' && <Button disabled={busy} onClick={() => aktion(m.id, 'zurueckziehen')}>Bewerbung zurückziehen</Button>}
      {m.status === 'ANGEBOTEN' && <Button design="Emphasized" disabled={busy} onClick={() => aktion(m.id, 'annehmen')}>Angebot annehmen</Button>}
      {m.status === 'ANGEBOTEN' && <Button disabled={busy} onClick={() => aktion(m.id, 'ablehnen')}>Ablehnen</Button>}
    </span>
  );
  const ansicht = (f: Feld): ZellAnsicht => {
    const a = FELD[f.status] ?? FELD.frei;
    const zeile = f.status === 'gesperrt' || f.status === 'bisher' ? f.hinweis
      : f.position != null ? `Platz ${f.position} von ${f.wartende} (vorläufig)` : f.wartende ? `${f.wartende} warte${f.wartende === 1 ? 't' : 'n'}`
        : f.status === 'frei' ? 'bewerben' : f.status === 'offen' ? 'bitte bestätigen' : '';
    const preis = f.status === 'frei' && f.preis != null
      ? <span className="portal-abo__preis">{f.preis ? <>{eur(f.gesamt)}<small> · {r.unterjaehrig ? `${f.einheiten} × ${eur(f.preis)}` : 'Abo-Preis'}</small></> : 'kostenfrei'}</span> : null;
    return { klasse: a.klasse, titel: a.titel, zeilen: [zeile, preis].filter(Boolean), gesperrt: f.status === 'gesperrt',
      tooltip: f.status === 'frei' && f.preis ? (r.unterjaehrig ? `${f.einheiten} Einheiten × ${eur(f.preis)} (Einzelpreis – Festbetrag, eine Rechnung)` : `Abo-Preis ${eur(f.gesamt)} für die ganze Saison (${f.einheiten} Termine)`) : undefined };
  };
  // Vorjahres-Abo über mehrere Stunden: Teil wählen (volle Stunden am Stück)
  const stunden = mein && mein.art === 'BESTAETIGUNG' ? (() => { const out: number[] = []; for (let m = minuten(mein.von); m <= minuten(mein.bis); m += 60) out.push(m); return out; })() : [];
  const mehrstuendig = stunden.length > 2;
  const t = teil ?? (mein ? { von: minuten(mein.von), bis: minuten(mein.von) + 60 } : null);
  const istBestaetigung = !!mein && mein.art === 'BESTAETIGUNG' && ['OFFEN', 'BESTAETIGT'].includes(mein.status);
  const folge = s?.art === 'FOLGE';
  // wirksame Wahl: bestätigen nur, solange offen; „Teil behalten“ nur bei mehreren Stunden
  const opt = option === 'bestaetigen' && mein?.status !== 'OFFEN' ? (mehrstuendig ? 'teilen' : 'abgeben') : option === 'teilen' && !mehrstuendig ? 'abgeben' : option;

  return (
    <>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      {!s ? <Section title="Abo-Bewerbung" flush><Empty>Derzeit ist keine Saison zur Bewerbung geöffnet.</Empty></Section> : (
        <>
          <MessageStrip hideCloseButton style={{ marginBottom: '0.75rem' }}>
            {folge && !s.gestartet
              ? <>Folgesaison {s.name} ({dat(s.von)} bis {dat(s.bis)}): Bewerben geht ab sofort. Die bisherigen Abonnenten werden {s.start_am ? `ab ${dat(s.start_am)}` : 'vor der Saison'} gebeten, ihr Abo bis {dat(s.bestaetigen_bis)} zu bestätigen; ab {dat(s.nachruecken_ab)} werden freie Stunden der Warteliste angeboten.</>
              : <>Saison {s.name} ({dat(s.von)} bis {dat(s.bis)}): Bisherige Abonnenten bestätigen bis {dat(s.bestaetigen_bis)}. Ab {dat(s.nachruecken_ab)} werden freie Stunden der Warteliste angeboten.</>}
            {' '}Es entscheidet die Reihenfolge auf der Warteliste. Eine Bewerbung bucht nichts; das Abo gilt erst nach der Freigabe durch den Kassenwart.
            {r.unterjaehrig ? ` Die Saison läuft bereits: berechnet werden die Einheiten bis ${dat(s.bis)} zum Einzelpreis der jeweiligen Stunde. Dieser Betrag steht mit der Freigabe fest und wird einmalig in einer Rechnung abgerechnet – keine Einzelabrechnung; einzelne Termine lassen sich danach nicht stornieren.` : ''}
          </MessageStrip>
          {r.meine.length > 0 && (
            <Section title="Meine Abos und Bewerbungen" count={r.meine.length} flush>
              <div className="portal-abo__karten">
                {r.meine.map((m) => (
                  <div key={m.id} className="portal-abo__karte">
                    <b>{m.text}</b>
                    <span className="portal-muted">{m.platz} · {m.art === 'BESTAETIGUNG' ? 'Abo des Vorjahres' : 'Bewerbung'}{r.saisonen.length > 1 ? ` · Saison ${m.saison}` : ''}</span>
                    <ObjectStatus state={['BESTAETIGT', 'ANGENOMMEN', 'FREIGEGEBEN'].includes(m.status) ? 'Positive' : ['OFFEN', 'ANGEBOTEN'].includes(m.status) ? 'Critical' : 'None'}>{STATUS[m.status] ?? m.status}</ObjectStatus>
                    {m.position != null && <span>Position {m.position} von {m.wartende} (vorläufig)</span>}
                    {m.art === 'BESTAETIGUNG' && m.wartende > 0 && <span>{m.wartende} Interessent{m.wartende === 1 ? '' : 'en'} auf der Warteliste</span>}
                    {m.annehmen_bis && <span>annehmen bis {dat(m.annehmen_bis)}</span>}
                    {m.kosten && <span>{m.kosten}</span>}
                    <div className="portal-abo__karte-aktionen">{zeigeAktionen(m)}</div>
                  </div>
                ))}
              </div>
            </Section>
          )}
          <Section title="Hallenstunden der Woche" flush actions={r.plaetze.length > 1 ? (
            <Select style={{ width: '12rem' }} onChange={(e) => { setPlatz(Number((e.detail.selectedOption as HTMLElement).dataset.id)); schliessen(); }}>
              {r.plaetze.map((p) => <Option key={p.id} data-id={p.id} selected={p.id === platz}>{p.name}</Option>)}
            </Select>
          ) : undefined}>
            {r.saisonen.length > 1 && (
              <div className="portal-abo__kopfzeile">
                <SaisonUmschalter saisonen={r.saisonen} id={s.id} onWahl={(id) => { schliessen(); laden(id); }} />
              </div>
            )}
            <div className="portal-abo__legende">
              <span><i className="portal-abo__f--mein" />Mein Abo</span>{r.felder.some((f) => f.status === 'bisher') && <span><i className="portal-abo__f--bisher" />Mein Abo – verlängern ab Start</span>}<span><i className="portal-abo__f--offen" />Bestätigung/Angebot offen</span>
              <span><i className="portal-abo__f--bewerbung" />Meine Bewerbung</span><span><i className="portal-abo__f--vergeben" />Vergeben</span><span><i className="portal-abo__f--frei" />Frei</span>
              <span>{r.unterjaehrig ? `Betrag je Stunde: Festbetrag bis ${dat(s.bis)} = Anzahl Einheiten × Einzelpreis` : 'Betrag je Stunde: Abo-Preis für die ganze Saison'}</span>
            </div>
            <AboRaster felder={felder} ansicht={ansicht} onWaehle={(f) => { setWahl(f); setBis(null); setTeil(null); setOption(f.status === 'bestaetigt' ? 'teilen' : 'bestaetigen'); }}
                       gewaehlt={(f) => !!wahl && wahl.wochentag === f.wochentag && f.von >= wahl.von && f.von < (bis ?? wahl.bis)} />
          </Section>
          {wahl && (
            <Dialog open headerText={`${WT_KURZ[wahl.wochentag]} ${mein ? `${mein.von}–${mein.bis}` : `${hm(wahl.von)}–${hm(bis ?? wahl.bis)}`} Uhr · ${r.plaetze.find((p) => p.id === wahl.platz_id)?.name ?? ''} · Saison ${s.name}`}
                    style={{ width: DIALOG_BREITE.M }} onClose={schliessen}
                    footer={<FussLeiste endContent={<>
                      {istBestaetigung && (
                        <Button design="Emphasized" disabled={busy}
                                onClick={() => (opt === 'teilen' ? aktion(mein!.id, 'teilen', { von: hm(t!.von), bis: hm(t!.bis) }) : aktion(mein!.id, opt))}>
                          {opt === 'abgeben' ? 'Nicht verlängern' : opt === 'teilen' ? 'Diesen Teil behalten' : 'Bestätigen'}
                        </Button>
                      )}
                      {!mein && !['freigegeben', 'bisher'].includes(wahl.status) && (
                        <Button design="Emphasized" disabled={busy}
                                onClick={() => tun(() => api.post<{ text?: string }>(`${PB}/abowunsch`, { platz_id: wahl.platz_id, wochentag: wahl.wochentag, von: hm(wahl.von), bis: hm(bis ?? wahl.bis), saison_id: s.id }))}>
                          {wahl.status === 'vergeben' ? 'Auf die Warteliste setzen' : 'Für diese Zeit bewerben'}
                        </Button>
                      )}
                      <Button design="Transparent" onClick={schliessen}>Schließen</Button>
                    </>} />}>
              <div className="portal-abo__wahl">
                {wahl.status === 'bisher' ? (
                  <Text>Das ist dein Abo der laufenden Saison. Verlängern kannst du es für {s.name}, sobald die Bestätigungsphase beginnt{s.start_am ? ` (ab ${dat(s.start_am)})` : ''} – du bekommst dazu eine E-Mail.</Text>
                ) : wahl.status === 'freigegeben' && !mein ? <Text>Das ist dein laufendes Abo.</Text> : istBestaetigung ? (
                  <>
                    <Text>{mein!.text}: {STATUS[mein!.status]}. {mein!.wartende ? `${mein!.wartende} Interessent${mein!.wartende === 1 ? ' wartet' : 'en warten'} auf diese Zeit.` : ''}</Text>
                    {mein!.status === 'OFFEN' && (
                      <label className={opt === 'bestaetigen' ? 'an' : ''}><input type="radio" name="abo-wahl" checked={opt === 'bestaetigen'} onChange={() => setOption('bestaetigen')} />
                        <span><b>Abo für {s.name} bestätigen</b><br /><span className="portal-muted">Gültig erst nach der Freigabe durch den Kassenwart.</span></span></label>
                    )}
                    {mehrstuendig && (
                      <label className={opt === 'teilen' ? 'an' : ''}><input type="radio" name="abo-wahl" checked={opt === 'teilen'} onChange={() => setOption('teilen')} />
                        <span><b>Nur einen Teil behalten</b><br /><span className="portal-muted">Der Rest geht an die Warteliste.</span>
                          {opt === 'teilen' && t && (
                            <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.4rem', flexWrap: 'wrap' }}>
                              <Label>von</Label>
                              <Select style={{ width: '7rem' }} onChange={(e) => { const v = Number((e.detail.selectedOption as HTMLElement).dataset.m); setTeil({ von: v, bis: Math.max(t.bis, v + 60) }); }}>
                                {stunden.slice(0, -1).map((m) => <Option key={m} data-m={m} selected={m === t.von}>{hm(m)}</Option>)}
                              </Select>
                              <Label>bis</Label>
                              <Select style={{ width: '7rem' }} onChange={(e) => setTeil({ von: t.von, bis: Number((e.detail.selectedOption as HTMLElement).dataset.m) })}>
                                {stunden.filter((m) => m > t.von).map((m) => <Option key={m} data-m={m} selected={m === t.bis}>{hm(m)}</Option>)}
                              </Select>
                            </span>
                          )}
                        </span></label>
                    )}
                    <label className={opt === 'abgeben' ? 'an' : ''}><input type="radio" name="abo-wahl" checked={opt === 'abgeben'} onChange={() => setOption('abgeben')} />
                      <span><b>Abo nicht verlängern</b><br /><span className="portal-muted">Die ganze Zeit geht an die Warteliste.</span></span></label>
                  </>
                ) : mein ? (
                  <>
                    <Text>{mein.text}: {STATUS[mein.status] ?? mein.status}{mein.position != null ? ` – vorläufig Position ${mein.position} von ${mein.wartende}` : ''}.{mein.kosten ? ` ${mein.kosten}.` : ''}</Text>
                    {zeigeAktionen(mein)}
                  </>
                ) : (
                  <>
                    <Text>
                      {wahl.status === 'vergeben' ? 'Die Stunde ist im Abo vergeben. ' : 'Für diese Stunde gibt es noch kein Abo. '}
                      {wahl.wartende ? `${wahl.wartende} Interessent${wahl.wartende === 1 ? ' wartet' : 'en warten'} bereits. ` : 'Bisher gibt es keine Interessenten. '}
                      Die Bewerbung ist unverbindlich und führt nie direkt zu einer Buchung. {r.unterjaehrig ? 'Gilt für den Rest der laufenden Saison zum Festbetrag.' : `Gilt für die ganze Saison ${s.name} zum Abo-Preis.`}
                    </Text>
                    <span style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <Label>bis</Label>
                      <Select style={{ width: '8rem' }} onChange={(e) => setBis(Number((e.detail.selectedOption as HTMLElement).dataset.b))}>
                        {enden.map((b) => <Option key={b} data-b={b} selected={b === (bis ?? wahl.bis)}>{hm(b)} Uhr</Option>)}
                      </Select>
                    </span>
                  </>
                )}
              </div>
            </Dialog>
          )}
        </>
      )}
      {admin && (
        <MessageStrip hideCloseButton style={{ marginTop: '0.75rem' }}>
          Kassenwart und Hallenwart: Saisonplan mit Namen, Warteliste, Reservieren und Freigabe stehen in der Platzverwaltung.{' '}
          <Link onClick={() => navigate('/tco/platzverwaltung?tab=abos&ansicht=plan')}>Platzverwaltung → Abos → Saisonplan</Link>
        </MessageStrip>
      )}
    </>
  );
}
