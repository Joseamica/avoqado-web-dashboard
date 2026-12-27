import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BarChart3, Star, TrendingUp, ThumbsUp, ThumbsDown, Meh } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ReviewsPage } from '@/services/reviews.service'

interface ReviewStatsProps {
  /** Las del rango que pasan los filtros. */
  total: number
  stats: ReviewsPage['stats']
}

// TODO: Habilitar métricas de respuesta (tasa y tiempo promedio) cuando tengamos verificado el negocio de Google Business
export function ReviewStats({ total, stats }: ReviewStatsProps) {
  const { t } = useTranslation('reviews')

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* Total Reviews */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
          <CardTitle className="text-sm font-medium">{t('stats.totalReviews')}</CardTitle>
          <BarChart3 className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{total}</div>
          <p className="text-xs text-muted-foreground mt-1">{t('stats.inPeriod')}</p>
        </CardContent>
      </Card>

      {/* Average Rating */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
          <CardTitle className="text-sm font-medium">{t('stats.averageRating')}</CardTitle>
          <Star className="h-4 w-4 text-yellow-500 fill-yellow-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{stats.averageRating.toFixed(1)}</div>
          {stats.trend !== 0 && (
            <div
              className={`flex items-center text-xs mt-1 ${stats.trend > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
            >
              <TrendingUp className={`h-3 w-3 mr-1 ${stats.trend < 0 ? 'rotate-180' : ''}`} />
              {Math.abs(stats.trend).toFixed(1)}% {t('stats.vsLastWeek')}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Rating Distribution (New Card) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
          <CardTitle className="text-sm font-medium">{t('stats.ratingDistribution')}</CardTitle>
          <Star className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="flex items-end gap-1 h-12 mt-1">
            {([1, 2, 3, 4, 5] as const).map(star => {
              const count = stats.ratingCounts[star]
              const percentage = total > 0 ? (count / total) * 100 : 0
              return (
                <div key={star} className="flex-1 h-full flex flex-col items-center gap-1 group relative">
                  <div className="w-full bg-muted rounded-sm overflow-hidden flex-1 min-h-0 flex items-end">
                    <div
                      className={`w-full ${star >= 4 ? 'bg-green-500' : star === 3 ? 'bg-yellow-500' : 'bg-red-500'} opacity-80`}
                      style={{ height: `${percentage}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-muted-foreground">{star}★</span>
                  {/* Tooltip */}
                  <div className="absolute bottom-full mb-1 bg-popover text-popover-foreground text-xs px-2 py-1 rounded shadow-md opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-10 border border-border">
                    {count} ({percentage.toFixed(0)}%)
                  </div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Sentiment Overview (New Card) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
          <CardTitle className="text-sm font-medium">{t('stats.sentimentOverview')}</CardTitle>
          <ThumbsUp className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between mt-2">
            <div className="flex flex-col items-center">
              <span className="text-green-600 dark:text-green-400 font-bold flex items-center gap-1">
                <ThumbsUp className="h-3 w-3" /> {stats.sentiment.positive}
              </span>
              <span className="text-[10px] text-muted-foreground">{t('sentiment.positive')}</span>
            </div>
            <div className="h-8 w-px bg-border mx-2"></div>
            <div className="flex flex-col items-center">
              <span className="text-yellow-600 dark:text-yellow-400 font-bold flex items-center gap-1">
                <Meh className="h-3 w-3" /> {stats.sentiment.neutral}
              </span>
              <span className="text-[10px] text-muted-foreground">{t('sentiment.neutral')}</span>
            </div>
            <div className="h-8 w-px bg-border mx-2"></div>
            <div className="flex flex-col items-center">
              <span className="text-red-600 dark:text-red-400 font-bold flex items-center gap-1">
                <ThumbsDown className="h-3 w-3" /> {stats.sentiment.negative}
              </span>
              <span className="text-[10px] text-muted-foreground">{t('sentiment.negative')}</span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

/** Una pregunta que el dueño ya cambió conserva su promedio, con el texto que leyó el cliente. */
export function PromedioPorPregunta({ questions }: { questions: NonNullable<ReviewsPage['stats']['questions']> }) {
  const { t } = useTranslation('reviews')
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{t('stats.byQuestion')}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {questions.map(({ question, average, count }) => (
            <li key={question} className="flex items-baseline justify-between gap-4 text-sm">
              <span className="min-w-0 break-words">{question}</span>
              <span className="shrink-0 text-muted-foreground">
                <strong className="text-base text-foreground">{average.toFixed(1)} ★</strong> · {t('stats.answers', { count })}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
