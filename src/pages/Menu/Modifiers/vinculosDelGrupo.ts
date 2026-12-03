/**
 * hz:5fad4f26:D10 (Codex r1 #6): ligar o quitar un grupo de varios productos. Se espera a TODOS (no al primer error, que dejaba los
 * demás corriendo y decía «Error al guardar» con medio trabajo hecho) y se dice cuáles quedaron y cuáles no, con el motivo del SERVIDOR.
 */
export interface Vinculo {
  productId: string
  correr: () => Promise<unknown>
}

export class VinculosAMedias extends Error {
  /** El grupo al que se ligaba, si quien llama lo sabe (el asistente lo usa para abrirlo en su editor). */
  groupId?: string
  constructor(
    readonly quedaron: string[],
    readonly fallaron: Array<{ productId: string; motivo: string }>,
  ) {
    super('vinculos-a-medias')
  }
}

const motivoDe = (e: any): string => e?.response?.data?.message || e?.message || ''

/** Corre todos los vínculos; si alguno falla, lanza `VinculosAMedias` con lo que quedó y lo que no. Devuelve los que quedaron. */
export async function cambiarVinculos(vinculos: Vinculo[]): Promise<string[]> {
  const r = await Promise.allSettled(vinculos.map(v => v.correr()))
  const quedaron = vinculos.filter((_, i) => r[i].status === 'fulfilled').map(v => v.productId)
  const fallaron = vinculos.flatMap((v, i) => {
    const x = r[i]
    return x.status === 'rejected' ? [{ productId: v.productId, motivo: motivoDe(x.reason) }] : []
  })
  if (fallaron.length) throw new VinculosAMedias(quedaron, fallaron)
  return quedaron
}

/** «Tacos», «Tortas» (por id, con el nombre del producto si se conoce). */
export const nombresDe = (ids: string[], productos: Array<{ id: string; name: string }> | undefined) =>
  ids.map(id => `«${productos?.find(p => p.id === id)?.name ?? id}»`).join(', ')

/** «Tortas»: motivo; «Tacos»: motivo */
export const fallaronDe = (e: VinculosAMedias, productos: Array<{ id: string; name: string }> | undefined) =>
  e.fallaron.map(f => `${nombresDe([f.productId], productos)}: ${f.motivo}`).join('; ')
