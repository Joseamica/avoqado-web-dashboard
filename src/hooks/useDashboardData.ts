import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import { focusManager, onlineManager, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/context/AuthContext'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { cambioDeCifra } from '@/lib/cambioDeCifra'
import { reintentarSalvoSinPermiso } from '@/lib/reintentoSinPermiso'
import { useSocket } from '@/context/SocketContext'
import { usePaymentSocketEvents, type PaymentSocketEvent } from '@/hooks/use-payment-socket-events'
import { DateTime } from 'luxon'
import { diasDeNegocio, HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import {
  DashboardProgressiveService,
  type DesgloseDeVentas,
  type IndicadoresDelTablero,
  type PeriodoPorHora,
} from '@/services/dashboard.progressive.service'
import { cortarALaMismaHora } from '@/utils/dashboard-comparison'
import { getLast7Days, getToday, getYesterday, getLast30Days, getPreviousPeriod } from '@/utils/datetime'

/** Lo más que lee «Ventas por hora laboral» de una vez (el SERVIDOR pone el mismo tope). */
const MAX_DIAS_POR_HORA = 366

// Type for comparison period
export type ComparisonPeriod = 'day' | 'week' | 'month' | 'custom' | ''

/**
 * `conDesglose`: pide además «Ventas netas», brutas, descuentos y devoluciones (sólo el Inicio las enseña; «Gráficas (Home)»
 * no las usa y no debe cargarle esa consulta al servidor; Codex r4 #4).
 */
/**
 * Lo único que decide qué pinta el Inicio de UNA lectura del desglose de ventas (Codex r4 #1/#2, r5 #1, r6 #1):
 * - `listo`: llegó bien (aunque se esté volviendo a pedir).
 * - `cargando`: no ha llegado, espera a sus tarjetas, o se reintenta tras una falla o un vacío: ni «N/D» ni aviso.
 * - `caido`: falló, una recarga falló (TanStack guarda lo viejo: no se enseña como vigente) o vino vacía.
 */
export function estadoDelDesglose(q: {
  isPending: boolean
  isFetching: boolean
  isError: boolean
  isPaused?: boolean
  data?: { ventas: DesgloseDeVentas | null }
}): {
  estado: EstadoDeLectura
  ventas: DesgloseDeVentas | null
} {
  // hz:117e7d39:D8: la misma regla que toda lectura del panel; sin red (pausada) es caída, no un «cargando» eterno.
  const { estado, valor } = estadoDeLectura(q, q.data?.ventas)
  return { estado, ventas: valor }
}

export type EstadoDeLectura = 'listo' | 'cargando' | 'caido'

/** La misma regla que `estadoDelDesglose`, para cualquier lectura aparte (los indicadores de «Gráficas (Home)», hz:117e7d39:D1). */
export function estadoDeLectura<T>(
  q: { isPending: boolean; isFetching: boolean; isError: boolean; isPaused?: boolean },
  valor: T | null | undefined,
): { estado: EstadoDeLectura; valor: T | null } {
  const v = q.isError ? null : (valor ?? null)
  if (v) return { estado: 'listo', valor: v }
  // Sin red la consulta se PAUSA en vez de fallar: como en `falloDeCarga`, cuenta como caída (Codex r1 #3).
  if (q.isPaused) return { estado: 'caido', valor: null }
  return { estado: q.isPending || q.isFetching ? 'cargando' : 'caido', valor: null }
}

/**
 * hz:117e7d39:D8 (founder «A», 2-dic): una flecha sólo compara lecturas QUIETAS: con su dato, sin error, sin estarse pidiendo otra
 * vez y con red. Mientras se vuelve a pedir, la flecha espera (pulso gris) y regresa con el dato nuevo: así nunca enseña una vieja,
 * pase lo que pase por dentro de TanStack (reintentos, recargas que se cancelan, fallas a medias).
 */
export function comparable(q: { isError: boolean; isFetching: boolean; isPaused?: boolean }, valor: unknown): boolean {
  return valor != null && !q.isError && !q.isFetching && !q.isPaused
}

/** Para `refetchOnReconnect` del periodo anterior: al volver internet sólo se vuelve a pedir la lectura que había fallado. */
const siFallo = (q: { state: { status: string } }) => q.state.status === 'error'

/** Las consultas del Inicio que mueve un cobro (hz:117e7d39:D2). */
const FAMILIAS = ['basic_metrics', 'home_ventas', 'home_indicadores', 'home_ventas_por_hora']

/**
 * `conIndicadores`: pide órdenes y reservas (sólo «Gráficas (Home)» las enseña, y sólo si su tablero las trae).
 * `relojEnPausa`: la comparación no está a la vista (otra pestaña del Inicio): el reloj no pide nada y se pone al día al volver.
 * `conVentasPorHora`: la fila «Ventas por hora laboral» del Inicio (hz:117e7d39:D5; sólo restaurantes y con permiso de Asistencia).
 * `sinVentas`: la persona no puede ver las ventas de cualquier día (`analytics:read`): no se pide ninguna; lo demás cuelga de las cifras básicas.
 * `conDiaDeNegocio`: los días van de 4:00 a. m. a 4:00 a. m. (hz:117e7d39:D6): los rangos por omisión cortan a `HORA_DE_CORTE` y cada
 * petición lleva la marca `diaDeNegocio=1`. Sólo el Inicio la pasa; «Gráficas (Home)» (legacy) no, y queda con el calendario.
 */
export const useDashboardData = ({
  conDesglose = false,
  conIndicadores = false,
  relojEnPausa = false,
  conVentasPorHora = false,
  conDiaDeNegocio = false,
  sinVentas = false,
}: {
  conDesglose?: boolean
  conIndicadores?: boolean
  relojEnPausa?: boolean
  conVentasPorHora?: boolean
  conDiaDeNegocio?: boolean
  sinVentas?: boolean
} = {}) => {
  const { t } = useTranslation('home')
  const queryClient = useQueryClient()
  const { venueId } = useCurrentVenue()
  const { activeVenue } = useAuth()
  // El rol efectivo (cambia con «Ver como»): los indicadores lo llevan en su llave y lo esperan, para no pedirlos dos veces.
  const { role: rolEfectivo, isLoading: accesoCargando } = useAccess()

  // Get venue timezone for date calculations
  const venueTimezone = activeVenue?.timezone || 'America/Mexico_City'
  const hora = conDiaDeNegocio ? HORA_DE_CORTE : 0

  const [compareType, setCompareType] = useState<ComparisonPeriod>('day')
  const [comparisonLabel, setComparisonLabel] = useState(t('comparison.yesterday'))
  const [activeFilter, setActiveFilter] = useState('today')

  // Define ranges using venue timezone — default to Today
  const [selectedRange, setSelectedRange] = useState(() => {
    return getToday(venueTimezone, hora)
  })

  const [compareRange, setCompareRange] = useState(() => {
    return getYesterday(venueTimezone, hora)
  })

  // Initialize progressive loading service
  const dashboardService = useMemo(() => new DashboardProgressiveService(venueId, conDiaDeNegocio), [venueId, conDiaDeNegocio])

  // Handler for "Today" filter
  const handleToday = useCallback(() => {
    const todayRange = getToday(venueTimezone, hora)
    const yesterdayRange = getYesterday(venueTimezone, hora)

    setSelectedRange(todayRange)
    setCompareRange(yesterdayRange)
    setCompareType('day')
    setComparisonLabel(t('comparison.yesterday'))
    setActiveFilter('today')
  }, [t, venueTimezone, hora])

  // Handler for "Last 7 days" filter
  const handleLast7Days = useCallback(() => {
    const range = getLast7Days(venueTimezone, hora)
    const prevRange = getPreviousPeriod(range, venueTimezone, hora)

    setSelectedRange(range)
    setCompareRange(prevRange)
    setCompareType('week')
    setComparisonLabel(t('comparison.prev7days'))
    setActiveFilter('7days')
  }, [t, venueTimezone, hora])

  // Handler for "Last 30 days" filter
  const handleLast30Days = useCallback(() => {
    const range = getLast30Days(venueTimezone, hora)
    const prevRange = getPreviousPeriod(range, venueTimezone, hora)

    setSelectedRange(range)
    setCompareRange(prevRange)
    setCompareType('month')
    setComparisonLabel(t('comparison.prev30days'))
    setActiveFilter('30days')
  }, [t, venueTimezone, hora])

  // hz:117e7d39:D9: si el periodo actual va a la mitad, el anterior se lee «hasta la misma hora» (como el Resumen de ventas): «Hoy» a
  // las 12:00 contra «Ayer» completo decía que habías bajado.
  //
  // UN solo reloj (Codex r2): `ahora` avanza a lo más una vez cada 5 minutos, con la comparación a la vista y con internet (si no,
  // no le carga consultas al servidor; al volver se pone al día. Sin internet cada paso estrenaba llave, sus lecturas se quedaban
  // esperando y al volver salían todas juntas: Codex r3 #3). De `ahora` sale el corte del periodo anterior, que va en la llave de sus tres
  // lecturas: cuando avanza, se piden solas y las tres dicen la misma hora. En ese mismo paso se relee el periodo actual, así las
  // dos cifras son del mismo momento. Antes cada lectura decidía por su cuenta cuándo repetirse y hasta dónde cortar, y cada
  // esquina (la respuesta que cruza la medianoche, el corte que no cambia, la reconexión) era un caso aparte.
  // ponytail: cada 5 minutos sea cual sea el largo del periodo; si «este año» pesa en el servidor, espaciarlo según su largo.
  const CINCO_MINUTOS = 5 * 60_000
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    if (relojEnPausa) return
    const alDia = () => {
      if (!focusManager.isFocused() || !onlineManager.isOnline()) return
      setAhora(antes => (Math.floor(Date.now() / CINCO_MINUTOS) > Math.floor(antes / CINCO_MINUTOS) ? Date.now() : antes))
    }
    alDia()
    const reloj = setInterval(alDia, 30_000)
    const soltar = [focusManager.subscribe(alDia), onlineManager.subscribe(alDia)]
    return () => {
      clearInterval(reloj)
      soltar.forEach(s => s())
    }
  }, [CINCO_MINUTOS, relojEnPausa])
  // Hasta dónde se lee el periodo anterior (un periodo que ya terminó o que no ha empezado, completo) y su llave.
  const anteriorLeido = useMemo(
    () => cortarALaMismaHora(selectedRange, compareRange, venueTimezone, new Date(ahora)),
    [selectedRange, compareRange, venueTimezone, ahora],
  )
  const comparacionHasta: Date | null = +anteriorLeido.to < +compareRange.to ? anteriorLeido.to : null
  const llaveDelAnterior = [anteriorLeido.from.toISOString(), anteriorLeido.to.toISOString()]

  // Basic metrics query (priority load)
  const basicQuery = useQuery({
    queryKey: ['basic_metrics', venueId, selectedRange.from.toISOString(), selectedRange.to.toISOString()],
    queryFn: async () => {
      return await dashboardService.getBasicMetrics(selectedRange)
    },
    staleTime: 0,
    gcTime: 0, // Don't cache results
    refetchOnWindowFocus: false,
    refetchOnMount: true,
    retry: (intentos, error) => reintentarSalvoSinPermiso(intentos, error), // suelta, `error` queda `unknown` para quien la usa
    enabled: !sinVentas,
  })
  const { data: basicData, isLoading: isBasicLoading, isError: isBasicError, error: basicError, refetch: refetchBasicData } = basicQuery

  // Comparison data query
  const compareQuery = useQuery({
    queryKey: ['basic_metrics_compare', venueId, ...llaveDelAnterior],
    queryFn: async () => (compareType ? await dashboardService.getBasicMetrics(anteriorLeido) : null),
    staleTime: 0,
    gcTime: 0, // Don't cache results
    refetchOnWindowFocus: false,
    // Al volver internet no se relee: lo que cambia es su corte, y ése lo mueve el reloj (una lectura, no dos: Codex r2 #6, r3 #3).
    // Salvo si había fallado: ésa sí se vuelve a pedir, para que su aviso no se quede hasta que alguien toque «Reintentar» (r4).
    refetchOnReconnect: siFallo,
    refetchOnMount: true,
    retry: reintentarSalvoSinPermiso,
    enabled: !!compareType && !sinVentas,
  })
  const { data: compareData, isLoading: isCompareLoading, refetch: refetchCompareData } = compareQuery
  // hz:117e7d39:D8: si hay contra qué comparar lo dice la MISMA regla de toda lectura del panel (`estadoDeLectura`). Una recarga
  // que falló (TanStack guarda lo de antes) o se está reintentando NO es comparación: sin flecha ni serie anterior hasta que llegue;
  // sin red (pausada), caída. Una recarga normal que sí llega no quita la flecha.
  // Caída: falló, o se quiso volver a pedir sin red y quedó en pausa (Codex r5 #2 de D8: con su aviso y «Reintentar»).
  const comparacionCaida = estadoDeLectura(compareQuery, compareData).estado === 'caido' || compareQuery.isPaused
  // D15: al periodo actual O al de comparación le pueden faltar cobros del sistema anterior de QR. Con el anterior a medias, el
  // «+40 %» engaña aunque las ventas de hoy estén completas: el aviso mira los dos.
  const cobrosQrIncompletos = !!basicData?.legacyUnavailable || !!compareData?.legacyUnavailable
  // Una flecha compara DOS lecturas quietas y completas (hz:117e7d39:D8; con cobros del QR anterior sin leer, sin flecha, como el
  // Resumen de ventas). Mientras alguna se vuelve a pedir, la flecha espera.
  const comparacionLista = comparable(basicQuery, basicData) && comparable(compareQuery, compareData) && !cobrosQrIncompletos
  const comparacionCargando = !!compareType && !comparacionLista && !comparacionCaida && (basicQuery.isFetching || compareQuery.isFetching)

  // Asana 1221065540549451 (dirección B): «Ventas netas», brutas, descuentos y devoluciones van en su propia petición; nada del
  // Inicio las espera. `data.ventas === null` = al Resumen le faltaron cobros del QR anterior. Se piden DESPUÉS de las tarjetas
  // de su periodo: así no compiten con ellas por las conexiones del puente del QR anterior (Codex r4 #4).
  const ventasQuery = useQuery({
    queryKey: ['home_ventas', venueId, selectedRange.from.toISOString(), selectedRange.to.toISOString()],
    queryFn: () => dashboardService.getVentasDelInicio(selectedRange),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    enabled: conDesglose && basicData !== undefined && !sinVentas,
  })
  const compareVentasQuery = useQuery({
    queryKey: ['home_ventas_compare', venueId, ...llaveDelAnterior],
    queryFn: () => dashboardService.getVentasDelInicio(anteriorLeido),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: siFallo,
    enabled: conDesglose && !!compareType && compareData !== undefined && !sinVentas,
  })

  // hz:117e7d39:D1: órdenes y reservas también van aparte y después de las tarjetas de su periodo, como el desglose.
  const indicadoresQuery = useQuery({
    // El rol va en la llave: con «Ver como» cambian los permisos y lo que el servidor deja ver (Codex r3 #3).
    queryKey: ['home_indicadores', venueId, rolEfectivo, selectedRange.from.toISOString(), selectedRange.to.toISOString()],
    queryFn: (): Promise<IndicadoresDelTablero> => dashboardService.getIndicadores(selectedRange),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    enabled: conIndicadores && basicData !== undefined && !accesoCargando,
  })
  const compareIndicadoresQuery = useQuery({
    queryKey: ['home_indicadores_compare', venueId, rolEfectivo, ...llaveDelAnterior],
    queryFn: async (): Promise<IndicadoresDelTablero> => {
      const hastaElCorte = await dashboardService.getIndicadores(anteriorLeido)
      if (!comparacionHasta || !hastaElCorte?.reservationStats) return hastaElCorte
      // Las reservas se cuentan por la hora de la CITA y «Hoy» ya trae las de la tarde: su periodo anterior va COMPLETO. Se lee una
      // vez por periodo y se guarda, no en cada corte (Codex r1 #8), y sólo con permiso de Reservaciones.
      // ponytail: una lectura entera de indicadores sólo por las reservas; si pesa, que el SERVIDOR corte sólo los cobros.
      const completo = await queryClient.fetchQuery({
        queryKey: ['home_reservas_del_anterior', venueId, rolEfectivo, compareRange.from.toISOString(), compareRange.to.toISOString()],
        queryFn: () => dashboardService.getIndicadores(compareRange),
        staleTime: Infinity,
        gcTime: 6 * CINCO_MINUTOS,
      })
      return { ...hastaElCorte, reservationStats: completo.reservationStats }
    },
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: siFallo,
    enabled: conIndicadores && !!compareType && compareData !== undefined && !accesoCargando,
  })

  // hz:117e7d39:D5: «Ventas por hora laboral» en días de negocio (4:00 a. m.). UNA lectura trae el periodo y su comparación, que el
  // SERVIDOR corta a la misma hora si el periodo va a la mitad: no hay dos lecturas que se mezclen. Cada extremo del periodo es su día
  // de negocio (hz:117e7d39:D6): al pasar las 4:00, el Inicio mueve el periodo (`periodoEnCurso`) y con él se pide el día nuevo.
  const diasPorHora = useMemo(
    () => diasDeNegocio(selectedRange, compareRange, venueTimezone, hora),
    [selectedRange, compareRange, venueTimezone, hora],
  )
  // Más de 366 días el SERVIDOR no los lee: la fila lo dice y no se pide (Codex panel r2 #6).
  const porHoraDemasiadosDias =
    DateTime.fromISO(diasPorHora.hasta).diff(DateTime.fromISO(diasPorHora.desde), 'days').days + 1 > MAX_DIAS_POR_HORA
  const ventasPorHoraQuery = useQuery({
    queryKey: ['home_ventas_por_hora', venueId, rolEfectivo, diasPorHora],
    // Con la señal, una lectura que ya no sirve se corta también en la red (Codex panel r2 #4).
    queryFn: ({ signal }) => dashboardService.getVentasPorHoraLaboral(diasPorHora, signal),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    // Trae el periodo ACTUAL: al volver internet se relee, como las tarjetas (un cobro sincronizado tarde puede cambiarlo; Codex D2 r1 #4).
    // Después de las tarjetas, como el desglose y los indicadores; con otra pestaña del Inicio a la vista, nada (Codex panel r1 #5).
    enabled: conVentasPorHora && !relojEnPausa && !porHoraDemasiadosDias && basicData !== undefined && !accesoCargando,
  })

  // En cada paso del reloj se relee también el periodo actual, mientras no hubiera terminado ya en el paso anterior: así hay una
  // lectura más, completa, al terminar el periodo, y ahí se detiene. Una lectura que nunca llegó no se reintenta sola: tiene su
  // aviso con «Reintentar». Si ya hay una en camino el paso se une a ella, salvo en esa última: tiene que SALIR con el periodo ya
  // cerrado (Codex r3 #1: la que salió a las 23:59 no trae el último minuto).
  const pasoAnterior = useRef(ahora)
  useEffect(() => {
    const antes = pasoAnterior.current
    pasoAnterior.current = ahora
    if (antes === ahora) return
    // «Ventas por hora laboral» va por día de NEGOCIO, que cierra a las 4:00 a. m. (no a medianoche): se relee mientras su última
    // lectura diga que va a la mitad o que no ha empezado; la primera que llega cerrada es la última (Codex panel r1 #2).
    const porHoraLeida = ventasPorHoraQuery.data
    if (conVentasPorHora && porHoraLeida && 'actual' in porHoraLeida) {
      const a = porHoraLeida.actual
      if ('noEmpieza' in a || a.enCurso) void ventasPorHoraQuery.refetch({ cancelRefetch: false })
    }
    if (antes >= +selectedRange.to || sinVentas) return // `refetch` no mira `enabled`
    const releer = (q: { dataUpdatedAt: number; refetch: (o: { cancelRefetch: boolean }) => unknown }) =>
      q.dataUpdatedAt > 0 && void q.refetch({ cancelRefetch: ahora >= +selectedRange.to })
    releer(basicQuery)
    if (conDesglose) releer(ventasQuery)
    if (conIndicadores) releer(indicadoresQuery)
    // «Ventas por hora laboral» no va aquí: se relee arriba, por su día de negocio (dos relecturas a medianoche: Codex panel r2 #4).
    // Sólo al avanzar el reloj: cambiar de periodo ya pide sus lecturas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ahora])

  // hz:117e7d39:D2: el SERVIDOR avisa cada cobro con `payment_completed` (cobro rápido y de la TPV, el POS, cripto y el demo). Antes se
  // escuchaba `updateDashboard` y `shiftUpdate`, que el SERVIDOR nunca manda: el Inicio no se movía hasta recargar.
  // Un segundo después del último cobro de una ráfaga se relee el periodo ACTUAL (el anterior no cambia con un cobro de hoy; su corte
  // lo mueve el reloj). Qué se relee y si va en camino lo dice el caché de TanStack en ese momento, no la última pintada (que puede ir
  // atrasada: Codex D2 r4 #3), y sólo lo que alguien mira (`type: 'active'`): una fila oculta, otro periodo o un Inicio que ya se
  // cerró no se piden (Codex D2 r3 #1, r4 #4). Con «Centro de negocios» a la vista el aviso no se guarda: al volver, el reloj pone al
  // día el periodo abierto.
  const vista = useRef({ venueId, relojEnPausa })
  vista.current = { venueId, relojEnPausa }
  const activas = useCallback(
    () =>
      vista.current.relojEnPausa
        ? []
        : FAMILIAS.flatMap(familia => queryClient.getQueryCache().findAll({ queryKey: [familia, vista.current.venueId], type: 'active' })),
    [queryClient],
  )
  // UNA lectura a la vez POR CONSULTA (cada cifra y cada periodo, por su llave: una lenta no frena a otra, Codex D2 r3 #2 y r4 #2).
  // Si llega otro cobro DESPUÉS de que salió la lectura, al terminar sale una más; si llegó antes, ésa ya lo trae (Codex D2 r4 #3).
  // Cancelar y empezar de nuevo con cada cobro dejaba la cifra vieja mientras siguieran llegando con la red lenta (Codex D2 r2 #3).
  type Consulta = ReturnType<typeof activas>[number]
  const turnos = useRef(new Map<string, { salio: number; otraMas: boolean }>())
  const releer = useCallback(
    (q: Consulta, avisoDe: number) => {
      const enCamino = turnos.current.get(q.queryHash)
      if (enCamino) {
        if (avisoDe >= enCamino.salio) enCamino.otraMas = true
        return
      }
      const turno = { salio: Infinity, otraMas: false }
      turnos.current.set(q.queryHash, turno)
      const filtro = { queryKey: q.queryKey, exact: true, type: 'active' as const }
      void (async () => {
        try {
          do {
            turno.otraMas = false
            // La que iba en camino pudo salir antes del cobro: se espera y sale otra que ya lo trae (Codex D2 r1 #1).
            if (q.state.fetchStatus === 'fetching') await queryClient.refetchQueries(filtro, { cancelRefetch: false })
            if (vista.current.relojEnPausa) break
            turno.salio = Date.now()
            await queryClient.refetchQueries(filtro, { cancelRefetch: false })
          } while (turno.otraMas)
        } finally {
          turnos.current.delete(q.queryHash)
        }
      })()
    },
    [queryClient],
  )
  // Lo que había a la vista cuando llegó el aviso: un periodo que se abre después ya sale con su propia lectura (Codex D2 r4 #2).
  // Límite aceptado (Codex D2 r5 #2, raro): si la lectura en camino ya traía el último cobro y termina antes del segundo de espera,
  // sale una más (la flecha late en gris ~1 s); la cifra nunca queda sin el cobro. No se puede saber si esa lectura ya lo traía.
  const porReleer = useRef(new Set<string>())
  const avisoDe = useRef(0)
  const esperaDelCobro = useRef<ReturnType<typeof setTimeout>>()
  const alCobrar = useCallback(
    (evento?: PaymentSocketEvent) => {
      if (evento?.venueId && evento.venueId !== vista.current.venueId) return
      if (vista.current.relojEnPausa) return
      // Un periodo que se dejó de mirar con su lectura en camino: esa lectura salió antes del cobro y, al volver a él, TanStack la
      // reusaría y la cifra se quedaría sin el cobro (Codex D2 r5 #1). Se cancela: al volver sale una nueva, que ya lo trae.
      FAMILIAS.flatMap(familia =>
        queryClient.getQueryCache().findAll({ queryKey: [familia, vista.current.venueId], type: 'inactive', fetchStatus: 'fetching' }),
      ).forEach(q => void queryClient.cancelQueries({ queryKey: q.queryKey, exact: true }))
      activas().forEach(q => porReleer.current.add(q.queryHash))
      avisoDe.current = Date.now()
      clearTimeout(esperaDelCobro.current)
      esperaDelCobro.current = setTimeout(() => {
        const hashes = porReleer.current
        porReleer.current = new Set()
        activas()
          .filter(q => hashes.has(q.queryHash))
          .forEach(q => releer(q, avisoDe.current))
      }, 1000)
    },
    [activas, releer, queryClient],
  )
  useEffect(() => () => clearTimeout(esperaDelCobro.current), [])
  // El mismo `alCobrar` en cada pintada: la suscripción al socket no se rehace (el hook viejo lo hacía en cada una).
  usePaymentSocketEvents(venueId, { onPaymentCompleted: alCobrar })
  // Al RECONECTARSE el socket, una lectura para ponerse al día: mientras no estaba pudo pasar un cobro, y un día ya cerrado no lo
  // vuelve a leer el reloj (Codex D2 r2 #4). Si el Inicio se abrió con el socket caído, sólo lo que ya llegó (Codex D2 r3 #3): lo
  // que va en camino no se pide dos veces, porque al abrir el panel el socket suele conectarse a media carga. Límite aceptado (Codex
  // D2 r4 #1, muy raro): un cobro tardío de un día cerrado que entra justo durante esa primera lectura se ve al recargar.
  const { socket } = useSocket()
  const yaConecto = useRef(false)
  useEffect(() => {
    if (!socket) return
    if (socket.connected) yaConecto.current = true
    const alConectar = () => {
      if (yaConecto.current) alCobrar()
      else
        activas()
          .filter(q => q.state.dataUpdatedAt > 0 && q.state.fetchStatus !== 'fetching')
          .forEach(q => releer(q, Date.now()))
      yaConecto.current = true
    }
    socket.on('connect', alConectar)
    return () => {
      socket.off('connect', alConectar)
    }
  }, [socket, alCobrar, activas, releer])

  // Extract the basic data we need
  const filteredReviews = useMemo(() => basicData?.reviews || [], [basicData?.reviews])

  // Filter out payments from cancelled orders - these should not count towards total sales
  // Refund payments are already filtered server-side in `getBasicMetricsData` so
  // they never reach this hook (see `generalStats.dashboard.service.ts`).
  const filteredPayments = useMemo(() => {
    const payments = basicData?.payments || []
    return payments.filter((payment: any) => {
      // Exclude if the payment's order is cancelled
      const orderStatus = payment.order?.status || payment.orderStatus
      if (orderStatus === 'CANCELLED') return false
      // Defensive: if a refund slips through (type=REFUND), exclude it too
      if (payment.type === 'REFUND') return false
      return true
    })
  }, [basicData?.payments])

  const paymentMethodsData = useMemo(() => basicData?.paymentMethodsData || [], [basicData?.paymentMethodsData])
  const performanceByWeekday = useMemo(() => basicData?.performanceByWeekday, [basicData?.performanceByWeekday])

  // 2026-09-01: el server ya manda `summary`/`reviewStats` sumados en Postgres sobre
  // TODO el rango (con «este año» eran 24,631 filas viajando hasta aquí para sumarse).
  // Si vienen, mandan; si el server es viejo y no los manda, se suma como siempre.
  const summary = basicData?.summary
  const fiveStarReviews = useMemo(() => {
    if (basicData?.reviewStats) return basicData.reviewStats.fiveStar
    return filteredReviews.filter((review: any) => review.stars === 5).length
  }, [basicData?.reviewStats, filteredReviews])

  // Calculate total amount from payments
  const amount = useMemo(() => {
    return filteredPayments.reduce((sum: number, payment: any) => sum + Number(payment.amount), 0)
  }, [filteredPayments])

  const totalAmount = summary ? summary.totalAmount : filteredPayments.length > 0 ? amount : 0

  // Calculate transaction metrics (for RETAIL and other sectors)
  const totalTransactions = summary ? summary.totalTransactions : filteredPayments.length
  // «Venta media» divide lo vendido entre ventas (hz:57ef22f9:D5): una pagada en varios cobros es una sola, y los abonos de un encargo no lo
  // son todavía. Con un SERVIDOR que no los manda, como antes.
  const salesCount = summary?.salesCount ?? totalTransactions
  const avgTicket = salesCount > 0 ? (summary?.salesAmount ?? totalAmount) / salesCount : 0

  // Calculate tip-related metrics
  const tipStats = useMemo(() => {
    if (summary)
      return {
        totalTips: summary.totalTips,
        avgTipPercentage: (summary.avgTipPercentage || 0).toFixed(1),
        promedioCrudo: summary.avgTipPercentage || 0,
      }
    if (!filteredPayments?.length) return { totalTips: 0, avgTipPercentage: 0, promedioCrudo: 0 }

    const paymentsWithTips = filteredPayments.filter((payment: any) => payment.tips && payment.tips.length > 0)

    const totalTips = paymentsWithTips.reduce((sum: number, payment: any) => {
      const tipsSum = payment.tips.reduce((tipSum: number, tip: any) => tipSum + Number(tip.amount), 0)
      return sum + tipsSum
    }, 0)

    let avgTipPercentage = 0
    if (paymentsWithTips.length > 0) {
      const tipPercentages = paymentsWithTips.map((payment: any) => {
        const paymentAmount = Number(payment.amount)
        const tipsTotal = payment.tips.reduce((tipSum: number, tip: any) => tipSum + Number(tip.amount), 0)
        return paymentAmount > 0 ? (tipsTotal / paymentAmount) * 100 : 0
      })

      avgTipPercentage = tipPercentages.reduce((sum: number, percentage: number) => sum + percentage, 0) / paymentsWithTips.length
    }

    return {
      totalTips,
      avgTipPercentage: (avgTipPercentage || 0).toFixed(1),
      // Sin redondear: comparar 0.04 % contra 0.06 % no es «nuevo» (Codex r3 #3 de D8).
      promedioCrudo: avgTipPercentage || 0,
    }
  }, [summary, filteredPayments])

  // Process comparison data
  const compareReviews = useMemo(() => compareData?.reviews || [], [compareData?.reviews])
  const compareSummary = compareData?.summary
  const compareFiveStarReviews = useMemo(() => {
    if (compareData?.reviewStats) return compareData.reviewStats.fiveStar
    return compareReviews.filter((review: any) => review.stars === 5).length
  }, [compareData?.reviewStats, compareReviews])

  // Filter out payments from cancelled orders in comparison data too
  const comparePayments = useMemo(() => {
    const payments = compareData?.payments || []
    return payments.filter((payment: any) => {
      const orderStatus = payment.order?.status || payment.orderStatus
      if (orderStatus === 'CANCELLED') return false
      return true
    })
  }, [compareData?.payments])
  const compareAmount = useMemo(() => {
    if (compareSummary) return compareSummary.totalAmount
    return comparePayments.reduce((sum: number, payment: any) => sum + Number(payment.amount), 0)
  }, [compareSummary, comparePayments])

  const compareTotalTransactions = compareSummary ? compareSummary.totalTransactions : comparePayments.length
  const comparePerformanceByWeekday = useMemo(() => compareData?.performanceByWeekday, [compareData?.performanceByWeekday])
  const compareSalesCount = compareSummary?.salesCount ?? compareTotalTransactions
  const compareAvgTicket = compareSalesCount > 0 ? (compareSummary?.salesAmount ?? compareAmount) / compareSalesCount : 0

  const compareTipStats = useMemo(() => {
    if (compareSummary)
      return {
        totalTips: compareSummary.totalTips,
        avgTipPercentage: (compareSummary.avgTipPercentage || 0).toFixed(1),
        promedioCrudo: compareSummary.avgTipPercentage || 0,
      }
    if (!comparePayments?.length) return { totalTips: 0, avgTipPercentage: '0', promedioCrudo: 0 }

    const paymentsWithTips = comparePayments.filter((payment: any) => payment.tips && payment.tips.length > 0)

    const totalTips = paymentsWithTips.reduce((sum: number, payment: any) => {
      const tipsSum = payment.tips.reduce((tipSum: number, tip: any) => tipSum + Number(tip.amount), 0)
      return sum + tipsSum
    }, 0)

    let avgTipPercentage = 0
    if (paymentsWithTips.length > 0) {
      const tipPercentages = paymentsWithTips.map((payment: any) => {
        const paymentAmount = Number(payment.amount)
        const tipsTotal = payment.tips.reduce((tipSum: number, tip: any) => tipSum + Number(tip.amount), 0)
        return paymentAmount > 0 ? (tipsTotal / paymentAmount) * 100 : 0
      })

      avgTipPercentage = tipPercentages.reduce((sum: number, percentage: number) => sum + percentage, 0) / paymentsWithTips.length
    }

    return {
      totalTips,
      avgTipPercentage: (avgTipPercentage || 0).toFixed(1),
      // Sin redondear: comparar 0.04 % contra 0.06 % no es «nuevo» (Codex r3 #3 de D8).
      promedioCrudo: avgTipPercentage || 0,
    }
  }, [compareSummary, comparePayments])

  // hz:117e7d39:D8: TODA flecha contra el periodo anterior sale de `cambioDeCifra` (contra $0, «nuevo»; nunca «+100 %»). Si se
  // pinta o no lo decide `comparacionLista` en cada pantalla.
  const amountChangePercentage = cambioDeCifra(totalAmount, compareAmount)
  const reviewsChangePercentage = cambioDeCifra(fiveStarReviews, compareFiveStarReviews)
  const tipsChangePercentage = cambioDeCifra(tipStats.totalTips, compareTipStats.totalTips)
  // Un promedio sin cobros no es 0: no tiene dato, y no da «nuevo» ni «sin cambio» (Codex r1 #6).
  const tipAvgChangePercentage = cambioDeCifra(
    totalTransactions > 0 ? tipStats.promedioCrudo : null,
    compareTotalTransactions > 0 ? compareTipStats.promedioCrudo : null,
  )
  const transactionsChangePercentage = cambioDeCifra(totalTransactions, compareTotalTransactions)

  // Sin el desglose (cargando, falla, server viejo o `null`) no se inventa un $0: el Inicio enseña «cargando» o «—». Si una
  // RECARGA falla, TanStack conserva el dato anterior: no se enseña como vigente (Codex r4 #1).
  const actual = estadoDelDesglose(ventasQuery)
  const anterior = estadoDelDesglose(compareVentasQuery)
  const ventas = actual.ventas
  const compareVentas = anterior.ventas
  const ventasCargando = actual.estado === 'cargando'
  // Sin las dos lecturas quietas no hay flecha ni «N/D» (hz:117e7d39:D8); si cayó el periodo anterior, su aviso con «Reintentar».
  const ventasComparables = comparable(ventasQuery, ventas) && comparable(compareVentasQuery, compareVentas)
  const sinComparacionDeVentas = !ventasComparables
  // También si se quiso volver a pedir sin red y quedó en pausa con lo de antes (Codex r6 #2 de D8): su aviso y «Reintentar».
  const comparacionDeVentasCaida = anterior.estado === 'caido' || compareVentasQuery.isPaused
  const comparacionDeVentasCargando = !ventasComparables && (ventasQuery.isFetching || compareVentasQuery.isFetching)
  const ventasChange = {
    netSales: cambioDeCifra(ventas?.netSales, compareVentas?.netSales),
    grossSales: cambioDeCifra(ventas?.grossSales, compareVentas?.grossSales),
    discounts: cambioDeCifra(ventas?.discounts, compareVentas?.discounts),
    refunds: cambioDeCifra(ventas?.refunds, compareVentas?.refunds),
  }

  // Contra el PROMEDIO del periodo anterior (antes el Inicio lo pintaba con el total como base); sin cobros no hay promedio.
  const avgTicketChangePercentage = cambioDeCifra(
    totalTransactions > 0 ? avgTicket : null,
    compareTotalTransactions > 0 ? compareAvgTicket : null,
  )

  // hz:117e7d39:D1: lo que no llegó o no tiene dato es `null` (la tarjeta dice «—»), y sin los dos periodos no hay flecha.
  const ind = estadoDeLectura(indicadoresQuery, indicadoresQuery.data)
  const indAnterior = estadoDeLectura(compareIndicadoresQuery, compareIndicadoresQuery.data)
  const actualInd = ind.valor
  const anteriorInd = indAnterior.valor
  // La misma regla que todas las flechas (hz:117e7d39:D8): contra 0, «nuevo»; si falta un lado, sin flecha.
  const cambio = cambioDeCifra

  const orderStats = {
    totalOrders: actualInd?.orderStats.totalOrders ?? null,
    avgItemsPerOrder: actualInd?.orderStats.avgItemsPerOrder ?? null,
    uniqueCustomers: actualInd?.orderStats.uniqueCustomers ?? null,
    avgCovers: actualInd?.orderStats.avgCovers ?? null,
    totalOrdersChange: cambio(actualInd?.orderStats.totalOrders, anteriorInd?.orderStats.totalOrders),
    avgItemsPerOrderChange: cambio(actualInd?.orderStats.avgItemsPerOrder, anteriorInd?.orderStats.avgItemsPerOrder),
    uniqueCustomersChange: cambio(actualInd?.orderStats.uniqueCustomers, anteriorInd?.orderStats.uniqueCustomers),
    avgCoversChange: cambio(actualInd?.orderStats.avgCovers, anteriorInd?.orderStats.avgCovers),
  }

  // `reservationStats: null` = quien mira no tiene permiso de Reservaciones (Codex r2 #3).
  const reservasSinPermiso = !!actualInd && actualInd.reservationStats === null
  const reservationStats = {
    total: actualInd?.reservationStats?.total ?? null,
    noShowRate: actualInd?.reservationStats?.noShowRate ?? null,
    cancellationRate: actualInd?.reservationStats?.cancellationRate ?? null,
    totalChange: cambio(actualInd?.reservationStats?.total, anteriorInd?.reservationStats?.total),
    noShowRateChange: cambio(actualInd?.reservationStats?.noShowRate, anteriorInd?.reservationStats?.noShowRate),
    cancellationRateChange: cambio(actualInd?.reservationStats?.cancellationRate, anteriorInd?.reservationStats?.cancellationRate),
  }

  // hz:117e7d39:D8: la comparación de una fuente aparte está «lista» sólo con sus dos lecturas quietas; si no, espera (o cayó).
  const comparacionDeFuente = (
    estadoActual: EstadoDeLectura,
    estadoAnterior: EstadoDeLectura,
    qActual: { isError: boolean; isFetching: boolean; isPaused?: boolean },
    vActual: unknown,
    qAnterior: { isError: boolean; isFetching: boolean; isPaused?: boolean },
    vAnterior: unknown,
  ): EstadoDeLectura =>
    // Caída sólo si de verdad falló o quedó en pausa sin red (Codex r4 #1 y r5 #1: ni pulso eterno ni aviso antes de tiempo, p. ej.
    // mientras el periodo anterior todavía espera a sus tarjetas para arrancar).
    comparacionCaida || estadoAnterior === 'caido' || estadoActual === 'caido' || qActual.isPaused || qAnterior.isPaused
      ? 'caido'
      : comparable(qActual, vActual) && comparable(qAnterior, vAnterior)
        ? 'listo'
        : 'cargando'
  // De dónde sale cada tarjeta que no viene en `basic-metrics`, y en qué va su lectura (la pinta `DashboardMetrics`). Si cayó el
  // periodo anterior de `basic-metrics`, sus lecturas aparte nunca arrancan: también cuentan como caídas (Codex r1 #3).
  const fuentes: Record<'indicadores' | 'ventas', { estado: EstadoDeLectura; comparacion: EstadoDeLectura }> = {
    indicadores: {
      estado: ind.estado,
      comparacion: comparacionDeFuente(
        ind.estado,
        indAnterior.estado,
        indicadoresQuery,
        ind.valor,
        compareIndicadoresQuery,
        indAnterior.valor,
      ),
    },
    ventas: {
      estado: actual.estado,
      comparacion: comparacionDeFuente(actual.estado, anterior.estado, ventasQuery, ventas, compareVentasQuery, compareVentas),
    },
  }
  const TARJETAS_DE_RESERVAS = ['total_reservations', 'no_show_rate', 'cancellation_rate']
  const paraLasDeReservas = (v: string) => Object.fromEntries(TARJETAS_DE_RESERVAS.map(id => [id, v]))
  // Por qué una tarjeta dice «—» cuando no es falta de datos del periodo.
  const motivoSinDato: Partial<Record<string, string>> = {
    ...(basicData?.legacyUnavailable ? { avg_ticket: 'cards.sinDato.cobrosIncompletos' } : {}),
    ...(reservasSinPermiso ? paraLasDeReservas('cards.sinPermiso.reservas') : {}),
  }
  // Las tarjetas de reservas comparan contra el periodo anterior COMPLETO: su texto no dice «a la misma hora» (Codex r1 #6 de D9).
  const etiquetaDeTarjeta: Partial<Record<string, string>> = comparacionHasta ? paraLasDeReservas(comparisonLabel) : {}
  // «Descuentos» de Gráficas (Home): sin flecha contra una base de $0 (Codex r2 #1). El Inicio sigue con `ventasChange`.
  const descuentosChange = cambio(ventas?.discounts, compareVentas?.discounts)
  // «Ticket promedio» de Gráficas (Home): sin cobros no hay promedio («—»), y contra una base de $0 no hay flecha (Codex r3 #1). El
  // Inicio sigue con `avgTicket`.
  // Si al periodo le faltaron cobros del QR anterior, el promedio no es de fiar: «—» sin afirmar «Sin cobros» (Codex r4 #6).
  const ticketPromedio = totalTransactions > 0 && !basicData?.legacyUnavailable ? avgTicket : null
  const ticketPromedioChange = cambio(
    ticketPromedio,
    compareTotalTransactions > 0 && !compareData?.legacyUnavailable ? compareAvgTicket : null,
  )

  // hz:117e7d39:D5: lo que pinta la fila. Con error o pausa no se enseña la cifra anterior (`estadoDeLectura`); la flecha sólo con la
  // lectura quieta y los dos periodos con cifra (regla de D8: contra $0/h, «nuevo»; sin cifra de un lado, sin flecha).
  const porHora = estadoDeLectura(ventasPorHoraQuery, ventasPorHoraQuery.data)
  // Sin red a media recarga la lectura queda en pausa con la cifra de antes: no se enseña como vigente (Codex panel r1 #3).
  const estadoPorHora: EstadoDeLectura = ventasPorHoraQuery.isPaused ? 'caido' : porHora.estado
  const respuestaPorHora = porHora.valor && !('sinPermiso' in porHora.valor) ? porHora.valor : null
  const actualPorHora: PeriodoPorHora | null =
    respuestaPorHora && !('noEmpieza' in respuestaPorHora.actual) ? respuestaPorHora.actual : null
  const anteriorPorHora = respuestaPorHora?.anterior ?? null
  const ventasPorHora = {
    estado: estadoPorHora,
    demasiadosDias: porHoraDemasiadosDias,
    sinPermiso: !!porHora.valor && 'sinPermiso' in porHora.valor,
    checadorApagado: !!respuestaPorHora?.checadorApagado,
    noEmpieza: !!respuestaPorHora && 'noEmpieza' in respuestaPorHora.actual,
    actual: actualPorHora,
    cambio: comparable(ventasPorHoraQuery, ventasPorHoraQuery.data)
      ? cambioDeCifra(actualPorHora?.ventasPorHora, anteriorPorHora?.ventasPorHora)
      : null,
    // Se vuelve a pedir con la cifra a la vista: la flecha espera (founder «A», D8).
    esperando: estadoPorHora === 'listo' && ventasPorHoraQuery.isFetching,
    reintentar: () => void ventasPorHoraQuery.refetch(),
  }

  return {
    venueId,
    activeVenue,
    selectedRange,
    setSelectedRange,
    // El reloj del tablero (avanza a lo más cada 5 minutos): con él el Inicio ve que «Hoy» ya terminó (hz:38821b26:D2).
    ahora,
    compareRange,
    setCompareRange,
    compareType,
    setCompareType,
    // «ayer, a la misma hora» mientras el periodo anterior se lea cortado (hz:117e7d39:D9).
    comparisonLabel: comparacionHasta ? t('comparison.untilSameTime', { periodo: comparisonLabel }) : comparisonLabel,
    setComparisonLabel,
    activeFilter,
    setActiveFilter,
    handleToday,
    handleLast7Days,
    handleLast30Days,
    basicData,
    basicQuery,
    compareQuery,
    comparacionCaida,
    comparacionHasta,
    comparacionHastaLaMismaHora: comparacionHasta !== null,
    comparacionLista,
    comparacionCargando,
    cobrosQrIncompletos,
    isBasicLoading,
    isBasicError,
    basicError,
    refetchBasicData,
    refetchCompareData,
    isCompareLoading,
    totalAmount,
    fiveStarReviews,
    // Sin cobros, el promedio de propina no es 0 %: «—» (Codex r3 #3 de D8).
    tipStats: { ...tipStats, avgTipPercentage: totalTransactions > 0 ? tipStats.avgTipPercentage : null },
    paymentMethodsData,
    performanceByWeekday,
    amountChangePercentage,
    reviewsChangePercentage,
    tipsChangePercentage,
    tipAvgChangePercentage,
    filteredPayments,
    filteredReviews,
    compareAmount,
    compareFiveStarReviews,
    // Sin cobros en el periodo anterior, su promedio de propina no es 0 % (Codex r4 #4 de D8: el archivo lo guardaba en 0).
    compareTipStats: {
      ...compareTipStats,
      avgTipPercentage: compareTotalTransactions > 0 ? compareTipStats.avgTipPercentage : null,
    },
    comparePayments,
    comparePerformanceByWeekday,
    compareTotalTransactions,
    totalTransactions,
    avgTicket,
    transactionsChangePercentage,
    avgTicketChangePercentage,
    ventas,
    compareVentas,
    ventasChange,
    ventasQuery,
    ventasCargando,
    compareVentasQuery,
    sinComparacionDeVentas,
    comparacionDeVentasCaida,
    comparacionDeVentasCargando,
    // New engine-driven values
    orderStats,
    reservationStats,
    indicadoresQuery,
    compareIndicadoresQuery,
    fuentes,
    motivoSinDato,
    etiquetaDeTarjeta,
    descuentosChange,
    ticketPromedio,
    ticketPromedioChange,
    ventasPorHora,
  }
}
