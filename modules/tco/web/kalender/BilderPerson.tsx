import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, Label, Link, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { Section } from '@core/components/Section';
import { TCO } from '../util';
import { BildUnkenntlich } from './BildUnkenntlich';
import './bilder-person.css';

/**
 * „Bilder einer Person“ (24.12.2026): Zieht jemand die Foto-Einwilligung zurück oder tritt aus, suchen die Organisatoren hier seine
 * Bilder zusammen und machen ihn unkenntlich oder löschen das Bild. Wege und Grenzen: server/kalender/bilder-person.ts.
 */
interface Person { adrnr: string; name: string; austritt: string | null; erlaubt: boolean }
interface Fund { immich_id: string; dateiname: string; datum: string | null; termin: { id: number; titel: string } | null }
interface Daten { name: string; dabei: Fund[]; eigene: Fund[]; beitraege: { id: number; titel: string; bilder: number; veroeffentlicht: boolean }[] }
const B = `${TCO}/kalender/bilder`;
const tag = (iso: string) => new Date(iso).toLocaleDateString('de-DE');

function Galerie({ bilder, erledigt, onWahl }: { bilder: Fund[]; erledigt: Set<string>; onWahl: (f: Fund) => void }) {
  return (
    <div className="portal-bp__raster">
      {bilder.map((f) => (
        <button key={f.immich_id} type="button" className="portal-bp__bild" title={f.dateiname} onClick={() => onWahl(f)}>
          <img src={`${B}/immich/${f.immich_id}/miniatur`} alt={f.dateiname} loading="lazy" />
          <span className="portal-muted portal-small">{[f.termin?.titel, f.datum && tag(f.datum)].filter(Boolean).join(' · ') || f.dateiname}</span>
          {erledigt.has(f.immich_id) && <ObjectStatus state="Positive">bearbeitet</ObjectStatus>}
        </button>
      ))}
    </div>
  );
}

export function BilderPerson() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const adrnr = params.get('adrnr') ?? '';
  const [stamm, setStamm] = useState<{ eingerichtet: boolean; gesichter: boolean; personen: Person[] } | null>(null);
  const [d, setD] = useState<Daten | null>(null);
  const [gesichter, setGesichter] = useState<{ id: string; name: string }[] | null>(null);
  const [gesicht, setGesicht] = useState<string | null>(null);
  const [treffer, setTreffer] = useState<Fund[] | null>(null);
  const [offen, setOffen] = useState<Fund | null>(null);
  const [erledigt, setErledigt] = useState<Set<string>>(new Set());
  const [fehler, setFehler] = useState<string | null>(null);
  const melden = (e: Error) => setFehler(e.message);
  const ladenPerson = () => api.get<Daten>(`${B}/person/${encodeURIComponent(adrnr)}`).then(setD).catch(melden);
  const ladenTreffer = (g: string) => api.get<{ bilder: Fund[] }>(`${B}/gesichter/${g}/bilder`).then((r) => setTreffer(r.bilder)).catch(melden);
  useEffect(() => { api.get<NonNullable<typeof stamm>>(`${B}/personen`).then(setStamm).catch(melden); }, []);
  useEffect(() => { setD(null); setGesicht(null); setTreffer(null); setErledigt(new Set()); if (adrnr) ladenPerson(); }, [adrnr]); // eslint-disable-line react-hooks/exhaustive-deps
  const person = stamm?.personen.find((p) => p.adrnr === adrnr);
  const eintraege = useMemo(() => (stamm?.personen ?? []).map((p) => ({ key: p.adrnr, text: p.name, zusatz: p.austritt ? `ausgetreten ${tag(p.austritt)}` : undefined })), [stamm]);

  const fertig = (neu: string | null) => {
    if (neu) setErledigt((x) => new Set([...x, neu]));
    setOffen(null);
    ladenPerson(); if (gesicht) ladenTreffer(gesicht);
  };
  return (
    <AppPage title="Bilder einer Person" subtitle="Bilder finden, wenn jemand austritt oder seine Foto-Einwilligung zurückzieht – unkenntlich machen oder löschen"
             actions={<Button icon="nav-back" design="Transparent" onClick={() => navigate('/tco/bilder')}>Bilder hochladen</Button>}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!stamm ? !fehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />
        : !stamm.eingerichtet ? <MessageStrip design="Information" hideCloseButton>Immich ist nicht eingerichtet (Administration → Schnittstellen → Immich).</MessageStrip> : (
          <div style={{ display: 'grid', gap: '1rem' }}>
            <div style={{ display: 'grid', gap: '0.25rem', maxWidth: '40rem' }}>
              <Label showColon>Person</Label>
              <AuswahlBox eintraege={eintraege} wert={adrnr} max={50} placeholder="Name suchen …" style={{ width: '100%' }} onWaehle={(k) => setParams(k ? { adrnr: k } : {}, { replace: true })} />
              {person && <ObjectStatus state={person.erlaubt ? 'Positive' : 'Negative'}>{person.erlaubt ? 'Veröffentlichung von Fotos erlaubt' : 'Keine Einwilligung zur Veröffentlichung'}</ObjectStatus>}
            </div>
            {adrnr && !d && !fehler && <BusyIndicator active style={{ display: 'block' }} />}
            {d && (
              <>
                <Section title="Veröffentlichte Beiträge" count={d.beitraege.length}>
                  {!d.beitraege.length ? <Text className="portal-muted">Auf keinem Bild eines Beitrags markiert.</Text> : (
                    <>
                      {d.beitraege.map((b) => <div key={b.id}><Link onClick={() => navigate(`/tco/veroeffentlichen/${b.id}`)}>{b.titel || 'ohne Titel'}</Link> <span className="portal-muted portal-small">{b.bilder} {b.bilder === 1 ? 'Bild' : 'Bilder'}{b.veroeffentlicht ? ' · veröffentlicht' : ''}</span></div>)}
                      <Text className="portal-muted portal-small">Beiträge haben eigene Kopien der Bilder. Tausche oder entferne sie dort, sonst bleiben sie auf Homepage, Facebook und Instagram stehen.</Text>
                    </>
                  )}
                </Section>
                <Section title="Veranstaltungen mit Zusage" count={d.dabei.length}>
                  {d.dabei.length ? <Galerie bilder={d.dabei} erledigt={erledigt} onWahl={setOffen} /> : <Text className="portal-muted">Keine Bilder von Veranstaltungen, zu denen {d.name} zugesagt hat.</Text>}
                </Section>
                <Section title="Selbst hochgeladen" count={d.eigene.length}>
                  {d.eigene.length ? <Galerie bilder={d.eigene} erledigt={erledigt} onWahl={setOffen} /> : <Text className="portal-muted">Keine Bilder.</Text>}
                </Section>
                {stamm.gesichter ? (
                  <Section title="Über das Gesicht suchen">
                    {!gesichter ? <Button icon="search" onClick={() => api.get<{ gesichter: { id: string; name: string }[] }>(`${B}/gesichter`).then((r) => setGesichter(r.gesichter)).catch(melden)}>Gesichter aus Immich zeigen</Button> : !gesichter.length ? <Text className="portal-muted">Immich hat noch keine Gesichter zusammengefasst.</Text> : (
                      <div className="portal-bp__gesichter" role="listbox" aria-label="Gesichter">
                        {gesichter.map((g, i) => (
                          <button key={g.id} type="button" role="option" aria-selected={gesicht === g.id} aria-label={g.name || `Gesicht ${i + 1}`} className={`portal-bp__gesicht${gesicht === g.id ? ' portal-bp__gesicht--an' : ''}`}
                                  onClick={() => { setGesicht(g.id); setTreffer(null); ladenTreffer(g.id); }}>
                            <img src={`${B}/gesichter/${g.id}/bild`} alt="" loading="lazy" />{g.name && <span className="portal-small">{g.name}</span>}
                          </button>
                        ))}
                      </div>
                    )}
                    {gesicht && (!treffer ? <BusyIndicator active /> : treffer.length ? <Galerie bilder={treffer} erledigt={erledigt} onWahl={setOffen} /> : <Text className="portal-muted">Keine Bilder mehr mit diesem Gesicht.</Text>)}
                    <Text className="portal-muted portal-small">Die Erkennung ist nicht vollständig: Seitliche, verdeckte und kleine Gesichter fehlen oft. Das Portal merkt sich nicht, welches Gesicht zu wem gehört.</Text>
                  </Section>
                ) : <Text className="portal-muted portal-small">Die Suche über Gesichter ist ausgeschaltet. Sie verarbeitet biometrische Daten aller Personen auf den Bildern; einschalten unter Administration → Schnittstellen → Immich.</Text>}
              </>
            )}
          </div>
        )}
      {offen && <BildUnkenntlich key={offen.immich_id} id={offen.immich_id} name={offen.dateiname} onClose={() => setOffen(null)} onFertig={fertig} />}
    </AppPage>
  );
}
