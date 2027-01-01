import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { Check, ChevronRight, ChevronsUpDown, Layers, type LucideIcon } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar'
import { useAuth } from '@/context/AuthContext'
import { useMyBusinesses } from '@/hooks/useMyBusinesses'
import { useOpenVenue } from '@/hooks/useOpenVenue'
import { tituloDeTodas } from '@/lib/document-title'
import { cn, includesNormalized } from '@/lib/utils'
import type { Venue } from '@/types'
import { VenueStatus } from '@/types/superadmin'

/** Las que enseña un negocio desplegado antes de «y N más»: así los otros negocios quedan a la mano. */
const PRIMERAS = 5

/** Lo que encuentra el buscador en una sucursal. */
const palabras = ({ name, city, organization }: Venue) => [name, city ?? '', organization?.name ?? '']

/** Por qué una sucursal no opera, con las palabras del panel. */
const NO_OPERA: Partial<Record<string, string>> = {
  [VenueStatus.SUSPENDED]: 'businesses:table.suspended',
  [VenueStatus.ADMIN_SUSPENDED]: 'businessSwitcher.adminSuspended',
  [VenueStatus.CLOSED]: 'businesses:table.closed',
}

interface BusinessSwitcherProps {
  /** Lo que dice el botón: el lugar donde está la persona. */
  children: ReactNode
  className?: string
  /** El negocio y la sucursal donde está: ese negocio sale primero y desplegado. */
  orgId?: string
  venueSlug?: string
  /** Estando ya en una sucursal, cómo se cambia a otra. Sin él, se abre su Inicio. */
  onVenue?: (venue: Venue) => unknown
  /** Renglones propios de quien lo usa, al final. */
  extra?: ReactNode
}

/** El selector de quien tiene varias sucursales: todos sus negocios, cada negocio y cada sucursal, con buscador. */
export function BusinessSwitcher({ children, className, orgId, venueSlug, onVenue, extra }: BusinessSwitcherProps) {
  const { t } = useTranslation('sidebar')
  const { user, isLoading } = useAuth()
  const { isMobile, setOpenMobile } = useSidebar()
  const { negocios, otras } = useMyBusinesses()
  const abrirSucursal = useOpenVenue()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [desplegados, setDesplegados] = useState<Record<string, 'primeras' | 'todas' | undefined>>({})

  const entry = user?.businessPanel?.entry
  // Con un solo negocio, «Todas mis sucursales» ya es su renglón.
  const sinRenglon = negocios.length === 1 && entry?.kind === 'ORGANIZATION'
  const suyas = negocios.reduce((n, negocio) => n + negocio.venues.length, 0)
  const deArriba = [
    // Con otro negocio que todavía no vende no sale: contaría las de los dos y abriría sólo uno.
    sinRenglon && {
      to: `/organizations/${entry.organizationId}`,
      name: t('businesses:title.one'),
      count: suyas,
      tour: 'all-business-venues',
    },
    (entry?.kind === 'ALL' || user?.zonePanel) && {
      to: '/my-businesses',
      name: t(tituloDeTodas(user)),
      count: user?.zonePanel?.venues ?? suyas,
      tour: 'all-my-venues',
    },
  ].filter(renglon => !!renglon)
  const buscando = texto.trim() !== ''
  const enOrden = [...negocios].sort((a, b) => Number(b.id === orgId) - Number(a.id === orgId))
  const sePliegan = !buscando && negocios.length > 1

  const alternar = (abre: boolean) => {
    setAbierto(abre)
    setTexto('')
    setDesplegados(orgId ? { [orgId]: 'primeras' } : {})
  }
  const cerrar = () => {
    alternar(false)
    if (isMobile) setOpenMobile(false)
  }
  const ir = (to: string) => {
    cerrar()
    if (to !== pathname) navigate(to)
  }
  /** Flecha derecha despliega el negocio marcado, izquierda lo pliega; con texto escrito, mueven el cursor. */
  const conFlechas = ({ key, currentTarget }: KeyboardEvent) => {
    if (texto || (key !== 'ArrowRight' && key !== 'ArrowLeft')) return
    const marcado = currentTarget.querySelector('[cmdk-item][aria-selected="true"]')?.getAttribute('data-value')
    const id = negocios.find(n => marcado === `negocio-${n.id}`)?.id
    if (id) setDesplegados(antes => ({ ...antes, [id]: key === 'ArrowRight' ? (antes[id] ?? 'primeras') : undefined }))
  }
  const elegir = async (venue: Venue) => {
    await (onVenue ? onVenue(venue) : abrirSucursal(venue.slug))
    cerrar()
  }

  const sucursal = (venue: Venue) => {
    const actual = venue.slug === venueSlug
    const motivo = NO_OPERA[venue.status ?? '']
    const negocio = venue.organization?.name
    const detalle = [buscando && negocio, motivo && t(motivo)].filter(Boolean).join(' · ')
    return (
      <CommandItem
        key={venue.id}
        value={`sucursal-${venue.slug}`}
        keywords={palabras(venue)}
        onSelect={() => elegir(venue)}
        disabled={isLoading || venue.status === VenueStatus.CLOSED} // el SERVIDOR no deja entrar a una cerrada
        aria-current={actual ? 'page' : undefined}
        className={cn('min-h-10 cursor-pointer', !sinRenglon && !otras.includes(venue) && 'pl-12', actual && 'font-medium')}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate">{venue.name}</span>
          {detalle && <span className="block truncate text-xs font-normal text-muted-foreground">{detalle}</span>}
        </span>
        {actual && <Check aria-hidden />}
      </CommandItem>
    )
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <Popover open={abierto} onOpenChange={alternar} modal>
          <PopoverTrigger asChild>
            <SidebarMenuButton
              size="lg"
              disabled={isLoading}
              data-tour="business-switcher"
              className={cn(
                'h-auto! cursor-pointer data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground',
                className,
              )}
            >
              {children}
            </SidebarMenuButton>
          </PopoverTrigger>
          <PopoverContent
            className={cn('p-0', isMobile ? 'w-[calc(100vw-2rem)]' : 'w-[340px]')}
            align="start"
            side={isMobile ? 'bottom' : 'right'}
            sideOffset={8}
          >
            <Command
              defaultValue={venueSlug ? `sucursal-${venueSlug}` : deArriba.some(r => r.to === pathname) ? pathname : `negocio-${orgId}`}
              onKeyDown={conFlechas}
              filter={(_, busca, suyas) => (includesNormalized((suyas ?? []).join(' '), busca.trim()) ? 1 : 0)}
            >
              <CommandInput placeholder={t('businessSwitcher.search')} value={texto} onValueChange={setTexto} />
              <CommandList className="max-h-[min(70vh,600px)]">
                <CommandEmpty>{t('businessSwitcher.noResults')}</CommandEmpty>

                {deArriba.length > 0 && (
                  <CommandGroup>
                    {deArriba.map(({ to, name, count, tour }) => (
                      <CommandItem
                        key={to}
                        value={to}
                        keywords={[name]}
                        onSelect={() => ir(to)}
                        aria-current={pathname === to ? 'page' : undefined}
                        data-tour={tour}
                        className="cursor-pointer gap-3 py-2"
                      >
                        <Cuadro icon={Layers} />
                        <DosRenglones titulo={name} detalle={t('businesses:table.venues', { count })} />
                        {pathname === to && <Check aria-hidden />}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}
                {deArriba.length > 0 && !buscando && <CommandSeparator />}

                {enOrden.map(({ id, name, venues }) => {
                  const cuantas = sinRenglon || negocios.length === 1 ? 'todas' : desplegados[id]
                  const seVen =
                    buscando || cuantas === 'todas' || venues.length <= PRIMERAS + 1
                      ? venues
                      : venues.filter((v, i) => i < PRIMERAS || v.slug === venueSlug)
                  const escondidas = venues.filter(v => !seVen.includes(v))
                  const siguiente = escondidas.find(v => v.status !== VenueStatus.CLOSED) ?? escondidas[0]
                  const aqui = pathname.startsWith(`/organizations/${id}`)
                  return (
                    <CommandGroup key={id}>
                      {!sinRenglon && (
                        <div className="flex items-center">
                          <CommandItem
                            value={`negocio-${id}`}
                            keywords={[name]}
                            onSelect={() => ir(`/organizations/${id}`)}
                            aria-current={aqui ? 'page' : undefined}
                            aria-expanded={sePliegan ? !!cuantas : undefined}
                            className="min-w-0 flex-1 cursor-pointer gap-3 py-2"
                          >
                            <Avatar className="size-8 rounded-lg">
                              <AvatarFallback className="rounded-lg text-xs font-medium">
                                {name.charAt(0).toLocaleUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <DosRenglones titulo={name} detalle={t('businesses:table.venues', { count: venues.length })} />
                            {aqui && <Check aria-hidden />}
                          </CommandItem>
                          {sePliegan && (
                            <button
                              type="button"
                              aria-expanded={!!cuantas}
                              aria-label={t(cuantas ? 'businessSwitcher.hideVenues' : 'businessSwitcher.showVenues', { name })}
                              onClick={() => setDesplegados(antes => ({ ...antes, [id]: cuantas ? undefined : 'primeras' }))}
                              onKeyDown={e => e.key === 'Enter' && e.stopPropagation()} // si no, la lista abre el renglón marcado
                              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <ChevronRight aria-hidden className={cn('size-4 transition-transform', cuantas && 'rotate-90')} />
                            </button>
                          )}
                        </div>
                      )}
                      {(buscando || cuantas) && [
                        ...seVen.map(sucursal),
                        // Es el renglón de la siguiente sucursal que se puede abrir (misma `key` y `value`): al desplegar sigue marcado, ya
                        // con su nombre. Y con sus `keywords`: cmdk sólo las vuelve a leer si cambia `value`, y sin ellas no la encuentra.
                        siguiente && (
                          <CommandItem
                            key={siguiente.id}
                            value={`sucursal-${siguiente.slug}`}
                            keywords={palabras(siguiente)}
                            onSelect={() => setDesplegados(antes => ({ ...antes, [id]: 'todas' }))}
                            className="min-h-10 cursor-pointer pl-12 text-muted-foreground"
                          >
                            {t('businessSwitcher.more', { count: escondidas.length })}
                          </CommandItem>
                        ),
                      ]}
                    </CommandGroup>
                  )
                })}

                {otras.length > 0 && (
                  <CommandGroup heading={negocios.length > 0 && t('businessSwitcher.otherVenues')}>{otras.map(sucursal)}</CommandGroup>
                )}
                {extra}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

/** Lo que dice el botón fuera de una sucursal. */
export function SwitcherPlace({ icon, title, subtitle }: { icon: LucideIcon; title: string; subtitle: string }) {
  return (
    <>
      <Cuadro icon={icon} />
      <DosRenglones titulo={title} detalle={subtitle} />
      <ChevronsUpDown aria-hidden className="text-muted-foreground" />
    </>
  )
}

const Cuadro = ({ icon: Icon }: { icon: LucideIcon }) => (
  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary">
    <Icon aria-hidden className="size-4 text-primary-foreground" />
  </span>
)

const DosRenglones = ({ titulo, detalle }: { titulo: string; detalle: string }) => (
  <span className="grid min-w-0 flex-1 text-left text-sm leading-tight">
    <span className="truncate font-semibold">{titulo}</span>
    <span className="text-xs whitespace-normal text-muted-foreground">{detalle}</span>
  </span>
)
