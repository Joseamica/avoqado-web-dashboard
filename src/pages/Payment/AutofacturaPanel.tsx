/**
 * Autofactura (Flow A) — public self-invoice panel for the digital-receipt page.
 *
 * Mounts ONLY on the public receipt view (`/receipts/public/:accessKey`). A
 * customer who scanned the QR can capture their own fiscal data and stamp a CFDI
 * for their ticket — no login, no dashboard auth.
 *
 * The gate is SERVER-SIDE: the public endpoints below validate the merchant has
 * autofactura enabled, the ticket is paid + in-month + not already invoiced, and
 * rate-limit per IP / access key. The UI never reads dashboard permissions.
 *
 * Fetch pattern mirrors `ReceiptViewer`: plain `axios` against
 * `${VITE_API_URL}/api/v1/public/...` (NO `withCredentials`, NO `api` client),
 * error bodies read from `err.response.data`.
 */

import { useState } from 'react'
import axios from 'axios'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, Clock, Download, Loader2, Mail, MessageCircle, Receipt as ReceiptIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Form } from '@/components/ui/form'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PhoneInput } from '@/components/phone-input'
import {
  autofacturaReceptorSchema,
  EMPTY_AUTOFACTURA_RECEPTOR,
  type AutofacturaReceptorFormValues,
} from '@/pages/Cfdi/components/receptor-catalog'
import { ReceptorFields } from '@/pages/Cfdi/components/receptor-fields'

const API_BASE = import.meta.env.VITE_API_URL

/** Stamped CFDI as returned by the public endpoints. */
interface AutofacturaCfdi {
  uuid: string
  status?: string
  serie?: string
  folio?: string
  pdfUrl?: string
  xmlUrl?: string
}

/**
 * A status read where the ticket is already invoiced (STAMPED).
 *
 * The endpoint returns the MOST-RECENT CFDI of ANY status: a CANCELLED invoice
 * still carries `uuid` + `pdfUrl`, so we must gate STRICTLY on `status` — never
 * on the presence of `uuid`/`pdfUrl`. Otherwise a cancelled ticket would show
 * the (cancelled) download state and the customer could never re-invoice, even
 * though cancel-then-reissue is a normal SAT flow and the backend POST only
 * blocks while a STAMPED CFDI exists.
 */
function isStamped(cfdi: AutofacturaCfdi | null | undefined): cfdi is AutofacturaCfdi {
  return !!cfdi && cfdi.status === 'STAMPED'
}

/**
 * GET status. `autofacturaUnavailable` is OPTIONAL (older servers don't send it) and only comes when
 * `autofacturaAvailable` is false: DISABLED = the merchant doesn't offer it; FISCAL_BLOCK = the merchant
 * enabled it but THIS sale can't be invoiced to the cent. The reasons are written for the merchant and
 * never reach this public page. C2-pulido · G1: TIMBRE_EN_DUDA (nuevo y opcional) = la factura de la venta
 * quedó en duda en el PAC: se está procesando. ENCARGO_SIN_PAGAR (nuevo y opcional) = es de un encargo que
 * todavía no se paga completo; después sí se factura. Un `kind` que este recibo no conozca se trata como «no disponible».
 */
interface AutofacturaStatus {
  cfdi: AutofacturaCfdi | null
  autofacturaAvailable?: boolean
  autofacturaUnavailable?: { kind: 'DISABLED' | 'FISCAL_BLOCK' | 'TIMBRE_EN_DUDA' | 'ENCARGO_SIN_PAGAR' }
  /** C2 · T10 (opcional; sólo viene cuando es verdad): se pidió cancelar la factura y el SAT todavía no lo resuelve. Sigue vigente. */
  cancelacionEnTramite?: boolean
  /** hz:9509ef76:D2 (opcional; sólo si la cobró una app): con qué forma de pago saldrá la factura. */
  pagadoEnApp?: { app: string; clave: string }
}

type ResultState =
  | { kind: 'idle' }
  | { kind: 'success'; cfdi: AutofacturaCfdi }
  | { kind: 'validation'; reasons: string[] }
  | { kind: 'pacRejected'; message?: string }
  | { kind: 'forbidden' }
  | { kind: 'conflict'; message: string }
  | { kind: 'notFound' }
  | { kind: 'generic'; message: string }

/**
 * Map a CFDI/SAT error string to the receptor field it's about + a plain-language
 * hint, so we can surface it INLINE on that field instead of only as a generic
 * banner ("no se pudo facturar"). Order matters: the SAT "combination" error
 * ("DomicilioFiscalReceptor debe pertenecer al nombre asociado al RFC") mentions
 * RFC too, but the actionable field is the CP/name — so those are checked first.
 */
function fieldForCfdiError(
  msg: string,
): { field: 'rfc' | 'razonSocial' | 'codigoPostal' | 'regimenFiscal' | 'usoCfdi'; hint: string } | null {
  const m = msg.toLowerCase()
  if (/domicilio|c[oó]digo postal|codigo postal/.test(m))
    return { field: 'codigoPostal', hint: 'Revisa tu código postal — debe ser el de tu domicilio fiscal registrado en el SAT.' }
  if (/uso\s*(del)?\s*cfdi|usocfdi/.test(m))
    return { field: 'usoCfdi', hint: 'Este uso de CFDI no aplica a tu régimen. Elige otro de la lista.' }
  if (/r[eé]gimen/.test(m))
    return { field: 'regimenFiscal', hint: 'Revisa tu régimen fiscal (viene en tu Constancia de Situación Fiscal).' }
  if (/raz[oó]n social|nombre/.test(m))
    return { field: 'razonSocial', hint: 'El nombre debe coincidir EXACTO con tu Constancia (mayúsculas, sin "S.A. de C.V.").' }
  if (/rfc/.test(m)) return { field: 'rfc', hint: 'Revisa el RFC — no coincide o no está registrado en el SAT.' }
  return null
}

/** hz:dcc82294:D2: el botón va al final de un formulario con scroll; al fallar, el motivo aparece junto a él y a la vista. */
const llevarALaVista = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' })

export function AutofacturaPanel({ accessKey }: { accessKey: string }) {
  const { t } = useTranslation('cfdi')
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [abiertoEn, setAbiertoEn] = useState(0)
  const [result, setResult] = useState<ResultState>({ kind: 'idle' })

  // ── GET status on load: is this ticket already invoiced? Is self-invoicing
  //    even available for the merchant that took this payment? ─────────────────
  const {
    data: statusData,
    isLoading: isStatusLoading,
    isError: isStatusError,
    dataUpdatedAt: statusLeidoEn,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ['public-cfdi-status', accessKey],
    queryFn: async () => {
      const res = await axios.get<AutofacturaStatus>(`${API_BASE}/api/v1/public/receipt/${accessKey}/cfdi`)
      return res.data
    },
    enabled: !!accessKey,
    retry: 1,
  })

  const existingCfdi = statusData?.cfdi ?? null
  // The merchant/admin turned self-invoicing OFF → never offer it (default to
  // false until we know, so we don't flash a CTA the admin disabled).
  const autofacturaAvailable = statusData?.autofacturaAvailable ?? false
  const fiscalBlock = statusData?.autofacturaUnavailable?.kind === 'FISCAL_BLOCK'
  const stampInDoubt = statusData?.autofacturaUnavailable?.kind === 'TIMBRE_EN_DUDA'
  const orderNotPaid = statusData?.autofacturaUnavailable?.kind === 'ENCARGO_SIN_PAGAR'

  const form = useForm<AutofacturaReceptorFormValues>({
    resolver: zodResolver(autofacturaReceptorSchema),
    defaultValues: EMPTY_AUTOFACTURA_RECEPTOR,
  })

  // ── POST autofactura ────────────────────────────────────────────────────────
  const mutation = useMutation({
    mutationFn: async (values: AutofacturaReceptorFormValues) => {
      const res = await axios.post<{ cfdi: AutofacturaCfdi }>(`${API_BASE}/api/v1/public/receipt/${accessKey}/cfdi`, {
        rfc: values.rfc.toUpperCase(),
        razonSocial: values.razonSocial,
        regimenFiscal: values.regimenFiscal,
        codigoPostal: values.codigoPostal,
        usoCfdi: values.usoCfdi,
        email: values.email.trim(),
      })
      return res.data.cfdi
    },
    onSuccess: cfdi => {
      setResult({ kind: 'success', cfdi })
      setOpen(false)
    },
    onError: (err: unknown) => {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined
      const data = (axios.isAxiosError(err) ? err.response?.data : undefined) as
        { error?: string; code?: string; reasons?: string[]; message?: string } | undefined

      // Bloqueo fiscal: el server ya no manda motivos (son del comercio). Se cierra el formulario y el status
      // (que ahora dice FISCAL_BLOCK) pinta la tarjeta «Esta cuenta no se puede facturar en línea». Igual con el encargo
      // que dejó de estar pagado mientras llenaba el formulario (llega como 400).
      if (data?.code === 'FISCAL_BLOCK' || data?.code === 'ENCARGO_SIN_PAGAR') {
        setOpen(false)
        queryClient.invalidateQueries({ queryKey: ['public-cfdi-status', accessKey] })
        return
      }

      switch (status) {
        case 422: {
          const reasons =
            Array.isArray(data?.reasons) && data.reasons.length > 0 ? data.reasons : [data?.error || t('autofactura.errors.validation')]
          // Surface each field-specific reason ON its field (RFC, CP, régimen…).
          reasons.forEach(r => {
            const mapped = fieldForCfdiError(r)
            if (mapped) form.setError(mapped.field, { type: 'server', message: mapped.hint })
          })
          setResult({ kind: 'validation', reasons })
          return
        }
        case 502: {
          const mapped = data?.message ? fieldForCfdiError(data.message) : null
          if (mapped) form.setError(mapped.field, { type: 'server', message: mapped.hint })
          setResult({ kind: 'pacRejected', message: data?.message })
          return
        }
        case 403:
          setResult({ kind: 'forbidden' })
          setOpen(false)
          return
        case 409:
          // Could be "already invoiced" (then a stamped CFDI exists) or unpaid /
          // out-of-month (no CFDI). Refetch the status: if it now returns a
          // stamped CFDI we render the download state; otherwise the conflict
          // message below stays as the fallback.
          setResult({ kind: 'conflict', message: data?.error || t('autofactura.errors.conflict') })
          setOpen(false)
          queryClient.invalidateQueries({ queryKey: ['public-cfdi-status', accessKey] })
          return
        case 404:
          setResult({ kind: 'notFound' })
          setOpen(false)
          return
        default:
          // Nunca `err.message`: es de axios y sale en inglés («Network Error»). Reintentar es seguro: si ya se timbró, el servidor lo dice.
          setResult({ kind: 'generic', message: data?.error || t('autofactura.errors.generic') })
      }
    },
  })

  // ── Send the stamped factura to a WhatsApp number (post-success) ─────────────
  const [waPhone, setWaPhone] = useState('')
  const waMutation = useMutation({
    mutationFn: async (phone: string) => {
      await axios.post(`${API_BASE}/api/v1/public/receipt/${accessKey}/cfdi/whatsapp`, { phone })
    },
  })

  const onSubmit = (values: AutofacturaReceptorFormValues) => {
    // El motivo del intento anterior se va al reintentar: si vuelve a fallar igual, se anuncia y se lleva a la vista otra vez.
    setResult({ kind: 'idle' })
    // Clear any inline server errors from a previous attempt so stale hints don't linger.
    form.clearErrors(['rfc', 'razonSocial', 'codigoPostal', 'regimenFiscal', 'usoCfdi'])
    mutation.mutate(values)
  }

  const openForm = () => {
    form.reset(EMPTY_AUTOFACTURA_RECEPTOR)
    setResult({ kind: 'idle' })
    setOpen(true)
    // hz:9509ef76:D2 (Codex código r1 #4): el cliente pudo enseñar su comprobante con la página ya abierta y el dueño cambiar la forma
    // (31 → 28). Al abrir el formulario se vuelve a preguntar, y el aviso de la forma sale SÓLO con una respuesta posterior a abrirlo
    // (r3 #2): si esa consulta tarda, falla o espera la red, no hay aviso, nunca uno viejo. La factura sale siempre con la del
    // servidor, así que «Generar factura» no espera a nadie (r3 #4).
    setAbiertoEn(Date.now())
    void refetchStatus()
  }

  // While we don't yet know the status, don't flash a CTA.
  if (isStatusLoading) return null

  // ── Success view (just stamped) — rendered INSIDE the dialog so the send
  //    options don't get mixed with the receipt's own share buttons. ───────────
  if (result.kind === 'success') {
    const cfdi = result.cfdi
    const folio = [cfdi.serie, cfdi.folio].filter(Boolean).join('-')
    const sentEmail = form.getValues('email')
    const zipUrl = `${API_BASE}/api/v1/public/receipt/${accessKey}/cfdi/download`
    const waValid = /^\+\d{8,15}$/.test(waPhone)
    const closeSuccess = () => {
      queryClient.invalidateQueries({ queryKey: ['public-cfdi-status', accessKey] })
      setWaPhone('')
      waMutation.reset()
      setResult({ kind: 'idle' })
    }
    return (
      <Dialog open onOpenChange={o => !o && closeSuccess()}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto">
          <div className="space-y-5">
            <div className="space-y-3 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-500/10">
                <CheckCircle2 className="h-7 w-7 text-green-600 dark:text-green-400" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">{t('autofactura.success.title')}</h2>
                {folio && <p className="text-sm text-muted-foreground">{t('autofactura.success.folio', { folio })}</p>}
                <p className="text-xs font-mono text-muted-foreground break-all">{t('autofactura.success.uuid', { uuid: cfdi.uuid })}</p>
              </div>
            </div>

            <Button asChild size="lg" className="h-12 w-full">
              <a href={zipUrl} data-tour="autofactura-download-pdf">
                <Download className="mr-2 h-4 w-4" />
                {t('autofactura.downloadZip')}
              </a>
            </Button>

            {sentEmail && (
              <div className="flex items-center gap-2 rounded-xl bg-muted/60 px-4 py-3 text-sm text-muted-foreground">
                <Mail className="h-4 w-4 shrink-0" />
                <span>{t('autofactura.sentEmail', { email: sentEmail })}</span>
              </div>
            )}

            <div className="space-y-3 rounded-xl border border-input p-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <MessageCircle className="h-4 w-4 text-green-600" />
                {t('autofactura.whatsapp.title')}
              </div>
              {waMutation.isSuccess ? (
                <p className="flex items-center gap-2 text-sm text-green-600">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  {t('autofactura.whatsapp.sent')}
                </p>
              ) : (
                <>
                  <PhoneInput value={waPhone} onChange={setWaPhone} />
                  {waMutation.isError && <p className="text-sm text-destructive">{t('autofactura.whatsapp.error')}</p>}
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full"
                    disabled={!waValid || waMutation.isPending}
                    onClick={() => waMutation.mutate(waPhone)}
                  >
                    {waMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {t('autofactura.whatsapp.send')}
                  </Button>
                </>
              )}
            </div>

            <Button variant="ghost" className="w-full" onClick={closeSuccess}>
              {t('autofactura.close')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  // ── Already invoiced (from the GET status on load) → download state ─────────
  if (isStamped(existingCfdi)) {
    const folio = [existingCfdi.serie, existingCfdi.folio].filter(Boolean).join('-')
    return (
      <Card className="border-input shadow-sm">
        <CardContent className="space-y-4 p-6">
          <div className="space-y-3 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
              <ReceiptIcon className="h-6 w-6 text-primary" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">{t('autofactura.alreadyInvoiced')}</p>
              {folio && <p className="text-xs text-muted-foreground">{t('autofactura.success.folio', { folio })}</p>}
              {/* C2 · T10: sólo lectura; la factura sigue vigente (y descargable) mientras el SAT resuelve la cancelación. */}
              {statusData?.cancelacionEnTramite === true && (
                <p className="text-xs text-muted-foreground">{t('autofactura.cancelPending')}</p>
              )}
            </div>
          </div>
          {existingCfdi.pdfUrl ? (
            <>
              <Button asChild size="lg" className="h-12 w-full">
                <a href={`${API_BASE}/api/v1/public/receipt/${accessKey}/cfdi/download`} data-tour="autofactura-download-pdf">
                  <Download className="mr-2 h-4 w-4" />
                  {t('autofactura.downloadZip')}
                </a>
              </Button>
              <div className="space-y-3 rounded-xl border border-input p-4 text-left">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <MessageCircle className="h-4 w-4 text-green-600" />
                  {t('autofactura.whatsapp.title')}
                </div>
                {waMutation.isSuccess ? (
                  <p className="flex items-center gap-2 text-sm text-green-600">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {t('autofactura.whatsapp.sent')}
                  </p>
                ) : (
                  <>
                    <PhoneInput value={waPhone} onChange={setWaPhone} />
                    {waMutation.isError && <p className="text-sm text-destructive">{t('autofactura.whatsapp.error')}</p>}
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11 w-full"
                      disabled={!/^\+\d{8,15}$/.test(waPhone) || waMutation.isPending}
                      onClick={() => waMutation.mutate(waPhone)}
                    >
                      {waMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {t('autofactura.whatsapp.send')}
                    </Button>
                  </>
                )}
              </div>
            </>
          ) : (
            <p className="text-center text-sm text-muted-foreground">{t('autofactura.noPdf')}</p>
          )}
        </CardContent>
      </Card>
    )
  }

  // ── 409 (unpaid / out-of-month, no stamped cfdi) → informational message ─────
  if (result.kind === 'conflict') {
    return (
      <Card className="border-input shadow-sm">
        <CardContent className="p-6 text-center space-y-2">
          <AlertTriangle className="mx-auto h-6 w-6 text-amber-500" />
          <p className="text-sm text-muted-foreground">{result.message}</p>
        </CardContent>
      </Card>
    )
  }

  // ── 403 → merchant hasn't enabled autofactura → friendly, no form ───────────
  if (result.kind === 'forbidden') {
    return (
      <Card className="border-input shadow-sm">
        <CardContent className="p-6 text-center space-y-2">
          <ReceiptIcon className="mx-auto h-6 w-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t('autofactura.errors.forbidden')}</p>
        </CardContent>
      </Card>
    )
  }

  // ── 404 → receipt not found ─────────────────────────────────────────────────
  if (result.kind === 'notFound') {
    return (
      <Card className="border-input shadow-sm">
        <CardContent className="p-6 text-center space-y-2">
          <AlertTriangle className="mx-auto h-6 w-6 text-destructive" />
          <p className="text-sm text-muted-foreground">{t('autofactura.errors.notFound')}</p>
        </CardContent>
      </Card>
    )
  }

  // If the status GET itself failed, stay silent rather than block the receipt. A failed background refresh keeps what was
  // already shown (hz:9509ef76:D2, Codex código r2 #5): the customer may be halfway through the form.
  if (isStatusError && !statusData) return null

  // ── C2-pulido · G1: la factura de la venta quedó EN DUDA en el PAC (pudo haberla timbrado) → una ESPERA, no el formulario ──
  // Mismo texto que el 409 `TIMBRE_EN_DUDA` del POST. Cuando se confirma timbrada, el GET la enseña para descargar (arriba).
  if (!autofacturaAvailable && stampInDoubt) {
    return (
      <Card className="border-input shadow-sm" data-tour="autofactura-stamp-in-doubt">
        <CardContent className="space-y-3 p-6 text-center">
          <Clock className="mx-auto h-6 w-6 text-amber-500" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold">{t('autofactura.stampInDoubt.title')}</h2>
            <p className="text-sm text-muted-foreground">{t('autofactura.stampInDoubt.subtitle')}</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  // ── Encargos: los abonos no se facturan; se podrá cuando el encargo quede pagado → también es una ESPERA ──
  if (!autofacturaAvailable && orderNotPaid) {
    return (
      <Card className="border-input shadow-sm" data-tour="autofactura-order-not-paid">
        <CardContent className="space-y-3 p-6 text-center">
          <Clock className="mx-auto h-6 w-6 text-amber-500" />
          <p className="text-sm text-muted-foreground">{t('autofactura.orderNotPaid')}</p>
        </CardContent>
      </Card>
    )
  }

  // ── The merchant DID enable self-invoicing, but this sale can't be invoiced to the cent ──
  // Say so and tell them to ask the business for the invoice, instead of vanishing: a customer who was promised
  // autofactura and sees nothing reads it as broken. Only customer text here — the reasons are for the merchant.
  if (!autofacturaAvailable && fiscalBlock) {
    return (
      <Card className="border-input shadow-sm" data-tour="autofactura-fiscal-block">
        <CardContent className="space-y-3 p-6 text-center">
          <AlertTriangle className="mx-auto h-6 w-6 text-amber-500" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold">{t('autofactura.fiscalBlock.title')}</h2>
            <p className="text-sm text-muted-foreground">{t('autofactura.fiscalBlock.subtitle')}</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  // ── Merchant has self-invoicing DISABLED → render nothing ───────────────────
  // The admin decided this channel doesn't offer autofactura. The customer must
  // not even SEE the option: showing a CTA that then 403s reads as broken, not
  // as an intentional setting. (An already-stamped CFDI is handled above and
  // still shows its download state even if the flag was later turned off.)
  if (!autofacturaAvailable) return null

  // ── Default: the "Facturar mi cuenta" CTA + the form Dialog ─────────────────
  return (
    <Card className="border-input shadow-sm">
      <CardContent className="p-6 space-y-3 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <ReceiptIcon className="h-6 w-6 text-primary" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-semibold">{t('autofactura.cta.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('autofactura.cta.subtitle')}</p>
        </div>
        <Button size="lg" className="h-12 w-full sm:w-auto" onClick={openForm} data-tour="autofactura-btn">
          {t('autofactura.cta.button')}
        </Button>
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('autofactura.dialog.title')}</DialogTitle>
            <DialogDescription>{t('autofactura.dialog.subtitle')}</DialogDescription>
          </DialogHeader>

          {statusData?.pagadoEnApp && (
            <div className="rounded-2xl border border-input bg-muted/40 p-4 text-sm" data-tour="autofactura-pagado-en-app">
              {/* Codex código r4 #4: mientras llega la respuesta de después de abrir, el consejo sin la clave (nunca una vieja). */}
              {statusLeidoEn < abiertoEn
                ? t('autofactura.pagadoEnApp.consultando', { app: statusData.pagadoEnApp.app })
                : statusData.pagadoEnApp.clave === '31'
                  ? t('autofactura.pagadoEnApp.intermediario', { app: statusData.pagadoEnApp.app })
                  : t('autofactura.pagadoEnApp.tarjeta', {
                      app: statusData.pagadoEnApp.app,
                      forma: ['04', '28'].includes(statusData.pagadoEnApp.clave)
                        ? `${statusData.pagadoEnApp.clave} · ${t(`formaDePagoApp.claves.${statusData.pagadoEnApp.clave}`)}`
                        : statusData.pagadoEnApp.clave,
                    })}
            </div>
          )}

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <ReceptorFields form={form} emailRequired />

              {result.kind === 'validation' && (
                <div
                  role="alert"
                  ref={llevarALaVista}
                  className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-destructive"
                >
                  <div className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="h-4 w-4" />
                    {t('autofactura.errors.validation')}
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-7 text-sm">
                    {result.reasons.map((reason, i) => (
                      <li key={i}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.kind === 'pacRejected' && (
                <div
                  role="alert"
                  ref={llevarALaVista}
                  className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
                >
                  {result.message || t('autofactura.errors.pacRejected')}
                </div>
              )}

              {result.kind === 'generic' && (
                <div
                  role="alert"
                  ref={llevarALaVista}
                  className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
                >
                  {result.message}
                </div>
              )}

              <Button type="submit" size="lg" className="h-12 w-full" disabled={mutation.isPending} data-tour="autofactura-submit">
                {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('autofactura.dialog.submit')}
              </Button>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export default AutofacturaPanel
