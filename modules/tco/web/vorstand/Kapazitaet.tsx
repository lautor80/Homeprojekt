import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, Input, Link, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Text } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Saeulen, type SaeulenStapel } from '@core/components/Saeulen';
import { Empty, Section } from '@core/components/Section';
import { DIALOG_BREITE, istKlein } from '@core/geraet';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { zahlLesen } from '@core/zahlen';
import { TCO, dat } from '../util';
import { monatKurz } from '../haushalt/Projekte';
import { VS } from './typen';
import type { Kapazitaet as Daten, KapPerson } from '../../server/vorstand/kapazitaet';
import { monatPlus, QUELLE_TEXT, type Ampel, type Posten, type Zelle } from '../../server/vorstand/kapazitaet-regeln';
import '../haushalt/haushalt.css';
import '../projekte/projekte.css';
import './kapazitaet.css';

/**
 * Kapazitätsplanung im Vorstand (docs/tco/vorstand-kapazitaet.md): je Person und Monat das Angebot (verfügbare Stunden)
 * gegen die Belastung aus Aufgaben und Projekten. Dieselbe Sicht steht im Reiter „Kapazität“ der Vorstandssitzungen (alle
 * Vorstandsmitglieder) und im Projekt (die dort eingeplanten Personen, mit dem Anteil des Projekts).
 *
 * Gespeichert ist nur das Angebot. Die Belastung rechnet der Server bei jedem Lesen neu; gelesen wird beim Öffnen, wenn
 * das Fenster wieder nach vorn kommt und – im Projekt – nach jedem Sichern der Planung (`stand`).
 */
type Sicht = Daten & { pflege: boolean; mein: string | null; alles?: boolean };
const std = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
const AMPEL_TEXT: Record<Ampel, string> = { FREI: 'frei', GRUEN: 'im Rahmen', GELB: 'knapp', ROT: 'überlastet', OHNE: 'kein Angebot hinterlegt' };
const AMPEL_STATE: Record<Ampel, 'None' | 'Positive' | 'Critical' | 'Negative' | 'Information'> = { FREI: 'None', GRUEN: 'Positive', GELB: 'Critical', ROT: 'Negative', OHNE: 'Information' };

export function KapazitaetSicht({ projektId, stand }: { projektId?: number; stand?: unknown }) {
  const navigate = useNavigate();
  const can = useCan();
  const [d, setD] = useState<Sicht | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [anzahl, setAnzahl] = useState(() => (istKlein() ? 3 : 6));
  const [von, setVon] = useState<string | null>(null);
  const [wahl, setWahl] = useState<{ adrnr: string; monat: string } | null>(null);
  const [angebot, setAngebot] = useState<KapPerson | null>(null);
  const [pauschale, setPauschale] = useState<string | null>(null);
  /** Diagramm: alle Personen zusammen oder eine (Mitgliedsnummer) */
  const [diagramm, setDiagramm] = useState<string>('alle');

  const laden = useCallback(() => {
    const q = `?monate=${anzahl}${von ? `&von=${von}` : ''}`;
    return api.get<Sicht>(projektId === undefined ? `${VS}/kapazitaet${q}` : `${TCO}/projekte/${projektId}/kapazitaet${q}`)
      .then((x) => { setD(x); setFehler(null); }).catch((e) => setFehler((e as Error).message));
  }, [projektId, anzahl, von]);
  useEffect(() => { laden(); }, [laden, stand]);
  // immer aktuell: neu lesen, sobald das Fenster wieder nach vorn kommt (z. B. nach dem Ändern einer Aufgabe in einem anderen Reiter)
  useEffect(() => {
    const neu = () => { if (document.visibilityState === 'visible') laden(); };
    window.addEventListener('focus', neu);
    document.addEventListener('visibilitychange', neu);
    return () => { window.removeEventListener('focus', neu); document.removeEventListener('visibilitychange', neu); };
  }, [laden]);

  if (fehler && !d) return <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>;
  if (!d) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;

  const imProjekt = projektId !== undefined;
  const person = wahl ? d.personen.find((p) => p.adrnr === wahl.adrnr) : undefined;
  const zelle = person && wahl ? person.zellen.find((z) => z.monat === wahl.monat) : undefined;
  const darfAngebot = (p: KapPerson) => d.pflege || (!!d.mein && d.mein === p.adrnr);
  const ich = d.mein ? d.personen.find((p) => p.adrnr === d.mein) : undefined;
  const erster = d.monate[0];
  const heuteMonat = d.heute.slice(0, 7);
  const ohneAngebot = d.personen.filter((p) => p.standard == null && !p.zellen.some((z) => z.eigen)).length;

  const zelleZeigen = (p: KapPerson | null, z: Zelle) => {
    const leer = z.last <= 0 && !z.vorgemerkt;
    const gewaehlt = !!p && wahl?.adrnr === p.adrnr && wahl.monat === z.monat;
    return (
      <td key={z.monat} className={`kap-zelle kap-${z.ampel.toLowerCase()}${gewaehlt ? ' kap-gewaehlt' : ''}${z.monat === heuteMonat ? ' kap-heute' : ''}${p ? ' kap-klick' : ''}`}
          title={`${monatKurz(z.monat)}: ${AMPEL_TEXT[z.ampel]}${z.prozent != null ? ` (${z.prozent} %)` : ''}`}
          onClick={p ? () => { setWahl(gewaehlt ? null : { adrnr: p.adrnr, monat: z.monat }); setDiagramm(p.adrnr); } : undefined}>
        <b>{leer ? '–' : std(z.last)}</b><span> / {z.angebot == null ? '?' : std(z.angebot)}{z.eigen ? '*' : ''}</span>
        {imProjekt && !!z.projekt && <small>hier {std(z.projekt)}</small>}
        {z.vorgemerkt > 0 && <small title="aus beantragten Projekten – zählt noch nicht zur Auslastung">+ {std(z.vorgemerkt)} vorgem.</small>}
      </td>
    );
  };

  return (
    <div className="kap">
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <div className="kap-leiste">
                 {ich && <Button design="Transparent" icon="edit" onClick={() => setAngebot(ich)}>Mein Angebot</Button>}
                 {d.pflege && !imProjekt && <Button design="Transparent" icon="action-settings" tooltip="Stunden je Aufgabe ohne Schätzung" onClick={() => setPauschale(String(d.pauschale).replace('.', ','))}>Pauschale {std(d.pauschale)} Std.</Button>}
                 <Button design="Transparent" icon="navigation-left-arrow" tooltip="früher" onClick={() => setVon(monatPlus(erster, -Math.min(anzahl, 3)))} />
                 <Button design="Transparent" icon="navigation-right-arrow" tooltip="später" onClick={() => setVon(monatPlus(erster, Math.min(anzahl, 3)))} />
                 <SegmentedButton onSelectionChange={(e) => setAnzahl(Number((e.detail.selectedItems[0] as HTMLElement).dataset.n))}>
                   {[3, 6, 12].map((n) => <SegmentedButtonItem key={n} data-n={n} selected={anzahl === n}>{n} Monate</SegmentedButtonItem>)}
                 </SegmentedButton>
      </div>
      <Section title={imProjekt ? 'Kapazität der eingeplanten Personen' : 'Kapazität des Vorstands'} flush
               status={<Text className="portal-muted portal-small">Stunden je Monat: Belastung / Angebot · wird bei jeder Änderung neu gerechnet</Text>}>
        {imProjekt && d.projekt && !d.projekt.zaehlt && (
          <MessageStrip design="Information" hideCloseButton style={{ margin: '0 0 0.5rem' }}>
            {d.projekt.vorgemerkt ? 'Das Projekt ist beantragt: Seine Stunden sind bei den Personen vorgemerkt und zählen erst nach der Genehmigung zur Auslastung.'
              : 'Dieses Projekt zählt nicht zur Auslastung – eingerechnet werden genehmigte Projekte und Projekte in Umsetzung, beantragte sind vorgemerkt.'}
          </MessageStrip>
        )}
        {d.personen.length > 0 && (
          <BedarfDiagramm d={d} wer={diagramm} onWer={setDiagramm} imProjekt={imProjekt} heuteMonat={heuteMonat}
                          gewaehlt={wahl && (diagramm === wahl.adrnr) ? wahl.monat : null}
                          onMonat={(monat) => { if (diagramm !== 'alle') setWahl(wahl?.adrnr === diagramm && wahl.monat === monat ? null : { adrnr: diagramm, monat }); }} />
        )}
        {d.personen.length === 0 ? (
          <Empty>{imProjekt ? 'Noch niemand eingeplant. Personen kommen über den Reiter „Ressourcen“ (Arbeitseinsatz) oder als Verantwortliche eines Vorgangs dazu.'
            : 'Die Vorstandsgruppe hat noch keine Mitglieder – sie steht in den Einstellungen der Vorstandssitzungen.'}</Empty>
        ) : (
          <div className="hh-roll">
            <table className="hh-tab kap-tab">
              <thead>
                <tr><th>Wer</th><th className="z">Angebot</th>{d.monate.map((m) => <th key={m} className={`z${m === heuteMonat ? ' kap-heute' : ''}`}>{monatKurz(m)}</th>)}</tr>
              </thead>
              <tbody>
                {d.personen.map((p) => (
                  <tr key={p.adrnr}>
                    <td className="name">
                      {p.name}{!p.vorstand && <ObjectStatus state="Information" style={{ marginLeft: '0.4rem' }}>Helfer</ObjectStatus>}
                      <small>
                        {[p.rolle, p.offen ? `${p.offen} offen · ${std(p.rest)} Std.` : 'nichts offen', p.ueberfaellig ? `${p.ueberfaellig} überfällig` : null, p.ohne_termin ? `${p.ohne_termin} ohne Termin` : null]
                          .filter(Boolean).join(' · ')}
                      </small>
                    </td>
                    <td className="z">
                      {darfAngebot(p) ? <Link onClick={() => setAngebot(p)}>{p.standard == null ? 'hinterlegen' : `${std(p.standard)} Std.`}</Link> : p.standard == null ? '–' : `${std(p.standard)} Std.`}
                    </td>
                    {p.zellen.map((z) => zelleZeigen(p, z))}
                  </tr>
                ))}
                {d.personen.length > 1 && <tr className="hh-summe"><td>Summe</td><td />{d.summe.map((z) => zelleZeigen(null, z))}</tr>}
              </tbody>
            </table>
          </div>
        )}
        <div className="kap-legende">
          <span className="kap-gruen">im Rahmen</span><span className="kap-gelb">knapp (über 80 %)</span><span className="kap-rot">überlastet (über 100 %)</span><span className="kap-ohne">kein Angebot hinterlegt</span>
          <Text className="portal-muted portal-small">* abweichend vom üblichen Angebot · Zelle anklicken zeigt, was dahintersteckt</Text>
        </div>
        {ohneAngebot > 0 && <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.25rem' }}>
          {ohneAngebot === 1 ? 'Eine Person hat' : `${ohneAngebot} Personen haben`} noch kein Angebot hinterlegt – ohne Angebot gibt es keine Auslastung in Prozent.
        </Text>}
      </Section>

      {person && zelle && (
        <Section title={`${person.name} · ${monatKurz(zelle.monat)}`}
                 status={<ObjectStatus state={AMPEL_STATE[zelle.ampel]} inverted>{AMPEL_TEXT[zelle.ampel]}{zelle.prozent != null ? ` · ${zelle.prozent} %` : ''}</ObjectStatus>}
                 actions={<Button design="Transparent" icon="decline" tooltip="schließen" onClick={() => setWahl(null)} />}>
          <div className="pj-kpis">
            <div className="pj-kpi"><span>Angebot</span><b>{zelle.angebot == null ? '–' : `${std(zelle.angebot)} Std.`}</b><small>{zelle.eigen ? 'für diesen Monat' : zelle.angebot == null ? 'nicht hinterlegt' : 'üblicher Wert'}</small></div>
            <div className="pj-kpi"><span>Belastung</span><b>{std(zelle.last)} Std.</b><small>offen {std(zelle.bedarf)} · bestätigt {std(zelle.ist)}</small></div>
            <div className="pj-kpi"><span>{zelle.frei != null && zelle.frei < 0 ? 'fehlt' : 'frei'}</span>
              <b style={zelle.frei != null && zelle.frei < 0 ? { color: 'var(--sapNegativeTextColor)' } : undefined}>{zelle.frei == null ? '–' : `${std(Math.abs(zelle.frei))} Std.`}</b></div>
            {zelle.gemeldet > 0 && <div className="pj-kpi"><span>gemeldet</span><b>{std(zelle.gemeldet)} Std.</b><small>wartet auf Bestätigung</small></div>}
            {zelle.vorgemerkt > 0 && <div className="pj-kpi"><span>vorgemerkt</span><b>{std(zelle.vorgemerkt)} Std.</b><small>beantragte Projekte</small></div>}
          </div>
          <PostenListe posten={person.posten.filter((p) => (p.monate[zelle.monat] ?? 0) > 0)} monat={zelle.monat}
                       onAufgabe={can('tco.vorstand:display') ? (id) => navigate(`/tco/vorstand?tab=aufgaben&schritt=${id}`) : undefined}
                       onProjekt={can('tco.projekte:display') ? (id) => navigate(`/tco/projekte?id=${id}`) : undefined} />
          {imProjekt && !d.alles && zelle.bedarf - person.posten.filter((p) => !p.vorgemerkt).reduce((s, p) => s + (p.monate[zelle.monat] ?? 0), 0) > 0.005 && (
            <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
              Dazu kommt Arbeit außerhalb dieses Projekts. Im Einzelnen sieht sie, wer die Vorstandssitzungen ansehen darf.
            </Text>
          )}
        </Section>
      )}

      {angebot && <AngebotDialog person={angebot} monate={d.monate.filter((m) => m >= heuteMonat)} onClose={() => setAngebot(null)} onFertig={() => { setAngebot(null); laden(); }} />}
      {pauschale !== null && (
        <Dialog open headerText="Pauschale je Aufgabe" onClose={() => setPauschale(null)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={zahlLesen(pauschale) == null || Number.isNaN(zahlLesen(pauschale))}
                          onClick={() => api.put<{ text: string }>(`${VS}/kapazitaet/pauschale`, { stunden: pauschale }).then((r) => { toast(r.text); setPauschale(null); laden(); }).catch((e) => setFehler((e as Error).message))}>Sichern</Button>
                  <Button onClick={() => setPauschale(null)}>Abbrechen</Button></>} />}>
          <FormGrid>
            <FieldBox label="Stunden je Aufgabe ohne Schätzung" wide><Input style={{ width: '100%' }} value={pauschale} onInput={(e) => setPauschale(e.target.value)} /></FieldBox>
          </FormGrid>
          <Text className="portal-muted" style={{ display: 'block', marginTop: '0.5rem' }}>
            Gilt für jede offene Aufgabe, an der kein Aufwand geschätzt ist und die keinen Ressourcenplan im Projekt hat. Die Schätzung steht im Dialog der Aufgabe („Aufwand“).
          </Text>
        </Dialog>
      )}
    </div>
  );
}

/**
 * Bedarf je Monat als gestapelte Säulen mit dem Angebot als gestrichelter Linie – für alle Personen zusammen oder eine.
 * Vorstand: bestätigt, offen aus Projekten, offen aus Aufgaben, vorgemerkt. Im Projekt: dieses Projekt, andere Arbeit, vorgemerkt.
 */
function BedarfDiagramm({ d, wer, onWer, imProjekt, heuteMonat, gewaehlt, onMonat }: {
  d: Sicht; wer: string; onWer: (w: string) => void; imProjekt: boolean; heuteMonat: string; gewaehlt: string | null; onMonat: (monat: string) => void;
}) {
  const person = wer === 'alle' ? undefined : d.personen.find((p) => p.adrnr === wer);
  const zellen = person?.zellen ?? d.summe;
  const r = (v: number) => Math.round(v * 100) / 100;
  const stapel: SaeulenStapel[] = imProjekt ? [
    { name: 'dieses Projekt', farbe: 1, werte: zellen.map((z) => z.projekt ?? 0) },
    { name: 'andere Arbeit', farbe: 2, werte: zellen.map((z) => r(z.last - (z.projekt ?? 0))) },
    { name: 'vorgemerkt (beantragt)', farbe: 4, blass: true, werte: zellen.map((z) => z.vorgemerkt) },
  ] : [
    { name: 'geleistet (bestätigt)', farbe: 3, werte: zellen.map((z) => z.ist) },
    { name: 'offen aus Projekten', farbe: 1, werte: zellen.map((z) => z.aus_projekten) },
    { name: 'offen aus Aufgaben', farbe: 2, werte: zellen.map((z) => r(z.bedarf - z.aus_projekten)) },
    { name: 'vorgemerkt (beantragt)', farbe: 4, blass: true, werte: zellen.map((z) => z.vorgemerkt) },
  ];
  const zeigen = stapel.filter((t) => t.werte.some((v) => v > 0));
  const mitAngebot = zellen.some((z) => z.angebot != null);
  const tooltip = (i: number) => {
    const z = zellen[i];
    return [`${monatKurz(z.monat)}: ${std(z.last)} Std. Belastung`, ...zeigen.filter((t) => t.werte[i] > 0).map((t) => `${t.name}: ${std(t.werte[i])}`),
      z.angebot == null ? 'kein Angebot hinterlegt' : `Angebot: ${std(z.angebot)}${z.prozent != null ? ` (${z.prozent} %)` : ''}`].join('\n');
  };
  return (
    <div className="kap-diagramm">
      <div className="kap-diagramm__kopf">
        <Text className="portal-muted portal-small">Bedarf je Monat in Stunden{mitAngebot ? ', gestrichelt das Angebot' : ''}{wer !== 'alle' ? ' · Säule anklicken zeigt die Aufstellung' : ''}</Text>
        <Select accessibleName="Wessen Bedarf" onChange={(e) => onWer((e.detail.selectedOption as HTMLElement).dataset.w ?? 'alle')}>
          <Option data-w="alle" selected={wer === 'alle'}>{imProjekt ? 'alle eingeplanten Personen' : 'ganzer Vorstand'}</Option>
          {d.personen.map((p) => <Option key={p.adrnr} data-w={p.adrnr} selected={wer === p.adrnr}>{p.name}</Option>)}
        </Select>
      </div>
      <Saeulen titel={`Bedarf je Monat: ${person?.name ?? (imProjekt ? 'alle eingeplanten Personen' : 'ganzer Vorstand')}`}
               punkte={zellen.map((z) => ({ key: z.monat, label: z.monat === heuteMonat ? `▸ ${monatKurz(z.monat)}` : monatKurz(z.monat) }))}
               achsenText={(v) => std(v)} tooltip={tooltip} stapel={zeigen.length ? zeigen : stapel.slice(0, 1)}
               linie={mitAngebot ? { name: 'Angebot', werte: zellen.map((z) => z.angebot) } : undefined}
               gewaehlt={gewaehlt ? zellen.findIndex((z) => z.monat === gewaehlt) : null}
               onKlick={wer !== 'alle' ? (i) => onMonat(zellen[i].monat) : undefined} />
    </div>
  );
}

function PostenListe({ posten, monat, onAufgabe, onProjekt }: { posten: Posten[]; monat: string; onAufgabe?: (id: number) => void; onProjekt?: (id: number) => void }) {
  if (!posten.length) return <Empty>In diesem Monat liegt keine offene Arbeit – die Belastung besteht aus bestätigten Stunden.</Empty>;
  return (
    <div className="hh-roll" style={{ marginTop: '0.75rem' }}>
      <table className="hh-tab">
        <thead><tr><th>Aufgabe / Vorgang</th><th>Projekt</th><th>Zeitraum</th><th className="z">in diesem Monat</th><th className="z">offen gesamt</th><th>Stunden aus</th></tr></thead>
        <tbody>
          {posten.map((p, i) => (
            <tr key={`${p.schritt_id}:${p.projekt?.id}:${i}`}>
              <td className="name">{p.schritt_id && onAufgabe ? <Link onClick={() => onAufgabe(p.schritt_id!)}>{p.titel}</Link> : p.titel}</td>
              <td>{p.projekt ? (onProjekt ? <Link onClick={() => onProjekt(p.projekt!.id)}>{p.projekt.text}</Link> : p.projekt.text) : '–'}
                {p.vorgemerkt && <ObjectStatus state="Information" style={{ marginLeft: '0.4rem' }}>vorgemerkt</ObjectStatus>}</td>
              <td>{p.ohne_termin ? <ObjectStatus state="Critical">ohne Termin</ObjectStatus> : p.ueberfaellig ? <ObjectStatus state="Negative">überfällig seit {dat(p.bis)}</ObjectStatus> : `bis ${dat(p.bis)}`}</td>
              <td className="z">{std(p.monate[monat] ?? 0)}</td>
              <td className="z">{std(p.rest)}{p.ist > 0 ? ` von ${std(p.plan)}` : ''}</td>
              <td>{QUELLE_TEXT[p.quelle]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Angebot einer Person: üblicher Wert je Monat und abweichende Monate (leer = üblicher Wert) */
function AngebotDialog({ person, monate, onClose, onFertig }: { person: KapPerson; monate: string[]; onClose: () => void; onFertig: () => void }) {
  const text = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));
  const [standard, setStandard] = useState(text(person.standard));
  const [abw, setAbw] = useState<Record<string, string>>(() => Object.fromEntries(monate.map((m) => { const z = person.zellen.find((x) => x.monat === m); return [m, z?.eigen ? text(z.angebot) : '']; })));
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const falsch = (v: string) => { if (!v.trim()) return false; const n = zahlLesen(v); return n == null || Number.isNaN(n) || n < 0 || n > 744; };
  const ok = !falsch(standard) && !Object.values(abw).some(falsch);

  async function sichern() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.put<{ text: string }>(`${VS}/kapazitaet/angebot`, {
        adrnr: person.adrnr, standard: standard.trim() ? standard : null, monate: monate.map((m) => ({ monat: m, stunden: abw[m].trim() ? abw[m] : null })),
      });
      toast(r.text);
      onFertig();
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }

  return (
    <Dialog open headerText={`Angebot: ${person.name}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!ok || busy} onClick={sichern}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <FieldBox label="Üblich verfügbar (Stunden je Monat)" wide>
          <Input style={{ width: '100%' }} value={standard} placeholder="z. B. 10" valueState={falsch(standard) ? 'Negative' : 'None'} onInput={(e) => setStandard(e.target.value)} />
        </FieldBox>
      </FormGrid>
      <Text className="portal-muted" style={{ display: 'block', margin: '0.75rem 0 0.25rem' }}>
        Abweichende Monate – leer lassen, wenn der übliche Wert gilt. Für Urlaub oder eine volle Zeit im Beruf 0 eintragen.
      </Text>
      <div className="kap-monate">
        {monate.map((m) => (
          <label key={m}><span>{monatKurz(m)}</span>
            <Input value={abw[m]} placeholder={standard.trim() || '–'} valueState={falsch(abw[m]) ? 'Negative' : 'None'} onInput={(e) => setAbw({ ...abw, [m]: e.target.value })} />
          </label>
        ))}
      </div>
    </Dialog>
  );
}
