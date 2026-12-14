import { useState } from 'react'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Sparkles, UserCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PermissionGate } from '@/components/PermissionGate'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import {
  reactivateSeatCapSuspended,
  type SeatCapNotRestoredReason,
  type SeatCapSuspendedPerson,
  type SeatStatus,
} from '@/services/features.service'

/**
 * «Mejora tu plan» lleva a Facturación › Suscripciones: la abren ADMIN, OWNER y SUPERADMIN con `billing:read` y
 * `billing:subscriptions:read`, como sus dos rutas (venueRoutes). Sin los tres, el botón rebotaría (Codex c4 #3).
 */
const PUESTOS_DE_FACTURACION = ['ADMIN', 'OWNER', 'SUPERADMIN']
// Los de la ruta de Suscripciones y el de cambiar el plan ahí (Codex c5 #6): sin éste la página abre con los controles apagados.
const PERMISOS_DE_SUSCRIPCIONES = ['billing:read', 'billing:subscriptions:read', 'billing:subscriptions:manage']

const nombreDe = (p: SeatCapSuspendedPerson) => `${p.firstName} ${p.lastName}`.trim()

/**
 * De dos lecturas del cupo, la que el SERVIDOR empezó después (`readAt`, su reloj): ésa vio lo último guardado. Así una respuesta
 * que llega tarde no pisa una lectura más nueva ni al revés, sin adivinar en el panel (Codex c12). Sin hora (un SERVIDOR
 * anterior), la que llega.
 */
/** Tras un resultado que no se supo, cuándo se vuelve a leer la lista otra vez. */
export const RELECTURA_TRAS_LA_DUDA_MS = 10_000

const laMasNueva = (antes: SeatStatus | undefined, nueva: SeatStatus): SeatStatus =>
  antes?.readAt && nueva.readAt && Date.parse(antes.readAt) > Date.parse(nueva.readAt) ? antes : nueva

/** Lo que pasó al tocar, con nombres: quiénes volvieron y, de las demás, por qué no. */
type Resultado = { volvieron: string[] } & Record<SeatCapNotRestoredReason, string[]>

/**
 * «Volver a activarlas» (hz:4f44541a:D13, rumbo B del founder): volver a un plan de pago ya no prende a nadie solo. Aquí quien
 * edita el equipo ve a quién apagó el tope y lo vuelve a prender. Parada 2 (founder «b», 14-dic): el aviso ya no adivina quién
 * volvería; nombra a las apagadas, el botón manda a esas, y el SERVIDOR, que decide con sus candados al escribir, dice quiénes
 * volvieron y por qué las demás no. Parada 3 (founder «a», 14-dic): eso sale en una VENTANA, «Volviendo a activar…» y luego el
 * resultado, que se cierra con «Entendido». No se guarda en la pantalla (Codex c7 #1–#3): no lo ve otra cuenta, no se pierde al
 * cambiar de pestaña, porque con la ventana abierta no se puede, y no lo mezcla con un cupo leído antes del toque. Parada 4
 * (founder «a», 14-dic): una sola fuente. La ventana sólo informa (quién volvió y por qué no) y el cupo que contesta el SERVIDOR
 * pinta el aviso de atrás, que es el único que ofrece «Mejora tu plan» o «Volver a activarlas» (Codex c9 #2 y #4).
 */
export function SeatCapSuspendedNotice({
  venueId,
  seatStatus,
  onUpgrade,
  onRestored,
}: {
  venueId: string
  seatStatus: SeatStatus | undefined
  onUpgrade: () => void
  onRestored: () => void
}) {
  const { t } = useTranslation('team')
  const { toast } = useToast()
  const { can, role } = useAccess()
  const queryClient = useQueryClient()
  const suspendidas = seatStatus?.suspendedByCap
  // `abierta` aparte del resultado: al cerrar, la ventana se desvanece con lo que dijo y no con «Volviendo a activar…».
  const [ventana, setVentana] = useState<{ abierta: boolean; resultado: Resultado | null } | null>(null)
  // «Mandando» se comparte entre pantallas (Codex c8 #2): si el aviso se desmonta y vuelve con la petición en camino, el botón
  // sigue apagado.
  const claveDelEnvio = ['seatCapReactivate', venueId]
  const mandando = useIsMutating({ mutationKey: claveDelEnvio }) > 0
  // El botón sólo espera al envío, nunca a la relectura de la lista (parada 7): volver a tocar es seguro porque el SERVIDOR no
  // prende a nadie dos veces y la ventana dice quién ya había vuelto.
  // El segundo clic de un doble clic no manda otra vez ni cae en lo que aparece después («Entendido»).
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)

  const reactivar = useMutation({
    mutationKey: claveDelEnvio,
    // Sin red falla al momento en vez de quedarse en pausa con la ventana abierta (Codex c8 #1); el SERVIDOR colgado lo corta
    // el tope de la petición (features.service).
    networkMode: 'always',
    mutationFn: (personas: SeatCapSuspendedPerson[]) =>
      reactivateSeatCapSuspended(
        venueId,
        personas.map(p => p.id),
      ),
    onSuccess: async ({ restored, notRestored = [], seatStatus: cupoNuevo }, personas) => {
      const nombres = new Map(personas.map(p => [p.id, nombreDe(p)]))
      if (notRestored.length === 0 && restored.length > 0) {
        setVentana(null)
        toast({ title: t('suspendedByCap.doneToast', { count: restored.length }) })
      } else {
        const de = (razon: SeatCapNotRestoredReason) => notRestored.filter(n => n.reason === razon).map(n => nombres.get(n.id) ?? '')
        setVentana({
          abierta: true,
          resultado: {
            volvieron: restored.map(id => nombres.get(id) ?? ''),
            NO_ROOM: de('NO_ROOM'),
            OUT_OF_REACH: de('OUT_OF_REACH'),
            NOT_SUSPENDED: de('NOT_SUSPENDED'),
          },
        })
      }
      // El aviso de atrás se pinta con el cupo que contestó el SERVIDOR, salvo que ya haya una lectura que él empezó después (una
      // que siga en camino se cancela y se pide otra). Si no lo mandó (uno anterior, o su lectura falló), sólo se vuelve a leer.
      // Nada se calcula en el panel (Codex c12).
      await queryClient.cancelQueries({ queryKey: ['seatStatus', venueId] })
      if (cupoNuevo) queryClient.setQueryData<SeatStatus>(['seatStatus', venueId], antes => laMasNueva(antes, cupoNuevo))
      queryClient.invalidateQueries({ queryKey: ['seatStatus', venueId] })
      queryClient.invalidateQueries({ queryKey: ['team-members', venueId] })
      onRestored()
    },
    onError: (error: any) => {
      setVentana(null)
      // Sin respuesta del SERVIDOR (red caída, tope de 30 s o un 502/503/504 del intermediario) no se sabe si alcanzó a prenderlas:
      // se pide la lista otra vez (sin red, TanStack la lee al volver la conexión) y se dice así (Codex c9 #3).
      queryClient.invalidateQueries({ queryKey: ['seatStatus', venueId] })
      queryClient.invalidateQueries({ queryKey: ['team-members', venueId] })
      const sinRespuesta = !error?.response || [502, 503, 504].includes(error.response.status)
      // El SERVIDOR pudo guardar después de esa lectura: se lee una vez más (Codex c16 #1). Si la de enseguida sigue en camino,
      // no se corta: ésa también trae lo nuevo (Codex c17 #1).
      // ponytail: una sola relectura; si tarda más, la guía dice recargar la página.
      if (sinRespuesta)
        setTimeout(() => {
          queryClient.invalidateQueries({ queryKey: ['seatStatus', venueId] }, { cancelRefetch: false })
          queryClient.invalidateQueries({ queryKey: ['team-members', venueId] }, { cancelRefetch: false })
        }, RELECTURA_TRAS_LA_DUDA_MS)
      toast({
        title: sinRespuesta ? t('suspendedByCap.unknownToast') : error.response.data?.message || t('suspendedByCap.errorToast'),
        variant: 'destructive',
      })
    },
  })

  const hayApagadas = !!suspendidas && suspendidas.total > 0
  if (!hayApagadas && !ventana?.abierta) return null

  const lugar = seatStatus?.cap == null ? Infinity : Math.max(0, seatStatus.cap - seatStatus.current)
  const puedeMejorar = PERMISOS_DE_SUSCRIPCIONES.every(p => can(p)) && PUESTOS_DE_FACTURACION.includes(String(role))
  const lista = (nombres: string[]) => nombres.join(', ')
  const resultado = ventana?.resultado ?? null

  // Lo que contestó el SERVIDOR al escribir; nada de la pantalla de antes del toque (Codex c7 #3).
  const detalleDelResultado: string[] = []
  if (resultado) {
    if (resultado.NO_ROOM.length > 0)
      detalleDelResultado.push(t('suspendedByCap.resultNoRoom', { count: resultado.NO_ROOM.length, names: lista(resultado.NO_ROOM) }))
    if (resultado.OUT_OF_REACH.length > 0)
      detalleDelResultado.push(
        t('suspendedByCap.resultOutOfReach', { count: resultado.OUT_OF_REACH.length, names: lista(resultado.OUT_OF_REACH) }),
      )
    if (resultado.NOT_SUSPENDED.length > 0)
      detalleDelResultado.push(
        t('suspendedByCap.resultNotSuspended', { count: resultado.NOT_SUSPENDED.length, names: lista(resultado.NOT_SUSPENDED) }),
      )
  }
  // Al cerrar se vuelve a leer el cupo: mientras la ventana estuvo abierta pudo vencer una invitación (Codex c15 #2).
  const cerrar = () => {
    setVentana(v => (v ? { ...v, abierta: false } : v))
    queryClient.invalidateQueries({ queryKey: ['seatStatus', venueId] })
  }

  return (
    <PermissionGate permission="teams:update">
      {hayApagadas && (
        <div
          data-tour="team-seatcap-suspended"
          role="status"
          className="flex flex-col gap-3 rounded-xl border border-input bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-400/15 text-amber-500">
              <UserCheck className="h-4 w-4" />
            </div>
            <div className="space-y-1 text-sm">
              <p className="font-medium text-foreground">{t('suspendedByCap.title', { count: suspendidas!.total })}</p>
              <p className="text-muted-foreground">
                {lista(suspendidas!.people.map(nombreDe)) +
                  (suspendidas!.total > suspendidas!.people.length
                    ? ` ${t('suspendedByCap.more', { count: suspendidas!.total - suspendidas!.people.length })}`
                    : '')}
              </p>
              <p className="text-muted-foreground">
                {t('suspendedByCap.desc') +
                  (lugar === 0 ? ` ${t(puedeMejorar ? 'suspendedByCap.full' : 'suspendedByCap.fullAskOwner')}` : '')}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            {lugar === 0 && puedeMejorar && (
              <Button variant="outline" className="cursor-pointer" onClick={() => void conCandado(async () => onUpgrade())}>
                <Sparkles className="mr-2 h-4 w-4" />
                {t('suspendedByCap.upgradeCta')}
              </Button>
            )}
            {lugar > 0 && (
              <Button
                data-tour="team-seatcap-reactivate"
                className="cursor-pointer"
                disabled={mandando || !!ventana?.abierta}
                aria-busy={mandando}
                onClick={() =>
                  // El error ya lo dice onError; tragarlo aquí deja el candado puesto también tras un 503 rápido, y el segundo
                  // clic de un doble clic no manda otra vez (Codex c14 #2).
                  void conCandado(() => {
                    setVentana({ abierta: true, resultado: null })
                    return reactivar.mutateAsync(suspendidas!.people).catch(() => undefined)
                  })
                }
              >
                {t('suspendedByCap.cta')}
              </Button>
            )}
          </div>
        </div>
      )}
      {/* Mientras espera no se cierra (ni con Escape): la respuesta tardía siempre tiene dónde pintarse. */}
      <AlertDialog open={!!ventana?.abierta} onOpenChange={abierta => !abierta && resultado && cerrar()}>
        <AlertDialogContent
          data-tour="team-seatcap-result"
          tabIndex={-1}
          // Con muchos nombres se desplaza dentro: «Entendido» nunca queda fuera de una pantalla chica (Codex c9 #5).
          className="max-h-[85vh] overflow-y-auto"
          // La ventana de alerta de Radix enfoca su «Cancelar» y ésta no tiene: sin esto el foco se queda atrás y el teclado
          // llega a «Invitaciones Pendientes» mientras espera (Codex c8 #2). Al salir el resultado, «Entendido» toma el foco.
          onOpenAutoFocus={e => {
            e.preventDefault()
            ;(e.currentTarget as HTMLElement | null)?.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              {!resultado && <Loader2 className="h-4 w-4 animate-spin" />}
              {!resultado
                ? t('suspendedByCap.working')
                : resultado.volvieron.length === 0
                  ? t('suspendedByCap.resultNone')
                  : t('suspendedByCap.resultBack', { count: resultado.volvieron.length, names: lista(resultado.volvieron) })}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-muted-foreground">
                {detalleDelResultado.map(texto => (
                  <p key={texto}>{texto}</p>
                ))}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {resultado && (
            <AlertDialogFooter>
              <Button
                data-tour="team-seatcap-dismiss"
                autoFocus
                className="cursor-pointer"
                onClick={() => void conCandado(async () => cerrar())}
              >
                {t('suspendedByCap.dismiss')}
              </Button>
            </AlertDialogFooter>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </PermissionGate>
  )
}
