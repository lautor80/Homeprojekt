import { useState } from 'react';
import { feld } from '../components/Varianten';
import { Button, DatePicker, Input, MessageStrip, Option, Select } from '@ui5/webcomponents-react';
import { api, qs } from '../api';
import { AppPage } from '../components/AppPage';
import { useLoad } from '../components/useLoad';
import { FieldBox } from '../components/FormFields';
import { changeColumns, flattenDocs, type ChangeDoc } from '../components/ChangeHistory';
import { heute } from '@core/datum';
import { PortalTabelle } from '../components/ResponsiveTable';

interface ObjType { type: string; text: string; modul: string; modulName: string }

const today = () => heute();
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);

/** Freie Auswertung aller Änderungsbelege (z. B. für Kassenprüfer). */
export function AuditPage() {
  const types = useLoad(() => api.get<ObjType[]>('/api/audit/object-types'));
  const [f, setF] = useState({ modul: '', objectType: '', objectKey: '', username: '', from: daysAgo(30), to: today() });
  const [query, setQuery] = useState(f);
  const docs = useLoad(() => api.get<ChangeDoc[]>('/api/audit' + qs(query)), [query]);

  // Der Server liefert nur Objekte der Anwendungen, für die der Benutzer berechtigt ist – daraus ergibt sich die Auswahl
  const alle = types.data ?? [];
  const anwendungen = [...new Map(alle.map((t) => [t.modul, t.modulName])).entries()];
  const mehrere = anwendungen.length > 1;
  const auswahl = alle.filter((t) => !f.modul || t.modul === f.modul);

  const filter = (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '0.75rem', alignItems: 'end', padding: '0.5rem 0' }}>
      {mehrere && (
        <FieldBox label="Anwendung">
          <Select onChange={(e) => setF({ ...f, modul: e.detail.selectedOption.dataset.modul ?? '', objectType: '' })}>
            <Option data-modul="" selected={!f.modul}>(alle)</Option>
            {anwendungen.map(([id, name]) => (
              <Option key={id} data-modul={id} selected={f.modul === id}>{name}</Option>
            ))}
          </Select>
        </FieldBox>
      )}
      <FieldBox label="Objekt">
        <Select onChange={(e) => setF({ ...f, objectType: e.detail.selectedOption.dataset.type ?? '', modul: e.detail.selectedOption.dataset.modul ?? f.modul })}>
          <Option data-type="" selected={!f.objectType}>(alle)</Option>
          {auswahl.map((t) => (
            // gleiche Typnamen gibt es in zwei Anwendungen (z. B. Zähler) – deshalb Anwendung im Schlüssel und im Text
            <Option key={`${t.modul}.${t.type}`} data-type={t.type} data-modul={t.modul} selected={f.objectType === t.type && (!f.modul || f.modul === t.modul)}>
              {mehrere && !f.modul ? `${t.text} (${t.modulName})` : t.text}
            </Option>
          ))}
        </Select>
      </FieldBox>
      <FieldBox label="Schlüssel"><Input value={f.objectKey} onInput={(e) => setF({ ...f, objectKey: e.target.value })} /></FieldBox>
      <FieldBox label="Benutzer"><Input value={f.username} onInput={(e) => setF({ ...f, username: e.target.value })} /></FieldBox>
      <FieldBox label="Von"><DatePicker formatPattern="yyyy-MM-dd" value={f.from} onChange={(e) => setF({ ...f, from: e.detail.value })} /></FieldBox>
      <FieldBox label="Bis"><DatePicker formatPattern="yyyy-MM-dd" value={f.to} onChange={(e) => setF({ ...f, to: e.detail.value })} /></FieldBox>
      <Button design="Emphasized" icon="search" onClick={() => setQuery({ ...f })}>Suchen</Button>
    </div>
  );

  return (
    <AppPage varianten={{ repid: 'core.audit', ansicht: { f, query }, onAnwenden: (a) => { setF(feld(a, 'f', f)); setQuery(feld(a, 'query', query)); } }} title="Änderungsbelege" subtitle="Wer hat was wann geändert – nur Anwendungen, für die Sie berechtigt sind (max. 500 Belege je Suche)" header={filter}>
      {docs.error && <MessageStrip design="Negative">{docs.error}</MessageStrip>}
      <PortalTabelle
        columns={changeColumns(true)}
        data={docs.data ? flattenDocs(docs.data) : []}
        loading={docs.loading}
        filterable
        sortable
        groupable
        scaleWidthMode="Smart"
        visibleRowCountMode="Auto"
        style={{ height: 'calc(100vh - 330px)', minHeight: 300 }}
        noDataText="Keine Änderungsbelege im Zeitraum"
      />
    </AppPage>
  );
}
