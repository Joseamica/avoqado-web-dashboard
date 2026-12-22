import api from '@/api'
import type {
	CreditPack,
	CreditPackPurchase,
	CreditTransaction,
	CreateCreditPackRequest,
	UpdateCreditPackRequest,
	PurchaseQueryParams,
	TransactionQueryParams,
	PaginatedResponse,
} from '@/types/creditPack'

const buildPurchaseQueryString = (params: PurchaseQueryParams): string => {
	const searchParams = new URLSearchParams()
	if (params.page) searchParams.append('page', params.page.toString())
	if (params.limit) searchParams.append('limit', params.limit.toString())
	if (params.customerId) searchParams.append('customerId', params.customerId)
	if (params.status?.length) searchParams.append('status', params.status.join(','))
	if (params.search) searchParams.append('search', params.search)
	const qs = searchParams.toString()
	return qs ? `?${qs}` : ''
}

const buildTransactionQueryString = (params: TransactionQueryParams): string => {
	const searchParams = new URLSearchParams()
	if (params.page) searchParams.append('page', params.page.toString())
	if (params.limit) searchParams.append('limit', params.limit.toString())
	if (params.customerId) searchParams.append('customerId', params.customerId)
	if (params.type?.length) searchParams.append('type', params.type.join(','))
	if (params.search) searchParams.append('search', params.search)
	const qs = searchParams.toString()
	return qs ? `?${qs}` : ''
}

// El servidor manda los Decimal como texto («1450»). Sin convertirlos, el formulario de editar devolvía el precio como texto
// y el servidor rechazaba con «Se esperaba un número y llegó texto» (Mindform BSF, 22-nov-2026).
const conPreciosNumericos = (pack: CreditPack): CreditPack => ({
	...pack,
	price: Number(pack.price),
	items: pack.items?.map(item => (item.product ? { ...item, product: { ...item.product, price: Number(item.product.price) } } : item)),
})

/**
 * «Redimir» o «Ajustar», con la llave de su ventana. El «sí» de nuestra ruta trae el movimiento: un 200 con otra cosa (la página de un
 * intermediario) no prueba que quedó y, como no trae `response`, la ventana sigue en la duda.
 */
const mover = async (url: string, data: object, clave: string): Promise<void> => {
	const { data: movimiento } = await api.post(url, data, { headers: { 'Idempotency-Key': clave }, signal: AbortSignal.timeout(30_000) })
	if (!movimiento?.id) throw new Error('La respuesta no trae el movimiento')
}

export const creditPackService = {
	// ==================== CRUD ====================

	async getCreditPacks(venueId: string): Promise<CreditPack[]> {
		const response = await api.get(`/api/v1/dashboard/venues/${venueId}/credit-packs`)
		return response.data.map(conPreciosNumericos)
	},

	async getCreditPack(venueId: string, packId: string): Promise<CreditPack> {
		const response = await api.get(`/api/v1/dashboard/venues/${venueId}/credit-packs/${packId}`)
		return conPreciosNumericos(response.data)
	},

	async createCreditPack(venueId: string, data: CreateCreditPackRequest): Promise<CreditPack> {
		const response = await api.post(`/api/v1/dashboard/venues/${venueId}/credit-packs`, data)
		return response.data
	},

	async updateCreditPack(venueId: string, packId: string, data: UpdateCreditPackRequest): Promise<CreditPack> {
		const response = await api.patch(`/api/v1/dashboard/venues/${venueId}/credit-packs/${packId}`, data)
		return response.data
	},

	async deactivateCreditPack(venueId: string, packId: string): Promise<void> {
		await api.delete(`/api/v1/dashboard/venues/${venueId}/credit-packs/${packId}`)
	},

	// ==================== PURCHASES ====================

	async getPurchases(venueId: string, params: PurchaseQueryParams = {}): Promise<PaginatedResponse<CreditPackPurchase>> {
		const qs = buildPurchaseQueryString(params)
		const response = await api.get(`/api/v1/dashboard/venues/${venueId}/credit-packs/purchases${qs}`)
		const raw = response.data
		// Backend returns { purchases, total, page, limit, totalPages }
		return {
			data: raw.purchases ?? raw.data ?? [],
			meta: { page: raw.page ?? 1, limit: raw.limit ?? 20, total: raw.total ?? 0, totalPages: raw.totalPages ?? 1, searchCapped: raw.searchCapped },
		}
	},

	/** Las compras más nuevas de una clienta y cuántas son en total (`total` > las que vienen: hay más). */
	async getCustomerPurchases(venueId: string, customerId: string): Promise<{ purchases: CreditPackPurchase[]; total: number }> {
		const response = await api.get(`/api/v1/dashboard/venues/${venueId}/credit-packs/purchases/${customerId}`)
		// Backend returns { purchases, total, page, limit, totalPages } — same shape as the list endpoint.
		const raw = response.data
		const purchases: CreditPackPurchase[] = Array.isArray(raw) ? raw : (raw.purchases ?? raw.data ?? [])
		return { purchases, total: raw.total ?? purchases.length }
	},

	// ==================== TRANSACTIONS ====================

	async getTransactions(venueId: string, params: TransactionQueryParams = {}): Promise<PaginatedResponse<CreditTransaction>> {
		const qs = buildTransactionQueryString(params)
		const response = await api.get(`/api/v1/dashboard/venues/${venueId}/credit-packs/transactions${qs}`)
		const raw = response.data
		// Backend returns { transactions, total, page, limit, totalPages }
		return {
			data: raw.transactions ?? raw.data ?? [],
			meta: { page: raw.page ?? 1, limit: raw.limit ?? 20, total: raw.total ?? 0, totalPages: raw.totalPages ?? 1, searchCapped: raw.searchCapped },
		}
	},

	// ==================== BALANCE OPERATIONS ====================

	/**
	 * `clave`: la de la ventana (`useLlaveDeLaVentana`). `lastSeenTransactionId`: el último movimiento que la ventana ya enseñó (`null`: ninguno);
	 * si hay uno más nuevo, 409 «¿Es otro?». Con plazo: el SERVIDOR colgado no deja la ventana girando sin fin.
	 */
	async redeemItem(
		venueId: string,
		balanceId: string,
		data: { quantity: number; lastSeenTransactionId: string | null; reservationId?: string },
		clave: string,
	): Promise<void> {
		await mover(`/api/v1/dashboard/venues/${venueId}/credit-packs/balances/${balanceId}/redeem`, data, clave)
	},

	async adjustBalance(
		venueId: string,
		balanceId: string,
		data: { quantity: number; reason: string; lastSeenTransactionId: string | null },
		clave: string,
	): Promise<void> {
		await mover(`/api/v1/dashboard/venues/${venueId}/credit-packs/balances/${balanceId}/adjust`, data, clave)
	},

	async refundPurchase(venueId: string, purchaseId: string, data: { reason: string }): Promise<void> {
		await api.post(`/api/v1/dashboard/venues/${venueId}/credit-packs/purchases/${purchaseId}/refund`, data)
	},

	/** hz:c222f6db:D2: `expiresOn` es `AAAA-MM-DD`, el último día que sirve en la zona del negocio. */
	async changeExpiration(
		venueId: string,
		purchaseId: string,
		cambio: { expiresOn: string; reason: string; lastSeenUpdatedAt: string },
	): Promise<{ expiresAt: string; reservationsAfter: number }> {
		const { data } = await api.put(`/api/v1/dashboard/venues/${venueId}/credit-packs/purchases/${purchaseId}/expiration`, cambio, {
			signal: AbortSignal.timeout(30_000),
		})
		// Como en `mover`: un 200 que no trae lo guardado no prueba que quedó.
		if (!data?.expiresAt) throw new Error('La respuesta no trae el vencimiento')
		return data
	},
}

export default creditPackService
