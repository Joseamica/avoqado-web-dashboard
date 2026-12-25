import { etiquetaDeMetodo } from './etiquetaDeMetodo'

/**
 * hz:866db0a4:D2 · «Emitir reembolso» del panel sólo ANOTA: el SERVIDOR no llama a Stripe ni a la terminal, así que a una tarjeta no le
 * llega nada. Dice con qué se cobró para que la ventana lo avise y mande a donde sí se devuelve. `undefined` = todo como siempre
 * (efectivo, transferencia, saldo, vales…).
 */
export type CasoDelReembolso = 'STRIPE' | 'MERCADO_PAGO' | 'EN_LINEA' | 'TERMINAL_AVOQADO' | 'OTRA_TERMINAL'

/** Lo que el SERVIDOR ya manda en el detalle del cobro. */
interface Cobro {
  method?: string | null
  source?: string | null
  tenderSystemKind?: string | null
  externalSource?: string | null
  tenderSatFormaPago?: string | null
  idempotencyKey?: string | null
  ecommerceMerchant?: { provider?: { code?: string | null } | null } | null
}

const EN_LINEA: Record<string, CasoDelReembolso> = { STRIPE_CONNECT: 'STRIPE', MERCADO_PAGO: 'MERCADO_PAGO' }

/**
 * «Tarjeta (otra terminal)» del POS y los tipos de pago del negocio con forma del SAT 04/28 se guardan como `OTHER`: es la regla de
 * `esCobroConTarjeta` del SERVIDOR. Los medios de sistema y los pedidos de una app de reparto no pasaron por una terminal.
 */
const conOtraTerminal = ({ tenderSystemKind, source, tenderSatFormaPago, externalSource }: Cobro) =>
  !tenderSystemKind &&
  source !== 'DELIVERY_PLATFORM' &&
  (['04', '28'].includes(tenderSatFormaPago ?? '') || /^tarjeta(?! de regalo)/i.test(externalSource ?? ''))

export function casoDelReembolso(cobro: Cobro): CasoDelReembolso | undefined {
  // La tarjeta de un pedido en línea SÍ se devuelve desde Pedidos en línea; aquí el SERVIDOR la rechaza y lleva para allá. Es la llave
  // con la que la guarda (`captureKey`).
  if (/^online-order:.+:capture$/.test(cobro.idempotencyKey ?? '')) return undefined
  // El efectivo sale de la caja, aunque se anotara a mano con origen «Web».
  if (cobro.method === 'CASH') return undefined
  // `WEB` sin cuenta de cobro: se cobró en línea y esa cuenta ya se borró.
  if (cobro.ecommerceMerchant || cobro.source === 'WEB') return EN_LINEA[cobro.ecommerceMerchant?.provider?.code ?? ''] ?? 'EN_LINEA'
  // Tarjeta = lo que el panel ya llama tarjeta (también el «CARD» viejo).
  const metodo = etiquetaDeMetodo(cobro.method, llave => llave, cobro.tenderSystemKind)
  if (!['methods.creditCard', 'methods.debitCard', 'methods.card'].includes(metodo))
    return conOtraTerminal(cobro) ? 'OTRA_TERMINAL' : undefined
  // La misma regla del SERVIDOR (`seDevuelveEnTerminal`): sólo lo que cobró nuestra terminal se devuelve en ella.
  return cobro.source === 'TPV' ? 'TERMINAL_AVOQADO' : 'OTRA_TERMINAL'
}
