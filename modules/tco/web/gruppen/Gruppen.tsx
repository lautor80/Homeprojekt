import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { feld } from '@core/components/Varianten';
import { useNavigate } from 'react-router-dom';
import {
  AnalyticalTable, BusyIndicator, Button, CheckBox, FlexBox, Icon, Input, Link, MessageStrip, MultiComboBox, MultiComboBoxItem, ObjectStatus, Option, Select, Text, TextArea,
} from '@ui5/webcomponents-react';
import { aktionenVorn } from '@core/components/ResponsiveTable';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FieldBox, FormGrid, TextField } from '@core/components/FormFields';
import { Empty } from '@core/components/Section';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { Dlg } from '../mitglieder/Dialoge';
import { BerechnenDialog, RegelwerkDialog } from './Regelwerk';
import { RolleAuswahl, RollenPflegen, useRollenwerte } from './RolleAuswahl';
import './gruppen.css';
import { GR, mitUntergruppen, type AufnahmeMitglied, type Gruppe, type GruppenDaten, type GruppenMitglied } from './typen';

/**
 * Mitgliedergruppen: Mitglieder nach Kategorien gruppieren (z. B. Spielbetrieb → Mannschaftsspieler → Herren 40,
 * reine Hallennutzer, ohne Teilnahme am Spielbetrieb). Pflege im Baum: Gruppen beliebig tief schachteln,
 * Mitglieder aufnehmen (ein Mitglied kann in mehreren Gruppen sein), Rolle je Zuordnung.
 * Dieselben Gruppen stehen im Mitgliedsstamm (Reiter „Gruppen“) und im Vereinskalender (Veranstaltung nur für Gruppen).
 * Der Vereinskalender zeigt den Baum im Reiter „Gruppen / Mannschaften“ mit demselben Layout (GruppenBaum eingebettet, #16).
 */
interface Zeile { id: string; text: string; g: Gruppe; m?: GruppenMitglied; /** Knoten „Direkt zugeordnet“ einer Gruppe mit Untergruppen */ direkt?: boolean; subRows?: Zeile[] }
interface Form { id: number | null; parent_id: number | null; name: string; beschreibung: string; aktiv: boolean; position: string; nur_rollen: string[] }
type Tabelle = { toggleAllRowsExpanded?: (v: boolean) => void; toggleRowExpanded?: (id: string, v?: boolean) => void };

const zeilenId = (g: Gruppe) => `g${g.id}`;
/** was gerade gezogen wird: eine Gruppe oder ein Mitglied aus einer Gruppe */
type Gezogen = { art: 'G'; id: number } | { art: 'M'; adrnr: string; von: number };
const ZIEL = 'portal-gr__ziel';

export function Gruppen() {
  return <GruppenBaum />;
}

/**
 * Baum der Mitgliedergruppen. Als eigene Seite (App „Mitgliedergruppen“) oder eingebettet in einen Reiter (Vereinskalender):
 * eingebettet stehen Anzahl und Aktionen in der Leiste über dem Baum, geladen wird erst, wenn der Reiter aktiv ist.
 */
export function GruppenBaum({ eingebettet = false, aktiv = true, onGeaendert }: { eingebettet?: boolean; aktiv?: boolean; onGeaendert?: () => void } = {}) {
  const can = useCan();
  const navigate = useNavigate();
  const zumMitglied = can('tco.mitglieder:display');
  const [d, setD] = useState<GruppenDaten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suche, setSuche] = useState('');
  const [mitZeigen, setMitZeigen] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [rollenDlg, setRollenDlg] = useState(false);
  const [rollenwerte, rollenNeu] = useRollenwerte();
  const [aufnehmen, setAufnehmen] = useState<Gruppe | null>(null);
  const [weg, setWeg] = useState<Gruppe | null>(null);
  // Regelwerk: true = gesamtes Regelwerk, Gruppe = Regelwerk dieser Gruppe; Neu berechnen: 'ALLE' oder ein Knoten
  const [regelwerk, setRegelwerk] = useState<Gruppe | true | null>(null);
  const [berechnen, setBerechnen] = useState<Gruppe | 'ALLE' | null>(null);
  const tabelle = useRef<Tabelle | null>(null);
  const pflege = !!d?.pflege;
  const rollenName = useMemo(() => new Map((d?.rollen ?? []).map((r) => [r.id, r.name])), [d]);
  // Regelwerk und Neu berechnen nur mit tco.gruppen:edit (im Kalender reicht tco.kalender:edit für die übrige Pflege)
  const mitRegelwerk = pflege && d?.regelwerk !== false;

  const laden = () => api.get<GruppenDaten>(GR).then(setD).catch((e) => setError(e.message));
  useEffect(() => { if (aktiv) laden(); }, [aktiv]);  

  async function lauf(fn: () => Promise<{ text?: string } | void>) {
    setError(null);
    setBusy(true);
    try {
      const r = await fn();
      if (r?.text) toast(r.text, 4000);
      await laden();
      onGeaendert?.();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const gruppen = d?.gruppen ?? [];
  const such = suche.trim().toLowerCase();

  // Baum aus der flachen Liste (Baumreihenfolge); mit Suchtext bleiben Treffer und ihre übergeordneten Gruppen
  const baum = useMemo(() => {
    const passt = (t: string | null | undefined) => !!t && t.toLowerCase().includes(such);
    const bauen = (parent: number | null, alles: boolean): Zeile[] => gruppen.filter((g) => g.parent_id === parent).flatMap((g) => {
      const selbst = alles || !such || passt(g.name) || passt(g.beschreibung);
      const kinder = bauen(g.id, selbst);
      const mitglieder = g.mitglieder.filter((m) => selbst || passt(m.name) || passt(m.mitglnrn) || passt(m.rolle));
      if (!selbst && !kinder.length && !mitglieder.length) return [];
      const blaetter: Zeile[] = mitZeigen || (such && !selbst)
        ? mitglieder.map((m) => ({ id: `${zeilenId(g)}:${m.adrnr}`, text: m.name, g, m }))
        : [];
      // Hat die Gruppe Untergruppen, stehen ihre direkt zugeordneten Mitglieder in einem eigenen Knoten vor den Untergruppen –
      // sonst sähen sie aus wie Mitglieder der letzten Untergruppe (#16)
      const eigene: Zeile[] = kinder.length && blaetter.length
        ? [{ id: `${zeilenId(g)}:direkt`, text: `Direkt in „${g.name}“ (ohne Untergruppe)`, g, direkt: true, subRows: blaetter }]
        : blaetter;
      return [{ id: zeilenId(g), text: g.name, g, subRows: kinder.length ? [...eigene, ...kinder] : eigene }];
    });
    return bauen(null, false);
  }, [gruppen, such, mitZeigen]);
  const anzahlZeilen = (z: Zeile[]): number => z.reduce((n, x) => n + 1 + (x.subRows ? anzahlZeilen(x.subRows) : 0), 0);

  // Beim ersten Laden die Gliederung zeigen (Gruppen mit Untergruppen aufgeklappt); bei einer Suche alle Treffer
  const geladen = !!d;
  useEffect(() => {
    if (!geladen) return;
    for (const g of gruppen) if (gruppen.some((k) => k.parent_id === g.id)) tabelle.current?.toggleRowExpanded?.(zeilenId(g), true);
  }, [geladen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (such) tabelle.current?.toggleAllRowsExpanded?.(true); }, [such, baum]);
  // Knoten „Direkt zugeordnet“ sind immer aufgeklappt
  useEffect(() => {
    const auf = (z: Zeile[]) => z.forEach((x) => { if (x.direkt) tabelle.current?.toggleRowExpanded?.(x.id, true); if (x.subRows) auf(x.subRows); });
    auf(baum);
  }, [baum]);

  // ---------------------------------------------------------------- Ziehen und Ablegen
  // Gruppe auf Gruppe = unterordnen (auf das Feld über dem Baum = oberste Ebene), Mitglied auf Gruppe = verschieben
  const gezogen = useRef<Gezogen | null>(null);
  const darfAuf = (ziel: Gruppe | null) => {
    const z = gezogen.current;
    if (!z) return false;
    if (z.art === 'M') return !!ziel && ziel.id !== z.von;
    const g = gruppen.find((x) => x.id === z.id);
    if (!g || g.parent_id === (ziel?.id ?? null)) return false;
    return !ziel || !mitUntergruppen(gruppen, z.id).has(ziel.id);
  };
  const ziehStart = (e: DragEvent<HTMLElement>, was: Gezogen, text: string) => {
    gezogen.current = was;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', text);
  };
  const ablage = (ziel: Gruppe | null) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => { if (darfAuf(ziel)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; e.currentTarget.classList.add(ZIEL); } },
    onDragLeave: (e: DragEvent<HTMLElement>) => e.currentTarget.classList.remove(ZIEL),
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.currentTarget.classList.remove(ZIEL);
      const z = gezogen.current;
      gezogen.current = null;
      if (!z) return;
      if (z.art === 'M') {
        if (ziel) lauf(() => api.post(`${GR}/${ziel.id}/mitglieder/verschieben`, { adrnr: z.adrnr, von: z.von }));
      } else {
        const g = gruppen.find((x) => x.id === z.id);
        if (g) lauf(() => api.post(GR, { id: g.id, name: g.name, beschreibung: g.beschreibung, aktiv: g.aktiv, parent_id: ziel?.id ?? null }));
      }
      if (ziel) tabelle.current?.toggleRowExpanded?.(zeilenId(ziel), true);
    },
  });
  const ziehbar = pflege && !busy;

  const personen = useMemo(() => new Set(gruppen.flatMap((g) => g.mitglieder.map((m) => m.adrnr))).size, [gruppen]);

  const columns: AnalyticalTableColumnDefinition[] = useMemo(() => [
    {
      Header: 'Gruppe / Mitglied', accessor: 'text', minWidth: 300,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (z.direkt) {
          return (
            <div className="portal-gr__zelle" {...(pflege ? ablage(z.g) : {})}>
              <Icon name="employee" />
              <Text className="portal-muted">{z.text}</Text>
            </div>
          );
        }
        if (z.m) {
          const m = z.m;
          return (
            <div className="portal-gr__zelle" draggable={ziehbar && !z.g.gesperrt} onDragStart={(e) => ziehStart(e, { art: 'M', adrnr: m.adrnr, von: z.g.id }, m.name)} onDragEnd={() => { gezogen.current = null; }}>
              <Icon name="employee" />
              {zumMitglied ? <Link onClick={() => navigate(`/tco/mitglieder?adrnr=${encodeURIComponent(m.adrnr)}`)}>{m.name}</Link> : <Text>{m.name}</Text>}
              {m.mitglnrn && <span className="portal-muted portal-small">Nr. {m.mitglnrn}</span>}
              {m.ausgetreten && <ObjectStatus state="Negative">ausgetreten</ObjectStatus>}
            </div>
          );
        }
        return (
          <div className="portal-gr__zelle" draggable={ziehbar && !z.g.gesperrt} onDragStart={(e) => ziehStart(e, { art: 'G', id: z.g.id }, z.g.name)} onDragEnd={() => { gezogen.current = null; }}
               {...(pflege && !z.g.gesperrt ? ablage(z.g) : {})}>
            <Icon name={z.g.ebene === 0 ? 'folder' : 'group'} />
            <Text><b>{z.g.name}</b></Text>
            {z.g.beschreibung && <span className="portal-muted portal-small">{z.g.beschreibung}</span>}
            {z.g.regel && <ObjectStatus state="Information" title={`Regelwerk: Mitglieder werden automatisch abgeleitet – ${z.g.regel}`}>{z.g.regel}</ObjectStatus>}
            {z.g.nur_rollen.length > 0 && (
              <ObjectStatus state="Indication05" icon={<Icon name="locked" />} title="Selbsteintrag in „Meine Mitgliedschaft“ nur für diese Berechtigungsgruppen (auch in den Untergruppen)">
                nur {z.g.nur_rollen.map((r) => rollenName.get(r) ?? r).join(', ')}
              </ObjectStatus>
            )}
            {z.g.zuordnen_rollen.length > 0 && (
              <ObjectStatus state="Indication01" icon={<Icon name="locked" />} title="Geschützte Gruppe: Zuordnen, Austragen und Ändern nur durch Benutzer dieser Berechtigungsgruppen (auch in den Untergruppen)">
                Zuordnung nur durch {z.g.zuordnen_rollen.map((r) => rollenName.get(r) ?? r).join(' oder ')}
              </ObjectStatus>
            )}
            {z.g.portal_rollen.length > 0 && (
              <ObjectStatus state="Positive" icon={<Icon name="key" />} title="Portalrollen: Mitglieder dieser Gruppe und ihrer Untergruppen bekommen diese Rollen automatisch und verlieren sie beim Verlassen">
                gibt {z.g.portal_rollen.map((r) => rollenName.get(r) ?? r).join(', ')}
              </ObjectStatus>
            )}
            {!z.g.aktiv && <ObjectStatus state="Critical">inaktiv</ObjectStatus>}
          </div>
        );
      },
    },
    {
      Header: 'Rolle', id: 'rolle', width: 200,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (!z.m) return '';
        const m = z.m;
        if (!pflege || z.g.gesperrt) return <Text>{m.rolle ?? ''}</Text>;
        return (
          <RolleAuswahl wert={m.rolle} werte={rollenwerte} disabled={busy} label={`Rolle von ${m.name}`}
                        onWahl={(v) => lauf(() => api.post(`${GR}/${z.g.id}/mitglieder`, { adrnrs: [m.adrnr], rolle: v }))} />
        );
      },
    },
    {
      Header: 'Mitglieder', id: 'anzahl', width: 170, hAlign: 'End',
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (z.m) return '';
        if (z.direkt) return <Text className="portal-muted">{z.subRows?.length ?? 0}</Text>;
        const direkt = z.g.mitglieder.length;
        // maßgeblich ist die Gesamtzahl: Mitglieder der Untergruppen gehören zwingend zur Gruppe
        return <Text>{z.g.gesamt === direkt ? direkt : `${z.g.gesamt} · davon direkt ${direkt}`}</Text>;
      },
    },
    ...(pflege ? [{
      Header: '', id: 'aktionen', width: 250, hAlign: 'End' as const,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (z.direkt) return '';
        // geschützte Gruppe (z. B. „Vorstand“), dem Benutzer fehlt die Berechtigungsgruppe: keine Aktionen
        if (z.g.gesperrt) return z.m ? '' : <Icon name="locked" className="portal-muted" accessibleName="geschützt" showTooltip />;
        if (z.m) {
          const m = z.m;
          return <Button icon="decline" design="Transparent" tooltip={`${m.name} aus „${z.g.name}“ entfernen`} disabled={busy}
                         onClick={() => lauf(() => api.post(`${GR}/${z.g.id}/mitglieder`, { adrnrs: [m.adrnr], entfernen: true }))} />;
        }
        return (
          <FlexBox justifyContent="End">
            {mitRegelwerk && <>
              <Button icon="synchronize" design="Transparent" tooltip={`Neu berechnen: Regelwerk auf „${z.g.name}“ und die Untergruppen anwenden`} disabled={busy} onClick={() => setBerechnen(z.g)} />
              <Button icon="activities" design="Transparent" tooltip="Regelwerk der Gruppe (Mitglieder automatisch ableiten)" disabled={busy} onClick={() => setRegelwerk(z.g)} />
            </>}
            <Button icon="add-employee" design="Transparent" tooltip="Mitglieder aufnehmen" disabled={busy} onClick={() => setAufnehmen(z.g)} />
            <Button icon="add-folder" design="Transparent" tooltip="Untergruppe anlegen" disabled={busy}
                    onClick={() => setForm({ id: null, parent_id: z.g.id, name: '', beschreibung: '', aktiv: true, position: '', nur_rollen: [] })} />
            <Button icon="edit" design="Transparent" tooltip="Gruppe ändern oder verschieben" disabled={busy}
                    onClick={() => setForm({ id: z.g.id, parent_id: z.g.parent_id, name: z.g.name, beschreibung: z.g.beschreibung ?? '', aktiv: z.g.aktiv, position: z.g.position == null ? '' : String(z.g.position), nur_rollen: z.g.nur_rollen ?? [] })} />
            <Button icon="delete" design="Transparent" tooltip="Gruppe löschen" disabled={busy} onClick={() => setWeg(z.g)} />
          </FlexBox>
        );
      },
    }] : []),
  ], [pflege, mitRegelwerk, busy, zumMitglied, gruppen, rollenName, rollenwerte]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabellenOptionen = useMemo(() => ({ autoResetExpanded: false, getRowId: (r: Zeile) => r.id }), []);

  const anzahlText = d ? `${gruppen.length} Gruppe${gruppen.length === 1 ? '' : 'n'} · ${personen} zugeordnete${personen === 1 ? 's Mitglied' : ' Mitglieder'}` : '';
  const aktionen = pflege ? <>
    {mitRegelwerk && <>
      <Button icon="activities" tooltip="Regeln, nach denen Mitglieder ihren Gruppen zugeordnet werden (z. B. nach Alter)" onClick={() => setRegelwerk(true)}>Regelwerk</Button>
      <Button icon="synchronize" tooltip="Regelwerk auf den gesamten Baum anwenden: Gruppenzuordnung aller Mitglieder nach Alter und Geschlecht neu berechnen" disabled={busy} onClick={() => setBerechnen('ALLE')}>Neu berechnen</Button>
    </>}
    {mitRegelwerk && <Button icon="list" tooltip="Werte für die Rolle in der Gruppe (Auswahlliste), z. B. Mannschaftsführer, Kassenwart" onClick={() => setRollenDlg(true)}>Rollen pflegen</Button>}
    <Button icon="add" design="Emphasized" onClick={() => setForm({ id: null, parent_id: null, name: '', beschreibung: '', aktiv: true, position: '', nur_rollen: [] })}>Neue Gruppe</Button>
  </> : undefined;

  const inhalt = <>
      {eingebettet && (
        <div className="portal-row portal-gr__kopf">
          <span className="portal-muted">{anzahlText}{d && ' · dieselben Gruppen wie unter Mitglieder → Mitgliedergruppen'}</span>
          <div style={{ flex: 1 }} />
          {aktionen}
        </div>
      )}
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {!d ? (!error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <div className="portal-section">
          <div className="portal-row" style={{ marginBottom: '0.5rem' }}>
            <Input value={suche} placeholder="Gruppe, Mitglied oder Rolle suchen" showClearIcon style={{ width: 'min(22rem, 100%)' }} onInput={(e) => setSuche(e.target.value)} />
            <CheckBox text="Mitglieder anzeigen" checked={mitZeigen} onChange={(e) => setMitZeigen(e.target.checked)} />
            <div style={{ flex: 1 }} />
            <Button icon="expand-all" design="Transparent" tooltip="Alles aufklappen" onClick={() => tabelle.current?.toggleAllRowsExpanded?.(true)} />
            <Button icon="collapse-all" design="Transparent" tooltip="Alles zuklappen" onClick={() => tabelle.current?.toggleAllRowsExpanded?.(false)} />
          </div>
          {pflege && gruppen.length > 0 && (
            <div className="portal-gr__oben" {...ablage(null)}>
              Ziehen und Ablegen: Gruppe auf eine andere Gruppe ziehen = unterordnen, auf dieses Feld = oberste Ebene. Mitglied auf eine Gruppe ziehen = dorthin verschieben.
            </div>
          )}
          {!gruppen.length ? (
            <Empty>
              Noch keine Gruppen. Lege zuerst die Kategorien an – z. B. „Spielbetrieb“ mit den Untergruppen „Mannschaftsspieler“ und
              „Ohne Teilnahme am Spielbetrieb“ oder „Reine Hallennutzer“ – und ordne dann die Mitglieder zu.
            </Empty>
          ) : (
            <AnalyticalTable minRows={1} columns={aktionenVorn(columns)} data={baum} isTreeTable tableInstance={tabelle as never} reactTableOptions={tabellenOptionen}
                             visibleRows={Math.max(anzahlZeilen(baum), 1)} noDataText="Keine Gruppe und kein Mitglied zu dieser Suche" />
          )}
        </div>
      )}

      {rollenDlg && <RollenPflegen onClose={() => setRollenDlg(false)} onDone={rollenNeu} />}
      {regelwerk && <RegelwerkDialog gruppen={gruppen} gruppe={regelwerk === true ? null : regelwerk} onClose={(geaendert) => { setRegelwerk(null); if (geaendert) lauf(async () => undefined); }} />}
      {berechnen && <BerechnenDialog gruppe={berechnen === 'ALLE' ? null : berechnen} onClose={() => { setBerechnen(null); lauf(async () => undefined); }} />}
      {form && <GruppeDialog form={form} gruppen={gruppen} rollen={d?.rollen ?? []} portalRollen={d?.portalRollen ?? []} zuordnenAendern={!!d?.zuordnenAendern} onClose={(text) => { setForm(null); if (text) lauf(async () => ({ text })); }} />}
      {aufnehmen && <AufnehmenDialog gruppe={aufnehmen} gruppen={gruppen} onClose={(text) => { setAufnehmen(null); if (text) lauf(async () => ({ text })); }} />}
      <ConfirmDialog open={!!weg} title="Gruppe löschen" danger confirmText="Löschen"
                     text={weg ? `Gruppe „${weg.pfad}“ löschen?${weg.mitglieder.length ? ` Die Zuordnung von ${weg.mitglieder.length} Mitglied${weg.mitglieder.length === 1 ? '' : 'ern'} entfällt.` : ''}` : ''}
                     onCancel={() => setWeg(null)}
                     onConfirm={() => { const g = weg!; setWeg(null); lauf(() => api.del<{ text: string }>(`${GR}/${g.id}`)); }} />
  </>;

  if (eingebettet) return <div className="portal-gr--eingebettet">{inhalt}</div>;
  return <AppPage varianten={{ repid: 'tco.gruppen', ansicht: { suche, mitZeigen }, onAnwenden: (a) => { setSuche(feld(a, 'suche', suche)); setMitZeigen(feld(a, 'mitZeigen', mitZeigen)); } }} title="Mitgliedergruppen" subtitle={anzahlText} actions={aktionen}>{inhalt}</AppPage>;
}

// ---------------------------------------------------------------- Gruppe anlegen / ändern / verschieben
function GruppeDialog({ form, gruppen, rollen, portalRollen, zuordnenAendern, onClose }: { form: Form; gruppen: Gruppe[]; rollen: { id: string; name: string }[]; portalRollen: { id: string; name: string }[]; zuordnenAendern: boolean; onClose: (text?: string) => void }) {
  const [f, setF] = useState(form);
  // „Zuordnung nur durch“: einstellbar für Administratoren – und für alle, die die Beschränkung einer geschützten Gruppe erfüllen
  const bisher = gruppen.find((g) => g.id === form.id)?.zuordnen_rollen ?? [];
  const [zuordnen, setZuordnen] = useState<string[]>(bisher);
  const [portal, setPortal] = useState<string[]>(gruppen.find((g) => g.id === form.id)?.portal_rollen ?? []);
  const zuordnenEdit = zuordnenAendern || bisher.length > 0;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ziel beim Verschieben: nicht die Gruppe selbst und keine ihrer Untergruppen
  const gesperrt = f.id ? mitUntergruppen(gruppen, f.id) : new Set<number>();
  const ziele = gruppen.filter((g) => !gesperrt.has(g.id));
  const positionFehler = f.position.trim() !== '' && !/^\d{1,4}$/.test(f.position.trim());
  async function sichern() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ text: string }>(GR, {
        id: f.id, parent_id: f.parent_id, name: f.name, beschreibung: f.beschreibung, aktiv: f.aktiv, position: f.position.trim() === '' ? null : Number(f.position.trim()), nur_rollen: f.nur_rollen,
        ...(zuordnenEdit ? { zuordnen_rollen: zuordnen } : {}), ...(zuordnenAendern ? { portal_rollen: portal } : {}),
      });
      onClose(r.text);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dlg titel={f.id ? 'Gruppe ändern' : f.parent_id ? 'Untergruppe anlegen' : 'Gruppe anlegen'} onClose={() => onClose()} breite="min(560px, 95vw)"
         fuss={<Button design="Emphasized" disabled={busy || !f.name.trim() || positionFehler} onClick={sichern}>Sichern</Button>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <FormGrid columns={1}>
        <TextField label="Name" required value={f.name} placeholder="z. B. Mannschaftsspieler, Herren 40, Reine Hallennutzer" onChange={(name) => setF({ ...f, name })} />
        <FieldBox label="Übergeordnete Gruppe">
          <Select style={{ width: '100%' }} onChange={(e) => setF({ ...f, parent_id: Number((e.detail.selectedOption as HTMLElement).dataset.g) || null })}>
            <Option data-g="" selected={f.parent_id == null}>– oberste Ebene –</Option>
            {ziele.map((g) => <Option key={g.id} data-g={g.id} selected={g.id === f.parent_id}>{g.pfad}</Option>)}
          </Select>
        </FieldBox>
        <FieldBox label="Position in der Ebene">
          <Input value={f.position} placeholder="z. B. 10 – leer = nach Name hinter den übrigen" valueState={positionFehler ? 'Negative' : 'None'} style={{ width: '100%' }}
                 onInput={(e) => setF({ ...f, position: e.target.value })} />
        </FieldBox>
        <FieldBox label="Beschreibung">
          <TextArea rows={3} maxlength={500} value={f.beschreibung} onInput={(e) => setF({ ...f, beschreibung: e.target.value })} />
        </FieldBox>
        <FieldBox label="Selbsteintrag nur für Berechtigungsgruppen">
          <MultiComboBox style={{ width: '100%' }} placeholder="alle Mitglieder"
                         onSelectionChange={(e) => setF({ ...f, nur_rollen: e.detail.items.map((i) => (i as HTMLElement).dataset.key!) })}>
            {rollen.map((r) => <MultiComboBoxItem key={r.id} data-key={r.id} text={r.name} selected={f.nur_rollen.includes(r.id)} />)}
          </MultiComboBox>
          <span className="portal-muted portal-small">In „Meine Mitgliedschaft“ können sich nur Benutzer mit einer dieser Berechtigungsgruppen eintragen – auch in die Untergruppen. Leer = alle Mitglieder. Die Pflege hier bleibt unberührt.</span>
        </FieldBox>
        {zuordnenEdit && (
          <FieldBox label="Zuordnung nur durch Berechtigungsgruppen">
            <MultiComboBox style={{ width: '100%' }} placeholder="keine Beschränkung"
                           onSelectionChange={(e) => setZuordnen(e.detail.items.map((i) => (i as HTMLElement).dataset.key!))}>
              {rollen.map((r) => <MultiComboBoxItem key={r.id} data-key={r.id} text={r.name} selected={zuordnen.includes(r.id)} />)}
            </MultiComboBox>
            <span className="portal-muted portal-small">Geschützte Gruppe (z. B. „Vorstand“ nur durch Kassenwart oder Präsident): Nur Benutzer mit einer dieser Berechtigungsgruppen können Personen zuordnen, austragen oder die Gruppe ändern – in jeder App und auch in den Untergruppen. Für alle anderen ist die Gruppe gesperrt, auch in „Meine Mitgliedschaft“. Leer = keine Beschränkung.</span>
          </FieldBox>
        )}
        {zuordnenAendern && (
          <FieldBox label="Portalrollen der Mitglieder">
            <MultiComboBox style={{ width: '100%' }} placeholder="keine"
                           onSelectionChange={(e) => setPortal(e.detail.items.map((i) => (i as HTMLElement).dataset.key!))}>
              {portalRollen.map((r) => <MultiComboBoxItem key={r.id} data-key={r.id} text={r.name} selected={portal.includes(r.id)} />)}
            </MultiComboBox>
            <span className="portal-muted portal-small">Wer in der Gruppe oder einer Untergruppe ist, bekommt diese Rollen automatisch und verliert sie beim Verlassen. Sie kommen zu Mitglied, Hallennutzer und den Rollen eines Amts dazu. Nur bei geschützten Gruppen.</span>
          </FieldBox>
        )}
        {f.id && <CheckBox text="Aktiv (inaktive Gruppen stehen im Kalender nicht mehr zur Auswahl)" checked={f.aktiv} onChange={(e) => setF({ ...f, aktiv: e.target.checked })} />}
      </FormGrid>
    </Dlg>
  );
}

// ---------------------------------------------------------------- Mitglieder aufnehmen (Mehrfachauswahl)
const MAX_TREFFER = 150;
/** leer oder keine Zahl = Grenze nicht gesetzt */
const zahl = (s: string) => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s));

function AufnehmenDialog({ gruppe, gruppen, onClose }: { gruppe: Gruppe; gruppen: Gruppe[]; onClose: (text?: string) => void }) {
  const [alle, setAlle] = useState<AufnahmeMitglied[] | null>(null);
  const [suche, setSuche] = useState('');
  // Filter: Geschlecht, Alter (volle Jahre, heute) und Jahrgang – z. B. männlich und ab 40 Jahre für „Herren 40“
  const [geschlecht, setGeschlecht] = useState<'' | 'M' | 'W' | '-'>('');
  const [grenzen, setGrenzen] = useState({ alterVon: '', alterBis: '', jgVon: '', jgBis: '' });
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<AufnahmeMitglied[]>(`${GR}/mitglieder`).then(setAlle).catch((e) => setError(e.message)); }, []);
  // Nicht zur Auswahl: wer schon in der Gruppe ist – direkt oder über eine Untergruppe (wird nicht noch einmal aufgenommen)
  const zweig = mitUntergruppen(gruppen, gruppe.id);
  const schon = new Set(gruppen.filter((g) => zweig.has(g.id)).flatMap((g) => g.mitglieder.map((m) => m.adrnr)));
  const ueberUnter = schon.size - gruppe.mitglieder.length;
  const such = suche.trim().toLowerCase();
  const alterVon = zahl(grenzen.alterVon), alterBis = zahl(grenzen.alterBis), jgVon = zahl(grenzen.jgVon), jgBis = zahl(grenzen.jgBis);
  const gefiltert = !!geschlecht || alterVon != null || alterBis != null || jgVon != null || jgBis != null;
  // Mitglieder ohne Geburtsdatum fallen bei einem Alters- oder Jahrgangsfilter heraus
  const zwischen = (wert: number | null, von: number | null, bis: number | null) =>
    (von == null && bis == null) || (wert != null && (von == null || wert >= von) && (bis == null || wert <= bis));
  const treffer = (alle ?? []).filter((m) => !schon.has(m.adrnr)
    && (!such || m.name.toLowerCase().includes(such))
    && (!geschlecht || (geschlecht === '-' ? !m.geschlecht : m.geschlecht === geschlecht))
    && zwischen(m.alter, alterVon, alterBis) && zwischen(m.jahrgang, jgVon, jgBis));
  const alleGewaehlt = treffer.length > 0 && treffer.every((m) => wahl.has(m.adrnr));
  function alleWaehlen() {
    const s = new Set(wahl);
    for (const m of treffer) if (alleGewaehlt) s.delete(m.adrnr); else s.add(m.adrnr);
    setWahl(s);
  }
  async function sichern() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ text: string }>(`${GR}/${gruppe.id}/mitglieder`, { adrnrs: [...wahl] });
      onClose(r.text);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const grenze = (k: keyof typeof grenzen, placeholder: string) => (
    <Input type="Number" value={grenzen[k]} placeholder={placeholder} accessibleName={placeholder} style={{ width: '6.5rem', minWidth: '6.5rem' }} data-kein-autofill
           onInput={(e) => setGrenzen({ ...grenzen, [k]: e.target.value })} />
  );
  return (
    <Dlg titel={`Mitglieder aufnehmen – ${gruppe.pfad}`} onClose={() => onClose()} breite="min(560px, 95vw)"
         fuss={<Button design="Emphasized" disabled={busy || !wahl.size} onClick={sichern}>{wahl.size ? `${wahl.size} aufnehmen` : 'Aufnehmen'}</Button>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {ueberUnter > 0 && (
        <MessageStrip hideCloseButton design="Information" style={{ marginBottom: '0.75rem' }}>
          {ueberUnter === 1 ? '1 Mitglied gehört' : `${ueberUnter} Mitglieder gehören`} bereits über Untergruppen zu „{gruppe.name}“ und {ueberUnter === 1 ? 'steht' : 'stehen'} deshalb nicht zur Auswahl.
        </MessageStrip>
      )}
      <Input value={suche} placeholder="Name suchen" showClearIcon style={{ width: '100%' }} onInput={(e) => setSuche(e.target.value)} />
      <FlexBox wrap="Wrap" alignItems="Center" style={{ gap: '0.5rem', marginTop: '0.5rem' }}>
        <Select accessibleName="Geschlecht" style={{ width: '10rem' }} onChange={(e) => setGeschlecht(((e.detail.selectedOption as HTMLElement).dataset.g ?? '') as typeof geschlecht)}>
          <Option data-g="" selected={geschlecht === ''}>Geschlecht: alle</Option>
          <Option data-g="M" selected={geschlecht === 'M'}>männlich</Option>
          <Option data-g="W" selected={geschlecht === 'W'}>weiblich</Option>
          <Option data-g="-" selected={geschlecht === '-'}>ohne Angabe</Option>
        </Select>
        {grenze('alterVon', 'Alter ab')}
        {grenze('alterBis', 'Alter bis')}
        {grenze('jgVon', 'Jahrgang ab')}
        {grenze('jgBis', 'Jahrgang bis')}
      </FlexBox>
      {!alle ? <BusyIndicator active style={{ display: 'block', padding: '1.5rem 0' }} /> : (
        <>
          <FlexBox justifyContent="SpaceBetween" alignItems="Center" style={{ marginTop: '0.5rem' }}>
            <span className="portal-muted portal-small">{treffer.length} Treffer</span>
            {treffer.length > 0 && <Link onClick={alleWaehlen}>{alleGewaehlt ? 'Auswahl der Treffer aufheben' : `Alle ${treffer.length} Treffer auswählen`}</Link>}
          </FlexBox>
          <div style={{ display: 'flex', flexDirection: 'column', maxHeight: '50vh', overflowY: 'auto' }}>
            {treffer.slice(0, MAX_TREFFER).map((m) => (
              <CheckBox key={m.adrnr} text={m.jahrgang != null ? `${m.name} · Jg. ${m.jahrgang} (${m.alter} J.)` : m.name} checked={wahl.has(m.adrnr)} onChange={(e) => {
                const s = new Set(wahl);
                if (e.target.checked) s.add(m.adrnr); else s.delete(m.adrnr);
                setWahl(s);
              }} />
            ))}
            {!treffer.length && <Empty>{such || gefiltert ? 'Kein Mitglied zu dieser Suche.' : 'Alle Mitglieder sind bereits in dieser Gruppe.'}</Empty>}
            {treffer.length > MAX_TREFFER && <span className="portal-muted portal-small">{treffer.length - MAX_TREFFER} weitere – bitte die Suche eingrenzen.</span>}
          </div>
        </>
      )}
    </Dlg>
  );
}
