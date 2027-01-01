import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import { ArrowUpDown, Banknote, Clock, MoreHorizontal, Pencil, Plus, Search, Shield, Trash2, Upload, X } from 'lucide-react'
import { lazy, Suspense, useState, useCallback, useMemo, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { DeleteCustomerDialog } from './components/DeleteCustomerDialog'

import DataTable from '@/components/data-table'
import { PermissionGate } from '@/components/PermissionGate'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { DatoOculto, NombreRepetido, useContacto } from '@/components/ContactoOculto'
import { nombreCompleto } from '@/lib/nombreCompleto'
import { PageTitleWithInfo } from '@/components/PageTitleWithInfo'
import customerService from '@/services/customer.service'
import type { Customer, CustomerGroup } from '@/types/customer'
import { getIntlLocale } from '@/utils/i18n-locale'
import { useVenueDateTime } from '@/utils/datetime'
import { diasCivilesDesde } from '@/utils/relativeVisit'

import CustomerForm from './components/CustomerForm'
import { CustomersAwaitingApproval } from './components/CustomersAwaitingApproval'
import { PrivacyNoticeModal } from './components/PrivacyNoticeModal'

// Trae el lector de Excel (pesado): se baja sólo al abrirla.
const ImportCustomersDialog = lazy(() => import('./components/ImportCustomersDialog'))

/** Lo que «Liquidar Saldo» sí cobra: lo que debe menos lo de sus encargos, que se cobra en cada uno. Las cifras son del SERVIDOR. */
const porLiquidar = (c: Customer) => ({
	count: (c.pendingOrderCount || 0) - (c.pendingInWorkOrders?.count ?? 0),
	amount: Math.round(((c.pendingBalance || 0) - (c.pendingInWorkOrders?.amount ?? 0)) * 100) / 100,
})

/** Sus encargos: los busca por su teléfono, que no cambia como el nombre. En «Por cobrar»: lo que sigue en el taller no cuenta en su saldo. */
const busquedaDeSusEncargos = (c: Customer) => {
	const telefono = c.phone?.replace(/\D/g, '') ?? ''
	return new URLSearchParams({ view: 'owed', q: telefono.length >= 10 ? telefono : nombreCompleto(c) })
}

export default function Customers() {
	const { venueId, fullBasePath } = useCurrentVenue()
	const { can } = useAccess()
	const { toast } = useToast()
	const queryClient = useQueryClient()
	const { t, i18n } = useTranslation('customers')
	const { nombre } = useContacto()
	const { t: tCommon } = useTranslation()
	const { formatDate, venueTimezone } = useVenueDateTime()

	// State
	const [pagination, setPagination] = useState({
		pageIndex: 0,
		pageSize: 20,
	})
	const [sortBy, setSortBy] = useState<'createdAt' | 'totalSpent' | 'visitCount' | 'lastVisit'>('createdAt')
	const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
	const [selectedGroupId, setSelectedGroupId] = useState<string>('')
	const [showCreateDialog, setShowCreateDialog] = useState(false)
	const [showImport, setShowImport] = useState(false)
	const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null)
	const [deletingCustomer, setDeletingCustomer] = useState<Customer | null>(null)
	const [settlingCustomer, setSettlingCustomer] = useState<Customer | null>(null)
	const [settleNotes, setSettleNotes] = useState('')
	const [showPendingOnly, setShowPendingOnly] = useState(false)
	const [showPrivacyNoticeModal, setShowPrivacyNoticeModal] = useState(false)
	const [searchTerm, setSearchTerm] = useState('')
	const [isSearchOpen, setIsSearchOpen] = useState(false)
	const [debouncedSearch, setDebouncedSearch] = useState('')
	const debounceRef = useRef<ReturnType<typeof setTimeout>>()

	// Debounce search and reset pagination
	useEffect(() => {
		debounceRef.current = setTimeout(() => {
			setDebouncedSearch(searchTerm)
			setPagination(prev => ({ ...prev, pageIndex: 0 }))
		}, 400)
		return () => clearTimeout(debounceRef.current)
	}, [searchTerm])

	// Fetch customers
	const listQuery = useQuery({
		queryKey: ['customers', venueId, pagination.pageIndex, pagination.pageSize, sortBy, sortOrder, selectedGroupId, showPendingOnly, debouncedSearch],
		queryFn: () =>
			customerService.getCustomers(venueId, {
				page: pagination.pageIndex + 1,
				pageSize: pagination.pageSize,
				sortBy,
				sortOrder,
				// 'none' means filter customers without a group, otherwise filter by group ID
				customerGroupId: selectedGroupId && selectedGroupId !== 'none' ? selectedGroupId : undefined,
				noGroup: selectedGroupId === 'none' ? true : undefined,
				hasPendingBalance: showPendingOnly || undefined,
				search: debouncedSearch || undefined,
			}),
		refetchOnWindowFocus: true,
	})
	const { data: customersData, isLoading: isLoadingCustomers } = listQuery

	// Fetch customer groups for filter
	const { data: groupsData } = useQuery({
		queryKey: ['customer-groups', venueId],
		queryFn: () => customerService.getCustomerGroups(venueId, { pageSize: 100 }),
	})

	// Fetch count of customers with pending balance (for badge)
	const { data: pendingBalanceData } = useQuery({
		queryKey: ['customers-pending-balance-count', venueId],
		queryFn: () =>
			customerService.getCustomers(venueId, {
				page: 1,
				pageSize: 1, // We only need the count, not the data
				hasPendingBalance: true,
			}),
		refetchOnWindowFocus: true,
	})

	// Settle balance mutation
	const settleBalanceMutation = useMutation({
		mutationFn: ({ customerId, notes }: { customerId: string; notes?: string }) =>
			customerService.settleBalance(venueId, customerId, notes),
		onSuccess: (data) => {
			toast(
				data.settledOrderCount === 0 && data.pendingInWorkOrders?.count
					? { title: t('settleBalance.nothingLeft'), description: fraseDeEncargos(data) }
					: {
							title: t('settleBalance.successTitle'),
							description: t('settleBalance.successDescription', {
								count: data.settledOrderCount,
								amount: formatCurrency(data.settledAmount),
							}),
						},
			)
			queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
			setSettlingCustomer(null)
			setSettleNotes('')
		},
		onError: (error: any) => {
			toast({
				title: tCommon('error'),
				description: error.response?.data?.message || t('toasts.error'),
				variant: 'destructive',
			})
		},
	})

	// Customers list (no client-side filtering needed - backend handles it)
	const customers = customersData?.data || []

	// Count customers with pending balance for the badge (from server)
	const pendingCustomersCount = pendingBalanceData?.meta.totalCount || 0

	// Format currency
	const formatCurrency = useCallback(
		(amount: number) => {
			return new Intl.NumberFormat(getIntlLocale(i18n.language), {
				style: 'currency',
				currency: 'MXN',
			}).format(amount)
		},
		[i18n.language]
	)

	const fraseDeEncargos = useCallback(
		(c: Pick<Customer, 'pendingInWorkOrders'>) =>
			t('settleBalance.workOrders', { amount: formatCurrency(c.pendingInWorkOrders?.amount ?? 0) }),
		[t, formatCurrency]
	)

	// Format relative date
	const formatRelativeDate = useCallback(
		(dateStr: string | null) => {
			if (!dateStr) return t('detail.noLastVisit')

			// 🔴 Jornadas del NEGOCIO, no bloques de 24h del reloj del navegador: «ayer a las 11pm»
			// tiene que leerse «Ayer» aunque hayan pasado 2 horas. Y el plural va por i18next
			// (`_one`/`_other`): concatenar la palabra suelta producia «1 semanas atrás».
			const diffDays = diasCivilesDesde(dateStr, venueTimezone)
			if (diffDays === null) return t('detail.noLastVisit')

			if (diffDays === 0) return t('list.columns.lastVisit') + ': ' + tCommon('today')
			if (diffDays === 1) return t('list.columns.lastVisit') + ': ' + tCommon('yesterday')
			if (diffDays < 7) return tCommon('daysAgo', { count: diffDays })
			if (diffDays < 30) return tCommon('weeksAgo', { count: Math.floor(diffDays / 7) })
			return formatDate(dateStr)
		},
		[formatDate, t, tCommon, venueTimezone]
	)

	// Toggle server-side sorting
	const toggleSort = useCallback((field: typeof sortBy) => {
		if (sortBy === field) {
			setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'))
		} else {
			setSortBy(field)
			setSortOrder('desc')
		}
		setPagination(prev => ({ ...prev, pageIndex: 0 }))
	}, [sortBy])

	// Column definitions
	const columns: ColumnDef<Customer>[] = useMemo(
		() => [
			{
				accessorKey: 'firstName',
				header: () => (
					<span className="font-medium">
						{t('list.columns.name')}
					</span>
				),
				cell: ({ row }) => (
					<div>
						<div className="font-medium">
							{nombreCompleto(row.original) || (row.original.contactoOculto && nombre(row.original))}
						</div>
						<div className="text-sm text-muted-foreground">
							{row.original.email || <DatoOculto de={row.original} dato="correo" />}
						</div>
						<NombreRepetido de={row.original} corto />
					</div>
				),
			},
			{
				accessorKey: 'phone',
				header: t('list.columns.phone'),
				cell: ({ row }) => (
					<span className="text-muted-foreground">{row.original.phone || <DatoOculto de={row.original} dato="telefono" />}</span>
				),
			},
			{
				accessorKey: 'customerGroup',
				header: t('list.columns.group'),
				cell: ({ row }) =>
					row.original.customerGroup ? (
						<Badge
							variant="outline"
							style={{
								borderColor: row.original.customerGroup.color,
								color: row.original.customerGroup.color,
							}}
						>
							{row.original.customerGroup.name}
						</Badge>
					) : (
						<span className="text-muted-foreground">—</span>
					),
			},
			{
				accessorKey: 'totalSpent',
				header: () => (
					<Button variant="ghost" onClick={() => toggleSort('totalSpent')}>
						{t('list.columns.totalSpent')}
						<ArrowUpDown className="w-4 h-4 ml-2" />
					</Button>
				),
				cell: ({ row }) => <div className="text-right font-medium">{formatCurrency(row.original.totalSpent)}</div>,
			},
			{
				accessorKey: 'visitCount',
				header: () => (
					<Button variant="ghost" onClick={() => toggleSort('visitCount')}>
						{t('list.columns.visits')}
						<ArrowUpDown className="w-4 h-4 ml-2" />
					</Button>
				),
				cell: ({ row }) => <div className="text-center">{row.original.visitCount}</div>,
			},
			{
				accessorKey: 'loyaltyPoints',
				header: t('list.columns.points'),
				cell: ({ row }) => (
					<div className="text-center">
						<Badge variant="secondary">{row.original.loyaltyPoints.toLocaleString()}</Badge>
					</div>
				),
			},
			{
				accessorKey: 'lastVisit',
				header: t('list.columns.lastVisit'),
				cell: ({ row }) => <span className="text-sm text-muted-foreground whitespace-nowrap">{formatRelativeDate(row.original.lastVisit)}</span>,
			},
			{
				accessorKey: 'pendingOrderCount',
				header: t('list.columns.pendingOrders'),
				cell: ({ row }) => {
					const count = row.original.pendingOrderCount || 0
					return count > 0 ? (
						<div className="text-center">
							<Badge variant="destructive">{count}</Badge>
						</div>
					) : (
						<span className="text-center text-muted-foreground">—</span>
					)
				},
			},
			{
				accessorKey: 'pendingBalance',
				header: t('list.columns.pendingBalance'),
				cell: ({ row }) => {
					const balance = row.original.pendingBalance || 0
					return balance > 0 ? (
						<div className="text-right">
							<span className="font-semibold text-orange-600">{formatCurrency(balance)}</span>
						</div>
					) : (
						<span className="text-right text-muted-foreground">$0.00</span>
					)
				},
			},
			{
				id: 'actions',
				header: tCommon('actions'),
				cell: ({ row }) => (
					<div onClick={(e) => e.stopPropagation()}>
						<DropdownMenu modal={false}>
							<DropdownMenuTrigger asChild>
								<Button variant="ghost" className="h-8 w-8 p-0">
									<MoreHorizontal className="h-4 w-4" />
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" sideOffset={5} className="w-48">
								<PermissionGate permission="customers:update">
									<DropdownMenuItem onClick={() => setEditingCustomer(row.original)}>
										<Pencil className="h-4 w-4 mr-2" />
										{t('actions.edit')}
									</DropdownMenuItem>
								</PermissionGate>
								{/* Settle Balance - only show if customer has pending balance */}
								{porLiquidar(row.original).amount > 0 && (
									<PermissionGate permission="customers:settle-balance">
										<DropdownMenuItem
											onClick={() => setSettlingCustomer(row.original)}
											className="text-green-600"
										>
											<Banknote className="h-4 w-4 mr-2" />
											{t('actions.settleBalance')}
										</DropdownMenuItem>
									</PermissionGate>
								)}
								{!!row.original.pendingInWorkOrders?.count &&
									(can('work-orders:read') ? (
										<DropdownMenuItem asChild>
											<Link to={`${fullBasePath}/work-orders?${busquedaDeSusEncargos(row.original)}`}>
												{fraseDeEncargos(row.original)}
											</Link>
										</DropdownMenuItem>
									) : (
										<p className="px-2 py-1.5 text-sm text-muted-foreground">{fraseDeEncargos(row.original)}</p>
									))}
								<DropdownMenuSeparator />
								<PermissionGate permission="customers:delete">
									<DropdownMenuItem onClick={() => setDeletingCustomer(row.original)} className="text-red-600">
										<Trash2 className="h-4 w-4 mr-2" />
										{t('actions.delete')}
									</DropdownMenuItem>
								</PermissionGate>
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
				),
			},
		],
		[t, tCommon, nombre, formatCurrency, formatRelativeDate, toggleSort, fraseDeEncargos, can, fullBasePath]
	)

	return (
		<div className="p-4 bg-background text-foreground">
			<div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 mb-6">
				<div>
					<PageTitleWithInfo
						title={t('title')}
						className="text-2xl font-bold"
						tooltip={t('info.list', {
							defaultValue: 'Listado de clientes con filtros, saldo pendiente y acceso al detalle de cada cliente.',
						})}
					/>
					<p className="text-muted-foreground">{t('subtitle')}</p>
				</div>

				<div className="flex flex-wrap lg:flex-nowrap items-center gap-2">
					{/* Editor del aviso de privacidad — fase 0 de campañas de correo. Sólo
					    quien puede editarlo lo ve aquí; el formulario de alta también trae un
					    enlace, para cuando el checkbox de consentimiento está apagado. */}
					<PermissionGate permission="marketing:manage">
						<Button variant="outline" onClick={() => setShowPrivacyNoticeModal(true)}>
							<Shield className="h-4 w-4 mr-2" />
							{t('actions.privacyNotice')}
						</Button>
					</PermissionGate>

					<PermissionGate permission="customers:create">
						<Button variant="outline" onClick={() => setShowImport(true)} data-tour="customers-import">
							<Upload className="h-4 w-4 mr-2" />
							{t('actions.import')}
						</Button>
						<Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
							<DialogTrigger asChild>
								<Button id="create-customer-button">
									<Plus className="h-4 w-4 mr-2" />
									{t('actions.newCustomer')}
								</Button>
							</DialogTrigger>
							{showCreateDialog && (
								<DialogContent className="max-w-md">
									<DialogHeader>
										<DialogTitle>{t('form.createTitle')}</DialogTitle>
										<DialogDescription>{t('form.newCustomerDescription')}</DialogDescription>
									</DialogHeader>
									<CustomerForm
										venueId={venueId}
										groups={groupsData?.data || []}
										onSuccess={() => {
											setShowCreateDialog(false)
											queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
										}}
									/>
								</DialogContent>
							)}
						</Dialog>
					</PermissionGate>
				</div>
			</div>

			{/* Fase 1 — quién está esperando a que el negocio lo apruebe. Se pinta solo si hay
			    alguien en espera: es un aviso que exige acción, no una sección permanente. */}
			<CustomersAwaitingApproval venueId={venueId} />

			{/* Data Table */}
			<DataTable
				query={listQuery}
				data={customers}
				columns={columns}
				isLoading={isLoadingCustomers}
				pagination={pagination}
				setPagination={setPagination}
				tableId="customers:list"
				rowCount={customersData?.meta.totalCount || 0}
				enableSearch={false}
				clickableRow={row => ({ to: row.id })}
				stickyFirstColumn={true}
				tableTabLeft={
					<>
						{/* Expandable search */}
						<div className="relative flex items-center">
							{isSearchOpen ? (
								<div className="flex items-center gap-1 animate-in fade-in slide-in-from-left-2 duration-200">
									<div className="relative">
										<Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
										<Input
											value={searchTerm}
											onChange={e => setSearchTerm(e.target.value)}
											placeholder={t('list.searchPlaceholder')}
											className="h-7 w-[180px] pl-8 pr-7 text-xs rounded-full"
											autoFocus
										/>
									</div>
									<Button
										variant="ghost"
										size="icon"
										className="h-7 w-7 rounded-full"
										onClick={() => {
											setIsSearchOpen(false)
											setSearchTerm('')
										}}
									>
										<X className="h-3.5 w-3.5" />
									</Button>
								</div>
							) : (
								<Button
									variant={searchTerm ? 'secondary' : 'ghost'}
									size="icon"
									className="h-7 w-7 rounded-full"
									onClick={() => setIsSearchOpen(true)}
								>
									<Search className="h-3.5 w-3.5" />
								</Button>
							)}
							{searchTerm && !isSearchOpen && <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary" />}
						</div>

						<Select value={selectedGroupId || 'all'} onValueChange={(value) => { setSelectedGroupId(value === 'all' ? '' : value); setPagination(prev => ({ ...prev, pageIndex: 0 })) }}>
							<SelectTrigger className="h-7 w-auto rounded-full border-border/60 bg-transparent px-3 text-xs gap-1.5 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:opacity-50">
								<SelectValue placeholder={t('list.filters.allGroups')} />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">{t('list.filters.allGroups')}</SelectItem>
								<SelectItem value="none">{t('list.filters.noGroup')}</SelectItem>
								{groupsData?.data.map((group: CustomerGroup) => (
									<SelectItem key={group.id} value={group.id}>
										<div className="flex items-center gap-2">
											<div className="w-3 h-3 rounded-full" style={{ backgroundColor: group.color }} />
											{group.name}
										</div>
									</SelectItem>
								))}
							</SelectContent>
						</Select>

						<Select value={sortBy} onValueChange={(value) => { setSortBy(value as typeof sortBy); setPagination(prev => ({ ...prev, pageIndex: 0 })) }}>
							<SelectTrigger className="h-7 w-auto rounded-full border-border/60 bg-transparent px-3 text-xs gap-1.5 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:opacity-50">
								<SelectValue placeholder={t('list.sort.label')} />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="createdAt">{t('list.sort.createdAt')}</SelectItem>
								<SelectItem value="totalSpent">{t('list.sort.totalSpent')}</SelectItem>
								<SelectItem value="visitCount">{t('list.sort.visitCount')}</SelectItem>
								<SelectItem value="lastVisit">{t('list.sort.lastVisit')}</SelectItem>
							</SelectContent>
						</Select>

						<Select value={sortOrder} onValueChange={(value) => setSortOrder(value as 'asc' | 'desc')}>
							<SelectTrigger className="h-7 w-auto rounded-full border-border/60 bg-transparent px-3 text-xs gap-1.5 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:opacity-50">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="desc">{tCommon('descending')}</SelectItem>
								<SelectItem value="asc">{tCommon('ascending')}</SelectItem>
							</SelectContent>
						</Select>

						<button
							type="button"
							onClick={() => { setShowPendingOnly(!showPendingOnly); setPagination(prev => ({ ...prev, pageIndex: 0 })) }}
							className={`inline-flex items-center gap-1.5 h-7 rounded-full px-3 text-xs border transition-colors ${showPendingOnly ? 'bg-primary text-primary-foreground border-primary' : 'bg-transparent border-border/60 text-foreground hover:bg-muted'}`}
						>
							<Clock className="h-3 w-3" />
							{t('list.filters.pendingBalance', { defaultValue: 'Con Saldo Pendiente' })}
							{pendingCustomersCount > 0 && (
								<Badge variant={showPendingOnly ? 'secondary' : 'destructive'} className="ml-0.5 h-4 min-w-4 px-1 text-[10px]">
									{pendingCustomersCount}
								</Badge>
							)}
						</button>
					</>
				}
			/>

			{/* Edit Customer Dialog */}
			{editingCustomer && (
				<Dialog open={!!editingCustomer} onOpenChange={() => setEditingCustomer(null)}>
					<DialogContent className="max-w-md">
						<DialogHeader>
							<DialogTitle>{t('form.editTitle')}</DialogTitle>
							<DialogDescription>
								{editingCustomer.firstName} {editingCustomer.lastName}
							</DialogDescription>
						</DialogHeader>
						<CustomerForm
							venueId={venueId}
							customer={editingCustomer}
							groups={groupsData?.data || []}
							onSuccess={() => {
								setEditingCustomer(null)
								queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
							}}
						/>
					</DialogContent>
				</Dialog>
			)}

			{/* Delete Customer Alert */}
			{deletingCustomer && (
				<DeleteCustomerDialog
					venueId={venueId}
					customerId={deletingCustomer.id}
					name={nombre(deletingCustomer)}
					open={!!deletingCustomer}
					onOpenChange={o => !o && setDeletingCustomer(null)}
					onDeleted={() => setDeletingCustomer(null)}
				/>
			)}

			{/* Settle Balance Dialog */}
			{settlingCustomer && (
				<Dialog
					open={!!settlingCustomer}
					onOpenChange={(open) => {
						if (!open) {
							setSettlingCustomer(null)
							setSettleNotes('')
						}
					}}
				>
					<DialogContent className="max-w-md">
						<NoCerrarMientras guarda={settleBalanceMutation.isPending} />
						<DialogHeader>
							<DialogTitle>{t('settleBalance.title')}</DialogTitle>
							<DialogDescription>
								{t('settleBalance.description', {
									name: nombre(settlingCustomer),
								})}
							</DialogDescription>
						</DialogHeader>

						<div className="space-y-4 py-4">
							{/* Balance Summary */}
							<div className="rounded-lg border border-border bg-muted/50 p-4">
								<div className="flex items-center justify-between mb-2">
									<span className="text-sm text-muted-foreground">{t('settleBalance.pendingOrders')}</span>
									<span className="font-medium">{porLiquidar(settlingCustomer).count}</span>
								</div>
								<div className="flex items-center justify-between">
									<span className="text-sm text-muted-foreground">{t('settleBalance.totalBalance')}</span>
									<span className="text-lg font-bold text-orange-600">
										{formatCurrency(porLiquidar(settlingCustomer).amount)}
									</span>
								</div>
							</div>

							{!!settlingCustomer.pendingInWorkOrders?.count && (
								<p className="text-sm">
									{can('work-orders:read') ? (
										<Link
											to={`${fullBasePath}/work-orders?${busquedaDeSusEncargos(settlingCustomer)}`}
											className="underline underline-offset-4 hover:no-underline"
										>
											{fraseDeEncargos(settlingCustomer)}
										</Link>
									) : (
										fraseDeEncargos(settlingCustomer)
									)}
								</p>
							)}

							{/* Notes Input */}
							<div className="space-y-2">
								<Label htmlFor="settle-notes">{t('settleBalance.notesLabel')}</Label>
								<Input
									id="settle-notes"
									placeholder={t('settleBalance.notesPlaceholder')}
									value={settleNotes}
									onChange={(e) => setSettleNotes(e.target.value)}
								/>
								<p className="text-xs text-muted-foreground">{t('settleBalance.notesHelp')}</p>
							</div>
						</div>

						<div className="flex justify-end gap-2">
							<Button
								variant="outline"
								onClick={() => {
									setSettlingCustomer(null)
									setSettleNotes('')
								}}
								disabled={settleBalanceMutation.isPending}
							>
								{tCommon('cancel')}
							</Button>
							<Button
								onClick={() =>
									settleBalanceMutation.mutate({
										customerId: settlingCustomer.id,
										notes: settleNotes || undefined,
									})
								}
								disabled={settleBalanceMutation.isPending}
								className="bg-green-600 hover:bg-green-700"
							>
								{settleBalanceMutation.isPending ? tCommon('loading') : t('settleBalance.confirm')}
							</Button>
						</div>
					</DialogContent>
				</Dialog>
			)}

			{showImport && (
				<Suspense fallback={null}>
					<ImportCustomersDialog venueId={venueId} open onClose={() => setShowImport(false)} />
				</Suspense>
			)}

			<PrivacyNoticeModal
				venueId={venueId}
				open={showPrivacyNoticeModal}
				onClose={() => setShowPrivacyNoticeModal(false)}
			/>
		</div>
	)
}
