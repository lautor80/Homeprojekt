import { useEffect, useState } from 'react';
import { BusyIndicator, Link, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import { api } from '@core/api';
import { Empty, Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { dat, eur } from '../util';
import { PROJEKT_STATE } from '../haushalt/Projekte';
import { projektText } from './ProjektFeld';
import { THEMA_STATE, VS } from './typen';
import type { RessortSicht as Sicht } from '../../server/vorstand/ressort-sicht';
import '../projekte/projekte.css';

/**
 * Sicht „Mein Ressort“ (Zusammenspiel, Punkt 4) im Reiter Zuständigkeiten: offene Themen, offene Aufgaben, Projekte und
 * Checklisten eines Ressorts auf einem Blick. Die Vertretung sieht dieselbe Sicht. Jede Zeile springt an die Stelle,
 * an der man weiterarbeitet (Thema, Aufgabe, Projekt, Checklisten).
 */
export function RessortSicht({ id }: { id: number }) {
  const navigate = useNavigate();
  const can = useCan();
  const [d, setD] = useState<Sicht | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    setD(null); setFehler(null);
    api.get<Sicht>(`${VS}/ressorts/${id}/sicht`).then(setD).catch((e) => setFehler((e as Error).message));
  }, [id]);
  if (fehler) return <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>;
  if (!d) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  const r = d.ressort, z = d.zahlen;
  const kpi = (label: string, wert: number, rot = false) => (
    <div className="pj-kpi"><span>{label}</span><b style={rot && wert > 0 ? { color: 'var(--sapNegativeTextColor)' } : undefined}>{wert}</b></div>
  );
  const jaehrlich = (mmtt: string) => `jedes Jahr am ${mmtt.slice(3, 5)}.${mmtt.slice(0, 2)}.`;
  return (
    <div className="portal-vs__ressort-sicht">
      <Section title={`Ressort ${r.name}`}>
        <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
          {r.zustaendig ? `Zuständig ${r.zustaendig}` : 'Noch niemand zuständig'}
          {r.vertretung ? ` · Vertretung ${r.vertretung}${r.vertretung_aktiv ? ` (vertritt bis ${dat(r.abwesend_bis!)})` : ''}` : ''}
          {r.grenze != null ? ` · entscheidet allein bis ${eur(r.grenze)}` : ''}
        </Text>
        <div className="pj-kpis">
          {kpi('offene Themen', z.themen)}{kpi('offene Aufgaben', z.aufgaben)}{kpi('überfällig', z.ueberfaellig, true)}{kpi('Projekte', z.projekte)}{kpi('Checklisten', z.checklisten)}
        </div>
      </Section>
      <div className="portal-vs__ressort-raster">
        <Section title="Themen" count={z.themen}>
          {d.themen.length ? (
            <ul className="portal-vs__ressort-liste">
              {d.themen.map((t) => (
                <li key={t.id}>
                  <Link onClick={() => navigate(`/tco/vorstand?tab=themen&thema=${t.id}`)}>{t.titel}</Link>
                  <span>
                    {t.umlauf?.status === 'OFFEN' ? <ObjectStatus state="Information" inverted>Umlauf läuft bis {dat(t.umlauf.frist)}</ObjectStatus>
                      : <ObjectStatus state={THEMA_STATE[t.stand]} inverted>{t.stand_text}{t.stand === 'EINGEPLANT' && t.sitzung ? ` ${t.sitzung.nr}` : ''}</ObjectStatus>}
                  </span>
                </li>
              ))}
            </ul>
          ) : <Empty>Keine offenen Themen. Das Ressort wählst du im Thema.</Empty>}
        </Section>
        <Section title="Aufgaben" count={z.aufgaben}>
          {d.aufgaben.length ? (
            <ul className="portal-vs__ressort-liste">
              {d.aufgaben.slice(0, 8).map((a) => (
                <li key={a.id}>
                  <span className="portal-vs__zelle2">
                    <Link onClick={() => navigate(`/tco/vorstand?tab=aufgaben&schritt=${a.id}`)}>{a.titel}</Link>
                    <span className="portal-muted">{a.verantwortlich} · {a.thema_titel}</span>
                  </span>
                  <span>{a.faellig ? <ObjectStatus state={a.frist === 'UEBERFAELLIG' ? 'Negative' : a.frist === 'BALD' ? 'Critical' : 'None'}>{dat(a.faellig)}</ObjectStatus> : <Text className="portal-muted">ohne Termin</Text>}</span>
                </li>
              ))}
              {d.aufgaben.length > 8 && <li><Link onClick={() => navigate('/tco/vorstand?tab=aufgaben')}>alle {d.aufgaben.length} in der Aufgabenliste zeigen (dort nach Ressort gruppieren)</Link></li>}
            </ul>
          ) : <Empty>Keine offenen Aufgaben an den Themen dieses Ressorts.</Empty>}
        </Section>
        <Section title="Projekte" count={z.projekte} status={<Text className="portal-muted portal-small">Das Ressort kommt vom Thema</Text>}>
          {d.projekte.length ? (
            <ul className="portal-vs__ressort-liste">
              {d.projekte.map((p) => (
                <li key={p.id}>
                  {can('tco.projekte:display') ? <Link onClick={() => navigate(`/tco/projekte?id=${p.id}`)}>{projektText(p)}</Link> : <Text>{projektText(p)}</Text>}
                  <span><ObjectStatus state={PROJEKT_STATE[p.status as keyof typeof PROJEKT_STATE]} inverted>{p.status_text}</ObjectStatus></span>
                </li>
              ))}
            </ul>
          ) : <Empty>Kein laufendes Projekt hängt an einem Thema dieses Ressorts.</Empty>}
        </Section>
        <Section title="Checklisten und Pflichttermine" count={z.checklisten}>
          {d.checklisten.length ? (
            <ul className="portal-vs__ressort-liste">
              {d.checklisten.map((c) => (
                <li key={c.id}>
                  {can('tco.checklisten:display') ? <Link onClick={() => navigate('/tco/checklisten')}>{c.titel}</Link> : <Text>{c.titel}</Text>}
                  <Text className="portal-muted">{c.naechster ? `ab ${dat(c.naechster)}` : c.jaehrlich ? jaehrlich(c.jaehrlich) : 'ohne Termin'}</Text>
                </li>
              ))}
            </ul>
          ) : <Empty>Keine Checkliste gehört zu diesem Ressort. Das Ressort wählst du in der Checkliste unter „Wiederholung und Aufgaben“.</Empty>}
        </Section>
      </div>
    </div>
  );
}
