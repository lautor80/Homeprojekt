import { useEffect, useState } from 'react';
import { heute as isoHeute } from '@core/datum';
import {
  Button, MessageStrip, ObjectStatus, Text, Title, Toolbar, ToolbarSpacer,
} from '@ui5/webcomponents-react';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { TCO, dat } from '../util';
import { TrainingDialog } from './TrainingDialog';
import { trainingAus, type Einteilung, type Training, type TrainerWahl } from './training';
import { useRestHoehe, zeilenImRest } from '@core/components/restHoehe';

/**
 * Feste Platzbelegungen ohne Buchung: Jugendtraining, Schnuppertraining, Sperrzeiten (z. B. Platzpflege), Veranstaltungen.
 * Sie erscheinen im Kalender für alle mit Bezeichnung und blockieren Buchungen. Aus EP3 übernommene Events sind nur lesbar.
 */
const PA = `${TCO}/platz/admin`;
type Aktion = (fn: () => Promise<unknown>, nachher?: () => unknown) => Promise<boolean>;
type Art = 'TRAINING' | 'SCHNUPPER' | 'SPERRE' | 'VERANSTALTUNG';
interface Fest {
  id: number; bezeichnung: string; art: Art; plaetze: number[]; wochentage: string; datum_von: string; datum_bis: string;
  zeit_von: string; zeit_bis: string; hinweis: string | null; aktiv: boolean; quelle: string; ext_id: string | null;
  ferien_frei: boolean; entwurf: boolean; gruppe: string | null; training_id: number | null; trainer: Einteilung[];
}
const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const ARTEN: Record<Art, string> = { TRAINING: 'Training', SCHNUPPER: 'Schnuppertraining', SPERRE: 'Sperrzeit', VERANSTALTUNG: 'Veranstaltung' };
const wtText = (w: string) => (w === '1234567' ? 'täglich' : [...w].map((x) => WT[Number(x) - 1]).join(', '));

export function FesteBelegungen({ aktion, plaetze, neu }: {
  aktion: Aktion; plaetze: { id: number; name: string }[];
  /** zählt hoch, wenn über „Feste Zeit anlegen“ etwas gesichert wurde – dann neu laden */
  neu: number;
}) {
  const [liste, setListe] = useState<Fest[] | null>(null);
  const [form, setForm] = useState<Training | null>(null);
  const [trainer, setTrainer] = useState<TrainerWahl[]>([]);
  const [weg, setWeg] = useState<Fest | null>(null);
  const [alte, setAlte] = useState(false);
  const laden = () => api.get<{ liste: Fest[]; trainer: TrainerWahl[] }>(`${PA}/feste`).then((r) => { setListe(r.liste); setTrainer(r.trainer); });
  useEffect(() => { laden(); }, [neu]);
  const heute = isoHeute();
  const zeilen = (liste ?? []).filter((f) => alte || f.datum_bis >= heute);
  // Kopfzeile fixiert (#672): nur so viele Zeilen, wie bis zum Fensterrand passen – darunter steht noch der Hinweis
  const rest = useRestHoehe([zeilen.length], { unten: 110, min: 0 });
  const platzText = (ids: number[]) => (ids.length ? ids.map((i) => plaetze.find((p) => p.id === i)?.name ?? `#${i}`).join(', ') : 'alle Plätze');

  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Bezeichnung', accessor: 'bezeichnung', minWidth: 150 },
    { Header: 'Gruppe', accessor: 'gruppe', width: 110 },
    { Header: 'Art', accessor: 'art', width: 105, Cell: ({ value }: Cell) => ARTEN[value as Art] },
    { Header: 'Plätze', id: 'plaetze', minWidth: 100, Cell: ({ row }: Cell) => platzText(row.original.plaetze) },
    { Header: 'Zeitraum', id: 'zeitraum', width: 190, Cell: ({ row }: Cell) => (row.original.datum_von === row.original.datum_bis ? dat(row.original.datum_von) : `${dat(row.original.datum_von)} – ${dat(row.original.datum_bis)}`) },
    { Header: 'Tage', id: 'wt', width: 95, Cell: ({ row }: Cell) => wtText(row.original.wochentage) },
    { Header: 'Uhrzeit', id: 'zeit', width: 105, Cell: ({ row }: Cell) => `${row.original.zeit_von}–${row.original.zeit_bis}` },
    { Header: 'Trainer', id: 'trainer', minWidth: 125, Cell: ({ row }: Cell) => [...new Set((row.original.trainer as Einteilung[]).map((t) => trainer.find((x) => x.adrnr === t.adrnr)?.name ?? t.adrnr))].join(', ') },
    { Header: 'In den Ferien', id: 'ferien', width: 110, Cell: ({ row }: Cell) => (row.original.datum_von === row.original.datum_bis ? '' : row.original.ferien_frei ? <ObjectStatus state="Positive">Platz frei</ObjectStatus> : 'belegt') },
    { Header: 'Aktiv', accessor: 'aktiv', width: 80, Cell: ({ value, row }: Cell) => (value ? <ObjectStatus state="Positive">ja</ObjectStatus> : row.original.entwurf ? <ObjectStatus state="Information">Entwurf</ObjectStatus> : <ObjectStatus state="None">nein</ObjectStatus>) },
    {
      Header: '', id: 'aktion', width: 130,
      Cell: ({ row }: Cell) => (row.original.quelle === 'PORTAL' ? (
        <div className="portal-row" style={{ flexWrap: 'nowrap' }}>
          <Button design="Transparent" icon="edit" tooltip="Bearbeiten: Zeiträume, Trainer, Ferien" onClick={() => setForm(trainingAus(row.original as Fest, liste ?? []))} />
          <Button design="Transparent" icon="copy" tooltip="Kopieren" onClick={() => { const t = trainingAus(row.original as Fest, [row.original as Fest]); setForm({ ...t, ids: [], bezeichnung: `${t.bezeichnung} (Kopie)`, zeitraeume: t.zeitraeume.map((z) => ({ ...z, id: null })) }); }} />
          <Button design="Transparent" icon="delete" tooltip="Löschen" onClick={() => setWeg(row.original)} />
        </div>
      ) : <Text className="portal-muted portal-small">in EP3 pflegen</Text>),
    },
  ];
  return (
    <>
      <Toolbar design="Transparent">
        <Title level="H5">Feste Belegungen ({zeilen.length})</Title>
        <ToolbarSpacer />
        <Button design="Transparent" icon={alte ? 'filter' : 'history'} onClick={() => setAlte(!alte)}>{alte ? 'Nur aktuelle' : 'Auch vergangene'}</Button>
      </Toolbar>
      <div ref={rest.ref}>
        <ResponsiveTable columns={columns} data={zeilen} loading={!liste} minRows={1} visibleRows={zeilenImRest(zeilen.length, rest.hoehe, 44)} rowHeight={44}
                         noDataText="Keine festen Belegungen – lege z. B. die Jugendtrainingszeiten über „Feste Zeit anlegen“ an" />
      </div>
      <MessageStrip hideCloseButton style={{ marginTop: '0.5rem' }}>
        Feste Belegungen (Training, Sperrzeit, Veranstaltung) erscheinen im Buchungskalender für alle mit ihrer Bezeichnung und blockieren Buchungen (auch Serien und Abos). Trainings mit
        „Platz frei“ geben die Zeit an trainingsfreien Tagen laut Trainingsplan zum Buchen frei. Neues legst du über „Feste Zeit anlegen“ oben an; Serien und Abos stehen im Wochenplan und im Reiter Abos.
      </MessageStrip>
      {form && <TrainingDialog start={form} plaetze={plaetze} trainer={trainer} onClose={() => setForm(null)} onFertig={() => { setForm(null); laden(); }} />}
      <ConfirmDialog open={!!weg} danger title="Belegung löschen" confirmText="Löschen" text={`„${weg?.bezeichnung ?? ''}“ löschen? Die Zeiten werden wieder buchbar.`}
                     onCancel={() => setWeg(null)} onConfirm={() => { const f = weg!; setWeg(null); aktion(() => api.del(`${PA}/feste/${f.id}`), laden); }} />
    </>
  );
}
