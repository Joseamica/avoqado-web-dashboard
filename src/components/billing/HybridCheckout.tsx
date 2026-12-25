import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { salesWhatsAppLink } from '@/config/plan-catalog'
import { FUNCIONES_PROXIMAMENTE } from '@/config/plan-comparison'
import { FeatureGrid } from '@/pages/Settings/Billing/plan/FeatureGrid'
import { isMarkable } from '@/pages/Settings/Billing/plan/planActions'
import { enRevision, HablarDeLaCompra } from '@/pages/Settings/Billing/plan/seguimientoDeCompra'
import { dependencyIssue } from '@/pages/Settings/Billing/plan/usePlanOperations'
import { DowngradeReconcileDialog } from './DowngradeReconcileDialog'
import { esDePlan } from './esDePlan'
import { FeatureCatalogBrowser } from './FeatureCatalogBrowser'
import { HybridCartBar } from './HybridCartBar'
import { getDowngradePreview, type DowngradePreview, type PasarAGratisConNombres } from '@/services/features.service'
import {
  hybridBilling,
  type FeatureGridEntry,
  type FeatureGridOffer,
  type HybridOffer,
  type HybridPurchase,
  type HybridTerms,
  type HybridPayment,
} from '@/services/hybridBilling.service'
import {
  captureHybridOffer,
  readHybridOffer,
  saveHybridAttempt,
  readHybridAttempt,
  clearHybridAttempt,
  readHybridDraft,
  saveHybridDraft,
  clearHybridDraft,
} from '@/lib/hybridIntent'
import { getConnectionStatus, subscribeToConnection } from '@/api'
import { useDebounce } from '@/hooks/useDebounce'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { sinIva } from '@/lib/sinIva'
import { getIntlLocale } from '@/utils/i18n-locale'

export function HybridTermsSummary({ terms, showRenewal = true }: { terms: HybridTerms; showRenewal?: boolean }) {
  const { t, i18n } = useTranslation('billing')
  const price = (value: number) => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(value)
  return (
    <div className="space-y-1">
      <p className="font-semibold tabular-nums">
        {t(terms.interval === 'YEARLY' ? 'hybrid.yearly' : 'hybrid.monthly', { price: price(terms.price) })}
      </p>
      {showRenewal && (
        <p className="text-sm text-muted-foreground">
          {terms.renewal.kind === 'REPRICE'
            ? t('hybrid.reprice', { count: terms.promotionCycles, price: price(terms.renewal.price) })
            : terms.renewal.kind === 'END'
              ? t('hybrid.end', { count: terms.promotionCycles })
              : t(terms.interval === 'YEARLY' ? 'hybrid.sameYearly' : 'hybrid.same')}
        </p>
      )}
    </div>
  )
}
/** Los renglones de la cuenta: su texto, su importe y si va con signo. */
const renglones = (quote: HybridPurchase['quote']): [string, number, boolean?][] => {
  const saldo = Number(quote.existingBalance) // Como en Stripe: negativo = a favor.
  const todos: [string, number, boolean?][] = [
    // Planes libres: una cotización sólo de planes por año dice «precio anual inicial» (Codex D1 plan r1 #3).
    [quote.lines.every(line => line.terms.interval === 'YEARLY') ? 'totalYearly' : 'total', Number(quote.total)],
    ['credit', -Number(quote.credit), true],
    [saldo > 0 ? 'balanceDue' : 'balance', saldo, true],
    ['due', Number(quote.dueNow)],
    ['creditAfter', Number(quote.creditBalanceAfter)],
  ]
  return todos.filter(([label, importe]) => label === 'due' || importe !== 0)
}
const finished = (status: string) => ['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(status)
const onlineSnapshot = () => getConnectionStatus().isOnline
export const safePaymentUrl = (value?: string | null) => {
  try {
    const url = new URL(value ?? '')
    return url.protocol === 'https:' && ['invoice.stripe.com', 'pay.stripe.com'].includes(url.hostname) ? url.href : null
  } catch {
    return null
  }
}

/** La oferta de una función de la cuadrícula, como renglón del mismo carrito: la misma publicación es el mismo `id`. */
const ofertaDeLaCuadricula = (offer: FeatureGridOffer, name: string): HybridOffer => ({
  id: offer.publicationId,
  name,
  slug: '',
  definition: {
    schemaVersion: 1,
    kind: 'FEATURES',
    featureCodes: offer.includedFeatureCodes,
    terms: {
      currency: 'MXN',
      interval: 'MONTHLY',
      price: offer.price,
      taxIncluded: true,
      promotionCycles: offer.promotionCycles,
      renewal: offer.renewal === 'REPRICE' ? { kind: 'REPRICE', price: offer.renewalPrice } : { kind: offer.renewal },
    },
  },
  includedFeatureCodes: offer.includedFeatureCodes,
  purchaseAvailable: true,
  placesRemaining: null,
  endsAt: null,
})

/** The same published-offer checkout serves onboarding and existing venues. All charges come from the saved server quote. */
export function HybridCheckout({
  venueId,
  onCompleted,
  onClose,
  initialSlug,
  timezone = 'America/Mexico_City',
  sinPlanes = false,
  pasarAGratis = null,
  conservando = false,
}: {
  venueId: string
  onCompleted?: (purchaseId: string) => void | Promise<void>
  /** Quien lo abre en una ventana pasa cómo cerrarla: con la lista vacía o si un plan ya las trae, el aviso trae su salida a los planes. */
  onClose?: (planId?: string) => void
  initialSlug?: string
  timezone?: string
  /**
   * Planes libres D3a: el plan se elige en «Tu plan». Una oferta de plan se ve con su aviso y su botón apagado (la lista no se filtra:
   * su total sigue siendo el del SERVIDOR), y una selección guardada vuelve sin el plan. Arriba van las funciones con precio que puede
   * agregar hoy. Sin él, la compra de hoy.
   */
  sinPlanes?: boolean
  /** Con `sinPlanes`: el plan que puede dejar por funciones. Va siempre, para nombrarlo en una cotización retomada al recargar. */
  pasarAGratis?: PasarAGratisConNombres | null
  /** Se abrió con «Pasar a Gratis y conservar funciones»: lo que se marca reemplaza su plan (CAMBIAR) o se elige en sus 3 días (ELEGIR). */
  conservando?: boolean
}) {
  const { t, i18n } = useTranslation('billing')
  const client = useQueryClient()
  const online = useSyncExternalStore(subscribeToConnection, onlineSnapshot, () => true)
  const [slug] = useState(() => {
    captureHybridOffer()
    return initialSlug ?? readHybridOffer()
  })
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const q = useDebounce(search, 300)
  // La selección guardada es la de la compra de siempre: al conservar funciones no se lee ni se pisa.
  const [draft] = useState(() => (conservando ? null : readHybridDraft(venueId)))
  const [restored, setRestored] = useState(!draft?.lines.length)
  const [draftSaveFailed, setDraftSaveFailed] = useState(false)
  const [cart, setCart] = useState<{ offer: HybridOffer; codes: string[] }[]>([])
  const [replace, setReplace] = useState<string[]>(() => (conservando && pasarAGratis?.subscriptionId ? [pasarAGratis.subscriptionId] : []))
  const [drop, setDrop] = useState<string[]>([])
  const [purchase, setPurchase] = useState<HybridPurchase | null>(null)
  // Abierta para conservar funciones no retoma sola lo que ya estaba (Opus r1 #1): la guardada en el navegador (una cotización sin aceptar
  // o una compra terminada) no se lee, y una abierta se nombra antes. `seguida`: la que cotizó aquí, o la que eligió seguir.
  const [attemptId, setAttemptId] = useState(() => (conservando ? null : (readHybridAttempt(venueId)?.id ?? null)))
  const [seguida, setSeguida] = useState<string | null>(null)
  const [payment, setPayment] = useState<HybridPayment | null>(null)
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const alertRef = useRef<HTMLDivElement>(null)
  // The alert sits above the offer list; the review button is far below it, so bring the reason into view.
  useEffect(() => {
    if (error) alertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [error])
  // Otra selección es otra cotización: su aviso se va. Con una compra a la vista, `error` es de ella, y el borrador puede llegar tarde.
  useEffect(() => {
    if (!purchase) setError(null)
  }, [cart, replace, drop, purchase])
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  // 🔴 B2 (b2-r9 #6): the list, the linked offer and the saved cart are read again EVERY time the checkout opens (`staleTime: 0`,
  // `refetchOnMount: 'always'`). A read from under a minute ago in the cache no longer counts: a new version of the plan offers
  // can take the Básico off sale in between, and buying from the old read would only meet the server's 409. Fresher on purpose
  // (bounded-data rule exception): three small public reads per opening.
  const restore = useQuery({
    queryKey: ['hybrid-draft', venueId, draft],
    queryFn: ({ signal }) =>
      Promise.all(
        draft!.lines.map(async line => {
          const offer = await hybridBilling.offer(line.slug, signal)
          if (offer.id !== line.id || !offer.purchaseAvailable) throw new Error('Publication changed')
          return { offer, codes: line.codes }
        }),
      ),
    enabled: !restored,
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  })
  useEffect(() => {
    // Only the FRESH read restores the cart: an old cached success would put back an offer that is no longer for sale.
    if (!restored && restore.data && restore.isSuccess && restore.isFetchedAfterMount) {
      // Codex d3a r1 H2: sin planes, la selección guardada vuelve sin el plan (ni el Básico) y sin reemplazar ninguna suscripción.
      setCart(sinPlanes ? restore.data.filter(row => !esDePlan(row.offer)) : restore.data)
      setReplace(sinPlanes ? [] : (draft?.replace ?? []))
      setDrop(sinPlanes ? [] : (draft?.drop ?? []))
      setRestored(true)
    }
  }, [restore.data, restore.isSuccess, restore.isFetchedAfterMount, restored, draft, sinPlanes])
  useEffect(() => {
    if (!restored || purchase || conservando) return
    try {
      // ponytail: el borrador se restaura por `slug` y una función de la cuadrícula no tiene: cerrar la ventana pierde esas marcas (como
      // salir de la página de hoy). Si molesta, se guardan por código y se buscan en la cuadrícula al volver.
      const lines = cart.filter(row => row.offer.slug).map(row => ({ id: row.offer.id, slug: row.offer.slug, codes: row.codes }))
      saveHybridDraft(venueId, { lines, replace, drop })
      setDraftSaveFailed(false)
    } catch {
      setDraftSaveFailed(true)
    }
  }, [venueId, cart, replace, drop, restored, purchase, conservando])
  const current = useQuery({ queryKey: ['hybrid-current', venueId], queryFn: () => hybridBilling.current(venueId), retry: false })
  const status = useQuery({
    queryKey: ['hybrid-purchase', venueId, attemptId],
    queryFn: () => hybridBilling.purchase(venueId, attemptId!),
    enabled: !!attemptId,
    retry: false,
    refetchInterval: query =>
      query.state.data && !finished(query.state.data.status) && query.state.data.status !== 'QUOTED' ? 10000 : false,
    refetchIntervalInBackground: false,
  })
  useEffect(() => {
    if (current.data) {
      setPurchase(current.data)
      setAttemptId(current.data.id)
    }
  }, [current.data])
  useEffect(() => {
    if (status.data?.id === attemptId && (!current.data || (current.data.id === attemptId && status.data.status !== 'QUOTED')))
      setPurchase(status.data)
  }, [status.data, attemptId, current.data])
  const refreshCurrent = current.refetch,
    refreshStatus = status.refetch
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key !== `avq_hybrid_attempt_v1:${venueId}`) return
      void refreshCurrent()
      if (attemptId) void refreshStatus()
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [venueId, attemptId, refreshCurrent, refreshStatus])
  const offers = useQuery({
    queryKey: ['hybrid-offers', q, page],
    queryFn: ({ signal }) => hybridBilling.offers({ page, pageSize: 6, q: q || undefined }, signal),
    enabled: !purchase,
    staleTime: 0,
    refetchOnMount: 'always',
    placeholderData: keepPreviousData,
    retry: false,
  })
  const linked = useQuery({
    queryKey: ['hybrid-offer', slug],
    queryFn: ({ signal }) => hybridBilling.offer(slug!, signal),
    enabled: !!slug && !purchase,
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
  })
  // Con su propia clave: si la relectura de `['featureGrid', venueId]` falla, la página deja de pintar «Tu plan» y cierra esta ventana
  // antes de que su aviso se vea. Lo que invalida aquella clave también alcanza a ésta (es su prefijo).
  const grid = useQuery({
    queryKey: ['featureGrid', venueId, 'compra'],
    queryFn: () => hybridBilling.featureGrid(venueId),
    enabled: sinPlanes && !purchase,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    retry: false,
  })
  // Until the list (and the linked offer, if any) have been read since this opening, what shows may be the old cached read:
  // nothing is picked or reviewed from it. Only the FIRST read counts (M3): after it, a page change or a search keeps showing
  // the previous fresh page (`keepPreviousData`) with its buttons on, instead of flickering them off on every key.
  const freshSinceOpening = offers.isFetchedAfterMount && (!slug || linked.isFetchedAfterMount)
  const [readSinceOpening, setReadSinceOpening] = useState(false)
  useEffect(() => {
    if (freshSinceOpening) setReadSinceOpening(true)
  }, [freshSinceOpening])
  const reading = !readSinceOpening && !freshSinceOpening
  // 🔴 b2-r8 #8: the Básico an editor version took off sale (its `basicPlan` marker, the SERVIDOR's `isBasicPlanDefinition`) is
  // not put first and cannot be picked; the link says it is no longer available. ANY other offer with `purchaseAvailable: false`
  // (a promotion whose parent list was paused) is still put first with its button off, as today (b2-r9 #9).
  const retiredBasic =
    !!linked.data && (linked.data.definition as { basicPlan?: unknown }).basicPlan === true && !linked.data.purchaseAvailable
  const shownLinked = retiredBasic ? null : (linked.data ?? null)
  const linkedStatus = (linked.error as { response?: { status?: number } } | null)?.response?.status
  const replacements = useQuery({
    queryKey: ['hybrid-replacements', venueId],
    queryFn: () => hybridBilling.replacements(venueId),
    // También con la cotización a la vista: dice qué se sigue cobrando aparte.
    enabled: !purchase || purchase.status === 'QUOTED',
    staleTime: 60000,
    retry: false,
  })
  const visible = useMemo(
    () => [...(shownLinked ? [shownLinked] : []), ...(offers.data?.items.filter(offer => offer.id !== linked.data?.id) ?? [])],
    [shownLinked, linked.data, offers.data],
  )
  const included = [
    ...new Set([
      ...(replacements.data?.standaloneFeatureCodes ?? ['CHATBOT']),
      ...(replacements.data?.items.filter(item => !replace.includes(item.subscriptionId)).flatMap(item => item.featureCodes) ?? []),
      // A plan or a single-feature offer in the cart already brings its features: a bundle never charges them again.
      ...cart.filter(row => row.offer.definition.kind !== 'CHOICE_BUNDLE').flatMap(row => row.offer.includedFeatureCodes),
    ]),
  ]
  const effectiveCart = cart.map(row => ({ ...row, codes: row.codes.filter(code => !included.includes(code)) }))
  const purchasedCodes = [
    ...new Set(effectiveCart.flatMap(row => (row.offer.definition.kind === 'CHOICE_BUNDLE' ? row.codes : row.offer.includedFeatureCodes))),
  ]
  const leaving = [
    ...new Set(replacements.data?.items.filter(item => replace.includes(item.subscriptionId)).flatMap(item => item.featureCodes) ?? []),
  ].filter(code => !included.includes(code) && !purchasedCodes.includes(code))
  const feature = (code: string) => t(`hybrid.featureNames.${code}`, { defaultValue: code })
  const rowCodes = (row: { offer: HybridOffer; codes: string[] }) =>
    row.offer.definition.kind === 'CHOICE_BUNDLE' ? row.codes : row.offer.includedFeatureCodes
  // The server refuses to charge a feature twice; say it on the card, before «Revisar cotización».
  const conflict = (offer: HybridOffer) => {
    if (sinPlanes && esDePlan(offer)) return t('hybrid.planEnTuPlan')
    if (offer.definition.kind === 'CHOICE_BUNDLE' || cart.some(row => row.offer.id === offer.id)) return null
    const clash = cart.find(row => rowCodes(row).some(code => offer.includedFeatureCodes.includes(code)))
    if (clash) return t('hybrid.inCart', { offer: clash.offer.name })
    const owned = offer.definition.kind === 'FEATURES' ? offer.includedFeatureCodes.filter(code => included.includes(code)) : []
    return owned.length ? t('hybrid.owned', { features: owned.map(feature).join(' · ') }) : null
  }
  // Sólo lo leído desde que se abrió la ventana: un precio viejo no se enseña. Con las compras cerradas nadie trae oferta: se ven las que
  // no tiene, sin precio ni casilla.
  const cuadricula = grid.isSuccess && grid.isFetchedAfterMount ? grid.data : null
  const funciones = cuadricula?.entries.filter(entry => !FUNCIONES_PROXIMAMENTE.includes(entry.featureCode ?? '')) ?? []
  const modoDeLaCuadricula = conservando ? 'DROP' : 'ADD'
  const agregables = funciones.filter(entry =>
    cuadricula?.purchasesEnabled
      ? isMarkable(entry, modoDeLaCuadricula)
      : entry.offering === 'CONFIGURABLE' && entry.access.source === 'NONE',
  )
  const yaLasTrae = funciones.every(
    entry => entry.offering !== 'CONFIGURABLE' || ['PLAN', 'FREE', 'GRANDFATHERED'].includes(entry.access.source),
  )
  const enElCarrito = (id?: string) => cart.some(row => row.offer.id === id)
  const motivo = (entry: FeatureGridEntry) => (entry.offer ? conflict(ofertaDeLaCuadricula(entry.offer, entry.id)) : null)
  const alternar = (offer: HybridOffer) =>
    setCart(rows =>
      rows.some(row => row.offer.id === offer.id) ? rows.filter(row => row.offer.id !== offer.id) : [...rows, { offer, codes: [] }],
    )
  // «No hay» sólo se dice con la lista (y la oferta de la liga) ya leída, y nunca de una búsqueda.
  const sinPromociones = sinPlanes && !search && !q && freshSinceOpening && offers.isSuccess && !offers.isPlaceholderData && !visible.length
  const leyendoPromociones = offers.data === undefined && !falloDeCarga(offers)
  const incomplete = effectiveCart.find(
    row => row.offer.definition.kind === 'CHOICE_BUNDLE' && row.codes.length !== row.offer.definition.choiceCount,
  )
  const total = cart.reduce((sum, row) => sum + row.offer.definition.terms.price, 0)
  // El plan más barato, al mes, que ya trae todo lo que lleva. El suyo no se sugiere (`suVersion`): si la versión de hoy trae más que la
  // que contrató, en «Tu plan» no lo puede elegir. Ni uno que le quite algo de lo que su plan le da. `included` no sirve para eso: trae
  // siempre lo que es gratis para todos (CHATBOT), que los planes no enlistan; y lo que compró aparte lo conserva.
  const deSuPlan = (cuadricula?.entries ?? []).filter(entry => entry.access.source === 'PLAN').map(entry => entry.featureCode)
  // Al conservar funciones ya decidió dejar su plan: sólo se le dice el que cuesta lo mismo o menos que lo que marcó, también el suyo.
  const planQueLasTrae = purchasedCodes.length
    ? Object.entries(cuadricula?.planesDeLaOferta ?? {})
        .filter(([llave, plan]) => !llave.endsWith(':YEARLY') && !plan.fueraDeVenta && !plan.oculto && plan.price > 0)
        .filter(([, plan]) => conservando || !plan.suVersion)
        .map(([id, plan]) => ({ ...plan, ...(plan.suVersion ?? {}), id }))
        .filter(plan => [...purchasedCodes, ...(conservando ? [] : deSuPlan)].every(code => plan.includedFeatureCodes.includes(code)))
        .filter(plan => !conservando || plan.price <= total)
        .sort((a, b) => a.price - b.price)[0]
    : undefined
  const deMas = planQueLasTrae ? planQueLasTrae.includedFeatureCodes.length - purchasedCodes.length : 0
  const valid =
    cart.length > 0 &&
    effectiveCart.every(row => row.offer.definition.kind !== 'CHOICE_BUNDLE' || row.codes.length === row.offer.definition.choiceCount) &&
    (conservando || leaving.every(code => drop.includes(code)))
  const fail = (value: unknown) => {
    // La que necesita se la da su prueba, una cortesía o un prepago: no sale en la lista, y «agrégalo o consérvalo» no tiene salida.
    // Sin fecha: `requiredUntil` es hasta cuándo dura la que compra, no cuándo termina la que ya tiene.
    const falta = sinPlanes ? dependencyIssue(value) : undefined
    setError(
      falta?.unit?.kind === 'RETAINED' && purchasedCodes.includes(falta.featureCode)
        ? t('hybrid.terminaAntes', { dependiente: feature(falta.featureCode), requerida: feature(falta.requiredFeatureCode) })
        : ((value as { response?: { data?: { message?: string } } })?.response?.data?.message ?? t('hybrid.error')),
    )
  }
  // Every button here goes through `run`. `busy` only disables them after the next render, so two clicks in the same
  // instant both got through: a double click on «Aceptar y pagar» sent two accepts, and the 409 of the second showed
  // in red beside «Tu compra está activa» (re-prueba 18-nov).
  const enVuelo = useRef(false)
  const action = useMutation({
    mutationFn: async (work: () => Promise<void>) => {
      setError(null)
      await work()
    },
    onError: fail,
    onSettled: () => {
      enVuelo.current = false
    },
  })
  const run = (work: () => Promise<void>) => {
    if (enVuelo.current) return
    enVuelo.current = true
    action.mutate(work)
  }
  const busy = action.isPending || !online || (!restored && !purchase)
  // Quién se queda en Gratis si hay personas de más: se elige antes de cotizar, sólo si esta compra termina su plan. En sus 3 días no:
  // vale lo que eligió al quitar su tarjeta.
  const [quien, setQuien] = useState<DowngradePreview | null>(null)
  const review = (seQuedan?: string[]) =>
    run(async () => {
      if (conservando && replace.length && !seQuedan) {
        const vista = await getDowngradePreview(venueId)
        if (vista.required) return setQuien(vista)
      }
      const result = await hybridBilling.quote(venueId, {
        lines: effectiveCart.map(row => ({ publicationId: row.offer.id, selectedFeatureCodes: row.codes })),
        replaceSubscriptionIds: replace,
        dropFeatureCodes: conservando ? leaving : leaving.filter(code => drop.includes(code)),
        ...(seQuedan?.length ? { keepStaffVenueIds: seQuedan } : {}),
      })
      saveHybridAttempt(venueId, { id: result.id, clientKey: crypto.randomUUID() })
      setAttemptId(result.id)
      setSeguida(result.id)
      setPurchase(result)
      setConsent(false)
      setPayment(null)
    })
  const accept = () =>
    run(async () => {
      if (!purchase || !consent || new Date(purchase.quoteExpiresAt).getTime() <= Date.now()) return
      const old = readHybridAttempt(venueId)
      const attempt = old?.id === purchase.id ? old : { id: purchase.id, clientKey: crypto.randomUUID() }
      saveHybridAttempt(venueId, attempt) // durable BEFORE the first potentially billable request
      try {
        const result = await hybridBilling.accept(venueId, purchase.id, { quoteHash: purchase.quoteHash, clientKey: attempt.clientKey })
        setPayment(result)
      } finally {
        setAttemptId(purchase.id)
        void client.invalidateQueries({ queryKey: ['hybrid-current', venueId] })
        void client.invalidateQueries({ queryKey: ['hybrid-purchase', venueId, purchase.id] })
      }
    })
  const resume = () =>
    run(async () => {
      if (!purchase) return
      setSeguida(purchase.id)
      setPayment(await hybridBilling.resume(venueId, purchase.id))
      await status.refetch()
      await current.refetch()
    })
  const clear = () => {
    if (purchase) clearHybridAttempt(venueId, purchase.id)
    setPurchase(null)
    setAttemptId(null)
    setPayment(null)
    setConsent(false)
    void current.refetch()
    void replacements.refetch()
  }
  const cancelarYElegir = () =>
    run(async () => {
      try {
        await hybridBilling.cancel(venueId, purchase!.id)
      } catch (falla) {
        // Se pudo pagar mientras tanto, o la respuesta se perdió: se relee antes de decirlo.
        await Promise.all([status.refetch(), current.refetch()])
        throw falla
      }
      clear()
    })
  const money = (value: string) =>
    new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(Number(value))
  const date = (value: string) =>
    new Intl.DateTimeFormat(getIntlLocale(i18n.language), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone,
    }).format(new Date(value))
  const recoveryError = current.isError || (attemptId && status.isError)
  // Se perdió la respuesta, pero la relectura ya dice que terminó: «retoma el mismo intento» la contradice. Un motivo del SERVIDOR sí se ve.
  const aviso = purchase && finished(purchase.status) && error === t('hybrid.error') ? null : error
  const paymentUrl = safePaymentUrl(payment?.paymentUrl)
  // The one-click Básico: the saved card already paid the first invoice; nothing to open, delivery follows. Also after a
  // reload, when only the purchase says it (PAID / DELIVERING): «activando», never «Cancelar este intento».
  const paid = payment?.status === 'ACTIVATION_PENDING' || purchase?.status === 'PAID' || purchase?.status === 'DELIVERING'
  const nombres = purchase?.quote.lines.map(line => line.name).join(', ') ?? ''
  const revision = !!purchase && enRevision(purchase)
  const yaEstaba =
    conservando && !!purchase && purchase.status !== 'QUOTED' && !finished(purchase.status) && (purchase.id !== seguida || revision)
  const reviewExpired = purchase && new Date(purchase.quoteExpiresAt).getTime() <= now
  // Codex d3a r1 H3: una cotización sin aceptar que trae un plan (o cobra la tarjeta guardada del Básico o del apunte) no se paga aquí. La
  // que cambia su plan por funciones sí (hz:e5b93316:D6). Una compra ya aceptada se retoma: su pago ya empezó.
  const cotizacionDePlan =
    sinPlanes &&
    purchase?.status === 'QUOTED' &&
    (!!purchase.quote.paymentMethodId || purchase.quote.lines.some(line => line.kind === 'PLAN' || !!line.planId))
  const terminaSuPlan = !!pasarAGratis?.subscriptionId && !!purchase?.quote.replaces.includes(pasarAGratis.subscriptionId)
  const lista = (codes: string[]) =>
    codes
      .filter(code => !FUNCIONES_PROXIMAMENTE.includes(code))
      .map(feature)
      .join(' · ')
  // Lo que ya compró suelto y esta compra no toca: otra suscripción, otro cobro.
  const aparte =
    terminaSuPlan || pasarAGratis?.como === 'ELEGIR'
      ? lista(
          (replacements.data?.items ?? [])
            .filter(item => !purchase?.quote.replaces.includes(item.subscriptionId))
            .flatMap(item => item.featureCodes),
        )
      : ''
  // Un renglón por cosa que va a pasar, antes de pagar.
  const avisosDeLaCotizacion =
    sinPlanes && purchase?.status === 'QUOTED' && !cotizacionDePlan
      ? [
          terminaSuPlan && t('tuPlan.conservar.terminaAlPagar', { plan: pasarAGratis?.plan }),
          purchase.quote.seSumaAlSiguiente && t('tuPlan.conservar.seSuma', { amount: money(purchase.quote.seSumaAlSiguiente) }),
          Number(purchase.quote.creditBalanceAfter) > 0 && t('tuPlan.conservar.saldo'),
          purchase.paymentCard?.last4 && t('tuPlan.d3b.compra.tarjetaDespues', { last4: purchase.paymentCard.last4 }),
          aparte && t('tuPlan.conservar.aparte', { lista: aparte }),
        ].filter(Boolean)
      : []
  const plazos = pasarAGratis && {
    plan: pasarAGratis.plan,
    termina: pasarAGratis.termina ? date(pasarAGratis.termina) : null,
    hasta: pasarAGratis.eligeHasta ? date(pasarAGratis.eligeHasta) : null,
    cambia: pasarAGratis.cambiaHasta ? date(pasarAGratis.cambiaHasta) : null,
    context: pasarAGratis.prueba ? 'prueba' : undefined,
  }
  // Cómo usar su plan hasta el final: con un plan nuevo, los 3 días de después; uno de antes se apaga en su hora.
  const hastaElFinal = plazos?.hasta
    ? pasarAGratis?.seRenueva
      ? 'oQuitaTuTarjeta'
      : 'oEspera'
    : pasarAGratis?.seRenueva
      ? 'seCobra'
      : 'seApaga'
  return (
    <section className="mx-auto max-w-5xl space-y-6 pb-6" data-tour="hybrid-checkout">
      {!restored &&
        (restore.isError ? (
          <div role="alert" className="space-y-3">
            <p>{t('hybrid.restoreChanged')}</p>
            <Button onClick={() => void restore.refetch()}>{t('catalog.retry')}</Button>
            <Button
              variant="outline"
              onClick={() => {
                clearHybridDraft(venueId)
                setRestored(true)
              }}
            >
              {t('hybrid.back')}
            </Button>
          </div>
        ) : (
          <p role="status">{t('catalog.loading')}</p>
        ))}
      {draftSaveFailed && <p role="alert">{t('hybrid.draftSaveFailed')}</p>}
      {!online && (
        <p role="status" className="rounded-xl bg-muted p-4">
          {t('hybrid.offline')}
        </p>
      )}
      {(aviso || recoveryError) && (
        <div ref={alertRef} role="alert" className="space-y-2 rounded-xl border border-destructive p-4">
          <p>{aviso ?? t('hybrid.error')}</p>
          {recoveryError && (
            <Button
              variant="outline"
              onClick={() => {
                void current.refetch()
                if (attemptId) void status.refetch()
              }}
            >
              {t('catalog.retry')}
            </Button>
          )}
        </div>
      )}
      {purchase ? (
        <>
          {purchase.status === 'COMPLETED' ? (
            <div className="space-y-4 rounded-2xl border border-input p-6">
              <h2 className="text-2xl font-semibold">{t('hybrid.completed')}</h2>
              {conservando && <p className="font-medium">{nombres}</p>}
              <p>{t('hybrid.activation')}</p>
              <Button
                disabled={busy}
                data-tour="hybrid-completed-continue"
                onClick={() =>
                  onCompleted
                    ? run(async () => {
                        await onCompleted(purchase.id)
                        clearHybridAttempt(venueId, purchase.id)
                        clearHybridDraft(venueId)
                      })
                    : clear()
                }
              >
                {t('hybrid.continue')}
              </Button>
            </div>
          ) : finished(purchase.status) ? (
            <div className="space-y-4">
              <p>{t('hybrid.closed')}</p>
              <Button onClick={clear}>{t('hybrid.back')}</Button>
            </div>
          ) : yaEstaba ? (
            <div className="space-y-4 rounded-2xl border border-input p-6" data-tour="conservar-ya-estaba">
              <p>{t(`tuPlan.d3b.abierta.${revision ? 'revision' : paid ? 'activando' : 'espera'}`, { lista: nombres })}</p>
              {revision ? (
                <HablarDeLaCompra lista={nombres} />
              ) : (
                !paid && (
                  <div className="flex flex-wrap gap-3">
                    <Button className="h-auto whitespace-normal" variant="outline" disabled={busy} onClick={cancelarYElegir}>
                      {t('tuPlan.conservar.cancelarYElegir')}
                    </Button>
                    <Button variant="outline" disabled={busy} onClick={resume}>
                      {t('tuPlan.conservar.seguirConEsa')}
                    </Button>
                  </div>
                )
              )}
            </div>
          ) : purchase.status !== 'QUOTED' ? (
            <div className="space-y-4 rounded-2xl border border-input p-6">
              <h2 className="text-2xl font-semibold">{t(paid ? 'hybrid.paid' : 'hybrid.pending')}</h2>
              {conservando && <p className="font-medium">{nombres}</p>}
              <p className="text-muted-foreground">{t(paid ? 'hybrid.paidHint' : 'hybrid.pendingHint')}</p>
              {paymentUrl && !paid && (
                <Button asChild>
                  <a href={paymentUrl} target="_blank" rel="noopener noreferrer" data-tour="hybrid-pay">
                    {t('hybrid.pay')}
                  </a>
                </Button>
              )}
              <div className="flex flex-wrap gap-3">
                <Button disabled={busy} onClick={resume} data-tour="hybrid-resume">
                  {t('hybrid.resume')}
                </Button>
                {!paid && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        setPayment(await hybridBilling.cancel(venueId, purchase.id))
                        await status.refetch()
                        await current.refetch()
                      })
                    }
                  >
                    {t('hybrid.cancelAttempt')}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5 rounded-2xl border border-input p-6" data-tour="hybrid-quote">
              <h2 className="text-2xl font-semibold">{t('hybrid.quoteTitle')}</h2>
              {purchase.quote.lines.map(line => (
                <article key={line.publicationId} className="space-y-2 border-b border-input pb-4">
                  <h3 className="font-semibold">{line.name}</h3>
                  <HybridTermsSummary terms={line.terms} />
                  {/* Una función suelta se llama igual que lo que trae: su nombre no se repite. */}
                  {line.featureCodes.map(feature).join(' · ') !== line.name && (
                    <p className="text-sm text-muted-foreground">{line.featureCodes.map(feature).join(' · ')}</p>
                  )}
                </article>
              ))}
              {/* Spec §4.5: a function a replaced contract paid alone moves to today's price; say it before paying. */}
              {purchase.quote.repriced?.map(item => (
                <p key={item.featureCode} className="text-sm" data-tour="hybrid-quote-repriced">
                  {t('plan.review.repriced', { name: feature(item.featureCode), from: money(item.from), to: money(item.to) })}
                </p>
              ))}
              {/* Se lee como suma: lo que resta va con «−», y un $0 que no dice nada no se pinta. */}
              <dl className="space-y-2">
                {renglones(purchase.quote).map(([label, importe, conSigno]) => (
                  <div key={label} className={`flex justify-between gap-4 ${label === 'due' ? 'text-xl font-semibold' : 'text-sm'}`}>
                    <dt>{t(`hybrid.${label}`)}</dt>
                    <dd className="whitespace-nowrap tabular-nums">
                      {conSigno && (importe < 0 ? '−' : '+')}
                      {money(String(Math.abs(importe)))}
                    </dd>
                  </div>
                ))}
              </dl>
              {lista(purchase.quote.droppedFeatureCodes) && (
                <p>
                  {t('hybrid.dropped')}: {lista(purchase.quote.droppedFeatureCodes)}
                </p>
              )}
              <p className="text-sm text-muted-foreground">{t('hybrid.expiry', { date: date(purchase.quoteExpiresAt) })}</p>
              {purchase.quote.paymentMethodId && (
                <p className="text-sm font-medium" data-tour="hybrid-quote-card">
                  {purchase.paymentCard?.last4
                    ? t('hybrid.savedCard', { last4: purchase.paymentCard.last4 })
                    : t('hybrid.savedCardUnknown')}
                </p>
              )}
              {avisosDeLaCotizacion.length > 0 && (
                <ul className="space-y-1 text-sm" data-tour="hybrid-quote-avisos">
                  {avisosDeLaCotizacion.map(aviso => (
                    <li key={String(aviso)}>{aviso}</li>
                  ))}
                </ul>
              )}
              {reviewExpired && <p role="alert">{t('hybrid.expired')}</p>}
              {cotizacionDePlan ? (
                <p role="note" className="text-sm" data-tour="hybrid-quote-plan">
                  {t('hybrid.planHablar')}
                </p>
              ) : (
                <label className="flex cursor-pointer gap-3">
                  <input
                    type="checkbox"
                    checked={consent}
                    disabled={busy}
                    onChange={event => setConsent(event.target.checked)}
                    data-tour="hybrid-consent"
                  />
                  {t('hybrid.consent')}
                </label>
              )}
              <div className="flex flex-wrap gap-3">
                {cotizacionDePlan ? (
                  <Button asChild>
                    <a
                      href={salesWhatsAppLink(t('hybrid.planHablarMensaje'))}
                      target="_blank"
                      rel="noreferrer"
                      data-tour="hybrid-quote-plan-hablar"
                    >
                      {t('tuPlan.hablar')}
                    </a>
                  </Button>
                ) : (
                  <Button disabled={busy || !consent || !!reviewExpired || !!recoveryError} onClick={accept} data-tour="hybrid-accept">
                    {t(
                      purchase.quote.paymentMethodId
                        ? 'hybrid.acceptAndCharge'
                        : sinPlanes && Number(purchase.quote.dueNow) === 0
                          ? 'hybrid.acceptSinCobro'
                          : 'hybrid.accept',
                    )}
                  </Button>
                )}
                <Button variant="outline" disabled={busy} onClick={clear}>
                  {t('hybrid.back')}
                </Button>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {conservando && plazos ? (
            <div className="space-y-2 text-muted-foreground" data-tour="conservar-intro">
              <p>{t(pasarAGratis?.como === 'ELEGIR' ? 'tuPlan.conservar.elegir' : 'tuPlan.conservar.cambiar', plazos)}</p>
              {pasarAGratis?.como === 'CAMBIAR' && plazos.termina && (
                <p>
                  {t(`tuPlan.conservar.${hastaElFinal}`, plazos)}
                  {plazos.cambia && ` ${t('tuPlan.conservar.hastaCuando', plazos)}`}
                </p>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground">{t(sinPlanes ? 'hybrid.introSinPlanes' : 'hybrid.intro')}</p>
          )}
          {/* Un 4xx dice que la campaña ya no está; un 5xx o la red caída no dicen nada de ella: se avisa y se puede reintentar. */}
          {linked.isError &&
            (linkedStatus !== undefined && linkedStatus < 500 ? (
              <p role="status">{t('hybrid.unavailable')}</p>
            ) : (
              <AvisoDeCarga query={linked} hayDatos={false} />
            ))}
          {retiredBasic && <p role="status">{t('hybrid.unavailable')}</p>}
          {sinPlanes &&
            (!cuadricula ? (
              falloDeCarga(grid) ? (
                <div role="alert" className="flex flex-wrap items-center gap-3">
                  <p>{t('plan.page.gridError')}</p>
                  <BotonReintentar query={grid} />
                </div>
              ) : (
                // Si las promociones también se están leyendo, su aviso basta.
                !leyendoPromociones && <p role="status">{t('catalog.loading')}</p>
              )
            ) : agregables.length ? (
              <FeatureGrid
                entries={agregables}
                purchasesEnabled={cuadricula.purchasesEnabled}
                mode={modoDeLaCuadricula}
                target="FREE"
                canManage
                marked={agregables.filter(entry => enElCarrito(entry.offer?.publicationId)).map(entry => entry.featureCode)}
                isMarkable={entry => !busy && !motivo(entry)}
                onToggle={code => alternar(ofertaDeLaCuadricula(agregables.find(entry => entry.featureCode === code).offer, feature(code)))}
                onPickTier={() => undefined}
                soloAgregar={{ renglones: cart.length, motivo }}
              />
            ) : (
              sinPromociones && <p>{t(yaLasTrae ? 'hybrid.yaLasTrae' : 'hybrid.sinMasFunciones')}</p>
            ))}
          {/* Sin promociones publicadas no hay qué buscar; y mientras se leen no se enseña un buscador que luego se quita. */}
          {!sinPromociones && !(sinPlanes && leyendoPromociones) && (
            <Input
              aria-label={t('hybrid.search')}
              placeholder={t('hybrid.search')}
              value={search}
              maxLength={120}
              data-tour="hybrid-offers-search"
              onChange={event => {
                setSearch(event.target.value)
                setPage(1)
              }}
            />
          )}
          {sinPromociones ? null : leyendoPromociones ? (
            <p role="status">{t('catalog.loading')}</p>
          ) : offers.data === undefined ? (
            <div role="alert">
              <p>{t('hybrid.error')}</p>
              <BotonReintentar query={offers} />
            </div>
          ) : (
            <>
              {/* La pausa ya la dice el aviso de sin conexión de arriba. */}
              {offers.isError && <AvisoDeCarga query={offers} hayDatos />}
              <p className="text-sm text-muted-foreground">{t('hybrid.offersCount', { count: offers.data.total })}</p>
              {!visible.length && (
                <div className="flex flex-wrap items-center gap-3">
                  <p>{t('hybrid.empty')}</p>
                  {onClose && (
                    <Button variant="outline" onClick={() => onClose()}>
                      {t('hybrid.backToPlans')}
                    </Button>
                  )}
                </div>
              )}
              <div className="grid gap-4 md:grid-cols-2">
                {visible.map(offer => {
                  const selected = cart.some(row => row.offer.id === offer.id)
                  const fromLink = offer.id === linked.data?.id
                  const blocked = conflict(offer)
                  return (
                    <article
                      key={offer.id}
                      className={`flex flex-col gap-4 rounded-2xl border p-5 ${fromLink ? 'border-primary' : 'border-input'}`}
                    >
                      {fromLink && (
                        <span className="w-fit rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                          {t('hybrid.fromLink')}
                        </span>
                      )}
                      <h3 className="text-lg font-semibold">{offer.name}</h3>
                      <HybridTermsSummary terms={offer.definition.terms} />
                      <p className="text-sm">
                        {offer.definition.kind === 'CHOICE_BUNDLE'
                          ? t('hybrid.choice', { count: offer.definition.choiceCount })
                          : offer.includedFeatureCodes.map(feature).join(' · ')}
                      </p>
                      {blocked && (
                        <p role="note" className="text-sm text-muted-foreground">
                          {blocked}
                        </p>
                      )}
                      <Button
                        variant={selected ? 'outline' : 'default'}
                        className="mt-auto"
                        disabled={busy || reading || !offer.purchaseAvailable || !!blocked || (!selected && cart.length >= 8)}
                        data-tour="hybrid-offer-select"
                        onClick={() => alternar(offer)}
                      >
                        {t(selected ? 'hybrid.remove' : 'hybrid.select')}
                      </Button>
                    </article>
                  )
                })}
              </div>
              {offers.data.total > offers.data.pageSize && (
                <nav className="flex items-center justify-between">
                  <Button variant="outline" disabled={page <= 1 || offers.isFetching} onClick={() => setPage(n => n - 1)}>
                    {t('catalog.previous')}
                  </Button>
                  <span>{t('catalog.page', { page, pages: Math.ceil(offers.data.total / offers.data.pageSize) })}</span>
                  <Button
                    variant="outline"
                    disabled={page * offers.data.pageSize >= offers.data.total || offers.isFetching}
                    onClick={() => setPage(n => n + 1)}
                  >
                    {t('catalog.next')}
                  </Button>
                </nav>
              )}
            </>
          )}
          {replacements.isError && (
            <div role="alert">
              <p>{t('hybrid.error')}</p>
              <Button variant="outline" onClick={() => void replacements.refetch()}>
                {t('catalog.retry')}
              </Button>
            </div>
          )}
          {/* Codex d3a r1 H2: sin planes no se reemplaza nada: la respuesta no distingue la suscripción del plan. */}
          {!sinPlanes && !!replacements.data?.total && (
            <details className="rounded-xl border border-input p-4">
              <summary className="cursor-pointer font-medium">{t('hybrid.replacements')}</summary>
              <p className="my-3 text-sm text-muted-foreground">{t('hybrid.replaceHint')}</p>
              {replacements.data.items.map(item => (
                <label key={item.subscriptionId} className="my-3 flex cursor-pointer gap-3">
                  <input
                    type="checkbox"
                    disabled={!item.replaceable || busy}
                    checked={replace.includes(item.subscriptionId)}
                    onChange={event => {
                      setReplace(ids =>
                        event.target.checked ? [...ids, item.subscriptionId] : ids.filter(id => id !== item.subscriptionId),
                      )
                      setDrop([])
                    }}
                  />
                  {item.featureCodes.map(feature).join(' · ') || item.subscriptionId}
                </label>
              ))}
            </details>
          )}
          {cart.length > 0 && (
            <div className="space-y-5 rounded-2xl bg-muted/30 p-5">
              <h3 className="text-xl font-semibold">{t('hybrid.cart')}</h3>
              {effectiveCart.map(row => (
                <article key={row.offer.id} id={`hybrid-row-${row.offer.id}`} className="scroll-mt-4 space-y-3">
                  <h4 className="font-semibold">{row.offer.name}</h4>
                  {row.offer.definition.kind === 'CHOICE_BUNDLE' && (
                    <>
                      <p aria-live="polite">
                        {t('hybrid.selected', { selected: row.codes.length, count: row.offer.definition.choiceCount })}
                      </p>
                      <p className="text-sm">{row.codes.map(feature).join(' · ')}</p>
                      <FeatureCatalogBrowser
                        selection={{
                          eligibleCodes: row.offer.definition.eligibleFeatureCodes,
                          selectedCodes: row.codes,
                          includedCodes: included,
                          choiceCount: row.offer.definition.choiceCount,
                          onChange: codes =>
                            setCart(rows => rows.map(item => (item.offer.id === row.offer.id ? { ...item, codes } : item))),
                        }}
                      />
                    </>
                  )}
                </article>
              ))}
              {conservando && lista(leaving) && (
                <p className="text-sm" data-testid="conservar-dejas">
                  {t('tuPlan.conservar.dejas', { lista: lista(leaving) })}
                </p>
              )}
              {(conservando ? [] : leaving).map(code => (
                <label key={code} className="flex cursor-pointer gap-3">
                  <input
                    type="checkbox"
                    checked={drop.includes(code)}
                    onChange={event => setDrop(codes => (event.target.checked ? [...codes, code] : codes.filter(c => c !== code)))}
                  />
                  {t('hybrid.drop')}: {feature(code)}
                </label>
              ))}
            </div>
          )}
          {cart.length > 0 && (
            <HybridCartBar
              missing={
                incomplete?.offer.definition.kind === 'CHOICE_BUNDLE'
                  ? {
                      offer: incomplete.offer.name,
                      count: incomplete.offer.definition.choiceCount - incomplete.codes.length,
                      rowId: incomplete.offer.id,
                    }
                  : null
              }
              price={
                sinPlanes
                  ? t('plan.selection.netPlusIva', { net: money(String(sinIva(total))), gross: money(String(total)) })
                  : money(String(total))
              }
              reviewDisabled={busy || reading || !valid || current.isPending || !!recoveryError || !replacements.data}
              onReview={() => review()}
              aviso={
                planQueLasTrae && (
                  <>
                    {t('plan.selection.hint', {
                      count: purchasedCodes.length,
                      context: deMas === 0 ? 'exacto' : deMas === 1 ? 'unaMas' : undefined,
                      tier: planQueLasTrae.name,
                      covered: purchasedCodes.length,
                      more: deMas,
                      price: money(String(sinIva(planQueLasTrae.price))),
                    })}{' '}
                    {onClose && (
                      <button
                        type="button"
                        className="underline"
                        onClick={() => onClose(planQueLasTrae.id)}
                        data-tour="hybrid-plan-hint-cta"
                      >
                        {t('plan.selection.hintCta', { tier: planQueLasTrae.name })}
                      </button>
                    )}
                  </>
                )
              }
            />
          )}
          {quien && (
            <DowngradeReconcileDialog
              open
              onClose={() => setQuien(null)}
              preview={quien}
              onConfirm={seQuedan => {
                setQuien(null)
                review(seQuedan)
              }}
              onSkip={() => {
                setQuien(null)
                review([])
              }}
              pending={action.isPending}
              confirmLabel={t('plan.downgrade.payCta')}
            />
          )}
        </>
      )}
    </section>
  )
}
