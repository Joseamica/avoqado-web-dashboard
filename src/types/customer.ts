import type { ConContactoOculto } from '@/components/ContactoOculto'

// Customer Types

export interface Customer extends ConContactoOculto {
	id: string
	active?: boolean
	venueId: string
	firstName: string
	lastName: string
	email: string
	phone: string
	totalSpent: number
	averageOrderValue: number
	visitCount: number
	lastVisit: string | null
	loyaltyPoints: number
	customerGroupId: string | null
	customerGroup: CustomerGroupBasic | null
	createdAt: string
	updatedAt: string
	pendingOrderCount: number  // Count of pay-later orders
	pendingBalance: number      // Total balance pending
	// Cuánto de esas dos cifras es de encargos: se cobra en cada encargo, no en «Liquidar Saldo». Sin el campo, nada.
	pendingInWorkOrders?: { count: number; amount: number }
	// Campañas de correo (fase 0) — fecha civil 'YYYY-MM-DD' o null; consentimiento
	// vive SÓLO vía ConsentEvent en el servidor, este campo es la lectura derivada.
	birthDate?: string | null
	marketingConsent?: boolean
	// Referral program fields (Plan 1 backend additions)
	referralCode?: string | null
	referralCount?: number
	referralTier?: 'TIER_1' | 'TIER_2' | 'TIER_3' | null
	tierUnlockedAt?: string | null
	referredByCustomerId?: string | null
	/** Saldo a favor del cliente (centavos). Opcional: un server viejo no lo manda. `blocked` = sobre congelado, no «$0». */
	storeCredit?: { balanceCents: number; phoneLast4: string; giftCardId: string; blocked?: boolean } | null
	referredByCustomer?: {
		id: string
		firstName: string | null
		lastName: string | null
	} | null
}

export interface CustomerGroupBasic {
	id: string
	name: string
	color: string
}

export interface CustomerGroup {
	id: string
	venueId: string
	name: string
	description: string | null
	color: string
	autoAssignRules: unknown | null
	active: boolean
	customerCount?: number // Backend returns this instead of _count
	_count?: {
		customers: number
	}
	createdAt: string
	updatedAt: string
}

export interface CustomerWithOrders extends Customer {
	orders: CustomerOrder[]
}

export interface CustomerOrder {
	id: string
	orderNumber: string
	total: number
	status: string
	createdAt: string
}

// Loyalty Types

/** Un producto o una categoría elegidos en el programa de sellos, con su nombre. */
export interface FichaDelPrograma {
	id: string
	name: string
	archived: boolean
}

/** Una caja (POS de ANDROID, WINDOWS o iOS) que todavía no aplica las reglas nuevas de la tarjeta de sellos. */
export interface CajaQueNoAplica {
	name: string
	/** POS_ANDROID · POS_DESKTOP (WINDOWS) · POS_IOS */
	platform: string
	appVersion: string | null
}

/** Una parte del premio combo, como se GUARDA: un producto o «1 de una categoría». */
export type ParteDeConfig = { tipo: 'PRODUCTO'; productId: string } | { tipo: 'CATEGORIA'; categoryId: string }

/**
 * Una parte del combo como la LEE el panel: lo que se guardó más su ficha (el SERVIDOR manda `name` y `archived` en cada parte).
 */
export interface ParteDelPremio {
	tipo: 'PRODUCTO' | 'CATEGORIA'
	productId?: string
	categoryId?: string
	/** Nombre de la parte; un producto o categoría que ya no existe llega como `Ya no existe` con `archived: true`. */
	name?: string
	archived?: boolean
}

export interface LoyaltyConfig {
	id: string
	venueId: string
	pointsPerDollar: number
	pointsPerVisit: number
	redemptionRate: number
	minPointsRedeem: number
	pointsExpireDays: number | null
	/** Los puntos ganados antes de esta fecha cuentan sus días desde aquí (D27). Null = desde que se ganaron. */
	pointsExpireSince?: string | null
	active: boolean

	// ── Mecánica de SELLOS ──────────────────────────────────────────────────
	// 🔴 Banderas INDEPENDIENTES de los puntos, no un modo exclusivo: un gimnasio
	// puede querer puntos por gasto Y paquetes de clases a la vez.
	stampsEnabled: boolean
	/** Cuántos sellos pide una cartilla nueva. Al abrirse se congela en la cartilla. */
	stampsRequired: number
	/** Tope por cliente por día, contado en la zona horaria del negocio. 0 = sin tope. */
	maxStampsPerDay: number
	stampRewardType: 'FREE_PRODUCT' | 'FIXED_AMOUNT' | 'PERCENTAGE'
	/** Pesos o porcentaje según el tipo. Null cuando el premio es un producto. */
	stampRewardValue: number | null
	stampRewardProductId: string | null
	/** Tarjeta de sellos, fase 1: el premio puede ser «1 de una categoría» en lugar de un producto; nunca los dos. */
	stampRewardCategoryId?: string | null
	/** Lo que el cliente lee en su tarjeta. */
	stampRewardLabel: string
	/** Qué da sello: productos, servicios o clases. Las dos listas vacías = toda venta con cliente suma. Opcional: un servidor anterior no las manda. */
	stampEarnProductIds?: string[]
	stampEarnCategoryIds?: string[]
	/** Foto interna que arma el servidor con los productos de esas categorías. El panel ni la muestra ni la manda. */
	stampEarnCategoryProductIds?: string[]
	/**
	 * Los nombres de lo elegido, en la MISMA respuesta (campos opcionales: un servidor anterior no los manda). Un id que ya no existe
	 * llega como `{ id, name: 'Ya no existe', archived: true }`; uno borrado trae su nombre y `archived: true`.
	 */
	stampEarnProducts?: FichaDelPrograma[]
	stampEarnCategories?: FichaDelPrograma[]
	stampRewardProduct?: FichaDelPrograma | null
	stampRewardCategory?: FichaDelPrograma | null
	/** Premio combo (2 a 5 partes). `null`/ausente = el premio de una parte de siempre (o un SERVIDOR anterior). */
	stampRewardParts?: ParteDelPremio[] | null
	/**
	 * D1b: las cajas del negocio que todavía NO aplican «qué da sello» ni el premio de un producto o una categoría (regalan lo más caro).
	 * `[]` = todas al día; `null` = el SERVIDOR no lo pudo leer; ausente = un SERVIDOR anterior.
	 */
	stampRulesOutdatedDevices?: CajaQueNoAplica[] | null
	/** Fase 3: el negocio tiene algún paquete de créditos activo (su llegada con paquete puede sumar sello). Ausente = un SERVIDOR anterior: se lee como false. */
	sellsCreditPacks?: boolean

	createdAt: string
	updatedAt: string
}

export type LoyaltyTransactionType = 'EARN' | 'REDEEM' | 'EXPIRE' | 'ADJUST'

export interface LoyaltyTransaction {
	id: string
	customerId: string
	type: LoyaltyTransactionType
	points: number
	reason: string | null
	orderId: string | null
	order: {
		id: string
		orderNumber: string
		total: number
		createdAt: string
	} | null
	createdById: string | null
	createdBy: {
		id: string
		name: string
	} | null
	createdAt: string
}

// Paginated Responses

export interface PaginationMeta {
	totalMatches?: number
	searchCapped?: boolean
	totalCount: number
	pageSize: number
	currentPage: number
	totalPages: number
	hasNextPage: boolean
	hasPrevPage: boolean
}

export interface PaginatedCustomersResponse {
	data: Customer[]
	meta: PaginationMeta
}

export interface PaginatedCustomerGroupsResponse {
	data: CustomerGroup[]
	meta: PaginationMeta
}

/**
 * Aprobación de clientes — el negocio decide quién puede reservar en línea.
 * Sólo aplica cuando `requireCustomerApproval` está prendido en Ajustes de Reservaciones.
 */
export type CustomerApprovalStatus = 'APPROVED' | 'PENDING' | 'REJECTED'

export interface CustomerAwaitingApproval extends ConContactoOculto {
	id: string
	firstName: string | null
	lastName: string | null
	email: string | null
	phone: string | null
	approvalStatus: CustomerApprovalStatus
	/** Write-CAS: viaja de vuelta en la decisión para no pisar a quien decidió primero. */
	approvalVersion: number
	approvalRequestedAt: string | null
	accountActivatedAt: string | null
	createdAt: string
}

/**
 * 🔴 Meta PROPIA, no `PaginationMeta`.
 *
 * El endpoint devuelve `{ page, pageSize, total }` — no el shape de las listas viejas
 * (`totalCount`, `currentPage`, `totalPages`, `hasNextPage`…). Reusar `PaginationMeta` "porque
 * es paginado" tipaba una mentira: el conteo salía `undefined` en pantalla.
 */
export interface CustomerApprovalPaginationMeta {
	page: number
	pageSize: number
	total: number
}

export interface CustomersAwaitingApprovalResponse {
	data: CustomerAwaitingApproval[]
	meta: CustomerApprovalPaginationMeta
}

export interface CustomerApprovalDecisionResponse {
	approvalStatus: CustomerApprovalStatus
	approvalVersion: number
	/** `false` = ya estaba así; la decisión fue idempotente y no se avisó a nadie de nuevo. */
	changed: boolean
}

export interface PaginatedLoyaltyTransactionsResponse {
	data: LoyaltyTransaction[]
	meta: PaginationMeta
	currentBalance: number
}

// Customer Stats

export interface CustomerStats {
	totalCustomers: number
	newCustomersThisMonth: number
	averageOrderValue: number
	totalLifetimeValue: number
	topCustomers: Array<{
		id: string
		firstName: string
		lastName: string
		totalSpent: number
		visitCount: number
	}>
}

export interface CustomerGroupStats {
	totalCustomers: number
	averageOrderValue: number
	totalRevenue: number
	topCustomers: Array<{
		id: string
		firstName: string
		lastName: string
		totalSpent: number
		visitCount: number
	}>
}

// Request DTOs

export interface CreateCustomerRequest {
	firstName?: string
	lastName?: string
	email?: string
	phone?: string
	customerGroupId?: string
	/** Fecha civil 'YYYY-MM-DD'. Se OMITE (no se manda '') cuando el campo va vacío. */
	birthDate?: string
	marketingConsent?: boolean
}

export interface UpdateCustomerRequest {
	firstName?: string
	lastName?: string
	email?: string
	phone?: string
	customerGroupId?: string | null
	birthDate?: string | null
	marketingConsent?: boolean
}

/**
 * 🔴 El create/update puede devolver un `warning` cuando el cliente SÍ se creó/actualizó
 * pero el consentimiento de marketing NO se pudo capturar (p.ej. el venue no tiene aviso
 * de privacidad todavía). Nunca revierte la operación — sólo avisa. Ver Task 5 del server.
 */
export interface CustomerMutationResult {
	message: string
	customer: Customer
	warning?: 'CONSENT_NOT_CAPTURED'
	reason?: string
}

export interface CreateCustomerGroupRequest {
	name: string
	description?: string
	color: string
	autoAssignRules?: unknown
	active?: boolean
}

export interface UpdateCustomerGroupRequest {
	name?: string
	description?: string
	color?: string
	autoAssignRules?: unknown
	active?: boolean
}

export interface UpdateLoyaltyConfigRequest {
	pointsPerDollar?: number
	pointsPerVisit?: number
	redemptionRate?: number
	minPointsRedeem?: number
	pointsExpireDays?: number | null
	active?: boolean

	// Programa de sellos. El servidor valida los rangos (cartilla de 2 a 50, premio
	// coherente con su tipo, producto del mismo negocio) — aquí sólo se declaran para
	// que el campo llegue: sin esto TypeScript los rechaza y la pantalla no compila.
	stampsEnabled?: boolean
	stampsRequired?: number
	maxStampsPerDay?: number
	stampRewardType?: 'FREE_PRODUCT' | 'FIXED_AMOUNT' | 'PERCENTAGE'
	stampRewardValue?: number | null
	stampRewardProductId?: string | null
	stampRewardCategoryId?: string | null
	/** Premio combo: con él, producto y categoría van en null. `null` = sin combo. */
	stampRewardParts?: ParteDeConfig[] | null
	stampRewardLabel?: string
	// Qué da sello (máximo 200 de cada una). Vacío = todas las compras con cliente.
	stampEarnProductIds?: string[]
	stampEarnCategoryIds?: string[]
}

// ── Promociones de lealtad («sello doble», «puntos dobles») ────────────────
// No es la «Promoción» de combos y 2×1 (`types/discount.ts`): ésta multiplica o suma sellos y puntos.

export type LoyaltyPromotionStatus = 'ACTIVE' | 'SCHEDULED' | 'ENDED'
export type LoyaltyPromotionKind = 'MULTIPLY' | 'ADD'
export type LoyaltyPromotionLimit = 'NONE' | 'ONCE_PER_DAY' | 'ONCE_PER_PROMOTION'

export interface LoyaltyPromotion {
	id: string
	name: string
	kind: LoyaltyPromotionKind
	multiplier: number | null
	extraStamps: number | null
	extraPoints: number | null
	/** Calculado por el servidor en cada lectura. */
	status: LoyaltyPromotionStatus
	startsAt: string
	endsAt: string | null
	/** Cuándo se terminó a mano («Terminar ahora»). */
	endedAt: string | null
	/** Días del negocio ('AAAA-MM-DD'), para mostrar y editar sin pasar por la zona horaria del navegador. */
	startDate: string
	endDate: string | null
	/** 0 = domingo. Vacío = todos los días. */
	daysOfWeek: number[]
	timeFrom: string | null
	timeUntil: string | null
	productIds: string[]
	categoryIds: string[]
	/** Sólo los que siguen existiendo en el negocio, con su nombre actual. */
	products: { id: string; name: string }[]
	categories: { id: string; name: string }[]
	/** Pesos. */
	minSpend: number | null
	limit: LoyaltyPromotionLimit
	createdAt: string
	updatedAt: string
}

export interface LoyaltyPromotionInput {
	name: string
	kind: LoyaltyPromotionKind
	multiplier: number | null
	extraStamps: number | null
	extraPoints: number | null
	startDate: string
	endDate: string | null
	daysOfWeek: number[]
	timeFrom: string | null
	timeUntil: string | null
	productIds: string[]
	categoryIds: string[]
	minSpend: number | null
	limit: LoyaltyPromotionLimit
}

/** 🔴 Una promo ACTIVA sólo acepta esto: cualquier otra llave es un 409 aunque traiga el mismo valor. */
export interface LoyaltyPromotionEndDatePatch {
	endDate: string | null
}

export interface PaginatedLoyaltyPromotions {
	items: LoyaltyPromotion[]
	total: number
	page: number
	pageSize: number
}

export interface RedeemPointsRequest {
	points: number
	orderId: string
}

export interface RedeemPointsResponse {
	pointsRedeemed: number
	discountAmount: number
	newBalance: number
}

export interface AdjustPointsRequest {
	points: number
	reason: string
}

export interface AdjustPointsResponse {
	newBalance: number
}

export interface CalculatePointsRequest {
	amount: number
}

export interface CalculatePointsResponse {
	amount: number
	points: number
}

export interface CalculateDiscountRequest {
	points: number
	orderTotal: number
}

export interface CalculateDiscountResponse {
	points: number
	discountAmount: number
}

export interface LoyaltyBalanceResponse {
	customerId: string
	loyaltyPoints: number
	config: {
		redemptionRate: number
		minPointsRedeem: number
	}
}

export interface AssignCustomersRequest {
	customerIds: string[]
}

export interface AssignCustomersResponse {
	message: string
	assignedCount: number
}

export interface RemoveCustomersResponse {
	message: string
	removedCount: number
}
