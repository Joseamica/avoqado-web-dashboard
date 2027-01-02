import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { KeepScroll } from '@/components/KeepScroll'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useWorkOrderSettings } from '@/hooks/use-work-orders'
import type { AjustesVista } from '@/types/workOrder'
import { PaginaNoDisponible } from './components/PaginaNoDisponible'
import { Cargando } from './components/SinEncargos'
import { CotizadorModal } from './cotizador/CotizadorModal'
import { ListaDeEncargos } from './lista/ListaDeEncargos'
import { Tablero } from './tablero/Tablero'

const PESTANAS = { lista: 'list', tablero: 'board' } as const
type Pestana = keyof typeof PESTANAS

/** Encargos: la lista y el tablero. Con la función apagada en la sucursal, lo que ya existe se sigue viendo y moviendo; sólo no se crea. */
export default function WorkOrdersPage() {
  const { t } = useTranslation('workOrders')
  const { venueId } = useCurrentVenue()
  const ajustes = useWorkOrderSettings(venueId ?? undefined)
  if (ajustes.isLoading) return <Cargando />
  if (ajustes.data?.available !== true) return <PaginaNoDisponible query={ajustes} detalle={t('detail.unavailable')} />
  return <Encargos key={venueId} venueId={venueId!} ajustes={ajustes.data} />
}

function Encargos({ venueId, ajustes }: { venueId: string; ajustes: AjustesVista }) {
  const { t } = useTranslation('workOrders')
  const { fullBasePath } = useCurrentVenue()
  const { can } = useAccess()
  const { search, hash } = useLocation()
  const navigate = useNavigate()
  const [creando, setCreando] = useState(false)
  const pestana: Pestana = hash === '#tablero' ? 'tablero' : 'lista'
  const crear = ajustes.enabled && can('work-orders:manage') ? () => setCreando(true) : undefined

  return (
    <div className="flex w-full flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <PageTitleWithInfo title={t('list.title')} className="text-2xl font-bold text-foreground" />
        {crear && (
          <Button type="button" onClick={crear} data-tour="work-order-new">
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('list.new')}
          </Button>
        )}
      </header>

      {!ajustes.enabled && (
        <div role="note" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-input bg-muted/40 p-4">
          <div>
            <p className="font-medium">{t('list.off.title')}</p>
            <p className="text-sm text-muted-foreground">{t('list.off.description')}</p>
          </div>
          {can('work-orders:configure') && (
            <Button variant="outline" size="sm" asChild>
              <Link to={`${fullBasePath}/settings/work-orders`}>{t('list.off.link')}</Link>
            </Button>
          )}
        </div>
      )}

      <Tabs value={pestana} onValueChange={v => navigate({ search, hash: v }, { replace: true, preventScrollReset: true })}>
        <TabsList className="rounded-full border border-border bg-muted/60 px-1 py-1">
          {(Object.keys(PESTANAS) as Pestana[]).map(v => (
            <TabsTrigger
              key={v}
              value={v}
              className="rounded-full data-[state=active]:bg-foreground data-[state=active]:text-background"
              data-tour={`work-orders-tab-${v}`}
            >
              {t(`list.tabs.${PESTANAS[v]}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="lista" className="mt-4">
          <ListaDeEncargos venueId={venueId} ajustes={ajustes} onCrear={crear} />
        </TabsContent>
        <TabsContent value="tablero" className="mt-4">
          <Tablero venueId={venueId} ajustes={ajustes} onCrear={crear} />
        </TabsContent>
      </Tabs>
      <KeepScroll />

      <CotizadorModal
        venueId={venueId}
        ficha={null}
        open={creando}
        onClose={() => setCreando(false)}
        onGuardada={({ id }, siguiente) => {
          setCreando(false)
          navigate(
            `${fullBasePath}/work-orders/${id}`,
            siguiente && { state: siguiente === 'mandar' ? { mandar: true } : { fallo: siguiente } },
          )
        }}
      />
    </div>
  )
}
