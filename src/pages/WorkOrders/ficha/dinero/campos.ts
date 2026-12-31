export const enfocar = (id: string) => document.getElementById(id)?.focus()

/** «700» o «700.50». */
export const comoSeEscribe = (importe: number) => (Number.isInteger(importe) ? String(importe) : importe.toFixed(2))

/** A medias o que no existe (31/02), el campo vale '' como si estuviera vacío; con el año a medias (0202) vale un día de hace siglos. */
export const aMedias = (campo: HTMLInputElement | null) => !!campo && (campo.validity.badInput || campo.validity.rangeUnderflow)
