'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// In-app confirmation in the brand (replaces window.confirm, whose white system
// dialog clashed with the dark screens): a dimmed overlay, a card, pill buttons.
// Promise-based: `const { confirm, dialog } = useConfirm(); … await confirm(...)`
// and render {dialog} once in the component. Escape or a tap outside cancels.

interface Request {
  message: string;
  confirmLabel: string;
  resolve: (ok: boolean) => void;
}

function Dialog({
  req,
  onClose,
}: {
  req: Request;
  onClose: (ok: boolean) => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus(); // the safe choice is focused first
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onClick={() => onClose(false)}>
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label={req.message}
        onClick={(e) => e.stopPropagation()}
      >
        <p>{req.message}</p>
        <button className="btn" onClick={() => onClose(true)}>
          {req.confirmLabel}
        </button>
        <button
          ref={cancel}
          className="btn secondary"
          onClick={() => onClose(false)}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function useConfirm() {
  const [req, setReq] = useState<Request | null>(null);
  const confirm = useCallback(
    (message: string, confirmLabel = 'OK') =>
      new Promise<boolean>((resolve) =>
        setReq({ message, confirmLabel, resolve }),
      ),
    [],
  );
  const close = useCallback(
    (ok: boolean) => {
      req?.resolve(ok);
      setReq(null);
    },
    [req],
  );
  return { confirm, dialog: req ? <Dialog req={req} onClose={close} /> : null };
}
