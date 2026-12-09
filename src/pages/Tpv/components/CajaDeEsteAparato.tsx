import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Info } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAccess } from '@/hooks/use-access'
import { getTpvById, setCajaDelAparato, type CajaDeLaFicha, type CajaDelAparatoGuardada } from '@/services/tpv.service'
import { textoDelServidor } from '@/utils/apiError'
import { resultadoIncierto } from '../customer-display/errores'

/**
 * Lo que el renglón lee de la ficha del aparato. Sin `caja` no se pinta: el SERVIDOR sólo la manda en TPV y POS, y no la manda
 * si no tiene varias cajas o si no pudo leerla. `sinCaja`/`cashRegisterId` dicen QUÉ pide la ficha (no por el nombre).
 */
export interface FichaDeLaCaja {
  id: string
  name: string
  type?: string
  cashRegisterId?: string | null
  sinCaja?: boolean
  caja?: CajaDeLaFicha
}

type Destino = 'PRINCIPAL' | 'NINGUNA'
/** Una caja extra (parte 2) que ya trae la ficha: se muestra, pero todavía no se puede elegir desde aquí. */
const EXTRA = 'EXTRA'

/** Una terminal de cobro siempre cobra en una caja: el SERVIDOR rechaza «Ninguna» (`CAJA_NINGUNA_NO_EN_TPV`). */
const TPV = new Set(['TPV_ANDROID', 'TPV_IOS'])

/**
 * Varias cajas (hz:de3ca3e4:D1, Task 12): «Caja de este aparato», un renglón de «Qué hace este aparato». Parte 1: sólo
 * «Caja principal» y «Ninguna». Guarda al elegir (`PUT …/caja`); mientras guarda el selector se apaga y dice «Guardando…»
 * (un solo PUT aunque se elija dos veces). Un rechazo del SERVIDOR regresa el selector y dice su texto; sin respuesta no
 * se finge nada: se relee la ficha.
 * ponytail: una caja extra (parte 2) sólo se muestra; elegirla llega con la parte 2.
 */
export function CajaDeEsteAparato({ venueId, tpv }: { venueId: string; tpv: FichaDeLaCaja }) {
  const { t } = useTranslation('tpv')
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const enVuelo = useRef(false)
  // Cuándo se leyó la ficha (`['tpv', venueId, tpvId]`, la de TpvId). Sólo se escucha, nunca la pide: la pide la ficha.
  const { dataUpdatedAt: fichaLeidaEn } = useQuery({
    queryKey: ['tpv', venueId, tpv.id],
    queryFn: () => getTpvById(venueId, tpv.id),
    enabled: false,
  })
  // La respuesta del PUT manda sólo hasta la PRIMERA relectura de la ficha tras guardar (M2, Codex r1 #6). No se compara la
  // referencia de `caja`: si la relectura trae lo mismo que antes (otro dueño la regresó), React Query conserva el objeto.
  const [respuesta, setRespuesta] = useState<{ r: CajaDelAparatoGuardada; fichaLeidaEn: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const guardar = useMutation({
    mutationFn: (destino: Destino) => setCajaDelAparato(venueId, tpv.id, destino),
    onMutate: () => {
      setError(null)
      setRespuesta(null)
    },
    onSuccess: r => setRespuesta({ r, fichaLeidaEn }),
    onError: e =>
      setError(
        resultadoIncierto(e)
          ? t('device.caja.uncertain')
          : // El 403 de `checkPermission` trae `error: 'Forbidden'` (inglés): el permiso se lo quitaron con la ficha abierta.
            (e as { response?: { status?: number } }).response?.status === 403
            ? t('device.caja.noPermission')
            : (textoDelServidor(e) ?? t('device.caja.saveError')),
      ),
    // La ficha (`['tpv', venueId, tpvId]`) se relee siempre: con éxito trae lo guardado; con error, lo que de verdad quedó.
    onSettled: () => {
      enVuelo.current = false
      void queryClient.invalidateQueries({ queryKey: ['tpv'], predicate: q => q.queryKey[2] === tpv.id })
    },
  })

  const caja = tpv.caja
  if (!caja) return null
  const guardada = respuesta && respuesta.fichaLeidaEn === fichaLeidaEn ? respuesta.r : null

  const puede = can('cash-registers:manage')
  const deLaFicha = tpv.sinCaja ? 'NINGUNA' : tpv.cashRegisterId ? EXTRA : 'PRINCIPAL'
  // El nombre de lo que pide la ficha: con app vieja (`efectiva: false`) no es la que usa hoy.
  const nombreDeLaFicha = caja.efectiva ? caja.nombre : (caja.fichaNombre ?? caja.nombre)
  // Mientras guarda se ve lo elegido; al terminar, lo que dijo el SERVIDOR (y luego la ficha releída). Con error, lo de antes.
  const valor = guardar.isPending
    ? (guardar.variables ?? deLaFicha)
    : guardada
      ? guardada.caja.ninguna
        ? 'NINGUNA'
        : 'PRINCIPAL'
      : deLaFicha

  // «Actualiza la app…»: tras guardar, lo que contestó el PUT; si no, lo que trae la ficha desde que se abre.
  const pendienteDeLaApp = guardada ? (guardada.caja.efectiva ? null : guardada.caja.nombre) : caja.efectiva ? null : nombreDeLaFicha

  const elegir = (destino: string) => {
    if (enVuelo.current || destino === valor || destino === EXTRA) return
    enVuelo.current = true
    guardar.mutate(destino as Destino)
  }

  return (
    <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-4" data-tour="device-setup-caja">
      <dt className="text-sm text-muted-foreground sm:w-40 sm:shrink-0">
        <label htmlFor={`caja-${tpv.id}`}>{t('device.caja.label')}</label>
      </dt>
      <dd className="min-w-0 flex-1 space-y-1 text-sm">
        <Select value={valor} onValueChange={elegir} disabled={!puede || guardar.isPending}>
          <SelectTrigger id={`caja-${tpv.id}`} className="h-10 w-full sm:max-w-md" data-tour="device-setup-caja-select">
            {guardar.isPending ? (
              <span>{t('device.caja.saving')}</span>
            ) : (
              // Cerrado, «Ninguna» va corto: el texto largo de la lista no cabe en el selector y se cortaba (D5, 6-dic). Siempre con
              // texto propio: Radix deja de pintar el de la opción si un `SelectValue` alterna entre tener y no tener hijos.
              <SelectValue>
                {valor === 'NINGUNA' ? t('device.caja.ningunaCorto') : valor === EXTRA ? nombreDeLaFicha : t('device.caja.principal')}
              </SelectValue>
            )}
          </SelectTrigger>
          <SelectContent>
            {valor === EXTRA && (
              <SelectItem value={EXTRA} disabled>
                {nombreDeLaFicha}
              </SelectItem>
            )}
            <SelectItem value="PRINCIPAL">{t('device.caja.principal')}</SelectItem>
            {!TPV.has(tpv.type ?? '') && <SelectItem value="NINGUNA">{t('device.caja.ninguna')}</SelectItem>}
          </SelectContent>
        </Select>
        {respuesta?.r.cambio && !pendienteDeLaApp && <p className="text-xs text-muted-foreground">{t('device.caja.applies')}</p>}
        {pendienteDeLaApp && (
          <p role="status" className="flex items-start gap-1.5 text-xs text-warning-foreground dark:text-warning">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t('device.caja.needsUpdate', { aparato: tpv.name, caja: pendienteDeLaApp })}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        {!puede && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t('device.caja.noPermission')}
          </p>
        )}
      </dd>
    </div>
  )
}
