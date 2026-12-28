import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { esNoEncontrado, falloDeCarga, reintentarCarga, reintentarSirve, type EstadoDeCarga } from '@/lib/falloDeCarga'
import { PARA_REINTENTAR_MS } from '@/lib/lecturaVieja'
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

/**
 * Tras guardar, los botones que parten de lo que se ve esperan a que se relea: si tarda, se dice por qué. Una relectura rápida no parpadea. A los 15 s
 * de haber salido esa lectura (`desde`, no de abierta la pantalla) se puede volver a pedir. Si falló o no hay red, lo dice
 * `AvisoDeCarga`: entre los dos, lo que está apagado siempre dice por qué.
 * `flotante`: encima de una lista larga (como hijo directo de su contenedor), pegado arriba sin moverla: quien guardó en la fila 55 no ve el encabezado.
 */
export function Actualizando({ query, className, flotante }: { query: EstadoDeCarga; className?: string; flotante?: boolean }) {
  const { t } = useTranslation('common')
  const esperando = !!query.vieja && !falloDeCarga(query)
  const { desde } = query
  const [tarda, setTarda] = useState(false)
  const [mucho, setMucho] = useState(false)
  const [vez, setVez] = useState(0)
  useEffect(() => {
    if (!esperando) return
    const reloj = setTimeout(() => setTarda(true), 800)
    return () => {
      clearTimeout(reloj)
      setTarda(false)
    }
  }, [esperando])
  useEffect(() => {
    if (!esperando) return
    const reloj = setTimeout(() => setMucho(true), PARA_REINTENTAR_MS - (desde ? Date.now() - desde : 0))
    return () => {
      clearTimeout(reloj)
      setMucho(false)
    }
  }, [esperando, desde, vez])
  if (!esperando || !tarda) return null
  const otraVez = () => {
    setVez(vez + 1)
    reintentarCarga(query)
  }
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
      {mucho && (
        <Button type="button" variant="outline" size="sm" onClick={otraVez}>
          {t('retry')}
        </Button>
      )}
    </div>
  )
  return flotante ? <div className="sticky top-2 z-10 m-0! flex h-0 items-start justify-center">{aviso}</div> : aviso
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
