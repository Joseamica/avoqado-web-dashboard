/**
 * hz:433063d4:D18 · Arriba del folio: el caso de la cuenta («Paquete sin respaldo», diseño §4.2) y el aviso de la terminal.
 * Salió dinero del paquete (la terminal devolvió por importe) y la cuenta ya no conserva lo del paquete: el gerente retira el paquete o el
 * negocio absorbe el faltante. Los dos botones releen bajo el candado en el SERVIDOR; si el faltante cambió, aquí se repintan los números.
 */
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { useCandado, useLlaveDeLaVentana } from '@/lib/llaveDeEnvio'
import { absorberFaltante, quitarAvisoDelPaquete, type PaqueteDelFolio } from '@/services/creditPackFolio.service'
import { useVenueDateTime } from '@/utils/datetime'

import {
  clasesDelPaquete,
  estaVivo,
  llaveNuevaTras,
  pesos,
  pideRepintar,
  releerSiQuedoEnDuda,
  textoDelRechazo,
  trasGuardar,
  useEstadoDelPaquete,
  useFolioAlDia,
  unidadDe,
} from '../paqueteDelFolio'
import { RetirePackDialog } from './PackRefundSheet'

interface Props {
  venueId: string
  orderId: string
  /** El folio como lo lee el negocio. */
  folio: string
}

const caja =
  'rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100'

export function PackCaseBanner({ venueId, orderId, folio }: Props) {
  const { t } = useTranslation('orders')
  const { formatTime, formatDate, formatDateISO } = useVenueDateTime()
  // Con la cuenta abierta, el caso aparece solo (una devolución de la terminal): sólo este lector pregunta cada 20 s.
  const { data: estado } = useEstadoDelPaquete(venueId, orderId, { sondear: true })
  const qc = useQueryClient()
  const cuantasDevoluciones = estado?.devolucionesDelFolio.length
  const vistas = useRef(cuantasDevoluciones)
  useEffect(() => {
    // Devoluciones que la cuenta no tenía: también se vuelve a leer la cuenta (sus pagos y su saldo).
    if (cuantasDevoluciones !== undefined && vistas.current !== undefined && cuantasDevoluciones > vistas.current)
      void qc.invalidateQueries({ queryKey: ['order', venueId, orderId] })
    vistas.current = cuantasDevoluciones
  }, [cuantasDevoluciones, qc, venueId, orderId])
  const { actualizando, fallo } = useFolioAlDia(venueId, orderId)
  const apagado = actualizando || fallo
  // El faltante se congela al tocar el botón (como «absorbe»): una relectura de fondo no cambia lo que se manda.
  // Cada confirmación recuerda el caso que se vio: su faltante y las devoluciones que lo abrieron (un caso que se cerró y se reabrió con el mismo
  // faltante es otro).
  const [retirar, setRetirar] = useState<{ paquete: PaqueteDelFolio; faltanteVistoCents: number; evidencia: string } | null>(null)
  const [absorber, setAbsorber] = useState<{ faltanteCents: number; evidencia: string } | null>(null)
  // Mientras su propia petición va en camino, la confirmación no se cierra: el cambio que llegue (su propio guardado) lo atiende la relectura.
  const [enVuelo, setEnVuelo] = useState(false)

  // Una confirmación abierta es del caso que se vio: si el caso se cierra, cambia su faltante o ese paquete ya no está vivo, se cierra y
  // se olvida (nunca reaparece sola ni manda lo viejo).
  const faltanteDeAhora = estado?.caso?.faltanteCents
  const evidenciaDeAhora = (estado?.caso?.evidencia ?? [])
    .map(e => e.refundPaymentId)
    .sort()
    .join('|')
  const retirarSigueVivo = !retirar || !!estado?.paquetes.some(p => p.orderItemId === retirar.paquete.orderItemId && estaVivo(p))
  useEffect(() => {
    if (enVuelo) return
    if (retirar && (retirar.faltanteVistoCents !== faltanteDeAhora || retirar.evidencia !== evidenciaDeAhora || !retirarSigueVivo))
      setRetirar(null)
    if (absorber && (absorber.faltanteCents !== faltanteDeAhora || absorber.evidencia !== evidenciaDeAhora)) setAbsorber(null)
  }, [faltanteDeAhora, evidenciaDeAhora, retirar, retirarSigueVivo, absorber, enVuelo])

  // Una confirmación con su petición en camino no se desmonta porque el caso ya no esté.
  if (!estado || (!estado.caso && estado.avisos.length === 0 && !estado.absorcion && !enVuelo)) return null
  const { caso, puede } = estado
  const vivos = estado.paquetes.filter(estaVivo)
  const irAlPaquete = () => {
    const id = (vivos[0] ?? estado.paquetes[0])?.orderItemId
    if (id) document.getElementById(`pack-line-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <div className="space-y-3">
      {caso && (
        <div role="status" className={`${caja} space-y-3`} data-testid="pack-case">
          <div className="space-y-1">
            <p className="font-semibold">{t('pack.case.title', { folio })}</p>
            <p className="text-sm">
              {t(vivos.length > 1 ? 'pack.case.summaryMany' : 'pack.case.summary', {
                kept: pesos(caso.conservadoVentaCents),
                needs: pesos(caso.pideCents),
              })}
            </p>
          </div>
          {caso.evidencia.length > 0 && (
            <ul className="space-y-0.5 text-sm">
              {caso.evidencia.map(e => (
                <li key={e.refundPaymentId}>
                  {[
                    e.origen === 'POR_FUERA'
                      ? t('pack.case.evidenceExternal', { amount: pesos(e.amountCents) })
                      : t('pack.case.evidence', { amount: pesos(e.amountCents) }),
                    e.origen === 'POR_FUERA' && e.quien,
                    formatTime(e.at),
                    e.terminal,
                    e.last4 && t('pack.case.card', { last4: e.last4 }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </li>
              ))}
            </ul>
          )}
          {vivos.map(p => {
            const clases = clasesDelPaquete(p)
            return (
              <div key={p.orderItemId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{clases ? t('pack.case.packLeft', { name: p.name, left: clases.restantes, total: clases.total }) : p.name}</span>
                {puede.retirar && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    disabled={apagado}
                    onClick={() => setRetirar({ paquete: p, faltanteVistoCents: caso.faltanteCents, evidencia: evidenciaDeAhora })}
                  >
                    {t('pack.actions.retire')}
                  </Button>
                )}
              </div>
            )
          })}
          {actualizando && <p className="text-sm">{t('pack.updating')}</p>}
          {puede.absorber && (
            <Button
              size="sm"
              className="rounded-full"
              disabled={apagado}
              onClick={() => setAbsorber({ faltanteCents: caso.faltanteCents, evidencia: evidenciaDeAhora })}
              data-tour="pack-absorb-btn"
            >
              {t('pack.case.absorb', { amount: pesos(caso.faltanteCents) })}
            </Button>
          )}
        </div>
      )}

      {estado.avisos.map(a => (
        <Aviso
          key={a.id}
          venueId={venueId}
          orderId={orderId}
          noticeId={a.id}
          amountCents={a.amountCents}
          puedeQuitar={puede.quitarAviso}
          onIrAlPaquete={irAlPaquete}
        />
      ))}

      {estado.absorcion && estado.absorcion.cents > 0 && (
        <p className="text-sm text-muted-foreground">
          {[
            t('pack.case.absorbedLine', { amount: pesos(estado.absorcion.cents) }),
            // De otro día que hoy (en la zona del negocio), también la fecha.
            formatDateISO(estado.absorcion.at) !== formatDateISO(new Date()) && formatDate(estado.absorcion.at),
            formatTime(estado.absorcion.at),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}

      {retirar && (
        <RetirePackDialog
          venueId={venueId}
          orderId={orderId}
          paquete={retirar.paquete}
          faltanteVistoCents={retirar.faltanteVistoCents}
          open
          onOpenChange={open => !open && setRetirar(null)}
          onPendiente={setEnVuelo}
        />
      )}
      {absorber !== null && (
        <AbsorberDialog
          venueId={venueId}
          orderId={orderId}
          faltanteVistoCents={absorber.faltanteCents}
          vivos={vivos}
          onClose={() => setAbsorber(null)}
          onPendiente={setEnVuelo}
        />
      )}
    </div>
  )
}

function AbsorberDialog({
  venueId,
  orderId,
  faltanteVistoCents,
  vivos,
  onClose,
  onPendiente,
}: {
  venueId: string
  orderId: string
  faltanteVistoCents: number
  vivos: PaqueteDelFolio[]
  onClose: () => void
  onPendiente?: (pendiente: boolean) => void
}) {
  const { t } = useTranslation('orders')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const qc = useQueryClient()
  const { llave, estrenar } = useLlaveDeLaVentana(true)
  const conCandado = useCandado()
  const conteos = vivos.map(clasesDelPaquete)
  const unidad = unidadDe(...vivos)
  const clases = conteos.every(Boolean) ? conteos.reduce((s, c) => s + (c?.restantes ?? 0), 0) : null

  const mutation = useMutation({
    mutationFn: () => absorberFaltante(venueId, orderId, { idempotencyKey: llave, faltanteVistoCents }),
    onSuccess: res => {
      toast({ title: res?.resultado === 'YA_TIENE_DINERO' ? t('pack.retire.alreadyFunded') : t('pack.case.absorbed') })
      trasGuardar(qc, venueId, orderId)
      onClose()
    },
  })
  useEffect(() => {
    onPendiente?.(mutation.isPending)
    return () => onPendiente?.(false)
  }, [mutation.isPending, onPendiente])
  const absorber = () =>
    conCandado(async () => {
      await mutation.mutateAsync().catch(err => {
        toast({ title: t('pack.errors.title'), description: textoDelRechazo(err, t), variant: 'destructive' })
        if (llaveNuevaTras(err)) estrenar()
        releerSiQuedoEnDuda(qc, venueId, orderId, err)
        // El faltante cambió (otro gerente, un cobro tardío): se cierra y el caso se repinta con los números de ahora.
        if (pideRepintar(err)) {
          trasGuardar(qc, venueId, orderId)
          onClose()
        }
      })
    })
  const importe = pesos(faltanteVistoCents)

  return (
    <AlertDialog open onOpenChange={open => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('pack.case.absorbTitle', { amount: importe })}</AlertDialogTitle>
          <AlertDialogDescription>
            {vivos.length > 1
              ? clases
                ? t('pack.case.absorbBodyMany', { count: clases, ...unidad })
                : t('pack.case.absorbBodyPackMany', unidad)
              : clases
                ? t('pack.case.absorbBody', { count: clases, ...unidad })
                : t('pack.case.absorbBodyPack', unidad)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutation.isPending}>{tCommon('cancel')}</AlertDialogCancel>
          <Button disabled={mutation.isPending} onClick={absorber}>
            {mutation.isPending ? t('pack.case.absorbing') : t('pack.case.absorb', { amount: importe })}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function Aviso({
  venueId,
  orderId,
  noticeId,
  amountCents,
  puedeQuitar,
  onIrAlPaquete,
}: {
  venueId: string
  orderId: string
  noticeId: string
  amountCents: number
  puedeQuitar: boolean
  onIrAlPaquete: () => void
}) {
  const { t } = useTranslation('orders')
  const { toast } = useToast()
  const qc = useQueryClient()
  const quitar = useMutation({
    mutationFn: () => quitarAvisoDelPaquete(venueId, orderId, noticeId),
    onSuccess: () => trasGuardar(qc, venueId, orderId),
    onError: err => toast({ title: t('pack.errors.title'), description: textoDelRechazo(err, t), variant: 'destructive' }),
  })

  return (
    <div role="status" className={`${caja} flex flex-wrap items-center justify-between gap-2`}>
      <p className="text-sm">{t('pack.notice.text', { amount: pesos(amountCents) })}</p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" className="rounded-full" onClick={onIrAlPaquete}>
          {t('pack.notice.goToPack')}
        </Button>
        {puedeQuitar && (
          <Button size="sm" variant="ghost" className="rounded-full" disabled={quitar.isPending} onClick={() => quitar.mutate()}>
            {t('pack.notice.dismiss')}
          </Button>
        )}
      </div>
    </div>
  )
}
