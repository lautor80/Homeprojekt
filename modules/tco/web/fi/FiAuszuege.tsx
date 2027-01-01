import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, CheckBox, Dialog, Label, MessageStrip, ObjectStatus, Option, Panel, Select, Text, Title } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AblageFlaeche } from '@core/ablage';
import { fotosZuPdf, istFoto } from '@core/scan-fotos';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { useCan, useFunktion } from '@core/session';
import { dat, dateiLesen, eur } from '../util';
import { auszuegeGespeichert, auszugBuchen, auszugNr, auszugPdf, istPdf, useAuszuegeOeffnen } from './auszug';
import { jeKonto } from './auszuggruppen';
import { ZuordnenDialog } from './FiDialoge';
import { F } from './typen';
import './neu/neu.css';

interface Treffer { internenr: string[]; datum: string; text: string; stand: 'sicher' | 'pruefen'; tage: number }
interface Zeile { pos: number; datum: string; betrag: number; text: string; blatt: number; /** Der Auszug ist zugleich der Beleg (Entgelt, Abschluss, Darlehensrate) */ alsBeleg: boolean; treffer: Treffer | null }
interface Offen { pos: number; datum: string; betrag: number; text: string; treffer: Treffer | null }
interface Geprueft {
  datei: string; erkannt: boolean; /** nicht erkannt: Grund, wenn bekannt */ meldung?: string | null; nummer: number; jahr: number; iban: string; konto: string | null; kontoBekannt: boolean; von: string; bis: string; endsaldo: number;
  fehler: string | null; vorhanden: boolean; zeilen: Zeile[];
}
interface Abgelegt { id: number; konto: string | null; kontoName?: string; nummer: number | null; jahr: number | null; von: string | null; bis: string | null; endsaldo: number | null; doc_id: number | null; zeilen: number; offen: Offen[] }

/** hineingezogene Datei oder Dokument aus Paperless */
type Quelle = File | { dok: number };
const quelleLesen = async (datei: string, q: Quelle) => ('dok' in q ? { datei, dok: q.dok } : { datei, inhalt: await dateiLesen(q) });
const warten = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Dialog „Kontoauszüge“ (24.12.2026, docs/tco/kontoauszuege.md): hineingezogene Auszüge prüfen und ablegen, sonst die Übersicht */
export function KontoauszuegeDialog() {
  const buchen = useCan()('tco.fi:buchen');
  const importAn = useFunktion()('tco.fi.bankimport') && buchen;
  const [offen, setOffen] = useState(false);
  const [dateien, setDateien] = useState<Map<string, Quelle>>(new Map());
  const [geprueft, setGeprueft] = useState<Geprueft[] | null>(null);
  const [konten, setKonten] = useState<string[]>([]);
  const [konto, setKonto] = useState('');
  const [passt, setPasst] = useState<Set<string>>(new Set());
  const [liste, setListe] = useState<{ auszuege: Abgelegt[]; hinweise: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [waehlen, setWaehlen] = useState(false);
  /** nur der zuletzt gestartete Lesevorgang zählt; Schließen bricht das Warten ab */
  const lauf = useRef(0);

  const listeLaden = () => api.get<typeof liste>(`${F}/auszuege`).then(setListe).catch((e) => setFehler((e as Error).message));
  async function pruefen(map: Map<string, Quelle>, k = konto) {
    const nr = ++lauf.current;
    setBusy(map.size === 1 ? 'Auszug wird gelesen …' : `${map.size} Dateien werden gelesen …`); setFehler(null); setOk(null); setPasst(new Set()); setGeprueft(null);
    try {
      const d = await Promise.all([...map].map(([datei, q]) => quelleLesen(datei, q)));
      const fragen = () => api.post<{ auszuege: Geprueft[]; konten: string[]; laeuft?: string[] }>(`${F}/auszuege/pruefen`, { dateien: d, konto: k || null });
      let r = await fragen();
      // fotografierte Auszüge liest der Server im Hintergrund
      while (r.laeuft?.length) {
        const stand = await api.get<{ fertig: boolean; text: string }>(`${F}/auszuege/lesen?laeuft=${r.laeuft.join(',')}`);
        if (nr !== lauf.current) return;
        if (stand.fertig) r = await fragen(); else { setBusy(stand.text); await warten(2000); }
      }
      if (nr !== lauf.current) return;
      setGeprueft(r.auszuege.sort((a, b) => Number(b.erkannt) - Number(a.erkannt) || a.jahr - b.jahr || a.nummer - b.nummer)); setKonten(r.konten);
    } catch (e) { if (nr === lauf.current) setFehler((e as Error).message); } finally { if (nr === lauf.current) setBusy(null); }
  }
  function ausPaperless(ids: number[]) {
    if (!ids.length) return;
    const map = new Map<string, Quelle>(ids.map((dok) => [`Dokument ${dok}`, { dok }]));
    setDateien(map);
    void pruefen(map);
  }
  async function annehmen(files: File[]) {
    const pdfs = files.filter(istPdf), fotos = files.filter((f) => !istPdf(f) && istFoto(f));
    if (fotos.length) {
      const nr = ++lauf.current;
      setBusy(fotos.length === 1 ? 'Foto wird vorbereitet …' : `${fotos.length} Fotos werden vorbereitet …`); setFehler(null); setOk(null);
      try { pdfs.push(await fotosZuPdf(fotos)); } catch (e) { if (nr === lauf.current) { setBusy(null); setFehler((e as Error).message); } return; }
      if (nr !== lauf.current) return;
    }
    // gleiche Namen aus verschiedenen Ordnern bleiben unterscheidbar
    const map = new Map<string, Quelle>();
    for (const f of pdfs) { let n = f.name; for (let i = 2; map.has(n); i++) n = `${f.name} (${i})`; map.set(n, f); }
    if (!map.size) { setFehler('Kontoauszüge bitte als PDF oder Foto ablegen.'); return; }
    setDateien(map);
    void pruefen(map);
  }
  useAuszuegeOeffnen((files) => {
    setOffen(true); setFehler(null); setOk(null); setGeprueft(null); setKonto('');
    if (files?.length) void annehmen(files); else { setListe(null); void listeLaden(); }
  });

  /** eine Datei kann mehrere Auszüge enthalten */
  const kennung = (a: Geprueft) => `${a.datei}|${a.jahr}|${a.nummer}`;
  const schluessel = (a: Geprueft, z: Zeile) => `${kennung(a)}|${z.pos}`;
  const bereit = (geprueft ?? []).filter((a) => a.erkannt && !a.fehler && !a.vorhanden && a.konto);
  const kontoFehlt = (geprueft ?? []).some((a) => a.erkannt && !a.kontoBekannt && !a.vorhanden);
  const alsBeleg = bereit.flatMap((a) => a.zeilen).filter((z) => z.alsBeleg && z.treffer).length;
  const wahl = (a: Geprueft) => a.zeilen.filter((z) => z.treffer && (z.treffer.stand === 'sicher' || passt.has(schluessel(a, z)))).map((z) => ({ pos: z.pos, internenr: z.treffer!.internenr }));

  async function ablegen() {
    const meldungen: string[] = []; const fehlt: string[] = []; const fertig = new Set<Geprueft>();
    setFehler(null);
    // Auszüge aus derselben Datei zusammen: Das PDF kommt nur einmal nach Paperless
    const pakete = [...bereit.reduce((m, a) => { const k = `${a.datei}|${a.konto}`; return m.set(k, [...(m.get(k) ?? []), a]); }, new Map<string, Geprueft[]>()).values()];
    for (const p of pakete) {
      const titel = p.map(auszugNr).join(', ');
      setBusy(`Auszug ${titel} wird abgelegt …`);
      try {
        const r = await api.post<{ text: string; warnungen: string[] }>(`${F}/auszuege/ablegen`, { ...await quelleLesen(p[0].datei, dateien.get(p[0].datei)!), konto: p[0].konto, auszuege: p.map((a) => ({ jahr: a.jahr, nummer: a.nummer, zuordnung: wahl(a) })) });
        meldungen.push(r.text); fehlt.push(...r.warnungen); p.forEach((a) => fertig.add(a));
      } catch (e) { fehlt.push(`Auszug ${titel}: ${(e as Error).message}`); }
    }
    setBusy(null);
    if (meldungen.length) { setOk(meldungen.join('\n')); auszuegeGespeichert(); }
    if (fehlt.length) setFehler(fehlt.join('\n'));
    const rest = (geprueft ?? []).filter((a) => !fertig.has(a) && bereit.includes(a));
    setGeprueft(rest.length ? rest : null);
    if (!rest.length) await listeLaden();
  }
  async function nachziehen() {
    setBusy('Offene Zeilen werden abgeglichen …'); setFehler(null); setOk(null);
    try { const r = await api.post<{ anzahl: number; text: string }>(`${F}/auszuege/nachziehen`, {}); setOk(r.text); if (r.anzahl) auszuegeGespeichert(); await listeLaden(); }
    catch (e) { setFehler((e as Error).message); } finally { setBusy(null); }
  }

  async function bestaetigen(id: number, o: Offen) {
    setFehler(null);
    try { await api.post(`${F}/auszuege/${id}/zuordnen`, { pos: o.pos, internenr: o.treffer!.internenr }); auszuegeGespeichert(); await listeLaden(); } catch (e) { setFehler((e as Error).message); }
  }

  const uebersicht = jeKonto(liste?.auszuege ?? [], liste?.hinweise ?? []);
  /** Zeilen, die nicht schon sicher zu einer Buchung passen */
  const zuBuchen = (l: Offen[]) => l.filter((o) => o.treffer?.stand !== 'sicher').length;
  const zeitraum = (a: { von: string | null; bis: string | null }) => `${dat(a.von)} – ${dat(a.bis)}`;
  const passtText = (t: Treffer) => `${t.text}, gebucht am ${dat(t.datum)}`;
  /** Zeilen ohne Zuordnung; in der Übersicht (auszug gesetzt) lässt sich ein Treffer noch bestätigen */
  const offeneZeilen = (l: Offen[], auszug?: number) => l.map((o) => (
    <div key={o.pos} className="fi-n__auszugzeile"><span>{dat(o.datum)} · {o.text}</span><span className="fi-n__zahlen">{eur(o.betrag)}</span>
      {auszug && o.treffer ? <span className="fi-n__knoepfe">{passtText(o.treffer)}{buchen && <Button disabled={!!busy} onClick={() => void bestaetigen(auszug, o)}>Passt</Button>}</span> : <span className="fi-n__leise">noch nicht gebucht</span>}</div>
  ));

  return createPortal(<>
    <Dialog open={offen} headerText="Kontoauszüge" onClose={() => { if (!waehlen) { lauf.current++; setBusy(null); setOffen(false); } }} style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste endContent={<>
              {bereit.length > 0 && <Button design="Emphasized" disabled={!!busy} onClick={() => void ablegen()}>{bereit.length === 1 ? 'Auszug ablegen und zuordnen' : `${bereit.length} Auszüge ablegen und zuordnen`}</Button>}
              {geprueft && <Button design="Transparent" disabled={!!busy} onClick={() => { setGeprueft(null); setFehler(null); void listeLaden(); }}>Zur Übersicht</Button>}
              <Button onClick={() => setOffen(false)}>Schließen</Button>
            </>} />}>
      <div className="fi-n">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ whiteSpace: 'pre-line' }}>{fehler}</MessageStrip>}
        {ok && <MessageStrip design="Positive" onClose={() => setOk(null)} style={{ whiteSpace: 'pre-line' }}>{ok}</MessageStrip>}
        {busy && <div role="status" className="fi-n__knoepfe"><BusyIndicator active size="S" /><Text>{busy}</Text></div>}

        {geprueft && <>
          {kontoFehlt && <div className="fi-n__feld"><Label for="fi-auszug-konto">Zu welchem FI-Konto gehört dieses Bankkonto?</Label>
            <Select id="fi-auszug-konto" disabled={!!busy} style={{ maxWidth: '16rem' }} onChange={(e) => { const k = (e.detail.selectedOption as HTMLElement).dataset.key ?? ''; setKonto(k); void pruefen(dateien, k); }}>
              {!geprueft.find((a) => a.konto) && <Option data-key="" selected>Konto wählen …</Option>}
              {konten.map((k) => <Option key={k} data-key={k} selected={geprueft.some((a) => a.konto === k)}>{k}</Option>)}
            </Select></div>}
          <div className="fi-n__karte">
            {geprueft.map((a) => {
              const da = a.erkannt ? wahl(a).length : 0;
              const pruef = (a.zeilen ?? []).filter((z) => z.treffer?.stand === 'pruefen');
              const ohne = (a.zeilen ?? []).filter((z) => !z.treffer);
              return (
                <div key={a.erkannt ? kennung(a) : a.datei} className="fi-n__auszug">
                  {!a.erkannt ? <div className="fi-n__auszugkopf"><b>{a.datei}</b><ObjectStatus state="Critical" showDefaultIcon>{a.meldung ?? 'nicht als Kontoauszug erkannt'}</ObjectStatus></div> : <>
                    <div className="fi-n__auszugkopf"><b>{auszugNr(a)}</b>{a.konto && <span>Konto {a.konto}</span>}<span>{zeitraum(a)}</span><span className="fi-n__zahlen">Endsaldo {eur(a.endsaldo)}</span>
                      {a.vorhanden ? <ObjectStatus state="Information" showDefaultIcon>schon abgelegt</ObjectStatus>
                        : a.fehler ? <ObjectStatus state="Negative" showDefaultIcon>{a.fehler}</ObjectStatus>
                          : !a.konto ? <ObjectStatus state="Critical" showDefaultIcon>Konto wählen</ObjectStatus>
                            : <ObjectStatus state={da === a.zeilen.length ? 'Positive' : 'Critical'} showDefaultIcon>{da} von {a.zeilen.length} zugeordnet</ObjectStatus>}
                    </div>
                    {pruef.map((z) => (
                      <div key={z.pos} className="fi-n__auszugzeile fi-n__auszugzeile--pruefen"><span>{dat(z.datum)} · {z.text}</span><span className="fi-n__zahlen">{eur(z.betrag)}</span>
                        <CheckBox checked={passt.has(schluessel(a, z))} text={`Passt: ${passtText(z.treffer!)}`}
                                  onChange={(e) => { const n = new Set(passt); if (e.target.checked) n.add(schluessel(a, z)); else n.delete(schluessel(a, z)); setPasst(n); }} /></div>
                    ))}
                    {offeneZeilen(ohne)}
                  </>}
                </div>
              );
            })}
          </div>
          {bereit.some((a) => a.zeilen.some((z) => !z.treffer)) && <Text>Noch nicht gebuchte Zeilen kannst du nach dem Ablegen mit Buchungsvorschlag buchen.</Text>}
          {alsBeleg > 0 && <Text>{alsBeleg === 1 ? 'Für 1 Zeile' : `Für ${alsBeleg} Zeilen`} (Entgelt, Abschluss, Darlehensrate) gilt der Auszug zugleich als Beleg.</Text>}
        </>}

        {!geprueft && !busy && <>
          {buchen && <AblageFlaeche ziel={{ titel: 'Kontoauszüge', annehmen: (fs) => void annehmen(fs) }} scannen accept=".pdf,application/pdf,image/*" groesse="Dot" titel="Kontoauszüge hier ablegen" text="PDF der Bank oder Fotos, bei Fotos alle Seiten eines Auszugs zusammen" />}
          {buchen && <div><Button icon="documents" onClick={() => setWaehlen(true)}>Aus Paperless wählen</Button></div>}
          {uebersicht.rest.map((h) => <MessageStrip key={h} design="Information" hideCloseButton>{h}</MessageStrip>)}
          {liste && !liste.auszuege.length && <Text>Noch kein Auszug abgelegt.</Text>}
          {uebersicht.gruppen.map((g) => (
            <Panel key={g.konto ?? ''} className="fi-n__auszugkonto" accessibleName={g.titel}
                   header={<div className="fi-n__auszugkopf"><Title level="H5" size="H5">{g.titel}</Title><span className="fi-n__leise">{g.auszuege.length === 1 ? '1 Auszug' : `${g.auszuege.length} Auszüge`}</span>
                     {g.offen > 0 ? <ObjectStatus state="Critical" showDefaultIcon>{g.offen === 1 ? '1 Zeile offen' : `${g.offen} Zeilen offen`}</ObjectStatus> : <span />}</div>}>
              {g.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton>{h}</MessageStrip>)}
              {g.auszuege.map((a) => (
                <div key={a.id} className="fi-n__auszug">
                  <div className="fi-n__auszugkopf"><b>{auszugNr(a)}</b><span>{zeitraum(a)}</span><span className="fi-n__zahlen">{a.endsaldo === null ? '' : `Endsaldo ${eur(a.endsaldo)}`}</span>
                    {!a.zeilen ? <span className="fi-n__leise">nicht ausgelesen</span>
                      : <ObjectStatus state={a.offen.length ? 'Critical' : 'Positive'} showDefaultIcon>{a.offen.length ? `${a.offen.length} von ${a.zeilen} offen` : `alle ${a.zeilen} zugeordnet`}</ObjectStatus>}
                    {a.doc_id ? <Button design="Transparent" icon="pdf-attachment" onClick={() => window.open(auszugPdf(F, a.doc_id!), '_blank', 'noopener')}>Öffnen</Button> : <span className="fi-n__leise">Paperless verarbeitet noch</span>}
                  </div>
                  {offeneZeilen(a.offen, a.id)}
                  {importAn && a.konto && zuBuchen(a.offen) > 0 && <div><Button icon="add-document" onClick={() => { setOffen(false); auszugBuchen(a.konto!); }}>{zuBuchen(a.offen) === 1 ? 'Offene Zeile buchen' : `${zuBuchen(a.offen)} offene Zeilen buchen`}</Button></div>}
                </div>
              ))}
            </Panel>
          ))}
          {buchen && !!liste?.auszuege.some((a) => a.offen.length) && <div><Button icon="refresh" onClick={() => void nachziehen()}>Offene Zeilen erneut abgleichen</Button></div>}
        </>}
      </div>
    </Dialog>
    <ZuordnenDialog open={waehlen} ziele={[]} titel="Kontoauszug aus Paperless wählen" onClose={() => setWaehlen(false)} onPick={ausPaperless} />
  </>, document.body);
}
