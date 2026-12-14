import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Sparkles, UserCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PermissionGate } from '@/components/PermissionGate'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { reactivateSeatCapSuspended, type SeatCapSuspendedPerson, type SeatStatus } from '@/services/features.service'

/** Cuántos nombres se leen cuando nadie puede volver; los que SÍ volverían se nombran todos. */
const NOMBRES_A_LA_VISTA = 5

/**
 * «Mejora tu plan» lleva a Facturación › Suscripciones: la abren ADMIN, OWNER y SUPERADMIN con `billing:read` y
 * `billing:subscriptions:read`, como sus dos rutas (venueRoutes). Sin los tres, el botón rebotaría (Codex c4 #3).
 */
const PUESTOS_DE_FACTURACION = ['ADMIN', 'OWNER', 'SUPERADMIN']
// Los de la ruta de Suscripciones y el de cambiar el plan ahí (Codex c5 #6): sin éste la página abre con los controles apagados.
const PERMISOS_DE_SUSCRIPCIONES = ['billing:read', 'billing:subscriptions:read', 'billing:subscriptions:manage']

const nombreDe = (p: SeatCapSuspendedPerson) => `${p.firstName} ${p.lastName}`.trim()

/**
 * «Volver a activarlas» (hz:4f44541a:D13, rumbo B del founder): volver a un plan de pago ya no prende a nadie solo. Aquí quien
 * edita el equipo ve a quién apagó el tope y lo vuelve a prender. El SERVIDOR dice exactamente quiénes volverían con el lugar
 * del plan y el puesto de quien mira (`wouldRestore`); el aviso los nombra a todos y el botón manda esos y ningún otro
 * (Codex c3 #1 y #8). El SERVIDOR vuelve a decidir al escribir.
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
  // El segundo clic de un doble clic no manda otra vez: llegaría «No volvió nadie» encima del «Volvieron 3».
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)

  const volverian = suspendidas?.wouldRestore ?? []
  const ids = volverian.map(p => p.id)
  const lugar = seatStatus?.cap == null ? Infinity : Math.max(0, seatStatus.cap - seatStatus.current)

  const reactivar = useMutation({
    mutationFn: () => reactivateSeatCapSuspended(venueId, ids),
    onSuccess: ({ restored }) => {
      toast(
        restored.length === 0
          ? { title: t('suspendedByCap.noneToast'), variant: 'destructive' }
          : restored.length < ids.length
            ? { title: t('suspendedByCap.partialToast', { restored: restored.length, asked: ids.length }) }
            : { title: t('suspendedByCap.doneToast', { count: restored.length }) },
      )
      queryClient.invalidateQueries({ queryKey: ['seatStatus', venueId] })
      queryClient.invalidateQueries({ queryKey: ['team-members', venueId] })
      onRestored()
    },
    onError: (error: any) => toast({ title: error?.response?.data?.message || t('suspendedByCap.errorToast'), variant: 'destructive' }),
  })

  if (!suspendidas || suspendidas.total === 0) return null

  const quedan = suspendidas.total - volverian.length
  const puedeMejorar = PERMISOS_DE_SUSCRIPCIONES.every(p => can(p)) && PUESTOS_DE_FACTURACION.includes(String(role))
  // Las que se quedan, por su razón (Codex c4 #2): fuera del alcance de quien mira, o a su alcance pero fuera de este toque.
  // De éstas, caben en otro toque sólo los lugares que este toque no gaste (Codex c5 #4); las demás ya no caben en el plan.
  // Un SERVIDOR sin `withinReach` las cuenta todas como a su alcance.
  const fueraDeAlcance = suspendidas.withinReach === undefined ? 0 : Math.max(0, suspendidas.total - suspendidas.withinReach)
  const aSuAlcance = Math.max(0, quedan - fueraDeAlcance)
  const enEspera = Math.min(aSuAlcance, Math.max(0, lugar - volverian.length))
  const sinLugar = aSuAlcance - enEspera

  let quienes: string
  const porQue: string[] = []
  if (volverian.length > 0) {
    quienes = t('suspendedByCap.returning', { names: volverian.map(nombreDe).join(', ') })
    if (enEspera > 0) porQue.push(t('suspendedByCap.othersNext', { count: enEspera }))
    if (sinLugar > 0) porQue.push(t('suspendedByCap.othersFull', { count: sinLugar }))
    if (fueraDeAlcance > 0) porQue.push(t('suspendedByCap.othersReach', { count: fueraDeAlcance }))
  } else {
    const deMas = suspendidas.total - Math.min(suspendidas.people.length, NOMBRES_A_LA_VISTA)
    quienes =
      suspendidas.people.slice(0, NOMBRES_A_LA_VISTA).map(nombreDe).join(', ') +
      (deMas > 0 ? ` ${t('suspendedByCap.more', { count: deMas })}` : '')
    if (lugar === 0) porQue.push(t(puedeMejorar ? 'suspendedByCap.full' : 'suspendedByCap.fullAskOwner'))
    // Sólo con la respuesta del SERVIDOR se sabe que nadie está a su alcance; uno anterior no lo dice y no se inventa.
    else if (suspendidas.wouldRestore !== undefined) porQue.push(t('suspendedByCap.outOfReach', { count: suspendidas.total }))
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
            <p className="font-medium text-foreground">{t('suspendedByCap.title', { count: suspendidas.total })}</p>
            <p className="text-muted-foreground">{quienes}</p>
            <p className="text-muted-foreground">
              {t('suspendedByCap.desc')}
              {porQue.map(texto => ` ${texto}`).join('')}
            </p>
          </div>
        </div>
        {volverian.length > 0 ? (
          <Button
            data-tour="team-seatcap-reactivate"
            className="shrink-0 cursor-pointer"
            disabled={reactivar.isPending}
            aria-busy={reactivar.isPending}
            onClick={() => void conCandado(() => reactivar.mutateAsync()).catch(() => undefined)}
          >
            {reactivar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {quedan === 0 ? t('suspendedByCap.cta') : t('suspendedByCap.ctaSome', { count: volverian.length })}
          </Button>
        ) : (
          lugar === 0 &&
          puedeMejorar && (
            // Mismo candado que «Volver a activar»: en un doble clic, al prenderse la última que cabía este botón aparece en el
            // mismo sitio y el segundo toque llevaba a Suscripciones sin querer (visto en el navegador, full-testingv2).
            <Button variant="outline" className="shrink-0 cursor-pointer" onClick={() => void conCandado(async () => onUpgrade())}>
              <Sparkles className="mr-2 h-4 w-4" />
              {t('suspendedByCap.upgradeCta')}
            </Button>
          )
        )}
      </div>
    </PermissionGate>
  )
}
