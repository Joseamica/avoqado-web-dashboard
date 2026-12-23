import type { CreditPack } from '@/types/creditPack'

type Renglon = Pick<CreditPack['items'][number], 'productId' | 'product'>

/** hz:3a184f5b:D5: el renglón ya impide venderlo (la regla de la caja en el SERVIDOR: `PAQUETE_TODO_CANJEABLE`). */
export const frenaLaVenta = (i: Renglon) => i.product?.allowCreditRedemption === false || i.product?.deletedAt != null

/** Codex D5 r3 #2: clases no «Disponible»; el SERVIDOR no lo vende en línea (`PAQUETE_VENDIBLE_EN_LINEA`), la caja sí. */
export const soloEnCaja = (p: Pick<CreditPack, 'items'>) =>
  p.items.filter(i => i.product?.active === false && !frenaLaVenta(i)).map(i => i.product?.name ?? '')
