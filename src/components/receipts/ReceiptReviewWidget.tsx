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
  /** Las que agregó el negocio (Pro): van todas en esta misma pantalla. */
  extraQuestions?: string[]
  /** Comprobante de las preguntas que se le mostraron: se regresa con las estrellas. */
  asked?: string | null
  /** Con cuánto calificó ya, aquí o en la terminal. */
  submittedRating?: number | null
}

const API_BASE = import.meta.env.VITE_API_URL

interface EstrellasProps {
  valor: number
  onChange: (v: number) => void
  disabled: boolean
  /** La pregunta, para el lector de pantalla; la principal se anuncia sólo con su número. */
  de?: string
  tamano: string
}

function Estrellas({ valor, onChange, disabled, de, tamano }: EstrellasProps) {
  const [hover, setHover] = useState(0)
  return (
    <div className="flex shrink-0 justify-center gap-1">
      {[1, 2, 3, 4, 5].map(v => (
        <button
          key={v}
          type="button"
          aria-label={de ? `${de}: ${v}` : `${v}`}
          aria-pressed={v === valor}
          disabled={disabled}
          onMouseEnter={() => setHover(v)}
          onMouseLeave={() => setHover(0)}
          onClick={() => onChange(v)}
          className="p-1 cursor-pointer disabled:cursor-default disabled:opacity-60"
        >
          <Star
            className={`${tamano} transition-colors ${v <= (hover || valor) ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/40'}`}
          />
        </button>
      ))}
    </div>
  )
}

export function ReceiptReviewWidget({ accessKey }: { accessKey: string }) {
  const { t } = useTranslation('payment')
  const [rating, setRating] = useState(0)
  const [otras, setOtras] = useState<Record<number, number>>({})
  const [comment, setComment] = useState('')
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  // Las estrellas con que ya estaba calificado (0 = no se sabe cuántas).
  const [yaEstaba, setYaEstaba] = useState<number | null>(null)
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

  const extras = status.extraQuestions ?? []
  const alreadyRated = yaEstaba !== null || (status.canSubmit === false && status.reason === 'Review already submitted')
  // También quien ya dio 5 en la terminal o en la caja: su ticket es donde puede abrir Google.
  const showGoogleCta = (submitted ? rating : (yaEstaba ?? status.submittedRating)) === 5 && !!status.googleReviewUrl

  const submitReview = async (value: number, extra?: { comment?: string; name?: string }) => {
    setSubmitting(true)
    setError(null)
    try {
      // ALWAYS save internally first (source=AVOQADO server-side), regardless of rating.
      await axios.post(`${API_BASE}/api/v1/public/receipt/${accessKey}/review`, {
        overallRating: value,
        ...(status.asked && { asked: status.asked }),
        ...(extras.length > 0 && { answers: extras.map((_, i) => otras[i] ?? null) }),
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
      if (axios.isAxiosError(e) && e.response?.data?.code === 'REVIEW_ALREADY_SUBMITTED') {
        // Con 5 le toca su botón de Google, aunque se haya perdido la primera respuesta.
        setYaEstaba(e.response.data.details?.submittedRating ?? 0)
      } else setError(t('receipt.review.error'))
    } finally {
      setSubmitting(false)
    }
  }

  // Con más preguntas se manda todo junto con «Enviar»: si saltara a Google al tocar, se perderían las otras.
  // 5★ fires instantly on tap (no comment box, no submit button) — every extra
  // click between "happy customer" and the Google redirect is lost conversion.
  // 1-4★ keeps the deliberate flow (comment/name + Enviar) since that's the
  // rating range where written internal feedback is actually valuable.
  const handleStarClick = (v: number) => {
    if (submitting) return
    setRating(v)
    setError(null)
    if (v === 5 && extras.length === 0) {
      submitReview(v)
    }
  }

  const handleSubmit = () => {
    // Con 5 esos campos ya no se ven: no se manda lo que el cliente no puede revisar.
    submitReview(rating, rating < 5 ? { comment, name } : undefined)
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
          <Estrellas valor={rating} onChange={handleStarClick} disabled={submitting} tamano="w-9 h-9" />
          {extras.map((pregunta, i) => (
            <div key={i} className="flex flex-wrap items-center justify-between gap-x-3">
              <span className="min-w-0 break-words text-sm font-medium">{pregunta}</span>
              <Estrellas
                valor={otras[i] ?? 0}
                onChange={v => setOtras(prev => ({ ...prev, [i]: v }))}
                disabled={submitting}
                de={pregunta}
                tamano="w-7 h-7"
              />
            </div>
          ))}
          {submitting ? (
            <div className="flex justify-center py-2">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : rating === 0 || (rating === 5 && extras.length === 0) ? (
            error && <p className="text-sm text-destructive text-center">{error}</p>
          ) : (
            <>
              {rating < 5 && (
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
                </>
              )}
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
