/**
 * TanStack Query hooks for Facturación (CFDI).
 *
 * Query keys:
 *   ['fiscal-config', venueId]        — emisores + merchant configs
 *   ['cfdis', venueId, filters]       — issued invoices list
 *
 * Mutations toast on success/error (i18n) and invalidate the relevant keys.
 */
import { useEffect, useRef, useState } from 'react'
import {
  hashKey,
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { reintentarReporte, repetirAlVolver } from '@/components/accounting/errorDelReporte'
import { apiErrorDescription, textoDelServidor } from '@/utils/apiError'
import { triggerDownload } from '@/utils/export'
import { conDudaConocida, olvidarCancelacionEnDuda, recordarCancelacionEnDuda } from '@/pages/Cfdi/cfdiListFilters'
import { DURACION_AVISO_LARGO_MS } from '@/pages/Cfdi/components/issueCfdiErrors'
import { subscribeToGuardados } from '@/api'
import { useCurrentVenue } from './use-current-venue'
import { useToast } from './use-toast'
import cfdiService, {
  type CancelCfdiRequest,
  type CancelCfdiResponse,
  type CfdiListFilters,
  type CfdiReceptor,
  type EleccionPorImporte,
  type FiscalConfig,
  type GlobalCfdiResult,
  type GlobalExcluidasPage,
  type IssueCfdiResponse,
  type MerchantConfig,
  type RefundCreditNoteStatus,
  type UpsertEmisorRequest,
  type UpsertMerchantConfigRequest,
  type UploadCsdRequest,
  type ClaveComprobable,
  type FormaDePagoDeApp,
} from '@/services/cfdi.service'

export const fiscalConfigQueryKey = (venueId: string | null) => ['fiscal-config', venueId]
export const cfdisQueryKey = (venueId: string | null, filters: CfdiListFilters) => ['cfdis', venueId, filters]
export const emisorProviderStatusQueryKey = (venueId: string | null, emisorId: string | null) => [
  'emisor-provider-status',
  venueId,
  emisorId,
]

/**
 * Onboarding status of an emisor at the PAC (Carta Manifiesto pendiente, etc.).
 * Only queried for provisioned emisores — pass `enabled: false` otherwise.
 */
export function useEmisorProviderStatus(emisorId: string | null, options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  return useQuery({
    queryKey: emisorProviderStatusQueryKey(venueId, emisorId),
    queryFn: () => cfdiService.getEmisorProviderStatus(venueId!, emisorId!),
    enabled: !!venueId && !!emisorId && enabled,
    staleTime: 60 * 1000,
  })
}

/**
 * Emisores + merchant configs for the active venue.
 *
 * Pass `enabled: false` to skip the request entirely — used by the visible
 * teaser (paywall) so we don't hit the feature-gated backend when the venue
 * lacks the CFDI feature.
 */
export function useFiscalConfig(options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  return useQuery({
    queryKey: fiscalConfigQueryKey(venueId),
    queryFn: () => cfdiService.getFiscalConfig(venueId!),
    enabled: !!venueId && enabled,
    staleTime: 60 * 1000,
  })
}

/**
 * D11: ¿se sabe quién factura esta venta? Se vuelve a preguntar cada vez que el diálogo de «Facturar» abre (sin `staleTime`): la
 * configuración pudo cambiar en otra pestaña. Mientras carga o si falla, el diálogo sigue como siempre (el candado es el servidor).
 */
export function useQuienFactura(orderId: string, options: { enabled: boolean }) {
  const { venueId } = useCurrentVenue()
  return useQuery({
    queryKey: ['cfdi-quien-factura', venueId, orderId],
    queryFn: () => cfdiService.quienFactura(venueId!, orderId),
    enabled: !!venueId && !!orderId && options.enabled,
    retry: false,
  })
}

/** hz:9509ef76:D2: con qué forma sale la factura de lo que cobró una app en esta venta (Facturar y Sustituir). */
export function useFormaDePagoDeApp(orderId: string | undefined, options: { enabled: boolean }) {
  const { venueId } = useCurrentVenue()
  return useQuery({
    queryKey: ['cfdi-forma-de-pago-app', venueId, orderId],
    queryFn: () => cfdiService.formaDePagoDeLaVenta(venueId!, orderId!),
    enabled: !!venueId && !!orderId && options.enabled,
    retry: false,
  })
}

/**
 * hz:9509ef76:D2: cambiar la forma con el comprobante del cliente. Codex código r3 #1 y #3: el recuadro se pone al día con lo que
 * CONTESTA el servidor (la guardada, o la de ahora en el 409 «alguien más la cambió»), no con otra consulta que puede fallar o
 * colgarse; esa consulta se repite después sin esperarla, para que el guardado termine en cuanto el servidor contesta.
 */
export function useCambiarFormaDePago(orderId: string | undefined) {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const queryKey = ['cfdi-forma-de-pago-app', venueId, orderId]
  const ponerClave = (clave: string) => queryClient.setQueryData<FormaDePagoDeApp | null>(queryKey, old => (old ? { ...old, clave } : old))
  return useMutation<{ ok: true; clave: ClaveComprobable }, any, { clave: ClaveComprobable; anterior: string; nota: string }>({
    mutationKey: ['cfdi-cambiar-forma', venueId, orderId],
    mutationFn: body => cfdiService.cambiarFormaDePago(venueId!, orderId!, body),
    // Codex código r4 #2: una consulta que salió ANTES de guardar no debe llegar después y regresar el recuadro a la forma vieja.
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: res => ponerClave(res.clave),
    onError: (err: any) => {
      const actual = err?.response?.data?.actual
      if (typeof actual === 'string') ponerClave(actual)
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  })
}

/** Codex código r2 #1: ¿se está guardando la forma de ESTA venta? Lo ve también un diálogo cerrado y vuelto a abrir a media petición. */
export function useGuardandoFormaDePago(orderId: string | undefined) {
  const { venueId } = useCurrentVenue()
  return useIsMutating({ mutationKey: ['cfdi-cambiar-forma', venueId, orderId] }) > 0
}

/** Create or update an emisor. Pass `emisorId` to update, omit to create. */
export function useUpsertEmisor() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation({
    mutationFn: ({ emisorId, data }: { emisorId?: string; data: UpsertEmisorRequest }) =>
      emisorId ? cfdiService.updateEmisor(venueId!, emisorId, data) : cfdiService.createEmisor(venueId!, data),
    onSuccess: (_emisor, { emisorId }) => {
      queryClient.invalidateQueries({ queryKey: fiscalConfigQueryKey(venueId) })
      // C1 (T13 ronda 1, M3): cambiar la periodicidad cambia los periodos recientes de ESE emisor; sin esto el panel enseñaría ≤60 s
      // periodos de la periodicidad vieja, y «Emitir» en uno de ellos daría un 400 confuso. Ola final (M2): el interruptor de ventas fuera
      // de la terminal y el de efectivo cambian también sus excluidas y su complementaria. Un RFC NUEVO cambia las de todo el negocio: con
      // dos RFC, las ventas fuera de la terminal ya no entran a ninguna global.
      invalidarLaGlobal(queryClient, venueId, emisorId)
      toast({ title: t('toast.emisorSaved') })
    },
    onError: (err: any, { emisorId }) => {
      // Si se perdió la respuesta, el cambio pudo quedar guardado: los periodos que tiene enfrente serían los de antes (hz:9d7aece9:D3).
      invalidarLaGlobal(queryClient, venueId, emisorId)
      // Ronda 2 (residual de la re-revisión): sólo el texto de NUESTRO servidor, nunca el «Request failed…» de axios.
      toast({ title: t('toast.emisorSaveError'), description: textoDelServidor(err), variant: 'destructive' })
    },
  })
}

/** Connect an emisor to the PAC (facturapi org). */
export function useProvisionEmisor() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation({
    mutationFn: (emisorId: string) => cfdiService.provisionEmisor(venueId!, emisorId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: fiscalConfigQueryKey(venueId) })
      toast({ title: t('toast.provisioned') })
    },
    onError: (err: any) => {
      toast({ title: t('toast.provisionError'), description: apiErrorDescription(err), variant: 'destructive' })
    },
  })
}

/** Sube el logo del venue a la org del PAC (lo que imprime en el PDF de cada factura). */
export function useSyncEmisorLogo() {
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation({
    mutationFn: (emisorId: string) => cfdiService.syncEmisorLogo(venueId!, emisorId),
    onSuccess: result => {
      if (result.synced === true) toast({ title: t('toast.logoSynced'), description: t('toast.logoSyncedDetail') })
      else toast({ title: t(`toast.logo.${result.reason}`), variant: 'destructive' })
    },
    onError: (err: any) => {
      toast({ title: t('toast.logoError'), description: apiErrorDescription(err), variant: 'destructive' })
    },
  })
}

/** Descarga el PDF/XML de un CFDI como archivo (Descargas), no en una pestaña. */
export function useDownloadCfdiFile() {
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation({
    mutationFn: async ({ cfdiId, type }: { cfdiId: string; type: 'pdf' | 'xml' }) => {
      const { blob, filename } = await cfdiService.downloadCfdiFile(venueId!, cfdiId, type)
      triggerDownload(blob, filename)
    },
    onError: (err: any) => {
      toast({ title: t('toast.downloadError'), description: apiErrorDescription(err), variant: 'destructive' })
    },
  })
}

/** Upload the CSD (.cer + .key + password) for an emisor. */
export function useUploadCsd() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation({
    mutationFn: ({ emisorId, data }: { emisorId: string; data: UploadCsdRequest }) => cfdiService.uploadCsd(venueId!, emisorId, data),
    // hz:9d7aece9:D3: el primer sello, o el que reemplaza a uno vencido, decide desde cuándo sale sola la global. También si falló: la
    // respuesta pudo perderse.
    onSettled: (_data, _err, { emisorId }) => invalidarLaGlobal(queryClient, venueId, emisorId),
    onSuccess: (_data, { emisorId }) => {
      queryClient.invalidateQueries({ queryKey: fiscalConfigQueryKey(venueId) })
      // hz:b0c28cec:D6: Facturapi liga la Carta Manifiesto ya firmada al tener CSD; sin esto seguía «pendiente» hasta recargar.
      queryClient.invalidateQueries({ queryKey: emisorProviderStatusQueryKey(venueId, emisorId) })
      toast({ title: t('toast.csdUploaded') })
    },
    onError: (err: any) => {
      toast({ title: t('toast.csdError'), description: apiErrorDescription(err), variant: 'destructive' })
    },
  })
}

/** Save the facturación toggles + emisor link for a merchant. */
export function useUpsertMerchantConfig() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  const releerLaGlobal = (data: UpsertMerchantConfigRequest, previo?: { emisorAnterior: string | null }) => {
    for (const emisorId of new Set([data.fiscalEmisorId, previo?.emisorAnterior]))
      if (emisorId) invalidarLaGlobal(queryClient, venueId, emisorId)
  }

  return useMutation<MerchantConfig, any, UpsertMerchantConfigRequest, { emisorAnterior: string | null }>({
    mutationFn: data => cfdiService.upsertMerchantConfig(venueId!, data),
    // Ola final (punto 6): el RFC al que pertenecía el comercio ANTES de guardar, leído antes de que nada refresque la configuración.
    onMutate: data => ({ emisorAnterior: emisorDelComercio(queryClient.getQueryData<FiscalConfig>(fiscalConfigQueryKey(venueId)), data) }),
    onSuccess: (_config, data, previo) => {
      // Ola final (punto 6): «Facturación activa», «Incluir en global» y el RFC del comercio deciden qué ventas entran a la global de su RFC
      // y si está apagada (`globalApagada`). Sin esto, el panel seguiría diciendo «apagada» después de prenderla aquí mismo. Sólo los RFC
      // que cambian: el de ahora y, si se movió, el de antes.
      releerLaGlobal(data, previo)
      toast({ title: t('toast.merchantSaved') })
      // Termina con la lista ya releída: el siguiente cambio parte de lo que quedó guardado.
      return queryClient.invalidateQueries({ queryKey: fiscalConfigQueryKey(venueId) })
    },
    onError: (err: any, data, previo) => {
      releerLaGlobal(data, previo) // si se perdió la respuesta, el cambio pudo quedar guardado
      toast({ title: t('toast.merchantSaveError'), description: apiErrorDescription(err), variant: 'destructive' })
      // hz:0e700fcf:D1: el rechazo puede ser porque otra persona ya lo agregó o lo quitó; la lista que tiene enfrente es la vieja.
      return queryClient.invalidateQueries({ queryKey: fiscalConfigQueryKey(venueId) })
    },
  })
}

/** hz:9d7aece9:D2: el comercio vuelve a «Igual que tu negocio». Termina cuando la lista ya se leyó otra vez, para que nadie edite la vieja. */
export function useQuitarMerchantConfig() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')
  const releerConfiguracion = () => queryClient.invalidateQueries({ queryKey: fiscalConfigQueryKey(venueId) })

  return useMutation({
    mutationFn: (config: MerchantConfig) => cfdiService.quitarMerchantConfig(venueId!, config.id),
    onSuccess: (_data, config) => {
      invalidarLaGlobal(queryClient, venueId, config.fiscalEmisorId) // sin su fila, sus ventas ya no entran a la global
      toast({ title: t('toast.merchantRemoved') })
      return releerConfiguracion()
    },
    onError: (err: any, config) => {
      invalidarLaGlobal(queryClient, venueId, config.fiscalEmisorId)
      toast({ title: t('toast.merchantRemoveError'), description: apiErrorDescription(err), variant: 'destructive' })
      return releerConfiguracion()
    },
  })
}

/**
 * Paginated + filtered list of issued CFDIs.
 *
 * Pass `enabled: false` to skip the request — used by the visible teaser so we
 * don't hit the feature-gated backend when the venue lacks the CFDI feature.
 */
export function useCfdis(filters: CfdiListFilters, options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  return useQuery({
    queryKey: cfdisQueryKey(venueId, filters),
    queryFn: () => cfdiService.getCfdis(venueId!, filters),
    enabled: !!venueId && enabled,
    placeholderData: prev => prev,
  })
}

/**
 * C3 (ola final, I-1): cuántas ventas se sacaron de la factura global y no tienen factura del cliente. Es un aviso accesorio: si el
 * servidor no responde (o es anterior y no tiene la ruta) no se reintenta ni se avisa de nada, simplemente no aparece. La llave cuelga de
 * `['cfdis', venueId]`: lo que ya refresca la lista (emitir, sustituir, cancelar) también refresca este aviso.
 */
export function useExtraccionesPendientes(options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  return useQuery({
    queryKey: ['cfdis', venueId, 'extracciones-pendientes'],
    queryFn: () => cfdiService.getExtraccionesPendientes(venueId!),
    enabled: !!venueId && enabled,
    retry: false,
    staleTime: 60 * 1000,
  })
}

/**
 * hz:0f68e878:D1: productos del menú que se facturan con la clave genérica 01010101. Aviso accesorio, como el de arriba: si falla (o el
 * servidor es anterior) simplemente no aparece. `staleTime: 0`: al volver de poner la clave en Menú › Categorías, la lista lo vuelve a
 * pedir al montarse y el aviso baja (Codex r4 #3).
 */
export function useProductosSinClaveSat(options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true
  const queryClient = useQueryClient()
  // La DUEÑA guarda la clave y regresa con «Guardando...» todavía en pantalla: el conteo de Facturación salía antes que el guardado y
  // se quedaba con el número de antes (Codex r8 #1, r9 #1). Cuando termina cualquier guardado, el aviso que está en pantalla vuelve a
  // contar. Sin el aviso montado no hay nada que contar (`gcTime: 0`). Antes se cancela el conteo que siga en camino: sin número todavía,
  // TanStack lo reusaba al invalidar y su respuesta, de antes del guardado, se quedaba en pantalla (Codex r10 #1).
  useEffect(
    () =>
      subscribeToGuardados(() => {
        const queryKey = ['cfdis', venueId, 'productos-sin-clave']
        void queryClient.cancelQueries({ queryKey }).then(() => queryClient.invalidateQueries({ queryKey }))
      }),
    [queryClient, venueId],
  )

  return useQuery({
    queryKey: ['cfdis', venueId, 'productos-sin-clave'],
    // La señal deja que TanStack CANCELE la consulta al salir de Facturación: si no, al volver reusaba la que seguía en curso y el
    // aviso enseñaba el número de antes de guardar la clave (Codex r6 #1).
    queryFn: ({ signal }) => cfdiService.getProductosSinClaveSat(venueId!, signal),
    enabled: !!venueId && enabled,
    retry: false,
    staleTime: 0,
    // Al salir de Facturación se olvida el número: al volver no se pinta el de la visita anterior mientras llega el de ahora
    // (Codex r7 #1). El aviso sólo aparece con el conteo recién pedido.
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
}

/**
 * Emit a CFDI for an order — Flow B "Facturar una cuenta".
 *
 * On success (201) we toast the serie-folio + UUID and invalidate the CFDI list
 * so the new invoice shows up. We deliberately do NOT toast on error here: the
 * caller (IssueCfdiDialog) branches on `err.response.status` to render the 422
 * `reasons[]` inline and surface 502/409/403/404 with the right message, since
 * each status needs distinct UX (keep modal open vs. close).
 */
export function useIssueCfdi() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation<IssueCfdiResponse, any, { orderId: string; receptor: CfdiReceptor }>({
    mutationFn: ({ orderId, receptor }) => cfdiService.issueCfdiForOrder(venueId!, orderId, receptor),
    onSuccess: data => {
      queryClient.invalidateQueries({ queryKey: ['cfdis', venueId] })
      const cfdi = data?.cfdi
      const folio = cfdi ? `${cfdi.serie}-${cfdi.folio}` : ''
      const notas = data?.notasDeDevolucion ?? []
      // F6: las notas de las devoluciones salieron (o no) con la factura: el panel de cada pago se refresca. Una factura NETA no trae notas
      // y también cambia esos paneles (de «sin factura» a «descontada en la factura»; Codex código r1, P3-3).
      if (notas.length || data?.devoluciones === 'DESCONTADAS') queryClient.invalidateQueries({ queryKey: ['refund-credit-note', venueId] })
      const pendientes = notas.filter(n => n.status !== 'STAMPED').length
      if (pendientes) {
        // N10: lo que falta, no un error: ámbar y largo, con CUÁNTAS y dónde verlas; el motivo de cada una vive en el pago de su devolución.
        toast({
          title: t('issueDialog.toast.notePending', { count: pendientes }),
          description: t('issueDialog.toast.notePendingDetail', { folio }),
          variant: 'warning',
          duration: DURACION_AVISO_LARGO_MS,
        })
        return
      }
      const extras = [
        data?.devoluciones === 'DESCONTADAS'
          ? t('issueDialog.toast.successNet')
          : notas.length
            ? t('issueDialog.toast.successWithNote', { count: notas.length }) // plural: una nota o varias (D3)
            : '',
        // C3: el ticket iba en la factura global; también salió la nota que lo saca de ella (si no, el dueño ve una NC «de más» en la lista).
        data?.conExtraccion ? t('issueDialog.toast.successWithExtraction') : '',
      ].filter(Boolean)
      toast({
        title: t('issueDialog.toast.success'),
        // Con punto: sin él, la frase quedaba pegada al UUID («…DC6F8851166C La factura salió…»).
        description: cfdi
          ? [t('issueDialog.toast.successDetail', { folio, uuid: cfdi.uuid }), extras.join(' ')].filter(Boolean).join('. ')
          : undefined,
        ...(extras.length ? { duration: DURACION_AVISO_LARGO_MS } : {}),
      })
    },
    // Error handling is intentionally left to the caller (status-specific UX).
  })
}

/**
 * Confirma que una venta vieja se cobró con el IVA YA incluido (el 422 de «Facturar» trae la vista previa
 * en `priceContract`). Sólo corrige el dato de la venta; el diálogo vuelve a mandar «Facturar» al terminar.
 *
 * Sin toast de error aquí: el diálogo pinta el texto del servidor (409 `CAMBIO_DESDE_LA_VISTA` pide volver
 * a facturar para ver la venta actualizada; 409 `NO_CONFIRMABLE` / 404 dicen por qué no).
 */
export function useConfirmPriceContract() {
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation<{ ok: true }, any, { orderId: string; version: number; huella: string }>({
    mutationFn: ({ orderId, version, huella }) => cfdiService.confirmPriceContract(venueId!, orderId, version, huella),
    onSuccess: () => {
      toast({ title: t('issueDialog.priceContract.confirmed') })
    },
  })
}

/**
 * Flow C — manually stamp the period's global CFDI for an emisor.
 *
 * On success we invalidate the CFDI list so a freshly stamped global invoice
 * shows up in the Facturas screen. We deliberately do NOT toast here: the
 * trigger has SIX distinct outcomes (201 stamped, 200 NOTHING_TO_INVOICE, plus
 * 409 CSD inactivo / 409 en proceso / 422 / 502 / 404 errors) that each need
 * different toast styling and copy, so the caller (CfdiConfiguracion) branches
 * on the result / `err.response.status`. Errors re-throw to the caller.
 */
export function useTriggerGlobalCfdi() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()

  // C1 (Tarea 8): con `desde`, un periodo reciente a mano (el panel de periodos); sin él, el último cerrado (el botón de siempre).
  return useMutation<GlobalCfdiResult, any, { emisorId: string; desde?: string }>({
    mutationFn: ({ emisorId, desde }) => cfdiService.triggerGlobalCfdi(venueId!, emisorId, desde),
    // Al terminar —bien o mal—, el estado de los periodos de ESE emisor pudo cambiar (reservada, timbrada, detenida con su motivo).
    // Sólo los suyos (ronda 1, I1): son consultas pesadas y los demás emisores no cambiaron.
    onSettled: (_r, _e, { emisorId }) => {
      queryClient.invalidateQueries({ queryKey: globalPeriodosQueryKey(venueId, emisorId) })
      queryClient.invalidateQueries({ queryKey: ['global-excluidas', venueId, emisorId] })
    },
    onSuccess: () => {
      // A new global CFDI (when stamped) must appear in the Facturas list.
      queryClient.invalidateQueries({ queryKey: ['cfdis', venueId] })
    },
    // Status-specific UX is intentionally left to the caller.
  })
}

export const globalPeriodosQueryKey = (venueId: string | null, emisorId: string | null) => ['global-periodos', venueId, emisorId]

/**
 * Ola final (M2 y punto 6): las tres consultas de la factura global que LEEN la configuración fiscal de un RFC (los periodos con su
 * `globalApagada`, las ventas que no entraron y la vista previa de la complementaria). Sin `emisorId`, las de todo el negocio.
 */
function invalidarLaGlobal(queryClient: QueryClient, venueId: string | null, emisorId?: string) {
  for (const raiz of ['global-periodos', 'global-excluidas', 'global-complementaria'])
    queryClient.invalidateQueries({ queryKey: emisorId ? [raiz, venueId, emisorId] : [raiz, venueId] })
}

/** El RFC que la configuración en caché le da al comercio que se va a guardar (por su cuenta o su canal en línea); `null` si es nuevo. */
function emisorDelComercio(config: FiscalConfig | undefined, data: UpsertMerchantConfigRequest): string | null {
  const actual = config?.merchantConfigs?.find(c =>
    data.merchantAccountId
      ? c.merchantAccountId === data.merchantAccountId
      : !!data.ecommerceMerchantId && c.ecommerceMerchantId === data.ecommerceMerchantId,
  )
  return actual?.fiscalEmisorId ?? null
}

/**
 * C1 (T13 ronda 1, I1): la política de la casa para las tres consultas pesadas de la factura global (periodos, ventas que no
 * entraron, vista previa de la complementaria; `.claude/rules/bounded-data-and-query-load.md`), local a cada consulta:
 * - `staleTime` de un minuto y sin recarga al volver a la ventana: cada una revisa hasta cientos de ventas en el servidor, y el listado
 *   por páginas recargaría TODAS las páginas ya abiertas;
 * - un reintento como mucho, y ninguno ante un 4xx (no se arregla repitiendo) ni ante el corte del proxy (504/524), con el mismo
 *   criterio de los reportes de B4b (`reintentarReporte`); y una consulta que el proxy cortó no se relanza sola al reconectar.
 */
const CONSULTA_PESADA_DE_LA_GLOBAL = {
  staleTime: 60_000,
  refetchOnWindowFocus: false,
  refetchOnReconnect: repetirAlVolver,
  retry: (fallas: number, err: unknown) => {
    const status = (err as { response?: { status?: unknown } } | null)?.response?.status
    if (typeof status === 'number' && status < 500) return false
    return reintentarReporte(1)(fallas, err)
  },
} as const

/**
 * C1 (Tarea 8, C1-P16 = B): los periodos cerrados RECIENTES del emisor con el estado de su global. Sin paginación hacia atrás:
 * un periodo más viejo se pide a soporte. `alAbrir`: un diálogo que va a timbrar con esto los lee al abrirse, nunca los de hace un
 * minuto (hz:9d7aece9:D3).
 */
export function useGlobalPeriodos(emisorId: string | null, options?: { enabled?: boolean; alAbrir?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true
  return useQuery({
    queryKey: globalPeriodosQueryKey(venueId, emisorId),
    queryFn: () => cfdiService.getGlobalPeriodos(venueId!, emisorId!),
    enabled: !!venueId && !!emisorId && enabled,
    ...CONSULTA_PESADA_DE_LA_GLOBAL,
    ...(options?.alAbrir && { staleTime: 0 }),
  })
}

/**
 * C1 (Tarea 12): las ventas que no entraron a la global de un periodo, por páginas. Los totales vienen SÓLO en la primera página
 * (`data.pages[0]`); «Cargar más» pide la siguiente con su cursor.
 */
export function useGlobalExcluidas(
  emisorId: string | null,
  query: { principalId?: string; desde?: string },
  options?: { enabled?: boolean },
) {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const enabled = options?.enabled ?? true
  const principalId = query.principalId ?? null
  const desde = query.desde ?? null
  const activa = !!venueId && !!emisorId && enabled
  const resultado = useInfiniteQuery({
    queryKey: ['global-excluidas', venueId, emisorId, principalId, desde],
    queryFn: ({ pageParam }) =>
      cfdiService.getGlobalExcluidas(venueId!, emisorId!, {
        ...(query.principalId && { principalId: query.principalId }),
        ...(query.desde && { desde: query.desde }),
        ...(pageParam && { cursor: pageParam }),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: GlobalExcluidasPage) => last.siguiente ?? undefined,
    enabled: activa,
    // Un 400 («pídelo a soporte») o un 404 no se arreglan reintentando; el corte del proxy tampoco.
    ...CONSULTA_PESADA_DE_LA_GLOBAL,
    // N3: reconectar con páginas viejas las volvería a pedir TODAS en cadena; el listado se refresca al reabrirlo.
    refetchOnReconnect: false,
  })
  // Ola final (I1 de la re-revisión 2): la llave que estaba ABIERTA. Cuando se deja de ver —el diálogo se cierra, cambia de periodo o el
  // componente se desmonta— ESA llave se recorta a su primera página: al reabrir se pide una, no todas. Se recuerda la anterior porque el
  // panel y Configuración limpian `principalId`/`desde`/`emisorId` en el MISMO render en que cierran, y va DESPUÉS de `useInfiniteQuery` para
  // que el observador ya esté apagado (con la llave estable del sub-diálogo, un `resetQueries` aquí lo encontraba activo y recargaba).
  const abierta = useRef<QueryKey | null>(null)
  useEffect(() => {
    const ahora: QueryKey | null = activa ? ['global-excluidas', venueId, emisorId, principalId, desde] : null
    const anterior = abierta.current
    if (anterior && (!ahora || hashKey(anterior) !== hashKey(ahora))) recortarALaPrimeraPagina(queryClient, anterior)
    abierta.current = ahora
  }, [activa, queryClient, venueId, emisorId, principalId, desde])
  useEffect(
    () => () => {
      if (abierta.current) recortarALaPrimeraPagina(queryClient, abierta.current)
    },
    [queryClient],
  )
  return resultado
}

/**
 * Ola final (I1): deja el listado de una llave con su PRIMERA página. Con más de una en caché, reabrirlo con los datos viejos haría que
 * react-query volviera a pedir TODAS en cadena (cada una revisa hasta 200 ventas en el servidor).
 * - `setQueryData` no pide nada y se le pasa la fecha de los datos: recortar no los rejuvenece; una llave invalidada sigue invalidada.
 * - Si «Cargar más» iba en vuelo, se cancela (react-query vuelve al estado recortado); si no, la página llegaría después y se pegaría a
 *   las demás. Como no se sabe qué traía, la llave queda vieja y al reabrir se pide la primera página.
 */
function recortarALaPrimeraPagina(queryClient: QueryClient, llave: QueryKey) {
  const estado = queryClient.getQueryState<InfiniteData<GlobalExcluidasPage, string | undefined>>(llave)
  const datos = estado?.data
  if (!estado || !datos) return
  const enVuelo = estado.fetchStatus === 'fetching'
  if (datos.pages.length <= 1 && !enVuelo) return
  queryClient.setQueryData<InfiniteData<GlobalExcluidasPage, string | undefined>>(
    llave,
    { pages: datos.pages.slice(0, 1), pageParams: datos.pageParams.slice(0, 1) },
    { updatedAt: estado.dataUpdatedAt },
  )
  const envejecer = () => queryClient.invalidateQueries({ queryKey: llave, exact: true, refetchType: 'none' })
  if (enVuelo) void queryClient.cancelQueries({ queryKey: llave, exact: true }).then(envejecer)
  else if (estado.isInvalidated) void envejecer()
}

/** C1 (Tarea 11): la vista previa de la complementaria de una principal. Un 400 (no es principal, sin timbrar) no se reintenta. */
export function useGlobalComplementariaPreview(emisorId: string | null, principalId: string | null) {
  const { venueId } = useCurrentVenue()
  return useQuery({
    queryKey: ['global-complementaria', venueId, emisorId, principalId],
    queryFn: () => cfdiService.getGlobalComplementariaPreview(venueId!, emisorId!, principalId!),
    enabled: !!venueId && !!emisorId && !!principalId,
    ...CONSULTA_PESADA_DE_LA_GLOBAL,
    // Con esta vista se decide timbrar: se lee al abrir, nunca la de hace un minuto (hz:9d7aece9:D3).
    staleTime: 0,
  })
}

/**
 * C1 (Tarea 11): emite (o retoma) la global complementaria de una principal. Como el disparo, sin toast aquí: el diálogo decide el
 * aviso por cada desenlace. Al terminar refresca periodos, listado de excluidas, vista previa y la lista de facturas.
 */
export function useEmitGlobalComplementaria() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  return useMutation<GlobalCfdiResult, any, { emisorId: string; principalId: string }>({
    mutationFn: ({ emisorId, principalId }) => cfdiService.emitGlobalComplementaria(venueId!, emisorId, principalId),
    // Sólo lo de ESE emisor (ronda 1, I1); la lista de facturas, porque la complementaria aparece ahí.
    onSettled: (_r, _e, { emisorId }) => {
      queryClient.invalidateQueries({ queryKey: globalPeriodosQueryKey(venueId, emisorId) })
      queryClient.invalidateQueries({ queryKey: ['global-excluidas', venueId, emisorId] })
      queryClient.invalidateQueries({ queryKey: ['global-complementaria', venueId, emisorId] })
      queryClient.invalidateQueries({ queryKey: ['cfdis', venueId] })
    },
  })
}

export const refundCreditNoteQueryKey = (venueId: string | null, refundId: string) => ['refund-credit-note', venueId, refundId]

/** C2 · T10: cada cuánto vuelve a consultar la nota mientras espera el XML de la factura original. */
export const ESPERA_DEL_XML_MS = 15_000
/** C2 · T10 ronda 1 (M4): cuántas veces vuelve a consultar sola mientras espera el XML (≈2 min); después, «Volver a consultar». */
export const MAX_CONSULTAS_EN_ESPERA = 8
/**
 * F6 (N6, H3): ¿la nota está en una espera que se resuelve sola? El XML que se está pidiendo, una nota automática que el job emitirá, o una
 * nota enviada y en duda (`recoveryOnly`: la confirma la conciliación).
 */
const enEsperaQueSeResuelveSola = (data: RefundCreditNoteStatus | undefined) =>
  !!data?.recoveryOnly || data?.eligibility?.reason === 'ESPERA_XML' || data?.automatica?.estado === 'RECUPERANDO'
/**
 * C2 · T10: la nota vuelve a consultar sola SÓLO mientras espera el XML de la factura original (`ESPERA_XML`: el servidor lo está pidiendo
 * al PAC; normalmente tarda segundos) o, F6, mientras una nota automática o en duda se resuelve sola. Con cualquier otro estado, no.
 */
export function intervaloDeLaNota(data: RefundCreditNoteStatus | undefined, respuestasEnEspera = 0): number | false {
  // T10 ronda 1 (M4): con tope. `respuestasEnEspera` = respuestas en espera seguidas ya recibidas; se vuelve a consultar sola hasta
  // `MAX_CONSULTAS_EN_ESPERA` veces (≈2 min) y después la persona decide («Volver a consultar»).
  if (!enEsperaQueSeResuelveSola(data)) return false
  return respuestasEnEspera <= MAX_CONSULTAS_EN_ESPERA ? ESPERA_DEL_XML_MS : false
}
/**
 * C2 · T10: qué errores se reintentan al pedir la nota. Un 403 es el plan apagado y un 404 el reembolso que no existe (no se arreglan
 * repitiendo); la consulta puede tardar (repara el XML), así que tampoco se reintenta el corte del proxy (504/524). Lo demás, una vez.
 */
export function reintentarLaNota(failureCount: number, err: any): boolean {
  const status = err?.response?.status
  if (status === 403 || status === 404) return false
  return reintentarReporte(1)(failureCount, err)
}

/**
 * Estado de la nota de crédito (CFDI de Egreso) de un reembolso.
 *
 * Un 403 significa que el local NO tiene la feature CFDI: NO es un error que haya que
 * reintentar ni gritar — el panel lo pinta como "apagado" con su explicación. Por eso
 * no reintentamos en 403/404 y dejamos el error disponible para el componente.
 */
export function useRefundCreditNote(refundId: string, options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true
  // T10 ronda 1 (M4): cuántas respuestas en espera seguidas lleva (se reinicia con cualquier otra respuesta o con «Volver a consultar»).
  const [enEspera, setEnEspera] = useState(0)

  const q = useQuery({
    queryKey: refundCreditNoteQueryKey(venueId, refundId),
    queryFn: () => cfdiService.getRefundCreditNote(venueId!, refundId),
    enabled: !!venueId && !!refundId && enabled,
    retry: reintentarLaNota,
    staleTime: 30 * 1000,
    // C2 · T10: mientras espera el XML, vuelve a consultar cada 15 s (sólo con la pestaña a la vista); y no se repite al volver a la
    // ventana (la consulta puede tardar: repara el XML), ni al volver la red tras un corte del proxy. Ronda 1 (M4): con tope.
    refetchInterval: query => intervaloDeLaNota(query.state.data, enEspera),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: repetirAlVolver,
  })
  const esperandoXml = enEsperaQueSeResuelveSola(q.data)
  useEffect(() => {
    setEnEspera(n => (esperandoXml ? n + 1 : 0))
  }, [q.dataUpdatedAt, esperandoXml])
  return {
    ...q,
    /** T10 ronda 1 (M4): la espera —del XML, de la nota automática o de la nota en duda— ya no consulta sola; la pantalla lo dice. */
    esperaDelXmlAgotada: esperandoXml && enEspera > MAX_CONSULTAS_EN_ESPERA,
    /** T10 ronda 1 (M4): una consulta ahora, y vuelve a esperar sola (otra vez con tope). */
    volverAConsultar: () => {
      setEnEspera(0)
      void q.refetch()
    },
  }
}

/**
 * Timbra la nota de crédito de un reembolso.
 *
 * 🔴 Irreversible (documento fiscal real): el caller confirma antes. No se hace toast de
 * error aquí — cada status necesita su propio texto (409 regla de negocio, 422 validación,
 * 502 PAC), así que el componente ramifica sobre `err.response`.
 */
export function useEmitRefundCreditNote() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation({
    // C2 (Tarea 9): `{ refundId, eleccion }` para «acreditar por importe»; un `refundId` suelto es la emisión de siempre. T10 ronda 1 (M9):
    // `{ refundId, huella }` es la emisión de siempre atada a la vista previa que se vio.
    mutationFn: (v: string | { refundId: string; eleccion?: EleccionPorImporte; huella?: string }) =>
      typeof v === 'string'
        ? cfdiService.emitRefundCreditNote(venueId!, v)
        : cfdiService.emitRefundCreditNote(venueId!, v.refundId, v.eleccion, v.huella),
    // C2 · ronda QA (D2): también si falla. Tras un 502 la nota pudo quedar EN DUDA; recargada, el panel deja de ofrecer «Emitir» y dice
    // que la nota está en espera de confirmación.
    onSettled: (_data, _err, v) => {
      const refundId = typeof v === 'string' ? v : v.refundId
      queryClient.invalidateQueries({ queryKey: refundCreditNoteQueryKey(venueId, refundId) })
      queryClient.invalidateQueries({ queryKey: ['cfdis', venueId] })
    },
    onSuccess: data => {
      const cn = data?.creditNote
      // C2 · ronda QA (D7): el folio como lo escribe la lista («A-7»).
      const folio = cn ? [cn.serie, cn.folio].filter(Boolean).join('-') : ''
      toast({
        title: t('creditNote.toast.success', { defaultValue: 'Nota de crédito emitida' }),
        description: cn?.uuid
          ? t('creditNote.toast.successDetail', { folio, uuid: cn.uuid, defaultValue: `${folio} · ${cn.uuid}` })
          : undefined,
      })
    },
    // Error handling intencionalmente en el caller (texto por status).
  })
}

/**
 * Sustituir una factura equivocada. Devuelve el resultado COMPLETO al caller (no sólo un toast)
 * porque lo que importa —si la original quedó cancelada o sigue vigente— cambia el texto que ve
 * el negocio, y darlo por hecho sería mentirle.
 */
export function useReplaceCfdi() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ cfdiId }: { cfdiId: string }) => cfdiService.replaceCfdi(venueId!, cfdiId),
    onSuccess: res => {
      // C2 · ronda QA (D4): la cancelación de la ORIGINAL quedó en duda: la fila no dirá «enviando» mientras corre el reloj del servidor.
      // Micro-ronda final (nit D4): sin `enDuda`, la de antes ya no aplica.
      if (res?.enDuda) recordarCancelacionEnDuda(res.original?.id)
      else olvidarCancelacionEnDuda(res?.original?.id)
      queryClient.invalidateQueries({ queryKey: ['cfdis', venueId] })
    },
    // Sin toast ni manejo de error aquí: el diálogo los pinta con el detalle del desenlace.
  })
}

/** Reenvía por correo una factura timbrada (PDF + XML). Sin correo, al del receptor registrado al facturar. */
export function useSendCfdiEmail() {
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation({
    mutationFn: ({ cfdiId, email }: { cfdiId: string; email?: string }) => cfdiService.sendCfdiEmail(venueId!, cfdiId, email),
    onSuccess: data => {
      // Sin destino = el correo que el cliente dio al facturar y que no conocemos aquí (facturas viejas).
      toast({ title: data.destination ? t('toast.emailSent', { destination: data.destination }) : t('toast.emailSentRegistered') })
    },
    onError: (err: any) => {
      toast({ title: t('toast.emailError'), description: apiErrorDescription(err), variant: 'destructive' })
    },
  })
}

/** Cancel an issued CFDI with a SAT motivo (01-04). */
export function useCancelCfdi() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation({
    mutationFn: ({ cfdiId, data }: { cfdiId: string; data: CancelCfdiRequest }) => cfdiService.cancelCfdi(venueId!, cfdiId, data),
    onSuccess: (res, { cfdiId }) => {
      // C2 · ronda QA (D4): «en duda» dicho aquí ⇒ la fila no dirá «enviando» de esta factura mientras corre el reloj del servidor.
      // Micro-ronda final (nit D4): un intento nuevo sin `enDuda` borra la duda recordada.
      if (res?.enDuda) recordarCancelacionEnDuda(res.cfdiId ?? cfdiId)
      else olvidarCancelacionEnDuda(res?.cfdiId ?? cfdiId)
      queryClient.invalidateQueries({ queryKey: ['cfdis', venueId] })
      // C2 · T10 (M9 de la T2): un rechazo concluyente contesta 200 `REJECTED`; el aviso dice que NO quedó y por qué (el texto del
      // servidor), nunca «Cancelación solicitada.».
      if (res?.cancelStatus === 'REJECTED' || res?.estado === 'RECHAZADA') {
        toast({
          title: t('toast.cancelRejected'),
          description: res?.motivoRechazoCancelacion || t('toast.cancelRejectedDetail'),
          variant: 'destructive',
        })
        return
      }
      // C2: el servidor dice en qué quedó la cancelación. EN DUDA = el SAT no contestó claro: no se debe pedir otra vez (sólo consulta).
      // Ronda 1 (I1): `enDuda` del servidor manda; `ENVIANDO` no afirma que el SAT la tiene (texto neutro).
      const enDuda = res?.enDuda || res?.estado === 'CANCELACION_EN_DUDA'
      const descripcion = enDuda
        ? t('cancelacion.enDuda')
        : res?.estado === 'EN_TRAMITE'
          ? t('cancelacion.enTramite')
          : res?.estado === 'ENVIANDO'
            ? t('cancelacion.enviando')
            : undefined
      // C2-pulido (m1 de la revisión): el «en duda» trae una instrucción (consulta su estado): dura lo que los demás avisos de espera.
      toast({
        title: t('toast.cancelRequested'),
        ...(descripcion ? { description: descripcion } : {}),
        ...(enDuda ? { variant: 'warning' as const, duration: DURACION_AVISO_LARGO_MS } : {}),
      })
    },
    onError: (err: any) => {
      toast({ title: t('toast.cancelError'), description: apiErrorDescription(err), variant: 'destructive' })
    },
  })
}

/** C2 · T10 ronda 1 (I-1): el texto de «Consultamos al SAT» según cómo quedó la cancelación. */
const TEXTO_DE_LA_CONSULTA: Record<string, string> = {
  EN_TRAMITE: 'cancelacion.consulta.enTramite',
  CANCELACION_EN_DUDA: 'cancelacion.consulta.enDuda',
  ENVIANDO: 'cancelacion.consulta.enviando',
  ANOTADA: 'cancelacion.consulta.enviando',
  CANCELADA: 'cancelacion.consulta.cancelada',
}

/**
 * C2 · T10 ronda 1 (I-1): «Consultar estado» de una cancelación pedida. Manda `{ soloConsultar: true }`: el servidor SÓLO consulta (GET al
 * PAC si la cancelación está pedida) y nunca anota ni envía un intento nuevo — eso lo pide una persona con «Cancelar». El aviso es el de una
 * consulta («Consultamos al SAT: …»), nunca «Cancelación solicitada.».
 */
export function useConsultarCancelacion() {
  const { venueId } = useCurrentVenue()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { t } = useTranslation('cfdi')

  return useMutation({
    mutationFn: ({ cfdiId }: { cfdiId: string }): Promise<CancelCfdiResponse> =>
      cfdiService.cancelCfdi(venueId!, cfdiId, { soloConsultar: true }),
    onSuccess: (res, { cfdiId }) => {
      queryClient.invalidateQueries({ queryKey: ['cfdis', venueId] })
      if (res?.estado === 'RECHAZADA' || res?.cancelStatus === 'REJECTED') {
        toast({
          title: t('cancelacion.consulta.rechazadaTitulo'),
          description: res?.motivoRechazoCancelacion || t('toast.cancelRejectedDetail'),
          variant: 'destructive',
        })
        return
      }
      // C2 · ronda QA (D4): si esta pestaña ya dijo «en duda» de esta factura, ENVIANDO se lee como en duda.
      const estado = conDudaConocida({ id: res?.cfdiId ?? cfdiId, estadoCancelacion: res?.estado }).estadoCancelacion
      const clave = (estado && TEXTO_DE_LA_CONSULTA[estado]) || 'cancelacion.consulta.sinCancelacion'
      toast({
        title: t('cancelacion.consulta.titulo'),
        description: t(clave),
        ...(estado === 'CANCELACION_EN_DUDA' ? { variant: 'warning' as const, duration: DURACION_AVISO_LARGO_MS } : {}),
      })
    },
    onError: (err: any) => {
      toast({ title: t('cancelacion.consulta.error'), description: apiErrorDescription(err), variant: 'destructive' })
    },
  })
}
