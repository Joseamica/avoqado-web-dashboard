import { useQuery } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

import DataTable from '@/components/data-table'
import { ItemsCell } from '@/components/multiple-cell-values'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { PermissionGate } from '@/components/PermissionGate'
import { getMenus } from '@/services/menu.service'
import { MenuWizardDialog } from './components/MenuWizardDialog'
import { useMenuMakerHeader } from '../MenuMakerLayout'

import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { Menu, MenuCategory } from '@/types'
import { includesNormalized } from '@/lib/utils'

export default function Menus() {
  const { t } = useTranslation('menu')
  const { venueId, fullBasePath } = useCurrentVenue()
  // La ruta de Dispositivos pide tpv:read: sin él, el enlace llevaría a una página prohibida.
  const puedeVerAparatos = useAccess().can('tpv:read')

  const location = useLocation()

  const listQuery = useQuery({
    queryKey: ['menus', venueId],
    queryFn: () => getMenus(venueId),
  })
  const { data, isLoading } = listQuery

  const [wizardOpen, setWizardOpen] = useState(false)

  // Push header into MenuMakerLayout (title + actions appear above tabs)
  const { setHeader } = useMenuMakerHeader()
  useEffect(() => {
    setHeader({
      title: (
        <PageTitleWithInfo
          title={t('menus.title')}
          className="text-xl font-semibold"
          tooltip={t('info.menus', {
            defaultValue: 'Gestiona los menús de la sucursal, horarios y categorías asignadas.',
          })}
        />
      ),
      actions: (
        <div className="flex items-center gap-2">
          {puedeVerAparatos && (
            <Button variant="outline" asChild>
              <Link to={`${fullBasePath}/devices?tab=menus`}>{t('menus.dondeSeUsa.enQueAparatos')}</Link>
            </Button>
          )}
          <PermissionGate permission="menu:create">
            <Button onClick={() => setWizardOpen(true)} className="flex items-center space-x-2">
              <span>{t('menus.newMenu')}</span>
            </Button>
          </PermissionGate>
        </div>
      ),
    })
    return () => setHeader({})
  }, [t, setHeader, fullBasePath, puedeVerAparatos])

  const columns: ColumnDef<Menu, unknown>[] = [
    {
      id: 'name',
      accessorKey: 'name',
      sortDescFirst: true,
      meta: { label: t('menus.columns.name') },
      header: ({ column }) => (
        <div onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')} className="cursor-pointer flex-row-center">
          {t('menus.columns.name')}
          <ArrowUpDown className="w-4 h-4 ml-2" />
        </div>
      ),

      cell: ({ cell, row }) => {
        const { appliesToDevices, appliesToOnline } = row.original
        const solo =
          appliesToDevices && !appliesToOnline ? 'soloAparatos' : !appliesToDevices && appliesToOnline ? 'soloTiendaEnLinea' : null
        return (
          <span className="flex items-center gap-2">
            <span>{cell.getValue() as string}</span>
            {solo && (
              <Badge variant="outline" className="text-[10px] font-normal">
                {t(`menus.dondeSeUsa.${solo}`)}
              </Badge>
            )}
          </span>
        )
      },
    },
    {
      id: 'timeRange',
      meta: { label: t('menus.columns.schedules') },
      header: t('menus.columns.schedules'),
      // No accessorKey since we're accessing multiple fields
      cell: ({ row }) => {
        const { availableFrom, availableUntil } = row.original

        if (!availableFrom || !availableUntil) {
          return <span>{t('menus.columns.alwaysAvailable')}</span>
        }

        // availableFrom/availableUntil are plain "HH:mm" venue-local times, not UTC instants
        return (
          <span>
            {availableFrom} - {availableUntil}
          </span>
        )
      },
    },
    {
      id: 'categories',
      accessorFn: menu =>
        (menu.categories || [])
          .map(assignment => assignment.category)
          .filter((category): category is MenuCategory => Boolean(category?.name)),
      meta: { label: t('menus.columns.categories') },
      header: t('menus.columns.categories'),
      enableColumnFilter: false,
      cell: ({ cell }) => <ItemsCell cell={cell} max_visible_items={2} />,
    },
  ]

  // Search callback for DataTable
  const handleSearch = useCallback((searchTerm: string, menus: any[]) => {
    if (!searchTerm) return menus

    return menus.filter(menu => {
      const nameMatches = includesNormalized(menu.name ?? '', searchTerm)
      const categoryMatches = menu.categories?.some(category => includesNormalized(category.category.name ?? '', searchTerm))
      return nameMatches || categoryMatches
    })
  }, [])

  return (
    <div className="p-4">
      <MenuWizardDialog open={wizardOpen} onOpenChange={setWizardOpen} />

      <DataTable
        query={listQuery}
        data={data || []}
        rowCount={data?.length}
        columns={columns}
        isLoading={isLoading}
        enableSearch={true}
        searchPlaceholder={t('menus.searchPlaceholder')}
        onSearch={handleSearch}
        tableId="menu:menus"
        clickableRow={row => ({
          to: row.id,
          state: { from: location.pathname },
        })}
      />
    </div>
  )
}
