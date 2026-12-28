import { useCallback, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { DateTime } from 'luxon'
import {
  BarChart3,
  Boxes,
  CreditCard,
  ExternalLink,
  HandCoins,
  Info,
  Package,
  Plus,
  Smartphone,
  TriangleAlert,
  Users,
  UserRound,
  Vault,
} from 'lucide-react'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { AvisoCobrosQrIncompletos } from '@/components/AvisoCobrosQrIncompletos'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { KYCStatusBanner } from '@/components/KYCStatusBanner'
import { useAuth } from '@/context/AuthContext'
import { readTrialWelcome, trialWelcomeKey } from '@/lib/trialWelcome'
import { TrialChatWelcome } from '@/components/home/TrialChatWelcome'
import { McpAnnouncementBanner } from '@/components/home/McpAnnouncementBanner'
import { McpConnectCard } from '@/components/home/McpConnectCard'
import { AnnouncementBanner } from '@/components/announcements/AnnouncementBanner'
import { HomeSetupChecklist } from '@/components/onboarding/HomeSetupChecklist'
import { PaymentActivationCard } from '@/components/onboarding/PaymentActivationCard'
import { HomeDatePicker } from '@/components/home/HomeDatePicker'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { fechaDelNegocio } from '@/components/fechasDelSelector'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TapTooltip, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useDashboardData } from '@/hooks/useDashboardData'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useVenueTier } from '@/hooks/use-tier-feature-access'
import { useAccess } from '@/hooks/use-access'
import { useDashboardSector } from '@/hooks/use-dashboard-sector'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { reintentarSalvoSinPermiso } from '@/lib/reintentoSinPermiso'
import { getRoleHierarchyLevel, ROLE_HIERARCHY } from '@/lib/permissions/roleHierarchy'
import { HAYCASH_ONBOARDING_URL, openPartner } from '@/config/partners'
import { StaffRole } from '@/types'
import { PerformanceChart } from '@/components/home/PerformanceChart'
import { Currency } from '@/utils/currency'
import { buildCompareOptions, detectRangeKind, periodoEnCurso, type CompareOption } from '@/utils/dashboard-comparison'
import { useVenueDateTime } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { useQuery } from '@tanstack/react-query'
import { getSettlementCalendar, TransactionCardType } from '@/services/availableBalance.service'
import teamService from '@/services/team.service'
import { getProducts } from '@/services/menu.service'
import { getTpvs } from '@/services/tpv.service'
import { cn } from '@/lib/utils'
import type { Cambio } from '@/lib/cambioDeCifra'

/** Un importe del Resumen de ventas; sin él (server viejo) «—», nunca un $0 inventado. */
const dinero = (n: number | null | undefined) => (n == null ? '—' : Currency(n, false))

export default function Home() {
  const { t, i18n } = useTranslation('home')
  const location = useLocation()
  const { role, can } = useAccess()
  // hz:117e7d39:D5 (founder «a», 2-dic): «Ventas por hora laboral» es una fila más de «Rendimiento», sólo en restaurantes y para quien
  // ve Asistencia (las horas salen del checador). Sin eso no se pinta ni se pide.
  const { category } = useDashboardSector()
  const conVentasPorHora = category === 'FOOD_SERVICE' && can('analytics:read') && can('attendance:read')
  // Con «Centro de negocios» a la vista nadie ve la comparación: el reloj de «Rendimiento» no pide nada (hz:117e7d39:D9, Codex r3 #7).
  // hz:117e7d39:D6: el Inicio corta el día a las 4:00 a. m. (`conDiaDeNegocio`); «Liquidación de hoy» sigue con el día del banco.
  const dashboardData = useDashboardData({
    conDesglose: true,
    relojEnPausa: location.hash === '#business',
    conVentasPorHora,
    conDiaDeNegocio: true,
  })
  const { selectedRange, compareRange, setSelectedRange, setCompareRange, setCompareType, setComparisonLabel, setActiveFilter } =
    dashboardData
  const localeCode = getIntlLocale(i18n.language)
  const { venueTimezone } = useVenueDateTime()
  const { fullBasePath, venueId, venue } = useCurrentVenue()
  const { user } = useAuth()
  const welcomeKey = (role ?? venue?.role) === StaffRole.OWNER ? trialWelcomeKey(user?.id, venueId) : null
  const welcome = readTrialWelcome(welcomeKey)
  // Available Balance (incl. the "today settlement" widget) is a PRO feature (ADVANCED_REPORTS).
  // Gate the query + the widget so free venues don't fire a now-403 request or see a dead card.
  const { hasFeatureAccess } = useVenueTier()
  const hasAvailableBalance = hasFeatureAccess('ADVANCED_REPORTS')
  // El financiamiento es decisión del dueño: la tarjeta de HayCash se muestra a ADMIN+,
  // el mismo umbral que protege la sección de Integraciones donde también vive.
  const isAdmin = role != null && getRoleHierarchyLevel(role) >= ROLE_HIERARCHY[StaffRole.ADMIN]
  const navigate = useNavigate()

  const quickActions = useMemo(
    () => [
      { key: 'addItem', icon: Package, path: '/menumaker/products' },
      { key: 'viewPayments', icon: CreditCard, path: '/payments' },
      { key: 'inventory', icon: Boxes, path: '/inventory' },
      { key: 'reports', icon: BarChart3, path: '/reports/sales-summary' },
    ],
    [],
  )

  // Tab state sincronizado con URL hash (#overview / #business). Persistir en
  // hash hace que volver con el back del browser restaure el tab activo y que
  // recargar la página mantenga la pestaña — patrón documentado en
  // .claude/rules/ui-patterns.md ("URL Hash-Based Tabs").
  const getTabFromHash = (): 'overview' | 'business' => {
    const hash = location.hash.replace('#', '')
    return hash === 'business' ? 'business' : 'overview'
  }
  const [activeTab, setActiveTab] = useState<'overview' | 'business'>(getTabFromHash)

  useEffect(() => {
    const tabFromHash = getTabFromHash()
    if (tabFromHash !== activeTab) {
      setActiveTab(tabFromHash)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.hash])

  const handleTabChange = useCallback(
    (value: string) => {
      const tab = value === 'business' ? 'business' : 'overview'
      setActiveTab(tab)
      navigate(`${location.pathname}#${tab}`, { replace: true })
    },
    [navigate, location.pathname],
  )
  const [compareOptionId, setCompareOptionId] = useState<string>('day')

  const compareOptions = useMemo(
    () => buildCompareOptions(selectedRange, venueTimezone, localeCode, HORA_DE_CORTE),
    [selectedRange, venueTimezone, localeCode],
  )

  const formatCompareLabel = useCallback(
    (option: CompareOption) => {
      const weekdayLabel = (option as CompareOption & { weekdayLabel?: string }).weekdayLabel
      return t(`newHome.compareOptions.${option.labelKey}`, weekdayLabel ? { weekday: weekdayLabel } : {})
    },
    [t],
  )

  const applyComparison = useCallback(
    (option: CompareOption) => {
      setCompareOptionId(option.id)
      setCompareRange(option.range)
      setCompareType(option.compareType)
      setComparisonLabel(formatCompareLabel(option))
    },
    [setCompareRange, setCompareType, setComparisonLabel, formatCompareLabel],
  )

  const activeCompareOption = useMemo(
    () => compareOptions.find(opt => opt.id === compareOptionId) ?? compareOptions[0],
    [compareOptions, compareOptionId],
  )

  // hz:38821b26:D2 — con el Inicio abierto de un día a otro, «Hoy» seguía marcado pero las cifras eran las del día que ya había
  // terminado, hasta recargar. Cuando el reloj del Inicio avanza y el periodo elegido iba en curso y terminó, se pasa al que va en
  // curso junto con su comparación. Se ajusta al pintar (no en un efecto) para que ese paso no pida nada con el periodo viejo: ni
  // su última lectura ni una comparación a medias. Lo que ya había terminado cuando se eligió («Ayer») o un rango suelto no se mueve.
  // `visto` es la última vez que se supo qué hora era: el último paso del reloj o el momento en que el dueño eligió la fecha. El
  // selector calcula «Hoy» y «Ayer» con la hora de ese instante, y el reloj puede ir hasta 30 s atrás (o más, sin internet): con
  // sólo el reloj, «Ayer» elegido a las 00:00:08 se tomaba por «Hoy» y se movía (Codex r1 #2).
  const { ahora } = dashboardData
  const [visto, setVisto] = useState(ahora)
  if (visto < ahora) {
    setVisto(ahora)
    const alDia = periodoEnCurso(selectedRange, venueTimezone, visto, ahora, HORA_DE_CORTE)
    if (alDia) {
      // El periodo nuevo es del mismo tipo (día, semana…): la comparación elegida sigue existiendo, ahora contra él.
      const comparada = buildCompareOptions(alDia, venueTimezone, localeCode, HORA_DE_CORTE).find(opt => opt.id === compareOptionId)
      setSelectedRange(alDia)
      if (comparada) setCompareRange(comparada.range)
    }
  }

  // When the selected range kind changes, the previously chosen option may no
  // longer exist (e.g. switching from "Hoy" → "Este mes" makes 'weeks52' invalid).
  // Re-apply the first available option so compareRange/compareType stay in sync.
  useEffect(() => {
    if (!activeCompareOption) return
    if (activeCompareOption.id === compareOptionId) {
      // Refresh range labels even when the option id matches, in case selectedRange shifted
      setCompareRange(activeCompareOption.range)
      setCompareType(activeCompareOption.compareType)
      setComparisonLabel(formatCompareLabel(activeCompareOption))
      return
    }
    applyComparison(activeCompareOption)
  }, [activeCompareOption, compareOptionId, applyComparison, setCompareRange, setCompareType, setComparisonLabel, formatCompareLabel])

  const compareLabel = useMemo(
    () => (activeCompareOption ? formatCompareLabel(activeCompareOption) : ''),
    [activeCompareOption, formatCompareLabel],
  )

  // "Liquidación de hoy": neto que cae HOY en la cuenta bancaria del venue.
  // Usa el mismo endpoint que /available-balance (settlement-calendar) para
  // que ambos pantallas siempre coincidan. El backend agrupa por fecha de
  // liquidación (no por fecha de transacción), aplicando T+N por tipo de
  // tarjeta y cutoff time configurado por venue.
  //
  // Se filtra el byCardType excluyendo CASH porque el efectivo ya está en
  // mano del comerciante — la "liquidación" se refiere al depósito bancario.
  // Esto matchea el toggle "Tarjetas" del AvailableBalance.
  // Con el reloj del Inicio: abierta de un día a otro, «Liquidación de hoy» se quedaba con el día de ayer (hz:38821b26:D2). El día y
  // lo que se pide salen de ESE reloj y de nada más: con dos relojes, la tarjeta podía pedir un día y guardarlo como otro (Codex r2).
  const todayIso = useMemo(() => DateTime.fromMillis(ahora).setZone(venueTimezone).toISODate() ?? '', [venueTimezone, ahora])

  const todayRange = useMemo(() => {
    const dia = DateTime.fromISO(todayIso, { zone: venueTimezone })
    return {
      from: dia.startOf('day').toJSDate().toISOString(),
      to: dia.endOf('day').toJSDate().toISOString(),
    }
  }, [venueTimezone, todayIso])

  const settlementQuery = useQuery({
    queryKey: ['settlement-calendar', 'today', venueId, todayIso],
    queryFn: async () => {
      const res = await getSettlementCalendar(venueId!, { from: todayRange.from, to: todayRange.to })
      return res.data
    },
    // PRO y con permiso: sin `settlements:read` el servidor contesta 403 (lo midió el /full-testing del 26-sep).
    enabled: !!venueId && !!todayIso && hasAvailableBalance && can('settlements:read'),
    staleTime: 60_000,
    retry: reintentarSalvoSinPermiso,
  })
  const { data: settlementCalendar = [] } = settlementQuery

  // Conteos para "Centro de negocios" — sólo se hidratan cuando el tab está
  // activo, para no quemar requests si el usuario nunca lo abre.
  const businessEnabled = activeTab === 'business' && !!venueId

  const { data: teamCountData, isLoading: isTeamCountLoading } = useQuery({
    queryKey: ['home-business-team-count', venueId],
    queryFn: () => teamService.getTeamMembers(venueId!, 1, 1),
    enabled: businessEnabled,
    staleTime: 60_000,
  })
  const teamCount = teamCountData?.meta?.totalCount ?? 0

  const productsQuery = useQuery({
    queryKey: ['home-business-products-count', venueId],
    queryFn: () => getProducts(venueId!, { includeRecipe: false, includeModifiers: false }),
    enabled: businessEnabled,
    staleTime: 60_000,
  })
  const { data: productsData, isLoading: isProductsLoading } = productsQuery
  const productsCount = productsData?.length ?? 0

  const tpvsQuery = useQuery({
    queryKey: ['home-business-tpvs-count', venueId],
    queryFn: () => getTpvs(venueId!, { pageIndex: 0, pageSize: 1 }),
    enabled: businessEnabled,
    staleTime: 60_000,
  })
  const { data: tpvsData, isLoading: isTpvsLoading } = tpvsQuery
  const tpvCount = tpvsData?.meta?.total ?? tpvsData?.data?.length ?? 0

  const todaySettlement = useMemo(() => {
    if (!settlementCalendar.length) return 0
    return settlementCalendar.reduce((sum, entry) => {
      // Normaliza la fecha del entry a venue tz y compara con today.
      const dt = DateTime.fromISO(String(entry.settlementDate), { zone: 'utc' }).setZone(venueTimezone)
      const iso = dt.toISODate()
      if (iso !== todayIso) return sum
      // Excluye CASH, igual que AvailableBalance al filtrar por "tarjetas".
      const cardsTotal = entry.byCardType
        .filter(c => c.cardType !== TransactionCardType.CASH)
        .reduce((s, c) => s + Number(c.netAmount || 0), 0)
      return sum + cardsTotal
    }, 0)
  }, [settlementCalendar, todayIso, venueTimezone])

  // Square-style labels for the chart legend.
  //  - Día único (rango = un solo día): "Hoy" / "Ayer" o "ccc, d LLL yyyy"
  //  - Rango multi-día: "d LLL – d LLL yyyy" (omite año en el `from` si
  //    coincide con el `to` para evitar redundancia visual)
  //
  // Aplicado tanto al periodo seleccionado como al de comparación. Todo en
  // venue timezone, con el día de negocio de cada extremo (hz:117e7d39:D6: el 5 de 4:00 a 3:59 del 6 se lee «5 dic»).
  const formatRangeLabel = useCallback(
    (range: { from: Date; to: Date }, friendly?: string): string => {
      const from = fechaDelNegocio(range.from, venueTimezone, HORA_DE_CORTE).setLocale(localeCode)
      const to = fechaDelNegocio(range.to, venueTimezone, HORA_DE_CORTE).setLocale(localeCode)
      if (from.hasSame(to, 'day')) {
        return friendly ?? to.toFormat('ccc, d LLL yyyy')
      }
      if (friendly) return friendly
      const fromFmt = from.hasSame(to, 'year') ? from.toFormat('d LLL') : from.toFormat('d LLL yyyy')
      return `${fromFmt} - ${to.toFormat('d LLL yyyy')}`
    },
    [venueTimezone, localeCode],
  )

  // Friendly current-period label — Square uses these when the range matches
  // a known preset:
  //   - "Hoy" / "Ayer" para day kind
  //   - resto: el rango formateado completo (4 may - 7 may 2026)
  const currentPeriodLabel = useMemo(() => {
    const kind = detectRangeKind(selectedRange, venueTimezone, HORA_DE_CORTE)
    // Con el reloj del Inicio: «Ayer» elegido a propósito deja de decir «Ayer» cuando cambia el día (hz:38821b26:D2), a las 4:00.
    const now = fechaDelNegocio(new Date(visto), venueTimezone, HORA_DE_CORTE)
    const from = fechaDelNegocio(selectedRange.from, venueTimezone, HORA_DE_CORTE)

    if (kind === 'day') {
      if (from.hasSame(now, 'day')) return formatRangeLabel(selectedRange, t('newHome.performance.today'))
      if (from.hasSame(now.minus({ days: 1 }), 'day')) return formatRangeLabel(selectedRange, t('newHome.datePicker.yesterday'))
    }
    return formatRangeLabel(selectedRange)
  }, [selectedRange, venueTimezone, formatRangeLabel, t, visto])

  // hz:117e7d39:D9: si el periodo anterior se leyó «hasta la misma hora», la leyenda dice hasta cuándo:
  // «mar, 1 dic 2026 · hasta 12:00 p.m.».
  const { comparacionHasta } = dashboardData
  const compareDateLabel = useMemo(() => {
    if (!comparacionHasta) return formatRangeLabel(compareRange)
    return t('newHome.performance.compareUntil', {
      periodo: formatRangeLabel({ from: compareRange.from, to: comparacionHasta }),
      hora: DateTime.fromJSDate(comparacionHasta).setZone(venueTimezone).setLocale(localeCode).toLocaleString(DateTime.TIME_SIMPLE),
    })
  }, [compareRange, comparacionHasta, formatRangeLabel, t, venueTimezone, localeCode])
  const selectedDateLabel = useMemo(() => formatRangeLabel(selectedRange), [selectedRange, formatRangeLabel])

  // Asana 1221065540549451: brutas, descuentos y devoluciones son los del Resumen de ventas (brutas − descuentos − devoluciones =
  // netas). «% de mano de obra» se quitó: el servidor nunca mandó ese dato y siempre decía 0.00 %. Server viejo: «—», no $0.
  const { ventas, ventasChange, ventasCargando, sinComparacionDeVentas } = dashboardData
  // hz:117e7d39:D8 (Codex r2 #2): si el periodo anterior de las cifras básicas no está al día, el aviso dice «sólo el periodo
  // actual»: ninguna fila de la tarjeta compara, tampoco las del desglose de ventas.
  const sinComparacionDelInicio = !dashboardData.comparacionLista
  // Founder «A» (2-dic): mientras se vuelven a pedir los números, la flecha espera con un pulso gris y regresa con el dato nuevo.
  const esperandoVentas = dashboardData.comparacionCargando || dashboardData.comparacionDeVentasCargando
  // hz:117e7d39:D5: la fila «Ventas por hora laboral». La cuenta va a la vista («$12,400 cobrado ÷ 42.5 h · lun 4:00 a. m. – ahora»)
  // porque su día es de negocio (4:00 a. m.) y no el de las demás filas; sin cifra, «—» con su razón, nunca $0 ni una flecha inventada.
  const { ventasPorHora: vph } = dashboardData
  const filaPorHora = useMemo((): FilaDeRendimiento | null => {
    if (!conVentasPorHora) return null
    const irAAsistencia = () => navigate(`${fullBasePath}/asistencia`)
    const liga = (texto: string) => (
      <button type="button" onClick={irAAsistencia} className="cursor-pointer underline underline-offset-2 hover:text-foreground">
        {texto}
      </button>
    )
    const base = { label: t('newHome.performance.details.salesPerLaborHour'), testId: 'fila-ventas-por-hora', change: vph.cambio }
    const sinCifra = (nota: ReactNode): FilaDeRendimiento => ({ ...base, value: '—', nota, sinDato: true })
    if (vph.demasiadosDias) return sinCifra(t('newHome.performance.porHora.demasiadosDias'))
    if (vph.estado === 'cargando') return { ...base, value: '—', cargando: true, sinDato: true }
    if (vph.estado === 'caido')
      return sinCifra(
        <>
          {t('newHome.performance.porHora.noSePudo')}{' '}
          <button type="button" onClick={vph.reintentar} className="cursor-pointer underline underline-offset-2 hover:text-foreground">
            {t('newHome.performance.porHora.reintentar')}
          </button>
        </>,
      )
    if (vph.sinPermiso) return sinCifra(t('newHome.performance.porHora.sinPermiso'))
    if (vph.noEmpieza) return sinCifra(t('newHome.performance.porHora.noEmpieza'))
    if (vph.checadorApagado) return sinCifra(liga(t('newHome.performance.porHora.checadorApagado')))
    const a = vph.actual
    if (!a) return sinCifra(t('newHome.performance.porHora.noSePudo'))
    if (a.legacyUnavailable) return sinCifra(t('newHome.performance.porHora.cobrosIncompletos'))
    const porRevisar = a.porRevisar > 0 ? <> · {liga(t('newHome.performance.porHora.porRevisar', { count: a.porRevisar }))}</> : null
    if (a.ventasPorHora == null)
      return sinCifra(
        <>
          {t('newHome.performance.porHora.sinHoras')}
          {porRevisar}
        </>,
      )
    const cuando = (iso: string) =>
      DateTime.fromISO(iso).setZone(venueTimezone).setLocale(localeCode).toLocaleString({
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    // El fin es exclusivo (4:00 a. m.): se enseña su último minuto, 3:59 a. m.
    const hasta = a.enCurso ? t('newHome.performance.porHora.ahora') : cuando(DateTime.fromISO(a.fin).minus({ minutes: 1 }).toISO()!)
    // Si el periodo de comparación del Inicio no se pudo leer, el aviso dice «sólo el periodo actual»: esta fila tampoco compara
    // (Codex panel r1 #6). Mientras se vuelve a pedir, espera con las demás.
    // La cuenta explica la cifra: horas y minutos (al minuto, < 1 % de diferencia desde una hora); menos de una hora, con segundos
    // (Codex panel r1 #9 y r2 #5).
    const seg = Math.round(a.segundos)
    const minutos = Math.round(seg / 60)
    const tiempo =
      seg >= 3600
        ? `${Math.floor(minutos / 60)} h${minutos % 60 ? ` ${minutos % 60} min` : ''}`
        : a.segundos < 10
          ? `${Number(a.segundos.toPrecision(2))} s` // con decimales: 0.4 s no es «0 s» (Codex panel r3 #2)
          : [Math.floor(seg / 60) && `${Math.floor(seg / 60)} min`, seg % 60 && `${seg % 60} s`].filter(Boolean).join(' ')
    return {
      ...base,
      value: `${Currency(a.ventasPorHora, false)}/h`,
      sinDato: sinComparacionDelInicio,
      esperando: vph.esperando || dashboardData.comparacionCargando,
      nota: (
        <>
          {t('newHome.performance.porHora.cuenta', {
            cobrado: Currency(a.cobrado, false),
            tiempo,
            ventana: `${cuando(a.inicio)} – ${hasta}`,
          })}
          {porRevisar}
        </>
      ),
    }
  }, [
    conVentasPorHora,
    vph,
    navigate,
    fullBasePath,
    t,
    venueTimezone,
    localeCode,
    sinComparacionDelInicio,
    dashboardData.comparacionCargando,
  ])

  const detailRows = useMemo(
    (): FilaDeRendimiento[] => [
      {
        label: t('newHome.performance.details.grossSales'),
        value: dinero(ventas?.grossSales),
        change: ventasChange.grossSales,
        sinDato: sinComparacionDelInicio || ventasCargando || sinComparacionDeVentas || ventas?.grossSales == null,
        esperando: esperandoVentas,
        cargando: ventasCargando,
      },
      {
        label: t('newHome.performance.details.transactions'),
        value: dashboardData.totalTransactions.toString(),
        change: dashboardData.transactionsChangePercentage,
        sinDato: sinComparacionDelInicio,
        esperando: dashboardData.comparacionCargando,
      },
      {
        label: t('newHome.performance.details.refunds'),
        value: dinero(ventas?.refunds),
        change: ventasChange.refunds,
        sinDato: sinComparacionDelInicio || ventasCargando || sinComparacionDeVentas || ventas?.refunds == null,
        esperando: esperandoVentas,
        cargando: ventasCargando,
        neutral: true,
      },
      {
        label: t('newHome.performance.details.avgSale'),
        // Sin cobros hoy no hay promedio: «—» y sin insignia (Codex r2 #4: el «N/D» culpaba al periodo anterior).
        value: dashboardData.totalTransactions > 0 ? Currency(dashboardData.avgTicket, false) : '—',
        change: dashboardData.avgTicketChangePercentage,
        sinDato: sinComparacionDelInicio || dashboardData.totalTransactions === 0,
        esperando: dashboardData.comparacionCargando && dashboardData.totalTransactions > 0,
      },
      {
        label: t('newHome.performance.details.discounts'),
        value: dinero(ventas?.discounts),
        change: ventasChange.discounts,
        sinDato: sinComparacionDelInicio || ventasCargando || sinComparacionDeVentas || ventas?.discounts == null,
        esperando: esperandoVentas,
        cargando: ventasCargando,
        neutral: true,
      },
      {
        label: t('newHome.performance.details.tips'),
        value: Currency(Number(dashboardData.tipStats?.totalTips ?? 0), false),
        change: dashboardData.tipsChangePercentage,
        sinDato: sinComparacionDelInicio,
        esperando: dashboardData.comparacionCargando,
      },
      ...(filaPorHora ? [filaPorHora] : []),
    ],
    [dashboardData, ventas, ventasChange, ventasCargando, sinComparacionDeVentas, sinComparacionDelInicio, esperandoVentas, filaPorHora, t],
  )

  return (
    <TooltipProvider delayDuration={150}>
      <div className="min-h-screen bg-background px-3 pb-4 pt-2 md:px-6 md:pb-6 md:pt-2">
        {/* Sin el aviso naranja de «activa tus cobros»: la tarjeta de abajo ya lo dice, con los pasos. */}
        <KYCStatusBanner sinAvisoDeEnvio />

        {/* El banner del MCP es su propio caso: su botón abre una GUÍA interactiva
            dentro del dashboard, algo que un anuncio de plataforma todavía no sabe hacer
            (los suyos abren contenido o un enlace). Por eso convive en vez de migrar.
            Decisión del founder, 2026-08-27. */}
        {welcomeKey && welcome ? (
          <TrialChatWelcome key={welcomeKey} storageKey={welcomeKey} initial={welcome} />
        ) : (
          <McpAnnouncementBanner />
        )}
        <AnnouncementBanner />

        <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-5">
          <TabsList
            className="inline-flex h-auto w-auto items-center justify-start gap-6 rounded-none bg-transparent p-0 text-muted-foreground"
            data-tour="home-tabs"
          >
            <TabsTrigger
              value="overview"
              className="rounded-none border-b-2 border-transparent bg-transparent px-0 pb-2 pt-1 text-lg font-medium transition-colors hover:text-foreground data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              {t('newHome.tabs.overview')}
            </TabsTrigger>
            <TabsTrigger
              value="business"
              className="rounded-none border-b-2 border-transparent bg-transparent px-0 pb-2 pt-1 text-lg font-medium transition-colors hover:text-foreground data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-none"
            >
              {t('newHome.tabs.configuration')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-4">
            {/* Activar cobros va ARRIBA del checklist: sin esto el negocio no puede cobrar con
                tarjeta ni recibir su dinero, así que es lo primero que tiene que ver. No se
                descarta (§4.2); el checklist de abajo sí. */}
            <PaymentActivationCard />

            {/* Setup checklist a ancho completo — ocupa toda la viewport
                porque es un onboarding step prominente, no un widget lateral. */}
            <HomeSetupChecklist />

            {/* Fila 1: "Conecta tu IA" (col-9) + Liquidación de hoy (col-3).
                Al ser celdas hermanas de la misma grid se igualan en height
                automáticamente (align-items: stretch por default). Esto
                replica el patrón de Square: dos tarjetas chiquitas a la par.
                La tarjeta era el chatbot legacy — su burbuja está apagada desde
                junio de 2026 y el input mandaba una señal que nadie escuchaba;
                ahora abre la guía Claude / Codex (decisión del founder, 15-sep). */}
            <div className={welcome ? 'empty:hidden' : 'grid grid-cols-1 gap-4 xl:grid-cols-12'}>
              {!welcome && (
                <div className={hasAvailableBalance ? 'xl:col-span-9' : 'xl:col-span-12'}>
                  <McpConnectCard />
                </div>
              )}

              {/* Liquidación de hoy — celda hermana del chatbot. PRO (Available Balance):
                  oculta para venues sin acceso, para no dejar una card muerta ni disparar
                  el endpoint settlement-calendar (que ahora es 403 en free). */}
              {hasAvailableBalance && can('settlements:read') && (
                <Card
                  className="cursor-pointer rounded-2xl border-input transition-colors hover:bg-muted/30 xl:col-span-3"
                  onClick={() => navigate(`${fullBasePath}/available-balance`)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      navigate(`${fullBasePath}/available-balance`)
                    }
                  }}
                >
                  <CardContent className="space-y-2 p-5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm text-muted-foreground">{t('newHome.side.todaySettlement')}</p>
                      <TapTooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label={t('newHome.side.todaySettlementInfo')}
                            onClick={event => event.stopPropagation()}
                            className="flex h-5 w-5 cursor-help items-center justify-center rounded-full text-muted-foreground/60 hover:text-muted-foreground"
                          >
                            <Info className="h-3.5 w-3.5" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-[260px] text-center">
                          {t('newHome.side.todaySettlementTooltip')}
                        </TooltipContent>
                      </TapTooltip>
                    </div>
                    {/* Toda la tarjeta navega: «Reintentar» sólo reintenta. */}
                    <div onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                      <AvisoDeCarga query={settlementQuery} hayDatos={settlementQuery.data !== undefined} />
                    </div>
                    {settlementQuery.data === undefined ? (
                      !falloDeCarga(settlementQuery) && <Skeleton className="h-8 w-24" />
                    ) : (
                      <p className="text-2xl font-bold tracking-tight">{Currency(todaySettlement, false)}</p>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Fila 2: Performance (col-9) + Acciones rápidas (col-3).
                Performance es naturalmente alto; usamos `self-start` en
                Acciones para que no se estire artificialmente. */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <Card className="rounded-2xl border-input xl:col-span-9" data-tour="home-performance-section">
                <CardContent className="space-y-5 p-6">
                  <h2 className="text-2xl font-semibold tracking-tight">{t('newHome.performance.title')}</h2>

                  <div className="flex flex-wrap items-center gap-2">
                    <HomeDatePicker
                      range={selectedRange}
                      venueTimezone={venueTimezone}
                      locale={localeCode}
                      horaDeCorte={HORA_DE_CORTE}
                      onChange={range => {
                        setSelectedRange(range)
                        setVisto(Date.now()) // el selector calculó la fecha con la hora de este instante (hz:38821b26:D2)
                        setActiveFilter('custom')
                        // El periodo y su comparación cambian en el MISMO paso: con el periodo nuevo y la comparación vieja
                        // se pedía una lectura que nadie usaba (hz:117e7d39:D9).
                        const opciones = buildCompareOptions(range, venueTimezone, localeCode, HORA_DE_CORTE)
                        applyComparison(opciones.find(o => o.id === compareOptionId) ?? opciones[0])
                      }}
                    />

                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="outline"
                          className="h-9 cursor-pointer gap-2 rounded-full border-input px-4 text-sm font-normal"
                          data-tour="home-performance-compare"
                        >
                          <span className="text-muted-foreground">{t('newHome.filters.compare.label')}</span>
                          <span className="font-semibold">{compareLabel}</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="min-w-[280px] rounded-xl p-1">
                        {compareOptions.map(option => {
                          const isActive = option.id === compareOptionId
                          return (
                            <DropdownMenuItem
                              key={option.id}
                              onClick={() => applyComparison(option)}
                              className={`flex cursor-pointer items-center justify-between gap-6 rounded-lg px-3 py-2 ${
                                isActive ? 'bg-muted font-semibold' : ''
                              }`}
                            >
                              <span className={isActive ? 'font-semibold' : 'font-medium'}>{formatCompareLabel(option)}</span>
                              <span className="text-sm text-muted-foreground">{option.sublabel}</span>
                            </DropdownMenuItem>
                          )
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <LeyendaDelCorte />
                  </div>

                  {/* Sin la lectura no hay «$0»: al dueño le parecería que no vendió nada. Los filtros de arriba siguen. */}
                  <AvisoDeCarga query={dashboardData.basicQuery} hayDatos={dashboardData.basicData !== undefined} />
                  {dashboardData.basicData === undefined && !falloDeCarga(dashboardData.basicQuery) && <Skeleton className="h-64 w-full" />}
                  {dashboardData.basicData !== undefined && (
                    <>
                  {dashboardData.comparacionCaida && (
                    <SummaryQueryBoundary
                      isError
                      message={t('newHome.performance.compareFailed')}
                      retryLabel={t('common:retry')}
                      onRetry={() => void dashboardData.refetchCompareData()}
                    >
                      {null}
                    </SummaryQueryBoundary>
                  )}
                  {!dashboardData.comparacionCaida && <AvisoDeCarga query={dashboardData.compareQuery} hayDatos />}
                  {/* Dirección B: si el desglose de ventas no llegó (falla, server viejo o Resumen a medias), sólo él dice «—» y se
                      reintenta aparte; lo demás de la tarjeta ya está al día. */}
                  {!ventasCargando && !ventas && (
                    <SummaryQueryBoundary
                      isError
                      message={t('newHome.performance.ventasFailed')}
                      retryLabel={t('common:retry')}
                      onRetry={() => {
                        void dashboardData.ventasQuery.refetch()
                        if (dashboardData.comparacionDeVentasCaida) void dashboardData.compareVentasQuery.refetch()
                      }}
                    >
                      {null}
                    </SummaryQueryBoundary>
                  )}
                  {/* Codex r4 #2: falló sólo el periodo anterior del desglose (lo de hoy sí llegó): su propio aviso y reintento. */}
                  {ventas && dashboardData.comparacionDeVentasCaida && !dashboardData.comparacionCaida && (
                    <SummaryQueryBoundary
                      isError
                      message={t('newHome.performance.compareVentasFailed')}
                      retryLabel={t('common:retry')}
                      onRetry={() => void dashboardData.compareVentasQuery.refetch()}
                    >
                      {null}
                    </SummaryQueryBoundary>
                  )}
                  <AvisoCobrosQrIncompletos
                    incompleto={dashboardData.cobrosQrIncompletos}
                    onRetry={() => {
                      void dashboardData.refetchBasicData()
                      void dashboardData.refetchCompareData()
                    }}
                  />
                  <div className="grid gap-6 md:grid-cols-[220px_1fr]">
                    <div className="flex flex-col">
                      <p className="text-sm text-muted-foreground">{t('newHome.performance.netSales')}</p>
                      {/* Codex r2 #1 y r3 #1: sin el desglose del Resumen, «—»; nunca lo cobrado con la etiqueta de netas. */}
                      {ventasCargando ? (
                        <Skeleton aria-label={t('newHome.performance.ventasLoading')} className="mt-2 h-10 w-40" />
                      ) : (
                        <p className="mt-1 text-4xl font-bold tracking-tight">{dinero(ventas?.netSales)}</p>
                      )}
                      <div className="mt-3">
                        <TrendBadge
                          value={ventasChange.netSales}
                          sinDato={sinComparacionDelInicio || ventasCargando || sinComparacionDeVentas || ventas?.netSales == null}
                          esperando={esperandoVentas}
                          tooltipLabel={t('newHome.trend.noCompare')}
                          ndLabel={t('newHome.performance.ndLabel')}
                          nuevoLabel={t('comparison.new')}
                          sinCambioLabel={t('noChange')}
                        />
                      </div>
                      {/* Legend stacked vertically below the KPI — Square style */}
                      <div className="mt-auto space-y-2 pt-6 text-sm">
                        <div className="flex items-center gap-2">
                          <span className="h-3 w-3 rounded-sm bg-primary" />
                          <span>{currentPeriodLabel}</span>
                        </div>
                        {dashboardData.comparacionLista && (
                          <div className="flex items-center gap-2">
                            <span className="h-3 w-3 rounded-sm bg-primary/30" />
                            <span className="text-muted-foreground">{compareDateLabel}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <PerformanceChart
                        currentPayments={dashboardData.filteredPayments}
                        comparePayments={dashboardData.comparacionLista ? dashboardData.comparePayments : []}
                        currentByWeekday={dashboardData.performanceByWeekday}
                        compareByWeekday={dashboardData.comparacionLista ? dashboardData.comparePerformanceByWeekday : undefined}
                        venueTimezone={venueTimezone}
                        currentLabel={currentPeriodLabel}
                        compareLabel={compareDateLabel}
                        emptyLabel={t('newHome.performance.noData')}
                        ocultarComparacion={!dashboardData.comparacionLista}
                        esperando={dashboardData.comparacionCargando}
                      />
                    </div>
                  </div>

                  <div className="grid gap-x-12 gap-y-5 border-t border-border pt-6 md:grid-cols-2">
                    {detailRows.map(row => (
                      <div key={row.label} data-testid={row.testId} className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm text-muted-foreground">{row.label}</p>
                          {row.cargando ? (
                            <Skeleton aria-label={t('newHome.performance.ventasLoading')} className="mt-2 h-7 w-28" />
                          ) : (
                            <p className="mt-1 text-2xl font-bold tracking-tight">{row.value}</p>
                          )}
                          {row.nota && <div className="mt-1 text-xs text-muted-foreground">{row.nota}</div>}
                        </div>
                        <TrendBadge
                          value={row.change}
                          tooltipLabel={t('newHome.trend.noCompare')}
                          ndLabel={t('newHome.performance.ndLabel')}
                          nuevoLabel={t('comparison.new')}
                          sinCambioLabel={t('noChange')}
                          neutral={row.neutral}
                          sinDato={row.sinDato}
                          esperando={row.esperando}
                        />
                      </div>
                    ))}
                  </div>
                    </>
                  )}
                </CardContent>
              </Card>

              <div className="space-y-4 self-start xl:col-span-3">
                <Card className="rounded-2xl border-input">
                  <CardContent className="space-y-3 p-5">
                    <p className="text-sm text-muted-foreground">{t('newHome.side.quickActions')}</p>
                    <div className="space-y-1">
                      {quickActions.map(({ key, icon: Icon, path }) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => navigate(`${fullBasePath}${path}`)}
                          className="-mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left text-sm font-semibold transition-colors hover:bg-muted"
                        >
                          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-muted text-muted-foreground">
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="truncate">{t(`newHome.side.actions.${key}`)}</span>
                        </button>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* HayCash — socio comercial (adelanto de ventas). Mismo enlace que la
                    tarjeta de Integraciones; abre el alta del socio en pestaña nueva. */}
                {isAdmin && (
                  <Card className="rounded-2xl border-input" data-tour="home-haycash-card">
                    <CardContent className="space-y-3 p-5">
                      <div className="flex items-center gap-2">
                        <HandCoins className="h-4 w-4 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">{t('newHome.side.haycash.title')}</p>
                      </div>
                      <p className="text-sm">{t('newHome.side.haycash.description')}</p>
                      <Button className="w-full cursor-pointer" onClick={() => openPartner(HAYCASH_ONBOARDING_URL)}>
                        {t('newHome.side.haycash.cta')}
                        <ExternalLink className="h-4 w-4" />
                      </Button>
                    </CardContent>
                  </Card>
                )}

                <Card className="rounded-2xl border-input">
                  <CardContent className="space-y-2 p-5">
                    <p className="text-sm text-muted-foreground">{t('newHome.side.context')}</p>
                    <p className="text-sm text-muted-foreground">{t('newHome.side.contextDescription', { date: selectedDateLabel })}</p>
                  </CardContent>
                </Card>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="business" className="space-y-4" data-tour="home-business-center">
            <h2 className="text-2xl font-semibold tracking-tight">{t('newHome.businessCenter.title')}</h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Card className="min-h-56 rounded-2xl border-input bg-foreground text-background">
                <CardContent className="space-y-4 pt-6">
                  <Vault className="h-10 w-10" />
                  <Badge variant="secondary" className="rounded-full">
                    {t('newHome.businessCenter.pendingSteps')}
                  </Badge>
                  <div>
                    <p className="text-2xl font-semibold">{t('newHome.businessCenter.start')}</p>
                    <p className="mt-1 text-sm text-background/75">{t('newHome.businessCenter.nextStep')}</p>
                  </div>
                </CardContent>
              </Card>
              <BusinessCard
                icon={UserRound}
                title={t('newHome.businessCenter.profile')}
                subtitle={venue?.name ?? t('newHome.businessCenter.profileSub')}
                isLoading={!venue}
                onClick={() => navigate(`${fullBasePath}/settings/local/basic-info`)}
              />
              <BusinessCard
                icon={Users}
                title={t('newHome.businessCenter.staff')}
                subtitle={
                  teamCount <= 1 ? t('newHome.businessCenter.staffSub') : t('newHome.businessCenter.staffSubCount', { count: teamCount })
                }
                isLoading={isTeamCountLoading}
                onClick={() => navigate(`${fullBasePath}/team`)}
              />
              <BusinessCard
                icon={CreditCard}
                title={t('newHome.businessCenter.payments')}
                subtitle={dashboardData.basicData === undefined && falloDeCarga(dashboardData.basicQuery) ? '—' : t('newHome.businessCenter.paymentsSubCount', { count: dashboardData.totalTransactions })}
                isLoading={dashboardData.isBasicLoading}
                onClick={() => navigate(`${fullBasePath}/payments`)}
              />
              <BusinessCard
                icon={Boxes}
                title={t('newHome.businessCenter.items')}
                subtitle={productsData === undefined && falloDeCarga(productsQuery) ? '—' : t('newHome.businessCenter.itemsSubCount', { count: productsCount })}
                isLoading={isProductsLoading}
                onClick={() => navigate(`${fullBasePath}/menumaker/products`)}
              />
              <BusinessCard
                icon={Smartphone}
                title={t('newHome.businessCenter.devices')}
                subtitle={tpvsData === undefined && falloDeCarga(tpvsQuery) ? '—' : t('newHome.businessCenter.devicesSubCount', { count: tpvCount })}
                isLoading={isTpvsLoading}
                onClick={() => navigate(`${fullBasePath}/devices`)}
              />
              <Card className="min-h-56 rounded-2xl border-input">
                <CardContent className="pt-6">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                    <Plus className="h-6 w-6 text-muted-foreground" />
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </TooltipProvider>
  )
}

/** Una fila de «Rendimiento» del Inicio. `nota`: la línea de abajo (la cuenta de «Ventas por hora laboral» o su razón sin cifra). */
interface FilaDeRendimiento {
  label: string
  value: string
  change: Cambio
  sinDato?: boolean
  esperando?: boolean
  cargando?: boolean
  neutral?: boolean
  nota?: ReactNode
  testId?: string
}

function TrendBadge({
  value,
  tooltipLabel,
  ndLabel,
  nuevoLabel,
  sinCambioLabel,
  neutral = false,
  sinDato = false,
  esperando = false,
}: {
  /** hz:117e7d39:D8: de `cambioDeCifra`: `'nuevo'` si antes era 0, `null` si llegó sin ese dato. */
  value: Cambio
  tooltipLabel: string
  ndLabel: string
  nuevoLabel: string
  /** Lo mismo que antes: «Sin cambios», igual que las tarjetas de «Gráficas (Home)» (Codex r3 #5 de D8). */
  sinCambioLabel: string
  /** Más descuentos o más devoluciones no es «bueno» ni «malo»: sin verde ni rojo. */
  neutral?: boolean
  /** Sin el dato de hoy, o sin el periodo anterior leído (cargando, caído o reintentando), no hay insignia. */
  sinDato?: boolean
  /** Se vuelven a pedir los números: pulso gris en lugar de la flecha (founder «A», hz:117e7d39:D8). */
  esperando?: boolean
}) {
  if (esperando) return <Skeleton data-testid="flecha-esperando" className="h-6 w-14 shrink-0 rounded-full" />
  if (sinDato) return null
  if (value === null) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex shrink-0 cursor-help items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
            <TriangleAlert className="h-3 w-3" />
            {ndLabel}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[220px] text-center">
          {tooltipLabel}
        </TooltipContent>
      </Tooltip>
    )
  }

  const sube = value === 'nuevo' || value > 0
  const colorClass =
    neutral || value === 0 ? 'text-muted-foreground' : sube ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'

  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
      <span className={colorClass}>
        {value === 'nuevo' ? nuevoLabel : value === 0 ? sinCambioLabel : value > 0 ? `+${value}%` : `${value}%`}
      </span>
    </span>
  )
}

function BusinessCard({
  icon: Icon,
  title,
  subtitle,
  onClick,
  isLoading,
}: {
  icon: ComponentType<{ className?: string }>
  title: string
  subtitle: string
  onClick?: () => void
  isLoading?: boolean
}) {
  const interactive = typeof onClick === 'function'
  return (
    <Card
      className={cn('min-h-56 rounded-2xl border-input transition-colors', interactive && 'cursor-pointer hover:bg-muted/30')}
      onClick={onClick}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onClick?.()
              }
            }
          : undefined
      }
    >
      <CardContent className="space-y-3 pt-6">
        <Icon className="h-10 w-10 text-foreground" />
        <div>
          <p className="text-2xl font-semibold">{title}</p>
          {isLoading ? <Skeleton className="mt-1 h-4 w-24" /> : <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </CardContent>
    </Card>
  )
}
