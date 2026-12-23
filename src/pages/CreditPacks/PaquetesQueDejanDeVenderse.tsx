import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { PermissionGate } from '@/components/PermissionGate'
import creditPackService from '@/services/creditPack.service'

/**
 * hz:3a184f5b:D5: al apagar «Acepta paquetes de créditos» en una clase o servicio, dice qué paquetes activos la incluyen:
 * el SERVIDOR deja de venderlos (caja, reservas, kiosco) mientras siga apagado. Misma lista y llave que la página de paquetes.
 */
function Aviso({ venueId, productId }: { venueId: string; productId: string }) {
  const { t } = useTranslation('creditPacks')
  const { data } = useQuery({
    queryKey: ['credit-packs', venueId],
    queryFn: () => creditPackService.getCreditPacks(venueId),
  })
  // El texto no dice si HOY se vende (la lista puede venir de la caché o lo puede frenar otra clase): dice lo que siempre es
  // verdad, que mientras esto siga apagado no se vende (Codex D5 r2 #6 … r6 #2).
  const nombres = (data ?? []).filter(p => p.active && p.items.some(i => i.productId === productId)).map(p => `«${p.name}»`)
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
