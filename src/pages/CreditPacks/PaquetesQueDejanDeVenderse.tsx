import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { PermissionGate } from '@/components/PermissionGate'
import creditPackService from '@/services/creditPack.service'
import { enLista } from './contenidoDelPaquete'
import { noAceptaPaquetes } from './paqueteVendible'

/**
 * hz:3a184f5b:D5: al apagar «Acepta paquetes de créditos» en una clase o servicio, dice qué paquetes activos la incluyen:
 * el SERVIDOR deja de venderlos (caja, reservas, kiosco) mientras siga apagado. Misma lista y llave que la página de paquetes.
 * hz:cf6cbc51:D5: si a su renglón le queda otra clase que acepta paquetes, se sigue vendiendo y sólo deja de servir para ésta.
 */
function Aviso({ venueId, productId }: { venueId: string; productId: string }) {
  const { t, i18n } = useTranslation('creditPacks')
  const { data } = useQuery({
    queryKey: ['credit-packs', venueId],
    queryFn: () => creditPackService.getCreditPacks(venueId),
  })
  const laIncluyen = (data ?? []).flatMap(p => {
    const renglon = p.active && p.items.find(i => i.productId === productId || i.covers?.some(c => c.id === productId))
    if (!renglon) return []
    const clase = renglon.covers?.find(c => c.id === productId)?.name
    return [{ nombre: p.name, clase, quedaOtra: renglon.covers?.some(c => c.id !== productId && !noAceptaPaquetes(c)) }]
  })
  const noSeVenden = laIncluyen.filter(p => !p.quedaOtra).map(p => `«${p.nombre}»`)
  const sinElla = laIncluyen.filter(p => p.quedaOtra)
  // El texto no dice si HOY se vende (la lista puede venir de la caché o lo puede frenar otra clase): dice lo que siempre es
  // verdad, que mientras esto siga apagado no se vende (Codex D5 r2 #6 … r6 #2).
  const avisos = [
    ...(noSeVenden.length > 0 ? [t('notSold.whenOff', { count: noSeVenden.length, paquetes: noSeVenden.join(', ') })] : []),
    ...(sinElla.length > 0
      ? [
          t('notSold.classOff', {
            count: sinElla.length,
            paquetes: enLista(
              i18n.language,
              'conjunction',
              sinElla.map(p => `«${p.nombre}»`),
            ),
            clase: sinElla[0].clase,
          }),
        ]
      : []),
  ]
  return (
    <>
      {avisos.map(aviso => (
        <p key={aviso} className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {aviso}
        </p>
      ))}
    </>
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
