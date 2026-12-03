import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { useSocket } from '@/context/SocketContext'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { orderTabCounts } from '@/pages/Order/orderSummary'
import { direccionDePedidos } from '@/pages/Order/pedidosDesdeLaDireccion'
import { prefijoDeResumenes, resumenDeCancelados, resumenDePedidos, sinFiltros } from '@/pages/Order/resumenesDePedidos'

/** El servidor avisa `order_updated` con cada cambio de una cuenta (también al agregar un producto): los avisos de 2 s se juntan en
 *  una lectura, que sale a más tardar 2 s después del PRIMERO (una racha larga no la va empujando). */
const ESPERA_ENTRE_LECTURAS_MS = 2_000
/** Respaldo: el socket entra a la sala de la sucursal del token, y una sucursal abierta por liga directa puede no recibir avisos. */
const RELECTURA_DE_RESPALDO_MS = 60_000

interface Props {
  venueId: string
  fullBasePath: string
  /** El rango EFECTIVO del Resumen (ISO): el del plan Gratis es siempre hoy. */
  startDate: string
  endDate: string
}

/**
 * «Cancelaciones» del Resumen de ventas (hz:e9a77248:A, 2-dic-2026): cuántas cuentas se cancelaron y cuántas tienen productos
 * anulados entre las abiertas en el periodo, cada cifra con su enlace a Pedidos. Informativo: no es venta ni suma a ninguna cifra, y
 * no lleva moneda. Las cifras son LAS MISMAS lecturas de Pedidos a las que llevan los enlaces (misma clave de la caché, Codex A r2 ·
 * R1): al tocar una, Pedidos abre con ese número y los dos se refrescan juntos.
 */
export function CancelacionesDelPeriodo({ venueId, fullBasePath, startDate, endDate }: Props) {
  const { t } = useTranslation('reports')
  const { t: tc } = useTranslation('common')
  const { can } = useAccess()
  // `can` es falso mientras los permisos se resuelven: hasta entonces no se pide nada.
  const permitido = can('orders:read') && !!venueId
  const queryClient = useQueryClient()

  // El periodo del enlace y de la clave son los mismos objetos: Pedidos los lee de la dirección con el mismo texto ISO.
  const from = new Date(startDate)
  const to = new Date(endDate)
  const filtros = sinFiltros({ from, to })
  const lectura = {
    enabled: permitido,
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
    // Sólo con la pestaña visible (`refetchIntervalInBackground` queda en falso).
    refetchInterval: RELECTURA_DE_RESPALDO_MS,
  } as const
  const canceladas = useQuery({ ...resumenDeCancelados(venueId, filtros), ...lectura })
  const conAnulados = useQuery({ ...resumenDePedidos(venueId, filtros, true), ...lectura })

  // Se invalidan (nunca `refetch()`, que cancela la lectura en curso: con avisos más seguidos que las respuestas el número se quedaba
  // fijo). Sólo se releen las lecturas activas y permitidas; las de Pedidos en la caché quedan viejas y se piden al abrirlo. Si ya iba
  // una lectura, pudo salir antes del aviso: al terminar se pide una más.
  const releer = () => {
    const prefijo = prefijoDeResumenes(venueId)
    const enVuelo = queryClient.isFetching({ queryKey: prefijo }) > 0
    void queryClient.invalidateQueries({ queryKey: prefijo }, { cancelRefetch: false }).then(() => {
      if (enVuelo) void queryClient.invalidateQueries({ queryKey: prefijo }, { cancelRefetch: false })
    })
  }

  // Una anulación y una cancelación avisan por `order_updated`: mientras el Resumen está abierto, el renglón se pone al día solo.
  const releerRef = useRef(releer)
  releerRef.current = releer
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const { socket, joinVenueRoom, leaveVenueRoom } = useSocket()
  useEffect(() => {
    if (!permitido || !socket) return
    const programar = () => {
      // Vieja AL INSTANTE, sin pedir nada todavía: si el DUEÑO abre Pedidos antes de los 2 s (y el temporizador se va con el renglón),
      // Pedidos ve la entrada vieja y la relee (Codex A r3 · R1). Sólo la relectura de lo activo espera el tope de 2 s.
      void queryClient.invalidateQueries({ queryKey: prefijoDeResumenes(venueId), refetchType: 'none' })
      if (espera.current !== undefined) return
      espera.current = setTimeout(() => {
        espera.current = undefined
        releerRef.current()
      }, ESPERA_ENTRE_LECTURAS_MS)
    }
    const onCuenta = (e: { venueId?: string } | undefined) => {
      if (!e?.venueId || e.venueId === venueId) programar()
    }
    joinVenueRoom(venueId)
    socket.on('order_updated', onCuenta)
    // Un aviso pudo perderse mientras el socket estaba caído.
    socket.on('connect', programar)
    return () => {
      socket.off('order_updated', onCuenta)
      socket.off('connect', programar)
      leaveVenueRoom(venueId)
      // Un aviso pendiente es de ESTA sucursal y con ESTE permiso: no se lee con los de después (ni al desmontar).
      clearTimeout(espera.current)
      espera.current = undefined
    }
  }, [permitido, socket, venueId, joinVenueRoom, leaveVenueRoom, queryClient])

  if (!permitido) return null

  const fallo = falloDeCarga(canceladas) || falloDeCarga(conAnulados)
  const cargando = !fallo && (canceladas.data === undefined || conAnulados.data === undefined)
  const base = `${fullBasePath}/orders`

  let cuerpo: ReactNode
  if (fallo) {
    cuerpo = (
      <div role="alert" className="flex flex-col items-end gap-1">
        <span>{t('salesSummary.cancellations.error')}</span>
        <Button type="button" variant="outline" size="sm" onClick={releer}>
          {tc('retry')}
        </Button>
      </div>
    )
  } else if (cargando) {
    cuerpo = <span>{t('salesSummary.cancellations.loading')}</span>
  } else {
    const n = orderTabCounts(canceladas.data?.groups).cancelled
    // Un SERVIDOR anterior ignora el filtro y contestaría con TODAS las cuentas: sin su marca, esa cifra no se dice.
    const k = conAnulados.data?.withVoids === true ? conAnulados.data.total : undefined
    // «Sin cancelaciones» sólo con las DOS cifras en 0: sin la marca no se sabe K, y se dice «0 cuentas canceladas» (Codex A r1 #2).
    if (n === 0 && k === 0) {
      cuerpo = <span>{t('salesSummary.cancellations.empty')}</span>
    } else {
      const parte = (cuentas: number, texto: string, a: string) =>
        cuentas > 0 ? (
          <Link to={a} className="underline underline-offset-4 hover:text-foreground">
            {texto}
          </Link>
        ) : (
          <span>{texto}</span>
        )
      cuerpo = (
        <>
          {parte(n, t('salesSummary.cancellations.cancelled', { count: n }), direccionDePedidos(base, { tab: 'cancelled', from, to }))}
          {k !== undefined && (
            <>
              <span aria-hidden>·</span>
              {parte(k, t('salesSummary.cancellations.withVoids', { count: k }), direccionDePedidos(base, { withVoids: true, from, to }))}
            </>
          )}
        </>
      )
    }
  }

  return (
    <div data-testid="cancelaciones-del-periodo" className="flex items-start justify-between gap-4 rounded-lg px-4 py-2.5 transition-colors hover:bg-muted/30">
      <div className="flex flex-col">
        <div className="flex items-center gap-2">
          {/* El mismo punto «informativo» (no se suma) que los renglones de al lado. */}
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-sm bg-blue-500" />
          <span className="text-sm">{t('salesSummary.cancellations.title')}</span>
        </div>
        <span className="ml-4 text-xs text-muted-foreground">{t('salesSummary.cancellations.help')}</span>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-right text-sm text-muted-foreground">{cuerpo}</div>
    </div>
  )
}
