import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ImageOff } from 'lucide-react'
import type { FichaVista } from '@/types/workOrder'

/** Las fotos del encargo, cada una con su pieza. `releer`: la liga de cada foto dura 10 minutos; con la ficha llegan otras. */
export function Fotos({ ficha: { photos, pending, agreed, draft }, releer }: { ficha: FichaVista; releer: () => void }) {
  const { t } = useTranslation('workOrders')
  const piezas = [draft, pending, agreed].flatMap(v => v?.pieces ?? [])
  // Las que lleva la versión que el cliente tiene enfrente; antes de mandar la primera, las del borrador.
  const suya = pending ?? agreed
  const lasQueVe = (suya ?? draft)?.pieces.flatMap(p => p.photoIds)
  return (
    <section aria-label={t('detail.photos.title')} className="rounded-2xl border border-input bg-card p-4 md:p-6">
      <h2 className="text-base font-semibold">{t('detail.photos.title')}</h2>
      <ul className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
        {photos.map((f, i) => {
          const pieza = piezas.find(p => p.itemId === f.itemId)?.title ?? ''
          return (
            <li key={f.id} className="flex min-w-0 flex-col gap-1 text-sm">
              <Foto url={f.previewUrl} alt={t('detail.photos.alt', { n: i + 1, piece: pieza })} releer={releer} />
              <span className="break-words">{pieza}</span>
              {lasQueVe?.includes(f.id) && (
                <span className="text-muted-foreground">{t(`detail.photos.${suya ? 'visible' : 'willSee'}`)}</span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Foto({ url, alt, releer }: { url: string; alt: string; releer: () => void }) {
  const { t } = useTranslation('workOrders')
  // La que ya se ve se queda: cada lectura trae otra liga, y parpadearía. Sólo se cambia si falló, o si no había.
  const [puesta, setPuesta] = useState(url)
  const [fallo, setFallo] = useState<'busca otra' | 'ya no'>()
  if (url && url !== puesta && (!puesta || fallo === 'busca otra')) {
    setPuesta(url)
    setFallo(undefined)
  }
  // Vencida se busca otra una vez, no sin fin. Si abre, la próxima vez que venza tiene otra.
  const yaSeBusco = useRef(false)
  const marco = 'aspect-square w-full rounded-lg border border-input'
  if (!puesta || fallo)
    return (
      <div className={`${marco} flex flex-col items-center justify-center gap-2 bg-muted p-2 text-center text-muted-foreground`}>
        <ImageOff className="h-6 w-6" aria-hidden="true" />
        <span className="text-xs">{t('detail.photos.missing')}</span>
      </div>
    )
  return (
    <img
      src={puesta}
      alt={alt}
      loading="lazy"
      className={`${marco} bg-muted object-cover`}
      onLoad={() => (yaSeBusco.current = false)}
      onError={() => {
        setFallo(yaSeBusco.current ? 'ya no' : 'busca otra')
        if (yaSeBusco.current) return
        yaSeBusco.current = true
        if (url === puesta) releer()
      }}
    />
  )
}
