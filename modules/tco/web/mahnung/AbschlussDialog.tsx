import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, ProgressIndicator, Select, Text, TextArea,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { istKlein, DIALOG_BREITE } from '@core/geraet';
import { TCO, dat, eur } from '../util';
import '../halle.css';

/**
 * „Bitte zum Jahresabschluss“ (Mahnwesen → Offene Posten): freundliche E-Mail an alle Personen mit offenen Rechnungen.
 * Aufbau wie der Sammelversand der Hallenrechnungen: Auswahl → Text und Vorschau → Versand → Protokoll. Gesendet wird erst mit dem
 * Knopf im zweiten Schritt; der Versand läuft auf dem Server weiter, auch wenn das Fenster geschlossen wird.
 */
const A = `${TCO}/mahnung/abschluss`;

interface Empfaenger {
  schuldner: string; name: string; email: string; telefon: string; summe: number; hinweis: string | null; zuletzt: string | null;
  posten: { art_txt: string; nr: string; datum: string; faellig: string; betrag: number }[];
}
interface Daten {
  frist: string; betreff: string; text: string; platzhalter: string[]; empfaenger: Empfaenger[]; nicht_versendet: { anzahl: number; betrag: number }; mail: boolean;
}
interface Zeile { id: number; nr: string; schuldner: string; name: string; status: string; an: string | null; meldung: string | null }
interface Lauf { id: number; status: string; meldung: string | null; zeilen: Zeile[] }
type Phase = 'auswahl' | 'text' | 'versand' | 'protokoll';

const STATUS: Record<string, [string, 'Positive' | 'Negative' | 'None' | 'Information']> = {
  VORSCHLAG: ['nicht gesendet', 'Negative'], GESENDET: ['gesendet', 'Positive'], NICHT_ERREICHBAR: ['nicht erreichbar', 'Negative'], FEHLER: ['Fehler', 'Negative'], ENTFALLEN: ['entfallen', 'None'],
};
const anzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

/** Ergebnis je Person (eine E-Mail); eine inzwischen bezahlte Rechnung neben gesendeten ändert das Ergebnis der Person nicht */
function jePerson(zeilen: Zeile[]) {
  const m = new Map<string, Zeile[]>();
  for (const z of zeilen) m.set(z.schuldner, [...(m.get(z.schuldner) ?? []), z]);
  return [...m.values()].map((l) => ({ ...(l.find((z) => z.status !== 'ENTFALLEN') ?? l[0]), nrs: l.map((z) => z.nr).join(', ') }));
}

export function AbschlussDialog({ onClose }: { onClose: () => void }) {
  const [d, setD] = useState<Daten | null>(null);
  const [phase, setPhase] = useState<Phase>('auswahl');
  const [auswahl, setAuswahl] = useState<Set<string>>(new Set());
  const [frist, setFrist] = useState('');
  const [betreff, setBetreff] = useState('');
  const [text, setText] = useState('');
  const [fuer, setFuer] = useState('');
  const [vorschau, setVorschau] = useState<{ betreff: string; text: string } | null>(null);
  const [vorschauFehler, setVorschauFehler] = useState<string | null>(null);
  const [lauf, setLauf] = useState<{ id: number; personen: number } | null>(null);
  const [stand, setStand] = useState<Lauf | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<Daten>(A).then((x) => {
      setD(x); setFrist(x.frist); setBetreff(x.betreff); setText(x.text);
      // wer schon eine Bitte zu diesen Rechnungen bekommen hat, ist nicht vorausgewählt (kein versehentlicher zweiter Versand)
      setAuswahl(new Set(x.empfaenger.filter((e) => !e.hinweis && !e.zuletzt).map((e) => e.schuldner)));
    }).catch((e) => setError((e as Error).message));
  }, []);

  const liste = useMemo(() => d?.empfaenger ?? [], [d]);
  const waehlbar = liste.filter((e) => !e.hinweis);
  const gewaehlt = useMemo(() => liste.filter((e) => auswahl.has(e.schuldner)), [liste, auswahl]);
  const summe = gewaehlt.reduce((s, e) => s + e.summe, 0);
  const alle = waehlbar.length > 0 && waehlbar.every((e) => auswahl.has(e.schuldner));
  const schonErinnert = waehlbar.filter((e) => e.zuletzt).length;
  const person = gewaehlt.some((e) => e.schuldner === fuer) ? fuer : gewaehlt[0]?.schuldner ?? '';
  const umschalten = (e: Empfaenger, an: boolean) => {
    if (e.hinweis) return;
    setAuswahl((a) => { const n = new Set(a); if (an) n.add(e.schuldner); else n.delete(e.schuldner); return n; });
  };

  // Vorschau vom Server: genau der Text, der hinausgeht (nur fehlende Links entstehen erst beim Senden)
  useEffect(() => {
    if (phase !== 'text' || !person) return;
    let aktiv = true;
    const t = setTimeout(() => {
      api.post<{ betreff: string; text: string }>(`${A}/vorschau`, { schuldner: person, frist, betreff, text })
        .then((v) => { if (aktiv) { setVorschau(v); setVorschauFehler(null); } })
        .catch((e) => { if (aktiv) { setVorschau(null); setVorschauFehler((e as Error).message); } });
    }, 400);
    return () => { aktiv = false; clearTimeout(t); };
  }, [phase, person, frist, betreff, text]);

  // Fortschritt des Laufs abfragen, bis er zu Ende ist
  useEffect(() => {
    if (phase !== 'versand' || !lauf) return;
    let aktiv = true;
    let t: ReturnType<typeof setTimeout>;
    const fragen = () => api.get<Lauf>(`${TCO}/mahnung/laeufe/${lauf.id}`).then((l) => {
      if (!aktiv) return;
      setStand(l); setError(null);
      if (l.status === 'LAEUFT') t = setTimeout(fragen, 2000); else setPhase('protokoll');
    }).catch((e) => { if (aktiv) { setError((e as Error).message); t = setTimeout(fragen, 5000); } });
    fragen();
    return () => { aktiv = false; clearTimeout(t); };
  }, [phase, lauf]);

  async function senden() {
    setBusy(true); setError(null);
    try {
      setLauf(await api.post<{ id: number; personen: number }>(A, { schuldner: gewaehlt.map((e) => e.schuldner), frist, betreff, text }));
      setPhase('versand');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const ergebnis = jePerson(stand?.zeilen ?? []);
  const fertig = ergebnis.filter((z) => z.status !== 'VORSCHLAG').length;
  const gesendet = ergebnis.filter((z) => z.status === 'GESENDET').length;
  const geaendert = !!d && (betreff.trim() !== d.betreff.trim() || text.trim() !== d.text.trim());

  const fuss = phase === 'auswahl' ? (
    <FussLeiste startContent={<Text><b>{gewaehlt.length}</b> {gewaehlt.length === 1 ? 'Person' : 'Personen'} · <b>{eur(summe)}</b></Text>}
                endContent={<><Button design="Emphasized" icon="email" disabled={!gewaehlt.length} onClick={() => setPhase('text')}>Weiter zu Text und Vorschau</Button><Button onClick={onClose}>Abbrechen</Button></>} />
  ) : phase === 'text' ? (
    <FussLeiste endContent={<>
      <Button design="Emphasized" icon="paper-plane" loading={busy} disabled={busy || !d?.mail || !vorschau || !!vorschauFehler} onClick={senden}>{`Jetzt an ${anzahl(gewaehlt.length, 'Person', 'Personen')} senden`}</Button>
      <Button disabled={busy} onClick={() => setPhase('auswahl')}>Zurück</Button>
    </>} />
  ) : <FussLeiste endContent={<Button design={phase === 'protokoll' ? 'Emphasized' : 'Default'} onClick={onClose}>Schließen</Button>} />;

  return createPortal(
    <Dialog open stretch={istKlein()} headerText="Bitte zum Jahresabschluss" style={istKlein() ? undefined : { width: DIALOG_BREITE.XL, height: '90vh' }} onClose={onClose} footer={fuss}>
      <div className="portal-az">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        {d && !d.mail && <MessageStrip design="Critical" hideCloseButton>Der E-Mail-Versand ist nicht eingerichtet (Administration → Schnittstellen).</MessageStrip>}
        {!d && !error && <BusyIndicator active style={{ display: 'block', padding: '3rem 0' }} />}

        {d && phase === 'auswahl' && <>
          <MessageStrip design="Information" hideCloseButton>
            Jede gewählte Person bekommt eine freundliche E-Mail mit allen ihren offenen Rechnungen, auch den noch nicht fälligen. Es ist keine Mahnung: Stufen, Gebühren und Buchungssperren ändern sich nicht.
          </MessageStrip>
          {d.nicht_versendet.anzahl > 0 && (
            <MessageStrip design="Critical" hideCloseButton>
              Nicht dabei: {anzahl(d.nicht_versendet.anzahl, 'Hallenrechnung ist', 'Hallenrechnungen sind')} noch nicht als versendet gekennzeichnet ({eur(d.nicht_versendet.betrag)}). Versende sie zuerst unter „Rechnungen verwalten“.
            </MessageStrip>
          )}
          {schonErinnert > 0 && <MessageStrip design="Information" hideCloseButton>{anzahl(schonErinnert, 'Person hat', 'Personen haben')} schon eine Bitte bekommen und {schonErinnert === 1 ? 'ist' : 'sind'} deshalb nicht vorausgewählt.</MessageStrip>}
          <div className="portal-sv__tabelle-rahmen portal-tabrahmen">
            <table className="portal-sv__tabelle">
              <thead><tr>
                <th><CheckBox checked={alle} indeterminate={gewaehlt.length > 0 && !alle} accessibleName="Alle erreichbaren Personen auswählen" onChange={(e) => setAuswahl(e.target.checked ? new Set(waehlbar.map((x) => x.schuldner)) : new Set())} /></th>
                <th><Label>Person</Label></th><th><Label>E-Mail-Adresse</Label></th><th><Label>Offene Rechnungen</Label></th><th className="portal-sv__zahl"><Label>Offen</Label></th>
              </tr></thead>
              <tbody>
                {liste.map((e) => {
                  const an = auswahl.has(e.schuldner);
                  return (
                    <tr key={e.schuldner} className={`${an ? 'portal-sv__zeile--an' : ''}${e.hinweis ? ' portal-sv__zeile--gesperrt' : ''}`}
                        onClick={(ev) => { if ((ev.target as HTMLElement).tagName !== 'UI5-CHECKBOX') umschalten(e, !an); }}>
                      <td><CheckBox checked={an} disabled={!!e.hinweis} accessibleName={`${e.name} auswählen`} onChange={(ev) => umschalten(e, ev.target.checked)} /></td>
                      <td><Text>{e.name}</Text>{e.zuletzt && <div><ObjectStatus state="Information">Bitte gesendet am {dat(e.zuletzt)}</ObjectStatus></div>}</td>
                      <td>
                        {e.email && <Text>{e.email}</Text>}
                        {e.hinweis && <div><ObjectStatus state={e.hinweis.startsWith('Mahnsperre') ? 'None' : 'Negative'}>{e.hinweis}</ObjectStatus>{!e.email && e.telefon ? <span className="portal-muted portal-small"> · Tel. {e.telefon}</span> : null}</div>}
                      </td>
                      <td>{e.posten.map((p) => <div key={p.nr}><Text>{p.art_txt} {p.nr} · {eur(p.betrag)}</Text><span className="portal-muted portal-small"> · fällig {dat(p.faellig)}</span></div>)}</td>
                      <td className="portal-sv__zahl"><Text>{e.posten.length ? eur(e.summe) : '–'}</Text></td>
                    </tr>
                  );
                })}
                {!liste.length && <tr><td colSpan={5}><Text>Keine offenen Rechnungen. Es gibt niemanden zu erinnern.</Text></td></tr>}
              </tbody>
            </table>
          </div>
        </>}

        {d && phase === 'text' && (
          <div className="portal-sv__mail">
            <Label for="ab-frist" required showColon>Bitte bezahlen bis</Label>
            <DatePicker id="ab-frist" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={frist} onChange={(e) => setFrist(e.detail.value)} style={{ maxWidth: '14rem' }} />
            <div className="portal-sv__mail-kopf">
              <Label for="ab-betreff" required showColon>Betreff</Label>
              {geaendert && <ObjectStatus state="Information">geändert</ObjectStatus>}
              <Button design="Transparent" icon="reset" disabled={!geaendert} onClick={() => { setBetreff(d.betreff); setText(d.text); }}>Text zurücksetzen</Button>
            </div>
            <Input id="ab-betreff" value={betreff} maxlength={200} onInput={(e) => setBetreff(e.target.value)} style={{ width: '100%' }} />
            <Label for="ab-text" required showColon>Nachricht</Label>
            <TextArea id="ab-text" rows={12} value={text} maxlength={5000} onInput={(e) => setText(e.target.value)} />
            <Text className="portal-muted portal-small">Platzhalter füllt das Portal je Person: {d.platzhalter.map((p) => `{${p}}`).join(', ')}. Dauerhaft änderst du den Text unter Einstellungen → E-Mail-Texte → Mahnwesen.</Text>
            <div className="portal-sv__vorschau">
              <Label for="ab-fuer" showColon>Vorschau für</Label>
              <Select id="ab-fuer" onChange={(e) => setFuer((e.detail.selectedOption as HTMLElement).dataset.s ?? '')} style={{ maxWidth: '24rem' }}>
                {gewaehlt.map((e) => <Option key={e.schuldner} data-s={e.schuldner} selected={e.schuldner === person}>{e.name}</Option>)}
              </Select>
              {vorschauFehler && <MessageStrip design="Negative" hideCloseButton>{vorschauFehler}</MessageStrip>}
              {vorschau && <><Text className="portal-sv__vorschau-betreff">{vorschau.betreff}</Text><Text className="portal-sv__vorschau-text">{vorschau.text}</Text></>}
            </div>
          </div>
        )}

        {phase === 'versand' && (
          <div className="portal-sv__lauf">
            <Text>Die E-Mails gehen jetzt hinaus. Du kannst das Fenster schließen, der Versand läuft weiter; das Ergebnis steht unter „Läufe“.</Text>
            <ProgressIndicator value={lauf ? Math.round((fertig / lauf.personen) * 100) : 0} displayValue={`${fertig} von ${lauf?.personen ?? 0}`} style={{ width: '100%' }} />
          </div>
        )}

        {phase === 'protokoll' && <>
          <MessageStrip design={gesendet === ergebnis.length ? 'Positive' : 'Critical'} hideCloseButton>
            {anzahl(gesendet, 'E-Mail', 'E-Mails')} gesendet{ergebnis.length > gesendet ? `, ${ergebnis.length - gesendet} nicht gesendet` : ''}.{stand?.meldung ? ` ${stand.meldung}` : ''}
          </MessageStrip>
          <div className="portal-sv__tabelle-rahmen portal-tabrahmen">
            <table className="portal-sv__tabelle">
              <thead><tr><th><Label>Person</Label></th><th><Label>Rechnungen</Label></th><th><Label>Ergebnis</Label></th><th><Label>Einzelheiten</Label></th></tr></thead>
              <tbody>
                {ergebnis.map((z) => {
                  const [t, s] = STATUS[z.status] ?? [z.status, 'None'];
                  return <tr key={z.id}><td><Text>{z.name}</Text></td><td><Text>{z.nrs}</Text></td><td><ObjectStatus state={s} showDefaultIcon>{t}</ObjectStatus></td><td><Text>{[z.an, z.meldung].filter(Boolean).join(' – ')}</Text></td></tr>;
                })}
              </tbody>
            </table>
          </div>
        </>}
      </div>
    </Dialog>,
    document.body,
  );
}
