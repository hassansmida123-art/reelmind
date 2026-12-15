import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

/**
 * A modal dialog on the native <dialog> element.
 *
 * showModal() gives the parts that are easy to get wrong by hand: focus
 * is trapped inside, the page behind is inert to keyboard and screen
 * readers, and Escape closes. What it does not do is put focus back, so
 * this remembers the element that opened it and returns focus there.
 *
 * Mark the control that should receive focus with `data-autofocus`.
 */
export default function Dialog({ title, onClose, busy = false, children }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal();
    dialog.querySelector('[data-autofocus]')?.focus();
    return () => {
      dialog.close();
      // The opener may be gone (its video was just deleted); the page
      // that opened the dialog moves focus itself in that case.
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const requestClose = () => { if (!busy) onClose(); };

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      // Escape: let React own the open state instead of the browser.
      onCancel={(event) => { event.preventDefault(); requestClose(); }}
      // A click on the backdrop lands on the <dialog> itself.
      onMouseDown={(event) => { if (event.target === ref.current) requestClose(); }}
    >
      <div className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={requestClose}
          disabled={busy} aria-label="Close">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
