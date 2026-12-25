// Planes libres D3b (T4, plan B2–B4 «D3b · plan fino»): comprar un plan desde «Tu plan». Primero quién se queda si el plan nuevo trae
// menos usuarios (`DowngradeReconcileDialog`, el mismo de hoy), luego la cotización del SERVIDOR (lo que se cobra hoy, el crédito, lo que
// se deja) y sólo entonces «Pagar». La compra se guarda ANTES de aceptarla (`hybridIntent`): un doble toque, un corte de red o una
// recarga dan la misma compra (el SERVIDOR la reconoce por su llave). Lo aceptado lo sigue esta misma ventana. Si ya hay una compra
// esperando su pago (la dueña cerró la página de Stripe y volvió), no se cotiza otra: se enseña ésa con «Retomar el pago» o «Cancelarla»
// (el SERVIDOR rechazaría la segunda con un 409 que no le dice qué hacer).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DowngradeReconcileDialog } from '@/components/billing/DowngradeReconcileDialog'
import { HybridTermsSummary } from '@/components/billing/HybridCheckout'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LoadingButton } from '@/components/ui/loading-button'
import { FUNCIONES_PROXIMAMENTE } from '@/config/plan-comparison'
import { clearHybridAttempt, readHybridAttempt, saveHybridAttempt } from '@/lib/hybridIntent'
import { getDowngradePreview } from '@/services/features.service'
import { hybridBilling, type HybridPayment } from '@/services/hybridBilling.service'
import { type CotizacionDePlan, type Intervalo, planesLibres } from '@/services/planesLibres.service'
import { getIntlLocale } from '@/utils/i18n-locale'
import {
  EnlaceDePago,
  enRevision,
  esPagada,
  HablarDeLaCompra,
  NO_ABIERTA,
  useSeguimientoDeCompra,
  useTextoDelSeguimiento,
} from './seguimientoDeCompra'
import { esConflicto, REFRESH, serverCode, serverMessage } from './usePlanOperations'

export type PlanAComprar = { planId: string; planName: string; intervalo: Intervalo }

type Seleccion = { keep?: string[]; drop?: string[] }

function detallesDe(error: unknown): string[] {
  const details = (error as { response?: { data?: { details?: { featureCodes?: unknown } } } })?.response?.data?.details
  return Array.isArray(details?.featureCodes) ? details.featureCodes.filter((c): c is string => typeof c === 'string') : []
}

/**
 * Planes libres D2-5 (el alta): `ligaToken` viaja a la consulta de quién se queda y a la cotización (un plan oculto la exige en las dos,
 * Codex D2 plan r1 #3). `onPagada`, cuando el SERVIDOR dice que quedó pagada, para cerrar el alta: si falla o contesta `false`,
 * «Reintentar» (r1 #2). Si la dueña se va antes, el alta la encuentra al volver en su progreso (`compraDelAlta`, r2 #1).
 */
type DelAlta = {
  ligaToken?: string
  onPagada?: (purchaseId: string) => Promise<boolean | void>
}
type Props = { venueId: string; plan: PlanAComprar | null; onClose: () => void } & DelAlta

/**
 * Codex d3b r2 #1: cada vez que se abre un plan es una ventana nueva (`key`). Lo que pidió la anterior (una cotización que llega tarde, una
 * compra aceptada) muere con ella y nunca se pinta bajo otro plan.
 */
export function ComprarPlan({ plan, ...props }: Props) {
  // Al cerrar (plan null) la ventana se desmonta; de un plan a otro, la `key` la monta de nuevo.
  return plan ? <VentanaDeCompra key={`${plan.planId}:${plan.intervalo}`} plan={plan} {...props} /> : null
}

function VentanaDeCompra({
  venueId,
  plan,
  onClose,
  ligaToken,
  onPagada,
}: { venueId: string; plan: PlanAComprar; onClose: () => void } & DelAlta) {
  const { t, i18n } = useTranslation('billing')
  const client = useQueryClient()
  const [seleccion, setSeleccion] = useState<Seleccion>({})
  const [personasListas, setPersonasListas] = useState(false)
  const [porDejar, setPorDejar] = useState<string[] | null>(null)
  const [cotizacion, setCotizacion] = useState<CotizacionDePlan | null>(null)
  const [pago, setPago] = useState<HybridPayment | null>(null)
  // Codex d3b r1 #1: la compra retomada se nombra por SU plan, no por la columna que se tocó.
  const [nombreRetomada, setNombreRetomada] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const enVuelo = useRef(false)

  const refrescar = () => Promise.all([...REFRESH, 'hybrid-current'].map(key => client.invalidateQueries({ queryKey: [key, venueId] })))
  const cerrar = () => {
    void refrescar()
    onClose()
  }
  const money = (value: number) => new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(value)
  // Sin las que todavía salen como «Próximamente»: nadie las tiene, así que no las deja.
  const lista = (codes: string[]) =>
    codes
      .filter(code => !FUNCIONES_PROXIMAMENTE.includes(code))
      .map(code => t(`hybrid.featureNames.${code}`, { defaultValue: code }))
      .join(', ')

  const quienSeQueda = useQuery({
    queryKey: ['plan-quien-se-queda', venueId, plan?.planId, plan?.intervalo, ligaToken ?? null],
    queryFn: () =>
      getDowngradePreview(venueId, { planId: plan.planId, intervalo: plan.intervalo, ...(ligaToken ? { liga: ligaToken } : {}) }),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })

  const actual = useQuery({
    queryKey: ['hybrid-current', venueId],
    queryFn: () => hybridBilling.current(venueId),
    retry: false,
    staleTime: 0,
  })
  const abierta = !pago && actual.data && !NO_ABIERTA.includes(actual.data.status) ? actual.data : null
  const listaAbierta = abierta?.quote.lines.map(l => l.name).join(', ') ?? ''
  const retomar = useMutation({
    mutationFn: (c: { id: string; nombre: string }) => hybridBilling.resume(venueId, c.id),
    onSuccess: (p, c) => {
      setNombreRetomada(c.nombre)
      setPago(p)
    },
    onError: failure => {
      if (esConflicto(failure)) void refrescar()
    },
  })
  const cancelarAbierta = useMutation({
    mutationFn: (id: string) => hybridBilling.cancel(venueId, id),
    onSuccess: (_r, id) => {
      clearHybridAttempt(venueId, id)
      void actual.refetch()
    },
    onError: failure => {
      if (esConflicto(failure)) void refrescar()
    },
  })
  // B4: junto a la compra abierta sólo sale lo que falló al retomarla o cancelarla, nunca la cotización o el «Pagar» de antes (`error`).
  const errorDeLaAbierta = retomar.error ?? cancelarAbierta.error

  const cotizar = useMutation({
    mutationFn: (s: Seleccion) =>
      planesLibres.cotizar(venueId, {
        planId: plan.planId,
        intervalo: plan.intervalo,
        ...(ligaToken ? { ligaToken } : {}),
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
      if (esConflicto(failure)) void refrescar()
    },
  })
  const cotizarCon = (s: Seleccion) => {
    setSeleccion(s)
    setError(null)
    setCotizacion(null)
    cotizar.mutate(s)
  }

  // Sin personas que elegir (o ya elegidas) y sin una compra abierta, se cotiza en cuanto se sabe. También cuando la abierta deja de
  // estarlo (se pagó o se canceló, aquí o en otra pestaña): lo que se cotizó o falló antes de verla ya no vale.
  const preview = quienSeQueda.data
  // Con una compra ya aceptada o retomada (`pago`), nunca se cotiza otra.
  const sinAbierta = actual.isSuccess && !abierta && !pago
  const requiereElegir = !!preview?.required && !personasListas && sinAbierta
  useEffect(() => {
    if (sinAbierta && preview && (!preview.required || personasListas) && !cotizar.isPending && !porDejar) cotizarCon(seleccion)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview?.required, sinAbierta])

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
        setAviso(t('tuPlan.d3b.compra.cambioElPrecio'))
        cotizarCon(seleccion)
      } else {
        setError(serverMessage(failure, t('tuPlan.d3b.errorGeneral')))
        if (esConflicto(failure)) void refrescar()
      }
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

  const seguimiento = useSeguimientoDeCompra(venueId, pago, () => void refrescar())
  const textoDelSeguimiento = useTextoDelSeguimiento()

  // D2-5: con la compra pagada, el alta se cierra UNA vez (candado síncrono); si falla, «Reintentar» la vuelve a pedir.
  const [cierreDelAlta, setCierreDelAlta] = useState<'pendiente' | 'enCurso' | 'fallo' | 'listo'>('pendiente')
  const cierreEnVuelo = useRef(false)
  const cerrarAlta = (purchaseId: string) => {
    if (!onPagada || cierreEnVuelo.current) return
    cierreEnVuelo.current = true
    setCierreDelAlta('enCurso')
    onPagada(purchaseId)
      .then(ok => setCierreDelAlta(ok === false ? 'fallo' : 'listo'))
      .catch(() => setCierreDelAlta('fallo'))
      .finally(() => (cierreEnVuelo.current = false))
  }
  useEffect(() => {
    if (pago && seguimiento.listo && cierreDelAlta === 'pendiente') cerrarAlta(pago.purchaseId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pago, seguimiento.listo, cierreDelAlta])

  const nombre = nombreRetomada ?? plan.planName

  // Codex d3b r1 #5: sin saber si hay una compra abierta no se cotiza; si la lectura falló, se dice con «Reintentar».
  if (actual.isError && !pago)
    return (
      <Dialog open onOpenChange={open => !open && cerrar()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t(onPagada ? 'tuPlan.d3b.compra.tituloAlta' : 'tuPlan.d3b.compra.titulo', { plan: plan.planName })}</DialogTitle>
          </DialogHeader>
          <p role="alert" className="text-sm text-destructive">
            {serverMessage(actual.error, t('tuPlan.d3b.errorGeneral'))}
          </p>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={cerrar}>
              {t('tuPlan.d3b.cerrar')}
            </Button>
            <Button onClick={() => void actual.refetch()} data-tour="tu-plan-comprar-reintentar">
              {t('tuPlan.reintentar')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )

  // Codex d3b r2 #6: una compra ya pagada sólo se está activando (o Avoqado la revisa); no se retoma ni se cancela.
  if (abierta && (esPagada(abierta.status) || enRevision(abierta)))
    return (
      <Dialog open onOpenChange={open => !open && cerrar()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t(onPagada ? 'tuPlan.d3b.compra.tituloAlta' : 'tuPlan.d3b.compra.titulo', { plan: plan.planName })}</DialogTitle>
            <DialogDescription>
              {t(enRevision(abierta) ? 'tuPlan.d3b.abierta.revision' : 'tuPlan.d3b.abierta.activando', { lista: listaAbierta })}
            </DialogDescription>
          </DialogHeader>
          {enRevision(abierta) && <HablarDeLaCompra lista={listaAbierta} />}
          <DialogFooter>
            <Button onClick={cerrar}>{t('tuPlan.d3b.cerrar')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )

  if (abierta)
    return (
      <Dialog open onOpenChange={open => !open && cerrar()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('tuPlan.d3b.enCurso.titulo')}</DialogTitle>
            <DialogDescription>{t('tuPlan.d3b.enCurso.texto', { lista: listaAbierta, plan: plan.planName })}</DialogDescription>
          </DialogHeader>
          {errorDeLaAbierta && (
            <p role="alert" className="text-sm text-destructive">
              {serverMessage(errorDeLaAbierta, t('tuPlan.d3b.errorGeneral'))}
            </p>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <LoadingButton
              variant="outline"
              isLoading={cancelarAbierta.isPending}
              disabled={cancelarAbierta.isPending || retomar.isPending}
              onClick={() => {
                // Candado síncrono, compartido con «Retomar»: el segundo toque no llega al SERVIDOR.
                if (enVuelo.current) return
                enVuelo.current = true
                retomar.reset()
                cancelarAbierta.mutate(abierta.id, { onSettled: () => (enVuelo.current = false) })
              }}
              data-tour="tu-plan-comprar-cancelar-abierta"
            >
              {t('tuPlan.d3b.enCurso.cancelar')}
            </LoadingButton>
            <LoadingButton
              isLoading={retomar.isPending}
              disabled={retomar.isPending || cancelarAbierta.isPending}
              onClick={() => {
                if (enVuelo.current) return
                enVuelo.current = true
                cancelarAbierta.reset()
                retomar.mutate({ id: abierta.id, nombre: listaAbierta }, { onSettled: () => (enVuelo.current = false) })
              }}
              data-tour="tu-plan-comprar-retomar"
            >
              {t('tuPlan.d3b.enCurso.retomar')}
            </LoadingButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )

  if (requiereElegir && preview)
    return (
      <DowngradeReconcileDialog
        open
        onClose={cerrar}
        preview={preview}
        confirmLabel={t('tuPlan.d3b.compra.seguir')}
        textos={{
          titulo: t('tuPlan.d3b.quien.titulo', { plan: plan.planName, cap: preview.cap }),
          cuerpo: t('tuPlan.d3b.quien.alComprar', { currentActive: preview.currentActive }),
        }}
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

  // Un solo error a la vez, y ninguno junto al seguimiento de lo ya aceptado.
  const errorALaVista = pago
    ? null
    : (error ?? (quienSeQueda.isError ? serverMessage(quienSeQueda.error, t('tuPlan.d3b.errorGeneral')) : null))
  const hoy = cotizacion ? Number(cotizacion.quote.dueNow) : 0
  const credito = cotizacion ? Number(cotizacion.quote.credit) : 0
  const saldo = cotizacion ? Number(cotizacion.quote.existingBalance) : 0 // Como en Stripe: negativo = a favor.

  return (
    <Dialog open onOpenChange={open => !open && cerrar()}>
      <DialogContent className="sm:max-w-lg" data-tour="tu-plan-comprar">
        <DialogHeader>
          <DialogTitle>{t(onPagada ? 'tuPlan.d3b.compra.tituloAlta' : 'tuPlan.d3b.compra.titulo', { plan: nombre })}</DialogTitle>
          <DialogDescription>
            {pago
              ? textoDelSeguimiento(seguimiento, nombre)
              : porDejar
                ? t('tuPlan.d3b.compra.dejarTitulo', { plan: plan.planName })
                : cotizacion || errorALaVista
                  ? null
                  : t('tuPlan.d3b.cargando')}
          </DialogDescription>
        </DialogHeader>

        {porDejar && !pago && (
          <div className="space-y-2 text-sm" data-tour="tu-plan-comprar-dejar">
            <p>{t('tuPlan.d3b.compra.dejaras', { lista: lista(porDejar) })}</p>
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
            {saldo !== 0 && (
              <p className="text-muted-foreground">{`${t(saldo < 0 ? 'hybrid.balance' : 'hybrid.balanceDue')}: ${money(Math.abs(saldo))}`}</p>
            )}
            {lista(cotizacion.quote.droppedFeatureCodes) && (
              <p>{t('tuPlan.d3b.compra.dejaras', { lista: lista(cotizacion.quote.droppedFeatureCodes) })}</p>
            )}
            {cotizacion.aviso && <p className="text-muted-foreground">{cotizacion.aviso}</p>}
            {/* Con $0 hoy, la tarjeta es la de los cobros de después. Sin tarjeta y sin nada que cobrar no se abre Stripe: no se anuncia. */}
            {(hoy > 0 || cotizacion.paymentCard?.last4) && (
              <p className="text-muted-foreground">
                {cotizacion.paymentCard?.last4
                  ? t(hoy > 0 ? 'tuPlan.d3b.compra.conTarjeta' : 'tuPlan.d3b.compra.tarjetaDespues', {
                      last4: cotizacion.paymentCard.last4,
                    })
                  : t('tuPlan.d3b.compra.sinTarjeta')}
              </p>
            )}
          </div>
        )}

        {pago && seguimiento.urlDePago && <EnlaceDePago url={seguimiento.urlDePago} dataTour="tu-plan-comprar-abrir-pago" />}
        {seguimiento.revision && <HablarDeLaCompra lista={nombre} />}

        {cierreDelAlta === 'fallo' && (
          <p role="alert" className="text-sm text-destructive">
            {t('tuPlan.d3b.compra.altaSinTerminar')}
          </p>
        )}

        {aviso && <p className="text-sm font-medium">{aviso}</p>}
        {errorALaVista && (
          <p role="alert" className="text-sm text-destructive">
            {errorALaVista}
          </p>
        )}

        <DialogFooter>
          {pago && (cierreDelAlta === 'fallo' || cierreDelAlta === 'enCurso') ? (
            <LoadingButton
              isLoading={cierreDelAlta === 'enCurso'}
              disabled={cierreDelAlta === 'enCurso'}
              onClick={() => cerrarAlta(pago.purchaseId)}
              data-tour="setup-plan-cerrar-alta-reintentar"
            >
              {t('tuPlan.reintentar')}
            </LoadingButton>
          ) : pago ? (
            <Button variant={seguimiento.urlDePago ? 'outline' : 'default'} onClick={cerrar}>
              {t('tuPlan.d3b.cerrar')}
            </Button>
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
          ) : errorALaVista ? (
            <Button onClick={cerrar}>{t('tuPlan.d3b.cerrar')}</Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
