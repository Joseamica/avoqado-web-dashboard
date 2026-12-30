import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useToast } from '@/hooks/use-toast'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import type { LayoutConfig } from '@/pages/Menu/Services/ClassLayoutEditor'
import classSessionService from '@/services/classSession.service'
import reservationService from '@/services/reservation.service'

import { lugaresOcupados } from './CambiarDeClase'
import { alTocarLugar, MapaParaElegir } from './MapaParaElegir'

interface Reserva {
  id: string
  partySize: number
  spotIds?: string[]
}

const mismos = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id))

/**
 * hz:02940462:D1: en qué lugar del mapa está una persona y, con permiso, «Cambiar lugar» dentro de la MISMA clase (se descompuso su
 * máquina, o pide otra). En la lista de la clase y en la ficha de la reserva. Sin mapa no pinta nada.
 */
export function LugarEnElMapa({
  venueId,
  classSessionId,
  reserva,
  nombre,
  layout,
  puedeCambiar,
}: {
  venueId: string
  classSessionId: string
  reserva: Reserva
  nombre: string
  layout?: LayoutConfig | null
  puedeCambiar: boolean
}) {
  const { t } = useTranslation('reservations')
  const [abierta, setAbierta] = useState(false)
  const prendidos = (layout?.spots ?? []).filter(s => s.enabled)
  if (prendidos.length === 0) return null
  const etiquetas = prendidos.filter(s => reserva.spotIds?.includes(s.id)).map(s => s.label)
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <span className={etiquetas.length === 0 ? 'text-yellow-700 dark:text-yellow-300' : undefined}>
        {etiquetas.length === 0 ? t('spot.none') : t('spot.name', { count: etiquetas.length, spots: etiquetas.join(', ') })}
      </span>
      {puedeCambiar && (
        <Button
          type="button"
          variant="link"
          className="h-6 p-0 text-xs underline"
          onClick={() => setAbierta(true)}
          aria-label={t(etiquetas.length === 0 ? 'spot.chooseFor' : 'spot.changeFor', { name: nombre })}
        >
          {t(etiquetas.length === 0 ? 'spot.choose' : 'spot.change')}
        </Button>
      )}
      {abierta && (
        <CambiarLugar
          venueId={venueId}
          classSessionId={classSessionId}
          reserva={reserva}
          nombre={nombre}
          onClose={() => setAbierta(false)}
        />
      )}
    </span>
  )
}

function CambiarLugar({
  venueId,
  classSessionId,
  reserva,
  nombre,
  onClose,
}: {
  venueId: string
  classSessionId: string
  reserva: Reserva
  nombre: string
  onClose: () => void
}) {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  // `null` = todavía no toca nada: se ve marcado el lugar de ahora. `vistos` = el que tenía al empezar a elegir: el mapa se vuelve a leer
  // solo, y si mientras tanto otra persona se lo cambió, el SERVIDOR lo frena en vez de pisarlo (Codex r1 #1).
  const [eleccion, setEleccion] = useState<{ lugares: string[]; vistos: string[] } | null>(null)
  const enviando = useRef(false) // dos toques seguidos llegan antes de que el botón se apague
  const clase = useQuery({
    queryKey: ['class-session', venueId, classSessionId],
    queryFn: () => classSessionService.getClassSession(venueId, classSessionId),
  })
  const layout = clase.data?.product.layoutConfig ?? null
  const prendidos = new Set((layout?.spots ?? []).filter(s => s.enabled).map(s => s.id))
  const ocupados = lugaresOcupados(clase.data, reserva.id)
  const deAhora = clase.data?.reservations?.find(r => r.id === reserva.id)?.spotIds ?? reserva.spotIds ?? []
  // Lo que otra persona tomó, o la dueña quitó del mapa, deja de contar.
  const marcados = (eleccion?.lugares ?? deAhora).filter(id => prendidos.has(id) && !ocupados.has(id))
  const personas = reserva.partySize
  const hayOtro = [...prendidos].some(id => !ocupados.has(id) && !deAhora.includes(id))

  const guardar = useMutation({
    mutationFn: (cuerpo: { spotIds: string[]; previousSpotIds: string[] }) => reservationService.changeSpots(venueId, reserva.id, cuerpo),
    networkMode: 'always', // sin red falla y lo dice, en vez de quedarse en «Guardando…»
    onSuccess: () => {
      toast({ title: t('spot.success') })
      onClose()
    },
    onError: (error: any) => {
      // Repetirlo no hace daño (el SERVIDOR reconoce que ya quedó): se dice que no se supo y la lista se vuelve a leer.
      if (esRespuestaDudosa(error)) {
        toast({ title: t('spot.unknownOutcome'), variant: 'destructive' })
        return onClose()
      }
      // Se queda abierta con el mapa releído: el lugar que se ocupó sale en gris.
      setEleccion(null)
      toast({ title: error?.response?.data?.message ?? t('toasts.error'), variant: 'destructive' })
    },
    onSettled: () => {
      enviando.current = false
      queryClient.invalidateQueries({ queryKey: ['class-session', venueId, classSessionId] })
      queryClient.invalidateQueries({ queryKey: ['class-sessions', venueId] })
      queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reserva.id] })
    },
  })

  return (
    <Dialog open onOpenChange={abierto => !abierto && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <NoCerrarMientras guarda={guardar.isPending} />
        <DialogHeader>
          <DialogTitle>{t('spot.title', { name: nombre })}</DialogTitle>
          <DialogDescription>{t('spot.description')}</DialogDescription>
        </DialogHeader>
        {clase.isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : !layout ? (
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t('classSession.loadError')}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => clase.refetch()}>
              {tCommon('retry')}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {hayOtro
                ? `${t('detail.changeClass.pickSpots', { count: personas })}. ${t('detail.changeClass.spotsHint')}`
                : t('spot.noFree')}
            </p>
            <MapaParaElegir
              layout={layout}
              ocupados={ocupados}
              marcados={marcados}
              onTocar={id =>
                !guardar.isPending && setEleccion({ lugares: alTocarLugar(marcados, id, personas), vistos: eleccion?.vistos ?? deAhora })
              }
            />
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={guardar.isPending}>
            {tCommon('cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (enviando.current) return
              enviando.current = true
              guardar.mutate({ spotIds: marcados, previousSpotIds: eleccion?.vistos ?? deAhora })
            }}
            disabled={guardar.isPending || !layout || marcados.length !== personas || mismos(marcados, deAhora)}
          >
            {guardar.isPending ? t('detail.changeClass.saving') : t('spot.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
