import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import React, { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { paymentProviderAPI, type VenuePricingStructure } from '@/services/paymentProvider.service'
import api from '@/api'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Building2, Search, TrendingUp, CheckCircle2, Minus, DollarSign } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { VenuePricingDialog } from '../Venue/components/VenuePricingDialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn, includesNormalized } from '@/lib/utils'
import { estadosDeVersiones, useFechaDeVigencia } from './components/merchant-accounts/vigencia'

interface Venue {
  id: string
  name: string
  slug: string
}

type Posicion = VenuePricingStructure['accountType']

const VenuePricing: React.FC = () => {
  const fechaDeVigencia = useFechaDeVigencia()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedVenue, setSelectedVenue] = useState<Venue | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedAccountType, setSelectedAccountType] = useState<Posicion>('PRIMARY')
  const [editingStructure, setEditingStructure] = useState<VenuePricingStructure | null>(null)

  // Fetch all venues
  const venuesQuery = useQuery({
    queryKey: ['venues-list'],
    queryFn: async () => {
      const response = await api.get('/api/v1/dashboard/superadmin/venues')
      return response.data.data as Venue[]
    },
  })
  const { data: venues = [], isLoading: loadingVenues } = venuesQuery

  // Fetch all pricing structures
  const estructurasQuery = useQuery({
    queryKey: ['venue-pricing-structures'],
    queryFn: () => paymentProviderAPI.getVenuePricingStructures({ includeScheduled: true }),
  })
  const { data: pricingStructures = [], isLoading: loadingStructures, dataUpdatedAt } = estructurasQuery

  // Filter venues by search
  const filteredVenues = useMemo(() => {
    if (!searchQuery.trim()) return venues
    return venues.filter(venue => includesNormalized(venue.name ?? '', searchQuery) || includesNormalized(venue.slug ?? '', searchQuery))
  }, [venues, searchQuery])

  // Por negocio y cuenta: la que rige hoy, las programadas (de la próxima a la última) y todas, para el formulario (hz:a2645786:D3 y D4).
  const structuresByVenue = useMemo(() => {
    const grupo = (p: VenuePricingStructure) => `${p.venueId}|${p.accountType}`
    const estados = estadosDeVersiones(pricingStructures, grupo, dataUpdatedAt)
    const grupos = new Map<string, { rige?: VenuePricingStructure; programadas: VenuePricingStructure[]; todas: VenuePricingStructure[] }>()
    for (const p of pricingStructures) {
      const suyo = grupos.get(grupo(p)) ?? { programadas: [], todas: [] }
      suyo.todas.push(p)
      if (estados.get(p.id) === 'rige') suyo.rige = p
      if (estados.get(p.id) === 'programada') suyo.programadas.unshift(p)
      grupos.set(grupo(p), suyo)
    }
    return grupos
  }, [pricingStructures, dataUpdatedAt])

  /** `editar` en `null` = programar otra (o la primera). */
  const abrir = (venue: Venue, accountType: Posicion, editar: VenuePricingStructure | null) => {
    setSelectedVenue(venue)
    setSelectedAccountType(accountType)
    setEditingStructure(editar)
    setDialogOpen(true)
  }

  const formatRate = (rate: number | string) => {
    return `${(Number(rate) * 100).toFixed(2)}%`
  }

  /** Se llama como función, no como componente: declarado aquí dentro se volvería a montar en cada lectura y cerraría su menú. */
  const cuenta = (type: Posicion, venue: Venue) => {
    const { rige: structure, programadas = [] } = structuresByVenue.get(`${venue.id}|${type}`) ?? {}
    const config = {
      PRIMARY: { label: 'Primaria', color: 'text-green-600 dark:text-green-400', bg: 'bg-green-500/10' },
      SECONDARY: { label: 'Secundaria', color: 'text-yellow-600 dark:text-yellow-400', bg: 'bg-yellow-500/10' },
      TERTIARY: { label: 'Terciaria', color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-500/10' },
    }[type]
    const cambia = programadas[0] && ` · ${structure ? 'cambia' : 'empieza'} el ${fechaDeVigencia(programadas[0].effectiveFrom)}`
    const nada = !structure && programadas.length === 0

    const boton = (
      <button
        onClick={nada ? () => abrir(venue, type, null) : undefined}
        // Si la última lectura falló, la lista puede no traer lo que se acaba de guardar: se programaría encima sin verlo.
        disabled={estructurasQuery.isError}
        className={cn(
          'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-all cursor-pointer disabled:pointer-events-none disabled:opacity-50',
          structure
            ? [config.bg, config.color, 'border-current/20 hover:scale-105']
            : 'bg-muted/50 border-dashed border-border hover:bg-muted text-muted-foreground',
        )}
      >
        {structure ? <CheckCircle2 className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
        <span className={cn('text-xs', structure && 'font-medium')}>
          {structure ? config.label : 'Sin configurar'}
          {cambia}
        </span>
      </button>
    )

    return (
      <DropdownMenu>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>{nada ? boton : <DropdownMenuTrigger asChild>{boton}</DropdownMenuTrigger>}</TooltipTrigger>
            <TooltipContent className="max-w-xs">
              <div className="space-y-1 text-xs">
                <p className="font-semibold">{config.label}</p>
                {structure && (
                  <>
                    <p>
                      Débito: {formatRate(structure.debitRate)} · Crédito: {formatRate(structure.creditRate)}
                    </p>
                    <p>
                      AMEX: {formatRate(structure.amexRate)} · Intl: {formatRate(structure.internationalRate)}
                    </p>
                    {structure.includesTax === false && <p>+ IVA al calcular la comisión</p>}
                  </>
                )}
                {programadas.map(p => (
                  <p key={p.id}>
                    Desde el {fechaDeVigencia(p.effectiveFrom)} — Débito: {formatRate(p.debitRate)} · Crédito: {formatRate(p.creditRate)} ·
                    AMEX: {formatRate(p.amexRate)} · Intl: {formatRate(p.internationalRate)}
                  </p>
                ))}
                <p className="mt-2">{nada ? 'Clic para configurarla' : 'Clic para editar o programar otra'}</p>
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <DropdownMenuContent align="end">
          {structure && <DropdownMenuItem onSelect={() => abrir(venue, type, structure)}>Editar la de hoy</DropdownMenuItem>}
          {programadas.map(p => (
            <DropdownMenuItem key={p.id} onSelect={() => abrir(venue, type, p)}>
              Editar la del {fechaDeVigencia(p.effectiveFrom)}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => abrir(venue, type, null)}>Programar otra</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Tarifas por Venue</h1>
          <p className="text-muted-foreground mt-1">Configura las comisiones que Avoqado cobra a cada establecimiento</p>
        </div>
      </div>

      {/* Info Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="bg-gradient-to-br from-blue-50 to-blue-100/50 dark:from-blue-950/30 dark:to-blue-900/20 border-blue-200 dark:border-blue-800 p-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-blue-500/20">
              <Building2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h3 className="font-semibold text-blue-900 dark:text-blue-100">3 Cuentas por Venue</h3>
              <p className="text-sm text-blue-700 dark:text-blue-300 mt-1">
                Primaria (principal), Secundaria (backup) y Terciaria (redundancia)
              </p>
            </div>
          </div>
        </Card>

        <Card className="bg-gradient-to-br from-green-50 to-green-100/50 dark:from-green-950/30 dark:to-green-900/20 border-green-200 dark:border-green-800 p-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-green-500/20">
              <TrendingUp className="w-5 h-5 text-green-600 dark:text-green-400" />
            </div>
            <div>
              <h3 className="font-semibold text-green-900 dark:text-green-100">Margen = Tu Ganancia</h3>
              <p className="text-sm text-green-700 dark:text-green-300 mt-1">Tarifa venue − Costo procesador = Margen de Avoqado</p>
            </div>
          </div>
        </Card>

        <Card className="bg-gradient-to-br from-purple-50 to-purple-100/50 dark:from-purple-950/30 dark:to-purple-900/20 border-purple-200 dark:border-purple-800 p-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-purple-500/20">
              <DollarSign className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            </div>
            <div>
              <h3 className="font-semibold text-purple-900 dark:text-purple-100">4 Tipos de Tarjeta</h3>
              <p className="text-sm text-purple-700 dark:text-purple-300 mt-1">Débito, Crédito, AMEX e Internacional</p>
            </div>
          </div>
        </Card>
      </div>

      {/* Search */}
      <div className="flex items-center gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input placeholder="Buscar venue..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="pl-9" />
        </div>
        <div className="text-sm text-muted-foreground">{venuesQuery.data === undefined ? '—' : filteredVenues.length} venues</div>
      </div>

      {/* Table */}
      <Card>
        <div className="divide-y divide-border">
          {/* Header */}
          <div className="grid grid-cols-[1fr_auto] items-center gap-4 px-6 py-3 bg-muted/30">
            <div className="font-semibold text-sm">Venue</div>
            <div className="font-semibold text-sm">Tarifas Configuradas</div>
          </div>

          {/* Rows */}
          {venuesQuery.data !== undefined && <AvisoDeCarga query={venuesQuery} hayDatos />}
          {estructurasQuery.data !== undefined && <AvisoDeCarga query={estructurasQuery} hayDatos />}
          {loadingVenues || loadingStructures ? (
            <div className="px-6 py-12 text-center text-muted-foreground">Cargando venues...</div>
          ) : venuesQuery.data === undefined || estructurasQuery.data === undefined ? (
            <div className="px-6 py-6">
              <AvisoDeCarga query={venuesQuery.data === undefined ? venuesQuery : estructurasQuery} hayDatos={false} />
            </div>
          ) : filteredVenues.length === 0 ? (
            <div className="px-6 py-12 text-center text-muted-foreground">No se encontraron venues</div>
          ) : (
            filteredVenues.map(venue => (
              <div key={venue.id} className="grid grid-cols-[1fr_auto] items-center gap-4 px-6 py-4 hover:bg-muted/30 transition-colors">
                {/* Venue Info */}
                <div>
                  <h3 className="font-medium">{venue.name}</h3>
                  <p className="text-sm text-muted-foreground">{venue.slug}</p>
                </div>

                {/* Account Badges */}
                <div className="flex items-center gap-2">
                  {cuenta('PRIMARY', venue)}
                  {cuenta('SECONDARY', venue)}
                  {cuenta('TERTIARY', venue)}
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Dialog */}
      {selectedVenue && (
        <VenuePricingDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          venueId={selectedVenue.id}
          venueName={selectedVenue.name}
          accountType={selectedAccountType}
          versiones={structuresByVenue.get(`${selectedVenue.id}|${selectedAccountType}`)?.todas ?? []}
          editar={editingStructure}
        />
      )}
    </div>
  )
}

export default VenuePricing
