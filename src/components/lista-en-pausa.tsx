import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'

/** Franja de una lista que ya no se pone al día sola porque la persona bajó más allá de la primera página (`estaEnPausa`). */
export function ListaEnPausa({ onRefresh }: { onRefresh: () => void }) {
  const { t } = useTranslation('common')
  const franja = useRef<HTMLDivElement>(null)
  return (
    <div
      ref={franja}
      role="status"
      className="sticky top-0 z-20 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-input bg-muted px-4 py-2 text-sm"
    >
      <span>{t('infiniteScroll.paused')}</span>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          franja.current?.parentElement?.scrollIntoView?.()
          onRefresh()
        }}
      >
        {t('infiniteScroll.refresh')}
      </Button>
    </div>
  )
}
