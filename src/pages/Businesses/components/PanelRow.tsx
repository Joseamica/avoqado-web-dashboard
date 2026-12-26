import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { Cifras } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'
import { PanelChange } from './PanelChange'

/** Las columnas de números que sólo caben en la computadora. */
export const NUMERO = 'hidden whitespace-nowrap px-3 text-right tabular-nums md:table-cell'
/**
 * Para el enlace o el botón del nombre: lo que se toca es el renglón entero. En la computadora el nombre es una celda y un `<tr>` no
 * sirve de ancla en todos los navegadores, así que su capa mide lo que la tabla (`cqw`; pide un `@container` alrededor).
 */
export const TOCABLE =
  'text-left after:absolute after:inset-0 md:after:w-[100cqw] focus-visible:outline-hidden focus-visible:after:ring-2 focus-visible:after:ring-ring'

/**
 * Un renglón: de tabla en la computadora y tarjeta bajo 768 px, con el mismo marcado (los `role` conservan la tabla para un lector de
 * pantalla aunque el CSS le quite el `display`).
 */
export function PanelRow({
  nombre,
  etiqueta,
  aviso,
  detalle,
  currency,
  current,
  compare,
  ultima,
  tope,
  nivel,
  f,
}: {
  nombre: ReactNode
  etiqueta?: string | null
  aviso?: string | null
  detalle: (string | null | false)[]
  currency: string
  current: Cifras | null
  compare: Cifras | null
  /** `null`: no se pudo leer. */
  ultima: string | null
  /** La cifra que llena la barra. */
  tope: number
  /** Un negocio, una sucursal dentro del suyo, o una de la lista. */
  nivel: 'negocio' | 'hija' | 'suelta'
  f: FormatosDelPanel
}) {
  const { t } = useTranslation('businesses')
  const hija = nivel === 'hija'
  const siempre = detalle.filter(Boolean).join(' · ')
  // Las columnas que no caben en el teléfono; las de un negocio se ven al abrirlo.
  const enElTelefono =
    nivel === 'negocio'
      ? ''
      : [
          current && t('table.transactions', { count: current.transactions, cuantas: f.numero(current.transactions) }),
          (ultima ?? t('table.lastSaleUnread')).replace(/ /g, '\u00a0'),
        ]
          .filter(Boolean)
          .join(' · ')
  return (
    <tr
      role="row"
      className={cn(
        'relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-t border-border py-3 md:table-row',
        hija && 'pl-6',
      )}
    >
      <th
        scope="row"
        role="rowheader"
        className={cn('contents text-left font-normal md:relative md:table-cell md:py-3', hija && 'md:pl-6')}
      >
        <div className={cn('order-1 flex min-w-0 flex-wrap items-center gap-x-2 wrap-anywhere', !hija && 'font-semibold')}>
          {nombre}
          {etiqueta && (
            <Badge variant="outline" className="px-2 py-0 font-normal">
              {etiqueta}
            </Badge>
          )}
        </div>
        <div className={cn('order-3 text-xs text-muted-foreground', nivel === 'negocio' && 'pl-6')}>
          {aviso && (
            <p className="flex items-start gap-1 font-medium text-destructive">
              <TriangleAlert aria-hidden className="mt-0.5 h-3 w-3 shrink-0" />
              {aviso}
            </p>
          )}
          {siempre}
          {enElTelefono && <span className="md:hidden">{`${siempre && ' · '}${enElTelefono}`}</span>}
        </div>
      </th>
      <td role="cell" className="contents md:table-cell md:px-3">
        <div className={cn('order-2 whitespace-nowrap text-right tabular-nums md:text-left', !hija && 'font-semibold')}>
          {current ? f.dinero(current.netSales, currency) : t('nd')}
        </div>
        <div aria-hidden className="order-5 col-span-2 mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className={cn('h-full rounded-full', hija ? 'bg-muted-foreground' : 'bg-primary')}
            style={{ width: `${tope > 0 ? Math.max(0, ((current?.netSales ?? 0) / tope) * 100) : 0}%` }}
          />
        </div>
      </td>
      <td role="cell" className="order-4 justify-self-end whitespace-nowrap md:table-cell md:px-3">
        {/* Encima de lo tocable sólo si no hay con qué comparar: ahí la insignia lo explica al pasar el cursor. */}
        <div className={cn('w-fit', !compare && 'relative')}>
          <PanelChange actual={current?.netSales} anterior={compare?.netSales} />
        </div>
      </td>
      <td role="cell" className={NUMERO}>
        {current ? f.numero(current.transactions) : '—'}
      </td>
      <td role="cell" className={NUMERO}>
        {current ? f.dinero(current.averageSale, currency) : '—'}
      </td>
      <td role="cell" className={cn(NUMERO, 'pr-0')}>
        {ultima ?? t('nd')}
      </td>
    </tr>
  )
}
