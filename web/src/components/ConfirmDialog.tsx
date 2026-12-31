import { useEffect, useState } from 'react';
import { Button, Dialog, Label, TextArea, Text, FlexBox } from '@ui5/webcomponents-react';
import { FussLeiste } from './DialogFuss';

interface Props {
  open: boolean;
  title: string;
  text: string;
  confirmText?: string;
  /** Begründung abfragen (Pflichtfeld) – z. B. für Löschen/Storno */
  askReason?: boolean;
  /** Beschriftung des Textfelds (Vorgabe „Begründung“) */
  reasonLabel?: string;
  danger?: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

/** Sicherheitsabfrage, optional mit Pflicht-Begründung für den Änderungsbeleg. */
export function ConfirmDialog({ open, title, text, confirmText = 'OK', askReason, reasonLabel = 'Begründung', danger, onConfirm, onCancel }: Props) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (open) setReason(''); }, [open]);
  const disabled = !!askReason && !reason.trim();

  return (
    <Dialog
      open={open}
      className="portal-dialog--klein"
      headerText={title}
      state={danger ? 'Negative' : 'None'}
      onClose={onCancel}
      footer={
        <FussLeiste
          endContent={
            <>
              <Button design={danger ? 'Negative' : 'Emphasized'} disabled={disabled} onClick={() => onConfirm(reason.trim())}>
                {confirmText}
              </Button>
              <Button onClick={onCancel}>Abbrechen</Button>
            </>
          }
        />
      }
    >
      <FlexBox direction="Column" style={{ gap: '0.75rem', minWidth: 'min(420px, 80vw)' }}>
        {/* Absätze: Leerzeile im Text */}
        {text.split('\n\n').map((absatz, i) => <Text key={i}>{absatz}</Text>)}
        {askReason && (
          <>
            <Label required>{reasonLabel}</Label>
            <TextArea rows={3} value={reason} onInput={(e) => setReason(e.target.value)} />
          </>
        )}
      </FlexBox>
    </Dialog>
  );
}
