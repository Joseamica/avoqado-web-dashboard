import { useState } from 'react'
import axios from 'axios'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Star, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'

interface ReviewStatus {
  canSubmit: boolean
  reason?: string
  reviewsEnabled: boolean
  googleReviewUrl: string | null
  /** La pregunta del negocio (Pro); sin ella, la de fábrica. */
  question?: string | null
  /** Con cuánto calificó ya, aquí o en la terminal. */
  submittedRating?: number | null
}

const API_BASE = import.meta.env.VITE_API_URL

export function ReceiptReviewWidget({ accessKey }: { accessKey: string }) {
  const { t } = useTranslation('payment')
  const [rating, setRating] = useState(0)
  const [hover, setHover] = useState(0)
  const [comment, setComment] = useState('')
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [yaEstaba, setYaEstaba] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: status } = useQuery({
    queryKey: ['public-review-status', accessKey],
    queryFn: async () =>
      (await axios.get<{ success: boolean; data: ReviewStatus }>(`${API_BASE}/api/v1/public/receipt/${accessKey}/review/status`)).data.data,
    enabled: !!accessKey,
    retry: 1,
    // The status can't change mid-session except via our own POST (which drives
    // the UI through `submitted`). A window-focus refetch after submitting would
    // flip canSubmit→false and, on mobile (switching apps / opening the Google
    // tab), replace the 5★ Google CTA with "already rated" — killing the
    // conversion moment this widget exists for.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

  // Hide entirely unless the venue's plan enables reviews.
  if (!status?.reviewsEnabled) return null

  const alreadyRated = yaEstaba || (status.canSubmit === false && status.reason === 'Review already submitted')
  // También quien ya dio 5 en la terminal o en la caja: su ticket es donde puede abrir Google.
  const showGoogleCta = (submitted ? rating : status.submittedRating) === 5 && !!status.googleReviewUrl

  const submitReview = async (value: number, extra?: { comment?: string; name?: string }) => {
    setSubmitting(true)
    setError(null)
    try {
      // ALWAYS save internally first (source=AVOQADO server-side), regardless of rating.
      await axios.post(`${API_BASE}/api/v1/public/receipt/${accessKey}/review`, {
        overallRating: value,
        comment: extra?.comment?.trim() || null,
        customerName: extra?.name?.trim() || null,
      })
      setSubmitted(true)
      // Auto-redirect on 5★: same-tab navigation (NOT window.open) because a
      // popup opened asynchronously — after this `await` — is silently blocked
      // by mobile Safari/Chrome (no longer counts as a direct user gesture).
      // The internal save above already completed, so nothing is lost by leaving.
      if (value === 5 && status.googleReviewUrl) {
        window.location.href = status.googleReviewUrl
      }
    } catch (e) {
      // Calificó en la terminal con este ticket ya abierto: no es una falla.
      if (axios.isAxiosError(e) && e.response?.data?.code === 'REVIEW_ALREADY_SUBMITTED') setYaEstaba(true)
      else setError(t('receipt.review.error'))
    } finally {
      setSubmitting(false)
    }
  }

  // 5★ fires instantly on tap (no comment box, no submit button) — every extra
  // click between "happy customer" and the Google redirect is lost conversion.
  // 1-4★ keeps the deliberate flow (comment/name + Enviar) since that's the
  // rating range where written internal feedback is actually valuable.
  const handleStarClick = (v: number) => {
    if (submitting) return
    setRating(v)
    setError(null)
    if (v === 5) {
      submitReview(v)
    }
  }

  const handleSubmit = () => {
    submitReview(rating, { comment, name })
  }

  return (
    <div className="rounded-2xl border border-border/50 bg-card p-6 space-y-4">
      {/* `submitted` takes precedence over `alreadyRated`: after THIS session's
          submit, the server reports "already submitted" on any refetch — the
          customer must keep seeing their thank-you / Google CTA, not a stale
          "already rated" notice. */}
      {submitted || alreadyRated ? (
        showGoogleCta ? (
          <div className="space-y-3 text-center">
            <h3 className="text-lg font-semibold">{t('receipt.review.googleTitle')}</h3>
            <p className="text-sm text-muted-foreground">{t('receipt.review.googleBody')}</p>
            <Button
              size="lg"
              className="w-full"
              onClick={() => {
                window.location.href = status.googleReviewUrl!
              }}
            >
              <Star className="w-5 h-5 mr-2" />
              {t('receipt.review.googleCta')}
            </Button>
          </div>
        ) : submitted ? (
          <div className="space-y-1 text-center">
            <h3 className="text-lg font-semibold">{t('receipt.review.thanksTitle')}</h3>
            <p className="text-sm text-muted-foreground">{t('receipt.review.thanksBody')}</p>
          </div>
        ) : (
          <p className="text-sm font-medium text-muted-foreground text-center">✅ {t('receipt.review.alreadyRated')}</p>
        )
      ) : (
        <>
          <h3 className="text-lg font-semibold text-center break-words">{status.question || t('receipt.review.title')}</h3>
          <div className="flex justify-center gap-1">
            {[1, 2, 3, 4, 5].map(v => (
              <button
                key={v}
                type="button"
                aria-label={`${v}`}
                aria-pressed={v === rating}
                disabled={submitting}
                onMouseEnter={() => setHover(v)}
                onMouseLeave={() => setHover(0)}
                onClick={() => handleStarClick(v)}
                className="p-1 cursor-pointer disabled:cursor-default disabled:opacity-60"
              >
                <Star
                  className={`w-9 h-9 transition-colors ${
                    v <= (hover || rating) ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40'
                  }`}
                />
              </button>
            ))}
          </div>
          {submitting ? (
            <div className="flex justify-center py-2">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : rating === 0 || rating === 5 ? (
            error && <p className="text-sm text-destructive text-center">{error}</p>
          ) : (
            <>
              <p className="text-sm font-medium text-center">{t('receipt.review.improve')}</p>
              <Textarea
                value={comment}
                maxLength={1000}
                onChange={e => setComment(e.target.value)}
                placeholder={t('receipt.review.commentPlaceholder')}
                rows={3}
              />
              <Input
                value={name}
                maxLength={120}
                onChange={e => setName(e.target.value)}
                placeholder={t('receipt.review.namePlaceholder')}
              />
              {error && <p className="text-sm text-destructive text-center">{error}</p>}
              <Button onClick={handleSubmit} disabled={submitting} className="w-full" size="lg">
                {t('receipt.review.submit')}
              </Button>
            </>
          )}
        </>
      )}
    </div>
  )
}
