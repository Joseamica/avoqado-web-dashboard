import type { CreditPack } from '@/types/creditPack'

type Renglon = Pick<CreditPack['items'][number], 'product' | 'covers'>
type Clase = NonNullable<Renglon['covers']>[number]

/** Las clases de un renglón. Si son varias salen de `covers`: ahí `product.name` sólo nombra las que lee la caja (hz:cf6cbc51:D5). */
export const clasesDelRenglon = (i: Renglon): Clase[] => i.covers ?? (i.product ? [i.product] : [])

/** hz:3a184f5b:D5: la clase no sirve para un paquete (la regla de la caja en el SERVIDOR: `PAQUETE_TODO_CANJEABLE`). */
export const noAceptaPaquetes = (c: Clase) => c.allowCreditRedemption === false || c.deletedAt != null

/** Codex D5 r3 #2: clases no «Disponible»; el SERVIDOR no lo vende en línea (`PAQUETE_VENDIBLE_EN_LINEA`), la caja sí. Un renglón
 * se vende en línea si le queda una disponible. */
export const soloEnCaja = (p: Pick<CreditPack, 'items'>) =>
  p.items.flatMap(i => {
    const sirven = clasesDelRenglon(i).filter(c => !noAceptaPaquetes(c))
    return sirven.every(c => c.active === false) ? sirven.map(c => c.name) : []
  })
