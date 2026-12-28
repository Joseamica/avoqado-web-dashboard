import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { esNoEncontrado, falloDeCarga, reintentarCarga, reintentarSirve, type EstadoDeCarga } from '@/lib/falloDeCarga'
import { esSinPermiso } from '@/lib/reintentoSinPermiso'
import { cn } from '@/lib/utils'

/** «Reintentar» para un aviso con texto propio. Reintentar no arregla un 403 ni un 404: ahí no sale. */
export function BotonReintentar({ query, className }: { query: EstadoDeCarga; className?: string }) {
  const { t } = useTranslation('common')
  if (!reintentarSirve(query.error)) return null
  return (
    <Button type="button" variant="outline" size="sm" className={className} onClick={() => reintentarCarga(query)}>
      {t('retry')}
    </Button>
  )
}

/** Tras guardar, los botones que parten de lo que se ve esperan a que se relea: si tarda, se dice por qué. Una relectura rápida no parpadea. */
export function Actualizando({ query, className }: { query: EstadoDeCarga; className?: string }) {
  const { t } = useTranslation('common')
  const esperando = !!query.vieja && query.isFetching
  const [tarda, setTarda] = useState(false)
  useEffect(() => {
    if (!esperando) return
    const reloj = setTimeout(() => setTarda(true), 800)
    return () => {
      clearTimeout(reloj)
      setTarda(false)
    }
  }, [esperando])
  if (!esperando || !tarda) return null
  return (
    <p role="status" className={cn('flex items-center gap-2 text-sm text-muted-foreground', className)}>
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
      {t('updating')}
    </p>
  )
}

/**
 * El aviso de que una lista no cargó. `hayDatos`: lo que se ve puede estar viejo o incompleto, pero sigue a la vista.
 * `volverAlInicio`: la salida si falló una página que no es la primera y la pantalla ya no tiene su paginador.
 * `deUnRegistro`: la lectura es de UN registro (no de una lista): su 404 dice que ya no existe, y reintentar no lo arregla.
 * `motivoDelServidor`: lo que explicó el SERVIDOR en un 403 (o en el 404 de `deUnRegistro`); vacío ⇒ el texto genérico. En un 401
 * (sesión vencida) no: su texto es técnico y en inglés.
 */
export function AvisoDeCarga({
  query,
  hayDatos,
  volverAlInicio,
  deUnRegistro,
  motivoDelServidor,
}: {
  query: EstadoDeCarga | null
  hayDatos: boolean
  volverAlInicio?: () => void
  deUnRegistro?: boolean
  motivoDelServidor?: string
}) {
  const { t } = useTranslation('common')
  if (!query || !falloDeCarga(query)) return null

  const sinPermiso = esSinPermiso(query.error)
  const noExiste = !!deUnRegistro && esNoEncontrado(query.error)
  const sesionVencida = (query.error as { response?: { status?: number } } | null)?.response?.status === 401
  const message =
    ((sinPermiso || noExiste) && !sesionVencida && motivoDelServidor) ||
    t(sinPermiso ? 'loadFailure.forbidden' : noExiste ? 'loadFailure.notFound' : hayDatos ? 'loadFailure.partial' : 'loadFailure.empty')
  return (
    <>
      <SummaryQueryBoundary
        isError
        message={message}
        retryLabel={t('retry')}
        onRetry={sinPermiso || noExiste ? undefined : () => reintentarCarga(query)}
      >
        {null}
      </SummaryQueryBoundary>
      {volverAlInicio && (
        <Button type="button" variant="outline" size="sm" className="mb-4" onClick={volverAlInicio}>
          {t('loadFailure.backToFirstPage')}
        </Button>
      )}
    </>
  )
}
