"use client";

/** Interruptor para recibir (o no) los avisos de Gaia por mail. */
export function EmailPreference({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="rounded-2xl border border-bone bg-white p-6 shadow-sm">
      <label className="flex cursor-pointer items-start justify-between gap-4">
        <span>
          <span className="block text-lg font-bold text-ink">Avisos por mail</span>
          <span className="mt-1 block text-sm text-taupe">
            Te escribimos en cada etapa: briefs nuevos, postulaciones, entregas,
            aprobaciones y cobros. Los mensajes del chat solo se avisan dentro
            de Gaia.
          </span>
        </span>
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="mt-1 size-5 shrink-0 accent-[#022720]"
        />
      </label>
    </div>
  );
}
