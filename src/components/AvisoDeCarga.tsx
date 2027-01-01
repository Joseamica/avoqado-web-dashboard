import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { esNoEncontrado, falloDeCarga, reintentarCarga, reintentarSirve, type EstadoDeCarga } from '@/lib/falloDeCarga'
import { esSinPermiso, rechazoDelPlan } from '@/lib/reintentoSinPermiso'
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

/**
 * Tras guardar, los botones que parten de lo que se ve esperan a que se relea: si tarda, se dice por qué. Una relectura rápida no parpadea. Si falló o no
 * hay red, lo dice `AvisoDeCarga`: entre los dos, lo que está apagado siempre dice por qué. Una que va en camino no se ofrece cortar: se rinde sola.
 * `flotante`: encima de una lista larga (como hijo directo de su contenedor), pegado arriba sin moverla: quien guardó en la fila 55 no ve el encabezado.
 * A 64 px: debajo de las pestañas del Menú y del encabezado de las ventanas, que si no lo tapan. En el celular va abajo:
 * arriba salen «Guardado» y los demás avisos, hasta dos a la vez. Lo que queda debajo se puede tocar.
 */
export function Actualizando({ query, className, flotante }: { query: EstadoDeCarga; className?: string; flotante?: boolean }) {
  const { t } = useTranslation('common')
  const esperando = !!query.vieja && !falloDeCarga(query)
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
  const aviso = (
    <div
      role="status"
      className={cn(
        'flex items-center gap-2 text-sm text-muted-foreground',
        flotante && 'rounded-full border border-input bg-background px-4 py-2 shadow-sm',
        className,
      )}
    >
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
      {t('updating')}
      {!query.isFetching && <BotonReintentar query={query} />}
    </div>
  )
  return flotante ? <div className="pointer-events-none sticky top-16 z-10 m-0! flex h-0 items-start justify-center max-sm:fixed max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-20 max-sm:items-end [&_button]:pointer-events-auto">{aviso}</div> : aviso
}

/**
 * El aviso de que una lista no cargó. `hayDatos`: lo que se ve puede estar viejo o incompleto, pero sigue a la vista.
 * `volverAlInicio`: la salida si falló una página que no es la primera y la pantalla ya no tiene su paginador.
 * `deUnRegistro`: la lectura es de UN registro (no de una lista): su 404 dice que ya no existe, y reintentar no lo arregla.
 * `motivoDelServidor`: lo que explicó el SERVIDOR en un 403 (o en el 404 de `deUnRegistro`); vacío ⇒ el texto genérico. En un 401
 * (sesión vencida) no: su texto es técnico y en inglés.
 * `textoConDatos`: en vez de «No pudimos actualizar esta lista…», cuando lo que se ve no es una lista.
 * `fijo`: una vez que sale, sólo lo quita un dato nuevo; mientras se lee otra vez sigue, con el botón apagado. Para lo que se relee solo:
 * se escondía con lecturas atoradas en fila y al volver el internet, antes de saber si lo que se ve seguía siendo cierto (hz:06682717:D1).
 */
export function AvisoDeCarga({
  query,
  hayDatos,
  volverAlInicio,
  deUnRegistro,
  motivoDelServidor,
  textoConDatos,
  fijo,
}: {
  query: EstadoDeCarga | null
  hayDatos: boolean
  volverAlInicio?: () => void
  deUnRegistro?: boolean
  motivoDelServidor?: string
  textoConDatos?: string
  fijo?: boolean
}) {
  const { t } = useTranslation('common')
  const fallo = falloDeCarga(query && fijo ? { ...query, isFetching: false } : query)
  /** Con `fijo`: de cuándo es el dato por el que ya se avisó. */
  const [avisado, setAvisado] = useState<number>()
  if (fijo && fallo && avisado !== query?.dataUpdatedAt) setAvisado(query?.dataUpdatedAt)
  const sigueViejo = fijo && avisado !== undefined && avisado === query?.dataUpdatedAt
  if (!query || !(fallo || sigueViejo)) return null

  const sinPermiso = esSinPermiso(query.error)
  const noExiste = !!deUnRegistro && esNoEncontrado(query.error)
  const sesionVencida = (query.error as { response?: { status?: number } } | null)?.response?.status === 401
  const message =
    ((sinPermiso || noExiste) && !sesionVencida && motivoDelServidor) ||
    (!sinPermiso && !noExiste && hayDatos && textoConDatos) ||
    t(
      sinPermiso
        ? rechazoDelPlan(query.error)
          ? 'loadFailure.notInPlan'
          : 'loadFailure.forbidden'
        : noExiste
          ? 'loadFailure.notFound'
          : hayDatos
            ? 'loadFailure.partial'
            : 'loadFailure.empty',
    )
  return (
    <>
      <SummaryQueryBoundary
        isError
        message={message}
        retryLabel={t('retry')}
        onRetry={sinPermiso || noExiste ? undefined : () => reintentarCarga(query)}
        isRetrying={query.isFetching}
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
