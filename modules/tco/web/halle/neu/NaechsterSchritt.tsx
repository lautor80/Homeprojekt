import type { ReactNode } from 'react';
import './neu.css';

/** Der nächste Schritt in Klartext, mit höchstens zwei Knöpfen; `ruhig` = nichts zu tun, nur Auskunft (Rechnungen verwalten, Onlinezahlungen) */
export function NaechsterSchritt({ titel, text, ruhig, children }: { titel: string; text: string; ruhig?: boolean; children?: ReactNode }) {
  return (
    <div className={`portal-rv__naechster${ruhig ? ' portal-rv__naechster--ruhig' : ''}`} role="group" aria-label="Nächster Schritt">
      <div><b>{ruhig ? titel : `Nächster Schritt: ${titel}`}</b><span className="portal-small portal-muted">{text}</span></div>
      {children && <div className="portal-rv__knoepfe">{children}</div>}
    </div>
  );
}
