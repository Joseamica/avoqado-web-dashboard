// Planes libres D3b (T2, plan B2–B4 «D3b · plan fino»): guardar o cambiar la tarjeta con la que se renueva el plan. Antes de pedir la
// tarjeta dice cuánto y cuándo se cobra (lo que devuelve `preparar`). El SetupIntent se guarda ANTES de `confirmCardSetup`: si la página
// se cierra en medio, al volver `useTarjetaPendiente` le pregunta al SERVIDOR (el aviso de Stripe la aplica aunque nadie vuelva).
import { CardElement, Elements, useElements, useStripe } from '@stripe/react-stripe-js'
import { loadStripe, type Stripe } from '@stripe/stripe-js'
import { useQueryClient, useMutation } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LoadingButton } from '@/components/ui/loading-button'
import { useToast } from '@/hooks/use-toast'
import { clearTarjetaPendiente, readTarjetaPendiente, saveTarjetaPendiente } from '@/lib/hybridIntent'
import { type Intervalo, planesLibres, setupIntentIdDe, type TarjetaPreparada } from '@/services/planesLibres.service'
import { useVenueDateTime } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'
import { esConflicto, REFRESH, serverCode, serverMessage } from './usePlanOperations'

let stripeCargando: Promise<Stripe | null> | null = null
/** Stripe se carga una vez; si falla (sin red, un bloqueador), la siguiente vez se intenta de nuevo. */
function cargarStripe(): Promise<Stripe | null> {
  stripeCargando ??= loadStripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '').then(
    stripe => {
      if (!stripe) stripeCargando = null
      return stripe
    },
    error => {
      stripeCargando = null
      throw error
    },
  )
  return stripeCargando
}

function useRefrescarElPlan(venueId: string) {
  const client = useQueryClient()
  return () => Promise.all([...REFRESH, 'hybrid-current'].map(key => client.invalidateQueries({ queryKey: [key, venueId] })))
}

/**
 * Al entrar con una tarjeta a medias (la página se cerró entre Stripe y el SERVIDOR), le pregunta al SERVIDOR una sola vez. Si esa
 * pregunta falla, `enDuda` lo dice en «Tu plan» con «Volver a revisar» (Codex d3b r2 #7); el aviso de Stripe la aplica igual.
 */
export function useTarjetaPendiente(venueId: string, activo: boolean) {
  const { t } = useTranslation('billing')
  const { toast } = useToast()
  const refrescar = useRefrescarElPlan(venueId)
  const revisada = useRef<string | null>(null)
  const [enDuda, setEnDuda] = useState<string | null>(null)
  const [revisando, setRevisando] = useState(false)
  const enVuelo = useRef(false)
  const revisar = (setupIntentId: string, sola: boolean) => {
    // Candado síncrono: el segundo toque no llega al SERVIDOR.
    if (enVuelo.current) return
    enVuelo.current = true
    setRevisando(true)
    planesLibres
      .confirmarTarjeta(venueId, setupIntentId, sola)
      .then(r => {
        clearTarjetaPendiente(venueId, setupIntentId)
        setEnDuda(null)
        if (r.aplicada) toast({ title: t('tuPlan.d3b.tarjeta.lista') })
        void refrescar()
      })
      .catch(error => {
        if (serverCode(error) === 'TARJETA_NO_ENCONTRADA') {
          clearTarjetaPendiente(venueId, setupIntentId)
          setEnDuda(null)
        } else setEnDuda(setupIntentId)
      })
      .finally(() => {
        enVuelo.current = false
        setRevisando(false)
      })
  }
  const buscar = () => {
    const pendiente = activo ? readTarjetaPendiente(venueId) : null
    if (!pendiente || revisada.current === pendiente.setupIntentId) return
    revisada.current = pendiente.setupIntentId
    revisar(pendiente.setupIntentId, true)
  }
  useEffect(() => {
    buscar()
    // buscar cambia de identidad en cada render; la revisión automática es una por SetupIntent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [venueId, activo])
  return {
    enDuda: enDuda !== null,
    revisando,
    /** Codex d3b r3 #3: al cerrar el formulario con su tarjeta a medias, «Tu plan» la revisa sin esperar a recargar. */
    buscar,
    revisar: () => {
      if (enDuda) revisar(enDuda, false)
    },
  }
}

export function TarjetaEnDuda({
  enDuda,
  revisando,
  revisar,
}: Pick<ReturnType<typeof useTarjetaPendiente>, 'enDuda' | 'revisando' | 'revisar'>) {
  const { t } = useTranslation('billing')
  if (!enDuda) return null
  return (
    <div className="space-y-2 rounded-2xl border border-input p-4 text-sm" data-tour="tu-plan-tarjeta-en-duda">
      <p>{t('tuPlan.d3b.tarjeta.sinRevisar')}</p>
      <LoadingButton size="sm" isLoading={revisando} disabled={revisando} onClick={revisar} data-tour="tu-plan-tarjeta-en-duda-revisar">
        {t('tuPlan.d3b.tarjeta.revisar')}
      </LoadingButton>
    </div>
  )
}

export type PlanDeLaTarjeta = { planId: string; planName: string; intervalo: Intervalo }

export function TarjetaDelPlan({
  venueId,
  plan,
  onClose,
}: {
  venueId: string
  /** El plan que pagará la tarjeta; null = cerrado. */
  plan: PlanDeLaTarjeta | null
  onClose: () => void
}) {
  const { t, i18n } = useTranslation('billing')
  const { formatDate } = useVenueDateTime()
  const [stripe, setStripe] = useState<Stripe | 'FALLA' | null>(null)
  const refrescar = useRefrescarElPlan(venueId)
  const preparar = useMutation({
    mutationFn: (p: PlanDeLaTarjeta) => planesLibres.prepararTarjeta(venueId, { planId: p.planId, intervalo: p.intervalo }),
    onError: failure => {
      if (esConflicto(failure)) void refrescar()
    },
  })
  // `preparar` sube la revisión de la tarjeta (una ventana vieja deja de valer): una vez por plan abierto, no en cada render.
  const pedido = useRef<string | null>(null)
  const clave = plan ? `${plan.planId}:${plan.intervalo}` : null
  useEffect(() => {
    if (!plan || !clave) {
      pedido.current = null
      return
    }
    if (pedido.current === clave) return
    pedido.current = clave
    preparar.mutate(plan)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave])
  const cargar = () => {
    setStripe(null)
    cargarStripe().then(
      s => setStripe(s ?? 'FALLA'),
      () => setStripe('FALLA'),
    )
  }
  useEffect(() => {
    if (plan) cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!plan])

  const money = (cents: number) =>
    new Intl.NumberFormat(getIntlLocale(i18n.language), { style: 'currency', currency: 'MXN' }).format(cents / 100)
  const listo = preparar.data
  const cada = plan?.intervalo === 'YEARLY' ? t('tuPlan.d3b.cadaAnio') : t('tuPlan.d3b.cadaMes')

  return (
    <Dialog open={!!plan} onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-[500px]" data-tour="tu-plan-tarjeta">
        <DialogHeader>
          <DialogTitle>{t('tuPlan.d3b.tarjeta.titulo')}</DialogTitle>
          <DialogDescription>
            {listo && plan
              ? listo.seCobraEl
                ? t('tuPlan.d3b.tarjeta.seCobra', {
                    amount: money(listo.importeCents),
                    date: formatDate(listo.seCobraEl),
                    plan: plan.planName,
                    cada,
                  })
                : t('tuPlan.d3b.tarjeta.seCobraSinFecha', { amount: money(listo.importeCents), plan: plan.planName, cada })
              : t('tuPlan.d3b.cargando')}
          </DialogDescription>
        </DialogHeader>
        {preparar.isError ? (
          <div role="alert" className="space-y-3">
            <p className="text-sm text-destructive">{serverMessage(preparar.error, t('tuPlan.d3b.errorGeneral'))}</p>
            <Button variant="outline" onClick={onClose}>
              {t('tuPlan.d3b.cerrar')}
            </Button>
          </div>
        ) : stripe === 'FALLA' ? (
          <div role="alert" className="space-y-3">
            <p className="text-sm text-destructive">{t('tuPlan.d3b.tarjeta.stripeNoCarga')}</p>
            <Button variant="outline" onClick={cargar}>
              {t('tuPlan.reintentar')}
            </Button>
          </div>
        ) : listo && stripe && plan ? (
          <Elements stripe={stripe} options={{ locale: i18n.language.startsWith('en') ? 'en' : 'es' }}>
            <FormaDeTarjeta venueId={venueId} preparada={listo} onListo={onClose} />
          </Elements>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function FormaDeTarjeta({ venueId, preparada, onListo }: { venueId: string; preparada: TarjetaPreparada; onListo: () => void }) {
  const { t } = useTranslation('billing')
  const { toast } = useToast()
  const stripe = useStripe()
  const elements = useElements()
  const refrescar = useRefrescarElPlan(venueId)
  const enVuelo = useRef(false)
  const [enviando, setEnviando] = useState(false)
  const [completa, setCompleta] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Codex d3b r1 #7: Stripe ya guardó la tarjeta y el SERVIDOR no contestó. «Volver a revisar» pregunta por ESE SetupIntent (repetirlo
  // es seguro: el SERVIDOR devuelve el mismo apunte), nunca pide otra tarjeta.
  const [enDuda, setEnDuda] = useState<string | null>(null)
  const [oscuro, setOscuro] = useState(false)
  useEffect(() => {
    const revisar = () => setOscuro(document.documentElement.classList.contains('dark'))
    revisar()
    const observer = new MutationObserver(revisar)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  const guardar = async (event: FormEvent) => {
    event.preventDefault()
    // El candado es síncrono (como HybridCheckout): el segundo toque no llega ni a Stripe.
    if (enVuelo.current || !stripe || !elements) return
    const card = elements.getElement(CardElement)
    if (!card) return
    if (!completa) {
      setError(t('paymentMethods.errors.incompleteCard'))
      return
    }
    const setupIntentId = setupIntentIdDe(preparada.clientSecret)
    if (!setupIntentId) {
      setError(t('tuPlan.d3b.errorGeneral'))
      return
    }
    enVuelo.current = true
    setEnviando(true)
    setError(null)
    try {
      try {
        saveTarjetaPendiente(venueId, { setupIntentId })
      } catch {
        setError(t('tuPlan.d3b.sinAlmacenamiento'))
        return
      }
      const resultado = await stripe.confirmCardSetup(preparada.clientSecret, { payment_method: { card } })
      if (resultado.error) {
        // Un rechazo de la tarjeta es definitivo: se puede intentar con otra. Un corte de red no: quizá Stripe sí la guardó.
        if (resultado.error.type === 'card_error' || resultado.error.type === 'validation_error')
          clearTarjetaPendiente(venueId, setupIntentId)
        setError(resultado.error.message ?? t('paymentMethods.errors.confirmFailed'))
        return
      }
      await confirmarConElServidor(setupIntentId)
    } finally {
      enVuelo.current = false
      setEnviando(false)
    }
  }

  const confirmarConElServidor = async (setupIntentId: string) => {
    try {
      const r = await planesLibres.confirmarTarjeta(venueId, setupIntentId)
      clearTarjetaPendiente(venueId, setupIntentId)
      setEnDuda(null)
      void refrescar()
      if (r.aplicada) {
        toast({ title: t('tuPlan.d3b.tarjeta.lista') })
        onListo()
      } else setError(r.mensaje ?? t('tuPlan.d3b.errorGeneral'))
    } catch (failure) {
      if (serverCode(failure) === 'TARJETA_NO_ENCONTRADA') {
        clearTarjetaPendiente(venueId, setupIntentId)
        setEnDuda(null)
      } else setEnDuda(setupIntentId)
      setError(t('tuPlan.d3b.tarjeta.enDuda'))
      void refrescar()
    }
  }
  const volverARevisar = async () => {
    if (!enDuda || enVuelo.current) return
    enVuelo.current = true
    setEnviando(true)
    setError(null)
    try {
      await confirmarConElServidor(enDuda)
    } finally {
      enVuelo.current = false
      setEnviando(false)
    }
  }

  return (
    <form onSubmit={guardar} className="space-y-4">
      <div className="rounded-md border border-input bg-background p-3">
        <CardElement
          onChange={event => {
            setCompleta(event.complete)
            setError(event.error?.message ?? null)
          }}
          options={{
            hidePostalCode: true,
            style: {
              base: {
                fontSize: '16px',
                color: oscuro ? '#fafafa' : '#09090b',
                fontFamily: 'ui-sans-serif, system-ui, sans-serif',
                '::placeholder': { color: oscuro ? '#a1a1aa' : '#71717a' },
              },
              invalid: { color: '#ef4444', iconColor: '#ef4444' },
            },
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {enDuda ? (
        <LoadingButton
          type="button"
          className="w-full"
          isLoading={enviando}
          disabled={enviando}
          onClick={() => void volverARevisar()}
          data-tour="tu-plan-tarjeta-revisar"
        >
          {t('tuPlan.d3b.tarjeta.revisar')}
        </LoadingButton>
      ) : (
        <LoadingButton
          type="submit"
          className="w-full"
          isLoading={enviando}
          disabled={!stripe || enviando}
          data-tour="tu-plan-tarjeta-guardar"
        >
          {enviando ? t('tuPlan.d3b.tarjeta.guardando') : t('tuPlan.d3b.tarjeta.guardar')}
        </LoadingButton>
      )}
    </form>
  )
}
