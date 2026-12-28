import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import { Check, ChevronsUpDown, MoreHorizontal, Pencil, Plus, Trash2, Users, X } from 'lucide-react'
import { useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'

import DataTable from '@/components/data-table'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { PermissionGate } from '@/components/PermissionGate'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useDebounce } from '@/hooks/useDebounce'
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { nombreCompleto } from '@/lib/nombreCompleto'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import customerService from '@/services/customer.service'
import type { Customer, CustomerGroup } from '@/types/customer'
import { cn } from '@/lib/utils'

// Predefined colors for groups
const GROUP_COLORS = [
  '#ef4444', // red
  '#f97316', // orange
  '#eab308', // yellow
  '#22c55e', // green
  '#14b8a6', // teal
  '#3b82f6', // blue
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#6b7280', // gray
]

export default function CustomerGroups() {
  const { venueId } = useCurrentVenue()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { t } = useTranslation('customers')
  const { t: tCommon } = useTranslation('common')

  // State
  const [pagination, setPagination] = useState({
    pageIndex: 0,
    pageSize: 20,
  })
  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [editingGroup, setEditingGroup] = useState<CustomerGroup | null>(null)
  const [deletingGroup, setDeletingGroup] = useState<CustomerGroup | null>(null)

  // Busca el SERVIDOR, en todos los grupos: aquí sólo está la página que se ve.
  const [searchTerm, setSearchTerm] = useState('')
  const search = useDebounce(searchTerm.trim(), 300)

  // Fetch customer groups
  const listQuery = useQuery({
    queryKey: ['customer-groups', venueId, pagination.pageIndex, pagination.pageSize, search],
    queryFn: () =>
      customerService.getCustomerGroups(venueId, {
        page: pagination.pageIndex + 1,
        pageSize: pagination.pageSize,
        search: search || undefined,
      }),
    refetchOnWindowFocus: true,
    // Mientras llega la búsqueda sigue lo que había, pero nunca los grupos de otra sucursal ni un «sin resultados» de lo que se buscó antes.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === venueId && previous?.data.length ? previous : undefined),
  })
  const searching = listQuery.isPlaceholderData || searchTerm.trim() !== search
  const { data: groupsData, isLoading } = listQuery

  // Delete mutation
  const deleteGroupMutation = useMutation({
    mutationFn: (groupId: string) => customerService.deleteCustomerGroup(venueId, groupId),
    onSuccess: () => {
      toast({ title: t('toasts.groupDeleteSuccess') })
      queryClient.invalidateQueries({ queryKey: ['customer-groups', venueId] })
      setDeletingGroup(null)
    },
    onError: (error: any) => {
      toast({
        title: tCommon('common.error'),
        description: error.response?.data?.message || t('toasts.error'),
        variant: 'destructive',
      })
    },
  })

  // Memoized groups list
  const groups = useMemo(() => groupsData?.data || [], [groupsData?.data])

  const handleSearchChange = (value: string) => {
    setSearchTerm(value)
    setPagination(prev => ({ ...prev, pageIndex: 0 }))
  }

  // Column definitions
  const columns: ColumnDef<CustomerGroup>[] = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: t('groups.columns.name'),
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="w-4 h-4 rounded-full" style={{ backgroundColor: row.original.color }} />
            <span className="font-medium">{row.original.name}</span>
          </div>
        ),
      },
      {
        accessorKey: 'description',
        header: t('groups.columns.description'),
        cell: ({ row }) => <span className="text-muted-foreground">{row.original.description || '—'}</span>,
      },
      {
        accessorKey: 'customerCount',
        header: t('groups.columns.customers'),
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-muted-foreground" />
            <span>{row.original.customerCount ?? row.original._count?.customers ?? 0}</span>
          </div>
        ),
      },
      {
        accessorKey: 'active',
        header: t('groups.columns.status'),
        cell: ({ row }) => (
          <Badge variant={row.original.active ? 'default' : 'secondary'}>
            {row.original.active ? t('groups.status.active') : t('groups.status.inactive')}
          </Badge>
        ),
      },
      {
        id: 'actions',
        header: tCommon('actions'),
        cell: ({ row }) => (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="h-8 w-8 p-0">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={5} className="w-48">
              <PermissionGate permission="customer-groups:update">
                <DropdownMenuItem onClick={() => setEditingGroup(row.original)}>
                  <Pencil className="h-4 w-4 mr-2" />
                  {tCommon('common.edit')}
                </DropdownMenuItem>
              </PermissionGate>
              <DropdownMenuSeparator />
              <PermissionGate permission="customer-groups:delete">
                <DropdownMenuItem onClick={() => setDeletingGroup(row.original)} className="text-red-600">
                  <Trash2 className="h-4 w-4 mr-2" />
                  {tCommon('common.delete')}
                </DropdownMenuItem>
              </PermissionGate>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [t, tCommon],
  )

  return (
    <div className="p-4 bg-background text-foreground">
      <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 mb-6">
        <div>
          <PageTitleWithInfo
            title={t('groups.title')}
            className="text-2xl font-bold"
            tooltip={t('info.groups', {
              defaultValue: 'Muestra y administra los grupos de clientes para segmentarlos, por ejemplo Clientes VIP o Frecuentes.',
            })}
          />
          <p className="text-muted-foreground">{t('groups.subtitle')}</p>
        </div>

        <PermissionGate permission="customer-groups:create">
          <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
            <DialogTrigger asChild>
              <Button id="create-group-button">
                <Plus className="h-4 w-4 mr-2" />
                {t('groups.form.createTitle')}
              </Button>
            </DialogTrigger>
            {showCreateDialog && (
              <DialogContent className="max-w-md">
                <DialogHeader>
                  <DialogTitle>{t('groups.form.createTitle')}</DialogTitle>
                  <DialogDescription>{t('groups.subtitle')}</DialogDescription>
                </DialogHeader>
                <CustomerGroupForm
                  venueId={venueId}
                  onSuccess={() => {
                    setShowCreateDialog(false)
                    queryClient.invalidateQueries({ queryKey: ['customer-groups', venueId] })
                  }}
                />
              </DialogContent>
            )}
          </Dialog>
        </PermissionGate>
      </div>

      {/* Data Table */}
      <div aria-busy={searching} className="aria-busy:[&_table]:opacity-50">
        <DataTable
          query={listQuery}
          data={groups}
          columns={columns}
          isLoading={isLoading || (searching && !groups.length)}
          pagination={pagination}
          // Con la búsqueda en camino, «Siguiente» sería de la lista anterior: pediría una página que la nueva puede no tener.
          setPagination={searching ? () => {} : setPagination}
          tableId="customer-groups:list"
          rowCount={groupsData?.meta.totalCount || 0}
          enableSearch={true}
          searchPlaceholder={t('groups.searchPlaceholder')}
          searchValue={searchTerm}
          onSearchChange={handleSearchChange}
        />
      </div>

      {/* Edit Group Dialog */}
      {editingGroup && (
        <Dialog open={!!editingGroup} onOpenChange={() => setEditingGroup(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t('groups.form.editTitle')}</DialogTitle>
              <DialogDescription>{editingGroup.name}</DialogDescription>
            </DialogHeader>
            <CustomerGroupForm
              venueId={venueId}
              group={editingGroup}
              onSuccess={() => {
                setEditingGroup(null)
                queryClient.invalidateQueries({ queryKey: ['customer-groups', venueId] })
              }}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Delete Group Alert */}
      {deletingGroup && (
        <AlertDialog open={!!deletingGroup} onOpenChange={() => setDeletingGroup(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('groups.delete.title')}</AlertDialogTitle>
              <AlertDialogDescription>{t('groups.delete.description', { name: deletingGroup.name })}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tCommon('common.cancel')}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => deleteGroupMutation.mutate(deletingGroup.id)}
                disabled={deleteGroupMutation.isPending}
                className="bg-red-600 hover:bg-red-700"
              >
                {deleteGroupMutation.isPending ? tCommon('common.deleting') : t('groups.delete.confirm')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  )
}

/** El SERVIDOR acepta hasta 100 clientes por petición. Repetir una que ya entró no cambia nada. */
async function inBatches(ids: string[], send: (ids: string[]) => Promise<unknown>) {
  for (let i = 0; i < ids.length; i += 100) await send(ids.slice(i, i + 100))
}

// Customer Group Form Component
interface CustomerGroupFormProps {
  venueId: string
  group?: CustomerGroup
  onSuccess: () => void
}

function CustomerGroupForm({ venueId, group, onSuccess }: CustomerGroupFormProps) {
  const { t } = useTranslation('customers')
  const { t: tCommon } = useTranslation('common')
  const { toast } = useToast()
  const queryClient = useQueryClient()

  const isEditing = !!group

  const [customerSearchOpen, setCustomerSearchOpen] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const search = useDebounce(customerSearch.trim(), 300)

  // Busca el SERVIDOR, entre todos los clientes, de 100 en 100 (hz:fefe1a4f:D9). `gcTime: 0`, aquí y en los del grupo: al volver a abrir
  // la ventana, una copia de antes de guardar diría que alguien no está cuando ya entró.
  const customersQuery = useInfiniteQuery({
    queryKey: ['customers-for-group', venueId, search],
    queryFn: ({ pageParam }) => customerService.getCustomers(venueId, { page: pageParam, pageSize: 100, search: search || undefined }),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (pages.length * 100 < last.meta.totalCount ? pages.length + 1 : undefined),
    enabled: customerSearchOpen,
    gcTime: 0,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === venueId && previous?.pages[0]?.data.length ? previous : undefined,
  })
  const foundCustomers = [...new Map(customersQuery.data?.pages.flatMap(page => page.data).map(c => [c.id, c])).values()]
  const totalFound = customersQuery.data?.pages[0]?.meta.totalMatches ?? customersQuery.data?.pages[0]?.meta.totalCount ?? 0
  // Mientras llega lo que se acaba de escribir, la lista es la de antes: un Enter ahí marcaría a otra persona.
  const searching = customersQuery.isPlaceholderData || customerSearch.trim() !== search

  // Fetch customers already in this group (when editing)
  const groupCustomersQuery = useQuery({
    queryKey: ['group-customers', venueId, group?.id],
    queryFn: () => customerService.getCustomers(venueId, { page: 1, pageSize: 100, customerGroupId: group?.id }),
    enabled: isEditing && !!group?.id,
    gcTime: 0,
  })

  // Lo que la persona cambió, y no la lista de quiénes están: de un grupo de más de 100 aquí no bajan todos, y uno que sale al buscar
  // también tiene que verse marcado y poder quitarse.
  const [changes, setChanges] = useState<Map<string, { customer: Customer; inGroup: boolean }>>(new Map())
  const members = groupCustomersQuery.data?.data ?? []
  const isMember = (customer: Customer) => isEditing && (customer.customerGroup?.id === group.id || members.some(m => m.id === customer.id))
  const isSelected = (customer: Customer) => changes.get(customer.id)?.inGroup ?? isMember(customer)
  const toggleCustomer = (customer: Customer) =>
    setChanges(prev => new Map(prev).set(customer.id, { customer, inGroup: !(prev.get(customer.id)?.inGroup ?? isMember(customer)) }))

  const changed = [...changes.values()]
  const added = changed.filter(c => c.inGroup && !isMember(c.customer)).map(c => c.customer)
  const removed = changed.filter(c => !c.inGroup && isMember(c.customer))
  const selectedCustomers = [...members.filter(isSelected), ...added]
  // Sin saber cuántos hay en el grupo (no han llegado, o falló) no se dice un número.
  const membersUnknown = isEditing && !groupCustomersQuery.data
  const selectedCount = membersUnknown ? 0 : (groupCustomersQuery.data?.meta.totalCount ?? 0) + added.length - removed.length

  // Schema
  const schema = z.object({
    name: z.string().min(1, t('groups.form.validation.nameRequired')),
    description: z.string().optional(),
    color: z.string().min(1, t('groups.form.validation.colorRequired')),
    active: z.boolean(),
  })

  type FormData = z.infer<typeof schema>

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isValid },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    mode: 'onBlur',
    defaultValues: {
      name: group?.name || '',
      description: group?.description || '',
      color: group?.color || GROUP_COLORS[0],
      active: group?.active ?? true,
    },
  })

  const watchedColor = watch('color')
  const watchedActive = watch('active')

  // Assign customers mutation
  const assignCustomersMutation = useMutation({
    mutationFn: ({ groupId, customerIds }: { groupId: string; customerIds: string[] }) =>
      inBatches(customerIds, ids => customerService.assignCustomersToGroup(venueId, groupId, { customerIds: ids })),
  })

  // Remove customers mutation
  const removeCustomersMutation = useMutation({
    mutationFn: ({ groupId, customerIds }: { groupId: string; customerIds: string[] }) =>
      inBatches(customerIds, ids => customerService.removeCustomersFromGroup(venueId, groupId, { customerIds: ids })),
  })

  // Create mutation - pass customerIds explicitly to avoid stale closure issues
  const createMutation = useMutation({
    mutationFn: async ({ formData, customerIds }: { formData: FormData; customerIds: string[] }) => {
      console.log('🔵 Creating group with data:', formData)
      console.log('🔵 Customer IDs to assign:', customerIds.length, customerIds)

      const newGroup = await customerService.createCustomerGroup(venueId, {
        name: formData.name,
        description: formData.description || undefined,
        color: formData.color,
        active: formData.active,
      })

      console.log('🟢 Group created:', newGroup.id, newGroup.name)

      // Assign selected customers to the new group
      if (customerIds.length > 0) {
        console.log('🔵 Assigning customers to group:', newGroup.id)
        await assignCustomersMutation.mutateAsync({
          groupId: newGroup.id,
          customerIds,
        })
      } else {
        console.log('⚠️ No customers to assign')
      }
      return newGroup
    },
    onSuccess: () => {
      toast({ title: t('toasts.groupCreateSuccess') })
      queryClient.invalidateQueries({ queryKey: ['customer-groups', venueId] })
      queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
      onSuccess()
    },
    onError: (error: any) => {
      toast({
        title: tCommon('common.error'),
        description: error.response?.data?.message || t('toasts.error'),
        variant: 'destructive',
      })
    },
  })

  // Update mutation - pass customerIds explicitly to avoid stale closure issues
  const updateMutation = useMutation({
    mutationFn: async ({ formData, toAdd, toRemove }: { formData: FormData; toAdd: string[]; toRemove: string[] }) => {
      // Update group info
      await customerService.updateCustomerGroup(venueId, group!.id, {
        name: formData.name,
        description: formData.description || undefined,
        color: formData.color,
        active: formData.active,
      })

      // Assign new customers
      if (toAdd.length > 0) {
        await assignCustomersMutation.mutateAsync({
          groupId: group!.id,
          customerIds: toAdd,
        })
      }

      // Remove customers
      if (toRemove.length > 0) {
        await removeCustomersMutation.mutateAsync({
          groupId: group!.id,
          customerIds: toRemove,
        })
      }
    },
    onSuccess: () => {
      toast({ title: t('toasts.groupUpdateSuccess') })
      queryClient.invalidateQueries({ queryKey: ['customer-groups', venueId] })
      queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
      onSuccess()
    },
    onError: (error: any) => {
      toast({
        title: tCommon('common.error'),
        description: error.response?.data?.message || t('toasts.error'),
        variant: 'destructive',
      })
    },
  })

  const onSubmit = (data: FormData) => {
    if (isEditing) {
      // Todo lo que tocó, aunque parezca que ya estaba así: si un guardado se quedó a medias, repetirlo lo deja como se ve aquí.
      updateMutation.mutate({
        formData: data,
        toAdd: changed.filter(c => c.inGroup).map(c => c.customer.id),
        toRemove: changed.filter(c => !c.inGroup).map(c => c.customer.id),
      })
    } else {
      createMutation.mutate({ formData: data, customerIds: added.map(c => c.id) })
    }
  }

  const isPending = createMutation.isPending || updateMutation.isPending

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="name">{t('groups.form.fields.name')} *</Label>
        <Input id="name" placeholder={t('groups.form.placeholders.name')} {...register('name')} />
        {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">{t('groups.form.fields.description')}</Label>
        <Textarea id="description" placeholder={t('groups.form.placeholders.description')} {...register('description')} rows={3} />
      </div>

      <div className="space-y-2">
        <Label>{t('groups.form.fields.color')} *</Label>
        <div className="flex flex-wrap gap-2">
          {GROUP_COLORS.map(color => (
            <button
              key={color}
              type="button"
              onClick={() => setValue('color', color)}
              className={`w-8 h-8 rounded-full transition-all ${
                watchedColor === color ? 'ring-2 ring-offset-2 ring-primary' : 'hover:scale-110'
              }`}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
        {errors.color && <p className="text-sm text-destructive">{errors.color.message}</p>}
      </div>

      {/* Customer Selection */}
      <div className="space-y-2">
        <Label>{t('groups.form.fields.customers')}</Label>
        <AvisoDeCarga query={groupCustomersQuery} hayDatos={members.length > 0} />
        {/* `modal`: sin él, dentro de esta ventana la lista no se mueve con la rueda del ratón. */}
        <Popover modal open={customerSearchOpen} onOpenChange={setCustomerSearchOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" role="combobox" aria-expanded={customerSearchOpen} className="w-full justify-between" type="button">
              {selectedCount > 0 ? t('groups.form.customersSelected', { count: selectedCount }) : t('groups.form.selectCustomers')}
              <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
            <Command shouldFilter={false}>
              <CommandInput placeholder={t('groups.form.searchCustomers')} value={customerSearch} onValueChange={setCustomerSearch} />
              <CommandList aria-busy={searching} className="aria-busy:opacity-50">
                {falloDeCarga(customersQuery) ? (
                  <div className="p-3">
                    <AvisoDeCarga query={customersQuery} hayDatos={foundCustomers.length > 0} />
                  </div>
                ) : (
                  <CommandEmpty>
                    {searching || customersQuery.isPending ? tCommon('loading') : t('groups.form.noCustomersFound')}
                  </CommandEmpty>
                )}
                <CommandGroup>
                  {foundCustomers.map(customer => (
                    <CommandItem key={customer.id} value={customer.id} disabled={searching} onSelect={() => toggleCustomer(customer)}>
                      <Check className={cn('mr-2 h-4 w-4', isSelected(customer) ? 'opacity-100' : 'opacity-0')} />
                      <div className="flex flex-col">
                        <span>{nombreCompleto(customer) || customer.phone}</span>
                        <span className="text-xs text-muted-foreground">{customer.email}</span>
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
              {totalFound > foundCustomers.length && (
                <div className="flex items-center justify-between gap-2 border-t border-input px-3 py-1 text-xs text-muted-foreground">
                  {t('groups.form.showingFirst', { shown: foundCustomers.length, total: totalFound })}
                  {customersQuery.hasNextPage && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={searching || customersQuery.isFetchingNextPage}
                      onClick={() => void customersQuery.fetchNextPage()}
                    >
                      {customersQuery.isFetchingNextPage ? tCommon('loading') : tCommon('infiniteScroll.loadMore')}
                    </Button>
                  )}
                </div>
              )}
            </Command>
          </PopoverContent>
        </Popover>

        {/* Con tope de alto: un grupo grande sacaba «Guardar» de la pantalla. */}
        {selectedCustomers.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2 max-h-40 overflow-y-auto">
            {selectedCustomers.map(customer => (
              <Badge key={customer.id} variant="secondary" className="flex items-center gap-1 pr-1">
                {nombreCompleto(customer) || customer.email || customer.phone}
                <button
                  type="button"
                  aria-label={t('groups.form.removeCustomer', { name: nombreCompleto(customer) || customer.email || customer.phone })}
                  onClick={() => toggleCustomer(customer)}
                  className="ml-1 rounded-full hover:bg-muted-foreground/20 p-0.5"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
            {selectedCount > selectedCustomers.length && (
              <span className="self-center text-xs text-muted-foreground">
                {t('groups.form.andMore', { count: selectedCount - selectedCustomers.length })}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between">
        <Label htmlFor="active">{t('groups.form.fields.active')}</Label>
        <Switch id="active" checked={watchedActive} onCheckedChange={checked => setValue('active', checked)} />
      </div>

      <div className="flex justify-end gap-3 pt-4">
        <Button type="submit" disabled={!isValid || isPending}>
          {isPending ? (
            <>
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent mr-2" />
              {tCommon('common.saving')}
            </>
          ) : isEditing ? (
            t('groups.form.buttons.save')
          ) : (
            t('groups.form.buttons.create')
          )}
        </Button>
      </div>
    </form>
  )
}
