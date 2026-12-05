import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Info } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAccess } from '@/hooks/use-access'
import { setCajaDelAparato, type CajaDelAparatoGuardada } from '@/services/tpv.service'
import { textoDelServidor } from '@/utils/apiError'
import { resultadoIncierto } from '../customer-display/errores'

/** Lo que el renglón lee de la ficha del aparato. `sinCaja` ausente = un SERVIDOR que todavía no tiene varias cajas. */
export interface FichaDeLaCaja {
  id: string
  name: string
  type?: string
  cashRegisterId?: string | null
  sinCaja?: boolean
}

type Destino = 'PRINCIPAL' | 'NINGUNA'

/** Los aparatos que cobran (y por eso tienen caja). Impresoras y KDS no. */
const CON_CAJA = new Set(['TPV_ANDROID', 'TPV_IOS', 'POS_ANDROID', 'POS_IOS', 'POS_DESKTOP'])
/** Una terminal de cobro siempre cobra en una caja: el SERVIDOR rechaza «Ninguna» (`CAJA_NINGUNA_NO_EN_TPV`). */
const TPV = new Set(['TPV_ANDROID', 'TPV_IOS'])

/**
 * Varias cajas (hz:de3ca3e4:D1, Task 12): «Caja de este aparato», un renglón de «Qué hace este aparato». Parte 1: sólo
 * «Caja principal» y «Ninguna». Guarda al elegir (`PUT …/caja`); mientras guarda el selector se apaga y dice «Guardando…»
 * (un solo PUT aunque se elija dos veces). Un rechazo del SERVIDOR regresa el selector y dice su texto; sin respuesta no
 * se finge nada: se relee la ficha.
 * ponytail: `efectiva` sólo se sabe tras guardar (la ficha no la trae); una caja extra (parte 2) no tiene opción todavía.
 */
export function CajaDeEsteAparato({ venueId, tpv }: { venueId: string; tpv: FichaDeLaCaja }) {
  const { t } = useTranslation('tpv')
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const enVuelo = useRef(false)
  const [guardada, setGuardada] = useState<CajaDelAparatoGuardada | null>(null)
  const [error, setError] = useState<string | null>(null)

  const guardar = useMutation({
    mutationFn: (destino: Destino) => setCajaDelAparato(venueId, tpv.id, destino),
    onMutate: () => {
      setError(null)
      setGuardada(null)
    },
    onSuccess: r => setGuardada(r),
    onError: e => setError(resultadoIncierto(e) ? t('device.caja.uncertain') : (textoDelServidor(e) ?? t('device.caja.saveError'))),
    // La ficha (`['tpv', venueId, tpvId]`) se relee siempre: con éxito trae lo guardado; con error, lo que de verdad quedó.
    onSettled: () => {
      enVuelo.current = false
      void queryClient.invalidateQueries({ queryKey: ['tpv'], predicate: q => q.queryKey[2] === tpv.id })
    },
  })

  if (!tpv.type || !CON_CAJA.has(tpv.type) || tpv.sinCaja === undefined) return null

  const puede = can('cash-registers:manage')
  const deLaFicha: Destino = tpv.sinCaja ? 'NINGUNA' : 'PRINCIPAL'
  // Mientras guarda se ve lo elegido; al terminar, lo que dijo el SERVIDOR (y luego la ficha releída). Con error, lo de antes.
  const valor: Destino = guardar.isPending
    ? (guardar.variables ?? deLaFicha)
    : guardada
      ? guardada.caja.ninguna
        ? 'NINGUNA'
        : 'PRINCIPAL'
      : deLaFicha

  const elegir = (destino: string) => {
    if (enVuelo.current || destino === valor) return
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
            {guardar.isPending ? <span>{t('device.caja.saving')}</span> : <SelectValue />}
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="PRINCIPAL">{t('device.caja.principal')}</SelectItem>
            {!TPV.has(tpv.type) && <SelectItem value="NINGUNA">{t('device.caja.ninguna')}</SelectItem>}
          </SelectContent>
        </Select>
        {guardada?.cambio && <p className="text-xs text-muted-foreground">{t('device.caja.applies')}</p>}
        {guardada && !guardada.caja.efectiva && (
          <p role="status" className="flex items-start gap-1.5 text-xs text-warning-foreground dark:text-warning">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t('device.caja.needsUpdate', { aparato: tpv.name, caja: guardada.caja.nombre })}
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
