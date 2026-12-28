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

const metaBrowser = /FB_IAB|FBAN\/|FBAV\/|Instagram/i

export function canUseGoogle(userAgent = navigator.userAgent) {
  if (metaBrowser.test(userAgent) || /(?:;\s*wv\)|\bLine\/|TikTok|Snapchat|WhatsApp|Messenger)/i.test(userAgent)) return false
  // Some iOS webviews leave out the host app and Safari tokens.
  return !/iPhone|iPad|iPod/i.test(userAgent) || /Safari\/|CriOS\/|FxiOS\/|EdgiOS\//i.test(userAgent)
}

export function signupScreenProps(ad: ReturnType<typeof signupAd>) {
  const userAgent = navigator.userAgent
  return {
    signup_version: 'email_code_v2',
    signup_ad: ad?.id ?? 'generic',
    meta_browser: metaBrowser.test(userAgent),
    google_available: canUseGoogle(userAgent),
  }
}
