import api from '@/api'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { DateRangePicker } from '@/components/date-range-picker'
import { BadReviewSettingsDialog } from '@/components/Review/BadReviewSettingsCard'
import { ReviewCard } from '@/components/Review/ReviewCard'
import { ReviewFilters, ReviewFiltersState } from '@/components/Review/ReviewFilters'
import { ReviewResponseDialog } from '@/components/Review/ReviewResponseDialog'
import { PromedioPorPregunta, ReviewStats } from '@/components/Review/ReviewStats'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/context/AuthContext'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { useDebounce } from '@/hooks/useDebounce'
import { fetchReviews, type ReviewSort, type ReviewsPage, type ReviewsQuery } from '@/services/reviews.service'
import { StaffRole, Review } from '@/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Settings } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getIntlLocale } from '@/utils/i18n-locale'
import { cn } from '@/lib/utils'
import { zonaValida } from '@/utils/datetime'
import { DateTime } from 'luxon'

/** De qué reseñas habla una petición: ni la página ni el orden cambian cuáles son ni sus números. */
const deCuales = ([, , query]: readonly unknown[]) => JSON.stringify({ ...(query as ReviewsQuery), page: 0, sort: '' })

export default function ReviewSummary() {
  const { venueId } = useCurrentVenue()
  // La llave: al cambiar de sucursal no se arrastran su rango (los días son de su zona), sus filtros ni sus reseñas.
  return <Resenas key={venueId} venueId={venueId} />
}

function Resenas({ venueId }: { venueId: string | null }) {
  const { toast } = useToast()
  const { t, i18n } = useTranslation('reviews')
  const { t: tCommon } = useTranslation('common')
  const { user, activeVenue } = useAuth()
  const queryClient = useQueryClient()
  const isSuperAdmin = user?.role === StaffRole.SUPERADMIN

  // Initialize with a default date range (last 365 days)
  // Días enteros del negocio (los mismos que pinta el selector): hasta «ahora» dejaba fuera lo que llegara esa misma noche.
  const getDefaultRange = () => {
    const ahora = DateTime.now().setZone(zonaValida(activeVenue?.timezone))
    return { from: ahora.minus({ years: 1 }).startOf('day').toJSDate(), to: ahora.endOf('day').toJSDate() }
  }

  const [selectedRange, setSelectedRange] = useState<{ from: Date; to: Date }>(getDefaultRange())
  const [sortBy, setSortBy] = useState<ReviewSort>('newest')
  const [currentPage, setCurrentPage] = useState(1)
  const [selectedReview, setSelectedReview] = useState<Review | null>(null)
  const [responseDialogOpen, setResponseDialogOpen] = useState(false)

  const [filters, setFilters] = useState<ReviewFiltersState>({
    sources: [],
    ratings: [],
    sentiment: null,
    responseStatus: 'all',
    searchQuery: '',
  })
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [reviewToDelete, setReviewToDelete] = useState<Review | null>(null)

  // Delete mutation
  const deleteReviewMutation = useMutation({
    mutationFn: async (reviewId: string) => {
      await api.delete(`/api/v1/dashboard/venues/${venueId}/reviews/${reviewId}`)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reviews', venueId] })
      toast({ title: tCommon('superadmin.delete.success') })
      setDeleteDialogOpen(false)
      setReviewToDelete(null)
    },
    onError: () => {
      toast({ title: tCommon('superadmin.delete.error'), variant: 'destructive' })
    },
  })

  const handleDeleteClick = (review: Review) => {
    setReviewToDelete(review)
    setDeleteDialogOpen(true)
  }

  const handleConfirmDelete = () => {
    if (reviewToDelete) {
      deleteReviewMutation.mutate(reviewToDelete.id)
    }
  }

  const texto = filters.searchQuery.trim()
  const search = useDebounce(texto, 300)
  // `sources` y `responseStatus` están apagados en ReviewFilters: al prenderlos, el SERVIDOR también tiene que filtrarlos.
  const query: ReviewsQuery = {
    fromDate: selectedRange.from.toISOString(),
    toDate: selectedRange.to.toISOString(),
    page: currentPage,
    // Copia ordenada: elegir 4 y 5 o 5 y 4 es la misma pregunta.
    ratings: [...filters.ratings].sort(),
    sentiment: filters.sentiment,
    search,
    sort: sortBy,
  }
  const queryKey = ['reviews', venueId, query] as const
  const reviewsQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchReviews(venueId!, query, signal),
    enabled: !!venueId,
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
    // Con otro rango o filtro, lo anterior son cifras de otra pregunta: se dice «Cargando».
    placeholderData: (previa: ReviewsPage | undefined, anterior) =>
      anterior && deCuales(anterior.queryKey) === deCuales(queryKey) ? previa : undefined,
  })
  const fallo = falloDeCarga(reviewsQuery)
  // Como en Historial de cocina: un cero guardado no se da por bueno mientras se vuelve a pedir, y lo escrito ya es otra pregunta
  // aunque tarde 300 ms en salir. Sin red, la página anterior no es la respuesta de la que se pidió.
  const ceroEnDuda = reviewsQuery.data?.pagination.total === 0 && reviewsQuery.isFetching
  const enDuda = texto !== search || ceroEnDuda || (reviewsQuery.isPlaceholderData && reviewsQuery.isPaused)
  const pagina = enDuda ? undefined : reviewsQuery.data
  const cargando = !pagina && !fallo
  const raiz = useRef<HTMLDivElement>(null)
  const totalPages = pagina?.pagination.totalPages ?? 1
  // Si ya no hay tantas páginas (se borró la única reseña de la última), la última que sí existe.
  if (pagina && !reviewsQuery.isPlaceholderData && !reviewsQuery.isFetching && currentPage > totalPages) setCurrentPage(totalPages)

  // Reset to page 1 when filters change
  const handleFiltersChange = (newFilters: ReviewFiltersState) => {
    setFilters(newFilters)
    setCurrentPage(1)
  }

  const handleSortChange = (value: ReviewSort) => {
    setSortBy(value)
    setCurrentPage(1)
  }

  const handleRespond = (review: Review) => {
    // TODO: Habilitar cuando tengamos verificado el negocio de Google Business.
    // Por ahora el botón en ReviewCard está deshabilitado.
    setSelectedReview(review)
    setResponseDialogOpen(true)
  }

  return (
    // Mientras carga conserva el alto que tenía: si se encoge, la barra de desplazamiento se va y los filtros brincan.
    <div ref={raiz} className="p-6 space-y-6" style={{ minHeight: cargando ? raiz.current?.offsetHeight : undefined }}>
      {/* Header */}
      <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-3">
        <PageTitleWithInfo title={t('title')} className="text-xl font-bold text-foreground" tooltip={t('info.page')} />
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => setSettingsDialogOpen(true)} className="gap-2">
            <Settings className="h-4 w-4" />
            {t('settings.button')}
          </Button>
          <DateRangePicker
            showCompare={false}
            onUpdate={({ range }) => {
              if (range.from && range.to) {
                setSelectedRange(range)
                setCurrentPage(1)
              }
            }}
            initialDateFrom={selectedRange.from}
            initialDateTo={selectedRange.to}
            align="end"
            locale={getIntlLocale(i18n.language)}
          />
        </div>
      </div>

      <AvisoDeCarga
        query={reviewsQuery}
        hayDatos={!!pagina}
        volverAlInicio={currentPage > 1 && !pagina ? () => setCurrentPage(1) : undefined}
      />

      {/* Stats */}
      {pagina && <ReviewStats total={pagina.pagination.total} stats={pagina.stats} />}
      {!!pagina?.stats.questions?.length && <PromedioPorPregunta questions={pagina.stats.questions} />}
      {/* Del alto de las tarjetas, para que los filtros de abajo no brinquen bajo el cursor. */}
      {cargando && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(n => (
            <Skeleton key={n} className="h-[138px] rounded-xl" />
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Filters Sidebar */}
        <div className="lg:col-span-1">
          <ReviewFilters
            filters={filters}
            onFiltersChange={handleFiltersChange}
            totalCount={pagina?.stats.totalInRange}
            filteredCount={pagina?.pagination.total}
          />
        </div>

        {/* Reviews List */}
        <div className="lg:col-span-3 space-y-4">
          {/* Sort Controls */}
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">{pagina && t('averageDescription', { count: pagina.pagination.total })}</p>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{t('sorting.label')}</span>
              <Select value={sortBy} onValueChange={handleSortChange}>
                <SelectTrigger className="w-[200px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">{t('sorting.newest')}</SelectItem>
                  <SelectItem value="oldest">{t('sorting.oldest')}</SelectItem>
                  <SelectItem value="highestRated">{t('sorting.highestRated')}</SelectItem>
                  <SelectItem value="lowestRated">{t('sorting.lowestRated')}</SelectItem>
                  <SelectItem value="unresponded">{t('sorting.unresponded')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Reviews Grid */}
          {!pagina ? (
            cargando && (
              <div className="flex items-center justify-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                <span className="ml-2 text-foreground">{t('loading')}</span>
              </div>
            )
          ) : pagina.pagination.total === 0 ? (
            <div className="text-center py-12 px-4 bg-muted/30 rounded-lg border border-dashed">
              <p className="text-lg font-semibold text-muted-foreground">
                {pagina.stats.totalInRange === 0 ? t('emptyState.title') : t('emptyState.noResults')}
              </p>
              <p className="text-sm text-muted-foreground mt-2">
                {pagina.stats.totalInRange === 0 ? t('emptyState.description') : t('emptyState.adjustFilters')}
              </p>
            </div>
          ) : (
            <div
              className={cn('space-y-4 transition-opacity', reviewsQuery.isPlaceholderData && 'opacity-60')}
              aria-busy={reviewsQuery.isPlaceholderData}
            >
              {pagina.reviews.map(review => (
                <ReviewCard
                  key={review.id}
                  review={review}
                  onRespond={handleRespond}
                  onDelete={handleDeleteClick}
                  isSuperAdmin={isSuperAdmin}
                />
              ))}
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-4">
              <p className="text-sm text-muted-foreground">{t('pagination.pageOf', { current: currentPage, total: totalPages })}</p>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}>
                  <ArrowLeft className="h-4 w-4 mr-1" />
                  {t('pagination.previous')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                >
                  {t('pagination.next')}
                  <ArrowRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Response Dialog */}
      <ReviewResponseDialog review={selectedReview} open={responseDialogOpen} onOpenChange={setResponseDialogOpen} />

      {/* Bad Review Settings Dialog */}
      <BadReviewSettingsDialog open={settingsDialogOpen} onOpenChange={setSettingsDialogOpen} />

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tCommon('superadmin.delete.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {tCommon('superadmin.delete.description', {
                item: reviewToDelete?.customerName || t('card.anonymousCustomer'),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteReviewMutation.isPending}
            >
              {deleteReviewMutation.isPending ? tCommon('deleting') : tCommon('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
