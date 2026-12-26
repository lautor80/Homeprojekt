import type { ReactNode } from 'react';
import { Option, Select, Tab, TabContainer } from '@ui5/webcomponents-react';
import { useTeil } from './haus';

/** Mehrere Ansichten einer Seite: eigenständig als Reiter, in der Hausseite als Auswahl – dort gibt es schon Reiter (nie Reiter in Reitern) */
export function Ansichten({ liste, offen, onWahl }: { liste: { key: string; text: string; inhalt: ReactNode }[]; offen: string; onWahl: (key: string) => void }) {
  const imHaus = useTeil() !== null;
  const aktiv = liste.find((a) => a.key === offen) ?? liste[0];
  if (imHaus) return (
    <>
      <Select accessibleName="Ansicht" style={{ width: 'min(100%, 16rem)', marginBottom: '0.75rem' }} onChange={(e) => onWahl((e.detail.selectedOption as HTMLElement).dataset.key!)}>
        {liste.map((a) => <Option key={a.key} data-key={a.key} selected={a === aktiv}>{a.text}</Option>)}
      </Select>
      {aktiv?.inhalt}
    </>
  );
  return (
    <TabContainer onTabSelect={(e) => onWahl((e.detail.tab as HTMLElement).dataset.key ?? liste[0].key)}>
      {liste.map((a) => <Tab key={a.key} text={a.text} data-key={a.key} selected={a === aktiv}>{a.inhalt}</Tab>)}
    </TabContainer>
  );
}
