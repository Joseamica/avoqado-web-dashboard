import { useQueryClient } from '@tanstack/react-query'
import { Smartphone } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import MultipleSelector, { type Option } from '@/components/multi-selector'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { esSinPermiso } from '@/lib/reintentoSinPermiso'
import { cn } from '@/lib/utils'
import { searchLinkableProducts } from '@/services/menu.service'
import type { CajaQueNoAplica } from '@/types/customer'

import { PRODUCTOS_POR_PAGINA, type CatalogoDeSellos } from './useCatalogoDeSellos'

/**
 * Selector de productos con búsqueda en el SERVIDOR. `comoPremio`: elige UNO (elegir otro cambia el elegido, no suma) y lo que se vende
 * por peso sale atenuado y no se deja elegir: el SERVIDOR lo rechaza como premio. Para dar sello sí sirve.
 */
function BuscadorDeProductos({
  venueId,
  catalogo,
  ids,
  onChange,
  comoPremio,
  label,
  placeholder,
}: {
  venueId: string
  catalogo: CatalogoDeSellos
  ids: string[]
  onChange: (ids: string[]) => void
  comoPremio?: boolean
  /** Nombre del campo para quien usa lector de pantalla (el visible está en el encabezado de su bloque). */
  label: string
  placeholder: string
}) {
  const { t } = useTranslation('loyalty')
  const queryClient = useQueryClient()
  const [estado, setEstado] = useState<'vacia' | 'error' | null>(null)
  const [totalSiHayMas, setTotalSiHayMas] = useState<number | null>(null)
  const { etiquetaDeProducto, recordar } = catalogo

  const value = useMemo<Option[]>(() => ids.map(x => ({ value: x, label: etiquetaDeProducto(x) })), [ids, etiquetaDeProducto])

  const buscar = async (texto: string): Promise<Option[]> => {
    const termino = texto.trim()
    try {
      const pagina = await queryClient.fetchQuery({
        queryKey: ['stamp-product-search', venueId, termino],
        queryFn: () => searchLinkableProducts(venueId, { search: termino || undefined, limit: PRODUCTOS_POR_PAGINA }),
        staleTime: 30_000,
      })
      setEstado(pagina.data.length === 0 ? 'vacia' : null)
      setTotalSiHayMas(pagina.hasMore ? pagina.total : null)
      return pagina.data.map((p): Option =>
        comoPremio && p.blockedReason === 'SOLD_BY_WEIGHT'
          ? { value: p.id, label: t('card.program.byWeightOption', { name: p.name }), disable: true }
          : { value: p.id, label: p.name },
      )
    } catch {
      // Un fallo no es «no hay nada»: se dice aparte, y el selector nunca se queda cargando.
      setEstado('error')
      setTotalSiHayMas(null)
      return []
    }
  }

  return (
    <div className="space-y-1">
      <MultipleSelector
        value={value}
        onChange={elegidas => {
          const quedan = comoPremio ? elegidas.slice(-1) : elegidas
          // Sólo se recuerda lo recién elegido: las fichas viejas pueden traer «Cargando…» o «ya no existe», que no son nombres.
          recordar(quedan.filter(o => !ids.includes(o.value)))
          onChange(quedan.map(o => o.value))
        }}
        onSearch={buscar}
        delay={300}
        triggerSearchOnFocus
        placeholder={placeholder}
        loadingIndicator={<p className="px-3 py-2 text-sm text-muted-foreground">{t('card.program.searching')}</p>}
        footer={
          totalSiHayMas === null ? undefined : (
            <p className="px-3 py-2 text-xs text-muted-foreground">
              {t('card.program.searchMore', { count: PRODUCTOS_POR_PAGINA, total: totalSiHayMas })}
            </p>
          )
        }
        commandProps={{ label }}
        inputProps={{ onBlur: () => setEstado(null) }}
      />
      {estado && (
        <p role="status" className={cn('text-xs', estado === 'error' ? 'text-destructive' : 'text-muted-foreground')}>
          {t(estado === 'error' ? 'card.program.searchFailed' : 'card.program.searchEmpty')}
        </p>
      )}
    </div>
  )
}

export function QueDaSello({
  venueId,
  catalogo,
  productIds,
  categoryIds,
  onProductsChange,
  onCategoriesChange,
  vendePaquetes,
}: {
  venueId: string
  catalogo: CatalogoDeSellos
  productIds: string[]
  categoryIds: string[]
  onProductsChange: (ids: string[]) => void
  onCategoriesChange: (ids: string[]) => void
  /** El negocio vende paquetes y la tarjeta de sellos está prendida: se dice si la llegada a una clase pagada con paquete suma. */
  vendePaquetes: boolean
}) {
  const { t } = useTranslation('loyalty')
  const { categorias, categoriasQuery, etiquetaDeCategoria } = catalogo

  const opciones = useMemo<Option[]>(() => categorias.map(c => ({ value: c.id, label: c.name })), [categorias])
  const value = useMemo<Option[]>(
    () => categoryIds.map(x => ({ value: x, label: etiquetaDeCategoria(x) })),
    [categoryIds, etiquetaDeCategoria],
  )
  const vacio = productIds.length === 0 && categoryIds.length === 0

  return (
    <div className="mt-4 space-y-3" data-tour="stamp-earn-rules">
      <div>
        <Label className="text-sm">{t('card.program.earnTitle')}</Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{t(vacio ? 'card.program.earnAll' : 'card.program.earnSome')}</p>
        {vendePaquetes && (
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t(vacio ? 'card.program.earnArrivalAll' : 'card.program.earnArrivalSome')}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <Label className="text-sm font-normal">{t('card.program.earnProducts')}</Label>
        <BuscadorDeProductos
          venueId={venueId}
          catalogo={catalogo}
          ids={productIds}
          onChange={onProductsChange}
          label={t('card.program.earnProductsLabel')}
          placeholder={t('card.program.earnProductsPlaceholder')}
        />
      </div>

      <div className="space-y-2">
        <Label className="text-sm font-normal">{t('card.program.earnCategories')}</Label>
        <AvisoDeCarga query={categoriasQuery} hayDatos={categoriasQuery.data !== undefined} />
        <MultipleSelector
          value={value}
          options={opciones}
          onChange={elegidas => onCategoriesChange(elegidas.map(o => o.value))}
          placeholder={t('card.program.earnCategoriesPlaceholder')}
          commandProps={{ label: t('card.program.earnCategoriesLabel') }}
        />
      </div>
    </div>
  )
}

export type DestinoDelPremio = 'PRODUCT' | 'CATEGORY'

export function QueSeRegala({
  venueId,
  catalogo,
  destino,
  onDestinoChange,
  productId,
  onProductChange,
  categoryId,
  onCategoryChange,
  label,
  onLabelChange,
  sinElegir,
  falta,
  archivado,
}: {
  venueId: string
  catalogo: CatalogoDeSellos
  destino: DestinoDelPremio
  onDestinoChange: (d: DestinoDelPremio) => void
  productId: string | null
  onProductChange: (id: string | null) => void
  categoryId: string | null
  onCategoryChange: (id: string | null) => void
  label: string
  onLabelChange: (texto: string) => void
  /** Hoy no hay nada elegido: el programa regala «lo más caro de la cuenta». */
  sinElegir: boolean
  /** Se intentó guardar así con el programa prendido: el servidor no lo acepta. */
  falta: boolean
  /** Lo elegido ya no existe o ya no se vende: se avisa que hay que cambiarlo para que el premio se pueda canjear (no bloquea guardar). */
  archivado: boolean
}) {
  const { t } = useTranslation('loyalty')
  const { categorias, categoriasQuery, etiquetaDeCategoria, nombreDeProducto } = catalogo
  // Las categorías no cargaron (no es lo mismo que «no hay»): se dice y se deja reintentar. Mientras llegan, tampoco hay desplegable vacío.
  const fallaronLasCategorias = categoriasQuery.data === undefined && falloDeCarga(categoriasQuery)
  const cargandoLasCategorias = categoriasQuery.data === undefined && !fallaronLasCategorias
  const hayQueElegir = categorias.length > 0 || !!categoryId

  // Sólo se sugiere cuando ya se sabe cómo se llama lo que se regala: sin nombre no hay texto que proponer.
  const nombre =
    destino === 'PRODUCT'
      ? productId
        ? nombreDeProducto(productId)
        : undefined
      : categoryId
        ? categorias.find(c => c.id === categoryId)?.name
        : undefined
  const idsDelPremio = useMemo(() => (productId ? [productId] : []), [productId])
  const sugerencia = !label.trim() && nombre ? t('card.program.rewardLabelSuggestion', { name: nombre }) : null

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-input p-3" data-tour="stamp-reward-target">
      <Label className="text-sm">{t('card.program.rewardWhat')}</Label>
      <div className="flex flex-wrap gap-2">
        {(['PRODUCT', 'CATEGORY'] as const).map(d => (
          <button
            key={d}
            type="button"
            aria-pressed={destino === d}
            onClick={() => onDestinoChange(d)}
            className={cn(
              'cursor-pointer rounded-lg border px-3 py-1.5 text-sm transition-colors',
              destino === d ? 'border-primary bg-primary/10 text-foreground' : 'border-input text-muted-foreground hover:bg-accent',
            )}
          >
            {t(`card.program.rewardTargets.${d}`)}
          </button>
        ))}
      </div>

      {destino === 'PRODUCT' ? (
        <BuscadorDeProductos
          venueId={venueId}
          catalogo={catalogo}
          ids={idsDelPremio}
          onChange={ids => onProductChange(ids[0] ?? null)}
          comoPremio
          label={t('card.program.rewardProductLabel')}
          placeholder={t('card.program.rewardProductPlaceholder')}
        />
      ) : (
        <div className="space-y-1">
          {hayQueElegir && (
            <Select name="stampRewardCategory" value={categoryId ?? ''} onValueChange={v => onCategoryChange(v || null)}>
              <SelectTrigger aria-label={t('card.program.rewardWhat')}>
                <SelectValue placeholder={t('card.program.rewardCategoryPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {categorias.map(c => (
                  <SelectItem key={c.id} value={c.id}>
                    {etiquetaDeCategoria(c.id)}
                  </SelectItem>
                ))}
                {/* Una categoría guardada que ya no está en la lista se ve (y se cambia), no desaparece. */}
                {categoryId && !categorias.some(c => c.id === categoryId) && (
                  <SelectItem value={categoryId}>{etiquetaDeCategoria(categoryId)}</SelectItem>
                )}
              </SelectContent>
            </Select>
          )}
          {fallaronLasCategorias && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{t(esSinPermiso(categoriasQuery.error) ? 'card.program.categoriesForbidden' : 'card.program.categoriesFailed')}</span>
              <BotonReintentar query={categoriasQuery} />
            </div>
          )}
          {!hayQueElegir && cargandoLasCategorias && <p className="text-xs text-muted-foreground">{t('card.program.categoriesLoading')}</p>}
          {!hayQueElegir && !fallaronLasCategorias && !cargandoLasCategorias && (
            <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-foreground">{t('card.program.categoriesEmpty')}</p>
          )}
          {hayQueElegir && <p className="text-xs text-muted-foreground">{t('card.program.rewardCategoryHint')}</p>}
        </div>
      )}

      {falta ? (
        <p role="alert" className="text-xs text-destructive">
          {t('card.program.rewardRequired')}
        </p>
      ) : archivado ? (
        // Un aviso, no un candado: explica la consecuencia y deja guardar y apagar.
        <p role="status" className="rounded-md bg-muted/50 px-3 py-2 text-xs text-foreground">
          {t(destino === 'PRODUCT' ? 'card.program.productArchivedHint' : 'card.program.categoryGoneHint')}
        </p>
      ) : (
        sinElegir && <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-foreground">{t('card.program.rewardLegacy')}</p>
      )}

      {sugerencia && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{t('card.program.rewardLabelSuggestLead')}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => onLabelChange(sugerencia)}>
            {t('card.program.rewardLabelUse', { text: sugerencia })}
          </Button>
        </div>
      )}
    </div>
  )
}

/** La versión de ANDROID y WINDOWS que trae la caja nueva de la tarjeta de sellos. iOS todavía no la tiene (va después). */
const VERSION_DE_LA_CAJA_NUEVA = '2.25.70'
const CAJAS_A_LA_VISTA = 5

/**
 * D1b (hz:ca384958:D2): una caja anterior regala lo más caro de la cuenta y le dice al cliente que suma sello aunque no sume. Se avisa
 * junto al selector con la lista que manda el SERVIDOR; sin lista (`null`: no la pudo leer; ausente: un SERVIDOR anterior), el aviso
 * general. Con la lista vacía, nada: todas sus cajas ya lo aplican.
 */
export function CajasQueNoAplican({ cajas }: { cajas: CajaQueNoAplica[] | null | undefined }) {
  const { t } = useTranslation('loyalty')
  if (cajas == null) {
    return (
      <p role="status" className="rounded-md bg-muted/50 px-3 py-2 text-xs text-foreground">
        {t('card.program.outdated.general', { version: VERSION_DE_LA_CAJA_NUEVA })}
      </p>
    )
  }
  if (cajas.length === 0) return null
  const titulo = t('card.program.outdated.title', { count: cajas.length })
  const hayIos = cajas.some(c => c.platform === 'POS_IOS')
  const hayAndroidOWindows = cajas.some(c => c.platform !== 'POS_IOS')
  return (
    <div role="status" aria-label={titulo} className="rounded-xl border border-input bg-muted/40 p-3 text-xs">
      <div className="flex items-center gap-2 font-medium text-foreground">
        <Smartphone className="h-4 w-4 text-muted-foreground" aria-hidden />
        {titulo}
      </div>
      <p className="mt-1 text-muted-foreground">{t('card.program.outdated.consequence')}</p>
      <ul className="mt-2 space-y-1">
        {cajas.slice(0, CAJAS_A_LA_VISTA).map((caja, i) => (
          <li key={`${caja.name}-${i}`} className="flex flex-wrap justify-between gap-x-3">
            <span className="text-foreground">{caja.name}</span>
            <span className="text-muted-foreground">
              {t('card.program.outdated.device', {
                platform: t(`card.program.outdated.platform.${caja.platform}`, { defaultValue: caja.platform }),
                version: caja.appVersion ?? t('card.program.outdated.unknownVersion'),
              })}
            </span>
          </li>
        ))}
      </ul>
      {cajas.length > CAJAS_A_LA_VISTA && (
        <p className="mt-1 text-muted-foreground">{t('card.program.outdated.more', { count: cajas.length - CAJAS_A_LA_VISTA })}</p>
      )}
      {hayAndroidOWindows && (
        <p className="mt-2 text-foreground">{t('card.program.outdated.updateAndroid', { version: VERSION_DE_LA_CAJA_NUEVA })}</p>
      )}
      {hayIos && <p className="mt-1 text-foreground">{t('card.program.outdated.iosPending')}</p>}
    </div>
  )
}
