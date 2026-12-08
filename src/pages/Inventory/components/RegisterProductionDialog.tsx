/**
 * hz:ddfcd1d0:D4 · «Registrar producción»: el panadero dice cuántas piezas horneó de cada insumo «Lo hacemos aquí» (la pieza
 * que va dentro de la receta del producto que se vende) y entran como un lote cada una. Y «Deshacer producción» en el historial.
 *
 * Sin dobles, dirección A (founder, 7-dic): la verdad la da el SERVIDOR, no el navegador.
 * - Cada envío sin respuesta segura se queda en memoria (`intentos`) con su clave y lo que veía, aunque después se registre otra
 *   cosa: volver a mandar lo mismo, aunque se cierre y se vuelva a abrir el diálogo, usa esa clave y el SERVIDOR devuelve lo ya
 *   guardado (Codex código r3 #1).
 * - Cada renglón manda la última producción de ese insumo que la pantalla enseñaba cuando se empezó a teclear (o la que veía un
 *   envío de ese insumo que sigue sin respuesta). Si ya hay otra, el SERVIDOR no suma y contesta cuáles; aquí se pregunta «¿Es otra
 *   tanda?», y «Sí» reenvía exactamente ese envío (Codex código r3 #2).
 * - Cualquier respuesta que no es 2xx deja el formulario abierto con lo tecleado; mientras un envío no se resuelve, no se edita.
 */
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { Loader2, Search } from 'lucide-react'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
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
import { Input } from '@/components/ui/input'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useDebounce } from '@/hooks/useDebounce'
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { useVenueDateTime } from '@/utils/datetime'
import { inventoryKeys, invalidateStockOverviewQueries } from '@/lib/queryKeys/inventory'
import {
  productionApi,
  type CorridaDeProduccion,
  type InsumoDeProduccion,
  type PaginaDeInsumosDeProduccion,
  type ProduccionNoVista,
  type RegistroDeProduccion,
} from '@/services/inventory.service'

/** El SERVIDOR acepta a lo más 100 renglones; aquí se frena antes de mandar (Codex r2 #5). */
const MAX_RENGLONES = 100

/** '' ⇒ sin capturar; número válido ⇒ lo que se manda; null ⇒ inválido (más de 3 decimales, ≤ 0, demasiado grande). */
export function leerCantidad(texto: string): number | '' | null {
  const limpio = texto.trim()
  if (limpio === '') return ''
  if (!/^\d+(\.\d{1,3})?$/.test(limpio)) return null
  const n = Number(limpio)
  return n > 0 && n <= 999_999 ? n : null
}

type Renglon = RegistroDeProduccion['items'][number]
type Intento = { huella: string; clave: string; items: Renglon[] }

/**
 * Los envíos de cada sucursal que siguen sin respuesta segura, en memoria de esta pestaña: sobreviven a cerrar y abrir el diálogo
 * (Codex r5 #1) y a registrar otra cosa en medio (código r3 #1). Se van sólo con un 2xx (registrada o ya estaba) o con el «No» de
 * «¿Es otra tanda?»: cualquier otro rechazo no prueba qué pasó con esa clave (Codex confirmación #1).
 * Recargar la página los pierde: ahí queda la última producción a la vista junto al campo.
 */
const intentos = new Map<string, Intento[]>()
/** Para las pruebas. */
export const olvidarIntentos = () => intentos.clear()

const huellaDe = (items: { rawMaterialId: string; quantity: number }[]) =>
  [...items]
    .sort((a, b) => (a.rawMaterialId < b.rawMaterialId ? -1 : 1))
    .map(i => `${i.rawMaterialId}:${i.quantity.toFixed(3)}`)
    .join('|')

/** Lo mismo que un envío sin respuesta: ese envío, tal cual (su clave y lo que veía). Si no, uno nuevo con su propia clave. */
function envioDe(venueId: string, items: Renglon[]): Intento {
  const huella = huellaDe(items)
  const pendientes = intentos.get(venueId) ?? []
  const previo = pendientes.find(p => p.huella === huella)
  if (previo) return previo
  const nuevo = { huella, clave: `prod-${crypto.randomUUID()}`, items }
  intentos.set(venueId, [...pendientes, nuevo])
  return nuevo
}

const soltarEnvio = (venueId: string, clave: string) =>
  intentos.set(
    venueId,
    (intentos.get(venueId) ?? []).filter(p => p.clave !== clave),
  )

/** Lo que veía el envío más viejo sin respuesta que trae ese insumo: quizá sí se registró, y la pantalla no lo puede saber. */
function vistaPendiente(venueId: string, insumoId: string): { vista: string | null } | undefined {
  for (const p of intentos.get(venueId) ?? []) {
    const r = p.items.find(i => i.rawMaterialId === insumoId)
    if (r) return { vista: r.lastSeenProductionRunId ?? null }
  }
  return undefined
}

type Respuesta = { status?: number; data?: { message?: unknown; code?: unknown; details?: { found?: unknown } } }
const respuestaDe = (error: unknown) => (error as { response?: Respuesta } | null)?.response
/** El mensaje del SERVIDOR sólo si contestó con uno legible (4xx); lo demás no dice si se aplicó. */
const mensajeDe = (r: Respuesta | undefined) =>
  r?.status !== undefined && r.status < 500 && typeof r.data?.message === 'string' ? r.data.message : ''

function useCantidad() {
  const { formatUnitWithQuantity } = useUnitTranslation()
  return (cantidad: number | string | null, unidad: string) => `${cantidad ?? '?'} ${formatUnitWithQuantity(Number(cantidad ?? 0), unidad)}`
}

/** Una vez por operación, no por renglón: una tanda de cien insumos pedía cien veces las mismas listas (Codex código r3 #8). */
function refrescarInsumos(queryClient: ReturnType<typeof useQueryClient>, venueId: string, ids: string[]) {
  invalidateStockOverviewQueries(queryClient, venueId, { kind: 'ingredient', id: ids[0] })
  for (const id of ids.slice(1)) queryClient.invalidateQueries({ queryKey: inventoryKeys.rawMaterialMovements(venueId, id) })
  queryClient.invalidateQueries({ queryKey: inventoryKeys.history(venueId) })
}

/** «Últimas producciones» con «Deshacer» (founder, 7-dic). */
function UltimasProducciones({ venueId, open }: { venueId: string; open: boolean }) {
  const { t } = useTranslation('inventory')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { formatDateTime } = useVenueDateTime()
  const cantidad = useCantidad()
  const [porDeshacer, setPorDeshacer] = useState<CorridaDeProduccion | null>(null)

  const corridas = useInfiniteQuery({
    queryKey: inventoryKeys.productionRuns(venueId),
    queryFn: async ({ pageParam }) => (await productionApi.listRuns(venueId, { offset: pageParam, limit: 20 })).data.data,
    initialPageParam: 0,
    getNextPageParam: ultima => ultima.nextOffset ?? undefined,
    enabled: open,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const lista = (corridas.data?.pages ?? []).flatMap(p => p.items)
  const total = corridas.data?.pages[0]?.total ?? 0

  // El doble clic llega antes de que se apague el botón: un candado síncrono, como en «Registrar» (QA en navegador: 2 POST).
  const deshaciendo = useRef(false)
  const deshacer = useMutation({
    // Sin red no se queda en pausa con los botones apagados (y sale sola al volver): falla al momento y se puede cerrar (código r3 #7).
    networkMode: 'always',
    mutationFn: (corrida: CorridaDeProduccion) => productionApi.undo(venueId, corrida.runId),
    onSuccess: (respuesta, corrida) => {
      refrescarInsumos(
        queryClient,
        venueId,
        corrida.items.map(i => i.rawMaterialId),
      )
      const r = respuesta.data.data
      const caducadas = r.items.filter(i => Number(i.alreadyExpired ?? 0) > 0)
      toast({
        title: r.alreadyUndone ? t('rawMaterials.production.runs.alreadyUndone') : t('rawMaterials.production.runs.undone'),
        description: caducadas.length
          ? caducadas
              .map(i => t('rawMaterials.production.runs.alreadyExpired', { name: i.name, quantity: cantidad(i.alreadyExpired!, i.unit) }))
              .join(' ')
          : undefined,
      })
    },
    onError: error =>
      toast({
        title: tCommon('error'),
        description: mensajeDe(respuestaDe(error)) || t('rawMaterials.production.runs.undoFailed'),
        variant: 'destructive',
      }),
    onSettled: () => {
      deshaciendo.current = false
      setPorDeshacer(null)
    },
  })

  const renglones = (c: CorridaDeProduccion) => c.items.map(i => `${i.name}: ${cantidad(i.quantity, i.unit)}`).join(' · ')

  return (
    <section className="rounded-2xl border border-border/50 bg-card p-6 space-y-3" data-testid="production-runs">
      <h3 className="font-medium">{t('rawMaterials.production.runs.title')}</h3>
      {corridas.isError ? (
        <p className="text-sm text-destructive">{t('rawMaterials.production.runs.loadError')}</p>
      ) : corridas.isPending ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : lista.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('rawMaterials.production.runs.empty')}</p>
      ) : (
        <div className="divide-y divide-border">
          {lista.map(c => (
            <div key={c.runId} className="flex items-center justify-between gap-4 py-3">
              <div className={c.undoneAt ? 'text-muted-foreground' : ''}>
                <p className={`text-sm font-medium ${c.undoneAt ? 'line-through' : ''}`}>{renglones(c)}</p>
                <p className="text-xs text-muted-foreground">
                  {[formatDateTime(c.createdAt), c.createdByName].filter(Boolean).join(' · ')}
                </p>
                {c.undoneAt && (
                  <p className="text-xs">
                    {t('rawMaterials.production.runs.undoneBy', {
                      who: c.undoneByName ?? t('rawMaterials.production.someone'),
                      when: formatDateTime(c.undoneAt),
                    })}
                  </p>
                )}
              </div>
              {!c.undoneAt && (
                <Button size="sm" variant="outline" disabled={deshacer.isPending} onClick={() => setPorDeshacer(c)}>
                  {t('rawMaterials.production.runs.undo')}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {lista.length > 0 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{t('rawMaterials.production.showing', { shown: lista.length, total })}</span>
          {corridas.hasNextPage && (
            <Button variant="outline" size="sm" disabled={corridas.isFetchingNextPage} onClick={() => corridas.fetchNextPage()}>
              {corridas.isFetchingNextPage && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('rawMaterials.production.loadMore')}
            </Button>
          )}
        </div>
      )}

      <AlertDialog open={!!porDeshacer} onOpenChange={abierto => !abierto && !deshacer.isPending && setPorDeshacer(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('rawMaterials.production.runs.confirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {porDeshacer && t('rawMaterials.production.runs.confirmDescription', { items: renglones(porDeshacer) })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deshacer.isPending}>{t('rawMaterials.production.runs.cancel')}</AlertDialogCancel>
            {/* Botón propio (no AlertDialogAction): la ventana se queda abierta, con el giro, hasta que contesta el SERVIDOR. */}
            <Button
              variant="destructive"
              disabled={deshacer.isPending}
              onClick={() => {
                if (!porDeshacer || deshaciendo.current) return
                deshaciendo.current = true
                deshacer.mutate(porDeshacer)
              }}
            >
              {deshacer.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('rawMaterials.production.runs.confirmUndo')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

interface RegisterProductionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function RegisterProductionDialog({ open, onOpenChange }: RegisterProductionDialogProps) {
  const { t } = useTranslation('inventory')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { venueId } = useCurrentVenue()
  const { formatTime, formatDateTime } = useVenueDateTime()
  const cantidad = useCantidad()
  const [busqueda, setBusqueda] = useState('')
  const busquedaServidor = useDebounce(busqueda.trim(), 300)
  // Lo capturado se guarda con el insumo que se tenía en la mano (buscar otra cosa no lo saca) y con la última producción que se
  // VEÍA al empezar a teclear: un refresco a media captura no la cambia (`vista`).
  const [capturas, setCapturas] = useState<Map<string, { insumo: InsumoDeProduccion; texto: string; vista: string | null }>>(new Map())
  // La pregunta guarda el envío que la provocó: «Sí» reenvía ése, no lo que diga el formulario en ese momento (código r3 #2).
  const [pregunta, setPregunta] = useState<{ found: ProduccionNoVista[]; envio: Intento } | null>(null)
  const enVuelo = useRef(false)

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
  const demasiados = aMandar.length > MAX_RENGLONES

  const cerrar = () => {
    setCapturas(new Map())
    setBusqueda('')
    setPregunta(null)
    onOpenChange(false)
  }

  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: ({ venueId, body }: { venueId: string; body: RegistroDeProduccion; envio: Intento }) =>
      productionApi.register(venueId, body),
    onSuccess: (respuesta, { venueId, body }) => {
      const r = respuesta.data.data
      soltarEnvio(venueId, body.idempotencyKey)
      if (!r.replayed) {
        // La lista enseña ya esta producción como la última (Codex r5 #1): sin esperar su refresco, la siguiente tanda manda la
        // vista correcta y no pregunta por la que se acaba de registrar.
        const porId = new Map(r.items.map(i => [i.rawMaterialId, i]))
        const ahora = new Date().toISOString()
        queryClient.setQueriesData<InfiniteData<PaginaDeInsumosDeProduccion>>(
          { queryKey: ['rawMaterials', venueId, 'production'] },
          // La lista de Insumos buscando «production» cae en el mismo prefijo y no es paginada: ésa no se toca.
          datos =>
            !Array.isArray(datos?.pages)
              ? datos
              : {
                  ...datos,
                  pages: datos.pages.map(p => ({
                    ...p,
                    items: p.items.map(i => {
                      const hecho = porId.get(i.id)
                      return hecho
                        ? {
                            ...i,
                            currentStock: hecho.newStock,
                            lastProduction: {
                              runId: r.runId,
                              quantity: hecho.quantity,
                              createdAt: ahora,
                              createdByName: null,
                              undoneAt: null,
                            },
                          }
                        : i
                    }),
                  })),
                },
        )
      }
      refrescarInsumos(
        queryClient,
        venueId,
        body.items.map(i => i.rawMaterialId),
      )
      toast({
        title: !r.replayed
          ? t('rawMaterials.production.registered')
          : r.undoneAt
            ? t('rawMaterials.production.alreadyRegisteredUndone', {
                who: r.undoneByName ?? t('rawMaterials.production.someone'),
                time: formatTime(r.undoneAt),
              })
            : t('rawMaterials.production.alreadyRegistered'),
      })
      cerrar()
    },
    onError: (error, { venueId, envio }) => {
      const r = respuestaDe(error)
      if (r?.status === 409 && r.data?.code === 'PRODUCTION_NEWER_EXISTS' && Array.isArray(r.data.details?.found)) {
        setPregunta({ found: r.data.details.found as ProduccionNoVista[], envio })
        return
      }
      // El envío se queda en duda: 401, 403, 400, 429, 5xx y la red llegan antes de que el SERVIDOR mire la clave y no dicen qué
      // pasó con la primera vez (Codex confirmación #1). Sólo lo suelta un 2xx o el «No» de la pregunta.
      // Sin respuesta (red, 5xx) la lista vuelve a preguntar para que «Última producción» diga la verdad (QA). Con un 4xx no: un
      // insumo desmarcado desaparecería con su cantidad aún en el envío, y un 403 apagaría la lista (Codex confirmación r2).
      if (r?.status === undefined || r.status >= 500)
        refrescarInsumos(
          queryClient,
          venueId,
          envio.items.map(i => i.rawMaterialId),
        )
      toast({ title: tCommon('error'), description: mensajeDe(r) || t('rawMaterials.production.notConfirmed'), variant: 'destructive' })
    },
    onSettled: () => {
      enVuelo.current = false
    },
  })

  const mandar = (venueId: string, envio: Intento) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast({ title: t('rawMaterials.production.offline'), variant: 'destructive' })
      return
    }
    enVuelo.current = true
    mutation.mutate({ venueId, envio, body: { idempotencyKey: envio.clave, items: envio.items } })
  }

  const registrar = () => {
    if (!venueId || hayInvalidas || aMandar.length === 0 || demasiados || enVuelo.current) return
    const items = aMandar.map(r => ({ rawMaterialId: r.insumo.id, quantity: r.cantidad, lastSeenProductionRunId: r.vista }))
    mandar(venueId, envioDe(venueId, items))
  }

  /** «Sí, registrar otra»: el MISMO envío (clave y cantidades), aceptando las producciones que se enseñaron. */
  const registrarOtra = () => {
    if (!venueId || !pregunta || enVuelo.current) return
    const aceptadas = new Map(pregunta.found.map(f => [f.rawMaterialId, f.lastProductionRunId]))
    const { envio } = pregunta
    envio.items = envio.items.map(i => ({ ...i, lastSeenProductionRunId: aceptadas.get(i.rawMaterialId) ?? i.lastSeenProductionRunId }))
    setCapturas(prev => {
      const sig = new Map(prev)
      for (const [id, vista] of aceptadas) {
        const c = sig.get(id)
        if (c) sig.set(id, { ...c, vista })
      }
      return sig
    })
    setPregunta(null)
    mandar(venueId, envio)
  }

  /** «No»: no se registra; ese envío ya no está en duda (el SERVIDOR no lo aplicó). */
  const noRegistrar = () => {
    if (venueId && pregunta) soltarEnvio(venueId, pregunta.envio.clave)
    toast({ title: t('rawMaterials.production.anotherBatch.nothingRegistered') })
  }

  const capturar = (insumo: InsumoDeProduccion, texto: string) =>
    setCapturas(prev => {
      const sig = new Map(prev)
      const antes = prev.get(insumo.id)
      // Un envío de este insumo sigue sin respuesta: lo que él veía (quizá sí se registró, y la lista ya lo enseña como la última).
      const vista = antes
        ? antes.vista
        : (vistaPendiente(venueId ?? '', insumo.id) ?? { vista: insumo.lastProduction?.runId ?? null }).vista
      if (texto === '') sig.delete(insumo.id)
      else sig.set(insumo.id, { insumo, texto, vista })
      return sig
    })
  const bloqueado = mutation.isPending || !!pregunta

  const ultimaProduccion = (insumo: InsumoDeProduccion) => {
    const u = insumo.lastProduction
    if (!u) return null
    return [
      t('rawMaterials.production.lastProduction', { quantity: cantidad(u.quantity, insumo.unit), when: formatDateTime(u.createdAt) }),
      u.createdByName,
      u.undoneAt ? t('rawMaterials.production.undoneTag') : null,
    ]
      .filter(Boolean)
      .join(' · ')
  }

  return (
    <FullScreenModal
      open={open}
      onClose={cerrar}
      title={t('rawMaterials.production.title')}
      actions={
        <Button
          data-tour="production-dialog-submit"
          onClick={() => registrar()}
          disabled={mutation.isPending || hayInvalidas || aMandar.length === 0 || demasiados}
          className="h-10 px-6"
        >
          {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t('rawMaterials.production.submit')}
        </Button>
      }
      contentClassName="bg-muted/30"
    >
      <div className="max-w-3xl mx-auto p-6 space-y-6">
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
                const ultima = ultimaProduccion(insumo)
                return (
                  <div key={insumo.id} className="flex items-center justify-between gap-4 py-3">
                    <div>
                      <p className="font-medium">{insumo.name}</p>
                      {insumo.sku && <p className="text-xs text-muted-foreground">SKU {insumo.sku}</p>}
                      <p className={`text-xs ${existencia < 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                        {t('rawMaterials.production.stock', { stock: cantidad(existencia, insumo.unit) })}
                      </p>
                      {ultima && <p className="text-xs text-muted-foreground">{ultima}</p>}
                    </div>
                    <div className="w-40">
                      <Input
                        aria-label={t('rawMaterials.production.quantityFor', { name: insumo.name })}
                        inputMode="decimal"
                        value={captura?.texto ?? ''}
                        disabled={bloqueado}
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

          {demasiados && <p className="text-sm text-destructive">{t('rawMaterials.production.tooMany')}</p>}

          {aMandar.length > 0 && (
            <p className="text-sm rounded-lg bg-muted px-3 py-2" data-tour="production-dialog-summary">
              {t('rawMaterials.production.summary', {
                // «antes → después» (spec-b, Codex código r1 #10): lo que queda en existencia, aunque viniera en negativo.
                items: aMandar
                  .map(r => {
                    const quedan = Math.round((Number(saldoVivo.get(r.insumo.id) ?? r.insumo.currentStock) + r.cantidad) * 1000) / 1000
                    return t('rawMaterials.production.summaryItem', {
                      name: r.insumo.name,
                      quantity: cantidad(r.cantidad, r.insumo.unit),
                      after: cantidad(quedan, r.insumo.unit),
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

        {venueId && <UltimasProducciones venueId={venueId} open={open} />}
      </div>

      {/* «¿Es otra tanda?»: el SERVIDOR no sumó porque ya hay una producción que esta pantalla no había mostrado. */}
      <AlertDialog open={!!pregunta} onOpenChange={abierto => !abierto && setPregunta(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('rawMaterials.production.anotherBatch.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('rawMaterials.production.anotherBatch.description')}</AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="space-y-1 text-sm">
            {pregunta?.found.flatMap(f => [
              ...f.unseen.map(u => (
                <li key={`${f.rawMaterialId}-${u.runId}`} className={u.undoneAt ? 'text-muted-foreground' : ''}>
                  {[
                    `${f.name}: ${cantidad(u.quantity, f.unit)}`,
                    formatTime(u.createdAt),
                    u.createdByName,
                    u.undoneAt ? t('rawMaterials.production.undoneTag') : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </li>
              )),
              ...(f.moreUnseen ? [<li key={`${f.rawMaterialId}-mas`}>{t('rawMaterials.production.anotherBatch.more')}</li>] : []),
            ])}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={noRegistrar}>{t('rawMaterials.production.anotherBatch.no')}</AlertDialogCancel>
            <Button onClick={registrarOtra}>{t('rawMaterials.production.anotherBatch.yes')}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FullScreenModal>
  )
}
