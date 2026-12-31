import { useMemo, useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'

import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Skeleton } from '@/components/ui/skeleton'
import { detalleNoCargo } from '@/lib/falloDeCarga'
import { DatoOculto, useContacto } from '@/components/ContactoOculto'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
	ArrowLeft,
	Mail,
	Phone,
	Calendar,
	DollarSign,
	ShoppingCart,
	Award,
	Edit3,
	Trash2,
	Plus,
	Minus,
	TrendingUp,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { DeleteCustomerDialog } from './components/DeleteCustomerDialog'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { PermissionGate } from '@/components/PermissionGate'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import customerService from '@/services/customer.service'
import loyaltyService from '@/services/loyalty.service'
import creditPackService from '@/services/creditPack.service'
import { getIntlLocale } from '@/utils/i18n-locale'
import { useVenueDateTime } from '@/utils/datetime'
import type { LoyaltyTransaction, CustomerGroup, LoyaltyTransactionType } from '@/types/customer'
import type { CreditPackPurchase } from '@/types/creditPack'
import { CambiarVencimiento } from '@/pages/CreditPacks/CambiarVencimiento'
import { describeBalance, diasSinEstrenar, faltasText } from '@/pages/CreditPacks/creditBalanceDisplay'
import { palabrasDelPaquete, tiposDe } from '@/pages/CreditPacks/palabrasDelPaquete'
import { PurchaseOrigin } from '@/pages/CreditPacks/PurchaseOrigin'

import CustomerForm from './components/CustomerForm'
import ReferralCard from './components/ReferralCard'
import WalletPassCard from './components/WalletPassCard'
import { StampCardSection } from './components/StampCardSection'
import { StoreCreditSection } from './components/StoreCreditSection'

export default function CustomerDetail() {
	const { venueId, fullBasePath, venue } = useCurrentVenue()
	const { customerId } = useParams<{ customerId: string }>()
	const { setCustomSegment, clearCustomSegment } = useBreadcrumb()
	const navigate = useNavigate()
	const { toast } = useToast()
	const queryClient = useQueryClient()
	const { t, i18n } = useTranslation('customers')
	const { nombre } = useContacto()
	const { t: tCommon } = useTranslation()
	const { t: tPacks } = useTranslation('creditPacks')
	const { formatDate: formatDateVenue } = useVenueDateTime()

	const [showEditDialog, setShowEditDialog] = useState(false)
	const [showDeleteDialog, setShowDeleteDialog] = useState(false)
	const [showAdjustPointsDialog, setShowAdjustPointsDialog] = useState(false)
	const [loyaltyTypeFilter, setLoyaltyTypeFilter] = useState<string>('')

	// Fetch customer details
	const customerQuery = useQuery({
		queryKey: ['customer', venueId, customerId],
		queryFn: () => customerService.getCustomer(venueId, customerId!),
		enabled: !!customerId,
	})
	const { data: customer, isLoading } = customerQuery

	// Sin esto la miga de pan muestra el id crudo del cliente
	// («Clientes > Cmtcc21810088c9ttprrunfk1»): el fallback solo sabe humanizar el slug de la URL.
	// Mismo patron que Pedidos, Turnos, Equipo, Productos, Ordenes de compra y Reservaciones.
	useEffect(() => {
		const nombre = [customer?.firstName, customer?.lastName].filter(Boolean).join(' ')
		if (nombre && customerId) setCustomSegment(customerId, nombre)
		return () => {
			if (customerId) clearCustomSegment(customerId)
		}
	}, [customer?.firstName, customer?.lastName, customerId, setCustomSegment, clearCustomSegment])

	// Fetch customer groups for edit form
	const { data: groupsData } = useQuery({
		queryKey: ['customer-groups', venueId],
		queryFn: () => customerService.getCustomerGroups(venueId, { pageSize: 100 }),
	})

	// Fetch loyalty transactions
	const loyaltyQuery = useQuery({
		queryKey: ['customer-loyalty', venueId, customerId, loyaltyTypeFilter],
		queryFn: () =>
			loyaltyService.getCustomerTransactions(venueId, customerId!, {
				pageSize: 50,
				type: (loyaltyTypeFilter as LoyaltyTransactionType) || undefined,
			}),
		enabled: !!customerId,
	})
	const { data: loyaltyData } = loyaltyQuery

	// Fetch loyalty config for point value calculation
	const { data: loyaltyConfig } = useQuery({
		queryKey: ['loyalty-config', venueId],
		queryFn: () => loyaltyService.getConfig(venueId),
	})

	// Fetch customer's credit pack purchases
	const creditsQuery = useQuery({
		queryKey: ['customer-credits', venueId, customerId],
		queryFn: () => creditPackService.getCustomerPurchases(venueId, customerId!),
		enabled: !!customerId,
	})
	const creditPurchases = creditsQuery.data?.purchases
	const totalCreditPurchases = creditsQuery.data?.total ?? 0
	const [cambiandoVencimiento, setCambiandoVencimiento] = useState<CreditPackPurchase | null>(null)

	// Adjust points mutation
	const adjustPointsMutation = useMutation({
		mutationFn: (data: { points: number; reason: string }) => loyaltyService.adjustPoints(venueId, customerId!, data),
		onSuccess: () => {
			toast({ title: t('toasts.adjustPointsSuccess') })
			setShowAdjustPointsDialog(false)
			queryClient.invalidateQueries({ queryKey: ['customer', venueId, customerId] })
			queryClient.invalidateQueries({ queryKey: ['customer-loyalty', venueId, customerId] })
		},
		onError: (error: any) => {
			toast({
				title: tCommon('common.error'),
				description: error.response?.data?.message || t('toasts.error'),
				variant: 'destructive',
			})
		},
	})

	// Format currency
	const formatCurrency = useMemo(
		() => (amount: number) => {
			return new Intl.NumberFormat(getIntlLocale(i18n.language), {
				style: 'currency',
				currency: 'MXN',
			}).format(amount)
		},
		[i18n.language]
	)

	// Format date - using venue timezone
	const formatDate = formatDateVenue

	const handleGoBack = () => {
		navigate(-1)
	}

	const handleEditSuccess = () => {
		setShowEditDialog(false)
		queryClient.invalidateQueries({ queryKey: ['customer', venueId, customerId] })
		queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
	}

	// Calculate point value
	const pointValue = useMemo(() => {
		if (!customer || !loyaltyConfig) return 0
		return customer.loyaltyPoints * loyaltyConfig.redemptionRate
	}, [customer, loyaltyConfig])

	// Adjust points form schema
	const adjustPointsSchema = z.object({
		points: z.number().refine((val) => val !== 0, {
			message: t('adjustPoints.validation.pointsRequired'),
		}),
		reason: z
			.string()
			.min(5, t('adjustPoints.validation.reasonMin'))
			.max(500, t('adjustPoints.validation.reasonMax')),
	})

	type AdjustPointsFormData = z.infer<typeof adjustPointsSchema>

	const {
		register: registerAdjust,
		handleSubmit: handleAdjustSubmit,
		watch: watchAdjust,
		reset: resetAdjust,
		formState: { errors: adjustErrors },
	} = useForm<AdjustPointsFormData>({
		resolver: zodResolver(adjustPointsSchema),
		defaultValues: { points: 0, reason: '' },
	})

	const watchedPoints = watchAdjust('points') || 0
	const newBalance = (customer?.loyaltyPoints || 0) + watchedPoints

	const onAdjustSubmit = (data: AdjustPointsFormData) => {
		if (newBalance < 0) {
			toast({
				title: tCommon('common.error'),
				description: t('adjustPoints.validation.insufficientPoints'),
				variant: 'destructive',
			})
			return
		}
		adjustPointsMutation.mutate(data as { points: number; reason: string })
	}

	const handleOpenAdjustDialog = () => {
		resetAdjust({ points: 0, reason: '' })
		setShowAdjustPointsDialog(true)
	}

	// Transaction type badge colors
	const getTransactionBadge = (type: LoyaltyTransaction['type']) => {
		const colors: Record<string, string> = {
			EARN: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200',
			REDEEM: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200',
			EXPIRE: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
			ADJUST: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200',
		}
		return colors[type] || 'bg-muted text-muted-foreground'
	}

	// Credit pack purchase status badge colors
	const getCreditStatusBadge = (status: string) => {
		const colors: Record<string, string> = {
			ACTIVE: 'bg-green-100 text-green-800 border-green-200 dark:bg-green-900/40 dark:text-green-200 dark:border-green-800',
			EXHAUSTED: 'bg-muted text-muted-foreground border-input',
			EXPIRED: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-800',
			REFUNDED: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-900/40 dark:text-red-200 dark:border-red-800',
		}
		return colors[status] || 'bg-muted text-muted-foreground'
	}

	if (isLoading) {
		return (
			<div className="p-6 bg-background text-foreground">
				<div className="animate-pulse">
					<div className="h-8 bg-muted rounded w-1/3 mb-6"></div>
					<div className="space-y-4">
						<div className="h-32 bg-muted rounded"></div>
						<div className="h-48 bg-muted rounded"></div>
					</div>
				</div>
			</div>
		)
	}

	if (detalleNoCargo(customerQuery)) {
		return (
			<div className="p-6 bg-background text-foreground">
				<AvisoDeCarga query={customerQuery} hayDatos={false} />
			</div>
		)
	}

	if (!customer) {
		return (
			<div className="p-6 bg-background text-foreground">
				<div className="text-center py-12">
					<h1 className="text-xl font-semibold text-foreground">{tCommon('common.notFound')}</h1>
					<Button onClick={handleGoBack} className="mt-4">
						{t('detail.backToList')}
					</Button>
				</div>
			</div>
		)
	}

	// Una liga vieja a un cliente eliminado: se ve, pero ya no se edita ni se le ajustan puntos (hz:575c6f3a:D1).
	const eliminado = customer.active === false

	return (
		<div className="p-6 bg-background text-foreground">
			<AvisoDeCarga query={customerQuery} hayDatos />
			{/* Header */}
			<div className="flex flex-col gap-3 mb-6 md:flex-row md:items-center md:justify-between">
				<div className="flex items-center gap-3 min-w-0">
					<Button variant="ghost" onClick={handleGoBack} className="p-2 shrink-0">
						<ArrowLeft className="h-4 w-4" />
					</Button>
					<div className="min-w-0">
						<h1 className="text-2xl font-bold truncate">
							{customer.firstName} {customer.lastName}
						</h1>
						<p className="text-sm text-muted-foreground truncate">
							{t('detail.memberSince', { date: formatDate(customer.createdAt) })}
						</p>
					</div>
				</div>

				{eliminado ? (
					<Badge variant="outline" className="border-destructive text-destructive">
						{t('detail.deleted')}
					</Badge>
				) : (
				<div className="flex flex-wrap items-center gap-2">
					<PermissionGate permission="loyalty:adjust">
						<Button variant="outline" onClick={handleOpenAdjustDialog}>
							<Award className="h-4 w-4 mr-2" />
							{t('actions.adjustPoints')}
						</Button>
					</PermissionGate>
					<PermissionGate permission="customers:update">
						<Button id="customer-edit-button" variant="outline" onClick={() => setShowEditDialog(true)}>
							<Edit3 className="h-4 w-4 mr-2" />
							{t('actions.edit')}
						</Button>
					</PermissionGate>
					<PermissionGate permission="customers:delete">
						<Button
							variant="outline"
							onClick={() => setShowDeleteDialog(true)}
							className="text-destructive hover:text-destructive/80"
						>
							<Trash2 className="h-4 w-4 mr-2" />
							{t('actions.delete')}
						</Button>
					</PermissionGate>
				</div>
				)}
			</div>

			<div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
				{/* Customer Profile Card */}
				<div className="lg:col-span-1">
					<Card className="border-input">
						<CardHeader>
							<div className="flex items-center gap-3">
								<div className="w-12 h-12 bg-muted rounded-full flex items-center justify-center text-foreground font-semibold text-lg uppercase shrink-0">
									{customer.firstName?.[0] || ''}
									{customer.lastName?.[0] || ''}
								</div>
								<div className="flex-1 min-w-0">
									<CardTitle className="text-lg truncate">
										{customer.firstName} {customer.lastName}
									</CardTitle>
									{customer.customerGroup && (
										<Badge
											variant="outline"
											className="mt-1"
											style={{ borderColor: customer.customerGroup.color }}
										>
											{customer.customerGroup.name}
										</Badge>
									)}
								</div>
							</div>
						</CardHeader>
						<CardContent className="space-y-4">
							{customer.email || customer.contactoOculto?.correo ? (
								<div className="flex items-center gap-3">
									<Mail className="h-4 w-4 text-muted-foreground shrink-0" />
									<span className="text-sm truncate">{customer.email || <DatoOculto de={customer} dato="correo" />}</span>
								</div>
							) : null}

							{customer.phone || customer.contactoOculto?.telefono ? (
								<div className="flex items-center gap-3">
									<Phone className="h-4 w-4 text-muted-foreground shrink-0" />
									<span className="text-sm">{customer.phone || <DatoOculto de={customer} dato="telefono" />}</span>
								</div>
							) : null}

							{!customer.email && !customer.phone && !customer.contactoOculto && (
								<p className="text-sm text-muted-foreground italic">
									{t('detail.noContactInfo', { defaultValue: 'Sin información de contacto' })}
								</p>
							)}

							<div className="flex items-center gap-3">
								<Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
								<div className="min-w-0">
									<div className="text-sm">{t('list.columns.lastVisit')}</div>
									<div className="text-xs text-muted-foreground truncate">
										{customer.lastVisit ? formatDate(customer.lastVisit) : t('detail.noLastVisit')}
									</div>
								</div>
							</div>
						</CardContent>
					</Card>
				</div>

				{/* Stats and Content */}
				<div className="lg:col-span-2 space-y-6">
					{/* Stats Cards */}
					<div className="grid grid-cols-2 md:grid-cols-4 gap-4">
						<Card className="border-input">
							<CardContent className="p-4">
								<div className="flex items-center justify-between gap-2">
									<div className="min-w-0">
										<p className="text-xs font-medium text-muted-foreground truncate">{t('detail.stats.totalSpent')}</p>
										<p className="text-xl font-semibold text-foreground tabular-nums">
											{formatCurrency(customer.totalSpent)}
										</p>
									</div>
									<DollarSign className="h-5 w-5 text-muted-foreground shrink-0" />
								</div>
							</CardContent>
						</Card>

						<Card className="border-input">
							<CardContent className="p-4">
								<div className="flex items-center justify-between gap-2">
									<div className="min-w-0">
										<p className="text-xs font-medium text-muted-foreground truncate">{t('detail.stats.visits')}</p>
										<p className="text-xl font-semibold text-foreground tabular-nums">
											{customer.visitCount && customer.visitCount > 0
												? customer.visitCount
												: customer.orders?.length ?? 0}
										</p>
									</div>
									<ShoppingCart className="h-5 w-5 text-muted-foreground shrink-0" />
								</div>
							</CardContent>
						</Card>

						<Card className="border-input">
							<CardContent className="p-4">
								<div className="flex items-center justify-between gap-2">
									<div className="min-w-0">
										<p className="text-xs font-medium text-muted-foreground truncate">{t('detail.stats.avgOrder')}</p>
										<p className="text-xl font-semibold text-foreground tabular-nums">
											{formatCurrency(customer.averageOrderValue)}
										</p>
									</div>
									<TrendingUp className="h-5 w-5 text-muted-foreground shrink-0" />
								</div>
							</CardContent>
						</Card>

						<Card className="border-input">
							<CardContent className="p-4">
								<div className="flex items-center justify-between gap-2">
									<div className="min-w-0">
										<p className="text-xs font-medium text-muted-foreground truncate">{t('detail.stats.points')}</p>
										<p className="text-xl font-semibold text-foreground tabular-nums">
											{customer.loyaltyPoints.toLocaleString()}
										</p>
									</div>
									<Award className="h-5 w-5 text-muted-foreground shrink-0" />
								</div>
							</CardContent>
						</Card>
					</div>

					{/* Referral program card. Una ficha eliminada ya no recibe código, tarjeta digital ni sellos (hz:575c6f3a:D1). */}
					{!eliminado && <ReferralCard customer={customer} venueId={venueId} />}

					{/* Tarjeta digital — la liga que el cliente abre para guardarla en su
					    Wallet. Vive AQUI, en la ficha, porque es donde el negocio ya tiene
					    enfrente a la persona a la que se la va a mandar. */}
					{!eliminado && (
					<WalletPassCard
						customer={customer}
						venueSlug={venue?.slug || ''}
						venueName={venue?.name || venue?.slug || ''}
						fullBasePath={fullBasePath}
						stampsEnabled={loyaltyConfig?.stampsEnabled}
					/>
					)}

					{/* Saldo a favor: sin `storeCredit` (server viejo o sin sobre) no pinta nada. */}
					<StoreCreditSection venueId={venueId} customerId={customerId!} storeCredit={customer.storeCredit} />

					{/* Montada siempre que haya config: apagar los sellos no desmonta un ajuste abierto (lo explica y lo frena). */}
					{loyaltyConfig && !eliminado && (
						<StampCardSection key={customerId} venueId={venueId} customerId={customerId!} enabled={!!loyaltyConfig.stampsEnabled} />
					)}

					{/* Tabs */}
					<Tabs defaultValue="orders" className="space-y-4">
						<TabsList className="inline-flex h-10 items-center justify-start rounded-full bg-muted/60 px-1 py-1 text-muted-foreground border border-border">
							<TabsTrigger
								value="orders"
								className="group rounded-full px-4 py-2 text-sm font-medium transition-colors border border-transparent hover:bg-muted/80 hover:text-foreground data-[state=active]:bg-foreground data-[state=active]:text-background data-[state=active]:border-foreground"
							>
								<span>{t('detail.tabs.orders')}</span>
								<span className="ml-2 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-xs text-foreground bg-foreground/10 group-hover:bg-foreground/20 group-data-[state=active]:bg-background/20 group-data-[state=active]:text-background">
									{customer.orders?.length || 0}
								</span>
							</TabsTrigger>
							<TabsTrigger
								value="loyalty"
								className="group rounded-full px-4 py-2 text-sm font-medium transition-colors border border-transparent hover:bg-muted/80 hover:text-foreground data-[state=active]:bg-foreground data-[state=active]:text-background data-[state=active]:border-foreground"
							>
								<span>{t('detail.tabs.loyalty')}</span>
								<span className="ml-2 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-xs text-foreground bg-foreground/10 group-hover:bg-foreground/20 group-data-[state=active]:bg-background/20 group-data-[state=active]:text-background">
									{loyaltyData?.data?.length ?? '—'}
								</span>
							</TabsTrigger>
							<TabsTrigger
								value="credits"
								className="group rounded-full px-4 py-2 text-sm font-medium transition-colors border border-transparent hover:bg-muted/80 hover:text-foreground data-[state=active]:bg-foreground data-[state=active]:text-background data-[state=active]:border-foreground"
							>
								<span>{t('detail.tabs.credits')}</span>
								<span className="ml-2 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-xs text-foreground bg-foreground/10 group-hover:bg-foreground/20 group-data-[state=active]:bg-background/20 group-data-[state=active]:text-background">
									{creditPurchases ? totalCreditPurchases : '—'}
								</span>
							</TabsTrigger>
						</TabsList>

						<TabsContent value="orders">
							<Card>
								<CardHeader>
									<CardTitle>{t('detail.orders.title')}</CardTitle>
								</CardHeader>
								<CardContent>
									{customer.orders && customer.orders.length > 0 ? (
										<div className="-mx-2 divide-y divide-input">
											{customer.orders.map((order) => (
												<button
													key={order.id}
													type="button"
													onClick={() => navigate(`${fullBasePath}/orders/${order.id}`)}
													className="flex w-full items-center justify-between gap-3 px-2 py-3 text-left rounded-md hover:bg-muted/50 transition-colors cursor-pointer"
												>
													<div className="min-w-0">
														<div className="font-medium truncate">
															{t('detail.orders.orderNumber', { number: order.orderNumber })}
														</div>
														<div className="text-sm text-muted-foreground">{formatDate(order.createdAt)}</div>
													</div>
													<div className="flex items-center gap-3 shrink-0">
														<Badge variant="outline">{t(`orders:detail.statuses.${order.status}`, { defaultValue: order.status })}</Badge>
														<span className="font-medium tabular-nums">{formatCurrency(order.total)}</span>
													</div>
												</button>
											))}
										</div>
									) : (
										<p className="text-center text-muted-foreground py-8">{t('detail.orders.emptyState')}</p>
									)}
								</CardContent>
							</Card>
						</TabsContent>

						<TabsContent value="loyalty">
							<Card>
								<CardHeader>
									<div className="flex items-center justify-between">
										<div>
											<CardTitle>{t('detail.loyalty.title')}</CardTitle>
											<CardDescription>
												{t('detail.loyalty.currentBalance')}: {customer.loyaltyPoints.toLocaleString()}{' '}
												{pointValue > 0 && `(${t('detail.loyalty.pointsValue', { value: formatCurrency(pointValue) })})`}
											</CardDescription>
										</div>
										<Select
											value={loyaltyTypeFilter || 'all'}
											onValueChange={(v) => setLoyaltyTypeFilter(v === 'all' ? '' : v)}
										>
											<SelectTrigger className="w-[180px]" aria-label={t('detail.loyalty.allTypes')}>
												<SelectValue placeholder={t('detail.loyalty.allTypes')} />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="all">{t('detail.loyalty.allTypes')}</SelectItem>
												<SelectItem value="EARN">{t('detail.loyalty.types.EARN')}</SelectItem>
												<SelectItem value="REDEEM">{t('detail.loyalty.types.REDEEM')}</SelectItem>
												<SelectItem value="EXPIRE">{t('detail.loyalty.types.EXPIRE')}</SelectItem>
												<SelectItem value="ADJUST">{t('detail.loyalty.types.ADJUST')}</SelectItem>
											</SelectContent>
										</Select>
									</div>
								</CardHeader>
								<CardContent>
									<AvisoDeCarga query={loyaltyQuery} hayDatos={loyaltyData !== undefined} />
									{loyaltyData === undefined ? (
										loyaltyQuery.isLoading && <Skeleton className="h-32 w-full" />
									) : loyaltyData.data && loyaltyData.data.length > 0 ? (
										<div className="space-y-3">
											{loyaltyData.data.map((transaction) => (
												<div key={transaction.id} className="flex items-center justify-between p-3 border rounded-lg">
													<div className="flex items-center gap-3">
														{transaction.points > 0 ? (
															<Plus className="h-4 w-4 text-green-500" />
														) : (
															<Minus className="h-4 w-4 text-red-500" />
														)}
														<div>
															<div className="font-medium">
																{transaction.points > 0 ? '+' : ''}
																{transaction.points} {t('list.columns.points').toLowerCase()}
															</div>
															<div className="text-sm text-muted-foreground">
																{transaction.reason || transaction.order?.orderNumber || '—'}
															</div>
														</div>
													</div>
													<div className="flex items-center gap-3">
														<Badge className={getTransactionBadge(transaction.type)}>
															{t(`detail.loyalty.types.${transaction.type}`)}
														</Badge>
														<span className="text-sm text-muted-foreground">{formatDate(transaction.createdAt)}</span>
													</div>
												</div>
											))}
										</div>
									) : (
										<p className="text-center text-muted-foreground py-8">{t('detail.loyalty.emptyState')}</p>
									)}
								</CardContent>
							</Card>
						</TabsContent>

						<TabsContent value="credits">
							<Card>
								<CardHeader>
									<CardTitle>{t('detail.credits.title')}</CardTitle>
									<CardDescription>{t('detail.credits.description')}</CardDescription>
								</CardHeader>
								<CardContent>
									<AvisoDeCarga query={creditsQuery} hayDatos={creditPurchases !== undefined} />
									{creditPurchases === undefined ? (
										creditsQuery.isLoading && <Skeleton className="h-32 w-full" />
									) : creditPurchases.length > 0 ? (
										<div className="space-y-4">
											{creditPurchases.map((purchase) => {
												const estado = purchase.displayStatus ?? purchase.status
												const amountPaidNum = Number(purchase.amountPaid)
												const amountStr = Number.isFinite(amountPaidNum) ? formatCurrency(amountPaidNum) : '—'
												// hz:79185340:D6: sus días corren desde la primera clase y todavía no hay ninguna.
												const sinEstrenar = diasSinEstrenar(purchase)
												const { reserva } = palabrasDelPaquete(tiposDe(purchase.itemBalances))
												return (
													<div key={purchase.id} className="border rounded-lg p-4">
														<div className="flex items-start justify-between mb-3 gap-3">
															<div className="min-w-0">
																<div className="font-semibold truncate">{purchase.creditPack.name}</div>
																<div className="text-xs text-muted-foreground mt-1">
																	{t('detail.credits.purchasedAt', { date: formatDate(purchase.purchasedAt) })}
																	{!purchase.importada && ` · ${t('detail.credits.amountPaid')}: ${amountStr}`}
																</div>
																<div className="text-xs text-muted-foreground">
																	{purchase.expiresAt
																		? t('detail.credits.expires', { date: formatDate(purchase.expiresAt) })
																		: sinEstrenar !== null
																			? t('detail.credits.notStarted', { count: sinEstrenar, ...reserva })
																			: t('detail.credits.noExpiry')}
																	{purchase.status !== 'REFUNDED' && (
																		<PermissionGate permission="creditPacks:update">
																			<Button
																				variant="link"
																				size="sm"
																				className="h-auto p-0 ml-2 text-xs cursor-pointer"
																				onClick={() => setCambiandoVencimiento(purchase)}
																			>
																				{tPacks('actions.changeExpiration')}
																			</Button>
																		</PermissionGate>
																	)}
																</div>
																<PurchaseOrigin purchase={purchase} />
															</div>
															<Badge variant="outline" className={getCreditStatusBadge(estado)}>
																{t(`detail.credits.status.${estado}`)}
															</Badge>
														</div>
														<div className="space-y-2">
															{purchase.itemBalances.map((balance) => {
																const exhausted = balance.remainingQuantity === 0
																// When admin has adjusted balance above the original purchase amount,
																// "X of Y" misleads ("6 of 1"): `adjusted` shows "X available" instead.
																// Un Ilimitado es 99,999 por dentro: «Ilimitado · vence el … · usó N» (D679).
																const saldo = describeBalance(balance, purchase.status)
																return (
																	<div
																		key={balance.id}
																		className={'flex items-center justify-between px-3 py-2 rounded-md ' + (exhausted ? 'bg-muted/30 text-muted-foreground' : 'bg-muted/40')}
																	>
																		<span className="text-sm truncate min-w-0 mr-3">{balance.product.name}</span>
																		<span className={'text-sm font-medium tabular-nums whitespace-nowrap ' + (exhausted ? '' : 'text-foreground')}>
																			{saldo.kind === 'unlimited'
																				? saldo.used === null
																					? tPacks('unlimited.refunded')
																					: sinEstrenar !== null
																						? tPacks('unlimited.notStarted', { count: sinEstrenar, ...reserva })
																						: tPacks('unlimited.active', { date: formatDate(purchase.expiresAt), used: saldo.used })
																				: saldo.adjusted
																					? t('detail.credits.remainingAdjusted', { remaining: saldo.remaining })
																					: t('detail.credits.remaining', {
																						remaining: saldo.remaining,
																						total: saldo.total,
																					})}
																		</span>
																	</div>
																)
															})}
														</div>
														{purchase.faltas && (
															<div className="text-xs text-muted-foreground mt-2">
																{faltasText(tPacks, purchase.faltas)}
															</div>
														)}
													</div>
												)
											})}
											{totalCreditPurchases > creditPurchases.length && (
												<p className="text-center text-sm text-muted-foreground">
													{t('detail.credits.showingNewest', { shown: creditPurchases.length, total: totalCreditPurchases })}
												</p>
											)}
										</div>
									) : (
										<p className="text-center text-muted-foreground py-8">
											{t('detail.credits.emptyState')}
										</p>
									)}
								</CardContent>
							</Card>
						</TabsContent>
					</Tabs>
				</div>
			</div>

			{cambiandoVencimiento && (
				<CambiarVencimiento venueId={venueId} purchase={cambiandoVencimiento} onClose={() => setCambiandoVencimiento(null)} />
			)}

			{/* Edit Dialog */}
			{showEditDialog && (
				<Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
					<DialogContent className="max-w-md">
						<DialogHeader>
							<DialogTitle>{t('form.editTitle')}</DialogTitle>
							<DialogDescription>
								{customer.firstName} {customer.lastName}
							</DialogDescription>
						</DialogHeader>
						<CustomerForm
							venueId={venueId}
							customer={customer}
							groups={(groupsData?.data as CustomerGroup[]) || []}
							onSuccess={handleEditSuccess}
						/>
					</DialogContent>
				</Dialog>
			)}

			{/* Delete Confirmation Dialog */}
			{showDeleteDialog && (
				<DeleteCustomerDialog
					venueId={venueId}
					customerId={customerId!}
					name={nombre(customer)}
					open={showDeleteDialog}
					onOpenChange={setShowDeleteDialog}
					onDeleted={() => navigate(-1)}
				/>
			)}

			{/* Adjust Points Dialog */}
			{showAdjustPointsDialog && (
				<Dialog open={showAdjustPointsDialog} onOpenChange={setShowAdjustPointsDialog}>
					<DialogContent className="max-w-md">
						<NoCerrarMientras guarda={adjustPointsMutation.isPending} />
						<DialogHeader>
							<DialogTitle>{t('adjustPoints.title')}</DialogTitle>
							<DialogDescription>
								{t('adjustPoints.description', { name: nombre(customer) })}
							</DialogDescription>
						</DialogHeader>
						<form onSubmit={handleAdjustSubmit(onAdjustSubmit)} className="space-y-4">
							<div className="p-3 bg-muted rounded-lg text-center">
								<div className="text-sm text-muted-foreground">{t('adjustPoints.currentBalance')}</div>
								<div className="text-2xl font-bold">{customer.loyaltyPoints.toLocaleString()}</div>
							</div>

							<div className="space-y-2">
								<Label htmlFor="points">{t('adjustPoints.fields.points')}</Label>
								<Input
									id="points"
									type="number"
									placeholder={t('adjustPoints.placeholders.points')}
									{...registerAdjust('points', { valueAsNumber: true })}
								/>
								{adjustErrors.points && <p className="text-sm text-destructive">{adjustErrors.points.message}</p>}
							</div>

							<div className="space-y-2">
								<Label htmlFor="reason">{t('adjustPoints.fields.reason')}</Label>
								<Textarea
									id="reason"
									placeholder={t('adjustPoints.placeholders.reason')}
									{...registerAdjust('reason')}
									rows={3}
								/>
								{adjustErrors.reason && <p className="text-sm text-destructive">{adjustErrors.reason.message}</p>}
							</div>

							<div className="p-3 bg-muted rounded-lg text-center">
								<div className="text-sm text-muted-foreground">{t('adjustPoints.newBalance')}</div>
								<div className={`text-2xl font-bold ${newBalance < 0 ? 'text-destructive' : ''}`}>
									{newBalance.toLocaleString()}
								</div>
							</div>

							<div className="flex justify-end gap-3 pt-4">
								<Button type="button" variant="outline" onClick={() => setShowAdjustPointsDialog(false)} disabled={adjustPointsMutation.isPending}>
									{t('adjustPoints.cancel')}
								</Button>
								<Button type="submit" disabled={adjustPointsMutation.isPending || newBalance < 0}>
									{adjustPointsMutation.isPending ? tCommon('saving') : t('adjustPoints.submit')}
								</Button>
							</div>
						</form>
					</DialogContent>
				</Dialog>
			)}
		</div>
	)
}
