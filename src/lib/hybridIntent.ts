/** Recommendation only: no price, access or payment authorization survives here. */
const OFFER_KEY = 'avq_hybrid_offer_v1'
const attemptKey = (venueId: string) => `avq_hybrid_attempt_v1:${venueId}`
export function captureHybridOffer(search = window.location.search, now = Date.now()) {
  const slug = new URLSearchParams(search).get('hybridOffer')
  if (!slug || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(slug)) return
  try {
    localStorage.setItem(OFFER_KEY, JSON.stringify({ slug, savedAt: now }))
  } catch {
    /* recommendations never block signup */
  }
}
export function readHybridOffer(now = Date.now()): string | null {
  try {
    const value = JSON.parse(localStorage.getItem(OFFER_KEY) ?? 'null')
    return value &&
      /^[a-z0-9][a-z0-9-]{0,99}$/.test(value.slug) &&
      typeof value.savedAt === 'number' &&
      value.savedAt <= now &&
      now - value.savedAt < 86400000
      ? value.slug
      : null
  } catch {
    return null
  }
}
export type HybridAttempt = { id: string; clientKey: string }
export function saveHybridAttempt(venueId: string, attempt: HybridAttempt) {
  localStorage.setItem(attemptKey(venueId), JSON.stringify(attempt))
}
export function readHybridAttempt(venueId: string): HybridAttempt | null {
  try {
    const value = JSON.parse(localStorage.getItem(attemptKey(venueId)) ?? 'null')
    return value && typeof value.id === 'string' && typeof value.clientKey === 'string' ? value : null
  } catch {
    return null
  }
}
export function clearHybridAttempt(venueId: string, id: string) {
  if (readHybridAttempt(venueId)?.id === id) localStorage.removeItem(attemptKey(venueId))
}

export type HybridDraft = { lines: { id: string; slug: string; codes: string[] }[]; replace: string[]; drop: string[] }
const draftKey = (venueId: string) => `avq_hybrid_draft_v1:${venueId}`
export function saveHybridDraft(venueId: string, draft: HybridDraft, now = Date.now()) {
  localStorage.setItem(draftKey(venueId), JSON.stringify({ ...draft, savedAt: now }))
}
export function clearHybridDraft(venueId: string) {
  localStorage.removeItem(draftKey(venueId))
}
export function readHybridDraft(venueId: string, now = Date.now()): HybridDraft | null {
  try {
    const value = JSON.parse(localStorage.getItem(draftKey(venueId)) ?? 'null')
    const strings = (items: unknown): items is string[] =>
      Array.isArray(items) && items.length <= 100 && items.every(item => typeof item === 'string' && item.length > 0 && item.length <= 100)
    if (
      !value ||
      typeof value.savedAt !== 'number' ||
      value.savedAt > now ||
      now - value.savedAt >= 86400000 ||
      !Array.isArray(value.lines) ||
      value.lines.length > 8 ||
      !strings(value.replace) ||
      !strings(value.drop)
    )
      return null
    if (
      value.lines.some(
        (line: HybridDraft['lines'][number]) =>
          !line ||
          typeof line.id !== 'string' ||
          !line.id ||
          line.id.length > 100 ||
          typeof line.slug !== 'string' ||
          !/^[a-z0-9][a-z0-9-]{0,99}$/.test(line.slug) ||
          !strings(line.codes),
      )
    )
      return null
    return {
      lines: value.lines.map(({ id, slug, codes }: HybridDraft['lines'][number]) => ({ id, slug, codes })),
      replace: value.replace,
      drop: value.drop,
    }
  } catch {
    return null
  }
}

// Planes libres D3b: «Pagar ahora» y la tarjeta del plan guardan su intento ANTES de tocar la red (plan B2–B4, D3b «Un intento por
// toque»), uno por negocio. Guardar lanza si el almacenamiento falla: sin el intento guardado no se cobra. Sólo lo borra quien lo cerró.
const LLAVE_DEL_SERVIDOR = /^[A-Za-z0-9_-]{8,120}$/
export type PagoAhoraPendiente = { clientKey: string; purchaseId?: string }
const pagoAhoraKey = (venueId: string) => `avq_plan_pagar_ahora_v1:${venueId}`
/**
 * Una llave sirve para repetir EL MISMO toque (doble toque, corte, recarga), que pasa en minutos. Codex d3b r1 #4: una que quedó de otro
 * mes, reusada para una deuda nueva, le devolvería al SERVIDOR la compra vieja (ya pagada) y la pantalla diría «Listo».
 */
const VIGENCIA_DE_LA_LLAVE_MS = 24 * 60 * 60 * 1000
export function savePagoAhora(venueId: string, pago: PagoAhoraPendiente) {
  const guardada = readPagoAhora(venueId)
  // Al agregar la compra a la misma llave, la llave conserva su hora: la vigencia cuenta desde el toque.
  const desde = guardada?.clientKey === pago.clientKey ? guardadaEn(venueId) : null
  localStorage.setItem(pagoAhoraKey(venueId), JSON.stringify({ ...pago, savedAt: desde ?? Date.now() }))
}
function guardadaEn(venueId: string): number | null {
  try {
    const savedAt = JSON.parse(localStorage.getItem(pagoAhoraKey(venueId)) ?? 'null')?.savedAt
    return typeof savedAt === 'number' ? savedAt : null
  } catch {
    return null
  }
}
export function readPagoAhora(venueId: string): PagoAhoraPendiente | null {
  try {
    const value = JSON.parse(localStorage.getItem(pagoAhoraKey(venueId)) ?? 'null')
    if (!value || typeof value.clientKey !== 'string' || !LLAVE_DEL_SERVIDOR.test(value.clientKey)) return null
    if (typeof value.savedAt !== 'number' || Date.now() - value.savedAt > VIGENCIA_DE_LA_LLAVE_MS) return null
    return typeof value.purchaseId === 'string' && value.purchaseId
      ? { clientKey: value.clientKey, purchaseId: value.purchaseId }
      : { clientKey: value.clientKey }
  } catch {
    return null
  }
}
export function clearPagoAhora(venueId: string, clientKey: string) {
  if (readPagoAhora(venueId)?.clientKey === clientKey) localStorage.removeItem(pagoAhoraKey(venueId))
}

export type TarjetaPendiente = { setupIntentId: string }
const tarjetaKey = (venueId: string) => `avq_plan_tarjeta_v1:${venueId}`
export function saveTarjetaPendiente(venueId: string, tarjeta: TarjetaPendiente) {
  localStorage.setItem(tarjetaKey(venueId), JSON.stringify(tarjeta))
}
export function readTarjetaPendiente(venueId: string): TarjetaPendiente | null {
  try {
    const value = JSON.parse(localStorage.getItem(tarjetaKey(venueId)) ?? 'null')
    return value && typeof value.setupIntentId === 'string' && /^seti_[A-Za-z0-9]+$/.test(value.setupIntentId)
      ? { setupIntentId: value.setupIntentId }
      : null
  } catch {
    return null
  }
}
export function clearTarjetaPendiente(venueId: string, setupIntentId: string) {
  if (readTarjetaPendiente(venueId)?.setupIntentId === setupIntentId) localStorage.removeItem(tarjetaKey(venueId))
}
