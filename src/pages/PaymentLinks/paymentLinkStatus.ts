import type { PaymentLink } from '@/services/paymentLink.service'

/**
 * Una liga de un solo uso ya cobrada sigue ACTIVE en la base (el checkout la rechaza por `!isReusable && paymentCount > 0`).
 * Para quien la ve es «Pagada» (antes «Usada»; founder, 28-oct). La llave de traducción sigue siendo `status.used`.
 */
export const estaPagada = (link: Pick<PaymentLink, 'status' | 'isReusable' | 'paymentCount'>) =>
  link.status === 'ACTIVE' && !link.isReusable && (link.paymentCount || 0) > 0

const ETIQUETAS: Record<PaymentLink['status'], string> = {
  ACTIVE: 'status.active',
  PAUSED: 'status.paused',
  EXPIRED: 'status.expired',
  ARCHIVED: 'status.archived',
}

/** `canalApagado` (hz:5889992b:D1): el dueño desactivó el canal de la liga; sigue ACTIVE en la base, pero su página ya no cobra. */
export const etiquetaDelEstado = (link: Pick<PaymentLink, 'status' | 'isReusable' | 'paymentCount'>, canalApagado = false) =>
  estaPagada(link)
    ? 'status.used'
    : canalApagado && link.status === 'ACTIVE'
      ? 'status.channelInactive'
      : ETIQUETAS[link.status] || link.status

export const varianteDelEstado = (link: Pick<PaymentLink, 'status' | 'isReusable' | 'paymentCount'>, canalApagado = false) =>
  estaPagada(link)
    ? ('outline' as const)
    : link.status === 'ACTIVE'
      ? canalApagado
        ? ('secondary' as const)
        : ('default' as const)
      : link.status === 'PAUSED'
        ? ('secondary' as const)
        : ('outline' as const)
