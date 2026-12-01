/** Mensaje de resultado de una acción del panel (viene por ?ok= / ?error=). */
export function AdminFlash({ ok, error }: { ok?: string; error?: string }) {
  if (error) {
    return (
      <div role="alert" className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
        {error}
      </div>
    );
  }
  if (ok) {
    return (
      <div className="mb-5 rounded-2xl border border-brand/20 bg-brand/10 px-4 py-3 text-sm font-semibold text-brand">
        {ok}
      </div>
    );
  }
  return null;
}
