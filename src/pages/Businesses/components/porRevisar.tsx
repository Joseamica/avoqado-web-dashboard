import type { TFunction } from 'i18next'
import { ArrowRight, ChevronDown } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { DestinoEnSucursal, FiltrosDelDestino } from '@/hooks/useOpenVenue'
import { cn } from '@/lib/utils'
import type { PanelDeNegocios, PanelReviewItem } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'
import { esAjena, negocioDe } from '../panelData'
import { VenueLink, type AbrirSucursal } from './VenueLink'

export const ENLACE =
  'inline-flex min-h-10 cursor-pointer items-center gap-1.5 self-start rounded-md text-sm font-semibold hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:min-h-7'

type Agotados = Extract<PanelReviewItem, { type: 'PRODUCTS_OUT' | 'SUPPLIES_OUT' }>
const esAgotados = (a: PanelReviewItem): a is Agotados => a.type === 'PRODUCTS_OUT' || a.type === 'SUPPLIES_OUT'

/** Un renglón por aviso; tres sucursales o más con lo mismo agotado van en uno, donde iba la primera. */
export const enRenglones = (items: PanelReviewItem[]) =>
  items.flatMap((a): (PanelReviewItem | Agotados[])[] => {
    const iguales = esAgotados(a) ? items.filter((b): b is Agotados => b.type === a.type) : []
    if (iguales.length < 3) return [a]
    return iguales[0] === a ? [iguales] : []
  })

/**
 * Las frases que el SERVIDOR manda por correo y a la IA (`negocios/porRevisar/frases.ts`): si cambia una, cambia la otra. Sólo aquí las
 * cancelaciones y los reembolsos dicen su día: el panel está en «Hoy» y son de ayer.
 */
function frase(a: PanelReviewItem, moneda: string, f: FormatosDelPanel, t: TFunction<'businesses'>): string {
  const importe = 'amount' in a ? f.dinero(Math.abs(a.amount), moneda) : ''
  const dia = 'day' in a ? f.diaDelMes(a.day) : ''
  const cuando = f.deHoy ? t('review.yesterday') : t('review.onDay', { dia })
  const deLaCaja = 'registerName' in a ? a.registerName : null
  // La principal llega en español: se llama como en el corte que abre. En las demás, el nombre puede traer ya la palabra: «Caja 2».
  const conNombre =
    deLaCaja === 'Caja principal' ? t('review.mainRegister') : t('review.register', { nombre: deLaCaja?.replace(/^caja\s+/i, '') })
  const caja = deLaCaja ? conNombre : null
  switch (a.type) {
    case 'CASH_SHORT_AGAIN':
      return t('review.shortAgain', { caja: caja ?? t('review.theRegister'), veces: a.times, importe, cuando })
    case 'CASH_SHORT_BY_FLOAT':
      return t('review.shortByFloat', { caja: caja ?? t('review.yourRegister'), importe })
    case 'CASH_DIFFERENCE':
      return t(a.amount < 0 ? 'review.short' : 'review.over', { caja: caja ?? t('review.theRegister'), importe, dia })
    case 'CASH_NOT_COUNTED':
      return t(f.deHoy ? 'review.notCounted' : 'review.notCountedPast', { caja: caja ?? t('review.theRegister'), dia })
    case 'PRODUCTS_OUT':
      return t('review.productsOut', { count: a.count, cuantos: f.numero(a.count) })
    case 'SUPPLIES_OUT':
      return t('review.suppliesOut', { count: a.count, cuantos: f.numero(a.count) })
  }
  let que = t('review.refunds', { count: a.count })
  if (a.type === 'VOIDS') {
    const { kinds } = a
    const tipos = (['cancelled', 'voided', 'comped', 'discounted'] as const).filter(k => kinds[k] > 0)
    // Una venta puede estar en dos tipos: entonces primero se dice cuántas ventas son.
    const seEnciman = tipos.reduce((suma, k) => suma + kinds[k], 0) > a.count
    const lista = f.lista(
      tipos.map(
        (k, i) => `${i || seEnciman ? kinds[k] : t('review.sales', { count: kinds[k] })} ${t(`review.kinds.${k}`, { count: kinds[k] })}`,
      ),
    )
    que = seEnciman ? t('review.inSales', { ventas: t('review.sales', { count: a.count }), tipos: lista }) : lista
  }
  const sinNombre = a.type === 'VOIDS' ? 'review.sameSession' : 'review.noSession'
  // Un nombre como «Luis P.» ya trae su punto.
  return t(a.staffName ? 'review.withSession' : sinNombre, { que, importe, nombre: a.staffName, cuando }).replace(/\.\.$/, '.')
}

/** A dónde se va a revisar. Actividad no trae los descuentos de mostrador ni las cortesías dadas como descuento: salen en su reporte. */
function destinos(a: PanelReviewItem): { a: DestinoEnSucursal; filtros?: FiltrosDelDestino; texto: string }[] {
  if (esAgotados(a)) {
    const producto = a.type === 'PRODUCTS_OUT'
    return [
      {
        a: producto ? 'productos' : 'insumos',
        filtros: { existencia: 'agotados' },
        texto: producto ? 'review.seeProducts' : 'review.seeSupplies',
      },
    ]
  }
  if ('sessionId' in a) return [{ a: 'caja', filtros: { sesion: a.sessionId }, texto: 'review.seeShift' }]
  if (!a.activity) return []
  const actividad = {
    a: 'actividad' as const,
    filtros: { dia: a.day, ...(a.staffId && { persona: a.staffId }) },
    texto: 'review.seeActivity',
  }
  if (a.type === 'REFUNDS') return [actividad]
  const { discounted, cancelled, voided, comped } = a.kinds
  return [
    ...(cancelled + voided + comped > 0 ? [actividad] : []),
    ...(discounted + comped > 0 ? [{ a: 'descuentos' as const, texto: 'review.seeDiscounts' }] : []),
  ]
}

interface Contexto {
  panel: PanelDeNegocios
  f: FormatosDelPanel
  t: TFunction<'businesses'>
  onOpenVenue?: AbrirSucursal
}

/** Lo que dice el renglón de un aviso, o el de varias sucursales con lo mismo agotado. */
export function avisoPorRevisar(a: PanelReviewItem | Agotados[], { panel, f, t, onOpenVenue }: Contexto) {
  if (Array.isArray(a)) {
    const titulo = t(a[0].type === 'PRODUCTS_OUT' ? 'review.manyProductsOut' : 'review.manySuppliesOut', { cuantas: f.numero(a.length) })
    return {
      type: a[0].type,
      // Propia: si al refrescar cambia de lugar, sigue abierto y no pierde el foco.
      llave: a[0].type,
      titulo,
      accion: (
        <Collapsible>
          <CollapsibleTrigger className={cn(ENLACE, 'group')}>
            {t('alerts.seeWhich')} <span className="sr-only">{titulo}</span>
            <ChevronDown aria-hidden className="h-3.5 w-3.5 transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent asChild>
            <ul>
              {a.map(uno => {
                const aviso = avisoPorRevisar(uno, { panel, f, t, onOpenVenue })
                return (
                  <li key={uno.venueId} className="flex flex-wrap items-center gap-x-3">
                    <span>{[aviso.titulo, aviso.negocio, aviso.texto].filter(Boolean).join(' · ')}</span>
                    {aviso.accion}
                  </li>
                )
              })}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      ),
    }
  }
  const venue = panel.venues.find(v => v.venueId === a.venueId)
  const titulo = venue?.name ?? t('alerts.unknownVenue')
  return {
    type: a.type,
    llave: undefined,
    titulo,
    negocio: negocioDe(panel, venue?.organizationId),
    texto: frase(a, venue?.currency ?? 'MXN', f, t),
    accion: (
      <div className="flex flex-wrap gap-x-4">
        {destinos(a).map(d => (
          <VenueLink
            key={d.a}
            venue={venue}
            destino={d.a}
            filtros={d.filtros}
            ajena={esAjena(panel, a.venueId)}
            onOpenVenue={onOpenVenue}
            className={ENLACE}
          >
            {t(d.texto)} <span className="sr-only">{titulo}</span>
            <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </VenueLink>
        ))}
      </div>
    ),
  }
}
