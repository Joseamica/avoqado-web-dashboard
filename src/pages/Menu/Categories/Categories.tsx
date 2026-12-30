import { getMenuCategories, updateMenuCategory } from '@/services/menu.service'
import { useToast } from '@/hooks/use-toast'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useVenueDateTime } from '@/utils/datetime'
import { useLocation } from 'react-router-dom'

import DataTable from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { MenuCategory } from '@/types'
import { PermissionGate } from '@/components/PermissionGate'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import { CategoryWizardDialog } from './components/CategoryWizardDialog'
import { Sparkles, HelpCircle } from 'lucide-react'
import { useMenuMakerHeader } from '../MenuMakerLayout'
import { useCategoryCreationTour } from '@/hooks/useCategoryCreationTour'
import { TourDiscoveryBanner } from '@/components/onboarding/TourDiscoveryBanner'
import { includesNormalized } from '@/lib/utils'

export default function Categories() {
  const { t } = useTranslation('menu')
  const { venueId } = useCurrentVenue()
  const { formatDate } = useVenueDateTime()
  const location = useLocation()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  // Sin permiso se ve apagado, como en Productos (hz:e8fc64b1:D12). Sin saber su puesto (no ha llegado o falló) no: decide el SERVIDOR.
  const { can, role } = useAccess()
  const soloVer = !!role && !can('menu:update')
  const [wizardOpen, setWizardOpen] = useState(false)
  const { start: startCategoryTour } = useCategoryCreationTour()

  // Push header into MenuMakerLayout (title + actions appear above tabs)
  const { setHeader } = useMenuMakerHeader()
  useEffect(() => {
    setHeader({
      title: (
        <PageTitleWithInfo
          title={t('categories.title')}
          className="text-xl font-semibold"
          tooltip={t('info.categories', {
            defaultValue: 'Crea y organiza categorias para agrupar productos del menu.',
          })}
        />
      ),
      actions: (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={startCategoryTour}
            className="gap-1.5"
          >
            <HelpCircle className="h-4 w-4" />
            <span className="hidden sm:inline">
              {t('tourCategory.launchButton', { defaultValue: '¿Cómo crear una categoría?' })}
            </span>
          </Button>
          <PermissionGate permission="menu:create">
            <Button data-tour="category-new-btn" onClick={() => setWizardOpen(true)}>
              <Sparkles className="mr-2 h-4 w-4" />
              <span>{t('categories.newCategory')}</span>
            </Button>
          </PermissionGate>
        </div>
      ),
    })
    return () => setHeader({})
  }, [t, setHeader, startCategoryTour])

  const listQuery = useQuery({
    queryKey: ['categories', venueId],
    queryFn: () => getMenuCategories(venueId),
  })
  const { data: categories, isLoading } = listQuery

  const toggleActive = useMutation({
    mutationFn: async ({ categoryId, status }: { categoryId: string; status: boolean }) => {
      await updateMenuCategory(venueId!, categoryId, { active: status })
      return { categoryId, status }
    },
    onMutate: async ({ categoryId, status }) => {
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: ['categories', venueId] })

      // Snapshot the previous value
      const previousCategories = queryClient.getQueryData<MenuCategory[]>(['categories', venueId])

      // Optimistically update the cache
      queryClient.setQueryData<MenuCategory[]>(['categories', venueId], old => {
        if (!old) return old
        return old.map(category => (category.id === categoryId ? { ...category, active: status } : category))
      })

      // Return a context object with the snapshotted value
      return { previousCategories }
    },
    onError: (_, __, context) => {
      // If the mutation fails, use the context returned from onMutate to roll back
      if (context?.previousCategories) {
        queryClient.setQueryData(['categories', venueId], context.previousCategories)
      }
      // El interruptor regresa solo: sin decirlo, parece que no hizo nada (hz:f12ba928:D1).
      toast({
        title: t('categoryDetail.toasts.statusError'),
        description: t('categoryDetail.toasts.statusErrorDesc'),
        variant: 'destructive',
      })
    },
    onSuccess: data => {
      toast({
        title: data.status ? t('categories.toasts.activated') : t('categories.toasts.deactivated'),
        description: t('categories.toasts.saved'),
      })
    },
  })

  const columns: ColumnDef<MenuCategory, unknown>[] = [
    {
      id: 'name',
      accessorKey: 'name',
      sortDescFirst: true,
      meta: { label: t('categories.columns.name') },
      header: ({ column }) => (
        <div onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')} className="cursor-pointer flex-row-center">
          {t('categories.columns.name')}
          <ArrowUpDown className="w-4 h-4 ml-2" />
        </div>
      ),

      cell: ({ cell }) => {
        return cell.getValue() as string
      },
    },
    {
      id: 'productsCount',
      accessorFn: category => {
        const withCount = category as MenuCategory & { _count?: { products?: number } }
        return withCount.products?.length ?? withCount._count?.products ?? 0
      },
      meta: { label: t('categories.columns.products') },
      header: t('categories.columns.products'),
      enableColumnFilter: false,
      cell: ({ cell }) => {
        const value = cell.getValue() as number
        return <span className="text-sm">{value}</span>
      },
    },
    {
      id: 'updatedAt',
      accessorKey: 'updatedAt',
      meta: { label: t('categories.columns.lastModification') },
      header: t('categories.columns.lastModification'),
      enableColumnFilter: false,
      cell: ({ cell }) => {
        const updatedAt = cell.getValue() as string
        return <span>{formatDate(updatedAt)}</span>
      },
    },
    {
      id: 'activeStatus',
      accessorKey: 'active',
      meta: { label: t('categories.columns.active') },
      header: t('categories.columns.active'),
      enableSorting: false,
      enableHiding: false,
      enableColumnFilter: false,
      cell: ({ row, cell }) => {
        const categoryId = row.original.id as string
        const active = cell.getValue() as boolean

        return (
          <Switch
            id={`active-switch-${categoryId}`}
            checked={active}
            onCheckedChange={() => toggleActive.mutate({ categoryId, status: !active })}
            onClick={e => e.stopPropagation()} // Prevent row click when switch is clicked
            disabled={soloVer || toggleActive.isPending}
          />
        )
      },
    },
  ]

  // Search callback for DataTable
  const handleSearch = useCallback((searchTerm: string, categories: any[]) => {
    if (!searchTerm) return categories

    return categories.filter(category => {
      const nameMatches = includesNormalized(category.name ?? '', searchTerm)
      const menuMatches = category.menus?.some(menuAssignment => includesNormalized(menuAssignment.menu?.name ?? '', searchTerm)) || false
      return nameMatches || menuMatches
    })
  }, [])

  // if (isLoading) return <LoadingScreen message="Partiendo la cuenta y el aguacate…" />

  return (
    <div className="p-4">
      {/* Discovery banner for first-time admins — dismissable */}
      <TourDiscoveryBanner
        storageKey="menu-categories"
        className="mb-4"
        title={t('tour.discoveryBanner.titleCategories', {
          defaultValue: '🎓 ¿Apenas empiezas con tu menú?',
        })}
        description={t('tour.discoveryBanner.descriptionCategories', {
          defaultValue:
            'Las categorías son el primer paso. Te guiamos en 1 minuto con un tour interactivo.',
        })}
        ctaLabel={t('tour.discoveryBanner.cta', { defaultValue: 'Ver tour guiado' })}
        onStart={startCategoryTour}
      />

      <DataTable
        query={listQuery}
        data={categories || []}
        rowCount={categories?.length}
        columns={columns}
        isLoading={isLoading}
        enableSearch={true}
        searchPlaceholder={t('categories.searchPlaceholder')}
        onSearch={handleSearch}
        tableId="menu:categories"
        clickableRow={row => ({
          to: row.id,
          state: { from: location.pathname },
        })}
      />

      <CategoryWizardDialog open={wizardOpen} onOpenChange={setWizardOpen} />
    </div>
  )
}
