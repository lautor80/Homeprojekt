import { PaperlessSuche } from './PaperlessSuche';
import { dokumentUrl } from './api';

/**
 * Eingebettete Paperless-Suche im Linkdialog der Anlagen (AnlagenRahmen, „Paperless-Dokument verknüpfen“): Der gewählte
 * Treffer wird als Link auf die Portal-Adresse des Dokuments verknüpft – geöffnet wird er mit der Rechteprüfung der
 * Dokumentensuche (Suchbereiche), nicht über einen Zugang zu Paperless.
 */
export function LinkSuche({ waehlen }: { waehlen: (url: string, bezeichnung: string) => Promise<void> }) {
  return <PaperlessSuche kompakt autoFocus waehlen={(t) => waehlen(dokumentUrl(t.id), t.titel || `Paperless-Dokument ${t.id}`)} />;
}
