/**
 * hz:ddfcd1d0:D4 · «Registrar producción»: el panadero dice cuántas piezas horneó de cada insumo «Lo hacemos aquí» (la pieza
 * que va dentro de la receta del producto que se vende) y entran como un lote cada una.
 *
 * Exactamente una vez: cada intento lleva su clave, guardada en el navegador ANTES de mandar y marcada «en camino» para todas
 * las pestañas. Si la respuesta se pierde queda el aviso «no se confirmó» con «Confirmar ahora» (la MISMA clave: el SERVIDOR
 * aplica una vez o devuelve lo ya guardado). Sin red al tocar, o si el navegador no puede guardar la clave, no se manda nada
 * (Codex r4 #4, código r1 #12), y la mutación nunca se pausa para salir sola al volver la red.
 */
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Loader2, Search } from 'lucide-react'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useDebounce } from '@/hooks/useDebounce'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { useVenueDateTime } from '@/utils/datetime'
import { inventoryKeys, invalidateStockOverviewQueries } from '@/lib/queryKeys/inventory'
import {
  confirmaElRegistro,
  estaEnCamino,
  fotoDePendientes,
  guardarPendiente,
  leerCantidad,
  nuevaClaveDeProduccion,
  pendientesDeFoto,
  proximoVencimiento,
  quitaElPendiente,
  quitarPendiente,
  suscribirPendientes,
  terminarEnvio,
  type PendienteDeProduccion,
} from '@/lib/produccionPendiente'
import { productionApi, type InsumoDeProduccion } from '@/services/inventory.service'

/**
 * Los registros de la sucursal, partidos en «en camino» (su petición todavía puede contestar, en esta pestaña o en otra) y «no se
 * confirmó». Cuando vence un envío en camino se vuelve a pintar solo.
 */
function usePendientes(venueId: string | null) {
  const foto = useSyncExternalStore(suscribirPendientes, () => (venueId ? fotoDePendientes(venueId) : '[]'))
  const lista = useMemo(() => pendientesDeFoto(foto), [foto])
  const [vuelta, repintar] = useReducer((n: number) => n + 1, 0)
  const partes = useMemo(() => {
    const ahora = Date.now()
    return {
      enCamino: lista.filter(p => estaEnCamino(p, ahora)),
      enDuda: lista.filter(p => !estaEnCamino(p, ahora)),
      vence: proximoVencimiento(lista, ahora),
      vuelta,
    }
  }, [lista, vuelta])
  useEffect(() => {
    if (partes.vence === null) return
    const id = setTimeout(repintar, partes.vence + 100)
    return () => clearTimeout(id)
  }, [partes])
  return partes
}

function useRegistrarProduccion() {
  const { t } = useTranslation('inventory')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const enVuelo = useRef(false)

  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: ({ venueId, p }: { venueId: string; p: PendienteDeProduccion }) =>
      productionApi.register(venueId, {
        idempotencyKey: p.clave,
        items: p.items.map(i => ({ rawMaterialId: i.rawMaterialId, quantity: i.quantity })),
      }),
    onSuccess: (respuesta, { venueId, p }) => {
      // Sólo el comprobante de la corrida cierra la duda: un 2xx sin él la deja como «no se confirmó» (Codex código r1 #4).
      if (!confirmaElRegistro(respuesta)) {
        terminarEnvio(venueId, p.clave)
        toast({ title: tCommon('error'), description: t('rawMaterials.production.notConfirmed'), variant: 'destructive' })
        return
      }
      quitarPendiente(venueId, p.clave)
      for (const i of p.items) invalidateStockOverviewQueries(queryClient, venueId, { kind: 'ingredient', id: i.rawMaterialId })
      queryClient.invalidateQueries({ queryKey: inventoryKeys.history(venueId) })
      toast({
        title: respuesta.data?.data?.replayed ? t('rawMaterials.production.alreadyRegistered') : t('rawMaterials.production.registered'),
      })
    },
    onError: (error, { venueId, p }) => {
      if (quitaElPendiente(error)) quitarPendiente(venueId, p.clave)
      else terminarEnvio(venueId, p.clave)
      const r = (error as { response?: { status?: number; data?: { message?: unknown } } } | null)?.response
      const mensaje = r?.status !== undefined && r.status < 500 && typeof r.data?.message === 'string' ? r.data.message : ''
      toast({ title: tCommon('error'), description: mensaje || t('rawMaterials.production.notConfirmed'), variant: 'destructive' })
    },
    onSettled: () => {
      enVuelo.current = false
    },
  })

  /** Devuelve false si no salió (sin red, o ya hay uno en vuelo). `alCerrar`: con éxito, o si quedó en duda. */
  const mandar = (venueId: string, p: PendienteDeProduccion, alCerrar?: () => void) => {
    if (enVuelo.current) return false
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast({ title: t('rawMaterials.production.offline'), variant: 'destructive' })
      return false
    }
    try {
      guardarPendiente(venueId, { ...p, enviando: new Date().toISOString() })
    } catch {
      // Sin la clave guardada no se manda: si la respuesta se perdiera, no habría cómo confirmarla (Codex código r1 #12).
      toast({ title: tCommon('error'), description: t('rawMaterials.production.storageFailed'), variant: 'destructive' })
      return false
    }
    enVuelo.current = true
    // Un rechazo que prueba que no se aplicó deja el diálogo abierto para corregir; lo demás lo cierra.
    mutation.mutate({ venueId, p }, { onSuccess: () => alCerrar?.(), onError: e => !quitaElPendiente(e) && alCerrar?.() })
    return true
  }

  return { mandar, isPending: mutation.isPending }
}

/** Avisos de los registros que no se confirmaron, en la página de insumos y dentro del diálogo. */
export function AvisoDeProduccionEnDuda() {
  const { t } = useTranslation('inventory')
  const { venueId } = useCurrentVenue()
  const { enCamino, enDuda } = usePendientes(venueId)
  const { mandar, isPending } = useRegistrarProduccion()
  const { formatTime } = useVenueDateTime()
  const { formatUnitWithQuantity } = useUnitTranslation()
  if (!venueId || enCamino.length + enDuda.length === 0) return null
  const renglones = (p: PendienteDeProduccion) =>
    p.items.map(i => `${i.name}: ${i.quantity} ${formatUnitWithQuantity(i.quantity, i.unit)}`).join(', ')
  return (
    <div className="space-y-2" data-tour="production-in-doubt">
      {/* En camino, en esta pestaña o en otra: todavía puede contestar, así que no hay «Confirmar» ni «Descartar». */}
      {enCamino.map(p => (
        <Alert key={p.clave} className="border-input">
          <Loader2 className="h-4 w-4 animate-spin" />
          <AlertDescription>{t('rawMaterials.production.sending', { time: formatTime(p.hora), items: renglones(p) })}</AlertDescription>
        </Alert>
      ))}
      {enDuda.map(p => (
        <Alert key={p.clave} className="border-input">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="space-y-2">
            <p>{t('rawMaterials.production.inDoubt', { time: formatTime(p.hora), items: renglones(p) })}</p>
            <p className="text-xs text-muted-foreground">{t('rawMaterials.production.inDoubtHint')}</p>
            <div className="flex gap-2">
              <Button size="sm" disabled={isPending} onClick={() => mandar(venueId, p)}>
                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t('rawMaterials.production.confirmNow')}
              </Button>
              <Button size="sm" variant="outline" disabled={isPending} onClick={() => quitarPendiente(venueId, p.clave)}>
                {t('rawMaterials.production.discard')}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ))}
    </div>
  )
}

interface RegisterProductionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function RegisterProductionDialog({ open, onOpenChange }: RegisterProductionDialogProps) {
  const { t } = useTranslation('inventory')
  const { venueId } = useCurrentVenue()
  const { formatUnitWithQuantity } = useUnitTranslation()
  const [busqueda, setBusqueda] = useState('')
  const busquedaServidor = useDebounce(busqueda.trim(), 300)
  // Lo capturado se guarda con el insumo que se tenía en la mano: buscar otra cosa no lo saca (bounded-data, regla 🔴).
  const [capturas, setCapturas] = useState<Map<string, { insumo: InsumoDeProduccion; texto: string }>>(new Map())
  const { mandar, isPending } = useRegistrarProduccion()
  // Mientras un registro de esta sucursal va en camino (aquí o en otra pestaña) no sale otro: si fuera la misma horneada con otra
  // clave se sumaría dos veces (Codex código r1 #3). Normalmente dura menos de un segundo; a lo más, VENTANA_DE_ENVIO_MS.
  const { enCamino } = usePendientes(venueId)

  const lista = useInfiniteQuery({
    queryKey: inventoryKeys.productionRawMaterials(venueId ?? '', busquedaServidor),
    queryFn: async ({ pageParam }) =>
      (await productionApi.listRawMaterials(venueId!, { search: busquedaServidor || undefined, offset: pageParam, limit: 50 })).data.data,
    initialPageParam: 0,
    getNextPageParam: ultima => ultima.nextOffset ?? undefined,
    enabled: open && !!venueId,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const insumos = useMemo(() => {
    const vistos = new Set<string>()
    return (lista.data?.pages ?? []).flatMap(p => p.items).filter(i => (vistos.has(i.id) ? false : (vistos.add(i.id), true)))
  }, [lista.data])
  const total = lista.data?.pages[0]?.total ?? 0

  const renglones = [...capturas.values()].map(c => ({ ...c, cantidad: leerCantidad(c.texto) }))
  const hayInvalidas = renglones.some(r => r.cantidad === null)
  // Codex código r2 #4: «quedarán» usa el último saldo que trajo la lista; lo copiado al teclear sólo si el insumo ya no está a la vista.
  const saldoVivo = useMemo(() => new Map(insumos.map(i => [i.id, i.currentStock])), [insumos])
  const aMandar = renglones.filter((r): r is typeof r & { cantidad: number } => typeof r.cantidad === 'number')

  const cerrar = () => {
    setCapturas(new Map())
    setBusqueda('')
    onOpenChange(false)
  }

  const registrar = () => {
    if (!venueId || hayInvalidas || aMandar.length === 0 || enCamino.length > 0) return
    const p: PendienteDeProduccion = {
      clave: nuevaClaveDeProduccion(),
      hora: new Date().toISOString(),
      items: aMandar.map(r => ({ rawMaterialId: r.insumo.id, name: r.insumo.name, unit: r.insumo.unit, quantity: r.cantidad })),
    }
    // En duda también se cierra: el aviso de la página lo trae con «Confirmar ahora»; un segundo «Registrar» desde aquí sería
    // otra clave y sumaría dos veces.
    mandar(venueId, p, cerrar)
  }

  const capturar = (insumo: InsumoDeProduccion, texto: string) =>
    setCapturas(prev => {
      const sig = new Map(prev)
      if (texto === '') sig.delete(insumo.id)
      else sig.set(insumo.id, { insumo, texto })
      return sig
    })

  return (
    <FullScreenModal
      open={open}
      onClose={cerrar}
      title={t('rawMaterials.production.title')}
      actions={
        <Button
          data-tour="production-dialog-submit"
          onClick={registrar}
          disabled={isPending || hayInvalidas || aMandar.length === 0 || enCamino.length > 0}
          className="h-10 px-6"
        >
          {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t('rawMaterials.production.submit')}
        </Button>
      }
      contentClassName="bg-muted/30"
    >
      <div className="max-w-3xl mx-auto p-6 space-y-6">
        <AvisoDeProduccionEnDuda />
        <section className="rounded-2xl border border-border/50 bg-card p-6 space-y-4">
          <p className="text-sm text-muted-foreground">{t('rawMaterials.production.description')}</p>
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              data-tour="production-dialog-search"
              value={busqueda}
              onChange={e => setBusqueda(e.target.value)}
              placeholder={t('rawMaterials.production.search')}
              className="h-12 text-base pl-10"
            />
          </div>

          {/* Sin datos todavía: sin red la consulta queda en pausa, y eso no es «no tienes nada marcado» (Codex código r1 #10). */}
          {lista.isError ? (
            <p className="text-sm text-destructive">{t('rawMaterials.production.loadError')}</p>
          ) : lista.isPending && lista.fetchStatus === 'paused' ? (
            <p className="text-sm text-muted-foreground">{t('rawMaterials.production.listOffline')}</p>
          ) : lista.isPending ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : insumos.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {busquedaServidor ? t('rawMaterials.production.noMatches') : t('rawMaterials.production.empty')}
            </p>
          ) : (
            <div className="divide-y divide-border">
              {insumos.map(insumo => {
                const captura = capturas.get(insumo.id)
                const invalida = captura ? leerCantidad(captura.texto) === null : false
                const existencia = Number(insumo.currentStock)
                return (
                  <div key={insumo.id} className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <p className="font-medium">{insumo.name}</p>
                      {insumo.sku && <p className="text-xs text-muted-foreground">SKU {insumo.sku}</p>}
                      <p className={`text-xs ${existencia < 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                        {t('rawMaterials.production.stock', {
                          stock: `${existencia} ${formatUnitWithQuantity(existencia, insumo.unit)}`,
                        })}
                      </p>
                    </div>
                    <div className="w-40">
                      <Input
                        aria-label={t('rawMaterials.production.quantityFor', { name: insumo.name })}
                        inputMode="decimal"
                        value={captura?.texto ?? ''}
                        onChange={e => capturar(insumo, e.target.value)}
                        placeholder="0"
                        className={`h-12 text-base text-right ${invalida ? 'border-destructive' : ''}`}
                      />
                      {invalida && <p className="text-xs text-destructive mt-1">{t('rawMaterials.production.invalidQuantity')}</p>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {aMandar.length > 0 && (
            <p className="text-sm rounded-lg bg-muted px-3 py-2" data-tour="production-dialog-summary">
              {t('rawMaterials.production.summary', {
                // «antes → después» (spec-b, Codex código r1 #10): lo que queda en existencia, aunque viniera en negativo.
                items: aMandar
                  .map(r => {
                    const quedan = Math.round((Number(saldoVivo.get(r.insumo.id) ?? r.insumo.currentStock) + r.cantidad) * 1000) / 1000
                    return t('rawMaterials.production.summaryItem', {
                      name: r.insumo.name,
                      quantity: `${r.cantidad} ${formatUnitWithQuantity(r.cantidad, r.insumo.unit)}`,
                      after: `${quedan} ${formatUnitWithQuantity(quedan, r.insumo.unit)}`,
                    })
                  })
                  .join(' · '),
              })}
            </p>
          )}

          {insumos.length > 0 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{t('rawMaterials.production.showing', { shown: insumos.length, total })}</span>
              {lista.hasNextPage && (
                <Button variant="outline" size="sm" disabled={lista.isFetchingNextPage} onClick={() => lista.fetchNextPage()}>
                  {lista.isFetchingNextPage && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t('rawMaterials.production.loadMore')}
                </Button>
              )}
            </div>
          )}
        </section>
      </div>
    </FullScreenModal>
  )
}
