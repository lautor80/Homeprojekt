import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, CheckBox, Dialog, Icon, Input, Label, Link, MessageStrip, ObjectStatus, Option, Select, Text, TextArea, Title,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { api } from '@core/api';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO } from '../util';
import { adresseText, entfernungKm, koordinatenLesen, mapsLink, routenLink, type Spielort, type SpielortArt } from '../../server/kalender/spielorte';
import './kalender.css';

/**
 * Vereinskalender → „Spielorte“: Hallen und Anlagen mit Adresse und Geokoordinaten (Google Maps, Route).
 *  - Winterhallenrunde immer in auswärtigen Hallen (Adresse je Halle gleich), Sommer-Heimspiele beim TCO, auswärts die Anlage des
 *    Gastgebers – nennt der Spielplan des STB einen Spielort, gilt dieser.
 *  - „Zu klären“: Spielorte aus nuLiga, die keinem gepflegten Spielort zugeordnet sind, und Abweichungen von der Regel.
 */
const K = `${TCO}/kalender`;
const ART: Record<SpielortArt, string> = { HALLE: 'Halle', ANLAGE: 'Anlage (Freiplätze)', SONSTIGES: 'Sonstiger Ort' };

interface Offen { text: string; status: 'UNGEKLAERT' | 'ABWEICHUNG'; grund: string; termine: { id: number; titel: string; beginn: string; spielort: string | null }[] }
interface Stand { spielorte: Spielort[]; offen: Offen[] }

const tagText = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const koordText = (o: Pick<Spielort, 'lat' | 'lng'>) => (o.lat != null && o.lng != null ? `${o.lat.toFixed(6)}, ${o.lng.toFixed(6)}` : '');

/** Links „Karte“ und „Route“ zu einem Spielort (mit Koordinaten punktgenau) */
export function KartenLinks({ o }: { o: Pick<Spielort, 'name' | 'strasse' | 'plz' | 'ort' | 'lat' | 'lng'> }) {
  return (
    <span className="portal-kal__so-links">
      <Link href={mapsLink(o)} target="_blank" title="In Google Maps anzeigen"><Icon name="map-2" className="portal-kal__ico" />Karte</Link>
      <Link href={routenLink(o)} target="_blank" title="Route in Google Maps"><Icon name="journey-arrive" className="portal-kal__ico" />Route</Link>
    </span>
  );
}

export function SpielorteDialog({ onClose, onMeldung }: { onClose: () => void; onMeldung: (t: string) => void }) {
  const [d, setD] = useState<Stand | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [bearbeiten, setBearbeiten] = useState<Partial<Spielort> | null>(null);
  const [suche, setSuche] = useState('');
  const [inaktive, setInaktive] = useState(false);
  const laden = () => api.get<Stand>(`${K}/spielorte`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);
  const lauf = async (fn: () => Promise<{ text: string }>) => {
    setBusy(true); setError('');
    try { onMeldung((await fn()).text); await laden(); } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  const eigen = d?.spielorte.find((o) => o.eigen && o.lat != null && o.lng != null);
  const liste = (d?.spielorte ?? []).filter((o) => (inaktive || o.aktiv)
    && (!suche.trim() || [o.name, o.verein, o.ort, ...o.aliase].join(' ').toLowerCase().includes(suche.trim().toLowerCase())));
  const aktive = (d?.spielorte ?? []).filter((o) => o.aktiv);

  return createPortal(
    <Dialog open headerText="Spielorte" onClose={onClose} style={{ width: 'min(64rem, 96vw)' }}
            footer={<FussLeiste startContent={<Button icon="add" onClick={() => setBearbeiten({ art: 'HALLE', aktiv: true, aliase: [] })}>Neuer Spielort</Button>}
                                endContent={<Button onClick={onClose}>Schließen</Button>} />}>
      {bearbeiten && <SpielortForm o={bearbeiten} onClose={() => setBearbeiten(null)} onGespeichert={(t) => { setBearbeiten(null); onMeldung(t); laden(); }} />}
      <div className="portal-kal__form">
        {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
        <Text className="portal-muted">
          Winterhallenrunde: immer die Halle aus dem Spielplan des STB – egal ob Heim- oder Gastmannschaft. Sommer: Heimspiele auf der eigenen Anlage,
          auswärts die Anlage des Gastgebers. Nennt der Spielplan einen Spielort, gilt dieser. Koordinaten machen „Karte“ und „Route“ punktgenau.
        </Text>
        {!d ? <BusyIndicator active /> : (
          <>
            {d.offen.length > 0 && (
              <section className="portal-kal__so-offen">
                <Title level="H5">Zu klären ({d.offen.length})</Title>
                {d.offen.map((x) => <OffenZeile key={`${x.status}|${x.text}|${x.termine[0]?.id}`} x={x} orte={aktive} busy={busy}
                  onZuordnen={(id) => lauf(() => api.post(`${K}/spielorte/${id}/zuordnen`, { text: x.text }))}
                  onNeu={() => setBearbeiten({ art: /halle/i.test(x.text) ? 'HALLE' : 'ANLAGE', aktiv: true, name: x.text, aliase: [], ...(/halle/i.test(x.text) ? {} : { verein: x.text }) })}
                  onBestaetigen={(eid) => lauf(() => api.post(`${K}/${eid}/spielort-bestaetigen`))} />)}
              </section>
            )}
            <div className="portal-kal__leiste">
              <Input placeholder="Suchen (Name, Verein, Ort, Schreibweise)" value={suche} onInput={(e) => setSuche(e.target.value)} style={{ width: '20rem' }} icon={<Icon name="search" />} />
              <CheckBox text="inaktive zeigen" checked={inaktive} onChange={(e) => setInaktive(e.target.checked)} />
            </div>
            <div className="portal-tabrahmen">
              <table className="portal-kal__so-tab">
                <thead><tr><th>Spielort</th><th>Adresse</th><th>Koordinaten</th><th>Verein / Schreibweisen</th><th /></tr></thead>
                <tbody>
                  {liste.map((o) => (
                    <tr key={o.id} className={o.aktiv ? '' : 'portal-kal__so--inaktiv'}>
                      <td>
                        <Text style={{ fontWeight: 700 }}>{o.name}</Text>
                        <div className="portal-muted portal-small">{ART[o.art]}{o.eigen ? ' · eigene Anlage' : ''}{o.aktiv ? '' : ' · inaktiv'}</div>
                      </td>
                      <td><Text>{adresseText(o) || '–'}</Text></td>
                      <td>
                        {o.lat != null ? (
                          <>
                            <Text>{koordText(o)}</Text>
                            <div>{o.geprueft_am
                              ? <ObjectStatus state="Positive" showDefaultIcon>geprüft {o.geprueft_von ? `(${o.geprueft_von})` : ''}</ObjectStatus>
                              : <ObjectStatus state="Critical" showDefaultIcon>ungeprüft</ObjectStatus>}</div>
                            {eigen && !o.eigen && <div className="portal-muted portal-small">ca. {entfernungKm(eigen as { lat: number; lng: number }, o as { lat: number; lng: number }).toLocaleString('de-DE')} km Luftlinie</div>}
                          </>
                        ) : <ObjectStatus state="Negative" showDefaultIcon>fehlen</ObjectStatus>}
                      </td>
                      <td>
                        {o.verein && <div><Text>Heimanlage von {o.verein}</Text></div>}
                        {o.aliase.length > 0 && <div className="portal-muted portal-small">{o.aliase.join(' · ')}</div>}
                      </td>
                      <td className="portal-kal__so-aktion">
                        <KartenLinks o={o} />
                        <Button icon="edit" design="Transparent" tooltip="Bearbeiten" onClick={() => setBearbeiten(o)} />
                      </td>
                    </tr>
                  ))}
                  {!liste.length && <tr><td colSpan={5}><Text className="portal-muted">Keine Spielorte gefunden.</Text></td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Dialog>,
    document.body,
  );
}

function OffenZeile({ x, orte, busy, onZuordnen, onNeu, onBestaetigen }: {
  x: Offen; orte: Spielort[]; busy: boolean; onZuordnen: (id: number) => void; onNeu: () => void; onBestaetigen: (eventId: number) => void;
}) {
  const [ziel, setZiel] = useState('');
  return (
    <div className="portal-kal__so-karte">
      <div>
        <ObjectStatus state={x.status === 'UNGEKLAERT' ? 'Negative' : 'Critical'} showDefaultIcon>{x.status === 'UNGEKLAERT' ? 'ungeklärt' : 'Abweichung'}</ObjectStatus>
        {' '}<Text style={{ fontWeight: 700 }}>„{x.text || '–'}“</Text>
        <div className="portal-muted portal-small">{x.grund}</div>
        <ul className="portal-kal__so-termine">
          {x.termine.map((t) => <li key={t.id}><Text>{tagText(t.beginn)} · {t.titel}{t.spielort ? ` → ${t.spielort}` : ''}</Text></li>)}
        </ul>
      </div>
      {x.status === 'UNGEKLAERT' ? (
        <div className="portal-kal__leiste">
          <Select accessibleName="Spielort" style={{ width: '16rem' }} onChange={(e) => setZiel((e.detail.selectedOption as HTMLElement).dataset.id ?? '')}>
            <Option data-id="" selected={!ziel}>Spielort wählen …</Option>
            {orte.map((o) => <Option key={o.id} data-id={o.id} selected={ziel === String(o.id)}>{o.name}</Option>)}
          </Select>
          <Button design="Emphasized" disabled={busy || !ziel} onClick={() => onZuordnen(Number(ziel))}
                  tooltip="Text als Schreibweise des Spielorts merken und alle Termine damit zuordnen">Zuordnen</Button>
          <Button icon="add" disabled={busy} onClick={onNeu}>Neu anlegen</Button>
        </div>
      ) : (
        <div className="portal-kal__leiste">
          <Button icon="accept" disabled={busy} onClick={() => onBestaetigen(x.termine[0].id)} tooltip="Der Spielort laut Spielplan stimmt">Spielort bestätigen</Button>
        </div>
      )}
    </div>
  );
}

function SpielortForm({ o, onClose, onGespeichert }: { o: Partial<Spielort>; onClose: () => void; onGespeichert: (t: string) => void }) {
  const [f, setF] = useState({
    name: o.name ?? '', art: (o.art ?? 'HALLE') as SpielortArt, strasse: o.strasse ?? '', plz: o.plz ?? '', ort: o.ort ?? '',
    koord: koordText({ lat: o.lat ?? null, lng: o.lng ?? null }), verein: o.verein ?? '', aliase: (o.aliase ?? []).join('\n'),
    eigen: !!o.eigen, hinweis: o.hinweis ?? '', geprueft: !!o.geprueft_am, aktiv: o.aktiv ?? true,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [treffer, setTreffer] = useState<{ lat: number; lng: number; anzeige: string }[] | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  const k = koordinatenLesen(f.koord);
  const koordFehler = !!f.koord.trim() && !k;
  const vorschau = { name: f.name, strasse: f.strasse, plz: f.plz, ort: f.ort, lat: k?.lat ?? null, lng: k?.lng ?? null };

  const speichern = async () => {
    setBusy(true); setError('');
    try {
      const body = {
        name: f.name, art: f.art, strasse: f.strasse || null, plz: f.plz || null, ort: f.ort || null, lat: k?.lat ?? null, lng: k?.lng ?? null,
        verein: f.art === 'HALLE' ? null : f.verein || null, aliase: f.aliase.split('\n').map((x) => x.trim()).filter(Boolean),
        eigen: f.eigen, hinweis: f.hinweis || null, geprueft: f.geprueft && !!k, aktiv: f.aktiv,
      };
      const r = o.id ? await api.put<{ text: string }>(`${K}/spielorte/${o.id}`, body) : await api.post<{ text: string }>(`${K}/spielorte`, body);
      onGespeichert(r.text);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  const vorschlagen = async () => {
    setBusy(true); setError(''); setTreffer(null);
    try {
      const q = [f.strasse, [f.plz, f.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ') || f.name;
      const r = await api.get<{ treffer: { lat: number; lng: number; anzeige: string }[] }>(`${K}/spielorte/geokodieren?q=${encodeURIComponent(q)}`);
      setTreffer(r.treffer);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };

  return createPortal(
    <Dialog open headerText={o.id ? `Spielort bearbeiten` : 'Neuer Spielort'} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste
              startContent={o.id && !o.eigen ? <Button icon="delete" design="Transparent" disabled={busy} onClick={() => setLoeschen(true)}>Löschen</Button> : undefined}
              endContent={<><Button design="Emphasized" disabled={busy || !f.name.trim() || koordFehler} onClick={speichern}>Speichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <ConfirmDialog open={loeschen} danger title="Spielort löschen" confirmText="Löschen"
                     text={`„${o.name}“ löschen? Ist er Terminen zugeordnet, bitte stattdessen deaktivieren.`}
                     onCancel={() => setLoeschen(false)}
                     onConfirm={async () => {
                       setLoeschen(false); setBusy(true);
                       try { onGespeichert((await api.del<{ text: string }>(`${K}/spielorte/${o.id}`)).text); } catch (x) { setError((x as Error).message); setBusy(false); }
                     }} />
      <div className="portal-kal__form">
        {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
        <div className="portal-kal__zwei">
          <div><Label required>Name</Label><Input value={f.name} maxlength={120} style={{ width: '100%' }} placeholder="z. B. Halle Ommersheim" onInput={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><Label>Art</Label>
            <Select style={{ width: '100%' }} disabled={f.eigen} onChange={(e) => setF({ ...f, art: (e.detail.selectedOption as HTMLElement).dataset.a as SpielortArt })}>
              {(Object.keys(ART) as SpielortArt[]).map((a) => <Option key={a} data-a={a} selected={f.art === a}>{ART[a]}</Option>)}
            </Select>
          </div>
        </div>
        <Label>Straße</Label>
        <Input value={f.strasse} maxlength={120} style={{ width: '100%' }} onInput={(e) => setF({ ...f, strasse: e.target.value })} />
        <div className="portal-kal__zwei">
          <div><Label>PLZ</Label><Input value={f.plz} maxlength={10} style={{ width: '100%' }} onInput={(e) => setF({ ...f, plz: e.target.value })} /></div>
          <div><Label>Ort</Label><Input value={f.ort} maxlength={80} style={{ width: '100%' }} onInput={(e) => setF({ ...f, ort: e.target.value })} /></div>
        </div>
        <Label>Geokoordinaten</Label>
        <div className="portal-kal__leiste" style={{ margin: 0 }}>
          <Input value={f.koord} style={{ flex: 1, minWidth: '16rem' }} valueState={koordFehler ? 'Negative' : 'None'} placeholder="49.512345, 7.084321 oder Google-Maps-Link einfügen"
                 onInput={(e) => setF({ ...f, koord: e.target.value, geprueft: false })}>
            {koordFehler && <div slot="valueStateMessage">Keine Koordinaten erkannt. Kurzlinks (maps.app.goo.gl) enthalten keine – bitte die Koordinaten kopieren.</div>}
          </Input>
          <Button icon="map" disabled={busy || !(f.strasse || f.ort || f.name)} onClick={vorschlagen} tooltip="Koordinaten aus der Adresse vorschlagen (OpenStreetMap)">Aus Adresse</Button>
        </div>
        <Text className="portal-muted portal-small">
          Tipp: In Google Maps mit der rechten Maustaste auf den Halleneingang klicken, die oberste Zeile (Koordinaten) anklicken und hier einfügen.
          {k && <> Erkannt: {k.lat.toFixed(6)}, {k.lng.toFixed(6)} – </>}
          {k && <KartenLinks o={vorschau} />}
        </Text>
        {treffer && (
          treffer.length ? (
            <ul className="portal-kal__so-termine">
              {treffer.map((t) => (
                <li key={`${t.lat},${t.lng}`}>
                  <Link onClick={() => { setF({ ...f, koord: `${t.lat.toFixed(6)}, ${t.lng.toFixed(6)}`, geprueft: false }); setTreffer(null); }}>Übernehmen</Link>
                  {' '}<Text className="portal-small">{t.anzeige}</Text>
                </li>
              ))}
            </ul>
          ) : <Text className="portal-muted">Kein Treffer – bitte Koordinaten aus Google Maps einfügen.</Text>
        )}
        <CheckBox text="Koordinaten geprüft (Markierung in der Karte zeigt auf den Eingang)" checked={f.geprueft} disabled={!k} onChange={(e) => setF({ ...f, geprueft: e.target.checked })} />
        {f.art !== 'HALLE' && (
          <>
            <Label>Heimanlage von Verein (Schreibweise wie in nuLiga, ohne Mannschaftsnummer)</Label>
            <Input value={f.verein} maxlength={120} style={{ width: '100%' }} placeholder="z. B. TV 1886 Bexbach, Abt. Tennis" onInput={(e) => setF({ ...f, verein: e.target.value })} />
          </>
        )}
        <Label>Weitere Schreibweisen aus nuLiga (eine je Zeile)</Label>
        <TextArea rows={3} value={f.aliase} onInput={(e) => setF({ ...f, aliase: e.target.value })} placeholder="Tennishalle Ommersheim" />
        <Label>Hinweis (Parken, Eingang, Hallenschuhe …)</Label>
        <TextArea rows={2} value={f.hinweis} maxlength={1000} onInput={(e) => setF({ ...f, hinweis: e.target.value })} />
        {f.art === 'ANLAGE' && <CheckBox text="Eigene Anlage des TCO (Heimspiele im Sommer)" checked={f.eigen} disabled={!!o.eigen} onChange={(e) => setF({ ...f, eigen: e.target.checked })} />}
        <CheckBox text="aktiv" checked={f.aktiv} disabled={f.eigen} onChange={(e) => setF({ ...f, aktiv: e.target.checked })} />
      </div>
    </Dialog>,
    document.body,
  );
}
