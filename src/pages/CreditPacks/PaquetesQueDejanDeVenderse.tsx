import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { PermissionGate } from '@/components/PermissionGate'
import creditPackService from '@/services/creditPack.service'
import type { CreditPack } from '@/types/creditPack'

/**
 * hz:3a184f5b:D5: al apagar «Acepta paquetes de créditos» en una clase o servicio, dice qué paquetes a la venta la incluyen:
 * el SERVIDOR deja de venderlos (caja, reservas, kiosco) mientras siga apagado. Misma lista y llave que la página de paquetes.
 */
function Aviso({ venueId, productId }: { venueId: string; productId: string }) {
  const { t } = useTranslation('creditPacks')
  const { data } = useQuery({
    queryKey: ['credit-packs', venueId],
    queryFn: () => creditPackService.getCreditPacks(venueId),
  })
  // Sólo los que HOY se venden: uno que ya frena otra clase ya dice «No se vende» en la lista (Codex D5 r2 #6).
  const frenaOtra = (p: CreditPack) =>
    p.items.some(i => i.productId !== productId && (i.product?.allowCreditRedemption === false || i.product?.deletedAt != null))
  const nombres = (data ?? [])
    .filter(p => p.active && p.items.some(i => i.productId === productId) && !frenaOtra(p))
    .map(p => `«${p.name}»`)
  if (nombres.length === 0) return null
  return (
    <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {t('notSold.whenOff', { count: nombres.length, paquetes: nombres.join(', ') })}
    </p>
  )
}

export function PaquetesQueDejanDeVenderse({
  venueId,
  productId,
  acepta,
}: {
  venueId?: string | null
  productId?: string
  acepta: boolean
}) {
  if (acepta || !venueId || !productId) return null
  return (
    <PermissionGate permission="creditPacks:read">
      <Aviso venueId={venueId} productId={productId} />
    </PermissionGate>
  )
}
