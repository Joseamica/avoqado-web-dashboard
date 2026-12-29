import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AdjustStockDialog } from '@/components/AdjustStockDialog'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { usePlanQueTrae } from '@/hooks/usePlanQueTrae'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado, useLlaveDeLaVentana } from '@/lib/llaveDeEnvio'
import { useAjusteUnaSolaVez } from '@/pages/Inventory/useAjusteUnaSolaVez'
import { productInventoryApi, type AdjustInventoryStockDto } from '@/services/inventory.service'
import type { Product } from '@/types'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Como estaba al abrir, no el que se relee solo: contra esa cantidad se cuenta. */
  product: Product | null
}

/** «Ajustar Stock»: la misma ventana y el mismo guardado en la lista de productos y en la página del producto (hz:e8fc64b1:D2). */
export function AjustarExistencias({ open, onOpenChange, product }: Props) {
  const { t } = useTranslation(['menu', 'inventory', 'billing'])
  const { t: tCommon } = useTranslation('common')
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const planQueTrae = usePlanQueTrae()

  // D2 y hz:5b427945:D2: cada ventana de ajuste es UN ajuste, con su llave (`useAjusteUnaSolaVez`).
  const { ajustar, recontar, dialogo: preguntaDelAjuste } = useAjusteUnaSolaVez()
  const { llave: llaveDelAjuste } = useLlaveDeLaVentana(open)
  const conCandadoDelAjuste = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const adjustStockMutation = useMutation({
    mutationFn: ({ product, adjustment, reason, notes }: { product: Product; adjustment: number; reason: string; notes: string }) => {
      const enviar = (cambios: Partial<AdjustInventoryStockDto>) =>
        productInventoryApi.adjustStock(
          venueId!,
          product.id,
          { type: 'ADJUSTMENT', quantity: adjustment, reason: `${reason}${notes ? ` - ${notes}` : ''}`, ...cambios },
          llaveDelAjuste,
        )
      const enseñaba = Number(product.inventory?.currentStock ?? 0)
      return reason === 'recount'
        ? recontar(enviar, product.name, enseñaba + adjustment, enseñaba)
        : ajustar(lastSeenMovementId => enviar({ lastSeenMovementId }), { nombre: product.name, cantidad: adjustment })
    },
    // Sin internet contesta al momento: con el modo de fábrica se quedaba guardando y salía solo al volver la red.
    networkMode: 'always',
    // También si no se guardó o no se supo: lo que la pantalla enseñaba pudo cambiar.
    onSettled: (_respuesta, _error, { product }) => {
      queryClient.invalidateQueries({ queryKey: ['products', venueId] })
      queryClient.invalidateQueries({ queryKey: ['product', venueId, product.id] })
    },
    onSuccess: (respuesta, { product }) => {
      onOpenChange(false)
      if (!respuesta) return
      // La página enseña ya lo que contestó el SERVIDOR: si la relectura falla, se quedaba con la cantidad de antes. Lo demás sigue como se leyó.
      const llave = ['product', venueId, product.id]
      queryClient.setQueryData<Product>(
        llave,
        leido =>
          leido?.inventory ? { ...leido, inventory: { ...leido.inventory, currentStock: respuesta.data.data.currentStock } } : leido,
        { updatedAt: queryClient.getQueryState(llave)?.dataUpdatedAt },
      )
      // Sólo el ajuste: en la página del producto puede haber otros cambios sin guardar.
      toast({ title: t('inventory:rawMaterials.messages.stockAdjusted') })
    },
    onError: (error: any) => {
      // na1d52b5 (17-nov-2026): el SERVIDOR decide el plan al confirmar, en vivo, y su rechazo, que viene en inglés, se dice aquí en
      // español: no se cambió nada. Desde D2 el ajuste simple es de todos los planes; el rechazo sólo sale con un
      // SERVIDOR anterior a D2. Sólo el plan que NO lo incluye (`subscriptionRequired`); una prueba vencida o una suscripción
      // suspendida traen su propio motivo y cómo recuperarlo, y se muestran como antes (Codex r9 #5).
      const rechazoDePlan =
        error.response?.status === 403 &&
        error.response?.data?.featureCode === 'INVENTORY_TRACKING' &&
        error.response?.data?.subscriptionRequired === true
      const planDelInventario = planQueTrae('INVENTORY_TRACKING')
      toast({
        title: rechazoDePlan
          ? planDelInventario
            ? t('products.toasts.adjustStockPremiumTitle', { plan: planDelInventario.plan })
            : t('billing:featureGate.notInPlans')
          : tCommon('error'),
        description: rechazoDePlan
          ? t('products.toasts.adjustStockPremium')
          : error.response?.data?.message || t('inventory:adjustOnce.failed'),
        variant: 'destructive',
      })
    },
  })

  return (
    <>
      <AdjustStockDialog
        open={open}
        // Mientras se guarda no se cierra: lo que conteste es de ESTE ajuste.
        onOpenChange={abierta => (abierta || !adjustStockMutation.isPending) && onOpenChange(abierta)}
        product={product}
        onConfirm={(adjustment, reason, notes) => {
          // El error ya lo dijo `onError`.
          if (product)
            void conCandadoDelAjuste(() => adjustStockMutation.mutateAsync({ product, adjustment, reason, notes })).catch(() => {})
        }}
        isLoading={adjustStockMutation.isPending}
      />
      {preguntaDelAjuste}
    </>
  )
}
