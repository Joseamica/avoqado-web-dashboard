/**
 * «Reseñas» (hz:6297cec3:D3): `GET /api/v1/dashboard/venues/:venueId/reviews` con `page`. La lista llega por páginas y los números ya
 * contados sobre todo el rango; calificación, sentimiento, texto y orden los resuelve el SERVIDOR.
 */
import api from '@/api'
import { getSentimentFromRating } from '@/components/Review/SentimentBadge'
import { includesNormalized } from '@/lib/utils'
import type { Review } from '@/types'

export type ReviewSort = 'newest' | 'oldest' | 'highestRated' | 'lowestRated' | 'unresponded'

export interface ReviewsQuery {
  /** El primer y el último instante del rango, en días completos del negocio (como los da `DateRangePicker`). */
  fromDate: string
  toDate: string
  page: number
  ratings: number[]
  sentiment: string | null
  search: string
  sort: ReviewSort
}

export interface ReviewsPage {
  reviews: Review[]
  /** `total`: las del rango que pasan los filtros. */
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
  /** De todas las que pasan los filtros, no de la página. `totalInRange`: las del rango, sin filtros. */
  stats: {
    totalInRange: number
    averageRating: number
    ratingCounts: Record<1 | 2 | 3 | 4 | 5, number>
    sentiment: { positive: number; neutral: number; negative: number }
    /** % que cambió el promedio de los últimos 7 días contra los 7 anteriores; 0 si el rango no trae completas las dos semanas. */
    trend: number
    /** Las preguntas que agregó el dueño. Un SERVIDOR anterior no las manda. */
    questions?: { question: string; average: number; count: number }[]
  }
}

const PAGE_SIZE = 20

export async function fetchReviews(venueId: string, query: ReviewsQuery, signal?: AbortSignal): Promise<ReviewsPage> {
  const { ratings, sentiment, search, ...resto } = query
  const { data } = await api.get(`/api/v1/dashboard/venues/${venueId}/reviews`, {
    params: {
      ...resto,
      pageSize: PAGE_SIZE,
      ...(ratings.length > 0 && { ratings: ratings.join(',') }),
      ...(sentiment && { sentiment }),
      ...(search && { search }),
    },
    signal,
  })
  return data.pagination ? data : enElNavegador(data.reviews ?? [], query)
}

/**
 * El SERVIDOR anterior sólo entiende `fromDate`/`toDate`: manda juntas todas las del rango y sin contar. Se cuentan aquí para que el
 * panel nuevo no dependa de cuál se publica primero.
 * ponytail: se borra, con su prueba, cuando el SERVIDOR con `page` esté en producción.
 */
function enElNavegador(todas: Review[], { fromDate, toDate, page, ratings, sentiment, search, sort }: ReviewsQuery): ReviewsPage {
  const filtradas = todas.filter(
    r =>
      (ratings.length === 0 || ratings.includes(r.overallRating)) &&
      (!sentiment || getSentimentFromRating(r.overallRating) === sentiment) &&
      (includesNormalized(r.comment ?? '', search) || includesNormalized(r.customerName ?? '', search)),
  )
  const recientes = (a: Review, b: Review) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  filtradas.sort(
    {
      newest: recientes,
      oldest: (a: Review, b: Review) => recientes(b, a),
      highestRated: (a: Review, b: Review) => b.overallRating - a.overallRating || recientes(a, b),
      lowestRated: (a: Review, b: Review) => a.overallRating - b.overallRating || recientes(a, b),
      unresponded: (a: Review, b: Review) => Number(!!a.responseText) - Number(!!b.responseText) || recientes(a, b),
    }[sort],
  )

  const promedio = (lista: Review[]) => (lista.length ? lista.reduce((suma, r) => suma + r.overallRating, 0) / lista.length : 0)
  const cuantas = (cumple: (estrellas: number) => boolean) => filtradas.filter(r => cumple(r.overallRating)).length
  const haceDias = (fecha: string) => (Date.now() - Date.parse(fecha)) / 86_400_000
  const dosSemanas = haceDias(fromDate) >= 14 && haceDias(toDate) <= 0
  const ultimaSemana = promedio(filtradas.filter(r => haceDias(r.createdAt) <= 7))
  const semanaAnterior = promedio(filtradas.filter(r => haceDias(r.createdAt) > 7 && haceDias(r.createdAt) <= 14))
  return {
    reviews: filtradas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    pagination: { page, pageSize: PAGE_SIZE, total: filtradas.length, totalPages: Math.max(1, Math.ceil(filtradas.length / PAGE_SIZE)) },
    stats: {
      totalInRange: todas.length,
      averageRating: promedio(filtradas),
      ratingCounts: {
        1: cuantas(n => n === 1),
        2: cuantas(n => n === 2),
        3: cuantas(n => n === 3),
        4: cuantas(n => n === 4),
        5: cuantas(n => n === 5),
      },
      sentiment: { positive: cuantas(n => n >= 4), neutral: cuantas(n => n === 3), negative: cuantas(n => n < 3) },
      trend: dosSemanas && ultimaSemana && semanaAnterior ? (ultimaSemana / semanaAnterior - 1) * 100 : 0,
    },
  }
}
