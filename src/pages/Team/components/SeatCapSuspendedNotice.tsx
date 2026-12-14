import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Sparkles, UserCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PermissionGate } from '@/components/PermissionGate'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { reactivateSeatCapSuspended, type SeatStatus } from '@/services/features.service'

/** Cuántos nombres se leen en el aviso; el resto va como «y N más». */
const NOMBRES_A_LA_VISTA = 5

/**
 * «Volver a activarlas» (hz:4f44541a:D13, rumbo B del founder): volver a un plan de pago ya no prende a nadie solo. Aquí la
 * dueña ve a quién apagó el tope y lo vuelve a prender. Manda SÓLO a las personas que el aviso enseña, y sólo las que caben:
 * las que se apagaron al último primero, en el mismo orden que el SERVIDOR. El SERVIDOR decide al final (cupo y puesto).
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
  const queryClient = useQueryClient()
  const suspendidas = seatStatus?.suspendedByCap
  // El segundo clic de un doble clic no manda otra vez: llegaría «No volvió nadie» encima del «Volvieron 3».
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)

  const lugar = seatStatus?.cap == null ? Infinity : Math.max(0, seatStatus.cap - seatStatus.current)
  const personas = suspendidas?.people ?? []
  const volverian = personas.slice(0, Number.isFinite(lugar) ? lugar : personas.length).map(p => p.id)

  const reactivar = useMutation({
    mutationFn: () => reactivateSeatCapSuspended(venueId, volverian),
    onSuccess: ({ restored }) => {
      const pedidas = volverian.length
      toast(
        restored.length === 0
          ? { title: t('suspendedByCap.noneToast'), variant: 'destructive' }
          : restored.length < pedidas
            ? { title: t('suspendedByCap.partialToast', { restored: restored.length, asked: pedidas }) }
            : { title: t('suspendedByCap.doneToast', { count: restored.length }) },
      )
      queryClient.invalidateQueries({ queryKey: ['seatStatus', venueId] })
      queryClient.invalidateQueries({ queryKey: ['team-members', venueId] })
      onRestored()
    },
    onError: (error: any) => toast({ title: error?.response?.data?.message || t('suspendedByCap.errorToast'), variant: 'destructive' }),
  })

  if (!suspendidas || suspendidas.total === 0) return null

  const nombres = personas
    .slice(0, NOMBRES_A_LA_VISTA)
    .map(p => `${p.firstName} ${p.lastName}`.trim())
    .join(', ')
  const deMas = suspendidas.total - Math.min(personas.length, NOMBRES_A_LA_VISTA)
  const caben = volverian.length
  const todasCaben = caben === personas.length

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
            <p className="text-muted-foreground">
              {nombres}
              {deMas > 0 && ` ${t('suspendedByCap.more', { count: deMas })}`}
            </p>
            <p className="text-muted-foreground">
              {t('suspendedByCap.desc')}{' '}
              {caben === 0
                ? t('suspendedByCap.full')
                : todasCaben
                  ? t('suspendedByCap.fits')
                  : t('suspendedByCap.fitsSome', { count: caben })}
            </p>
          </div>
        </div>
        {caben === 0 ? (
          <Button variant="outline" className="shrink-0 cursor-pointer" onClick={onUpgrade}>
            <Sparkles className="mr-2 h-4 w-4" />
            {t('suspendedByCap.upgradeCta')}
          </Button>
        ) : (
          <Button
            data-tour="team-seatcap-reactivate"
            className="shrink-0 cursor-pointer"
            disabled={reactivar.isPending}
            aria-busy={reactivar.isPending}
            onClick={() => void conCandado(() => reactivar.mutateAsync()).catch(() => undefined)}
          >
            {reactivar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {todasCaben ? t('suspendedByCap.cta') : t('suspendedByCap.ctaSome', { count: caben })}
          </Button>
        )}
      </div>
    </PermissionGate>
  )
}
