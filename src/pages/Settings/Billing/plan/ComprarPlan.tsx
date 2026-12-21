// Planes libres D3b (T4, plan B2–B4 «D3b · plan fino»): comprar un plan desde «Tu plan». Primero quién se queda si el plan nuevo trae
// menos usuarios (`DowngradeReconcileDialog`, el mismo de hoy), luego la cotización del SERVIDOR (lo que se cobra hoy, el crédito, lo que
// se deja) y sólo entonces «Pagar». La compra se guarda ANTES de aceptarla (`hybridIntent`): un doble toque, un corte de red o una
// recarga dan la misma compra (el SERVIDOR la reconoce por su llave). Lo aceptado lo sigue esta misma ventana y, tras recargar,
// «Tus compras» (`purchases/current`).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DowngradeReconcileDialog } from '@/components/billing/DowngradeReconcileDialog'
import { HybridTermsSummary, safePaymentUrl } from '@/components/billing/HybridCheckout'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LoadingButton } from '@/components/ui/loading-button'
import { clearHybridAttempt, readHybridAttempt, saveHybridAttempt } from '@/lib/hybridIntent'
import { getDowngradePreview } from '@/services/features.service'
import { hybridBilling, type HybridPayment } from '@/services/hybridBilling.service'
import { type CotizacionDePlan, type Intervalo, planesLibres } from '@/services/planesLibres.service'
import { getIntlLocale } from '@/utils/i18n-locale'
import { REFRESH, serverCode, serverMessage } from './usePlanOperations'

export type PlanAComprar = { planId: string; planName: string; intervalo: Intervalo }

type Seleccion = { keep?: string[]; drop?: string[] }
const TERMINADA = ['COMPLETED', 'CANCELLED', 'EXPIRED']
const PAGADA = ['PAID', 'DELIVERING']

function detallesDe(error: unknown): string[] {
  const details = (error as { response?: { data?: { details?: { featureCodes?: unknown } } } })?.response?.data?.details
  return Array.isArray(details?.featureCodes) ? details.featureCodes.filter((c): c is string => typeof c === 'string') : []
}

export function ComprarPlan({ venueId, plan, onClose }: { venueId: string; plan: PlanAComprar | null; onClose: () => void }) {
  const { t, i18n } = useTranslation('billing')
  const client = useQueryClient()
  const clave = plan ? `${plan.planId}:${plan.intervalo}` : null
  const [seleccion, setSeleccion] = useState<Seleccion>({})
  const [personasListas, setPersonasListas] = useState(false)
  const [porDejar, setPorDejar] = useState<string[] | null>(null)
  const [cotizacion, setCotizacion] = useState<CotizacionDePlan | null>(null)
  const [pago, setPago] = useState<HybridPayment | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const enVuelo = useRef(false)

  // Cada plan abierto empieza de cero.
  useEffect(() => {
    setSeleccion({})
    setPersonasListas(false)
    setPorDejar(null)
    setCotizacion(null)
    setPago(null)
    setAviso(null)
    setError(null)
  }, [clave])

  const refrescar = () => Promise.all([...REFRESH, 'hybrid-current'].map(key => client.invalidateQueries({ queryKey: [key, venueId] })))
  const cerrar = () => {
    void refrescar()
    onClose()
  }
  const money = (value: number) => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(value)
  const nombreDe = (code: string) => t(`hybrid.featureNames.${code}`, { defaultValue: code })

  const quienSeQueda = useQuery({
    queryKey: ['plan-quien-se-queda', venueId, plan?.planId, plan?.intervalo],
    queryFn: () => getDowngradePreview(venueId, { planId: plan!.planId, intervalo: plan!.intervalo }),
    enabled: !!plan,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })

  const cotizar = useMutation({
    mutationFn: (s: Seleccion) =>
      planesLibres.cotizar(venueId, {
        planId: plan!.planId,
        intervalo: plan!.intervalo,
        ...(s.keep ? { keepStaffVenueIds: s.keep } : {}),
        ...(s.drop?.length ? { dropFeatureCodes: s.drop } : {}),
      }),
    onSuccess: c => {
      setCotizacion(c)
      setPorDejar(null)
    },
    onError: failure => {
      if (serverCode(failure) === 'HYBRID_PARTIAL_ABSORPTION' && detallesDe(failure).length) setPorDejar(detallesDe(failure))
      else setError(serverMessage(failure, t('tuPlan.d3b.errorGeneral')))
    },
  })
  const cotizarCon = (s: Seleccion) => {
    setSeleccion(s)
    setError(null)
    cotizar.mutate(s)
  }

  // Sin personas que elegir, se cotiza en cuanto se sabe.
  const preview = quienSeQueda.data
  const requiereElegir = !!preview?.required && !personasListas
  useEffect(() => {
    if (plan && preview && !preview.required && !cotizacion && !cotizar.isPending && !porDejar && !error) cotizarCon({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, plan])

  const aceptar = useMutation({
    mutationFn: ({ c, clientKey }: { c: CotizacionDePlan; clientKey: string }) =>
      planesLibres.aceptar(venueId, c.id, { quoteHash: c.quoteHash, clientKey }),
    onSuccess: p => {
      setPago(p)
      void refrescar()
    },
    onError: failure => {
      const code = serverCode(failure)
      if (code === 'HYBRID_QUOTE_STALE' || code === 'HYBRID_QUOTE_EXPIRED') {
        // El precio o el plan cambió: otra cotización, y la dueña confirma otra vez el importe nuevo.
        setCotizacion(null)
        setAviso(t('tuPlan.d3b.compra.cambioElPrecio'))
        cotizarCon(seleccion)
      } else setError(serverMessage(failure, t('tuPlan.d3b.errorGeneral')))
    },
    onSettled: () => {
      enVuelo.current = false
    },
  })
  const pagar = () => {
    // Candado síncrono (como HybridCheckout): el segundo toque no llega al SERVIDOR.
    if (!cotizacion || enVuelo.current) return
    enVuelo.current = true
    setError(null)
    setAviso(null)
    const guardada = readHybridAttempt(venueId)
    const clientKey = guardada?.id === cotizacion.id ? guardada.clientKey : crypto.randomUUID()
    // Antes de la red: sin la compra guardada no se cobra (una recarga no sabría que ya se pidió).
    try {
      saveHybridAttempt(venueId, { id: cotizacion.id, clientKey })
    } catch {
      enVuelo.current = false
      setError(t('tuPlan.d3b.sinAlmacenamiento'))
      return
    }
    aceptar.mutate({ c: cotizacion, clientKey })
  }

  const compraId = pago?.purchaseId ?? null
  const estado = useQuery({
    queryKey: ['hybrid-purchase', venueId, compraId],
    queryFn: () => hybridBilling.purchase(venueId, compraId!),
    enabled: !!compraId,
    retry: false,
    refetchInterval: query => (query.state.data && TERMINADA.includes(query.state.data.status) ? false : 10_000),
    refetchIntervalInBackground: false,
  })
  const terminada = !!estado.data && TERMINADA.includes(estado.data.status)
  useEffect(() => {
    if (compraId && terminada) {
      clearHybridAttempt(venueId, compraId)
      void refrescar()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compraId, terminada])

  if (!plan) return null

  if (requiereElegir && preview)
    return (
      <DowngradeReconcileDialog
        open
        onClose={cerrar}
        preview={preview}
        confirmLabel={t('tuPlan.d3b.compra.seguir')}
        onConfirm={keep => {
          setPersonasListas(true)
          cotizarCon({ keep })
        }}
        onSkip={() => {
          setPersonasListas(true)
          cotizarCon({})
        }}
      />
    )

  const hoy = cotizacion ? Number(cotizacion.quote.dueNow) : 0
  const credito = cotizacion ? Number(cotizacion.quote.credit) : 0
  const listo = pago?.status === 'ACTIVE' || estado.data?.status === 'COMPLETED'
  const activando = !listo && (pago?.status === 'ACTIVATION_PENDING' || PAGADA.includes(estado.data?.status ?? ''))
  const urlDePago = safePaymentUrl(pago?.paymentUrl)

  return (
    <Dialog open onOpenChange={open => !open && cerrar()}>
      <DialogContent className="sm:max-w-lg" data-tour="tu-plan-comprar">
        <DialogHeader>
          <DialogTitle>{t('tuPlan.d3b.compra.titulo', { plan: plan.planName })}</DialogTitle>
          <DialogDescription>
            {pago
              ? listo
                ? t('tuPlan.d3b.compra.listo', { plan: plan.planName })
                : activando
                  ? t('tuPlan.d3b.compra.activando')
                  : urlDePago
                    ? t('tuPlan.d3b.compra.faltaPagar')
                    : t('tuPlan.d3b.compra.registrada')
              : porDejar
                ? t('tuPlan.d3b.compra.dejarTitulo', { plan: plan.planName })
                : cotizacion
                  ? null
                  : t('tuPlan.d3b.cargando')}
          </DialogDescription>
        </DialogHeader>

        {quienSeQueda.isError && (
          <p role="alert" className="text-sm text-destructive">
            {serverMessage(quienSeQueda.error, t('tuPlan.d3b.errorGeneral'))}
          </p>
        )}

        {porDejar && !pago && (
          <div className="space-y-2 text-sm" data-tour="tu-plan-comprar-dejar">
            <p>{t('tuPlan.d3b.compra.dejaras', { lista: porDejar.map(nombreDe).join(', ') })}</p>
            <p className="text-muted-foreground">{t('tuPlan.d3b.compra.dejarExplica')}</p>
          </div>
        )}

        {cotizacion && !pago && (
          <div className="space-y-3 text-sm" data-tour="tu-plan-comprar-revisar">
            {cotizacion.quote.lines.map(line => (
              <div key={line.publicationId} className="space-y-1 rounded-xl border border-input p-3">
                <p className="font-medium">{line.name}</p>
                <HybridTermsSummary terms={line.terms} />
              </div>
            ))}
            <p className="text-base font-semibold tabular-nums">{t('tuPlan.d3b.compra.hoySeCobra', { amount: money(hoy) })}</p>
            {credito > 0 && <p className="text-muted-foreground">{t('tuPlan.d3b.compra.credito', { amount: money(credito) })}</p>}
            {cotizacion.quote.droppedFeatureCodes.length > 0 && (
              <p>{t('tuPlan.d3b.compra.dejaras', { lista: cotizacion.quote.droppedFeatureCodes.map(nombreDe).join(', ') })}</p>
            )}
            {cotizacion.aviso && <p className="text-muted-foreground">{cotizacion.aviso}</p>}
            <p className="text-muted-foreground">
              {cotizacion.paymentCard?.last4
                ? t('tuPlan.d3b.compra.conTarjeta', { last4: cotizacion.paymentCard.last4 })
                : t('tuPlan.d3b.compra.sinTarjeta')}
            </p>
          </div>
        )}

        {pago && urlDePago && !listo && !activando && (
          <div className="space-y-2 text-sm">
            <Button asChild className="w-full">
              <a href={urlDePago} target="_blank" rel="noreferrer" data-tour="tu-plan-comprar-abrir-pago">
                {t('tuPlan.d3b.compra.abrirPago')}
              </a>
            </Button>
            <p className="text-muted-foreground">{t('tuPlan.d3b.compra.seActualiza')}</p>
          </div>
        )}

        {aviso && <p className="text-sm font-medium">{aviso}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          {pago ? (
            <Button onClick={cerrar}>{t('tuPlan.d3b.cerrar')}</Button>
          ) : porDejar ? (
            <LoadingButton
              isLoading={cotizar.isPending}
              disabled={cotizar.isPending}
              onClick={() => cotizarCon({ ...seleccion, drop: porDejar })}
            >
              {t('tuPlan.d3b.compra.seguir')}
            </LoadingButton>
          ) : cotizacion ? (
            <LoadingButton isLoading={aceptar.isPending} disabled={aceptar.isPending} onClick={pagar} data-tour="tu-plan-comprar-pagar">
              {hoy > 0 ? t('tuPlan.d3b.compra.pagar', { amount: money(hoy) }) : t('tuPlan.d3b.compra.confirmar')}
            </LoadingButton>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
