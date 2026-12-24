import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, CheckBox, Dialog, FlexBox, Input, Label, Link, MessageStrip, Option,
  Select, Text, TextArea, Title,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { H, RG_STATUS, dat, eur, type Kontakt, type PaperlessInfo, type PersonDetail, type Position, type Rechnung } from './util';
import { heute } from '@core/datum';
import { zahlLesen } from '@core/zahlen';
import { fehlerMelden } from '@core/fehler';
import { DIALOG_BREITE } from '@core/geraet';
import { whatsappOeffnen, whatsappStarten, whatsappUeber, whatsappWaehlbar, type WhatsAppWeg } from '@core/whatsapp';

const portal = (el: React.ReactElement) => createPortal(el, document.body);

function Feld({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (
    <FlexBox direction="Column" style={{ marginBottom: '0.75rem' }}>
      <Label required={required} showColon>{label}</Label>
      {children}
    </FlexBox>
  );
}

// ---------------------------------------------------------------------------
// Manuelle Position
// ---------------------------------------------------------------------------
interface Produkt { prod_key: string; valid_from: string; valid_to: string; text: string; preis: number | null; typ: string | null; erloeskonto: string | null }
/** Gutschrift-Produkt: Einzelpreis und Konto frei, Betrag mindert die Rechnung */
const istGutschrift = (p?: Produkt) => /gutschrift/i.test(p?.text ?? '');
/** Sonstige Produkte (Schlüssel ab 400): Preis vorbelegt, aber änderbar */
const istSonstigesProdukt = (key: string) => /^\d{3}$/.test(key) && Number(key) >= 400;
const preisText = (p: { preis: number | null }) => (p.preis === null ? 'ohne Preis' : eur(p.preis));

/** Manuelle Position (auch Gutschrift) ändern: Text, Menge, Einzelpreis und Konto */
export function PositionAendernDialog({ rgnr, position, onClose, onSaved }: { rgnr: string | null; position: Position | null; onClose: () => void; onSaved: (t: string) => void }) {
  const [text, setText] = useState('');
  const [menge, setMenge] = useState('1');
  const [preis, setPreis] = useState('');
  const [konto, setKonto] = useState('');
  const [produkte, setProdukte] = useState<Produkt[]>([]);
  const [konten, setKonten] = useState<{ konto: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const p = produkte.filter((x) => x.prod_key === position?.prod_key).sort((a, b) => b.valid_to.localeCompare(a.valid_to))[0];
  // Gutschrift: am Produkttext erkennbar; solange die Produkte laden, am negativen Preis
  const gutschrift = p ? istGutschrift(p) : (position?.ep ?? 0) < 0 && position?.prod_key !== '093';
  const komma = (n: number) => String(n).replace('.', ',');
  const zahl = (v: string) => (zahlLesen(v.trim()) ?? 0);

  useEffect(() => {
    if (!position) return;
    setText(position.beschreibung ?? '');
    setMenge(komma(position.anzahl));
    setPreis(komma(position.ep));
    setKonto(position.erloeskonto ?? '');
    setError(null);
    api.get<{ produkte: Produkt[]; konten: { konto: string; name: string }[] }>(`${H}/preise`).then((r) => {
      setProdukte(r.produkte);
      setKonten(r.konten ?? []);
    }).catch(fehlerMelden('Preise und Konten'));
  }, [position]);

  // Gutschrift: Einzelpreis ohne Minus anzeigen und erfassen
  useEffect(() => {
    if (position && gutschrift) setPreis((v) => v.replace(/^\s*-/, ''));
  }, [position, gutschrift]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      // nur geänderte Felder senden – der angezeigte Text kann aus dem Produkt abgeleitet sein
      const pos = position!;
      const preisAlt = gutschrift ? Math.abs(pos.ep) : pos.ep;
      const r = await api.put<{ text: string }>(`${H}/rechnungen/${encodeURIComponent(rgnr!)}/positionen/${pos.rgpos}`, {
        ...(text.trim() !== (pos.beschreibung ?? '').trim() ? { beschreibung: text } : {}),
        ...(zahl(menge) !== pos.anzahl ? { menge } : {}),
        ...(zahl(preis) !== preisAlt ? { preis } : {}),
        ...((konto || null) !== (pos.erloeskonto ?? null) ? { erloeskonto: konto || null } : {}),
      });
      onSaved(r.text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const betrag = zahl(menge) * zahl(preis);
  const standard = p?.erloeskonto || (position?.erloeskonto ? '' : position?.konto) || '';
  // gespeichertes Konto bleibt wählbar, auch wenn es nicht (mehr) unter den Erlöskonten steht
  const auswahl = konto && !konten.some((k) => k.konto === konto) ? [{ konto, name: position?.konto_name ?? '' }, ...konten] : konten;

  return portal(
    <Dialog open={!!position && !!rgnr} headerText={`Position ${position?.rgpos ?? ''} ändern`} onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" loading={busy} onClick={save}>Übernehmen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <Feld label="Beschreibung (erscheint auf der Rechnung)">
        <Input value={text} maxlength={80} onInput={(e) => setText(e.target.value)} style={{ width: '100%' }} />
      </Feld>
      <FlexBox style={{ gap: '1rem' }}>
        <Feld label="Menge" required><Input value={menge} onInput={(e) => setMenge(e.target.value)} style={{ width: '8rem' }} /></Feld>
        <Feld label={gutschrift ? 'Einzelpreis der Gutschrift (EUR)' : 'Einzelpreis (EUR)'} required>
          <Input value={preis} onInput={(e) => setPreis(e.target.value)} style={{ width: '10rem' }} />
        </Feld>
        <Feld label="Betrag"><Text style={{ lineHeight: '2.25rem' }}>{Number.isFinite(betrag) ? eur(gutschrift ? -Math.abs(betrag) : betrag) : '–'}</Text></Feld>
      </FlexBox>
      <Feld label="Konto (Erlöskonto)">
        <Select onChange={(e) => setKonto((e.detail.selectedOption as HTMLElement).dataset.k ?? '')}>
          <Option data-k="" selected={!konto}>Standard des Produkts{standard ? ` (${standard})` : ''}</Option>
          {auswahl.map((k) => <Option key={k.konto} data-k={k.konto} selected={konto === k.konto}>{k.konto} {k.name}</Option>)}
        </Select>
      </Feld>
      {gutschrift && (
        <MessageStrip hideCloseButton>Gutschrift: Einzelpreis ohne Minus erfassen – der Betrag mindert die Rechnung.</MessageStrip>
      )}
    </Dialog>,
  );
}

export function PositionDialog({ open, rgnr, onClose, onSaved }: { open: boolean; rgnr: string | null; onClose: () => void; onSaved: (t: string) => void }) {
  const [produkte, setProdukte] = useState<Produkt[]>([]);
  const [key, setKey] = useState('');
  const [text, setText] = useState('');
  const [menge, setMenge] = useState('1');
  const [preis, setPreis] = useState('');
  const [konto, setKonto] = useState('');
  const [konten, setKonten] = useState<{ konto: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKey(''); setText(''); setMenge('1'); setPreis(''); setKonto(''); setError(null);
    const h = heute();
    api.get<{ produkte: Produkt[]; sonstige?: Produkt[]; konten: { konto: string; name: string }[] }>(`${H}/preise`).then((r) => {
      setProdukte([...r.produkte, ...(r.sonstige ?? [])].filter((p) => p.valid_from <= h && p.valid_to >= h));
      setKonten(r.konten ?? []);
    });
  }, [open]);

  const p = produkte.find((x) => x.prod_key === key);
  const gutschrift = istGutschrift(p);
  const frei = key === '093' || gutschrift;
  /** Sonstiges Produkt: Text und Preis aus dem Produkt vorbelegt, Preis und Konto änderbar */
  const sonstiges = istSonstigesProdukt(key);
  const preisFrei = frei || sonstiges;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ text: string }>(`${H}/rechnungen/${encodeURIComponent(rgnr!)}/positionen`, {
        prod_key: key, beschreibung: text || null, menge, preis: preisFrei ? preis : null, erloeskonto: preisFrei ? konto || null : null,
      });
      onSaved(r.text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return portal(
    <Dialog open={open} headerText={`Neue Position zu ${rgnr ?? ''}`} onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" loading={busy} disabled={!key} onClick={save}>Übernehmen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <Feld label="Produkt" required>
        <Select onChange={(e) => {
          const k = (e.detail.selectedOption as HTMLElement).dataset.k!;
          setKey(k);
          const pr = produkte.find((x) => x.prod_key === k);
          setText(k === '093' ? '' : pr?.text ?? '');
          setPreis(pr && pr.preis !== null ? String(istGutschrift(pr) ? Math.abs(pr.preis) : pr.preis).replace('.', ',') : '');
          setKonto(pr?.erloeskonto ?? '');
        }}>
          <Option data-k="" selected={!key}>Produkt wählen …</Option>
          {produkte.map((x) => <Option key={x.prod_key} data-k={x.prod_key} selected={x.prod_key === key}>{x.prod_key} – {x.text} ({preisText(x)}){istSonstigesProdukt(x.prod_key) ? ' · Sonstige Produkte' : ''}</Option>)}
        </Select>
      </Feld>
      <Feld label="Beschreibung (erscheint auf der Rechnung)" required={frei}>
        <Input value={text} maxlength={80} onInput={(e) => setText(e.target.value)} />
      </Feld>
      <FlexBox style={{ gap: '1rem' }}>
        <Feld label="Menge" required><Input value={menge} onInput={(e) => setMenge(e.target.value)} style={{ width: '8rem' }} /></Feld>
        <Feld label={gutschrift ? 'Einzelpreis der Gutschrift (EUR)' : 'Einzelpreis (EUR)'} required={preisFrei}>
          <Input value={preis} readonly={!preisFrei} onInput={(e) => setPreis(e.target.value)} style={{ width: '10rem' }} />
        </Feld>
      </FlexBox>
      {preisFrei && (
        <Feld label="Konto (Erlöskonto)">
          <Select onChange={(e) => setKonto((e.detail.selectedOption as HTMLElement).dataset.k ?? '')}>
            <Option data-k="" selected={!konto}>Standard{p?.erloeskonto ? ` des Produkts (${p.erloeskonto})` : ' (Hallenmiete)'}</Option>
            {konten.map((k) => <Option key={k.konto} data-k={k.konto} selected={konto === k.konto}>{k.konto} {k.name}</Option>)}
          </Select>
        </Feld>
      )}
      {gutschrift && (
        <MessageStrip hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Gutschrift: Einzelpreis ohne Minus erfassen – der Betrag ({preis && (zahlLesen(preis) ?? 0) ? eur(-Math.abs((zahlLesen(menge) || 1) * (zahlLesen(preis) ?? 0))) : '–'}) mindert die Rechnung und wird beim Zahlungseingang auf das gewählte Konto gebucht.
        </MessageStrip>
      )}
      {p && (p.prod_key === '008' || p.prod_key === '009') && (
        <MessageStrip hideCloseButton>Die Schlüsselliste wird mit dem Anlagedatum der Rechnung fortgeschrieben ({p.prod_key === '008' ? 'Ausgabe' : 'Rücknahme'}).</MessageStrip>
      )}
      {sonstiges && <MessageStrip hideCloseButton>Sonstiges Produkt: Text und Preis sind aus dem Produkt vorbelegt und können angepasst werden.</MessageStrip>}
      {key === '093' && <MessageStrip hideCloseButton>„Sonstiges“: Text, Preis und Konto frei, der Preis darf negativ sein (Gutschrift).</MessageStrip>}
    </Dialog>,
  );
}

// ---------------------------------------------------------------------------
// E-Mail-Versand über n8n
// ---------------------------------------------------------------------------
interface MailText { an: string; mobil: string; link: string | null; betreff: string; text: string; whatsapp: string }

function RechnungsAuswahl({ detail, auswahl, setAuswahl }: { detail: PersonDetail | null; auswahl: string[]; setAuswahl: (a: string[]) => void }) {
  const offen = (detail?.rechnungen ?? []).filter((r) => !['4', '6'].includes(r.status));
  return (
    <FlexBox direction="Column">
      {offen.map((r) => (
        <CheckBox key={r.rgnr_txt} checked={auswahl.includes(r.rgnr_txt)}
                  text={`${r.rgnr_txt} · ${eur(r.betrag)} · ${RG_STATUS[r.status]} · ${r.doknr ? `Paperless ${r.doknr}` : 'wird beim Versand gedruckt und abgelegt'}`}
                  onChange={(e) => setAuswahl(e.target.checked ? [...auswahl, r.rgnr_txt] : auswahl.filter((x) => x !== r.rgnr_txt))} />
      ))}
    </FlexBox>
  );
}

export function MailDialog({ rgnrs, detail, onClose, onDone }: { rgnrs: string[] | null; detail: PersonDetail | null; onClose: () => void; onDone: (t: string, w?: string[]) => void }) {
  const [auswahl, setAuswahl] = useState<string[]>([]);
  const [an, setAn] = useState('');
  const [cc, setCc] = useState('');
  const [betreff, setBetreff] = useState('');
  const [text, setText] = useState('');
  const [vorschlag, setVorschlag] = useState('');
  const [neudruck, setNeudruck] = useState(true);
  const [entwurf, setEntwurf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!rgnrs?.length) return;
    setAuswahl(rgnrs); setError(null); setCc(''); setNeudruck(true); setEntwurf(false);
    api.get<MailText>(`${H}/rechnungen/${encodeURIComponent(rgnrs[0])}/mailtext?rgnrs=${encodeURIComponent(rgnrs.join(','))}`).then((t) => {
      setAn(t.an); setBetreff(t.betreff); setText(t.text); setVorschlag(t.text);
    }).catch((e) => setError(e.message));
  }, [rgnrs]);

  // unveränderten Vorschlag an die Auswahl anpassen
  useEffect(() => {
    if (!rgnrs?.length || !auswahl.length || text !== vorschlag) return;
    api.get<MailText>(`${H}/rechnungen/${encodeURIComponent(auswahl[0])}/mailtext?rgnrs=${encodeURIComponent(auswahl.join(','))}`).then((t) => {
      setBetreff(t.betreff); setText(t.text); setVorschlag(t.text);
    }).catch(fehlerMelden('E-Mail-Texte'));
  }, [auswahl]); // eslint-disable-line react-hooks/exhaustive-deps

  async function senden() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ text: string; warnungen: string[] }>(`${H}/mail`, { rgnrs: auswahl, an, cc, betreff, text, neudruck, entwurf });
      onDone(r.text, r.warnungen);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return portal(
    <Dialog open={!!rgnrs} headerText="Rechnung per E-Mail senden" onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="paper-plane" loading={busy} disabled={!auswahl.length || !an} onClick={senden}>{entwurf ? 'Entwurf ablegen' : 'Senden'}</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <BusyIndicator active={busy} style={{ display: 'block' }}>
        <div className="portal-busy-inhalt">
          {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
          <Feld label="An" required><Input value={an} onInput={(e) => setAn(e.target.value)} /></Feld>
          <Feld label="Cc"><Input value={cc} onInput={(e) => setCc(e.target.value)} /></Feld>
          <Feld label="Anhänge (offene Rechnungen)"><RechnungsAuswahl detail={detail} auswahl={auswahl} setAuswahl={setAuswahl} /></Feld>
          <Feld label="Betreff" required><Input value={betreff} onInput={(e) => setBetreff(e.target.value)} /></Feld>
          <Feld label="Nachricht" required><TextArea rows={10} value={text} onInput={(e) => setText(e.target.value)} /></Feld>
          <CheckBox checked={neudruck} onChange={(e) => setNeudruck(e.target.checked)} text="Bereits gedruckte Rechnungen vorher neu drucken (neue Version in Paperless)" />
          <CheckBox checked={entwurf} onChange={(e) => setEntwurf(e.target.checked)} text="Nur als Entwurf im Postfach ablegen (nicht senden)" />
        </div>
      </BusyIndicator>
    </Dialog>,
  );
}

// ---------------------------------------------------------------------------
// WhatsApp (Klick-zu-Chat) mit Bestätigung
// ---------------------------------------------------------------------------
type WaLinks = { rgnr: string; link: string; docId: number }[];

export function WhatsAppDialog({ rgnrs, detail, onClose, onDone }: { rgnrs: string[] | null; detail: PersonDetail | null; onClose: () => void; onDone: (t: string) => void }) {
  const [auswahl, setAuswahl] = useState<string[]>([]);
  const [nummer, setNummer] = useState('');
  const [text, setText] = useState('');
  const [neudruck, setNeudruck] = useState(true);
  const [ergebnis, setErgebnis] = useState<{ url: string; links: WaLinks } | null>(null);
  const [weg, setWeg] = useState<WhatsAppWeg>('app');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!rgnrs?.length) return;
    setAuswahl(rgnrs); setError(null); setErgebnis(null); setNeudruck(true);
    api.get<MailText>(`${H}/rechnungen/${encodeURIComponent(rgnrs[0])}/mailtext`).then((t) => {
      setNummer(t.mobil ? `+${t.mobil}` : ''); setText(t.whatsapp);
    }).catch((e) => setError(e.message));
  }, [rgnrs]);

  async function oeffnen() {
    const wa = whatsappStarten({ hinweis: false });
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ url: string; links: WaLinks }>(`${H}/whatsapp`, { rgnrs: auswahl, nummer, text, neudruck });
      setErgebnis(r);
      setWeg(wa.oeffnen(r.url));
    } catch (e) {
      wa.abbrechen();
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function bestaetigen() {
    setBusy(true);
    try {
      const r = await api.post<{ text: string }>(`${H}/whatsapp/bestaetigen`, { nummer, links: ergebnis!.links });
      onDone(r.text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return portal(
    <Dialog open={!!rgnrs} headerText={ergebnis ? 'WhatsApp-Versand bestätigen' : 'Rechnung per WhatsApp senden'} onClose={onClose}
            style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={ergebnis ? <>
              <Button design="Emphasized" icon="accept" loading={busy} onClick={bestaetigen}>Gesendet – als versendet markieren</Button>
              <Button icon="refresh" onClick={() => setWeg(whatsappOeffnen(ergebnis.url, { hinweis: false }))}>WhatsApp erneut öffnen</Button>
              <Button onClick={() => { onClose(); }}>Nicht gesendet</Button>
            </> : <>
              <Button design="Emphasized" icon="discussion" loading={busy} disabled={!auswahl.length || !nummer} onClick={oeffnen}>WhatsApp öffnen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {ergebnis ? (
        <FlexBox direction="Column" style={{ gap: '0.5rem' }}>
          <Text>{weg === 'app' ? 'Die Nachricht steht in der WhatsApp-App bereit.' : 'Die Nachricht steht in WhatsApp bereit.'} Hast du sie dort gesendet?</Text>
          {whatsappWaehlbar() && (
            <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem' }}>
              <Text>{weg === 'app' ? 'Die App ist nicht aufgegangen?' : 'WhatsApp ist auf diesem Rechner installiert?'}</Text>
              <Button onClick={() => setWeg(whatsappUeber(weg === 'app' ? 'browser' : 'app', ergebnis.url))}>{weg === 'app' ? 'Im Browser öffnen' : 'In der App öffnen'}</Button>
            </FlexBox>
          )}
          {ergebnis.links.map((l) => <Text key={l.rgnr}>Rechnung {l.rgnr}: <Link href={l.link} target="_blank">{l.link}</Link></Text>)}
          <Text style={{ color: 'var(--sapContent_LabelColor)' }}>„Nicht gesendet“ lässt den Status unverändert.</Text>
        </FlexBox>
      ) : (
        <>
          <Feld label="Mobilnummer" required><Input value={nummer} onInput={(e) => setNummer(e.target.value)} placeholder="+49 171 1234567" /></Feld>
          <Feld label="Rechnungen"><RechnungsAuswahl detail={detail} auswahl={auswahl} setAuswahl={setAuswahl} /></Feld>
          <Feld label="Nachricht – [LINKS] wird durch die Rechnungslinks ersetzt"><TextArea rows={9} value={text} onInput={(e) => setText(e.target.value)} /></Feld>
          <CheckBox checked={neudruck} onChange={(e) => setNeudruck(e.target.checked)} text="Bereits gedruckte Rechnungen vorher neu drucken (neue Version in Paperless)" />
        </>
      )}
    </Dialog>,
  );
}

// ---------------------------------------------------------------------------
// E-Mail-Text zum Kopieren, Zahlungen, Paperless-Fassungen
// ---------------------------------------------------------------------------
export function MailtextDialog({ rgnr, onClose }: { rgnr: string | null; onClose: () => void }) {
  const [t, setT] = useState<MailText | null>(null);
  useEffect(() => { setT(null); if (rgnr) api.get<MailText>(`${H}/rechnungen/${encodeURIComponent(rgnr)}/mailtext`).then(setT); }, [rgnr]);
  const mailto = t ? `mailto:${t.an}?subject=${encodeURIComponent(t.betreff)}&body=${encodeURIComponent(t.text)}` : '';
  return portal(
    <Dialog open={!!rgnr} headerText={`E-Mail-Text zu Rechnung ${rgnr ?? ''}`} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              {t?.an && <Button icon="email" onClick={() => { window.location.href = mailto; }}>Im Mailprogramm öffnen</Button>}
              <Button design="Emphasized" onClick={onClose}>Schließen</Button>
            </>} />}>
      {!t ? <BusyIndicator active /> : (
        <>
          <Feld label="Empfänger"><Input readonly value={t.an || 'keine Adresse hinterlegt'} /></Feld>
          <Feld label="Freigabelink"><Input readonly value={t.link ?? 'noch nicht gedruckt'} /></Feld>
          <Feld label="Betreff"><Input readonly value={t.betreff} /></Feld>
          <Feld label="Nachricht"><TextArea readonly rows={10} value={t.text} /></Feld>
        </>
      )}
    </Dialog>,
  );
}

export function ZahlungenDialog({ rechnung, onClose }: { rechnung: Rechnung | null; onClose: () => void }) {
  const [z, setZ] = useState<{ fibeleg: string; betrag: number; datum: string | null; text: string | null }[] | null>(null);
  useEffect(() => { setZ(null); if (rechnung) api.get<typeof z>(`${H}/rechnungen/${encodeURIComponent(rechnung.rgnr_txt)}/zahlungen`).then(setZ); }, [rechnung]);
  const r = rechnung;
  return portal(
    <Dialog open={!!r} headerText={`Zahlungen zu Rechnung ${r?.rgnr_txt ?? ''}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<Button design="Emphasized" onClick={onClose}>Schließen</Button>} />}>
      {r && (
        <FlexBox direction="Column" style={{ gap: '0.5rem' }}>
          <FlexBox justifyContent="SpaceBetween"><Text>Rechnungsbetrag</Text><Text>{eur(r.betrag)}</Text></FlexBox>
          <FlexBox justifyContent="SpaceBetween"><Text>Gezahlt</Text><Text>{eur(r.gezahlt)}</Text></FlexBox>
          <FlexBox justifyContent="SpaceBetween"><Text style={{ fontWeight: 'bold' }}>{r.betrag - r.gezahlt < 0 ? 'Überzahlung' : 'Offen'}</Text>
            <Text style={{ fontWeight: 'bold' }}>{eur(Math.abs(r.betrag - r.gezahlt))}</Text></FlexBox>
          <Title level="H6" style={{ marginTop: '0.5rem' }}>Einzelzahlungen (aus FI-Belegen)</Title>
          {(z ?? []).map((x) => (
            <FlexBox key={x.fibeleg} justifyContent="SpaceBetween"><Text>{dat(x.datum)} · Beleg {x.fibeleg} · {x.text}</Text><Text>{eur(x.betrag)}</Text></FlexBox>
          ))}
        </FlexBox>
      )}
    </Dialog>,
  );
}

export function VersionenDialog({ info, onClose }: { info: PaperlessInfo | null; onClose: () => void }) {
  return portal(
    <Dialog open={!!info} headerText={`Paperless-Dokument ${info?.doknr ?? ''} – Fassungen`} onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<Button design="Emphasized" onClick={onClose}>Schließen</Button>} />}>
      {(info?.versionen ?? []).map((v, i) => (
        <FlexBox key={v.id} justifyContent="SpaceBetween" style={{ padding: '0.25rem 0' }}>
          <Link onClick={() => window.open(`${H}/paperless/${v.id}/pdf${v.isRoot ? '' : `?root=${Number(info?.doknr)}`}`, '_blank')}>{v.isRoot ? 'Original' : v.label || `Fassung ${i + 1}`}</Link>
          <Text>{v.added ? dat(v.added) : ''}{i === (info?.versionen.length ?? 0) - 1 ? ' · aktuell' : ''}</Text>
        </FlexBox>
      ))}
    </Dialog>,
  );
}


/** Im Portal angelegter Kunde (Adressnummer 99 + Kundennummer ab 90.000.000) – nur dessen Anschrift ist hier änderbar */
export const istPortalKunde = (adrnr: string | null | undefined) => !!adrnr && /^99\d{8}$/.test(adrnr) && Number(adrnr.slice(2)) >= 90_000_000;

/**
 * Anschrift eines im Portal angelegten Kunden (z. B. Einmalkunde) bearbeiten: Verein/Firma erscheint auf der Rechnung als
 * erste Zeile, darunter der Ansprechpartner. Nachname oder Firma ist Pflicht.
 */
export function AnschriftDialog({ kontakt, onClose, onSaved }: { kontakt: Kontakt | null; onClose: () => void; onSaved: (t: string) => void }) {
  const leer = { firma: '', vorname: '', nachname: '', strasse: '', plz: '', ort: '', email: '', telefon: '' };
  const [f, setF] = useState(leer);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!kontakt) return;
    setF({ firma: kontakt.firma ?? '', vorname: kontakt.vorname, nachname: kontakt.nachname, strasse: kontakt.strasse, plz: kontakt.plz,
           ort: kontakt.ort, email: kontakt.email, telefon: kontakt.telefon });
    setError(null);
  }, [kontakt]);

  const setze = (k: keyof typeof leer) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ohneName = !f.nachname.trim() && !f.firma.trim();

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.put<{ text: string }>(`${H}/kunde/${kontakt!.adrnr}`, f);
      onSaved(r.text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return portal(
    <Dialog open={!!kontakt} headerText="Anschrift bearbeiten" onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" loading={busy} disabled={ohneName} onClick={save}>Sichern</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <Feld label="Verein / Firma (erste Zeile auf der Rechnung)">
        <Input value={f.firma} maxlength={80} onInput={setze('firma')} style={{ width: '100%' }} />
      </Feld>
      <FlexBox style={{ gap: '1rem' }}>
        <Feld label="Vorname"><Input value={f.vorname} maxlength={60} onInput={setze('vorname')} style={{ width: '100%' }} /></Feld>
        <Feld label={f.firma.trim() ? 'Nachname (Ansprechpartner)' : 'Nachname'} required={!f.firma.trim()}>
          <Input value={f.nachname} maxlength={60} valueState={ohneName ? 'Negative' : 'None'} onInput={setze('nachname')} style={{ width: '100%' }} />
        </Feld>
      </FlexBox>
      <Feld label="Straße und Hausnummer"><Input value={f.strasse} maxlength={80} onInput={setze('strasse')} style={{ width: '100%' }} /></Feld>
      <FlexBox style={{ gap: '1rem' }}>
        <Feld label="PLZ"><Input value={f.plz} maxlength={10} onInput={setze('plz')} style={{ width: '7rem' }} /></Feld>
        <Feld label="Ort"><Input value={f.ort} maxlength={60} onInput={setze('ort')} style={{ width: '100%' }} /></Feld>
      </FlexBox>
      <FlexBox style={{ gap: '1rem' }}>
        <Feld label="E-Mail"><Input value={f.email} maxlength={120} onInput={setze('email')} style={{ width: '100%' }} /></Feld>
        <Feld label="Telefon / Mobil"><Input value={f.telefon} maxlength={40} onInput={setze('telefon')} style={{ width: '100%' }} /></Feld>
      </FlexBox>
    </Dialog>,
  );
}
