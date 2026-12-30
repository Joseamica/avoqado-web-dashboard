import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { CancelPlanDialog } from './CancelPlanDialog'
import { elBancoSiCobro, esDePlan, sePuedeCancelar } from './esDePlan'
import { FeatureCatalogBrowser } from './FeatureCatalogBrowser'
import { HybridTermsSummary } from './HybridCheckout'
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { hybridBilling, type HybridContract } from '@/services/hybridBilling.service'
import { getVenueInvoices, type CancellationInput, type PasarAGratisConNombres } from '@/services/features.service'
import { getIntlLocale } from '@/utils/i18n-locale'
const Checkout = lazy(() => import('./HybridCheckout').then(module => ({ default: module.HybridCheckout })))
export function HybridBillingPanel({
  venueId,
  canRead,
  canManage,
  timezone,
  checkoutOpen,
  onCheckoutOpenChange,
  initialSlug,
  soloFunciones = false,
  pasarAGratis = null,
  conservando = false,
}: {
  venueId: string
  canRead: boolean
  canManage: boolean
  timezone: string
  checkoutOpen?: boolean
  onCheckoutOpenChange?: (open: boolean) => void
  /** La oferta que la compra pone primero al abrirse (p. ej. el Plan Básico desde «Tu plan»). */
  initialSlug?: string
  /**
   * Planes libres D3a: el plan se elige y se deja en «Tu plan», que dice si se renueva. Aquí no se compra un plan, ni se cancela ni se
   * promete la renovación de su contrato; las funciones sueltas siguen igual. Sin él, el panel de hoy.
   */
  soloFunciones?: boolean
  /** Con `soloFunciones`: el plan que puede dejar por funciones, y si la compra se abrió para eso (ver `HybridCheckout`). */
  pasarAGratis?: PasarAGratisConNombres | null
  conservando?: boolean
}) {
  const { t, i18n } = useTranslation('billing')
  const { toast } = useToast()
  const client = useQueryClient()
  const [internalOpen, setInternalOpen] = useState(false)
  const open = checkoutOpen ?? internalOpen
  const setOpen = onCheckoutOpenChange ?? setInternalOpen
  const aLosPlanes = useRef<string | null>(null)
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<HybridContract | null>(null)
  const [codes, setCodes] = useState<string[]>([])
  // Sólo su id: la ventana dice lo que la lista dice AHORA (el cobro pudo pasar con ella abierta).
  const [cancellingId, setCancelling] = useState<string | null>(null)
  // Codex d3a r1 H4: al pasar a planes libres se cierra la cancelación que estaba abierta, como los diálogos de «Tu plan».
  useEffect(() => {
    if (soloFunciones) setCancelling(null)
  }, [soloFunciones])
  const titulo = soloFunciones ? 'hybrid.titleSinPlanes' : 'hybrid.title'
  const [error, setError] = useState<string | null>(null)
  const contracts = useQuery({
    queryKey: ['hybrid-contracts', venueId, page],
    queryFn: () => hybridBilling.contracts(venueId, page),
    enabled: canRead,
    staleTime: 30000,
    retry: false,
  })
  // hz:126035cb:D20: la página de Stripe de ESA factura. Sin permiso para ver las facturas, o si no se leen, no hay liga: la tarjeta
  // de abajo sigue diciendo hasta cuándo la conserva.
  const facturas = useQuery({
    queryKey: ['venueInvoices', venueId],
    queryFn: () => getVenueInvoices(venueId),
    enabled: canRead && canManage && !!contracts.data?.items.some(c => c.unpaidRenewal && sePuedeCancelar(c)),
    staleTime: 30000,
    retry: false,
  })
  const dondeSePaga = (c: HybridContract) =>
    canManage && c.unpaidRenewal && sePuedeCancelar(c)
      ? facturas.data?.find(f => f.status === 'open' && f.parent?.subscription_details?.metadata?.hybridPurchaseId === c.purchaseId)
          ?.hosted_invoice_url
      : null
  const elegido = contracts.data?.items.find(c => c.id === cancellingId)
  const cancelling = elegido && sePuedeCancelar(elegido) ? elegido : null
  // Se perdió la respuesta pero sí quedó: su tarjeta ya dice cómo terminó, y el aviso de falla mentiría.
  const yaQuedo = !!elegido && !cancelling
  useEffect(() => {
    if (!yaQuedo) return
    setCancelling(null)
    setError(null)
  }, [yaQuedo])
  const invalidate = async () => {
    await Promise.all(
      [
        'hybrid-contracts',
        'venueInvoices',
        'venuePlan',
        'venueFeatures',
        'seatStatus',
        'user-access',
        'featureGrid',
        'hybrid-replacements',
        'team-members',
      ].map(key => client.invalidateQueries({ queryKey: [key, venueId] })),
    )
  }
  const update = useMutation({
    mutationFn: async (work: () => Promise<unknown>) => {
      setError(null)
      await work()
    },
    onSuccess: async () => {
      setEditing(null)
      setCancelling(null)
      await invalidate()
    },
    onError: (value: unknown) => {
      const falla = (value as { response?: { data?: { message?: string; code?: string } } })?.response?.data
      setError(
        falla?.code === 'HYBRID_CUSTOM_SUBSCRIPTION'
          ? t('hybrid.customSubscription')
          : (falla?.message ?? t(cancellingId ? 'hybrid.cancelUnknown' : 'hybrid.error')),
      )
      // Pudo quedar aunque se perdiera la respuesta: se relee sin hacerla esperar.
      void invalidate()
    },
  })
  const date = (value: string) =>
    new Intl.DateTimeFormat(getIntlLocale(i18n.language), { dateStyle: 'medium', timeZone: timezone }).format(new Date(value))
  // Un segundo toque puede llegar antes de que el botón se pinte ocupado.
  const enCurso = useRef(false)
  const cancelar = (contract: HybridContract, input: CancellationInput) => {
    if (enCurso.current) return
    enCurso.current = true
    const { unpaidRenewal } = contract
    update.mutate(async () => {
      try {
        const alsoCancelContractIds = unpaidRenewal?.cancelsWith.map(c => c.id)
        const { cancelAt } = await hybridBilling.cancelContract(venueId, contract.id, contract.revision, {
          ...input,
          ...(alsoCancelContractIds ? { alsoCancelContractIds } : {}),
        })
        if (!unpaidRenewal) return
        const cobrada = elBancoSiCobro(cancelAt)
        toast({
          title: t(cobrada ? 'hybrid.unpaidWasPaid' : 'hybrid.unpaidCancelled', {
            names: juntas(contract),
            ...(cobrada && cancelAt ? { date: date(cancelAt) } : {}),
          }),
        })
      } finally {
        enCurso.current = false
      }
    })
  }
  const juntas = (c: HybridContract) =>
    new Intl.ListFormat(getIntlLocale(i18n.language), { type: 'conjunction' }).format([
      c.name,
      ...(c.unpaidRenewal?.cancelsWith ?? []).map(otra => otra.name),
    ])
  const names = (values: string[]) => values.map(code => t(`hybrid.featureNames.${code}`, { defaultValue: code })).join(' · ')
  return (
    <section
      id="hybrid-contracts"
      tabIndex={-1}
      className="space-y-5 rounded-2xl border border-input p-5 sm:p-6"
      data-tour="billing-hybrid"
    >
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{t(titulo)}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t(soloFunciones ? 'hybrid.introSinPlanes' : 'hybrid.intro')}</p>
        </div>
        <Button disabled={!canManage} onClick={() => setOpen(true)} data-tour="billing-hybrid-buy">
          {t('hybrid.open')}
        </Button>
      </header>
      {!canManage && <p className="text-sm text-muted-foreground">{t('hybrid.permission')}</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {canRead && (
        <>
          <h3 className="font-medium">{t('hybrid.contracts')}</h3>
          {contracts.data === undefined && !falloDeCarga(contracts) ? (
            <p>{t('catalog.loading')}</p>
          ) : contracts.data === undefined ? (
            <div role="alert">
              <p>{t('hybrid.error')}</p>
              <BotonReintentar query={contracts} />
            </div>
          ) : (
            <>
              <AvisoDeCarga query={contracts} hayDatos />
              <p className="text-sm text-muted-foreground">{t('hybrid.contractsCount', { count: contracts.data.total })}</p>
              {contracts.data.total === 0 && <p className="text-sm text-muted-foreground">{t('hybrid.noContracts')}</p>}
              {contracts.data.items.map(contract => (
                <article key={contract.id} className="space-y-3 border-t border-input py-5">
                  <h4 className="font-semibold">{contract.name}</h4>
                  {/* Lo que sigue a una promoción (otro precio, o que termina) no lo dice «Tu plan»: ese renglón se queda. */}
                  <HybridTermsSummary
                    terms={contract.definition.terms}
                    showRenewal={
                      !contract.cancelAt &&
                      !contract.endedAt &&
                      !(soloFunciones && esDePlan(contract) && contract.definition.terms.renewal.kind === 'SAME_PRICE')
                    }
                  />
                  {contract.paymentIssue && (
                    <p role="alert" className="text-sm text-destructive">
                      {t('hybrid.fundingIssue')}
                    </p>
                  )}
                  <p className="text-sm">{names(contract.featureCodes)}</p>
                  <p className={contract.unpaidRenewal ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                    {contract.endedAt
                      ? t('hybrid.ended')
                      : contract.cancelAt
                        ? t('hybrid.cancelled', { date: date(contract.cancelAt) })
                        : contract.unpaidRenewal && contract.paidThrough
                          ? `${t('hybrid.unpaidRenewal', { date: date(contract.paidThrough) })} ${
                              contract.unpaidRenewal.accessUntil
                                ? t('hybrid.unpaidRenewalKept', { date: date(contract.unpaidRenewal.accessUntil) })
                                : t('hybrid.unpaidRenewalOff')
                            }`
                          : contract.paidThrough
                            ? t('hybrid.ends', { date: date(contract.paidThrough) })
                            : t('hybrid.pending')}
                  </p>
                  {contract.pendingEffectiveAt && (
                    <div className="space-y-2 rounded-xl bg-muted p-3">
                      <p>{t('hybrid.scheduled', { date: date(contract.pendingEffectiveAt) })}</p>
                      <p className="text-sm">{names(contract.pendingFeatureCodes)}</p>
                      <Button
                        variant="outline"
                        disabled={!canManage || update.isPending}
                        onClick={() => update.mutate(() => hybridBilling.selection(venueId, contract.id, contract.revision, null))}
                      >
                        {t('hybrid.withdraw')}
                      </Button>
                    </div>
                  )}
                  {sePuedeCancelar(contract) && (
                    <div className="flex flex-wrap gap-3">
                      {dondeSePaga(contract) && (
                        <Button asChild data-tour="billing-hybrid-pay">
                          <a href={dondeSePaga(contract)!} target="_blank" rel="noopener noreferrer">
                            {t('hybrid.payRenewal')}
                          </a>
                        </Button>
                      )}
                      {contract.kind === 'CHOICE_BUNDLE' && (
                        <Button
                          variant="outline"
                          disabled={!canManage || update.isPending}
                          onClick={() => {
                            setCodes(contract.pendingEffectiveAt ? contract.pendingFeatureCodes : contract.featureCodes)
                            setEditing(contract)
                          }}
                          data-tour="billing-hybrid-selection"
                        >
                          {t('hybrid.changeSelection')}
                        </Button>
                      )}
                      {/* Codex d3a r1 H5: el Básico híbrido de antes también es el plan, aunque se guarde como funciones. */}
                      {/* Si se cobra junto con otra función, «Tu plan» manda aquí, donde la ventana las nombra. */}
                      {(!(soloFunciones && esDePlan(contract)) || !!contract.unpaidRenewal?.cancelsWith.length) && (
                        <Button
                          variant="outline"
                          disabled={!canManage || update.isPending}
                          onClick={() => {
                            setError(null)
                            setCancelling(contract.id)
                          }}
                          data-tour="billing-hybrid-cancel"
                        >
                          {t('hybrid.cancelContract')}
                        </Button>
                      )}
                    </div>
                  )}
                </article>
              ))}
              {contracts.data.total > contracts.data.pageSize && (
                <nav className="flex items-center justify-between">
                  <Button variant="outline" disabled={page <= 1 || contracts.isFetching} onClick={() => setPage(n => n - 1)}>
                    {t('catalog.previous')}
                  </Button>
                  <span>{t('catalog.page', { page, pages: Math.ceil(contracts.data.total / contracts.data.pageSize) })}</span>
                  <Button
                    variant="outline"
                    disabled={page * contracts.data.pageSize >= contracts.data.total || contracts.isFetching}
                    onClick={() => setPage(n => n + 1)}
                  >
                    {t('catalog.next')}
                  </Button>
                </nav>
              )}
            </>
          )}
        </>
      )}
      <FullScreenModal
        open={open}
        onClose={() => {
          setOpen(false)
          // Ya comprada también se cierra con la ✕: sin releer, atrás seguiría su plan anterior.
          if (soloFunciones) void invalidate()
        }}
        title={conservando && pasarAGratis ? t('tuPlan.conservar.boton', { gratis: pasarAGratis.gratis }) : t(titulo)}
        contentClassName="bg-muted/30"
        titleClassName="max-sm:*:text-clip" // en un celular el título largo va en dos líneas, no cortado con «…»
        // Hasta que ya cerró: mientras se ve, la ventana retiene el foco y no deja mover la página de atrás.
        onCloseAutoFocus={event => {
          const plan = aLosPlanes.current
          aLosPlanes.current = null
          // En el celular las tarjetas van una bajo otra: se baja a la del plan que se ofreció, no al inicio de la tabla.
          const destino = plan && (document.getElementById(`tu-plan-${plan}`) ?? document.getElementById('tu-plan-tabla'))
          if (!destino) return
          event.preventDefault()
          destino.focus({ preventScroll: true })
          destino.scrollIntoView({ block: 'start' })
        }}
      >
        <div className="p-4 sm:p-8">
          <Suspense fallback={<p>{t('catalog.loading')}</p>}>
            <Checkout
              key={venueId}
              venueId={venueId}
              timezone={timezone}
              initialSlug={initialSlug}
              sinPlanes={soloFunciones}
              pasarAGratis={pasarAGratis}
              conservando={conservando}
              onClose={
                soloFunciones
                  ? planId => {
                      aLosPlanes.current = planId ?? 'tabla'
                      setOpen(false)
                    }
                  : undefined
              }
              onCompleted={async () => {
                await invalidate()
                setOpen(false)
              }}
            />
          </Suspense>
        </div>
      </FullScreenModal>
      <FullScreenModal
        open={!!editing}
        onClose={() => {
          if (!update.isPending) setEditing(null)
        }}
        title={t('hybrid.changeSelection')}
        actions={
          <Button
            disabled={update.isPending || editing?.definition.kind !== 'CHOICE_BUNDLE' || codes.length !== editing.definition.choiceCount}
            onClick={() => {
              if (editing) update.mutate(() => hybridBilling.selection(venueId, editing.id, editing.revision, codes))
            }}
            data-tour="billing-hybrid-save-selection"
          >
            {t('hybrid.saveSelection')}
          </Button>
        }
      >
        <NoCerrarMientras guarda={update.isPending} />
        {editing?.definition.kind === 'CHOICE_BUNDLE' && (
          <div className="mx-auto w-full max-w-5xl space-y-4 p-5">
            <h3 className="text-xl font-semibold">{editing.name}</h3>
            <p>{t('hybrid.nextCycle', { date: editing.paidThrough ? date(editing.paidThrough) : '—' })}</p>
            <HybridTermsSummary terms={editing.definition.terms} />
            <p aria-live="polite">{t('hybrid.selected', { selected: codes.length, count: editing.definition.choiceCount })}</p>
            <p>{names(codes)}</p>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <FeatureCatalogBrowser
              key={editing.id}
              selection={{
                eligibleCodes: editing.definition.eligibleFeatureCodes,
                selectedCodes: codes,
                includedCodes: ['CHATBOT'],
                choiceCount: editing.definition.choiceCount,
                onChange: setCodes,
              }}
            />
          </div>
        )}
      </FullScreenModal>
      {cancelling && (
        <CancelPlanDialog
          open
          onOpenChange={value => {
            if (!value && !update.isPending) setCancelling(null)
          }}
          target={{
            kind: 'CONTRACT',
            name: cancelling.name,
            until: cancelling.paidThrough ? date(cancelling.paidThrough) : null,
            ...(cancelling.unpaidRenewal
              ? { unpaid: { names: juntas(cancelling), together: cancelling.unpaidRenewal.cancelsWith.length > 0 } }
              : {}),
          }}
          note={
            cancelling.paymentIssue
              ? cancelling.unpaidRenewal
                ? t('hybrid.fundingIssue')
                : t('hybrid.cancelWithFundingIssue', {
                    name: cancelling.name,
                    date: cancelling.paidThrough ? date(cancelling.paidThrough) : '—',
                  })
              : null
          }
          pending={update.isPending}
          error={error}
          onConfirm={input => cancelar(cancelling, input)}
        />
      )}
    </section>
  )
}
