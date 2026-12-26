import { etiquetaDeMetodo } from './etiquetaDeMetodo'

/**
 * hz:866db0a4:D2 · «Emitir reembolso» del panel sólo ANOTA: el SERVIDOR no llama a Stripe, a la terminal ni al banco, así que al cliente no
 * le llega nada. Dice con qué se cobró para que la ventana lo avise y mande a donde sí se devuelve. Se avisa SIEMPRE, sin adivinar por el
 * nombre de la forma de pago («Clip», «BBVA»…); `undefined` = sin aviso, porque sale de la caja o lo lleva Avoqado.
 */
export type CasoDelReembolso =
  'STRIPE' | 'MERCADO_PAGO' | 'EN_LINEA' | 'TERMINAL_AVOQADO' | 'APP_DE_REPARTO' | 'CREDITO_DE_CAMBIO' | 'POR_FUERA'

/** Lo que el SERVIDOR ya manda en el detalle del cobro. */
interface Cobro {
  method?: string | null
  source?: string | null
  tenderSystemKind?: string | null
  tenderCountsAsCash?: boolean | null
  idempotencyKey?: string | null
  ecommerceMerchant?: { provider?: { code?: string | null } | null } | null
}

const EN_LINEA: Record<string, CasoDelReembolso> = { STRIPE_CONNECT: 'STRIPE', MERCADO_PAGO: 'MERCADO_PAGO' }

export function casoDelReembolso(cobro: Cobro): CasoDelReembolso | undefined {
  // La tarjeta de un pedido en línea SÍ se devuelve desde Pedidos en línea; aquí el SERVIDOR la rechaza y lleva para allá. Es la llave
  // con la que la guarda (`captureKey`).
  if (/^online-order:.+:capture$/.test(cobro.idempotencyKey ?? '')) return undefined
  // El crédito de un cambio se devuelve como pagó la compra ORIGINAL (`exchangeChainRefund` del SERVIDOR), y ese dinero no lo manda nadie.
  if (cobro.tenderSystemKind === 'EXCHANGE_CREDIT') return 'CREDITO_DE_CAMBIO'
  // Lo lleva Avoqado: tarjeta de regalo, saldo a favor, anticipo.
  if (cobro.tenderSystemKind) return undefined
  // Antes que el efectivo: un OXXO viejo se guardaba como `CASH`, y su dinero nunca estuvo en la caja.
  if (cobro.ecommerceMerchant) return EN_LINEA[cobro.ecommerceMerchant.provider?.code ?? ''] ?? 'EN_LINEA'
  // Sale de la caja, aunque se anotara a mano con origen «Web».
  if (cobro.method === 'CASH' || cobro.tenderCountsAsCash) return undefined
  // `WEB` sin cuenta de cobro: se cobró en línea y esa cuenta ya se borró.
  if (cobro.source === 'WEB') return 'EN_LINEA'
  // Lo que ajusta la app (hoy, Uber) lo anota el SERVIDOR solo.
  if (cobro.source === 'DELIVERY_PLATFORM') return 'APP_DE_REPARTO'
  // La misma regla del SERVIDOR (`seDevuelveEnTerminal`): sólo la tarjeta que cobró nuestra terminal se devuelve en ella. Tarjeta = lo que
  // el panel ya llama tarjeta (también el «CARD» viejo).
  const esTarjeta = ['methods.creditCard', 'methods.debitCard', 'methods.card'].includes(etiquetaDeMetodo(cobro.method, llave => llave))
  return esTarjeta && cobro.source === 'TPV' ? 'TERMINAL_AVOQADO' : 'POR_FUERA'
}
