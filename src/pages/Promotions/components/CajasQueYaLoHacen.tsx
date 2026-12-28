import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { nombreDelAparato, TERMINALES_DE_COBRO } from '@/pages/Settings/components/receipt-layout/AvisosHonestos'
import discountService from '@/services/discount.service'

/** hz:3d4be3d8:D3: bajo «Caja», cuáles de las cajas del negocio ya ponen solo el descuento (sólo las que traen la versión nueva). */
export function CajasQueYaLoHacen() {
  const { venueId } = useCurrentVenue()
  const { t } = useTranslation('promotions')
  const { t: tDelAparato } = useTranslation('receiptLayout')
  const { data, isLoading, isError } = useQuery({
    queryKey: ['discount-pos-devices', venueId],
    queryFn: () => discountService.getDiscountPosDevices(venueId!),
    enabled: !!venueId,
    // Es un aviso: si falla no se insiste (dejaría el hueco de carga varios segundos) y volver a la pestaña no lo repite.
    retry: false,
    refetchOnWindowFocus: false,
  })

  if (isLoading) return <Skeleton className="h-5 w-2/3" />
  // Sin datos no se dice nada: nunca «listo» a ciegas. Un 200 con otra forma (un SERVIDOR distinto) tampoco tumba el formulario.
  if (isError || typeof data?.supporting !== 'number' || !Array.isArray(data.notSupporting)) return null

  // Sólo las tabletas y las PC (`POS_ANDROID`) tienen hoy una versión que lo haga: a las demás no se les pide actualizar.
  const porActualizar = data.notSupporting.filter(d => d.platform === 'POS_ANDROID')
  const todaviaNo = data.notSupporting.filter(d => d.platform !== 'POS_ANDROID')
  const soloTerminales = todaviaNo.every(d => TERMINALES_DE_COBRO.has(d.platform))
  const sinCajas = data.supporting === 0 && porActualizar.length === 0 && soloTerminales

  const hastaTres = (nombres: string[]) => {
    const primeros = nombres.slice(0, 3).join(', ')
    if (nombres.length <= 3) return primeros
    return t('discounts.form.autoApply.devices.andMore', { names: primeros, n: nombres.length - 3 })
  }

  const lineas = [
    sinCajas && t('discounts.form.autoApply.devices.none'),
    data.supporting > 0 &&
      (porActualizar.length === 0
        ? t('discounts.form.autoApply.devices.ready', { count: data.supporting })
        : t('discounts.form.autoApply.devices.readySome', { count: data.supporting, total: data.supporting + porActualizar.length })),
    // Sólo su nombre: una PC con Windows viene como `POS_ANDROID`, y leer «Android» junto a ella confunde.
    porActualizar.length > 0 && t('discounts.form.autoApply.devices.missing', { names: hastaTres(porActualizar.map(d => d.name)) }),
    todaviaNo.length > 0 &&
      (soloTerminales
        ? t('discounts.form.autoApply.devices.terminals')
        : t('discounts.form.autoApply.devices.notYet', { names: hastaTres(todaviaNo.map(d => nombreDelAparato(d, tDelAparato))) })),
  ].filter((linea): linea is string => !!linea)

  return (
    <div className="space-y-1 text-[0.8rem] text-foreground break-words">
      {lineas.map(linea => (
        <p key={linea} data-testid="caja-que-ya-lo-hace">
          {linea}
        </p>
      ))}
    </div>
  )
}
