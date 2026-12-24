import { useEffect, useRef } from 'react';

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  onConfirm,
  onClose,
}) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleClose = () => {
    if (dialogRef.current) {
      dialogRef.current.returnValue = '';
    }
    onClose?.();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="confirm-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      className="w-full max-w-md rounded-3xl p-6 shadow-2xl"
    >
      <h1 id="confirm-dialog-title" className="text-lg font-bold text-white">
        {title}
      </h1>
      <p className="mt-2 text-sm text-[#E2E8E5] leading-relaxed">{description}</p>
      <div className="mt-6 flex items-center justify-end gap-3">
        <button
          type="button"
          autoFocus
          onClick={handleClose}
          className="rounded-xl border border-white/25 bg-black/35 px-4 py-2 text-sm font-medium text-white hover:bg-black/45 transition"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm?.();
            handleClose();
          }}
          className={`rounded-xl px-4 py-2 text-sm font-semibold text-white transition ${
            variant === 'danger'
              ? 'bg-rose-600 hover:bg-rose-700'
              : 'bg-teal-700 hover:bg-teal-800'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
