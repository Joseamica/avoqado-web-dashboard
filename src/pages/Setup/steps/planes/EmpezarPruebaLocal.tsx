/**
 * Planes libres D2-4: la ventana de «Empezar mi prueba gratis» de un plan nuevo sin tarjeta. El SERVIDOR crea la prueba y TERMINA el alta en
 * la misma operación (`start-local-trial`), así que después sólo se relee el progreso: el asistente pasa a «Todo listo» con lo que el
 * SERVIDOR concedió (`pruebaLocal`, Codex D2 plan r2 #2).
 *
 * La llave de la petición se guarda ANTES de mandarla y se reusa en cada reintento del mismo plan: una respuesta perdida, un doble toque o
 * una recarga dan la misma prueba (el SERVIDOR la reconoce por su llave, y una prueba previa del negocio la devuelve tal cual).
 */
import { useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { olvidarLigaDelPlan } from '@/lib/ligaDelPlan'
import { setupService } from '@/services/setup.service'
import type { PlanNuevo } from './planesDelAlta'
import { VentanaDePago } from './VentanaDePago'

const llaveDe = (organizationId: string) => `avq_prueba_local_v1:${organizationId}`

/** La llave del intento de ESTE plan: la guardada si es del mismo plan; si no, una nueva, guardada antes de la red. */
function llaveDelIntento(organizationId: string, planId: string): string {
  try {
    const guardada = JSON.parse(localStorage.getItem(llaveDe(organizationId)) ?? 'null')
    if (guardada?.planId === planId && typeof guardada.clientKey === 'string') return guardada.clientKey
  } catch {
    /* lo guardado no se entiende: llave nueva */
  }
  const clientKey = crypto.randomUUID()
  try {
    localStorage.setItem(llaveDe(organizationId), JSON.stringify({ planId, clientKey }))
  } catch {
    /* sin almacenamiento la prueba sigue: no hay dinero y el SERVIDOR devuelve la prueba previa del negocio */
  }
  return clientKey
}

function olvidarIntento(organizationId: string) {
  try {
    localStorage.removeItem(llaveDe(organizationId))
  } catch {
    /* nada que hacer */
  }
}

/** La oferta cambió mientras la pantalla estaba abierta (Codex D2 plan r1 #9): se releen el progreso y las ofertas. */
const OFERTA_CAMBIADA = ['PLAN_FUERA_DE_VENTA', 'PLAN_SIN_PRUEBA_LOCAL', 'PLANES_LIBRES_APAGADO']
/** El alta cambió (otra pestaña la terminó o la cobró): el asistente decide la pantalla con lo que diga el SERVIDOR (r2 #6). */
// Codex D2 código r1 #3: con una compra de «Tu plan» sin terminar (`HYBRID_ACTIVATION_PENDING`), releer enseña esa compra para retomarla.
const ALTA_CAMBIADA = [
  'ONBOARDING_ALREADY_COMPLETED',
  'PLAN_YA_ACTIVO',
  'ONBOARDING_YA_PAGADA',
  'PLAN_ACTIVATION_IN_PROGRESS',
  'HYBRID_ACTIVATION_PENDING',
]

function leerError(error: unknown): { code?: string; message?: string } {
  const data = (error as { response?: { data?: { code?: string; message?: string } } })?.response?.data
  return { code: data?.code, message: data?.message }
}

export function EmpezarPruebaLocal({
  organizationId,
  plan,
  ligaToken,
  focoDeRespaldo,
  onCerrar,
  onEmpezada,
  onOfertaCambio,
  onAltaCambio,
}: {
  organizationId: string
  /** El plan elegido; `null` = ventana cerrada. */
  plan: PlanNuevo | null
  ligaToken?: string
  focoDeRespaldo?: RefObject<HTMLElement>
  onCerrar: () => void
  /** La prueba quedó: relee el progreso (el alta ya terminó y el asistente pasa a «Todo listo»). */
  onEmpezada: () => unknown
  onOfertaCambio: (mensaje: string) => void
  onAltaCambio: () => unknown
}) {
  const { t, i18n } = useTranslation('setup')
  const [enCurso, setEnCurso] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const enVuelo = useRef(false)

  const empezar = async () => {
    // Candado síncrono: el segundo toque no llega al SERVIDOR.
    if (!plan || enVuelo.current) return
    enVuelo.current = true
    setEnCurso(true)
    setError(null)
    const clientKey = llaveDelIntento(organizationId, plan.id)
    try {
      // El idioma, como `completeSetup`: aquí el SERVIDOR cierra el alta y guarda el del negocio (Codex D2 código r3 #5).
      const language = i18n.language?.startsWith('en') ? 'en' : 'es'
      await setupService.startLocalTrial(organizationId, { planId: plan.id, clientKey, language, ...(ligaToken ? { ligaToken } : {}) })
      olvidarIntento(organizationId)
      olvidarLigaDelPlan()
      await onEmpezada()
    } catch (failure) {
      const { code, message } = leerError(failure)
      if (code && OFERTA_CAMBIADA.includes(code)) {
        olvidarIntento(organizationId)
        onOfertaCambio(message ?? t('plans.localTrialOfferChanged'))
      } else if (code && ALTA_CAMBIADA.includes(code)) {
        setError(message ?? t('plans.localTrialError'))
        await onAltaCambio()
      } else {
        // Red caída, 5xx o un 409 que se resuelve solo (un cobro en curso): la misma llave para el reintento.
        setError(message ?? t('plans.localTrialError'))
      }
    } finally {
      enVuelo.current = false
      setEnCurso(false)
    }
  }

  return (
    <VentanaDePago
      abierta={!!plan}
      puedeCerrar={!enCurso}
      focoDeRespaldo={focoDeRespaldo}
      onCerrar={() => {
        if (enCurso) return
        setError(null)
        onCerrar()
      }}
      titulo={plan ? t('plans.localTrialTitle', { plan: plan.displayName }) : ''}
      subtitulo={plan ? t('plans.localTrialSubtitle', { count: plan.trialDays ?? 0 }) : ''}
      hoyPagasCents={0}
      legal={t('plans.localTrialLegal')}
    >
      <div className="flex flex-col gap-3">
        {error && (
          <div role="alert" className="flex items-start gap-2 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        <Button
          data-tour="setup-plan-start-local-trial"
          disabled={enCurso}
          aria-busy={enCurso}
          onClick={() => void empezar()}
          className="h-12 rounded-full text-base transition-transform duration-150 ease-out active:scale-[0.98]"
        >
          {t('plans.localTrialStart')}
        </Button>
      </div>
    </VentanaDePago>
  )
}
