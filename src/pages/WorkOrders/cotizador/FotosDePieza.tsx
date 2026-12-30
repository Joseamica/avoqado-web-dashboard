import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ImagePlus, Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { MAX, uuid, type FotoEscrita } from './borrador'
import { redibujarFoto } from './redibujarFoto'

/** La dirección de un archivo del aparato, mientras se enseña. */
function useVistaPrevia(archivo: File | undefined) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!archivo) return
    const nueva = URL.createObjectURL(archivo)
    setUrl(nueva)
    return () => URL.revokeObjectURL(nueva)
  }, [archivo])
  return url
}

/**
 * Las fotos de una pieza. Aquí sólo se eligen: se redibujan en el momento (sin el lugar donde se tomaron) y se suben al guardar, porque una pieza nueva
 * todavía no existe en el SERVIDOR. Todas nacen privadas.
 */
export function FotosDePieza({
  fotos,
  onChange,
  onQuitarSubida,
  onReintentar,
  ocupado,
  de,
}: {
  fotos: FotoEscrita[]
  /** Con lo de ahora mismo: mientras se redibujan, la persona sigue escribiendo. */
  onChange: (cambio: (fotos: FotoEscrita[]) => FotoEscrita[]) => void
  /** Una que ya está en el SERVIDOR, o que puede estar: se borra allá, y quien la recibe pregunta antes. */
  onQuitarSubida: (foto: FotoEscrita) => void
  onReintentar: () => void
  ocupado: boolean
  de: string
}) {
  const { t } = useTranslation('workOrders')
  const elegir = useRef<HTMLInputElement>(null)
  const [avisos, setAvisos] = useState<string[]>([])
  const libres = MAX.fotos - fotos.length

  const agregar = async (elegidas: File[]) => {
    const caben = elegidas.slice(0, libres).map(archivo => ({ archivo, id: uuid() }))
    setAvisos(elegidas.length > libres ? [t('quote.photos.tooMany', { count: libres, max: MAX.fotos })] : [])
    onChange(antes => [...antes, ...caben.map(({ id }): FotoEscrita => ({ id, visible: false, estado: 'preparando' }))])
    // De una en una: varias fotos de 12 megapíxeles abiertas a la vez llenan la memoria de una tableta.
    for (const { archivo, id } of caben) {
      const lista = await redibujarFoto(archivo).catch(() => null)
      if (lista && lista.size <= MAX.pesoDeFoto) {
        onChange(antes => antes.map(f => (f.id === id ? { ...f, archivo: lista, estado: undefined } : f)))
        continue
      }
      onChange(antes => antes.filter(f => f.id !== id))
      setAvisos(antes => [...antes, `${archivo.name}: ${t(lista ? 'quote.photos.tooHeavy' : 'quote.photos.unreadable')}`])
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h4 className="text-sm font-semibold">{t('quote.photos.title')}</h4>
        <p className="text-sm text-muted-foreground">{t('quote.photos.hint')}</p>
      </div>
      {fotos.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {fotos.map((foto, i) => (
            <Foto
              key={foto.id}
              foto={foto}
              n={i + 1}
              onVisible={visible => onChange(antes => antes.map(f => (f.id === foto.id ? { ...f, visible } : f)))}
              onQuitar={() => (foto.photoId || foto.enDuda ? onQuitarSubida(foto) : onChange(antes => antes.filter(f => f.id !== foto.id)))}
              onReintentar={onReintentar}
              ocupado={ocupado}
            />
          ))}
        </div>
      )}
      <input
        ref={elegir}
        type="file"
        accept="image/jpeg,image/png"
        multiple
        hidden
        onChange={e => {
          const elegidas = [...(e.target.files ?? [])]
          e.target.value = '' // la misma otra vez también cuenta
          if (elegidas.length) void agregar(elegidas)
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={libres <= 0}
          onClick={() => elegir.current?.click()}
          data-tour={`work-order-quote-${de}-photo-add`}
        >
          <ImagePlus className="mr-1 h-4 w-4" />
          {t('quote.photos.add')}
        </Button>
        {libres <= 0 && !avisos.length && <p className="text-sm text-muted-foreground">{t('quote.photos.full', { max: MAX.fotos })}</p>}
      </div>
      {avisos.length > 0 && (
        <div role="alert" className="text-sm text-destructive">
          {avisos.map((aviso, i) => (
            <p key={i}>{aviso}</p>
          ))}
        </div>
      )}
    </div>
  )
}

function Foto({
  foto,
  n,
  onVisible,
  onQuitar,
  onReintentar,
  ocupado,
}: {
  foto: FotoEscrita
  n: number
  onVisible: (visible: boolean) => void
  onQuitar: () => void
  onReintentar: () => void
  ocupado: boolean
}) {
  const { t } = useTranslation('workOrders')
  const vista = useVistaPrevia(foto.archivo)
  const nombre = t('quote.photos.name', { n })
  const enEso = foto.estado === 'preparando' || foto.estado === 'subiendo'
  const estado = {
    preparando: 'preparing',
    subiendo: 'uploading',
    fallo: 'failed',
    lista: 'ready',
    pendiente: 'pending',
  }[foto.estado ?? (foto.photoId ? 'lista' : 'pendiente')]

  return (
    <div role="group" aria-label={nombre} className="flex min-w-0 flex-col gap-2 rounded-xl border border-input p-2">
      <div className="relative flex aspect-4/3 items-center justify-center overflow-hidden rounded-lg bg-muted">
        {vista || foto.previewUrl ? (
          <img src={vista ?? foto.previewUrl} alt={nombre} className="h-full w-full object-contain" />
        ) : (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        )}
        {!foto.locked && (
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="absolute right-1 top-1 cursor-pointer"
            disabled={enEso}
            onClick={onQuitar}
            aria-label={t('quote.photos.remove', { n })}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>
      {/* Una que ya estaba guardada no tiene nada que contar. */}
      {(foto.archivo || foto.estado) && (
        <p className={foto.estado === 'fallo' ? 'text-sm font-medium text-destructive' : 'text-sm text-muted-foreground'}>
          {t(`quote.photos.${estado}`)}
        </p>
      )}
      {foto.estado === 'fallo' && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={ocupado}
          onClick={onReintentar}
          aria-label={t('quote.photos.retryLabel', { n })}
        >
          {t('quote.photos.retry')}
        </Button>
      )}
      <div className="flex items-center gap-2">
        <Switch
          id={`wq-photo-${foto.id}`}
          checked={foto.visible}
          onCheckedChange={onVisible}
          aria-label={t('quote.photos.visibleLabel', { n })}
        />
        <label htmlFor={`wq-photo-${foto.id}`} className="cursor-pointer text-sm text-muted-foreground">
          {t('quote.photos.visible')}
        </label>
      </div>
      {foto.locked && <p className="text-xs text-muted-foreground">{t('quote.photos.locked')}</p>}
    </div>
  )
}
