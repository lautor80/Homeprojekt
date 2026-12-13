import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Input, MessageStrip } from '@ui5/webcomponents-react';
import { AppPage } from '../components/AppPage';
import { KapitelAnzeige } from '../components/Handbuch';
import { PdfDialog } from '../components/PdfDialog';
import { handbuchPdfUrl, handbuchPfad, kapitelImTeil, kapitelPasst } from '../handbuch';
import { useHilfe } from '../hilfeKontext';
import '../components/hilfe.css';

/**
 * Anwenderhandbuch (/hilfe/handbuch, /hilfe/handbuch/<kapitel>, für jeden Angemeldeten): links das Inhaltsverzeichnis mit den
 * Teilen und Kapiteln, die der Benutzer sehen darf, rechts das Kapitel; auf dem Handy eins von beiden. „Als PDF“ druckt genau
 * diese Kapitel. Regeln in ../handbuch.ts, Daten aus ../hilfeKontext.tsx. Beschreibung: docs/portal/anwenderhandbuch.md
 */
export function HandbuchPage() {
  const hilfe = useHilfe();
  const navigate = useNavigate();
  const { id } = useParams();
  const [suche, setSuche] = useState('');
  const [pdf, setPdf] = useState(false);
  const h = hilfe?.handbuch;
  if (!hilfe) return null;
  if (!h) {
    return (
      <AppPage title="Anwenderhandbuch" subtitle="Schritt für Schritt durch das Portal">
        <MessageStrip hideCloseButton>Zu deinen Apps gibt es noch keine Kapitel im Handbuch.</MessageStrip>
      </AppPage>
    );
  }
  const klein = suche.trim().toLowerCase();
  const aktiv = h.kapitel.find((k) => k.id === id) ?? null;
  const gehe = (kid?: string) => navigate(handbuchPfad(kid));
  const teile = h.teile.map((t) => ({ t, kapitel: kapitelImTeil(h, t).filter((k) => kapitelPasst(k, klein)) })).filter((x) => x.kapitel.length);
  return (
    <AppPage title="Anwenderhandbuch" subtitle="Schritt für Schritt durch das Portal – die Kapitel zu deinen Apps"
             actions={<>
               <Input placeholder="Im Handbuch suchen" accessibleName="Im Handbuch suchen" value={suche} showClearIcon onInput={(e) => setSuche(e.target.value)} style={{ width: '14rem' }} />
               <Button icon="pdf-attachment" design="Emphasized" onClick={() => setPdf(true)}>Als PDF</Button>
             </>}>
      <div className={`portal-hb ${aktiv ? 'portal-hb--kapitel' : 'portal-hb--liste'}`}>
        <nav className="portal-hb__inhalt" aria-label="Inhalt des Handbuchs">
          {!teile.length && <p className="portal-muted" style={{ margin: '0.5rem 1rem' }}>Kein Kapitel passt zur Suche.</p>}
          {teile.map(({ t, kapitel }) => (
            <div key={`${t.modul}-${t.nr}`}>
              <div className="portal-hb__teil">Teil {t.nr} · {t.titel}</div>
              {kapitel.map((k) => (
                <button key={k.id} type="button" className="portal-hb__eintrag" aria-current={k.id === aktiv?.id ? 'page' : undefined} onClick={() => gehe(k.id)}>{k.titel}</button>
              ))}
            </div>
          ))}
        </nav>
        <div className="portal-hb__seite">
          {aktiv ? (
            <>
              <Button className="portal-hb__zurueck" icon="nav-back" design="Transparent" onClick={() => gehe()}>Inhalt</Button>
              <KapitelAnzeige id={aktiv.id} onKapitel={gehe} onPfad={(p) => navigate(p)} />
            </>
          ) : (
            <div className="portal-hb__kapitel">
              <h2>{h.titel}</h2>
              <p>Das Handbuch erklärt Schritt für Schritt, wie du das Portal bedienst. Du siehst die Kapitel zu den Apps, die du nutzen kannst. In jeder App öffnet der Knopf „Hilfe“ das passende Kapitel.</p>
              {h.teile.map((t) => <p key={`${t.modul}-${t.nr}`}><strong>Teil {t.nr} · {t.titel}:</strong> {t.text}</p>)}
            </div>
          )}
        </div>
      </div>
      {pdf && <PdfDialog url={handbuchPdfUrl(h.kapitel)} title="Anwenderhandbuch" filename="Anwenderhandbuch.pdf" onClose={() => setPdf(false)} />}
    </AppPage>
  );
}
