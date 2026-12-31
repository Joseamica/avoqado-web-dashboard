import type { ConContactoOculto } from '@/components/ContactoOculto'

export type CreditPurchaseStatus = 'ACTIVE' | 'EXHAUSTED' | 'EXPIRED' | 'REFUNDED'
export type CreditTransactionType = 'PURCHASE' | 'REDEEM' | 'EXPIRE' | 'REFUND' | 'ADJUST'

export interface CreditPackItem {
	id: string
	productId: string
	/** hz:3a184f5b:D5: `allowCreditRedemption`, `deletedAt` y `active` llegan en la lista del panel (no en otras respuestas). */
	product: { id: string; name: string; type: string; price: number; imageUrl?: string; duration?: number; allowCreditRedemption?: boolean; deletedAt?: string | null; active?: boolean }
	/** Un renglón Ilimitado trae 99,999 por dentro: nunca se enseña (D679). */
	quantity: number
	unlimited?: boolean
	/** hz:cf6cbc51:D5: sólo si el renglón sirve para varias clases con una cantidad. `productId` es la primera que se eligió y aquí van las
	 * demás; `covers` las trae TODAS, por nombre (sus banderas, sólo en la lista). Una sola clase, o un SERVIDOR anterior: no llegan. */
	alsoProductIds?: string[]
	covers?: { id: string; name: string; type: string; allowCreditRedemption?: boolean; deletedAt?: string | null; active?: boolean }[]
}

export const CREDIT_PACK_BADGE_ICONS = ['star', 'tag', 'flame', 'heart', 'sparkles', 'trophy'] as const
export type CreditPackBadgeIcon = (typeof CREDIT_PACK_BADGE_ICONS)[number]

export interface CreditPack {
	id: string
	venueId: string
	name: string
	description?: string
	price: number
	currency: string
	validityDays?: number | null
	/** hz:79185340:D6: los días corren desde la primera clase reservada, no desde la compra. Ausente (SERVIDOR viejo) = apagado. */
	validityStartsOnFirstClass?: boolean
	maxPerCustomer?: number
	active: boolean
	displayOrder: number
	stripeProductId?: string
	stripePriceId?: string
	items: CreditPackItem[]
	/** Etiqueta destacada que sale arriba del paquete en la página de reservas. */
	badgeText?: string | null
	badgeIcon?: CreditPackBadgeIcon | null
	/** hz:3a184f5b:D5: clases que hoy impiden venderlo (inactivas, borradas o sin «Acepta paquetes»). Vacío o ausente = se vende. */
	clasesSinPaquetes?: string[]
	createdAt: string
	updatedAt: string
}

export interface CreditPackPurchase {
	id: string
	venueId: string
	customerId: string
	customer: ConContactoOculto & { id: string; firstName?: string; lastName?: string; email?: string; phone?: string }
	creditPackId: string
	creditPack: { name: string }
	purchasedAt: string
	expiresAt?: string | null
	/** hz:79185340:D6: días de vigencia que corren desde la primera clase. `null` o ausente = compra normal; con número y `expiresAt`
	 * vacío, todavía no se estrena (no hay primera clase). */
	daysFromFirstClass?: number | null
	status: CreditPurchaseStatus
	/** hz:c222f6db:D4: el estado que se ENSEÑA. Una compra vencida sigue `ACTIVE` en `status` (cambiarle el vencimiento la revive) y aquí dice
	 * `EXPIRED`. Los botones se deciden con `status`. Un SERVIDOR anterior no lo manda. */
	displayStatus?: CreditPurchaseStatus
	amountPaid: number
	itemBalances: CreditItemBalance[]
	/** Sólo en compras con un Ilimitado (D679): faltas contadas por reserva; no castigan. */
	faltas?: { noLlego: number; cancelTarde: number }
	/** Sólo si la compra se pagó en el folio de la tienda (hz:433063d4:D18). */
	origen?: { folio: string; orderId: string }
	/** hz:c222f6db:D1: la trajeron de otro sistema (Excel); aquí no se cobró. */
	importada?: boolean
	/** Sólo si se devolvió desde el folio: lo devuelto de verdad (todas las devoluciones del renglón), en centavos. */
	/** `devueltoCents` falta si quien lo ve no puede ver pagos. */
	devolucion?: { estado: 'DEVUELTO'; origen?: 'PUERTA' | 'RETIRAR' | 'POR_FUERA'; devueltoCents?: number; quien: string; at: string; clasesRetiradas: number }
	createdAt: string
	/** La versión que se vio: «Cambiar vencimiento» la manda para no pisar un cambio de otra persona. */
	updatedAt?: string
}

export interface CreditItemBalance {
	id: string
	productId: string
	product: { id: string; name: string; type: string; imageUrl?: string }
	originalQuantity: number
	remainingQuantity: number
	/** Ilimitado (D679): las cantidades son 99,999 por dentro y no se enseñan. */
	unlimited?: boolean
	/** hz:cf6cbc51:D5: sólo si el saldo sirve para varias: TODAS, por nombre. `type`: un SERVIDOR anterior no lo manda. */
	covers?: { id: string; name: string; type?: string }[]
}

export interface CreditTransaction {
	id: string
	venueId: string
	customerId: string
	customer: ConContactoOculto & { firstName?: string; lastName?: string; email?: string; phone?: string }
	type: CreditTransactionType
	quantity: number
	reason?: string
	reservationId?: string
	creditItemBalance?: { unlimited?: boolean; product: { id: string; name: string } }
	/** hz:cf6cbc51:D5: la clase de la reserva que lo usó. Sólo viene si el saldo sirve para varias clases y el movimiento nació de una
	 * reserva; sin él, el nombre es el de `product`, como siempre. */
	usedFor?: { name: string; startsAt: string }
	creditPackPurchase?: { creditPack: { name: string } }
	createdBy?: { staff: { firstName: string; lastName: string } } | null
	createdAt: string
}

export interface CreateCreditPackRequest {
	name: string
	description?: string
	price: number
	currency?: string
	validityDays?: number
	/** Sólo se manda prendido: apagado no se manda (hz:79185340:D6). */
	validityStartsOnFirstClass?: boolean
	maxPerCustomer?: number
	displayOrder?: number
	badgeText?: string | null
	badgeIcon?: CreditPackBadgeIcon | null
	/** Cada renglón manda `unlimited` (true o false): así el SERVIDOR sabe que es un panel nuevo (D679, W4). Un Ilimitado no
	 * manda cantidad. Por lo mismo `alsoProductIds` va siempre, aunque sea `[]` (hz:cf6cbc51:D5). */
	items: { productId: string; alsoProductIds: string[]; quantity?: number; unlimited: boolean }[]
}

export type UpdateCreditPackRequest = Omit<Partial<CreateCreditPackRequest>, 'maxPerCustomer' | 'validityDays'> & {
	active?: boolean
	/** `null` quita los días de validez; con ellos se apaga «desde la primera clase» (hz:79185340:D6). Al crear no se manda. */
	validityDays?: number | null
	/** `null` quita el máximo por cliente (hz:bfb358f8:D1); al crear no se manda. */
	maxPerCustomer?: number | null
}

export interface PurchaseQueryParams {
	customerId?: string
	status?: CreditPurchaseStatus[]
	/** Nombre, correo o teléfono de la clienta. */
	search?: string
	page?: number
	limit?: number
}

export interface TransactionQueryParams {
	customerId?: string
	type?: CreditTransactionType[]
	/** Nombre, correo o teléfono de la clienta. */
	search?: string
	page?: number
	limit?: number
}

export interface PaginatedResponse<T> {
	data: T[]
	/** `searchCapped`: la búsqueda encontró a más clientes que el tope; sólo viene lo de los más nuevos. */
	meta: { page: number; limit: number; total: number; totalPages: number; searchCapped?: boolean }
}
