import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Sparkles, UserCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PermissionGate } from '@/components/PermissionGate'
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

/** Lo que pasó al tocar, con nombres: quiénes volvieron y, de las demás, por qué no. */
type Resultado = { volvieron: string[] } & Record<SeatCapNotRestoredReason, string[]>

/**
 * «Volver a activarlas» (hz:4f44541a:D13, rumbo B del founder): volver a un plan de pago ya no prende a nadie solo. Aquí quien
 * edita el equipo ve a quién apagó el tope y lo vuelve a prender. Parada 2 (founder «b», 14-dic): el aviso ya no adivina quién
 * volvería; nombra a las apagadas, el botón manda a esas, y el SERVIDOR, que decide con sus candados al escribir, dice quiénes
 * volvieron y por qué las demás no. Eso se queda en el aviso hasta «Entendido».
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
  // El resultado se respalda en el caché de consultas: al cambiar de pestaña dentro de Equipo el aviso se desmonta, y al
  // volver lo retoma hasta «Entendido» (Codex c6 #3). El estado de aquí lo pinta sin esperar al caché.
  const claveDelResultado = ['seatCapReactivationResult', venueId]
  const [resultado, setLocal] = useState<Resultado | null>(() => queryClient.getQueryData<Resultado>(claveDelResultado) ?? null)
  const setResultado = (r: Resultado | null) => {
    queryClient.setQueryData(claveDelResultado, r)
    setLocal(r)
  }
  // El segundo clic de un doble clic no manda otra vez ni cae en lo que aparece en el mismo sitio («Entendido», «Mejora tu plan»).
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)

  const reactivar = useMutation({
    mutationFn: (personas: SeatCapSuspendedPerson[]) =>
      reactivateSeatCapSuspended(
        venueId,
        personas.map(p => p.id),
      ),
    onSuccess: ({ restored, notRestored = [] }, personas) => {
      const nombres = new Map(personas.map(p => [p.id, nombreDe(p)]))
      if (notRestored.length === 0 && restored.length > 0) toast({ title: t('suspendedByCap.doneToast', { count: restored.length }) })
      else {
        const de = (razon: SeatCapNotRestoredReason) => notRestored.filter(n => n.reason === razon).map(n => nombres.get(n.id) ?? '')
        setResultado({
          volvieron: restored.map(id => nombres.get(id) ?? ''),
          NO_ROOM: de('NO_ROOM'),
          OUT_OF_REACH: de('OUT_OF_REACH'),
          NOT_SUSPENDED: de('NOT_SUSPENDED'),
        })
      }
      queryClient.invalidateQueries({ queryKey: ['seatStatus', venueId] })
      queryClient.invalidateQueries({ queryKey: ['team-members', venueId] })
      onRestored()
    },
    onError: (error: any) => toast({ title: error?.response?.data?.message || t('suspendedByCap.errorToast'), variant: 'destructive' }),
  })

  if (!resultado && (!suspendidas || suspendidas.total === 0)) return null

  const lugar = seatStatus?.cap == null ? Infinity : Math.max(0, seatStatus.cap - seatStatus.current)
  const puedeMejorar = PERMISOS_DE_SUSCRIPCIONES.every(p => can(p)) && PUESTOS_DE_FACTURACION.includes(String(role))
  const lista = (nombres: string[]) => nombres.join(', ')

  let principal: string
  const detalle: string[] = []
  let ofreceMejorar: boolean
  if (resultado) {
    principal =
      resultado.volvieron.length === 0
        ? t('suspendedByCap.resultNone')
        : t('suspendedByCap.resultBack', { count: resultado.volvieron.length, names: lista(resultado.volvieron) })
    if (resultado.NO_ROOM.length > 0)
      detalle.push(
        // Con el cupo de AHORA (Codex c6 #4): si después se liberó un lugar, ya no manda a mejorar el plan.
        `${t('suspendedByCap.resultNoRoom', { count: resultado.NO_ROOM.length, names: lista(resultado.NO_ROOM) })} ${t(
          lugar > 0 ? 'suspendedByCap.noRoomNowFits' : puedeMejorar ? 'suspendedByCap.noRoomUpgrade' : 'suspendedByCap.noRoomAskOwner',
        )}`,
      )
    if (resultado.OUT_OF_REACH.length > 0)
      detalle.push(t('suspendedByCap.resultOutOfReach', { count: resultado.OUT_OF_REACH.length, names: lista(resultado.OUT_OF_REACH) }))
    if (resultado.NOT_SUSPENDED.length > 0)
      detalle.push(t('suspendedByCap.resultNotSuspended', { count: resultado.NOT_SUSPENDED.length, names: lista(resultado.NOT_SUSPENDED) }))
    ofreceMejorar = resultado.NO_ROOM.length > 0 && puedeMejorar && lugar === 0
  } else {
    const deMas = suspendidas!.total - suspendidas!.people.length
    principal = t('suspendedByCap.title', { count: suspendidas!.total })
    detalle.push(lista(suspendidas!.people.map(nombreDe)) + (deMas > 0 ? ` ${t('suspendedByCap.more', { count: deMas })}` : ''))
    detalle.push(
      t('suspendedByCap.desc') + (lugar === 0 ? ` ${t(puedeMejorar ? 'suspendedByCap.full' : 'suspendedByCap.fullAskOwner')}` : ''),
    )
    ofreceMejorar = lugar === 0 && puedeMejorar
  }

  return (
    <PermissionGate permission="teams:update">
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
            <p className="font-medium text-foreground">{principal}</p>
            {detalle.map(texto => (
              <p key={texto} className="text-muted-foreground">
                {texto}
              </p>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          {ofreceMejorar && (
            <Button variant="outline" className="cursor-pointer" onClick={() => void conCandado(async () => onUpgrade())}>
              <Sparkles className="mr-2 h-4 w-4" />
              {t('suspendedByCap.upgradeCta')}
            </Button>
          )}
          {resultado ? (
            <Button
              data-tour="team-seatcap-dismiss"
              variant="outline"
              className="cursor-pointer"
              onClick={() => void conCandado(async () => setResultado(null))}
            >
              {t('suspendedByCap.dismiss')}
            </Button>
          ) : (
            lugar > 0 && (
              <Button
                data-tour="team-seatcap-reactivate"
                className="cursor-pointer"
                disabled={reactivar.isPending}
                aria-busy={reactivar.isPending}
                onClick={() => void conCandado(() => reactivar.mutateAsync(suspendidas!.people)).catch(() => undefined)}
              >
                {reactivar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('suspendedByCap.cta')}
              </Button>
            )
          )}
        </div>
      </div>
    </PermissionGate>
  )
}
