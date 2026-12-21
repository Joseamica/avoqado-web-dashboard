// Planes libres D3b (T5, plan B2–B4 «D3b · plan fino»): «Pagar ahora» cuando la renovación con tarjeta no se cobró. El SERVIDOR decide
// cómo: la factura de Stripe que quedó abierta (FACTURA) o una compra que se acepta con la misma llave (COMPRA). La llave se guarda ANTES
// de la red y se reusa: un doble toque, un corte o una recarga dan el mismo cobro. Se borra al constar el resultado.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { safePaymentUrl } from '@/components/billing/HybridCheckout'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LoadingButton } from '@/components/ui/loading-button'
import { clearPagoAhora, readPagoAhora, saveHybridAttempt, savePagoAhora } from '@/lib/hybridIntent'
import type { HybridPayment } from '@/services/hybridBilling.service'
import { planesLibres } from '@/services/planesLibres.service'
import { getIntlLocale } from '@/utils/i18n-locale'
import { EnlaceDePago, useSeguimientoDeCompra, useTextoDelSeguimiento } from './seguimientoDeCompra'
import { esConflicto, REFRESH, serverCode, serverMessage } from './usePlanOperations'

export type DeudaDelPlan = { planName: string; importeCents: number | null }

/** Lo que el SERVIDOR ya cerró: la llave guardada no sirve para otro intento. */
const TERMINADO = ['SIN_COBRO_PENDIENTE', 'INTENTO_TERMINADO', 'HYBRID_KEY_REUSED', 'PURCHASE_ALREADY_COMPLETED', 'FUERA_DE_PLAZO']

class SinAlmacenamiento extends Error {}

export function PagarAhora({ venueId, deuda, onClose }: { venueId: string; deuda: DeudaDelPlan | null; onClose: () => void }) {
  const { t, i18n } = useTranslation('billing')
  const client = useQueryClient()
  const enVuelo = useRef(false)
  const [factura, setFactura] = useState<string | null>(null)
  const [pago, setPago] = useState<HybridPayment | null>(null)
  const [errorLocal, setErrorLocal] = useState<string | null>(null)
  const refrescar = () => Promise.all([...REFRESH, 'hybrid-current'].map(key => client.invalidateQueries({ queryKey: [key, venueId] })))
  const seguimiento = useSeguimientoDeCompra(venueId, pago, () => void refrescar())
  const textoDelSeguimiento = useTextoDelSeguimiento()

  const pagar = useMutation({
    mutationFn: async (clientKey: string) => {
      const r = await planesLibres.pagarAhora(venueId, clientKey)
      if (r.tipo === 'FACTURA') return { factura: r.url }
      try {
        saveHybridAttempt(venueId, { id: r.quoteId, clientKey })
        savePagoAhora(venueId, { clientKey, purchaseId: r.quoteId })
      } catch {
        throw new SinAlmacenamiento()
      }
      return { pago: await planesLibres.aceptar(venueId, r.quoteId, { quoteHash: r.quoteHash, clientKey }) }
    },
    onSuccess: (r, clientKey) => {
      clearPagoAhora(venueId, clientKey)
      if ('factura' in r) {
        // Sólo una página de Stripe: otra liga no se abre.
        const url = safePaymentUrl(r.factura)
        if (url) setFactura(url)
        else setErrorLocal(t('tuPlan.d3b.errorGeneral'))
      } else setPago(r.pago)
      void refrescar()
    },
    onError: (failure, clientKey) => {
      if (TERMINADO.includes(serverCode(failure) ?? '')) clearPagoAhora(venueId, clientKey)
      if (esConflicto(failure)) void refrescar()
    },
    onSettled: () => {
      enVuelo.current = false
    },
  })
  const confirmar = () => {
    // Candado síncrono: el segundo toque no llega al SERVIDOR.
    if (enVuelo.current) return
    enVuelo.current = true
    const guardado = readPagoAhora(venueId)
    const clientKey = guardado?.clientKey ?? crypto.randomUUID()
    try {
      savePagoAhora(venueId, guardado ?? { clientKey })
    } catch {
      enVuelo.current = false
      pagar.reset()
      setErrorLocal(t('tuPlan.d3b.sinAlmacenamiento'))
      return
    }
    setErrorLocal(null)
    pagar.mutate(clientKey)
  }
  const cerrar = () => {
    pagar.reset()
    setFactura(null)
    setPago(null)
    setErrorLocal(null)
    void refrescar()
    onClose()
  }

  if (!deuda) return null
  const money = (cents: number) =>
    new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(cents / 100)
  const error =
    errorLocal ??
    (pagar.isError
      ? pagar.error instanceof SinAlmacenamiento
        ? t('tuPlan.d3b.sinAlmacenamiento')
        : serverMessage(pagar.error, t('tuPlan.d3b.errorGeneral'))
      : null)
  const terminado = factura !== null || !!pago

  return (
    <Dialog open onOpenChange={open => !open && cerrar()}>
      <DialogContent className="sm:max-w-lg" data-tour="tu-plan-pagar-ahora">
        <DialogHeader>
          <DialogTitle>{t('tuPlan.d3b.pagarAhora.titulo')}</DialogTitle>
          <DialogDescription>
            {pago
              ? textoDelSeguimiento(seguimiento, deuda.planName)
              : factura !== null
                ? t('tuPlan.d3b.pagarAhora.factura')
                : typeof deuda.importeCents === 'number'
                  ? t('tuPlan.d3b.pagarAhora.conImporte', { amount: money(deuda.importeCents), plan: deuda.planName })
                  : t('tuPlan.d3b.pagarAhora.sinImporte', { plan: deuda.planName })}
          </DialogDescription>
        </DialogHeader>
        {factura && <EnlaceDePago url={factura} dataTour="tu-plan-pagar-ahora-factura" />}
        {pago && seguimiento.urlDePago && <EnlaceDePago url={seguimiento.urlDePago} dataTour="tu-plan-pagar-ahora-abrir-pago" />}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          {terminado ? (
            <Button onClick={cerrar}>{t('tuPlan.d3b.cerrar')}</Button>
          ) : (
            <LoadingButton
              isLoading={pagar.isPending}
              disabled={pagar.isPending}
              onClick={confirmar}
              data-tour="tu-plan-pagar-ahora-confirmar"
            >
              {t('tuPlan.d3b.pagarAhora.confirmar')}
            </LoadingButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
