import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Download, FileText, Loader2, Plus, ShieldCheck, Store, Upload } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useVenueDateTime } from '@/utils/datetime'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { falloDeCarga } from '@/lib/falloDeCarga'
import {
  useFiscalConfig,
  useGlobalPeriodos,
  useProvisionEmisor,
  useSyncEmisorLogo,
  useTriggerGlobalCfdi,
  useUpsertMerchantConfig,
} from '@/hooks/use-cfdi'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { paymentProviderAPI } from '@/services/paymentProvider.service'
import { ecommerceMerchantAPI } from '@/services/ecommerceMerchant.service'
import type { ComercioSinLigar, CsdStatus, Emisor, MerchantConfig } from '@/services/cfdi.service'
import { ArchivoDelContadorDialog } from './components/ArchivoDelContadorDialog'
import { ComerciosSinLigar } from './components/ComerciosSinLigar'
import { EmisorFormModal } from './components/EmisorFormModal'
import { GlobalComplementariaDialog } from './components/GlobalComplementariaDialog'
import { GlobalExcluidasDialog } from './components/GlobalExcluidasDialog'
import { GlobalPeriodosPanel } from './components/GlobalPeriodosPanel'
import { AvisoCerroAntes, rangoFiscal, sinRevisar, useAvisoDeLaGlobal } from './components/facturaGlobalUi'
import { GlobalDelComercioDialog } from './components/GlobalDelComercioDialog'
import { ManifiestoSection } from './components/ManifiestoSection'
import { RegresarComercioDialog } from './components/RegresarComercioDialog'
import { UploadCsdModal } from './components/UploadCsdModal'

function csdBadgeVariant(status: CsdStatus): 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case 'ACTIVE':
      return 'default'
    case 'EXPIRED':
    case 'REVOKED':
      return 'destructive'
    default:
      return 'outline'
  }
}

function merchantLabel(config: MerchantConfig): string {
  return config.merchantAccount?.displayName || config.merchantAccount?.alias || config.ecommerceMerchant?.channelName || config.id
}

/**
 * Ola final de C1 (punto 6): con la global APAGADA para el RFC (`globalApagada` del servidor) la tarjeta no ofrece «Generar factura global
 * ahora»: no emitiría nada y su aviso diría «N ventas no entraron»; el panel de periodos explica por qué y cómo prenderla. Lee la MISMA
 * consulta (misma llave y opciones) que ese panel, así que react-query la pide una sola vez; detrás del candado (`live: false`) no pide
 * nada. Sin el campo (servidor anterior), el botón se ve como siempre.
 */
function SalvoGlobalApagada({ emisor, live, children }: { emisor: Pick<Emisor, 'id' | 'csdStatus'>; live: boolean; children: ReactNode }) {
  const periodos = useGlobalPeriodos(emisor.id, { enabled: live && emisor.csdStatus === 'ACTIVE' })
  return periodos.data?.globalApagada === true ? null : <>{children}</>
}

/**
 * Flow C — manually stamp the period's global CFDI ("Público en General") per
 * emisor. One card per emisor: shows its periodicity + a CSD-status hint, and a
 * confirm-gated trigger button. The endpoint has six distinct outcomes (201
 * stamped, 200 nothing-to-invoice, 409 CSD inactivo / en proceso, 422, 502,
 * 404) — each gets its own toast (`useAvisoDeLaGlobal`, shared with the periods
 * panel and the complementary dialog). C1 (Tarea 13): under the button, the
 * panel of RECENT periods (`GlobalPeriodosPanel`), only with real data (`live`).
 */
export function GlobalInvoiceSection({ emisores, live }: { emisores: Emisor[]; live: boolean }) {
  const { t, i18n } = useTranslation('cfdi')
  const { venueTimezone } = useVenueDateTime()
  // C1 (Tarea 13): el aviso de cada desenlace vive en `facturaGlobalUi` —lo comparten este botón, el panel de periodos y la
  // complementaria— y, si quedaron ventas fuera, un segundo aviso lo dice con «Ver cuáles».
  const { avisarResultado, avisarError } = useAvisoDeLaGlobal()
  const triggerMutation = useTriggerGlobalCfdi()
  // El listado de las ventas que no entraron que abre «Ver cuáles», y la complementaria que se pida desde ahí.
  const [excluidas, setExcluidas] = useState<{ emisorId: string; principalId?: string } | null>(null)
  const [complementaria, setComplementaria] = useState<{ emisorId: string; principalId: string } | null>(null)

  // hz:eebc2dd4:D1: el RFC del que se baja el archivo del mes para el contador.
  const [paraElContador, setParaElContador] = useState<Emisor | null>(null)

  // The emisor whose confirmation dialog is open (null = closed), plus the
  // emisor id currently being stamped so we only spin the clicked button.
  const [confirmEmisor, setConfirmEmisor] = useState<Emisor | null>(null)
  const [pendingId, setPendingId] = useState<string | null>(null)
  // hz:9d7aece9:D3: el botón timbra el último periodo cerrado, el primero de la lista (la misma consulta que ya pidió el panel).
  const recientes = useGlobalPeriodos(confirmEmisor?.id ?? null, {
    enabled: live && confirmEmisor?.csdStatus === 'ACTIVE',
    alAbrir: true,
  })
  const ultimo = recientes.data?.periodos[0]
  // hz:eebc2dd4:D2: el modo de ESE periodo (el que ya empezó conserva el suyo); sin la lista, lo que elige hoy el RFC.
  const porForma = ultimo?.modo ? ultimo.modo === 'POR_FORMA' : confirmEmisor?.globalPorFormaDePago === true

  const runTrigger = (emisor: Emisor) => {
    setPendingId(emisor.id)
    triggerMutation.mutate(
      { emisorId: emisor.id },
      {
        onSuccess: result =>
          avisarResultado(result, {
            // Timbrada ⇒ por el id de la global (su periodo guardado, C1-32); sin global ⇒ el último periodo cerrado, el mismo que
            // usó este botón.
            onVerExcluidas: () =>
              setExcluidas({
                emisorId: emisor.id,
                // Una por forma de pago ⇒ las del periodo entero, no las de una de ellas.
                ...('cfdi' in result && result.cfdi && !result.porForma ? { principalId: result.cfdi.id } : {}),
              }),
          }),
        // M8 (ronda 1): un 422 también trae los conteos; «Ver cuáles» del último periodo cerrado, el que usó este botón.
        onError: err => avisarError(err, { onVerExcluidas: () => setExcluidas({ emisorId: emisor.id }) }),
        onSettled: () => {
          setPendingId(null)
          setConfirmEmisor(null)
        },
      },
    )
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t('globalInvoice.title')}</h2>
        <p className="text-sm text-muted-foreground mt-0.5">{t('globalInvoice.description')}</p>
      </div>

      {emisores.length === 0 ? (
        <div className="rounded-lg border border-input bg-card p-8 text-center text-sm text-muted-foreground">
          {t('globalInvoice.empty')}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {emisores.map(emisor => {
            const csdActive = emisor.csdStatus === 'ACTIVE'
            const isPending = pendingId === emisor.id
            return (
              <div key={emisor.id} className="rounded-xl border border-input bg-card p-5 space-y-4">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{emisor.legalName}</p>
                  <p className="text-sm text-muted-foreground">{emisor.rfc}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>
                    {t('globalInvoice.periodicityLabel')}: {t(`periodicity.${emisor.globalPeriodicity}`)}
                    {emisor.globalPorFormaDePago && ` · ${t('globalInvoice.porForma')}`}
                  </span>
                </div>

                {!csdActive && (
                  <p className="rounded-lg border border-input bg-muted/40 p-3 text-xs text-muted-foreground">
                    {t('globalInvoice.csdInactiveNote')}
                  </p>
                )}

                <SalvoGlobalApagada emisor={emisor} live={live}>
                  <Button
                    variant="outline"
                    size="sm"
                    data-tour="cfdi-global-trigger-btn"
                    disabled={!csdActive || isPending}
                    onClick={() => setConfirmEmisor(emisor)}
                  >
                    {isPending ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {t('globalInvoice.triggering')}
                      </>
                    ) : (
                      <>
                        <FileText className="mr-2 h-4 w-4" />
                        {t('globalInvoice.trigger')}
                      </>
                    )}
                  </Button>
                </SalvoGlobalApagada>

                {live && <GlobalPeriodosPanel emisor={emisor} />}

                {/* Con la global de Avoqado apagada es justo cuando hace falta: por eso no depende de ella ni del sello. */}
                <div className="space-y-2 border-t border-border pt-4">
                  <p className="text-sm text-muted-foreground">{t('paraElContador.pista')}</p>
                  <Button variant="outline" size="sm" onClick={() => setParaElContador(emisor)}>
                    <Download className="mr-2 h-4 w-4" />
                    {t('paraElContador.boton')}
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <AlertDialog open={!!confirmEmisor} onOpenChange={open => !open && setConfirmEmisor(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('globalInvoice.confirm.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmEmisor
                ? t(`globalInvoice.confirm.${porForma ? 'descriptionPorForma' : 'description'}`, {
                    periodicity: t(`periodicity.${confirmEmisor.globalPeriodicity}`),
                    emisor: confirmEmisor.legalName,
                  })
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {/* Si no se pudo revisar, se avisa igual; y mientras se revisa no se puede confirmar (Codex código r1 #2). */}
          {ultimo?.cerroAntesDePrenderla ? (
            <AvisoCerroAntes periodo={rangoFiscal(ultimo.desde, ultimo.hasta, i18n.language, venueTimezone)} />
          ) : (
            sinRevisar(recientes) && <AvisoCerroAntes />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={triggerMutation.isPending}>{t('globalInvoice.confirm.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={triggerMutation.isPending || recientes.isFetching}
              onClick={e => {
                // Keep the dialog open while the request is in flight; close on settle.
                e.preventDefault()
                if (confirmEmisor) runTrigger(confirmEmisor)
              }}
            >
              {(triggerMutation.isPending || recientes.isFetching) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('globalInvoice.confirm.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {live && (
        <>
          {paraElContador && <ArchivoDelContadorDialog emisor={paraElContador} onClose={() => setParaElContador(null)} />}
          <GlobalExcluidasDialog
            emisorId={excluidas?.emisorId ?? null}
            principalId={excluidas?.principalId}
            open={!!excluidas}
            onOpenChange={o => !o && setExcluidas(null)}
            onEmitirComplementaria={principalId => {
              if (excluidas) setComplementaria({ emisorId: excluidas.emisorId, principalId })
              setExcluidas(null)
            }}
          />
          <GlobalComplementariaDialog
            emisorId={complementaria?.emisorId ?? null}
            principalId={complementaria?.principalId ?? null}
            onOpenChange={o => !o && setComplementaria(null)}
          />
        </>
      )}
    </section>
  )
}

/**
 * Placeholder emisor cards shown BEHIND the teaser blur when the venue lacks
 * the CFDI feature. Realistic-looking fake data — never hits the API.
 */
const SAMPLE_EMISORES: Emisor[] = [
  {
    id: 'sample-emisor-1',
    venueId: 'sample',
    rfc: 'ABC120101XYZ',
    legalName: 'Mi Negocio SA de CV',
    regimenFiscal: '601',
    lugarExpedicion: '06000',
    provider: 'facturapi',
    providerOrgId: 'org_sample',
    csdStatus: 'ACTIVE',
    csdExpiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 365).toISOString(),
    csdLastCheckedAt: new Date().toISOString(),
    serie: 'A',
    defaultUsoCfdi: 'G03',
    globalPeriodicity: 'MENSUAL',
    invoiceCashSales: false,
    includeCashInAccounting: false,
    isnRate: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'sample-emisor-2',
    venueId: 'sample',
    rfc: 'XYZ980505QW7',
    legalName: 'Sucursal Centro SA de CV',
    regimenFiscal: '626',
    lugarExpedicion: '64000',
    provider: 'facturapi',
    providerOrgId: null,
    csdStatus: 'NONE',
    csdExpiresAt: null,
    csdLastCheckedAt: null,
    serie: 'B',
    defaultUsoCfdi: 'G03',
    globalPeriodicity: 'SEMANAL',
    invoiceCashSales: false,
    includeCashInAccounting: false,
    isnRate: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
]

/**
 * A merchant of the venue that does NOT yet have a MerchantFiscalConfig: an
 * option of the "add" dropdown.
 */
type UnconfiguredMerchant =
  { kind: 'merchantAccount'; id: string; label: string } | { kind: 'ecommerceMerchant'; id: string; label: string }

/**
 * "Agregar comercio" — lets the user attach a fiscal config to a merchant that
 * has none yet, and on add calls the
 * SAME upsert hook the rows use (which CREATES the config for a new
 * merchant/emisor pair and invalidates the fiscal-config query).
 *
 * The list comes with the fiscal config itself (`sinLigar`, hz:0e700fcf:D1): the same merchants the card above names, with no
 * extra request, loading gap or permission. Only an older server needs the two queries below: they require `settlements:read`
 * (in-person) / e-commerce read access, and without it that list is empty.
 */
function AddMerchantConfig({
  venueId,
  emisores,
  merchantConfigs,
  sinLigar,
  onAdd,
  isAdding,
}: {
  venueId: string
  emisores: Emisor[]
  merchantConfigs: MerchantConfig[]
  sinLigar?: ComercioSinLigar[]
  onAdd: (params: { merchant: UnconfiguredMerchant; fiscalEmisorId: string }) => void
  isAdding: boolean
}) {
  const { t } = useTranslation('cfdi')

  // In-person MerchantAccounts linked to this venue (venue-scoped, secrets
  // stripped server-side). Gated `settlements:read`; on 403 → empty list.
  const { data: merchantAccounts = [] } = useQuery({
    queryKey: ['fiscal-add-merchant-accounts', venueId],
    queryFn: async () => (await paymentProviderAPI.getVenueMerchantAccountsByVenueId(venueId)) ?? [],
    enabled: !!venueId && !sinLigar,
    staleTime: 60 * 1000,
    retry: false,
  })

  // E-commerce channels for this venue. Gated to OWNER+; on 403 → empty list.
  const { data: ecommerceMerchants = [] } = useQuery({
    queryKey: ['fiscal-add-ecommerce-merchants', venueId],
    queryFn: async () => (await ecommerceMerchantAPI.listByVenue(venueId)) ?? [],
    enabled: !!venueId && !sinLigar,
    staleTime: 60 * 1000,
    retry: false,
  })

  // Merchants WITHOUT a config = (all venue merchants) minus (already configured).
  // Guard `?? []` because a 2xx with a `null` body slips past the `= []` query
  // default (which only applies when `data === undefined`) and would crash `.filter`.
  const unconfigured = useMemo<UnconfiguredMerchant[]>(() => {
    if (sinLigar)
      return sinLigar.map(c => ({
        kind: c.kind,
        id: c.id,
        label: c.enUso === false ? `${c.nombre} ${t('merchants.unlinked.notInUse')}` : c.nombre,
      }))
    const configuredAccountIds = new Set(merchantConfigs.map(c => c.merchantAccountId).filter(Boolean) as string[])
    const configuredEcommerceIds = new Set(merchantConfigs.map(c => c.ecommerceMerchantId).filter(Boolean) as string[])

    const accountOptions: UnconfiguredMerchant[] = (merchantAccounts ?? [])
      .filter(a => !configuredAccountIds.has(a.id))
      .map(a => ({
        kind: 'merchantAccount',
        id: a.id,
        label: a.displayName || a.alias || a.externalMerchantId,
      }))

    const ecommerceOptions: UnconfiguredMerchant[] = (ecommerceMerchants ?? [])
      .filter(m => !configuredEcommerceIds.has(m.id))
      .map(m => ({ kind: 'ecommerceMerchant', id: m.id, label: m.channelName }))

    return [...accountOptions, ...ecommerceOptions]
  }, [sinLigar, merchantAccounts, ecommerceMerchants, merchantConfigs, t])

  // Compound key `kind:id` keeps the two namespaces from colliding in the Select.
  const [selectedKey, setSelectedKey] = useState<string>('')
  const [selectedEmisorId, setSelectedEmisorId] = useState<string>('')

  const selectedMerchant = useMemo(() => unconfigured.find(m => `${m.kind}:${m.id}` === selectedKey) ?? null, [unconfigured, selectedKey])

  const canAdd = !!selectedMerchant && !!selectedEmisorId && !isAdding

  const handleAdd = () => {
    if (!selectedMerchant || !selectedEmisorId) return
    onAdd({ merchant: selectedMerchant, fiscalEmisorId: selectedEmisorId })
    // Reset the merchant picker (the added one drops out of the list); keep the
    // emisor selection so adding several merchants to one emisor stays quick.
    setSelectedKey('')
  }

  // Nothing left to configure → subtle empty state (no add control).
  if (unconfigured.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-input bg-card p-4 text-center text-sm text-muted-foreground">
        {t('merchants.add.allConfigured')}
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-input bg-card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Store className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div>
          <p className="font-medium">{t('merchants.add.title')}</p>
          <p className="text-xs text-muted-foreground">{t('merchants.add.description')}</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Select value={selectedKey} onValueChange={setSelectedKey}>
          <SelectTrigger className="h-9 w-full text-sm sm:w-[260px]">
            <SelectValue placeholder={t('merchants.add.selectMerchant')} />
          </SelectTrigger>
          <SelectContent>
            {unconfigured.map(m => (
              <SelectItem key={`${m.kind}:${m.id}`} value={`${m.kind}:${m.id}`}>
                <span className="flex items-center gap-2">
                  <span className="truncate">{m.label}</span>
                  <Badge variant="outline" className="shrink-0 text-[10px]">
                    {m.kind === 'ecommerceMerchant' ? t('merchants.add.tagOnline') : t('merchants.add.tagInPerson')}
                  </Badge>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={selectedEmisorId} onValueChange={setSelectedEmisorId} disabled={emisores.length === 0}>
          <SelectTrigger className="h-9 w-full text-sm sm:w-[220px]">
            <SelectValue placeholder={emisores.length === 0 ? t('merchants.add.selectEmisorFirst') : t('merchants.selectEmisor')} />
          </SelectTrigger>
          <SelectContent>
            {emisores.map(emisor => (
              <SelectItem key={emisor.id} value={emisor.id}>
                {emisor.legalName} ({emisor.rfc})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button onClick={handleAdd} disabled={!canAdd} className="shrink-0">
          {isAdding ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
          {t('merchants.add.button')}
        </Button>
      </div>
    </div>
  )
}

export default function CfdiConfiguracion() {
  const { t } = useTranslation('cfdi')
  const { formatDate } = useVenueDateTime()
  const { venueId } = useCurrentVenue()

  // CFDI is a paid feature shown as a VISIBLE teaser via <FeatureGate> below.
  // When the venue lacks access we keep the page discoverable but render sample
  // emisor cards behind the blurred upsell overlay and NEVER call the
  // (feature-gated) backend. Use the SAME tier+grant logic FeatureGate uses so
  // the API guard and the visual gate stay in lockstep.
  const { hasAccess: hasCfdi } = useTierFeatureAccess('CFDI')

  const fiscal = useFiscalConfig({ enabled: hasCfdi })
  const { data } = fiscal
  // Sin leer la configuración no se sabe si hay emisores o comercios: nada de lo de abajo puede decir que no los hay.
  const sinLeer = hasCfdi && data === undefined
  const provisionMutation = useProvisionEmisor()
  const logoMutation = useSyncEmisorLogo()
  const upsertMerchant = useUpsertMerchantConfig()

  const [emisorModal, setEmisorModal] = useState<{ open: boolean; emisor: Emisor | null; irALaGlobal?: boolean }>({
    open: false,
    emisor: null,
  })
  const [csdModal, setCsdModal] = useState<{ open: boolean; emisor: Emisor | null }>({ open: false, emisor: null })
  // The emisor currently being provisioned, so only its button spins/disables
  // (mirrors GlobalInvoiceSection's per-row `pendingId`).
  const [provisioningId, setProvisioningId] = useState<string | null>(null)
  // Turning ON "incluir en global" is a fiscal decision (Avoqado would auto-emit the monthly factura
  // global for this merchant's sales): confirm it. Turning it OFF is immediate, unless the business switch
  // stays on for the merchants nobody added (hz:9d7aece9:D3): then it asks about those too.
  const [confirmGlobal, setConfirmGlobal] = useState<MerchantConfig | null>(null)
  const [regresar, setRegresar] = useState<MerchantConfig | null>(null)

  // When locked, feed sample cards so the teaser looks real behind the blur.
  const emisores = useMemo(() => (hasCfdi ? (data?.emisores ?? []) : SAMPLE_EMISORES), [data, hasCfdi])
  const merchantConfigs = useMemo(() => (hasCfdi ? (data?.merchantConfigs ?? []) : []), [data, hasCfdi])
  // hz:0e700fcf:D1: los que nadie ha agregado. Sin RFC todavía no hay tarjeta (lo dice «Emisores»), pero el alta del primer RFC sí los nombra.
  const porAgregar = (hasCfdi && data?.comerciosSinLigar) || []
  const sinLigar = emisores.length > 0 ? porAgregar : []
  // hz:9d7aece9:D3: lo del negocio sólo cuenta con un solo RFC.
  const rfcUnico = emisores.length === 1 ? emisores[0] : undefined
  const enLaGlobal = merchantConfigs.filter(c => c.facturacionEnabled && c.includeInGlobal)

  // Cada guardado manda la fila completa: mientras va uno (y se relee la lista), los demás interruptores esperan; si no, el segundo mandaría
  // el valor viejo del primero y lo desharía.
  const saveMerchant = (
    config: MerchantConfig,
    { globalDelNegocio, ...patch }: Partial<MerchantConfig> & { globalDelNegocio?: boolean },
    alTerminar?: () => void,
  ) => {
    const next = { ...config, ...patch }
    upsertMerchant.mutate(
      {
        // Send the merchant id in whichever field identifies it.
        ...(next.merchantAccountId ? { merchantAccountId: next.merchantAccountId } : {}),
        ...(next.ecommerceMerchantId ? { ecommerceMerchantId: next.ecommerceMerchantId } : {}),
        configId: config.id,
        fiscalEmisorId: next.fiscalEmisorId,
        facturacionEnabled: next.facturacionEnabled,
        autofacturaEnabled: next.autofacturaEnabled,
        includeInGlobal: next.includeInGlobal,
        ...(globalDelNegocio === undefined ? {} : { globalDelNegocio }),
        includeInAccounting: next.includeInAccounting,
      },
      { onSettled: alTerminar },
    )
  }

  /**
   * Create the FIRST fiscal config for a merchant that had none. Sends EXACTLY
   * one of merchantAccountId / ecommerceMerchantId (the discriminated union
   * guarantees it) so the backend XOR guard never trips. Defaults: facturación on;
   * autofactura and the global decided by the server, as its sales already had them
   * (hz:0e700fcf:D1 and hz:9d7aece9:D3): adding a terminal must not take it out of the global.
   */
  const addMerchantConfig = ({
    merchant,
    fiscalEmisorId,
  }: {
    merchant: { kind: 'merchantAccount' | 'ecommerceMerchant'; id: string }
    fiscalEmisorId: string
  }) => {
    upsertMerchant.mutate({
      ...(merchant.kind === 'merchantAccount' ? { merchantAccountId: merchant.id } : { ecommerceMerchantId: merchant.id }),
      fiscalEmisorId,
      facturacionEnabled: true,
      ...(data?.comerciosSinLigar ? {} : { autofacturaEnabled: false }), // un SERVIDOR anterior la exige
      ...(rfcUnico?.globalDelNegocio === undefined ? { includeInGlobal: false } : {}), // varios RFC, o un SERVIDOR anterior que la exige
      includeInAccounting: true, // opt-out: por default el merchant SÍ entra a la contabilidad
    })
  }

  if (sinLeer && fiscal.isFetching) {
    return (
      <div className="flex items-center gap-2 p-8 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    )
  }

  return (
    <FeatureGate feature="CFDI">
      <div className="p-4 bg-background text-foreground">
        <div className="mb-8">
          <h1 className="text-2xl font-bold tracking-tight">{t('config.title')}</h1>
          <p className="text-muted-foreground mt-1">{t('config.description')}</p>
        </div>

        {hasCfdi && falloDeCarga(fiscal) && (
          <div className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            {t('config.loadError')}
            <BotonReintentar query={fiscal} />
          </div>
        )}

        <div className="space-y-10">
          {/* ── Emisores ─────────────────────────────────────── */}
          <section className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">{t('emisores.title')}</h2>
                <p className="text-sm text-muted-foreground mt-0.5">{t('emisores.description')}</p>
              </div>
              <Button onClick={() => setEmisorModal({ open: true, emisor: null })}>
                <Plus className="mr-2 h-4 w-4" />
                {t('emisores.new')}
              </Button>
            </div>

            {emisores.length === 0 ? (
              !sinLeer && (
                <div className="rounded-lg border border-input bg-card p-8 text-center text-sm text-muted-foreground">
                  {t('emisores.empty')}
                </div>
              )
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {emisores.map(emisor => (
                  <div key={emisor.id} className="rounded-xl border border-input bg-card p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{emisor.legalName}</p>
                        <p className="text-sm text-muted-foreground">{emisor.rfc}</p>
                      </div>
                      {emisor.providerOrgId && (
                        <Badge variant="secondary" className="shrink-0">
                          <ShieldCheck className="h-3 w-3" />
                          {t('emisores.connectedToPac')}
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant={csdBadgeVariant(emisor.csdStatus)}>{t(`emisores.csd.${emisor.csdStatus}`)}</Badge>
                      {emisor.csdStatus !== 'NONE' && emisor.csdExpiresAt && (
                        <span>{t('emisores.csd.expiresAt', { date: formatDate(emisor.csdExpiresAt) })}</span>
                      )}
                      {emisor.serie && (
                        <span>
                          {t('emisores.serie')}: {emisor.serie}
                        </span>
                      )}
                      <span>
                        {t('emisores.periodicity')}: {t(`periodicity.${emisor.globalPeriodicity}`)}
                      </span>
                    </div>

                    <ManifiestoSection emisor={emisor} />

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button variant="outline" size="sm" onClick={() => setEmisorModal({ open: true, emisor })}>
                        {t('emisores.edit')}
                      </Button>
                      {!emisor.providerOrgId && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setProvisioningId(emisor.id)
                            provisionMutation.mutate(emisor.id, { onSettled: () => setProvisioningId(null) })
                          }}
                          disabled={provisioningId === emisor.id}
                        >
                          {provisioningId === emisor.id && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          {t('emisores.connectPac')}
                        </Button>
                      )}
                      <Button variant="outline" size="sm" onClick={() => setCsdModal({ open: true, emisor })}>
                        <Upload className="mr-2 h-4 w-4" />
                        {t('emisores.uploadCsd')}
                      </Button>
                      {emisor.providerOrgId && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => logoMutation.mutate(emisor.id)}
                          disabled={logoMutation.isPending}
                          title={t('emisores.syncLogoHint')}
                        >
                          {logoMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                          {t('emisores.syncLogo')}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <hr className="border-border" />

          {/* ── Comercios ────────────────────────────────────── */}
          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold">{t('merchants.title')}</h2>
              <p className="text-sm text-muted-foreground mt-0.5">{t('merchants.description')}</p>
            </div>

            {merchantConfigs.length === 0 ? (
              !sinLeer &&
              sinLigar.length === 0 && (
                <div className="rounded-lg border border-input bg-card p-8 text-center text-sm text-muted-foreground">
                  {t('merchants.empty')}
                </div>
              )
            ) : (
              <div className="space-y-3">
                {merchantConfigs.map(config => (
                  <div key={config.id} className="rounded-xl border border-input bg-card p-5">
                    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <p className="font-medium break-words">{merchantLabel(config)}</p>
                        <Badge variant="outline" className="shrink-0">
                          {t('merchants.own.badge')}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{t('merchants.emisor')}</span>
                        <Select
                          value={config.fiscalEmisorId}
                          onValueChange={value => saveMerchant(config, { fiscalEmisorId: value })}
                          disabled={upsertMerchant.isPending}
                        >
                          <SelectTrigger className="h-8 w-[180px] text-xs">
                            <SelectValue placeholder={t('merchants.selectEmisor')} />
                          </SelectTrigger>
                          <SelectContent>
                            {emisores.map(emisor => (
                              <SelectItem key={emisor.id} value={emisor.id}>
                                {emisor.legalName} ({emisor.rfc})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-input px-3 py-2.5">
                        <span className="text-sm">{t('merchants.facturacionEnabled')}</span>
                        <Switch
                          checked={config.facturacionEnabled}
                          onCheckedChange={on => saveMerchant(config, { facturacionEnabled: on })}
                          disabled={upsertMerchant.isPending}
                          className="cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-input px-3 py-2.5">
                        <span className="text-sm">{t('merchants.autofacturaEnabled')}</span>
                        <Switch
                          checked={config.autofacturaEnabled}
                          onCheckedChange={on => saveMerchant(config, { autofacturaEnabled: on })}
                          disabled={upsertMerchant.isPending}
                          className="cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-input px-3 py-2.5">
                        <span className="text-sm">{t('merchants.includeInGlobal')}</span>
                        <Switch
                          checked={config.includeInGlobal}
                          onCheckedChange={on =>
                            on || rfcUnico?.globalDelNegocio ? setConfirmGlobal(config) : saveMerchant(config, { includeInGlobal: false })
                          }
                          disabled={upsertMerchant.isPending}
                          className="cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-input px-3 py-2.5">
                        <span className="text-sm">{t('merchants.includeInAccounting')}</span>
                        <Switch
                          checked={config.includeInAccounting}
                          onCheckedChange={on => saveMerchant(config, { includeInAccounting: on })}
                          disabled={upsertMerchant.isPending}
                          className="cursor-pointer"
                        />
                      </label>
                    </div>

                    {/* Explica qué hace cada switch — sobre todo el global (duplica ingresos) y contabilidad. */}
                    <p className="mt-3 text-xs text-muted-foreground">{t('merchants.globalHelp')}</p>

                    {/* Con varios RFC el comercio necesita el suyo: no se puede regresar. */}
                    {emisores.length === 1 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-3"
                        data-tour="cfdi-merchant-same-as-business-btn"
                        disabled={upsertMerchant.isPending}
                        onClick={() => setRegresar(config)}
                      >
                        {t('merchants.own.button')}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {sinLigar.length > 0 && (
              <ComerciosSinLigar
                comercios={sinLigar}
                emisor={rfcUnico}
                globalPrendida={enLaGlobal.length > 0 || !!rfcUnico?.includeOffTerminalSalesInGlobal}
                onIncluirEnLaGlobal={() => setEmisorModal({ open: true, emisor: rfcUnico ?? null, irALaGlobal: true })}
              />
            )}

            {/* Add a config to a merchant that has none yet. Skipped behind the
              teaser blur (no venueId / no feature) so we never hit the API. */}
            {hasCfdi && venueId && !sinLeer && (
              <AddMerchantConfig
                venueId={venueId}
                emisores={emisores}
                merchantConfigs={merchantConfigs}
                sinLigar={data?.comerciosSinLigar}
                onAdd={addMerchantConfig}
                isAdding={upsertMerchant.isPending}
              />
            )}
          </section>

          <hr className="border-border" />

          {/* ── Factura global (Flow C) ──────────────────────── */}
          {!sinLeer && <GlobalInvoiceSection emisores={emisores} live={hasCfdi} />}
        </div>

        {hasCfdi && (
          <>
            <EmisorFormModal
              open={emisorModal.open}
              emisor={emisorModal.emisor}
              variosRfc={emisores.length > (emisorModal.emisor ? 1 : 0)} // en un alta, el nuevo se suma a los que ya hay
              sinLigar={porAgregar.filter(c => c.enUso !== false).map(c => c.nombre)}
              fueraDeLaGlobal={merchantConfigs.filter(c => !enLaGlobal.includes(c)).map(merchantLabel)}
              irALaGlobal={emisorModal.irALaGlobal}
              onClose={() => setEmisorModal({ open: false, emisor: null })}
            />
            <UploadCsdModal open={csdModal.open} emisor={csdModal.emisor} onClose={() => setCsdModal({ open: false, emisor: null })} />
          </>
        )}

        {regresar && (
          <RegresarComercioDialog
            config={regresar}
            nombre={merchantLabel(regresar)}
            emisor={emisores.find(e => e.id === regresar.fiscalEmisorId)}
            esElUnico={merchantConfigs.length === 1}
            onClose={() => setRegresar(null)}
          />
        )}

        {/* «Incluir en global» advierte del riesgo de doble facturación, y mueve también a los que nadie ha agregado. */}
        {confirmGlobal && (
          <GlobalDelComercioDialog
            config={confirmGlobal}
            nombre={merchantLabel(confirmGlobal)}
            emisor={emisores.find(e => e.id === confirmGlobal.fiscalEmisorId)}
            conCasilla={rfcUnico?.globalDelNegocio === confirmGlobal.includeInGlobal}
            sinLigar={sinLigar.map(c => (c.enUso === false ? `${c.nombre} ${t('merchants.unlinked.notInUse')}` : c.nombre))}
            esElUnicoEnLaGlobal={!enLaGlobal.some(c => c.id !== confirmGlobal.id)}
            guardando={upsertMerchant.isPending}
            onGuardar={cambio => saveMerchant(confirmGlobal, cambio, () => setConfirmGlobal(null))}
            onClose={() => setConfirmGlobal(null)}
          />
        )}
      </div>
    </FeatureGate>
  )
}
