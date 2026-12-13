import { useSearchParams } from 'react-router-dom';
import { Icon, MessageStrip } from '@ui5/webcomponents-react';
import { AppPage } from '../components/AppPage';
import { kapitelEintraege, kapitelGruppen } from '../einstellungen';
import { Nachladen } from '../shell/SeitenRahmen';
import { enabledModules } from '../modules';
import { useCan, useSession } from '../session';

/**
 * Administration → Einstellungen (#232, E1): eine App für alle Einstellungen. Links die Kapitel je Anwendung (Portal,
 * TC Oberthal, Euroflex …), rechts das gewählte Kapitel. Das Kapitel steht in der Adresse (?kapitel=tco.verein), damit
 * die Fach-Apps direkt hineinspringen können.
 *
 * Fachkapitel (Issue 680): Kapitel mit gemeinsamer Gruppe (z. B. „Tennishalle“) stehen links als ein Eintrag; rechts wählt
 * man oben den Abschnitt. In der Adresse steht weiter der Abschnitt selbst – bestehende Absprünge bleiben gültig.
 */
export function EinstellungenPage() {
  const { me } = useSession();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const gruppen = kapitelGruppen(enabledModules(me.modules), can);
  const alle = gruppen.flatMap((g) => kapitelEintraege(g.kapitel).flatMap((e) => e.abschnitte.map((k) => ({ g, e, k, key: `${g.modul}.${k.id}` }))));
  const gewaehlt = alle.find((x) => x.key === params.get('kapitel')) ?? alle[0];
  if (!gewaehlt) {
    return <AppPage title="Einstellungen"><MessageStrip design="Information" hideCloseButton>Für keines der Kapitel liegt eine Berechtigung vor.</MessageStrip></AppPage>;
  }
  const Kapitel = gewaehlt.k.component;
  const eintrag = gewaehlt.e;
  return (
    <AppPage title="Einstellungen" subtitle={[gewaehlt.g.name, eintrag.gruppe ? eintrag.text : null, gewaehlt.k.text].filter(Boolean).join(' › ')}>
      <div className="portal-einst">
        <nav className="portal-einst__kapitel" aria-label="Kapitel der Einstellungen">
          {gruppen.map((g) => (
            <div key={g.modul} className="portal-einst__block">
              <div className="portal-einst__gruppe">{g.name}</div>
              {kapitelEintraege(g.kapitel).map((e) => {
                const aktiv = g.modul === gewaehlt.g.modul && e.gruppe === eintrag.gruppe && e.id === eintrag.id;
                return (
                  <button key={`${g.modul}.${e.gruppe ? 'g:' : ''}${e.id}`} type="button" className={`portal-einst__eintrag${aktiv ? ' portal-einst__eintrag--aktiv' : ''}`}
                          aria-current={aktiv ? 'page' : undefined} onClick={() => setParams({ kapitel: `${g.modul}.${e.abschnitte[0].id}` })}>
                    <Icon name={e.icon ?? 'action-settings'} />
                    <span>{e.text}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="portal-einst__inhalt">
          {eintrag.gruppe && (
            <div className="portal-einst__abschnitte" role="tablist" aria-label={`Abschnitte von ${eintrag.text}`}>
              {eintrag.abschnitte.map((k) => {
                const key = `${gewaehlt.g.modul}.${k.id}`;
                const aktiv = key === gewaehlt.key;
                return (
                  <button key={key} type="button" role="tab" aria-selected={aktiv} className={`portal-einst__abschnitt${aktiv ? ' portal-einst__abschnitt--aktiv' : ''}`}
                          onClick={() => setParams({ kapitel: key })}>
                    {k.text}
                  </button>
                );
              })}
            </div>
          )}
          {/* key: beim Wechsel des Kapitels neu aufbauen – jedes Kapitel lädt und sperrt für sich */}
          <Nachladen><Kapitel key={gewaehlt.key} /></Nachladen>
        </div>
      </div>
    </AppPage>
  );
}
