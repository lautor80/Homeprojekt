import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, CheckBox, MessageStrip, ObjectStatus, RadioButton, Text, TextArea, Title } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { UF, dat, optionenVon, type Frage, type FrageErgebnis, type Teilnahme, type Werte } from './api';
import './umfragen.css';

/**
 * Eine Umfrage ausfüllen – dieselbe Ansicht über den persönlichen Link (/umfrage?k=…, ohne Anmeldung) und unter
 * „Mein Bereich → Meine Umfragen“ (Schlüssel m-<Teilnahme-Nr.>). Nach dem Absenden bzw. nach dem Ende: Hinweis und, sobald
 * freigegeben, das Ergebnis (ohne Freitexte).
 */
export function Ausfuellen({ schluessel, onFertig, onFehler, mitName = true }: { schluessel: string; onFertig?: () => void; onFehler?: (e: unknown) => boolean; mitName?: boolean }) {
  const [d, setD] = useState<Teilnahme | null>(null);
  const [werte, setWerte] = useState<Werte>({});
  const [fehler, setFehler] = useState<string | null>(null);
  const [danke, setDanke] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const laden = useCallback(() => api.get<Teilnahme>(`${UF}/teilnahme?k=${encodeURIComponent(schluessel)}`)
    .then((r) => { setD(r); setWerte(r.eigene ?? {}); }).catch((e) => { if (!onFehler?.(e)) setFehler((e as Error).message); }), [schluessel, onFehler]);
  useEffect(() => { laden(); }, [laden]);

  async function absenden() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${UF}/teilnahme`, { k: schluessel, werte });
      setDanke(r.text);
      await laden();
      onFertig?.();
      window.scrollTo(0, 0);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  if (!d) return fehler ? <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip> : <BusyIndicator active style={{ display: 'block', padding: '1rem' }} />;
  const u = d.umfrage;
  const fehlt = u.fragen.filter((q) => q.pflicht && leer(werte[q.id])).length;
  return (
    <div className="tco-uf">
      <div className="tco-uf__kopf">
        <Title level="H4">{u.titel}</Title>
        <div className="tco-uf__zeile">
          {u.anonym ? <ObjectStatus state="Information">anonym</ObjectStatus> : <ObjectStatus state="None">namentlich</ObjectStatus>}
          <Text className="portal-muted">{u.status === 'LAEUFT' ? `bis ${dat(u.frist)}` : u.status === 'BEENDET' ? 'beendet' : ''}{mitName && d.name ? ` · für ${d.name}` : ''}</Text>
        </div>
        {u.einleitung && <Text className="tco-uf__umbruch">{u.einleitung}</Text>}
      </div>
      {danke && <MessageStrip design="Positive" hideCloseButton>{danke}</MessageStrip>}
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {!d.gesperrt ? (<>
        <MessageStrip design="Information" hideCloseButton>
          {u.anonym ? 'Anonym: Der Vorstand sieht nicht, was du antwortest – nur, dass du teilgenommen hast. Nach dem Absenden lässt sich die Antwort nicht mehr ändern.'
            : `Namentlich: Der Vorstand sieht deine Antworten mit deinem Namen.${u.aendern ? ' Du kannst sie bis zum Ende der Umfrage ändern.' : ''}`}
        </MessageStrip>
        {u.fragen.map((q, i) => (
          <FrageFeld key={q.id} nr={i + 1} q={q} wert={werte[q.id]} anonym={u.anonym} max={d.freitext_max}
                     onChange={(v) => setWerte((w) => { const n = { ...w }; if (leer(v)) delete n[q.id]; else n[q.id] = v!; return n; })} />
        ))}
        <div className="tco-uf__zeile">
          <Button design="Emphasized" icon="paper-plane" loading={busy} disabled={fehlt > 0} onClick={absenden}>{d.beantwortet ? 'Antwort ändern' : 'Absenden'}</Button>
          {fehlt > 0 && <Text className="portal-muted">{fehlt === 1 ? 'Eine Pflichtfrage fehlt noch.' : `${fehlt} Pflichtfragen fehlen noch.`}</Text>}
        </div>
      </>) : (
        !danke && <MessageStrip design={d.beantwortet ? 'Positive' : 'Critical'} hideCloseButton>{d.gesperrt}</MessageStrip>
      )}
      {d.ergebnis ? (
        <div className="tco-uf__ergebnis">
          <Title level="H5">Ergebnis · {d.ergebnis.anzahl} {d.ergebnis.anzahl === 1 ? 'Antwort' : 'Antworten'}</Title>
          <ErgebnisListe fragen={d.ergebnis.fragen} />
        </div>
      ) : d.gesperrt && d.ergebnis_hinweis ? <Text className="portal-muted portal-small">{d.ergebnis_hinweis}</Text> : null}
    </div>
  );
}

const leer = (v: unknown) => v == null || v === '' || (Array.isArray(v) && !v.length);

function FrageFeld({ nr, q, wert, anonym, max, onChange }: { nr: number; q: Frage; wert: Werte[string] | undefined; anonym: boolean; max: number; onChange: (v: Werte[string] | undefined) => void }) {
  const o = optionenVon(q);
  return (
    <fieldset className="tco-uf__frage">
      <legend><b>{nr}. {q.text}</b>{q.pflicht && <span className="tco-uf__pflicht"> *</span>}</legend>
      {q.art === 'MEHRFACH' && <Text className="portal-muted portal-small">mehrere möglich</Text>}
      {q.art === 'SKALA' ? (<>
        <div className="tco-uf__skala" role="radiogroup" aria-label={q.text}>
          {o.map((x, i) => (
            <button key={x} type="button" role="radio" aria-checked={wert === i + 1} className={wert === i + 1 ? 'is-an' : ''} onClick={() => onChange(wert === i + 1 ? undefined : i + 1)}>{x}</button>
          ))}
        </div>
        {(q.optionen[0] || q.optionen[1]) && <div className="tco-uf__skala-text portal-muted portal-small"><span>1 = {q.optionen[0]}</span><span>5 = {q.optionen[1]}</span></div>}
      </>) : q.art === 'FREITEXT' ? (<>
        <TextArea rows={3} growing growingMaxRows={10} maxlength={max} value={typeof wert === 'string' ? wert : ''} accessibleName={q.text}
                  onInput={(e) => onChange(e.target.value)} />
        {anonym && <Text className="portal-muted portal-small">Bitte keine Namen nennen – sonst bist du erkennbar.</Text>}
      </>) : q.art === 'MEHRFACH' ? (
        <div className="tco-uf__optionen">
          {o.map((x, i) => {
            const l = Array.isArray(wert) ? wert : [];
            return <CheckBox key={i} text={x} checked={l.includes(i)} onChange={(e) => onChange(e.target.checked ? [...l, i].sort((a, b) => a - b) : l.filter((z) => z !== i))} />;
          })}
        </div>
      ) : (
        <div className="tco-uf__optionen">
          {o.map((x, i) => <RadioButton key={i} name={`uf-${q.id}`} text={x} checked={wert === i} onChange={() => onChange(i)} />)}
        </div>
      )}
    </fieldset>
  );
}

/** Ergebnis je Frage als Balken; Skala mit Durchschnitt, Freitexte als Liste (nur, wenn mitgeliefert) */
export function ErgebnisListe({ fragen }: { fragen: FrageErgebnis[] }) {
  return (
    <div className="tco-uf__ergebnisse">
      {fragen.map((f, i) => {
        return (
          <section key={f.id} className="tco-uf__karte">
            <b>{i + 1}. {f.text}</b>
            <Text className="portal-muted portal-small">
              {f.anzahl} {f.anzahl === 1 ? 'Antwort' : 'Antworten'}{f.schnitt != null ? ` · Durchschnitt ${f.schnitt.toLocaleString('de-DE')}` : ''}{f.art === 'MEHRFACH' ? ' · Anteil der Antwortenden' : ''}
            </Text>
            {f.art === 'FREITEXT' ? (
              f.texte.length ? f.texte.map((t, j) => <div key={j} className="tco-uf__text">{t}</div>) : <Text className="portal-muted portal-small">Freitexte sieht nur der Vorstand.</Text>
            ) : f.optionen.map((o, j) => {
              const n = f.zaehler[j] ?? 0;
              const anteil = f.anzahl ? Math.round((n / f.anzahl) * 100) : 0;
              return (
                <div key={j} className="tco-uf__balken">
                  <span className="tco-uf__balken-name" title={o}>{o}</span>
                  <span className="tco-uf__balken-bahn"><i style={{ width: `${anteil}%` }} /></span>
                  <span className="tco-uf__balken-wert">{n} · {anteil} %</span>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
