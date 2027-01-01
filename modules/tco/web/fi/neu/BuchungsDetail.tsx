import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Label, Link, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem, Text, Title } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { AblageFlaeche, ScanKnopf, useAblage } from '@core/ablage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { toast } from '@core/toast';
import { dat, eur } from '../../util';
import { AuszugLinks, BelegVorschau, RechnungFehltHinweis, belegDerZeile, type BuchungInfo } from '../FiDialoge';
import { fiBelegZiel } from '../ablage';
import { useAuszuegeGespeichert } from '../auszug';
import { F, rechnungsKonto, type FehlendeBuchung, type OffeneRechnung, type RgStand, type Zeile } from '../typen';
import { belegFehlt, gegenkontenVon, kontierungFehlt, postenArt, postenText, rechnungenSortiert, rechnungZeile, rechnungenVon, rechnungFehlt } from './regeln';
import { Betrag, GegenkontenAngabe, KeinBelegDialog, mitSperre, vorschlagZuordnen, type KeinBelegZiel } from './teile';

export interface DetailAktionen {
  zuordnen: (z: Zeile) => void; belege: (z: Zeile) => void; frueher: (z: Zeile) => void; projekt: (z: Zeile) => void; kontierung: (z: Zeile) => void;
  storno: (z: Zeile) => void; tkonten: (z: Zeile) => void; notizen: (z: Zeile) => void; rechnung: (rg: string) => void;
}

/** Seitenbereich der neuen Ansicht: alles zur gewählten Buchung – Beleg, Rechnung, Notiz, Projekt, Storno */
export function BuchungsDetail({ z, ziele, stand, rechnungen, buchen, storno, kontieren, gesperrt, paperless, paperlessUrl, aktionen, onChanged, onWarnung }: {
  z: Zeile; /** Buchungen desselben Sammelbelegs */ ziele: string[]; stand: Record<string, RgStand>; rechnungen: OffeneRechnung[];
  buchen: boolean; storno: boolean; kontieren: boolean; gesperrt: boolean; paperless: boolean; paperlessUrl: string | null; aktionen: DetailAktionen; onChanged: () => void; onWarnung: (t: string) => void;
}) {
  const [info, setInfo] = useState<BuchungInfo | null>(null);
  const [fehlend, setFehlend] = useState<{ buchung: FehlendeBuchung | null; hinweis: string | null } | null>(null);
  const [dok, setDok] = useState<number | null>(null);
  const [notiz, setNotiz] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [keinBeleg, setKeinBeleg] = useState<KeinBelegZiel | null>(null);
  const { ablegen } = useAblage();
  const nr = z.internenr!;
  const fehlt = belegFehlt(z);
  // Antworten einer inzwischen verlassenen Buchung nicht mehr anzeigen
  const akt = useRef(nr);
  akt.current = nr;

  const laden = useCallback(() => {
    api.get<BuchungInfo>(`${F}/buchung/${nr}`).then((r) => { if (akt.current === nr) { setInfo(r); setDok((d) => (d && r.belege.includes(d) ? d : belegDerZeile(r, z.rgnr_txt))); } })
      .catch((e) => { if (akt.current === nr) setFehler((e as Error).message); });
  }, [nr, z.rgnr_txt]);
  useEffect(() => { setInfo(null); setFehler(null); setNotiz(''); setDok(null); laden(); }, [laden, z.anhaenge, z.notizen, z.keinBeleg]);
  useAuszuegeGespeichert(laden);
  useEffect(() => {
    setFehlend(null);
    if (!fehlt || !paperless) return;
    api.get<{ buchungen: FehlendeBuchung[]; hinweis: string | null }>(`${F}/belege/fehlend${qs({ internenr: nr })}`)
      .then((r) => { if (akt.current === nr) setFehlend({ buchung: r.buchungen[0] ?? null, hinweis: r.hinweis }); })
      .catch((e) => { if (akt.current === nr) setFehlend({ buchung: null, hinweis: (e as Error).message }); });
  }, [nr, fehlt, paperless]);

  async function tun(fn: () => Promise<{ text?: string; warnungen?: string[] }>) {
    setBusy(true); setFehler(null);
    try {
      const r = await mitSperre(nr, fn);
      if (r.text) toast(r.text);
      if (r.warnungen?.length) onWarnung(r.warnungen.join('\n'));
      onChanged();
      return true;
    } catch (e) { setFehler((e as Error).message); return false; } finally { setBusy(false); }
  }
  const eintraege = useMemo(() => rechnungenSortiert(rechnungen, z.betrag).map((r) => ({ key: r.rgnr_txt, text: `${r.rgnr_txt} – ${r.kunde}`, zusatz: `offen ${eur(r.offen)}` })), [rechnungen, z.betrag]);
  const v = fehlend?.buchung?.vorschlaege[0];
  const ziel = fiBelegZiel(ziele, `Buchung ${nr}`, onChanged);

  const auszuege = info?.auszuege ?? [];
  const posten = auszuege.flatMap((a) => a.posten ?? []);
  const auszugDok = auszuege.find((a) => a.doc_id)?.doc_id ?? null;
  const belegTeil = fehlt ? (
    <div className={`fi-n__treffer${v?.genau ? '' : ' fi-n__treffer--ruhig'}`}>
      <Title level="H6">{!paperless ? 'Beleg fehlt' : !fehlend ? 'Beleg wird gesucht …' : v ? (v.genau ? 'Passender Beleg gefunden' : 'Möglicher Beleg') : 'Beleg fehlt, kein passender gefunden'}</Title>
      {v && <div>
        <b>{v.titel}</b>{v.korrespondent ? ` · ${v.korrespondent}` : ''}{v.id > 0 ? ` · Dokument ${v.id}` : ''}<br />
        <span className="fi-n__leise">{[v.datum ? dat(v.datum) : '', v.betrag !== null ? eur(v.betrag) : ''].filter(Boolean).join(' · ')}</span><br />
        <ObjectStatus state={v.genau ? 'Positive' : 'Critical'} showDefaultIcon>{v.grund}</ObjectStatus>
      </div>}
      {v && <BelegVorschau id={v.id} rgnr={v.id < 0 ? v.rgnr : undefined} hoehe="14rem" />}
      {fehlend?.hinweis && <Text className="fi-n__leise">{fehlend.hinweis}</Text>}
      {buchen && <div className="fi-n__knoepfe">
        {v && <Button design="Emphasized" disabled={busy} onClick={() => tun(() => vorschlagZuordnen(v, nr, ziele))}>Zuordnen</Button>}
        {paperless && <Button icon="add-document" onClick={() => aktionen.zuordnen(z)}>{v ? 'Anderer Beleg' : 'Beleg suchen'}</Button>}
        {paperless && <ScanKnopf titel={`Buchung ${nr}`} onAblegen={(files) => ablegen(files, ziel)} />}
        {auszugDok && <Button design="Transparent" disabled={busy} tooltip="Wenn es keine weiteren Unterlagen gibt: Der Kontoauszug wird als Beleg zugeordnet"
                              onClick={() => tun(() => api.post(`${F}/belege/zuordnen`, { internenr: ziele, doks: [auszugDok], dauer: true }))}>Kontoauszug genügt</Button>}
        <Button design="Transparent" onClick={() => setKeinBeleg({ internenr: ziele, datum: z.datum, text: z.text, konto: z.konto, betrag: z.betrag })}>Kein Beleg nötig</Button>
        {z.gkonto && paperless && <Button design="Transparent" icon="history" onClick={() => aktionen.frueher(z)}>Wie frühere Zahlung</Button>}
      </div>}
    </div>
  ) : z.anhaenge > 0 ? (
    <div className="fi-n__feld">
      <div className="fi-n__knoepfe">
        {(info?.belege ?? []).map((id) => <Button key={id} icon="attachment" accessibleRole="Link" tooltip="In Paperless öffnen" disabled={!paperlessUrl}
                                                  onClick={() => window.open(`${paperlessUrl}/documents/${id}/details`, '_blank', 'noopener')}>{`Beleg ${id}`}</Button>)}
        <Button design="Transparent" onClick={() => aktionen.belege(z)}>Groß anzeigen</Button>
        {buchen && <Button design="Transparent" icon="add-document" onClick={() => aktionen.zuordnen(z)}>Weiterer Beleg</Button>}
      </div>
      {/* mehrere Belege: Die Nummern oben führen nach Paperless, die Vorschau wechselt hier */}
      {paperless && info && info.belege.length > (dok ? 1 : 0) && (
        <SegmentedButton accessibleName="Vorschau" onSelectionChange={(e) => setDok(Number((e.detail.selectedItems[0] as HTMLElement).dataset.key))}>
          {info.belege.map((id) => <SegmentedButtonItem key={id} data-key={id} selected={id === dok}>{`Vorschau ${id}`}</SegmentedButtonItem>)}
        </SegmentedButton>
      )}
      {paperless && dok && <BelegVorschau id={dok} hoehe="18rem" />}
    </div>
  ) : z.keinBeleg ? (
    <div className="fi-n__treffer fi-n__treffer--ruhig">
      <span><b>Kein Beleg nötig:</b> {z.keinBeleg.grund}<br /><span className="fi-n__leise">{z.keinBeleg.von}, {dat(z.keinBeleg.am.slice(0, 10))}</span></span>
      {buchen && <div className="fi-n__knoepfe">
        <Button disabled={busy} onClick={() => tun(() => api.post(`${F}/kein-beleg/aufheben`, { internenr: nr }))}>Markierung aufheben</Button>
        {paperless && <Button design="Transparent" icon="add-document" onClick={() => aktionen.zuordnen(z)}>Beleg zuordnen</Button>}
      </div>}
    </div>
  ) : null;

  const rgs = rechnungenVon(z);
  const rgListe = info?.rechnungen ?? [];
  /** Rechnung genau dieser Zeile, die noch nicht in Paperless liegt (sonst zeigt die Vorschau sie zuerst) */
  const rgFehlt = rgListe.find((r) => r.rgnr === z.rgnr_txt && !r.dok);
  const kontierbar = kontieren && !z.storniert && !z.stornoZu && !gesperrt;
  return (
    <>
      <div className="fi-n__kopf">
        <div><Title level="H5" wrappingType="Normal">{z.text}</Title><span className="fi-n__leise">{dat(z.datum)} · Beleg {nr}{z.belnr ? ` · ext. ${z.belnr}` : ''}</span></div>
        <Betrag konto={z.konto} betrag={z.betrag} gross />
      </div>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {z.storniert && <ObjectStatus state="Negative" showDefaultIcon>storniert durch {z.storniert}</ObjectStatus>}
      {z.stornoZu && <ObjectStatus state="Critical" showDefaultIcon>Storno zu {z.stornoZu}</ObjectStatus>}
      {kontierungFehlt(z) && (
        <div className="fi-n__treffer">
          <span><b>Kontierung unvollständig:</b> {eur(Math.abs(z.rest!))} stehen auf keinem Gegenkonto, Soll und Haben sind nicht gleich.</span>
          {gesperrt && <span className="fi-n__leise">Die Periode ist abgeschlossen.</span>}
          {kontierbar && <div className="fi-n__knoepfe"><Button design="Emphasized" onClick={() => aktionen.kontierung(z)}>Kontierung ergänzen</Button></div>}
        </div>
      )}
      {paperless && rgFehlt && !(fehlt && v?.rgnr === rgFehlt.rgnr) && (
        <RechnungFehltHinweis rgnr={rgFehlt.rgnr} hoehe="14rem" onAblegen={buchen && !busy ? () => void tun(() => api.post(`${F}/belege/rechnung`, { internenr: nr })) : undefined} />
      )}
      {belegTeil && (buchen && paperless ? <AblageFlaeche ziel={ziel}>{belegTeil}</AblageFlaeche> : belegTeil)}
      {buchen && rechnungFehlt(z) && (
        <div className="fi-n__feld">
          <Label>Hallenrechnung zuordnen</Label>
          <AuswahlBox eintraege={eintraege} wert="" max={60} leerErlaubt={false} disabled={busy} placeholder="Rechnungsnummer oder Name suchen" style={{ width: '100%' }}
                      onWaehle={(rgnr) => { if (rgnr) void tun(() => api.post(`${F}/rechnung`, rechnungsKonto(z.konto) ? { internenr: nr, konto: z.konto, posnr: z.posnr, rgnr } : { internenr: nr, rgnr })); }} />
          <span className="fi-n__leise fi-n__klein">Rechnungen über genau {eur(Math.abs(z.betrag))} stehen oben.</span>
        </div>
      )}
      <dl className="fi-n__angaben">
        <dt>{gegenkontenVon(z).length > 1 ? 'Gegenkonten' : 'Gegenkonto'}</dt>
        <dd><GegenkontenAngabe z={z} />{kontierbar && <Link onClick={() => aktionen.kontierung(z)}>Kontierung ändern</Link>}</dd>
        {auszuege.length > 0 && <><dt>{auszuege.length === 1 ? 'Kontoauszug' : 'Kontoauszüge'}</dt><dd><AuszugLinks auszuege={auszuege} /></dd></>}
        {postenText(z) && <><dt>{postenArt(z)}</dt><dd>{z.online!.referenz} · {z.online!.offen ? <ObjectStatus state="Critical">offen</ObjectStatus> : postenText(z)}</dd></>}
        {posten.length > 0 && <><dt>Laut Anlage</dt><dd>{posten.map((p, i) => <div key={i} className="fi-n__angabe-teil"><span>{p.text}{p.anzahl ? ` (${p.anzahl})` : ''}</span><span className="fi-n__zahlen">{eur(p.betrag)}</span></div>)}</dd></>}
        {rgs.length > 0 && <><dt>{rgs.length === 1 ? 'Rechnung' : 'Rechnungen'}</dt>
          <dd>{rgListe.length ? rgListe.map((r) => { const t = rechnungZeile(r, eur); return <div key={`${r.rgnr}|${r.erstattung}`}><Link onClick={() => aktionen.rechnung(r.rgnr)}>{t.nr}</Link> · {t.rest}</div>; })
            : rgs.map((rg) => <div key={rg}><Link onClick={() => aktionen.rechnung(rg)}>{rg}</Link>{stand[rg]?.offen > 0 ? ` · offen ${eur(stand[rg].offen)}` : stand[rg] ? ' · bezahlt' : ''}</div>)}</dd></>}
        {(z.projekt || (buchen && !z.stornoZu)) && <><dt>Projekt</dt>
          <dd>{buchen ? <Link onClick={() => aktionen.projekt(z)}>{z.projekt ? z.projekt.bezeichnung ?? z.projekt.projektnr : 'Mit Projekt verknüpfen'}</Link> : z.projekt?.bezeichnung ?? z.projekt?.projektnr}</dd></>}
      </dl>
      <div className="fi-n__feld">
        <Label for="fi-n-notiz">Notiz</Label>
        <Input id="fi-n-notiz" value={notiz} maxlength={255} placeholder="Notiz schreiben, Enter speichert" style={{ width: '100%' }} disabled={busy}
               onInput={(e) => setNotiz(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter' && notiz.trim()) void tun(() => api.post(`${F}/notiz`, { internenr: nr, text: notiz })).then((ok) => { if (ok) setNotiz(''); }); }} />
        {(info?.notizen ?? []).slice(0, 3).map((n) => <span key={n.id} className="fi-n__klein" style={{ whiteSpace: 'pre-line' }}>{n.notiz} <span className="fi-n__leise">· {n.erstellt_von}, {dat(n.erstellt_am.slice(0, 10))}</span></span>)}
        {(info?.notizen.length ?? 0) > 0 && <Link onClick={() => aktionen.notizen(z)}>Alle {info!.notizen.length === 1 ? 'Notizen' : `${info!.notizen.length} Notizen`} bearbeiten</Link>}
      </div>
      <div className="fi-n__knoepfe">
        <Button design="Transparent" icon="table-view" onClick={() => aktionen.tkonten(z)}>T-Konten</Button>
        <ChangeHistoryButton objectType="FIBELEG" objectKey={nr} />
        {storno && <Button design="Negative" icon="undo" style={{ marginLeft: 'auto' }} disabled={!!z.storniert || !!z.stornoZu || gesperrt}
                           tooltip={gesperrt ? 'Die Periode ist abgeschlossen' : undefined} onClick={() => aktionen.storno(z)}>Stornieren</Button>}
      </div>
      <KeinBelegDialog ziel={keinBeleg} onClose={() => setKeinBeleg(null)} onDone={onChanged} />
    </>
  );
}
