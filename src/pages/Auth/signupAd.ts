// Only resolve public copy. Offer eligibility and the price still come from setup.
const ads = new Map([
  ['cafeteria_estados_v7', 'cafe'],
  ['restaurante_estados_v7', 'restaurant'],
  ['clases_bici_v9', 'cycling'],
  ['clases_pilates_v9', 'pilates'],
  ['salon_cita_v9', 'salon'],
  ['eventos_chat_v4', 'events'],
  ['boutique_chat_v4', 'boutique'],
  ['equipo_opcional_v1', 'equipment'],
])

export function signupAd(params: URLSearchParams) {
  if (params.get('utm_campaign') !== 'mx_registro_giros_t01' || ['oferta', 'hybridOffer', 'plan'].some(k => params.has(k))) return null
  const id = params.get('utm_content') ?? ''
  const key = ads.get(id)
  return key ? { id, key } : null
}

export function signupScreenProps(ad: ReturnType<typeof signupAd>) {
  return {
    signup_version: 'mobile_v1',
    signup_ad: ad?.id ?? 'generic',
    meta_browser: /FB_IAB|FBAN\/|FBAV\/|Instagram/i.test(navigator.userAgent),
  }
}
