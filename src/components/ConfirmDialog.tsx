import { useConfirm } from "../state/confirm";

export function ConfirmDialog() {
  const message = useConfirm((s) => s.message);
  const answer = useConfirm((s) => s.answer);
  if (message === null) return null;
  return (
    <div className="modal confirm" role="alertdialog" aria-label="Konfirmasi">
      <div className="dialog">
        <p>{message}</p>
        <div className="actions">
          <div className="spacer" />
          <button autoFocus onClick={() => answer(false)}>Batal</button>
          <button className="primary" onClick={() => answer(true)}>Ya, lanjutkan</button>
        </div>
      </div>
    </div>
  );
}
