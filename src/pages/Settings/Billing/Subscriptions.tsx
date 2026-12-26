// src/pages/Settings/Billing/Subscriptions.tsx
//
// "Plan y facturación → Plan" (spec 2026-09-27): one view. The plan row, all functions by area with "Tu selección",
// the contracts (whose panel also hosts the hybrid checkout) and the superadmin tools. Which server operation each
// choice opens is decided by plan/planActions.ts; this file only composes and orchestrates the dialogs.
import { useEffect, useRef, useState } from 'react'
import { usePlanOffer, useNombresDelPlan } from '@/hooks/usePlanOffer'
import type { CotizacionDeTuPlan } from '@/services/features.service'
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { useTranslation } from 'react-i18next'
import { getIntlLocale } from '@/utils/i18n-locale'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { useSocket } from '@/context/SocketContext'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useVenueDateTime } from '@/utils/datetime'
import { usePublicBasicPlan } from '@/hooks/usePublicBasicPlan'
import { planTierQueryKey, useVenuePlanTier } from '@/hooks/use-tier-feature-access'
import { Button } from '@/components/ui/button'
import { getVenuePlan, type CancellationInput, type DowngradePreview } from '@/services/features.service'
import { hybridBilling, type HybridQuoteBody } from '@/services/hybridBilling.service'
import { StaffRole } from '@/types'
import { destacadasDelGiro } from '@/config/destacadasDelGiro'
import { type TierId } from '@/config/plan-catalog'
import { CancelPlanDialog } from '@/components/billing/CancelPlanDialog'
import { DowngradeReconcileDialog } from '@/components/billing/DowngradeReconcileDialog'
import { HybridBillingPanel } from '@/components/billing/HybridBillingPanel'
import { PlanUpgradeDialog } from '@/components/billing/PlanUpgradeDialog'
import { contratacionLigada, planDePagoConcedido } from './planConcedido'
import { SuperadminBillingSection } from './components/SuperadminBillingSection'
import { FeatureGrid } from './plan/FeatureGrid'
import { PlanRow } from './plan/PlanRow'
import { SelectionSummary } from './plan/SelectionSummary'
import { CambioDeLaTarjetaDialog, type CambioDeLaTarjeta } from './plan/CambioDeLaTarjeta'
import { ComprarPlan, type PlanAComprar } from './plan/ComprarPlan'
import { PagarAhora, type DeudaDelPlan } from './plan/PagarAhora'
import { CompraAbiertaDeTuPlan } from './plan/seguimientoDeCompra'
import { TarjetaDelPlan, TarjetaEnDuda, useTarjetaPendiente, type PlanDeLaTarjeta } from './plan/TarjetaDelPlan'
import { TuPlanLibre, type AccionDeTuPlan } from './plan/TuPlanLibre'
import { modoDeTuPlan, type ModoDeTuPlan } from './plan/modoDeTuPlan'
import { dependencyIssue, serverCode, serverMessage, usePlanOperations } from './plan/usePlanOperations'
import {
  MAX_OFFERS,
  basicNotice,
  canDropWithFeatures,
  currentTarget,
  dependencyFix,
  gridMode,
  isMarkable,
  originOf,
  planOperation,
  summarizeSelection,
  type DependencyIssue,
  type PlanOperation,
  type PlanTarget,
} from './plan/planActions'

type HybridDropOperation = Extract<PlanOperation, { kind: 'HYBRID_DROP' }>
/** Re-reads of the plan after Stripe's return (waits before each, ~10 s in all) before the toast says "pending". */
const CHECKOUT_REREADS_MS = [0, 1500, 3000, 5000]
/** B2: el checkout de «Tu plan» citó una versión que ya cambió (o su comprobante venció): se vuelve a leer el plan. */
const OFERTA_CAMBIADA = ['OFFER_CHANGED', 'QUOTE_EXPIRED', 'QUOTE_INVALID', 'PLAN_NOT_ON_SALE']
type CheckoutVars = {
  tier: 'PRO' | 'PREMIUM'
  interval: 'monthly' | 'annual'
  primerCobroAnunciado?: string
  quoteToken?: string
  acceptanceId?: string
}
/**
 * B2 (b2-r7 #4): el 409 `PLAN_ACCEPTANCE_REQUIRED` trae la compra que se aceptó al convertir la demo (su respuesta se perdió). Sólo
 * se usa si es de un plan y una periodicidad conocidos.
 */
function aceptacionDelRechazo(value: unknown): Pick<CheckoutVars, 'tier' | 'interval' | 'acceptanceId'> | null {
  const details = (value as { response?: { data?: { details?: unknown } } })?.response?.data?.details as
    { acceptanceId?: unknown; tier?: unknown; interval?: unknown } | undefined
  if (!details || typeof details.acceptanceId !== 'string' || !details.acceptanceId) return null
  if (details.tier !== 'PRO' && details.tier !== 'PREMIUM') return null
  if (details.interval !== 'monthly' && details.interval !== 'annual') return null
  return { tier: details.tier, interval: details.interval, acceptanceId: details.acceptanceId }
}

export default function Subscriptions() {
  const { t, i18n } = useTranslation('billing')
  const { venueId, venue } = useCurrentVenue()
  const { can, isLoading: cargandoPermisos } = useAccess()
  const { staffInfo } = useAuth()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { socket } = useSocket()
  const { formatDate } = useVenueDateTime()
  const canRead = can('billing:subscriptions:read')
  const canManage = can('billing:subscriptions:manage')
  // hz:a3cf9914:D31 (hz:abdd85a0:D1): el portal de Stripe pone la tarjeta con que se cobra el plan: pide los dos, como su ruta.
  const canCard = canManage && can('billing:payment-methods:manage')
  const isSuperadmin = staffInfo?.role === StaffRole.SUPERADMIN

  const plan = useQuery({ queryKey: ['venuePlan', venueId], queryFn: () => getVenuePlan(venueId), enabled: !!venueId && canRead })
  const grid = useQuery({
    queryKey: ['featureGrid', venueId],
    queryFn: () => hybridBilling.featureGrid(venueId),
    enabled: !!venueId && canRead,
    retry: false,
  })
  const replacements = useQuery({
    queryKey: ['hybrid-replacements', venueId],
    queryFn: () => hybridBilling.replacements(venueId),
    enabled: !!venueId && canRead,
    staleTime: 60000,
    retry: false,
  })

  const oferta = usePlanOffer()
  // Planes libres D3a: la escalera sólo se lee si el SERVIDOR dice LIBRES (la página de hoy no hace una lectura de más), y también para
  // SUPERADMIN, demos y white-label (Codex d3 plan r1 #8).
  const libres = plan.data?.modoDelPlan === 'LIBRES'
  // Codex d3a r2 #4: la escalera se relee al entrar; la de la caché puede ser de otra versión que los precios.
  const planTier = useVenuePlanTier(venueId, canRead && libres, { fresca: true })
  // Codex d3a r1 H1: «Tu plan» (o, con datos de antes, sus precios) no se pudo releer: ni la página ni ninguna compra. r2 H1: tampoco
  // mientras «Reintentar» vuelve a leer (`falloDeCarga` lo da por bueno al reintentar, y TanStack conserva los datos de antes).
  const noLeida = (query: { isError: boolean; isPaused: boolean }) => query.isError || query.isPaused
  const sinLeer = noLeida(plan) ? plan : grid.data !== undefined && noLeida(grid) ? grid : null
  // Codex d3a r3 #3/#4: lo guardado de antes de entrar no decide nada: «Tu plan», la cuadrícula y la escalera se releen al entrar
  // (staleTime 0) y se espera lo que llegue DESPUÉS. Si esa lectura falla, `sinLeer` (o, la escalera, el aviso) lo dice.
  const [montadoEn] = useState(() => Date.now())
  const deAntes = (query: { dataUpdatedAt: number }) => query.dataUpdatedAt < montadoEn
  const releyendo = (query: { dataUpdatedAt: number; isFetching: boolean }) => deAntes(query) && query.isFetching
  const esperando = releyendo(plan) || releyendo(grid) || (libres && releyendo(planTier))
  // La oferta se publicó con la página ya abierta: «Tu plan» ya es LIBRES y los precios o la oferta pública, leídos antes, todavía no la
  // traen. Mientras se vuelven a leer se espera; si aun así falta, el aviso.
  const releyendoOferta = useIsFetching({ queryKey: ['plan-offer'], exact: true }) > 0
  const llegaLaOferta =
    libres && ((!grid.data?.planesDeLaOferta && grid.isFetching) || (oferta.estado === 'servidor' && !oferta.planes && releyendoOferta))
  // r2 H4: sin leer, no hay modo (los datos de antes no deciden nada).
  const modo: ModoDeTuPlan | null =
    plan.data && !sinLeer
      ? esperando
        ? 'CARGANDO'
        : modoDeTuPlan({
            plan: plan.data,
            grid: grid.data,
            // r5 #2 y r6 #1: una escalera cuya última lectura falló o quedó en pausa (sin conexión) tampoco decide: TanStack conserva la
            // de antes (sale el aviso con «Reintentar»).
            escalera: deAntes(planTier) || noLeida(planTier) ? undefined : planTier.escalera,
            planesPublicos: oferta.estado === 'servidor' ? oferta.planes : undefined,
            cargando: (libres && planTier.isLoading) || oferta.estado === 'cargando' || llegaLaOferta,
            escaleraReleyendo: libres && planTier.isFetching,
          })
      : null
  // Codex d3a r1 H4: una respuesta que llega después de un cambio de modo (o de una lectura fallida) no vuelve a abrir nada. r3 #1: la
  // generación sube cada vez que se cierran los diálogos, así que tampoco sigue si después vuelve la misma página.
  const modoRef = useRef(modo)
  // D3b: una tarjeta que quedó a medias (la página se cerró entre Stripe y el SERVIDOR) se revisa al entrar.
  const tarjetaPendiente = useTarjetaPendiente(venueId, modo === 'LIBRES' && canManage)
  modoRef.current = modo
  const generacion = useRef(0)
  const foto = () => `${generacion.current}:${modoRef.current}`
  const cotizadaEn = useRef('')
  const nombreDelPlan = useNombresDelPlan(plan.data?.cotizacion)
  const nombreRef = useRef(nombreDelPlan)
  nombreRef.current = nombreDelPlan
  const origin = originOf(plan.data)
  const grandfathered = plan.data?.grandfathered ?? false
  const current = currentTarget(origin)
  const [picked, setPicked] = useState<PlanTarget | null>(null)
  const target = picked ?? current
  const [marked, setMarked] = useState<string[]>([])
  // Functions (and 'PLAN') the owner chose to quote at list price after a refused dependency term (spec §5).
  const [preferList, setPreferList] = useState<string[]>([])
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'annual'>('monthly')
  const [classicRejected, setClassicRejected] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  // HYBRID keeps the operation that was reviewed: the grid stays live while the preview loads.
  const [reconcile, setReconcile] = useState<
    | { preview: DowngradePreview; purpose: 'CANCEL'; input: CancellationInput }
    | { preview: DowngradePreview; purpose: 'HYBRID'; op: HybridDropOperation }
    | null
  >(null)
  const [assistedTier, setAssistedTier] = useState<TierId | null>(null)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  // Plan Básico: «Contratar Básico» abre la compra híbrida con el Básico arriba; el botón genérico la abre sin nada.
  const [checkoutSlug, setCheckoutSlug] = useState<string | undefined>(undefined)
  // La misma compra, abierta con «Pasar a Gratis y conservar funciones».
  const [conservando, setConservando] = useState(false)
  const [error, setError] = useState<{ message: string; issue?: DependencyIssue } | null>(null)
  // Planes libres D3b: la ventana de dinero abierta desde «Tu plan» (una a la vez).
  const [comprar, setComprar] = useState<PlanAComprar | null>(null)
  const [tarjeta, setTarjeta] = useState<PlanDeLaTarjeta | null>(null)
  const [cambio, setCambio] = useState<CambioDeLaTarjeta | null>(null)
  const [deuda, setDeuda] = useState<DeudaDelPlan | null>(null)
  const abrirAccion = (accion: AccionDeTuPlan) => {
    if (accion.tipo === 'COMPRAR') setComprar(accion.plan)
    else if (accion.tipo === 'TARJETA') setTarjeta(accion.plan)
    else if (accion.tipo === 'CAMBIO') setCambio(accion.cambio)
    else if (accion.tipo === 'PASAR_A_GRATIS') {
      setConservando(true)
      setCheckoutOpen(true)
    } else setDeuda(accion.deuda)
  }
  const ops = usePlanOperations(venueId, () => {
    if (modoRef.current === 'CLASICO' && cotizadaEn.current === foto()) setCheckoutOpen(true)
  })

  const selection = {
    origin,
    grandfathered,
    target,
    marked,
    grid: grid.data,
    replacements: replacements.data,
    classicRejected,
    preferList,
    // B2: sin versión del editor no viaja, y todo es lo de hoy.
    cotizacion: plan.data?.cotizacion,
    interval: billingInterval,
    oferta,
  }
  const model = summarizeSelection({ ...selection, interval: billingInterval })
  const mode = gridMode(target, current, canDropWithFeatures(origin, replacements.data))
  const basic = basicNotice(plan.data, origin)
  // El slug del Básico publicado sólo hace falta para «Contratar Básico»; sin él la compra híbrida igual lo pone primero.
  const { plan: publicBasic } = usePublicBasicPlan(basic?.kind === 'BUY')
  const seatRule = origin.kind === 'CLASSIC' ? 'CHOOSE' : 'AUTOMATIC'

  // Stripe return (?checkout=success|cancel): the payment is acknowledged first; the plan only after a fresh read.
  const [searchParams, setSearchParams] = useSearchParams()
  const checkoutHandledRef = useRef(false)
  useEffect(() => {
    if (checkoutHandledRef.current) return
    const checkoutParam = searchParams.get('checkout')
    if (!checkoutParam) return
    checkoutHandledRef.current = true
    // D3: quedarse con el plan de una prueba regalada no cobra hoy: nunca «Pago recibido».
    const sinCobroHoy = searchParams.get('sinCobroHoy') === '1'
    if (checkoutParam === 'success') {
      toast({ title: t(sinCobroHoy ? 'plan.checkoutCardReceived' : 'plan.checkoutReceived') })
      // Stripe sends the owner back a few seconds before its webhook grants the plan: re-read a few times before
      // saying "pending", or the toast contradicts a row that shows the plan a moment later.
      void (async () => {
        let granted = false
        let plan:
          | {
              state?: string
              stripeSubscriptionId?: string | null
              trialEndsAt?: string | null
              planTier?: string | null
              tier?: string | null
              cotizacion?: CotizacionDeTuPlan | null
            }
          | undefined
        for (const wait of CHECKOUT_REREADS_MS) {
          if (wait) await new Promise(resolve => setTimeout(resolve, wait))
          await Promise.all([
            queryClient.refetchQueries({ queryKey: ['venuePlan', venueId] }),
            queryClient.refetchQueries({ queryKey: ['featureGrid', venueId] }),
          ])
          plan = queryClient.getQueryData<{
            state?: string
            stripeSubscriptionId?: string | null
            trialEndsAt?: string | null
            cotizacion?: CotizacionDeTuPlan | null
          }>(['venuePlan', venueId])
          // Con una prueba regalada el acceso ya existía: «quedó» exige la suscripción ligada.
          granted = sinCobroHoy ? contratacionLigada(plan) : planDePagoConcedido(plan?.state)
          if (granted) break
        }
        // r1 #12: «¡Bienvenido a {{plan}}!» con el plan del GET /plan que se releyó; mientras no llegue, el aviso genérico.
        const bienvenida = (leido: typeof plan) => {
          const tier = String(leido?.tier ?? leido?.planTier ?? '').toUpperCase()
          return tier === 'PRO' || tier === 'PREMIUM'
            ? // D4: el nombre de la MISMA lectura que se releyó (su cotización firmada); si no trae, el de la oferta.
              t('plan.checkoutSuccess', { plan: leido?.cotizacion?.planes?.[tier]?.displayName ?? nombreRef.current(tier) })
            : t('checkout.welcomeGeneric')
        }
        toast({
          title: sinCobroHoy
            ? granted && plan?.trialEndsAt
              ? t('plan.checkoutCardSaved', { date: formatDate(plan.trialEndsAt) })
              : t(granted ? 'plan.checkoutCardSavedNoDate' : 'plan.checkoutCardPending')
            : granted
              ? bienvenida(plan)
              : t('plan.checkoutPending'),
        })
      })()
    } else if (checkoutParam === 'cancel') {
      toast({ title: t('plan.checkoutCanceled') })
    }
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev)
        next.delete('checkout')
        next.delete('sinCobroHoy')
        return next
      },
      { replace: true },
    )
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // B2 (§17): de vuelta del portal de Stripe (?portal=tarjeta). Lo que quedó lo dice el plan VUELTO A LEER (la prueba según Stripe),
  // nunca la sola ausencia de `faltaTarjeta`; y un plan que no se pudo leer no dice nada (la página ya enseña su aviso).
  const [vueltaDelPortal, setVueltaDelPortal] = useState<number | null>(null)
  useEffect(() => {
    if (searchParams.get('portal') !== 'tarjeta') return
    setVueltaDelPortal(Date.now())
    void queryClient.invalidateQueries({ queryKey: ['venuePlan', venueId] })
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev)
        next.delete('portal')
        return next
      },
      { replace: true },
    )
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (vueltaDelPortal === null || plan.isFetching) return
    if (plan.isError) {
      setVueltaDelPortal(null)
      return
    }
    if (!plan.data || plan.dataUpdatedAt < vueltaDelPortal) return
    setVueltaDelPortal(null)
    const prueba = plan.data.cotizacion?.estadoDeLaPrueba
    const precio = (cents: number) =>
      new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(cents / 100)
    if (prueba?.estado === 'CON_TARJETA')
      toast({
        title:
          // Sin el monto de Stripe se confirma la tarjeta sin la frase del monto (revisión #3).
          prueba.montoAlTerminarCents == null
            ? t('plan.selection.cardAddedNoAmount', { last4: prueba.tarjeta?.last4 ?? '' })
            : t('plan.selection.cardAdded', { price: precio(prueba.montoAlTerminarCents), last4: prueba.tarjeta?.last4 ?? '' }),
      })
    else if (prueba?.estado === 'SIN_TARJETA') toast({ title: t('plan.selection.cardNotYet') })
    // «Terminó» sólo si el SERVIDOR lo dice. Sin la prueba, el SERVIDOR también calla cuando no pudo leer Stripe o la tarjeta
    // (revisión #2): una lectura fallida no concluye nada, así que el aviso es neutral y la página enseña lo que haya. Nunca «Listo».
    else if (prueba?.estado === 'TERMINADA') toast({ title: t('plan.selection.trialEnded') })
    else toast({ title: t('plan.selection.portalBack') })
  }, [vueltaDelPortal, plan.isFetching, plan.isError, plan.data, plan.dataUpdatedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time subscription changes refresh the plan and the grid.
  useEffect(() => {
    if (!socket || !venueId) return
    const refresh = () => {
      for (const key of ['venuePlan', 'featureGrid', 'venueFeatures', 'venueInvoices'])
        void queryClient.invalidateQueries({ queryKey: [key, venueId] })
    }
    socket.on('subscription.activated', refresh)
    socket.on('subscription.deactivated', refresh)
    return () => {
      socket.off('subscription.activated', refresh)
      socket.off('subscription.deactivated', refresh)
    }
  }, [socket, venueId, queryClient])

  // Planes libres D3a: si el modo cambia con un diálogo abierto, el diálogo se cierra y «Tu plan» se vuelve a leer (r2 H6). Una lectura
  // fallida (modo `null`) también los cierra (Codex d3a r2 H4); ésa no se relee sola: tiene su «Reintentar».
  const modoAnterior = useRef<ModoDeTuPlan | null>(null)
  useEffect(() => {
    if (modo === 'CARGANDO') return
    const antes = modoAnterior.current
    modoAnterior.current = modo
    if (antes === null || antes === modo) return
    // «La oferta cambió… No se te cobró nada»: el mensaje no se va con la página que lo enseñaba.
    if (error && modo === 'LIBRES') toast({ title: error.message })
    generacion.current += 1
    setCancelOpen(false)
    setReconcile(null)
    setAssistedTier(null)
    setCheckoutOpen(false)
    setCheckoutSlug(undefined)
    setPicked(null)
    setMarked([])
    setPreferList([])
    setError(null)
    setComprar(null)
    setTarjeta(null)
    setCambio(null)
    setDeuda(null)
    if (modo !== null) void queryClient.invalidateQueries({ queryKey: ['venuePlan', venueId] })
  }, [modo, queryClient, venueId]) // eslint-disable-line react-hooks/exhaustive-deps
  const reintentarTuPlan = () => {
    for (const queryKey of [['venuePlan', venueId], ['featureGrid', venueId], planTierQueryKey(venueId), ['plan-offer']])
      void queryClient.invalidateQueries({ queryKey })
  }

  const reset = () => {
    setPicked(null)
    setMarked([])
    setPreferList([])
    setClassicRejected(false)
    setError(null)
  }
  const pick = (tier: PlanTarget) => {
    setPicked(tier === current ? null : tier)
    // A plan change starts the selection over: marks from another mode would sit in the summary with no checkbox.
    if (tier !== target) {
      setMarked([])
      setPreferList([])
    }
    setClassicRejected(false)
    setError(null)
  }
  const toggle = (code: string) => {
    setMarked(prev => (prev.includes(code) ? prev.filter(item => item !== code) : prev.length >= MAX_OFFERS ? prev : [...prev, code]))
    // A function unmarked forgets its list choice: marked again, it starts from the cheapest offer. ('PLAN' already goes
    // with a plan change, in `pick`.)
    setPreferList(prev => prev.filter(item => item !== code))
    setError(null)
  }
  // "Cambio asistido" always asks about a paid plan: going to Gratis is about the plan being left.
  const assistedFor = (tier: PlanTarget): PlanTarget => (tier === 'FREE' ? current : tier)
  const assistTier = assistedFor(target)
  const fail = (value: unknown) => setError({ message: serverMessage(value, t('hybrid.error')), issue: dependencyIssue(value) })
  // The server refused "drop keeping functions": the spec's fallback is the plain drop at period end (§4.1).
  const fallbackDrop = () => {
    setMarked([])
    setPreferList([])
    setError(null)
    setCancelOpen(true)
  }
  // The classic checkout, and what each refusal does. Its promise settles when everything did (`review` holds its lock until then).
  const checkoutFailed = (value: unknown) => {
    const code = serverCode(value)
    if (code === 'PLAN_ABSORBE_SUELTA') return setClassicRejected(true)
    // D3: la oferta «hoy $0» caducó (quedan menos de 2 días); B2: la oferta cambió o el comprobante ya no sirve. Se dice por qué
    // (el mensaje del SERVIDOR) y se vuelve a leer el plan, sin abrir ningún pago. Si la oferta cambió, también los precios y la oferta:
    // pudo estrenar los planes nuevos.
    if (OFERTA_CAMBIADA.includes(code ?? '')) reintentarTuPlan()
    else if (code === 'COBRO_DIFERIDO_CADUCO') void queryClient.invalidateQueries({ queryKey: ['venuePlan', venueId] })
    fail(value)
  }
  const checkout = async (vars: CheckoutVars) => {
    try {
      await ops.classicCheckout.mutateAsync(vars)
    } catch (value) {
      // B2 (b2-r7 #4): la conversión de la demo confirmó y su respuesta se perdió: se retoma UNA vez esa compra aceptada.
      const aceptada = !vars.acceptanceId && serverCode(value) === 'PLAN_ACCEPTANCE_REQUIRED' ? aceptacionDelRechazo(value) : null
      if (!aceptada) return checkoutFailed(value)
      try {
        await ops.classicCheckout.mutateAsync(aceptada)
      } catch (otra) {
        checkoutFailed(otra)
      }
    }
  }
  // onError shows the failure; the promise only tells `review` when the operation settled.
  const quote = (body: HybridQuoteBody) => {
    cotizadaEn.current = foto()
    return ops.hybridQuote.mutateAsync(body, { onSuccess: reset, onError: fail }).catch(() => undefined)
  }

  // Two clicks in the same instant both got here before `busy` re-rendered and disabled the button (D4, 5-nov).
  const reviewing = useRef(false)
  const review = async (op: PlanOperation = model.operation) => {
    if (reviewing.current) return
    reviewing.current = true
    try {
      await runReview(op)
    } finally {
      reviewing.current = false
    }
  }
  const runReview = async (op: PlanOperation) => {
    setError(null)
    if (op.kind === 'ASSISTED') {
      const tier = assistedFor(op.tier)
      if (tier !== 'FREE') setAssistedTier(tier)
      return
    }
    if (op.kind === 'CLASSIC_CHECKOUT')
      return checkout({ tier: op.tier, interval: billingInterval, primerCobroAnunciado: op.firstChargeAt, quoteToken: op.quoteToken })
    // B2 (b2-r8 #7): la compra que se aceptó al convertir la demo, con SU plan y SU periodicidad.
    if (op.kind === 'TERMINAR_ACEPTACION') return checkout({ tier: op.tier, interval: op.interval, acceptanceId: op.acceptanceId })
    // B2 (§17): la tarjeta de la prueba se pone en el portal de Stripe. Si no abre, el mensaje del SERVIDOR y no se navega.
    if (op.kind === 'PORTAL_TARJETA') return canCard ? ops.cardPortal.mutateAsync().catch(value => void fail(value)) : undefined
    if (op.kind === 'PRUEBA_CON_TARJETA') return
    if (op.kind === 'FEATURES') return quote({ lines: op.lines, replaceSubscriptionIds: [], dropFeatureCodes: [] })
    if (op.kind === 'HYBRID_REPLACE')
      return quote({ lines: op.lines, replaceSubscriptionIds: op.replaceSubscriptionIds, dropFeatureCodes: op.dropFeatureCodes })
    if (op.kind === 'HYBRID_DROP') {
      const antes = foto()
      const preview = await ops.preview.mutateAsync().catch(value => void fail(value))
      if (!preview || foto() !== antes) return
      if (preview.required) return setReconcile({ preview, purpose: 'HYBRID', op })
      return quote({ lines: op.lines, replaceSubscriptionIds: op.replaceSubscriptionIds, dropFeatureCodes: op.dropFeatureCodes })
    }
    if (op.kind === 'DOWNGRADE_CLASSIC' || op.kind === 'CANCEL_CONTRACT') pedirCancelar()
  }

  // hz:126035cb:D19: sin cobrar y en la misma compra que otra función, se cancelan juntas: la ventana que las nombra está en «Tus contratos».
  const pedirCancelar = () => {
    if (!origin.unpaidRenewal?.cancelsWith.length) return setCancelOpen(true)
    const contratos = document.getElementById('hybrid-contracts')
    contratos?.scrollIntoView?.({ block: 'start' })
    contratos?.focus({ preventScroll: true })
  }

  // Same lock as `review`: two clicks on «Terminar mi Pro» in the same instant sent two downgrades (2 correos, 2 códigos
  // promocionales; full-testing 17-nov). It is held until the whole operation settles, preview included.
  const cancelling = useRef(false)
  const confirmCancel = async (input: CancellationInput) => {
    if (cancelling.current) return
    cancelling.current = true
    try {
      await runCancel(input)
    } finally {
      cancelling.current = false
    }
  }
  // El mismo candado: dos toques en «Aceptar y quedarme» daban dos avisos y dos renglones de Bitácora.
  const acceptOffer = () => {
    if (cancelling.current) return
    cancelling.current = true
    ops.offer.mutate(undefined, { onSuccess: () => setCancelOpen(false), onSettled: () => void (cancelling.current = false) })
  }
  const runCancel = async (input: CancellationInput) => {
    if (origin.kind === 'CONTRACT' && origin.contractId && origin.contractRevision != null)
      return ops.cancelContract
        .mutateAsync(
          {
            contractId: origin.contractId,
            revision: origin.contractRevision,
            input,
            unpaidName: origin.unpaidRenewal ? tierName : undefined,
          },
          {
            onSuccess: () => {
              setCancelOpen(false)
              reset()
            },
          },
        )
        .catch(() => undefined)
    const antes = foto()
    const preview = await ops.preview
      .mutateAsync()
      .catch(value => void toast({ title: serverMessage(value, t('plan.downgrade.errorToast')), variant: 'destructive' }))
    // El modo cambió (o se cerró el diálogo por una lectura fallida) mientras llegaba: esa baja ya no se manda.
    if (!preview || foto() !== antes) return
    if (preview.required) {
      setCancelOpen(false)
      return setReconcile({ preview, purpose: 'CANCEL', input })
    }
    await ops.downgrade
      .mutateAsync(
        { keep: [], input },
        {
          onSuccess: () => {
            setCancelOpen(false)
            reset()
          },
        },
      )
      .catch(() => undefined)
  }

  const confirmKeep = (keep: string[]) => {
    if (!reconcile) return
    if (reconcile.purpose === 'CANCEL')
      return ops.downgrade.mutate(
        { keep, input: reconcile.input },
        {
          onSuccess: () => {
            setReconcile(null)
            reset()
          },
        },
      )
    const { op } = reconcile
    setReconcile(null)
    quote({
      lines: op.lines,
      replaceSubscriptionIds: op.replaceSubscriptionIds,
      dropFeatureCodes: op.dropFeatureCodes,
      ...(keep.length ? { keepStaffVenueIds: keep } : {}),
    })
  }

  // The refusal's alternative: quote that line at its list, re-reviewing with the selection it produces.
  const preferListFor = (code: string) => {
    const next = [...new Set([...preferList, code])]
    setPreferList(next)
    void review(planOperation({ ...selection, preferList: next }))
  }

  const tierName = origin.tier ? nombreDelPlan(origin.tier) : ''
  const pasar = plan.data?.pasarAGratis
  const pasarAGratis =
    modo === 'LIBRES' && pasar
      ? {
          ...pasar,
          plan: pasar.planName ?? tierName,
          prueba: !pasar.planName && plan.data?.state === 'trial',
          gratis: planTier.escalera?.find(p => p.rango <= 0)?.nombre ?? nombreDelPlan('FREE'),
        }
      : null
  const until = origin.currentPeriodEnd ? formatDate(origin.currentPeriodEnd) : null
  const suspendido = origin.kind === 'CLASSIC' && plan.data?.state === 'suspended'
  const debe = suspendido || (origin.kind === 'CLASSIC' && plan.data?.state === 'past_due')
  const fin = plan.data?.gracePeriodEndsAt
  // Su mes pagado ya se acabó y no se ha cobrado: cancelar no conserva nada hasta ninguna fecha.
  const sinCobrar = !!origin.unpaidRenewal
  const graciaHasta = !suspendido && fin && new Date(fin) > new Date() ? formatDate(fin) : null
  // Every write in flight blocks every write control: quote and downgrade carry no idempotency key.
  const busy = Object.values(ops).some(op => op.isPending)

  // Sin permisos todavía, la consulta del plan está apagada y no «carga»: se pintaba «Gratis» a quien paga (hz:8c238e5b:D2).
  if (cargandoPermisos || plan.isLoading || grid.isLoading || modo === 'CARGANDO')
    return (
      <div className="p-8">
        <p>{t('loading')}</p>
      </div>
    )

  return (
    <>
      <div className="space-y-6 p-4 pb-28 sm:p-8 sm:pb-28 xl:pb-8" data-tour="plan-page">
        {sinLeer ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
          >
            <p>{t('plan.page.planError')}</p>
            {/* r2 H1: el aviso se queda mientras reintenta; su botón, ocupado. */}
            <fieldset disabled={sinLeer.isFetching} aria-busy={sinLeer.isFetching}>
              <BotonReintentar query={sinLeer} />
            </fieldset>
          </div>
        ) : modo === 'SIN_DATOS' ? (
          // Sin todas sus piezas, ningún botón de compra, ni el de hoy (r1 #6): un plan a medias podría comprar lo que no se vende.
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            data-tour="tu-plan-sin-datos"
          >
            <p>{t('tuPlan.sinDatos')}</p>
            <Button variant="outline" size="sm" onClick={reintentarTuPlan} data-tour="tu-plan-reintentar">
              {t('tuPlan.reintentar')}
            </Button>
          </div>
        ) : modo === 'LIBRES' && plan.data && grid.data && planTier.escalera && oferta.estado === 'servidor' && oferta.planes ? (
          <>
            {canManage && <CompraAbiertaDeTuPlan venueId={venueId} />}
            {canManage && <TarjetaEnDuda {...tarjetaPendiente} />}
            <TuPlanLibre
              plan={plan.data}
              grid={grid.data}
              escalera={planTier.escalera}
              planesPublicos={oferta.planes}
              nombresDeFunciones={oferta.featureNames}
              destacadas={destacadasDelGiro(oferta.destacadasPorGiro, venue?.type)}
              pasarAGratis={pasarAGratis}
              can={can}
              onAccion={abrirAccion}
              canCard={canCard}
              busy={busy}
              onCancel={pedirCancelar}
              onReactivate={() => ops.reactivate.mutate()}
              onUpdatePayment={() => ops.portal.mutate()}
              abriendoTarjeta={ops.cardPortal.isPending}
              onPonerTarjeta={() =>
                ops.cardPortal.mutate(undefined, {
                  onError: value => toast({ title: serverMessage(value, t('hybrid.error')), variant: 'destructive' }),
                })
              }
            />
            <ComprarPlan venueId={venueId} plan={comprar} onClose={() => setComprar(null)} />
            <TarjetaDelPlan
              venueId={venueId}
              plan={tarjeta}
              onClose={() => {
                setTarjeta(null)
                tarjetaPendiente.buscar()
              }}
            />
            <CambioDeLaTarjetaDialog venueId={venueId} cambio={cambio} onClose={() => setCambio(null)} />
            <PagarAhora venueId={venueId} deuda={deuda} onClose={() => setDeuda(null)} />
          </>
        ) : (
          <>
            <PlanRow
              origin={origin}
              planState={plan.data}
              grandfathered={grandfathered}
              grid={grid.data}
              replacements={replacements.data}
              classicRejected={classicRejected}
              current={current}
              selected={target}
              onSelect={pick}
              interval={billingInterval}
              onIntervalChange={setBillingInterval}
              canManage={canManage}
              canCard={canCard}
              busy={busy}
              onCancel={pedirCancelar}
              onReactivate={() => ops.reactivate.mutate()}
              onUpdatePayment={() => ops.portal.mutate()}
              preferList={preferList}
              // Apagado hasta tener el slug del Básico: sin él, la compra se abriría sin el Básico arriba.
              onBuyBasic={
                publicBasic?.slug
                  ? () => {
                      setCheckoutSlug(publicBasic.slug)
                      setCheckoutOpen(true)
                    }
                  : undefined
              }
              onEndProForBasic={() => void confirmCancel({ purpose: 'BASIC_PLAN' })}
            />
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              {grid.data ? (
                <FeatureGrid
                  entries={grid.data.entries}
                  purchasesEnabled={grid.data.purchasesEnabled}
                  mode={mode}
                  marked={marked}
                  isMarkable={entry => isMarkable(entry, mode)}
                  onToggle={toggle}
                  onPickTier={pick}
                  // Nothing in the selection changes while a write is in flight (D6, 5-nov).
                  // Suspendido: primero se paga; elegir otro plan aquí dejaba la selección sin manera de deshacerla (PlanRow la apaga).
                  canManage={canManage && !grandfathered && !busy && !suspendido}
                  target={target}
                  preferList={preferList}
                />
              ) : (
                falloDeCarga(grid) && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-3 self-start rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                  >
                    <p>{t('plan.page.gridError')}</p>
                    <BotonReintentar query={grid} />
                  </div>
                )
              )}
              {/* Outside the grid guard: the classic checkout and the drop need no grid (spec §4.1 falls back to ASSISTED). */}
              <SelectionSummary
                model={model}
                interval={billingInterval}
                seatRule={seatRule}
                canManage={canManage}
                canCard={canCard}
                busy={busy}
                abriendoTarjeta={ops.cardPortal.isPending}
                error={error?.message ?? null}
                dependency={error?.issue ? dependencyFix(error.issue, selection) : null}
                onPreferList={preferListFor}
                cotizacion={plan.data?.cotizacion}
                onReview={() => void review()}
                onPickTier={pick}
                onAssisted={assistTier !== 'FREE' ? () => setAssistedTier(assistTier) : undefined}
                onFallbackDrop={model.operation.kind === 'HYBRID_DROP' ? fallbackDrop : undefined}
              />
            </div>
          </>
        )}
        {/* Codex d3a r1 H1: sólo con el modo decidido y «Tu plan» leído; cargando o con error, ninguna compra. */}
        {!sinLeer && (modo === 'CLASICO' || modo === 'LIBRES') && (
          <HybridBillingPanel
            key={venueId}
            venueId={venueId}
            checkoutOpen={checkoutOpen}
            onCheckoutOpenChange={open => {
              setCheckoutOpen(open)
              if (!open) setCheckoutSlug(undefined)
              // Su propio botón abre la compra de siempre.
              else setConservando(false)
            }}
            initialSlug={checkoutSlug}
            canRead={canRead}
            canManage={canManage}
            timezone={venue?.timezone ?? 'America/Mexico_City'}
            // Con planes libres el plan se elige en «Tu plan»: aquí sólo las funciones sueltas.
            soloFunciones={modo === 'LIBRES'}
            pasarAGratis={pasarAGratis}
            conservando={conservando}
          />
        )}
        {isSuperadmin && <SuperadminBillingSection venueId={venueId} venueName={venue?.name} planState={plan.data} />}
      </div>

      {/* r2 H4: con «Tu plan» sin leer, ningún diálogo de la página clásica (el efecto de arriba además los cierra). */}
      <PlanUpgradeDialog tier={sinLeer ? null : assistedTier} title={t('plan.selection.assisted')} onClose={() => setAssistedTier(null)} />
      <CancelPlanDialog
        // Releída tras perder la respuesta: si el contrato ya no está, no queda qué cancelar.
        open={cancelOpen && !sinLeer && origin.kind !== 'NONE'}
        onOpenChange={setCancelOpen}
        target={{
          kind: 'PLAN',
          tierName,
          until: sinCobrar ? null : debe ? graciaHasta : until,
          owes: debe || sinCobrar,
          classic: origin.kind === 'CLASSIC',
          retentionOfferEligible: plan.data?.retentionOfferEligible ?? false,
        }}
        seatNotice={seatRule}
        pending={ops.preview.isPending || ops.downgrade.isPending || ops.cancelContract.isPending}
        onConfirm={input => void confirmCancel(input)}
        onAcceptOffer={acceptOffer}
        offerPending={ops.offer.isPending}
      />
      {reconcile && !sinLeer && (
        <DowngradeReconcileDialog
          open
          onClose={() => setReconcile(null)}
          preview={reconcile.preview}
          currentPeriodEnd={reconcile.purpose === 'CANCEL' && !debe ? origin.currentPeriodEnd : null}
          onConfirm={confirmKeep}
          pending={ops.downgrade.isPending || ops.hybridQuote.isPending}
          confirmLabel={reconcile.purpose === 'HYBRID' ? t('plan.downgrade.payCta') : undefined}
          onSkip={reconcile.purpose === 'HYBRID' ? () => confirmKeep([]) : undefined}
        />
      )}
    </>
  )
}
