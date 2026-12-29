import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { EtapaVista, FichaVista } from '@/types/workOrder'

interface Props {
  /** Dónde está hoy. Una lista puede conservar la etapa en la que terminó: manda `ready`. */
  pieza: Pick<FichaVista['items'][number], 'title' | 'stageId' | 'ready'>
  /** Las que se usan hoy: a una archivada no se puede mandar nada. */
  etapas: Pick<EtapaVista, 'id' | 'name'>[]
  /** `a`: el id de la etapa o `'ready'`. `nombre`: como se lee en la pantalla. */
  onElegir: (a: string, nombre: string) => void
  /** Ya va en camino: lo que dice el botón mientras tanto. */
  ocupado?: string | false
  /** Hoy no se puede: hay otra cosa en camino. */
  apagado?: boolean
  /** Para regresarle el foco. */
  id?: string
}

/** El menú para pasar una pieza a otra etapa o a «Listo». No manda nada: eso es de quien lo usa. */
export function MoverA({ pieza, etapas, onElegir, ocupado, apagado, id }: Props) {
  const { t } = useTranslation('workOrders')
  const boton = useRef<HTMLButtonElement>(null)
  const elegida = useRef(false)
  // Apagado pierde el foco: en cuanto se vuelve a prender se le regresa a quien iba con el teclado, si no se fue a otra parte.
  useEffect(() => {
    if (ocupado || apagado || !elegida.current) return
    elegida.current = false
    if (document.activeElement === document.body) boton.current?.focus({ preventScroll: true })
  }, [ocupado, apagado])
  const actual = pieza.ready ? 'ready' : pieza.stageId
  const destinos = [...etapas, { id: 'ready', name: t('list.board.ready') }].filter(e => e.id !== actual)
  if (destinos.length === 0) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={boton}
          id={id}
          type="button"
          variant="outline"
          size="sm"
          disabled={!!ocupado || apagado}
          aria-label={ocupado || t('list.board.moveName', { piece: pieza.title })}
          data-tour="work-order-move"
        >
          {ocupado ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              {ocupado}
            </>
          ) : (
            <>
              {t('list.board.move')}
              <ChevronDown className="ml-1 h-4 w-4" aria-hidden="true" />
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-(--radix-dropdown-menu-content-available-height) max-w-72 overflow-y-auto">
        {destinos.map(({ id: a, name }) => (
          <DropdownMenuItem
            key={a}
            className="cursor-pointer"
            onSelect={() => {
              elegida.current = true
              onElegir(a, name)
            }}
          >
            <span className="min-w-0 break-words">{name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
