/**
 * Reporte «Asistencia a clases» (hz:99e19f75:D4): arriba, las cifras del periodo; abajo, cada clase que ya empezó con cuántas personas
 * estaban inscritas, cuántas llegaron, cuántas no se presentaron y a cuántas nadie les marcó nada. «Inscrito» no es «llegó».
 */
import { useLayoutEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { DateRangePicker } from '@/components/date-range-picker'
import { InfoTip } from '@/components/InfoTip'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { GlassCard } from '@/components/ui/glass-card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/AuthContext'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useReportesAvanzados } from '@/hooks/use-reportes-avanzados'
import { useToast } from '@/hooks/use-toast'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { esSinPermiso, leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import { cn } from '@/lib/utils'
import {
  classAttendanceKeys,
  fetchAllClassAttendance,
  fetchClassAttendance,
  type ClassAttendanceFilters,
  type ClassAttendanceReport,
  type ClassAttendanceRow,
} from '@/services/reports/classAttendance.service'
import { getLast7Days, useVenueDateTime } from '@/utils/datetime'
import { exportToExcel, generateFilename } from '@/utils/export'

const PAGE_SIZE = 50
// El tope del servidor.
const DIAS_MAXIMOS = 366
// En el teléfono cada celda es un renglón con su encabezado delante.
const CELDA = 'px-4 py-3 text-sm max-md:flex max-md:justify-between max-md:gap-3 max-md:py-1'
const ETIQUETA = 'max-md:before:shrink-0 max-md:before:text-muted-foreground max-md:before:content-[attr(data-label)]'

type Opcion = { id: string; name: string }

/** La llave sin su página: la misma sucursal, fechas y filtros. */
const sinPagina = (llave: readonly unknown[]) => JSON.stringify(llave, (campo, valor) => (campo === 'page' ? undefined : valor))

type PropsDeAsistencia = { venueId: string | null | undefined } & ReturnType<typeof useReportesAvanzados>

export default function ClassAttendance() {
  const { venueId } = useCurrentVenue()
  const { abierto, alFallar, listo } = useReportesAvanzados('RESERVATIONS')
  return (
    <FeatureGate feature="RESERVATIONS" cerrado={!abierto}>
      {/* La llave: al cambiar de sucursal no se arrastran su periodo, sus filtros ni su página. */}
      <Asistencia key={venueId} venueId={venueId} abierto={abierto} listo={listo} alFallar={alFallar} />
    </FeatureGate>
  )
}

function Asistencia({ venueId, abierto, listo, alFallar }: PropsDeAsistencia) {
  const { t, i18n } = useTranslation('reports')
  const { activeVenue } = useAuth()
  const { can } = useAccess()
  const { toast } = useToast()
  const { formatDateTime } = useVenueDateTime()

  const [dateRange, setDateRange] = useState(() => getLast7Days(activeVenue?.timezone || 'America/Mexico_City', HORA_DE_CORTE))
  const [clase, setClase] = useState<Opcion | null>(null)
  const [instructor, setInstructor] = useState<Opcion | null>(null)
  const [pagina, setPagina] = useState(1)
  const [exportando, setExportando] = useState(false)

  const demasiadoLargo = Math.round((dateRange.to.getTime() - dateRange.from.getTime()) / 86_400_000) > DIAS_MAXIMOS
  const filtros = useMemo<Omit<ClassAttendanceFilters, 'page'>>(
    () => ({
      from: dateRange.from.toISOString(),
      to: dateRange.to.toISOString(),
      ...(clase ? { productId: clase.id } : {}),
      ...(instructor ? { staffId: instructor.id } : {}),
    }),
    [dateRange.from, dateRange.to, clase, instructor],
  )
  const pedido = { ...filtros, page: pagina, pageSize: PAGE_SIZE }
  const queryKey = classAttendanceKeys.report(venueId ?? '', pedido)
  const query = useQuery({
    queryKey,
    // 30 s en total, reintentos incluidos.
    queryFn: leerConPlazoTotal(config => fetchClassAttendance(venueId!, pedido, config)),
    enabled: !!venueId && can('reports:read') && abierto && listo && !demasiadoLargo,
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
    // No es `keepPreviousData`: con otro filtro serían cifras de otra pregunta.
    placeholderData: (previo: ClassAttendanceReport | undefined, anterior) =>
      anterior && sinPagina(anterior.queryKey) === sinPagina(queryKey) ? previo : undefined,
  })
  useLayoutEffect(() => alFallar(query.error), [query.error, alFallar])
  const prohibido = esSinPermiso(query.error)
  // Sin red, la página anterior no es la respuesta de la que se pidió.
  const data = prohibido || demasiadoLargo || (query.isPaused && query.isPlaceholderData) ? undefined : query.data
  const cargando = data === undefined && !demasiadoLargo && !falloDeCarga(query)
  const sinClases = data?.conClases === false

  // Las de la última respuesta: mientras llega la siguiente, los selectores no se van ni pierden opciones.
  const [opciones, setOpciones] = useState<{ de?: ClassAttendanceReport; clases: Opcion[]; instructores: Opcion[] }>({
    clases: [],
    instructores: [],
  })
  if (data && opciones.de !== data) setOpciones({ de: data, clases: data.clases, instructores: data.instructores })

  const elegir = (poner: (o: Opcion | null) => void) => (o: Opcion | null) => {
    poner(o)
    setPagina(1)
  }

  const exportar = async () => {
    setExportando(true)
    try {
      const rows = await fetchAllClassAttendance(venueId!, filtros)
      const col = (c: string) => t(`classAttendance.columns.${c}`)
      await exportToExcel(
        rows.map(r => ({
          [col('when')]: formatDateTime(r.empieza),
          [col('class')]: r.clase,
          [col('instructor')]: r.instructor ?? '',
          [col('status')]: r.cancelada ? t('classAttendance.cancelled') : '',
          [col('capacity')]: r.cupo,
          [col('enrolled')]: r.inscritos,
          [col('arrived')]: r.llegaron,
          [col('noShow')]: r.noLlegaron,
          [col('noShowAuto')]: r.noLlegaronPorSistema,
          [col('unmarked')]: r.sinMarcar,
        })),
        generateFilename(t('classAttendance.fileName'), activeVenue?.name),
        t('classAttendance.title'),
      )
    } catch {
      toast({ title: t('classAttendance.exportFailed'), variant: 'destructive' })
    } finally {
      setExportando(false)
    }
  }

  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitleWithInfo title={t('classAttendance.title')} className="text-2xl font-bold" tooltip={t('classAttendance.info')} />
        {!prohibido && !sinClases && (
          <Button variant="outline" onClick={exportar} disabled={!data || data.pagination.total === 0 || query.isFetching || exportando}>
            {exportando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {t('classAttendance.export')}
          </Button>
        )}
      </div>

      {!sinClases && (
        <div className="flex flex-wrap items-center gap-3">
          <DateRangePicker
            initialDateFrom={dateRange.from}
            initialDateTo={dateRange.to}
            onUpdate={({ range }) => {
              if (!range.from || !range.to) return
              setDateRange({ from: range.from, to: range.to })
              setPagina(1)
            }}
            align="start"
            locale={i18n.language}
            showCompare={false}
            horaDeCorte={HORA_DE_CORTE}
          />
          <LeyendaDelCorte />
          {!prohibido && (
            <>
              <Filtro nombre="class" elegida={clase} opciones={opciones.clases} onElegir={elegir(setClase)} />
              <Filtro nombre="instructor" elegida={instructor} opciones={opciones.instructores} onElegir={elegir(setInstructor)} />
            </>
          )}
        </div>
      )}

      {abierto && (
        <AvisoDeCarga
          query={query}
          hayDatos={data !== undefined}
          volverAlInicio={pagina > 1 && data === undefined ? () => setPagina(1) : undefined}
        />
      )}

      {demasiadoLargo && <Vacio>{t('classAttendance.empty.rangeTooLong')}</Vacio>}

      {cargando && (
        <div className="space-y-6">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      )}

      {sinClases && (
        <Vacio>
          <h2 className="mb-2 text-lg font-semibold text-foreground">{t('classAttendance.empty.noClassesTitle')}</h2>
          <p className="mx-auto max-w-prose">{t('classAttendance.empty.noClassesText')}</p>
        </Vacio>
      )}

      {data && !sinClases && (
        <div className={cn('space-y-6 transition-opacity', query.isPlaceholderData && 'opacity-60')} aria-busy={query.isPlaceholderData}>
          <Cifras resumen={data.resumen} />
          {data.pagination.total === 0 ? (
            <Vacio>{t(`classAttendance.empty.${clase || instructor ? 'filtered' : 'period'}`)}</Vacio>
          ) : (
            <GlassCard className="overflow-hidden">
              <Tabla rows={data.rows} />
              <div className="flex items-center justify-between gap-3 border-t border-border/50 px-4 py-3">
                <p className="text-xs text-muted-foreground">
                  {t('classAttendance.pageInfo', { ...data.pagination, count: data.pagination.total })}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={data.pagination.page <= 1 || query.isFetching}
                    onClick={() => setPagina(pagina - 1)}
                    aria-label={t('classAttendance.prev')}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={data.pagination.page >= data.pagination.totalPages || query.isFetching}
                    onClick={() => setPagina(pagina + 1)}
                    aria-label={t('classAttendance.next')}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </GlassCard>
          )}
        </div>
      )}
    </div>
  )
}

function Filtro({
  nombre,
  elegida,
  opciones,
  onElegir,
}: {
  nombre: 'class' | 'instructor'
  elegida: Opcion | null
  opciones: Opcion[]
  onElegir: (o: Opcion | null) => void
}) {
  const { t } = useTranslation('reports')
  // La elegida sigue ahí aunque el nuevo periodo no la traiga.
  const todas = elegida && !opciones.some(o => o.id === elegida.id) ? [...opciones, elegida] : opciones
  if (!elegida && todas.length < 2) return null
  return (
    <Select name={nombre} value={elegida?.id ?? 'all'} onValueChange={id => onElegir(todas.find(o => o.id === id) ?? null)}>
      <SelectTrigger className="w-full sm:w-52" aria-label={t(`classAttendance.columns.${nombre}`)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{t(`classAttendance.filters.${nombre}`)}</SelectItem>
        {todas.map(o => (
          <SelectItem key={o.id} value={o.id}>
            {o.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function Vacio({ children }: { children: React.ReactNode }) {
  return (
    <GlassCard className="p-12 text-center text-muted-foreground">
      <CalendarCheck className="w-12 h-12 mx-auto text-muted-foreground/50 mb-4" />
      {children}
    </GlassCard>
  )
}

function Cifras({ resumen: r }: { resumen: ClassAttendanceReport['resumen'] }) {
  const { t } = useTranslation('reports')
  const de = (parte: number, total: number, clave: string) =>
    total > 0 ? t(`classAttendance.cards.${clave}`, { pct: Math.round((parte / total) * 100), total }) : null
  const enAutomatico = (n: number) => t('classAttendance.cards.noShowAuto', { n })
  const cifras = [
    { id: 'classes', valor: r.clases, nota: r.canceladas > 0 && t('classAttendance.cards.cancelled', { count: r.canceladas }) },
    { id: 'enrolled', valor: r.inscritos, nota: de(r.inscritos, r.cupo, 'ofCapacity') },
    { id: 'arrived', valor: r.llegaron, nota: de(r.llegaron, r.inscritos, 'ofEnrolled') },
    {
      id: 'noShow',
      valor: r.noLlegaron,
      // Las que puso el sistema se dicen a la vista: si nadie marca llegadas, son todas, y no son faltas comprobadas.
      nota: r.noLlegaronPorSistema > 0 ? enAutomatico(r.noLlegaronPorSistema) : de(r.noLlegaron, r.inscritos, 'ofEnrolled'),
      info: r.noLlegaronPorSistema > 0 && t('classAttendance.cards.noShowAutoInfo'),
    },
    { id: 'unmarked', valor: r.sinMarcar, info: t('classAttendance.cards.unmarkedInfo') },
  ]
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5 lg:gap-4">
      {cifras.map(c => (
        <GlassCard key={c.id} className="p-4">
          <div className="flex items-center gap-1.5">
            <p className="text-xs text-muted-foreground">{t(`classAttendance.${c.id === 'classes' ? 'cards' : 'columns'}.${c.id}`)}</p>
            {c.info && <InfoTip text={c.info} iconClassName="h-3.5 w-3.5" />}
          </div>
          <p className="text-2xl font-bold tracking-tight">{c.valor}</p>
          {c.nota && <p className="text-xs text-muted-foreground">{c.nota}</p>}
        </GlassCard>
      ))}
    </div>
  )
}

function Tabla({ rows }: { rows: ClassAttendanceRow[] }) {
  const { t } = useTranslation('reports')
  const { formatDateTime } = useVenueDateTime()
  const numeros = [
    ['enrolled', 'inscritos'],
    ['arrived', 'llegaron'],
    ['noShow', 'noLlegaron'],
    ['unmarked', 'sinMarcar'],
  ] as const
  const col = (c: string) => t(`classAttendance.columns.${c}`)
  return (
    <div className="overflow-x-auto">
      <table className="w-full max-md:block">
        <thead className="max-md:sr-only">
          <tr className="border-b border-border/50 bg-muted/30 text-xs font-medium text-muted-foreground">
            {['when', 'class', 'instructor'].map(c => (
              <th key={c} className="px-4 py-3 text-left">
                {col(c)}
              </th>
            ))}
            {numeros.map(([c]) => (
              <th key={c} className="px-4 py-3 text-right">
                {col(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-md:block">
          {rows.map(r => (
            <tr key={r.id} className="border-b border-border/30 transition-colors hover:bg-muted/20 max-md:block max-md:py-2">
              <td className={cn(CELDA, ETIQUETA, 'md:whitespace-nowrap')} data-label={col('when')}>
                {formatDateTime(r.empieza)}
              </td>
              <td className={cn(CELDA, ETIQUETA)} data-label={col('class')}>
                <span className="flex flex-wrap items-center gap-2 font-medium max-md:justify-end">
                  <span className="wrap-anywhere">{r.clase}</span>
                  {r.cancelada && <Badge variant="outline">{t('classAttendance.cancelled')}</Badge>}
                </span>
              </td>
              <td className={cn(CELDA, ETIQUETA)} data-label={col('instructor')}>
                {r.instructor ?? <span className="text-muted-foreground">{t('classAttendance.noInstructor')}</span>}
              </td>
              {numeros.map(([c, campo]) => (
                <td key={c} className={cn(CELDA, ETIQUETA, 'tabular-nums md:text-right')} data-label={col(c)}>
                  <span className={cn(c === 'arrived' && 'font-semibold', r[campo] === 0 && 'text-muted-foreground')}>
                    {r[campo]}
                    {c === 'enrolled' && <span className="font-normal text-muted-foreground"> / {r.cupo}</span>}
                    {c === 'noShow' && r.noLlegaronPorSistema > 0 && (
                      <span className="block text-xs text-muted-foreground max-md:inline">
                        {' '}
                        {t('classAttendance.cards.noShowAuto', { n: r.noLlegaronPorSistema })}
                      </span>
                    )}
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
