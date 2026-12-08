import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, DatePicker, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Section } from '@core/components/Section';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import { hhmm, Kalender, min, tagPlus, tagText, type TagPlatz } from '../platz/PlatzBuchen';
import {
  ENDE_MONATE, ENDE_TAGE, lkPasst, moeglicheDauern, spaetestesEnde, ORT_TEXT, SPIELFORM_TEXT, TAGE, TAGESZEITEN, type Ort, type Spielform,
} from '../../server/spielpartner/regeln';
import './spielpartner.css';
import { zahlLesen } from '@core/zahlen';

/**
 * Mein Bereich → Spielpartner finden.
 *
 *  - Gesuche: wer sucht wann, wo und in welcher Spielstärke einen Mitspieler – zusagen mit einem Tipp.
 *  - Spieler: eigenes Profil mit Wochenzeiten (nur wer sichtbar ist, sieht die anderen) und Anfrage an passende Spieler.
 *  - Meine: eigene Gesuche mit den Zusagen (annehmen/ablehnen) und eigene Zusagen.
 *
 * Halle: Mitglieder und Hallennutzer; Freiplatz: nur Mitglieder untereinander. Ein Gesuch reserviert keinen Platz – beim
 * Aufgeben wird nur geprüft, ob noch einer frei ist; gebucht wird nach der Zusage in „Platz buchen“.
 *
 * Datum und Zeit eines festen Termins wählt man wie in „Platz buchen“ im Tageskalender: Angezeigt sind nur die Plätze, die
 * an dem Tag buchbar sind, mit ihren Buchungszeiten und Einheiten (Raster, Mindest-/Höchstdauer) – eine freie Zeit antippen,
 * dann die Dauer wählen. Ist die Platzprüfung abgeschaltet, gibt es stattdessen einfache Eingabefelder.
 */
const SP = `${TCO}/spielpartner`;
const F_PROFILE = 'tco.spielpartner.profile';
const F_EXTERN = 'tco.spielpartner.extern';
const F_PRUEFUNG = 'tco.spielpartner.platzpruefung';
const F_AENDERN = 'tco.spielpartner.aendern';

interface Kontakt { telefon: string; email: string }
interface Gesuch {
  id: number; name: string; lk: number | null; mitglied: boolean; spielform: Spielform; gesucht: number; angenommen: number;
  datum: string | null; von: string | null; bis: string | null; zeit_text: string; gueltig_bis: string; ort: Ort;
  lk_von: number | null; lk_bis: number | null; nachricht: string; status: 'OFFEN' | 'VERGEBEN' | 'ZURUECK';
}
type ZStatus = 'OFFEN' | 'ANGENOMMEN' | 'ABGELEHNT' | 'ZURUECK';
interface Zusage { id: number; name: string; lk: number | null; mitglied: boolean; nachricht: string; status: ZStatus; kontakt: Kontakt | null }
interface Daten {
  ich: { name: string; lk: number | null; mitglied: boolean };
  gesuche: (Gesuch & { meine_zusage: ZStatus | null })[];
  meine: (Gesuch & { abgelaufen: boolean; kontakt_zeigen: boolean; zusagen: Zusage[] })[];
  zugesagt: { id: number; status: ZStatus; nachricht: string; gesuch: Gesuch; kontakt: Kontakt | null }[];
}
interface Tag { datum: string; heute: string; jetzt: string; plaetze: TagPlatz[]; hinweis: string | null }
const dauerText = (m: number) => (m % 60 ? (m < 60 ? `${m} Min.` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} Std.`) : `${m / 60} Std.`);
interface Profil { aktiv: boolean; zeiten: string[]; einzel: boolean; doppel: boolean; halle: boolean; frei: boolean }
interface Spieler { benutzer: string; name: string; lk: number | null; mitglied: boolean; gemeinsam: string; anzahl: number; zeiten: string; einzel: boolean; doppel: boolean; halle: boolean; frei: boolean }

const lkText = (lk: number | null) => (lk == null ? 'ohne LK' : `LK ${lk.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`);
const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const wochentag = (iso: string) => WT[new Date(`${iso}T12:00:00Z`).getUTCDay()];
const termin = (g: Gesuch) => (g.datum ? `${wochentag(g.datum)}, ${dat(g.datum)} · ${g.von}–${g.bis}` : `Flexibel · ${g.zeit_text}`);
const wunsch = (g: Gesuch) => (g.lk_von == null && g.lk_bis == null ? '' : ` · gesucht LK ${g.lk_von ?? 1}–${g.lk_bis ?? 25}`);
const heute = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const Z_TEXT: Record<ZStatus, string> = { OFFEN: 'wartet auf Antwort', ANGENOMMEN: 'angenommen', ABGELEHNT: 'abgelehnt', ZURUECK: 'zurückgezogen' };
const Z_FARBE: Record<ZStatus, 'Information' | 'Positive' | 'Negative' | 'None'> = { OFFEN: 'Information', ANGENOMMEN: 'Positive', ABGELEHNT: 'Negative', ZURUECK: 'None' };

function Wahl<T extends string>({ wert, werte, onWahl, name }: { wert: T; werte: [T, string][]; onWahl: (w: T) => void; name: string }) {
  return (
    <div className="portal-sp__wahl" role="group" aria-label={name}>
      {werte.map(([w, text]) => <button key={w} type="button" className="portal-sp__chip" aria-pressed={wert === w} onClick={() => onWahl(w)}>{text}</button>)}
    </div>
  );
}

function KontaktZeile({ k, name }: { k: Kontakt | null; name: string }) {
  if (!k) return <Text className="portal-muted portal-small">{name} hat keine Kontaktdaten freigegeben.</Text>;
  if (!k.telefon && !k.email) return <Text className="portal-muted portal-small">Für {name} sind keine Kontaktdaten hinterlegt.</Text>;
  return (
    <div className="portal-sp__zeile">
      <Text>Kontakt:</Text>
      {k.telefon && <a href={`tel:${k.telefon.replace(/[^\d+]/g, '')}`}>{k.telefon}</a>}
      {k.email && <a href={`mailto:${k.email}`}>{k.email}</a>}
    </div>
  );
}

function Kopf({ g }: { g: Gesuch }) {
  return (
    <>
      <div className="portal-sp__kopf">
        <span className="portal-sp__termin">{termin(g)}</span>
        <ObjectStatus state={g.spielform === 'EINZEL' ? 'Positive' : 'Critical'} inverted>
          {SPIELFORM_TEXT[g.spielform]}{g.gesucht > 1 ? ` · ${g.angenommen} von ${g.gesucht} gefunden` : ''}
        </ObjectStatus>
      </div>
      <Text className="portal-muted">{ORT_TEXT[g.ort]}{wunsch(g)}{g.datum ? '' : ` · gültig bis ${dat(g.gueltig_bis)}`}</Text>
      {g.nachricht && <Text className="portal-sp__zitat">„{g.nachricht}“</Text>}
    </>
  );
}

// ---------------------------------------------------------------- Gesuch aufgeben
/** `gesuch` gesetzt = eigenes Gesuch ändern: Ändern sich Termin, Ort oder Spielform, sind die Zusagen zurückgesetzt */
function GesuchFormular({ ich, gesuch: g, onFertig, onAbbruch }: { ich: Daten['ich']; gesuch?: Daten['meine'][number]; onFertig: () => void; onAbbruch: () => void }) {
  const an = useFunktion();
  const lkAlt = (n: number | null) => (n == null ? '' : String(n).replace('.', ','));
  const [spielform, setSpielform] = useState<Spielform>(g?.spielform ?? 'EINZEL');
  const [gesucht, setGesucht] = useState(g && g.spielform !== 'EINZEL' ? g.gesucht : 3);
  const kalender = an(F_PRUEFUNG);
  const [fest, setFest] = useState(g ? !!g.datum : true);
  const [datum, setDatum] = useState(g?.datum ?? (kalender ? heute() : ''));
  // mit Tageskalender: leer, bis eine freie Zeit angetippt ist (beim Ändern: die bisherige Zeit)
  const [von, setVon] = useState(g?.von ?? (kalender ? '' : '18:00'));
  const [bis, setBis] = useState(g?.bis ?? (kalender ? '' : '19:00'));
  const [tag, setTag] = useState<Tag | null>(null);
  /** Platz, auf dem die Zeit angetippt wurde – seine Einstellungen bestimmen die wählbaren Dauern */
  const [platzId, setPlatzId] = useState<number | null>(null);
  const [zeitText, setZeitText] = useState(g?.zeit_text ?? '');
  // Gesuch ohne festen Termin: Enddatum frei wählbar, höchstens 6 Monate im Voraus
  const [gueltigBis, setGueltigBis] = useState(g && !g.datum && g.gueltig_bis >= heute() ? g.gueltig_bis : tagPlus(heute(), ENDE_TAGE));
  const [ort, setOrt] = useState<Ort>(g?.ort ?? 'HALLE');
  const [lkVon, setLkVon] = useState(g ? lkAlt(g.lk_von) : ich.lk == null ? '' : String(Math.max(1, Math.floor(ich.lk - 3))));
  const [lkBis, setLkBis] = useState(g ? lkAlt(g.lk_bis) : ich.lk == null ? '' : String(Math.min(25, Math.ceil(ich.lk + 3))));
  const [nachricht, setNachricht] = useState(g?.nachricht ?? '');
  const [kontakt, setKontakt] = useState(g?.kontakt_zeigen ?? true);
  // worauf sich Zusagen beziehen: Termin, Ort, Spielform, Zahl der Mitspieler
  const terminNeu = !!g && (fest ? datum !== (g.datum ?? '') || von !== g.von || bis !== g.bis : !!g.datum || zeitText.trim() !== g.zeit_text);
  const wesentlich = !!g && (terminNeu || ort !== g.ort || spielform !== g.spielform || (spielform === 'EINZEL' ? 1 : gesucht) !== g.gesucht);
  const aktiveZusagen = g ? g.zusagen.filter((z) => z.status === 'OFFEN' || z.status === 'ANGENOMMEN').length : 0;
  const [frei, setFrei] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Tageskalender: Plätze, die an dem Tag buchbar sind, mit Belegung – wie in „Platz buchen“
  useEffect(() => {
    setTag(null);
    if (!kalender || !fest || !datum) return undefined;
    let aktuell = true;
    api.get<Tag>(`${SP}/tag?datum=${datum}`).then((r) => { if (aktuell) setTag(r); }).catch((e) => { if (aktuell) setError((e as Error).message); });
    return () => { aktuell = false; };
  }, [kalender, fest, datum]);
  const zeitLeeren = () => { setVon(''); setBis(''); setPlatzId(null); };
  const tagWechseln = (d: string) => { if (d !== datum) { setDatum(d); if (kalender) zeitLeeren(); } };
  const ortWechseln = (o: Ort) => { setOrt(o); if (kalender && o !== 'EGAL' && platz && platz.art !== o) zeitLeeren(); };
  const sichtbar = (tag?.plaetze ?? []).filter((p) => ort === 'EGAL' || p.art === ort);
  const platz = sichtbar.find((p) => p.id === platzId) ?? null;
  // die gewählte Zeit erscheint im Kalender wie eine eigene Buchung („Dein Gesuch“); sie belegt nichts
  const mitAuswahl = sichtbar.map((p) => (platz && p.id === platz.id && von && bis
    ? { ...p, belegt: [...p.belegt, { von, bis, eigen: true, auswahl: 'Dein Gesuch' }] } : p));
  const dauern = platz && von ? moeglicheDauern(platz, min(von)) : [];
  const waehlen = (p: TagPlatz, start: string) => { setPlatzId(p.id); setVon(start); setBis(hhmm(min(start) + p.dauer_min)); };

  // ohne Tageskalender (beim Ändern mit unverändertem Termin nie): Auskunft, ob zur gewünschten Zeit noch ein Platz frei ist
  useEffect(() => {
    setFrei(null);
    if (kalender || !an(F_PRUEFUNG) || !fest || !datum || !von || !bis || bis <= von || (g && !terminNeu && ort === g.ort)) return undefined;
    const t = setTimeout(() => {
      api.get<{ frei: string[]; eigen: string[]; text: string; geprueft: boolean }>(`${SP}/verfuegbar?datum=${datum}&von=${von}&bis=${bis}&ort=${ort}`)
        .then((r) => { if (r.geprueft) setFrei({ text: r.text, ok: r.frei.length + r.eigen.length > 0 }); })
        .catch((e) => setFrei({ text: (e as Error).message, ok: false }));
    }, 400);
    return () => clearTimeout(t);
  }, [fest, datum, von, bis, ort]); // eslint-disable-line react-hooks/exhaustive-deps

  const zahl = (s: string) => (s.trim() === '' ? null : (zahlLesen(s) ?? 0));
  async function senden() {
    setBusy(true); setError(null);
    try {
      const eingabe = {
        spielform, gesucht: spielform === 'EINZEL' ? 1 : gesucht, datum: fest ? datum || null : null, von: fest ? von : null, bis: fest ? bis : null,
        zeit_text: fest ? '' : zeitText, gueltig_bis: fest ? null : gueltigBis, ort, lk_von: zahl(lkVon), lk_bis: zahl(lkBis), nachricht, kontakt_zeigen: kontakt,
      };
      const r = g ? await api.put<{ text: string }>(`${SP}/gesuche/${g.id}`, eingabe) : await api.post<{ text: string }>(`${SP}/gesuche`, eingabe);
      toast(r.text, 6000); onFertig();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const orte: [Ort, string][] = ich.mitglied ? [['HALLE', 'Halle'], ['FREI', 'Freiplatz'], ['EGAL', 'Egal']] : [['HALLE', 'Halle']];

  return (
    <Section title={g ? 'Gesuch ändern' : 'Gesuch aufgeben'}>
      {g && aktiveZusagen > 0 && (
        <MessageStrip design={wesentlich ? 'Critical' : 'Information'} hideCloseButton style={{ marginBottom: '0.75rem' }}>
          {wesentlich
            ? `Du änderst Termin, Ort oder Spielform: ${aktiveZusagen === 1 ? 'Die Zusage wird' : `Die ${aktiveZusagen} Zusagen werden`} zurückgesetzt, die Betroffenen bekommen eine Nachricht und müssen neu zusagen.`
            : `Zu diesem Gesuch ${aktiveZusagen === 1 ? 'gibt es eine Zusage' : `gibt es ${aktiveZusagen} Zusagen`}. Nachricht, LK-Wunsch und Kontaktfreigabe kannst du ändern, ohne dass sie verloren ${aktiveZusagen === 1 ? 'geht' : 'gehen'} – bei Termin, Ort oder Spielform ${aktiveZusagen === 1 ? 'wird sie' : 'werden sie'} zurückgesetzt.`}
        </MessageStrip>
      )}
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <div className="portal-sp__form">
        <div><span>Spielform</span>
          <Wahl name="Spielform" wert={spielform} werte={[['EINZEL', 'Einzel'], ['DOPPEL', 'Doppel'], ['MIXED', 'Mixed']]} onWahl={setSpielform} /></div>
        {spielform !== 'EINZEL' && (
          <div><span>Gesuchte Mitspieler</span>
            <Wahl name="Gesuchte Mitspieler" wert={String(gesucht)} werte={[['1', '1'], ['2', '2'], ['3', '3']]} onWahl={(w) => setGesucht(Number(w))} /></div>
        )}
        <div><span>Wann</span>
          <Wahl name="Wann" wert={fest ? 'F' : 'X'} werte={[['F', 'Fester Termin'], ['X', 'Flexibel']]} onWahl={(w) => setFest(w === 'F')} /></div>
        <div><span>Ort</span>
          <Wahl name="Ort" wert={ort} werte={orte} onWahl={ortWechseln} />
          <Text className="portal-muted portal-small">
            {ich.mitglied
              ? (an(F_EXTERN) ? 'Halle: auch für Hallennutzer ohne Mitgliedschaft sichtbar. Freiplatz und „Egal“: nur Mitglieder.' : 'Sichtbar für Mitglieder.')
              : 'Als Hallennutzer sind Gesuche für die Halle möglich.'}
          </Text></div>
        {fest && kalender && (
          <div className="portal-sp__breit portal-sp__termin-wahl">
            <div className="portal-mz__monat">
              <Button icon="navigation-left-arrow" design="Transparent" tooltip="Vortag" disabled={datum <= heute()} onClick={() => tagWechseln(tagPlus(datum, -1))} />
              <div>
                <div className="portal-mz__monat-titel">{tagText(datum)}</div>
                <div className="portal-row" style={{ justifyContent: 'center' }}>
                  <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={datum} minDate={heute()} style={{ width: '9.5rem' }}
                              onChange={(e) => e.detail.valid && e.detail.value && tagWechseln(e.detail.value)} />
                  {datum !== heute() && <Button design="Transparent" onClick={() => tagWechseln(heute())}>Heute</Button>}
                </div>
              </div>
              <Button icon="navigation-right-arrow" design="Transparent" tooltip="Folgetag" onClick={() => tagWechseln(tagPlus(datum, 1))} />
            </div>
            <div className="portal-sp__gewaehlt" aria-live="polite">
              {von && bis ? (
                <>
                  <b>{tagText(datum)} · {von}–{bis} Uhr</b>
                  {platz && dauern.length > 0 && (
                    <div className="portal-sp__wahl" role="group" aria-label="Dauer">
                      {dauern.map((d) => (
                        <button key={d} type="button" className="portal-sp__chip" aria-pressed={min(bis) - min(von) === d} onClick={() => setBis(hhmm(min(von) + d))}>{dauerText(d)}</button>
                      ))}
                    </div>
                  )}
                  {!platz && g && <Text className="portal-muted portal-small">Bisheriger Termin. Für eine andere Zeit unten eine freie Zeit antippen.</Text>}
                </>
              ) : <Text className="portal-muted">Unten eine freie Zeit antippen – danach lässt sich die Dauer wählen.</Text>}
            </div>
            {!tag && !error && <BusyIndicator active style={{ display: 'block', padding: '1.5rem 0' }} />}
            {tag?.hinweis && <MessageStrip design="Critical" hideCloseButton>{tag.hinweis}</MessageStrip>}
            {tag && !tag.hinweis && !sichtbar.length && (
              <MessageStrip design="Critical" hideCloseButton>{ort === 'HALLE' ? 'Die Halle ist' : 'Die Freiplätze sind'} an diesem Tag nicht buchbar.</MessageStrip>
            )}
            {tag && sichtbar.length > 0 && (
              <>
                <div className="portal-pb__legende">
                  <span><i className="portal-pb__punkt portal-pb__punkt--frei" />frei – antippen zum Auswählen</span>
                  <span><i className="portal-pb__punkt portal-pb__punkt--eigen" />dein Gesuch / meine Buchung</span>
                  <span><i className="portal-pb__punkt portal-pb__punkt--belegt" />belegt / Training / Sperrzeit</span>
                  <span><i className="portal-pb__punkt portal-pb__punkt--vorbei" />vorbei / nicht buchbar</span>
                </div>
                <Kalender tag={tag} plaetze={mitAuswahl} onFrei={waehlen} />
              </>
            )}
          </div>
        )}
        {fest && !kalender && (
          <>
            <label>Datum<input className="portal-sp__feld" type="date" min={heute()} value={datum} onChange={(e) => setDatum(e.target.value)} /></label>
            <label>von<input className="portal-sp__feld" type="time" step={900} value={von} onChange={(e) => setVon(e.target.value)} /></label>
            <label>bis<input className="portal-sp__feld" type="time" step={900} value={bis} onChange={(e) => setBis(e.target.value)} /></label>
          </>
        )}
        {!fest && (
          <label className="portal-sp__breit">Wann passt es ungefähr?
            <input className="portal-sp__feld" maxLength={120} value={zeitText} placeholder="z. B. abends unter der Woche" onChange={(e) => setZeitText(e.target.value)} />
          </label>
        )}
        {!fest && (
          <div className="portal-sp__breit"><span>Gültig bis</span>
            <div className="portal-sp__zeile">
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={gueltigBis} minDate={heute()} maxDate={spaetestesEnde(heute())} style={{ width: '9.5rem' }}
                          accessibleName="Gültig bis" onChange={(e) => e.detail.valid && e.detail.value && setGueltigBis(e.detail.value)} />
              <Wahl name="Gültig bis – Vorschläge" wert={gueltigBis}
                    werte={[[tagPlus(heute(), ENDE_TAGE), '2 Wochen'], [tagPlus(heute(), 30), '1 Monat'], [tagPlus(heute(), 91), '3 Monate'], [spaetestesEnde(heute()), `${ENDE_MONATE} Monate`]]}
                    onWahl={setGueltigBis} />
            </div>
            <Text className="portal-muted portal-small">Bis einschließlich diesem Tag steht das Gesuch am Brett – höchstens {ENDE_MONATE} Monate im Voraus (bis {dat(spaetestesEnde(heute()))}).</Text>
          </div>
        )}
        {ich.mitglied && (
          <>
            <label>Gewünschte Spielstärke: LK von<input className="portal-sp__feld" inputMode="decimal" value={lkVon} onChange={(e) => setLkVon(e.target.value)} /></label>
            <label>LK bis<input className="portal-sp__feld" inputMode="decimal" value={lkBis} onChange={(e) => setLkBis(e.target.value)} />
              <Text className="portal-muted portal-small">{ich.lk == null ? 'Leer lassen = alle.' : `Vorbelegt aus deiner ${lkText(ich.lk)} (± 3). Leer lassen = alle.`}</Text></label>
          </>
        )}
        <label className="portal-sp__breit">Nachricht (optional)
          <textarea className="portal-sp__feld" maxLength={500} value={nachricht} onChange={(e) => setNachricht(e.target.value)} /></label>
        <label className="portal-sp__haken portal-sp__breit" style={{ flexDirection: 'row' }}>
          <input type="checkbox" checked={kontakt} onChange={(e) => setKontakt(e.target.checked)} />
          <span>Meine Telefonnummer und E-Mail-Adresse nach einer angenommenen Zusage anzeigen</span></label>
      </div>
      {frei && <MessageStrip design={frei.ok ? 'Positive' : 'Critical'} hideCloseButton style={{ marginTop: '0.75rem' }}>{frei.text}</MessageStrip>}
      <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.75rem' }}>
        Mit dem Gesuch wird kein Platz reserviert oder gebucht. Es läuft nach dem Termin automatisch ab.
      </Text>
      <div className="portal-sp__zeile" style={{ justifyContent: 'flex-end', marginTop: '0.75rem' }}>
        <Button design="Transparent" disabled={busy} onClick={onAbbruch}>Abbrechen</Button>
        <Button design="Emphasized" disabled={busy || (fest ? !datum || !von || !bis : !gueltigBis)} onClick={senden}>{g ? 'Sichern' : 'Veröffentlichen'}</Button>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- Gesuche anderer
function GesuchKarte({ g, onFertig }: { g: Daten['gesuche'][number]; onFertig: () => void }) {
  const [offen, setOffen] = useState(false);
  const [nachricht, setNachricht] = useState('');
  const [kontakt, setKontakt] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function zusagen() {
    setBusy(true); setError(null);
    try { toast((await api.post<{ text: string }>(`${SP}/gesuche/${g.id}/zusage`, { nachricht, kontakt_zeigen: kontakt })).text, 5000); setOffen(false); onFertig(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="portal-sp__karte">
      <Kopf g={g} />
      {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
      <div className="portal-sp__fuss">
        <Text>{g.name} · <b>{g.mitglied ? lkText(g.lk) : 'Hallennutzer'}</b></Text>
        {g.meine_zusage && g.meine_zusage !== 'ZURUECK'
          ? <ObjectStatus state={Z_FARBE[g.meine_zusage]}>Deine Zusage: {Z_TEXT[g.meine_zusage]}</ObjectStatus>
          : !offen && <Button design="Emphasized" onClick={() => setOffen(true)}>{g.datum ? 'Mitspielen' : 'Termin vorschlagen'}</Button>}
      </div>
      {offen && (
        <>
          <textarea className="portal-sp__feld" maxLength={500} value={nachricht} aria-label="Nachricht zur Zusage"
                    placeholder={g.datum ? 'Nachricht (optional)' : 'Wann passt es dir? z. B. Dienstag ab 18 Uhr'} onChange={(e) => setNachricht(e.target.value)} />
          <label className="portal-sp__haken">
            <input type="checkbox" checked={kontakt} onChange={(e) => setKontakt(e.target.checked)} />
            <span>Meine Telefonnummer und E-Mail-Adresse anzeigen, wenn {g.name} annimmt</span></label>
          <div className="portal-sp__zeile" style={{ justifyContent: 'flex-end' }}>
            <Button design="Transparent" disabled={busy} onClick={() => setOffen(false)}>Abbrechen</Button>
            <Button design="Emphasized" disabled={busy} onClick={zusagen}>Zusage senden</Button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Meine Gesuche und Zusagen
function Meine({ d, onFertig }: { d: Daten; onFertig: () => void }) {
  const can = useCan();
  const an = useFunktion();
  const [aendern, setAendern] = useState<number | null>(null);
  const inArbeit = d.meine.find((g) => g.id === aendern);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function tun(f: () => Promise<{ text: string }>) {
    setBusy(true); setError(null);
    try { toast((await f()).text, 6000); onFertig(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const buchen = (g: Gesuch) => can('tco.platzbuchung:edit') && g.datum
    && <Button design="Emphasized" icon="appointment" onClick={() => navigate(`/tco/platz-buchen?datum=${g.datum}`)}>Platz buchen</Button>;
  return (
    <>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {inArbeit && <GesuchFormular key={inArbeit.id} ich={d.ich} gesuch={inArbeit} onAbbruch={() => setAendern(null)} onFertig={() => { setAendern(null); onFertig(); }} />}
      <Section title="Meine Gesuche" count={d.meine.length}>
        {!d.meine.length ? <Text className="portal-muted">Du hast kein offenes Gesuch.</Text> : (
          <div className="portal-sp__liste">
            {d.meine.map((g) => (
              <div key={g.id} className="portal-sp__karte">
                <Kopf g={g} />
                <div className="portal-sp__fuss">
                  <ObjectStatus state={g.status === 'VERGEBEN' ? 'Positive' : g.abgelaufen ? 'None' : 'Information'}>
                    {g.status === 'VERGEBEN' ? 'vergeben' : g.abgelaufen ? 'abgelaufen' : 'offen'}
                  </ObjectStatus>
                  <div className="portal-sp__zeile">
                    {an(F_AENDERN) && !g.abgelaufen && <Button design="Transparent" icon="edit" disabled={busy || aendern === g.id} onClick={() => setAendern(g.id)}>Ändern</Button>}
                    <Button design="Transparent" disabled={busy} onClick={() => tun(() => api.del<{ text: string }>(`${SP}/gesuche/${g.id}`))}>Zurückziehen</Button>
                  </div>
                </div>
                {!g.zusagen.length && <Text className="portal-muted portal-small">Noch keine Zusage. Du bekommst eine Nachricht, sobald jemand zusagt.</Text>}
                {g.zusagen.map((z) => (
                  <div key={z.id} className="portal-sp__karte">
                    <div className="portal-sp__kopf">
                      <b>{z.name} · {z.mitglied ? lkText(z.lk) : 'Hallennutzer'}</b>
                      <ObjectStatus state={Z_FARBE[z.status]}>{Z_TEXT[z.status]}</ObjectStatus>
                    </div>
                    {z.nachricht && <Text className="portal-sp__zitat">„{z.nachricht}“</Text>}
                    {z.status === 'OFFEN' && g.status === 'OFFEN' && !g.abgelaufen && (
                      <div className="portal-sp__zeile" style={{ justifyContent: 'flex-end' }}>
                        <Button disabled={busy} onClick={() => tun(() => api.post<{ text: string }>(`${SP}/zusagen/${z.id}/antwort`, { annehmen: false }))}>Ablehnen</Button>
                        <Button design="Emphasized" disabled={busy} onClick={() => tun(() => api.post<{ text: string }>(`${SP}/zusagen/${z.id}/antwort`, { annehmen: true }))}>Annehmen</Button>
                      </div>
                    )}
                    {z.status === 'ANGENOMMEN' && (
                      <>
                        <KontaktZeile k={z.kontakt} name={z.name} />
                        <div className="portal-sp__zeile">{buchen(g)}</div>
                        <Text className="portal-muted portal-small">Es ist noch kein Platz reserviert – „Platz buchen“ öffnet den Kalender am Tag des Termins.</Text>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section title="Meine Zusagen" count={d.zugesagt.length}>
        {!d.zugesagt.length ? <Text className="portal-muted">Du hast auf kein Gesuch zugesagt.</Text> : (
          <div className="portal-sp__liste">
            {d.zugesagt.map((z) => (
              <div key={z.id} className="portal-sp__karte">
                <Kopf g={z.gesuch} />
                <div className="portal-sp__fuss">
                  <Text>{z.gesuch.name} · <b>{z.gesuch.mitglied ? lkText(z.gesuch.lk) : 'Hallennutzer'}</b></Text>
                  <ObjectStatus state={Z_FARBE[z.status]}>{Z_TEXT[z.status]}</ObjectStatus>
                </div>
                {z.status === 'ANGENOMMEN' && <KontaktZeile k={z.kontakt} name={z.gesuch.name} />}
                <div className="portal-sp__zeile" style={{ justifyContent: 'flex-end' }}>
                  {z.status === 'ANGENOMMEN' && buchen(z.gesuch)}
                  {(z.status === 'OFFEN' || z.status === 'ANGENOMMEN') && (
                    <Button design="Transparent" disabled={busy} onClick={() => tun(() => api.del<{ text: string }>(`${SP}/zusagen/${z.id}`))}>{z.status === 'ANGENOMMEN' ? 'Absagen' : 'Zurückziehen'}</Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- Spielerprofile
function SpielerReiter({ ich }: { ich: Daten['ich'] }) {
  const [d, setD] = useState<{ profil: Profil; spieler: Spieler[] } | null>(null);
  const [p, setP] = useState<Profil | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [anfrage, setAnfrage] = useState<string | null>(null);
  const [text, setText] = useState('');
  const laden = () => api.get<{ profil: Profil; spieler: Spieler[] }>(`${SP}/profil`).then((r) => { setD(r); setP(r.profil); }).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);
  if (!d || !p) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  const dirty = JSON.stringify(p) !== JSON.stringify(d.profil);
  const umschalten = (z: string) => setP({ ...p, zeiten: p.zeiten.includes(z) ? p.zeiten.filter((x) => x !== z) : [...p.zeiten, z].sort() });
  async function sichern() {
    setBusy(true); setError(null);
    try { toast((await api.put<{ text: string }>(`${SP}/profil`, p)).text, 5000); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function anfragen(s: Spieler) {
    setBusy(true); setError(null);
    try { toast((await api.post<{ text: string }>(`${SP}/spieler/${s.benutzer}/anfrage`, { nachricht: text })).text, 5000); setAnfrage(null); setText(''); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const haken = (k: 'einzel' | 'doppel' | 'halle' | 'frei', t: string) => (
    <label className="portal-sp__haken"><input type="checkbox" checked={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.checked })} /><span>{t}</span></label>
  );
  return (
    <>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <Section title="Mein Profil">
        <label className="portal-sp__haken" style={{ fontWeight: 600 }}>
          <input type="checkbox" checked={p.aktiv} onChange={(e) => setP({ ...p, aktiv: e.target.checked })} /><span>Ich suche Spielpartner</span></label>
        <Text className="portal-muted portal-small" style={{ display: 'block', margin: '0.25rem 0 0.75rem' }}>
          Nur wer das einschaltet, erscheint in der Liste und sieht die anderen. Angezeigt werden Vorname, erster Buchstabe des Nachnamens, LK und Zeiten.
        </Text>
        <div className="portal-sp__zeiten">
          <span />{TAGE.map((t) => <span key={t} className="portal-muted portal-small">{t}</span>)}
          {TAGESZEITEN.map((tz) => [
            <span key={tz.k} className="portal-sp__tz portal-muted portal-small">{tz.text}</span>,
            ...TAGE.map((t, i) => {
              const z = `${i + 1}${tz.k}`;
              return <button key={z} type="button" className="portal-sp__zeit" aria-pressed={p.zeiten.includes(z)} aria-label={`${t} ${tz.text}`} onClick={() => umschalten(z)} />;
            }),
          ])}
        </div>
        <div className="portal-sp__zeile" style={{ marginTop: '0.75rem' }}>
          {haken('einzel', 'Einzel')}{haken('doppel', 'Doppel')}{haken('halle', 'Halle')}{ich.mitglied && haken('frei', 'Freiplatz')}
        </div>
        <div className="portal-sp__zeile" style={{ justifyContent: 'flex-end', marginTop: '0.5rem' }}>
          {dirty && <Button design="Transparent" disabled={busy} onClick={() => setP(d.profil)}>Verwerfen</Button>}
          <Button design="Emphasized" icon="save" disabled={busy || !dirty} onClick={sichern}>Sichern</Button>
        </div>
      </Section>
      <Section title="Passende Spieler" count={d.spieler.length}>
        {!d.profil.aktiv ? <Text className="portal-muted">Schalte „Ich suche Spielpartner“ ein und sichere dein Profil – dann siehst du hier, wer zu deinen Zeiten passt.</Text>
          : !d.spieler.length ? <Text className="portal-muted">Zurzeit ist niemand sonst sichtbar, der zu deinem Profil passt.</Text> : (
            <div className="portal-sp__liste">
              {d.spieler.map((s) => (
                <div key={s.benutzer} className="portal-sp__karte">
                  <div className="portal-sp__kopf">
                    <b>{s.name} · {s.mitglied ? lkText(s.lk) : 'Hallennutzer'}</b>
                    {anfrage !== s.benutzer && <Button onClick={() => { setAnfrage(s.benutzer); setText(''); }}>Anfragen</Button>}
                  </div>
                  <Text className="portal-muted">{s.anzahl ? `Gemeinsam: ${s.gemeinsam}` : `Keine gemeinsame Zeit · spielt ${s.zeiten}`}</Text>
                  <Text className="portal-muted portal-small">
                    {[s.einzel && 'Einzel', s.doppel && 'Doppel'].filter(Boolean).join(' und ')} · {[s.halle && 'Halle', s.frei && 'Freiplatz'].filter(Boolean).join(' und ')}
                  </Text>
                  {anfrage === s.benutzer && (
                    <>
                      <textarea className="portal-sp__feld" maxLength={500} value={text} aria-label={`Nachricht an ${s.name}`} placeholder="z. B. Lust auf ein Einzel am Dienstagabend?" onChange={(e) => setText(e.target.value)} />
                      <Text className="portal-muted portal-small">Deine Telefonnummer und E-Mail-Adresse werden mitgeschickt, damit {s.name} antworten kann.</Text>
                      <div className="portal-sp__zeile" style={{ justifyContent: 'flex-end' }}>
                        <Button design="Transparent" disabled={busy} onClick={() => setAnfrage(null)}>Abbrechen</Button>
                        <Button design="Emphasized" disabled={busy} onClick={() => anfragen(s)}>Anfrage senden</Button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- App
export function SpielpartnerFinden() {
  const an = useFunktion();
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reiter, setReiter] = useState<'gesuche' | 'spieler' | 'meine'>('gesuche');
  const [neu, setNeu] = useState(false);
  const [nurLk, setNurLk] = useState(false);
  const [form, setForm] = useState<'ALLE' | 'EINZEL' | 'DOPPEL'>('ALLE');
  const laden = () => api.get<Daten>(SP).then((r) => { setD(r); setError(null); }).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);

  const sichtbar = (d?.gesuche ?? [])
    .filter((g) => !nurLk || lkPasst(d!.ich.lk, g.lk_von, g.lk_bis))
    .filter((g) => form === 'ALLE' || (form === 'EINZEL' ? g.spielform === 'EINZEL' : g.spielform !== 'EINZEL'));
  const offeneAntworten = (d?.meine ?? []).reduce((n, g) => n + g.zusagen.filter((z) => z.status === 'OFFEN').length, 0);

  return (
    <AppPage title="Spielpartner finden" subtitle="Gesuch aufgeben, zusagen, passende Spieler finden – gebucht wird danach in „Platz buchen“"
             actions={d && !neu ? <Button design="Emphasized" icon="add" onClick={() => { setNeu(true); setReiter('gesuche'); }}>Gesuch aufgeben</Button> : undefined}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {!d ? (!error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <>
          <div className="portal-sp__reiter" role="tablist">
            <button type="button" role="tab" aria-selected={reiter === 'gesuche'} onClick={() => setReiter('gesuche')}>Gesuche ({d.gesuche.length})</button>
            {an(F_PROFILE) && <button type="button" role="tab" aria-selected={reiter === 'spieler'} onClick={() => setReiter('spieler')}>Spieler</button>}
            <button type="button" role="tab" aria-selected={reiter === 'meine'} onClick={() => setReiter('meine')}>
              Meine ({d.meine.length + d.zugesagt.length}){offeneAntworten ? ` · ${offeneAntworten} neu` : ''}
            </button>
          </div>
          {reiter === 'gesuche' && (
            <>
              {neu && <GesuchFormular ich={d.ich} onAbbruch={() => setNeu(false)} onFertig={() => { setNeu(false); setReiter('meine'); laden(); }} />}
              <div className="portal-sp__filter">
                {d.ich.lk != null && <button type="button" className="portal-sp__chip" aria-pressed={nurLk} onClick={() => setNurLk(!nurLk)}>Passend zu meiner LK</button>}
                <button type="button" className="portal-sp__chip" aria-pressed={form === 'EINZEL'} onClick={() => setForm(form === 'EINZEL' ? 'ALLE' : 'EINZEL')}>Einzel</button>
                <button type="button" className="portal-sp__chip" aria-pressed={form === 'DOPPEL'} onClick={() => setForm(form === 'DOPPEL' ? 'ALLE' : 'DOPPEL')}>Doppel / Mixed</button>
              </div>
              {!sichtbar.length ? (
                <MessageStrip design="Information" hideCloseButton>
                  {d.gesuche.length ? 'Kein Gesuch passt zu diesem Filter.' : 'Zurzeit sucht niemand einen Spielpartner. Gib selbst ein Gesuch auf – die anderen sehen es sofort.'}
                </MessageStrip>
              ) : <div className="portal-sp__liste">{sichtbar.map((g) => <GesuchKarte key={g.id} g={g} onFertig={laden} />)}</div>}
            </>
          )}
          {reiter === 'spieler' && an(F_PROFILE) && <SpielerReiter ich={d.ich} />}
          {reiter === 'meine' && <Meine d={d} onFertig={laden} />}
        </>
      )}
    </AppPage>
  );
}
