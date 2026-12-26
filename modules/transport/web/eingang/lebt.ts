import { useEffect, useRef } from 'react';

/**
 * Ist die Maske noch offen? Ablagen (Paperless, Ablageordner) laufen weiter, wenn man die E-Mail schon verlassen hat. Was danach kommt,
 * darf nur noch die Listen auffrischen – nicht schließen, nicht weiterspringen, keine Eingaben der nächsten E-Mail verwerfen.
 */
export function useLebt() {
  const lebt = useRef(true);
  useEffect(() => { lebt.current = true; return () => { lebt.current = false; }; }, []);
  return lebt;
}
