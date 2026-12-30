import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { planOfferService, type PlanDeLaOferta, type PlanesPublicos } from '@/services/planOffer.service'
import { getTierForFeature, type ListasDelServidor, type TierId } from '@/config/plan-catalog'

export type { PlanDeLaOferta }

export type OfertaDePlanes =
  | ({ estado: 'servidor' } & PlanesPublicos)
  /** Cargando, o cualquier respuesta que no es 200 (404 incluido): no hay montos que enseñar, nunca los de hoy en su lugar (r3 #1). */
  | { estado: 'cargando' | 'sinDato' }

/** `liga` (planes libres): la de un plan oculto, en su propia llave; la global la leen los candados de todas las pantallas.
 * `soloReciente` (registro): nunca un dato de más de un minuto, p. ej. sin red o al volver a la pestaña; se renueva antes de vencer. */
export function usePlanOffer(opciones?: { enabled?: boolean; liga?: string | null; soloReciente?: boolean }): OfertaDePlanes {
  const liga = opciones?.liga || undefined
  const { data, isPending, isError, isStale } = useQuery({
    queryKey: liga ? ['plan-offer', liga] : ['plan-offer'],
    queryFn: () => planOfferService.get(liga),
    staleTime: 60_000,
    retry: 1,
    // Un candado cambia en minutos sin recargar (Codex r7 #6): se refresca solo con la pestaña visible y al volver a ella.
    refetchInterval: opciones?.soloReciente ? 45_000 : 5 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    enabled: opciones?.enabled ?? true,
  })
  // Una lectura que falla (también un refetch con `data` viejo) es «sin dato»: nunca montos de una lectura anterior.
  if (isError || (opciones?.soloReciente && data && isStale)) return { estado: 'sinDato' }
  if (data) return { estado: 'servidor', ...data }
  return { estado: isPending ? 'cargando' : 'sinDato' }
}

export type NombresDeFunciones = NonNullable<PlanesPublicos['featureNames']>

export type ServidorDeFunciones = ListasDelServidor & { nombres: NombresDeFunciones }

const completas = (
  nombres: NombresDeFunciones | undefined,
  free: string[] | undefined,
  pro: string[] | undefined,
  premium: string[] | undefined,
): ServidorDeFunciones | null =>
  nombres && free && pro && premium
    ? { listas: { FREE: free, PRO: pro, PREMIUM: premium }, editables: new Set(Object.keys(nombres)), nombres }
    : null

/**
 * Las listas de funciones de la oferta, sólo si vienen COMPLETAS: si falta cualquiera de las tres o `featureNames` (servidor
 * anterior, cargando, error), `null` y todo se decide con el mapa de hoy. Nunca una lista que falta se lee como vacía.
 */
export function listasDelServidor(oferta: OfertaDePlanes): ServidorDeFunciones | null {
  if (oferta.estado !== 'servidor') return null
  return completas(oferta.featureNames, oferta.FREE?.features, oferta.PRO?.features, oferta.PREMIUM?.features)
}

/**
 * Lo que se ENSEÑA (viñetas de las tarjetas y filas generadas de la comparación) sólo con una versión del editor
 * (`offerVersion !== null`): la v1 de producción ya manda listas y sus textos deben quedar idénticos a hoy. Los candados sí
 * usan las listas siempre (`listasDelServidor`).
 */
export const listasDelEditor = (oferta: OfertaDePlanes): ServidorDeFunciones | null =>
  oferta.estado === 'servidor' && oferta.offerVersion !== null ? listasDelServidor(oferta) : null

export type PlanDeFuncion = (code: string) => TierId | null

const planDeFuncionCon =
  (servidor: ListasDelServidor | null): PlanDeFuncion =>
  code =>
    servidor ? getTierForFeature(code, servidor) : getTierForFeature(code)

/**
 * El plan que ABRE una función (candados, cartel y etiquetas): como `planDeFuncion`, pero un código que ni el servidor edita ni
 * el mapa de hoy conoce sigue en Pro, como siempre. `null` sólo cuando el servidor la quitó de todos los planes.
 */
const planQueAbreCon =
  (servidor: ListasDelServidor | null): PlanDeFuncion =>
  code =>
    planDeFuncionCon(servidor)(code) ?? (servidor?.editables.has(code) ? null : 'PRO')

/** «¿Desde qué plan?» con las listas del servidor; sin ellas, el mapa de hoy. */
export const planDeFuncionDe = (oferta: OfertaDePlanes): PlanDeFuncion => planDeFuncionCon(listasDelServidor(oferta))
export const planQueAbreDe = (oferta: OfertaDePlanes): PlanDeFuncion => planQueAbreCon(listasDelServidor(oferta))

/** Las listas completas de la oferta, el mismo objeto entre renders mientras la oferta no cambie. */
function useServidorDeFunciones(): ServidorDeFunciones | null {
  const oferta = usePlanOffer()
  const s = oferta.estado === 'servidor' ? oferta : null
  const [nombres, free, pro, premium] = [s?.featureNames, s?.FREE?.features, s?.PRO?.features, s?.PREMIUM?.features]
  return useMemo(() => completas(nombres, free, pro, premium), [nombres, free, pro, premium])
}

/** La misma función entre renders mientras la oferta no cambie (sirve en dependencias de memos y efectos). */
export function usePlanDeFuncion(): PlanDeFuncion {
  const servidor = useServidorDeFunciones()
  return useMemo(() => planDeFuncionCon(servidor), [servidor])
}

export function usePlanQueAbre(): PlanDeFuncion {
  const servidor = useServidorDeFunciones()
  return useMemo(() => planQueAbreCon(servidor), [servidor])
}

type TierDeNombre = 'FREE' | 'PRO' | 'PREMIUM' | 'ENTERPRISE'

/** Con offerVersion null (o sin datos): el nombre localizado de hoy; con una del editor (≥ 2), su displayName. Un nombre no es dinero. */
export function nombreDelPlanDe(oferta: OfertaDePlanes, tier: TierDeNombre, t: (key: string) => string): string {
  // Un nivel que la oferta no trae (ENTERPRISE, o uno desconocido como 'GRATIS') cae al nombre localizado: nunca truena.
  if (
    (tier === 'FREE' || tier === 'PRO' || tier === 'PREMIUM') &&
    oferta.estado === 'servidor' &&
    oferta.offerVersion !== null &&
    oferta.offerVersion >= 2
  )
    return oferta[tier]?.displayName ?? t(`plan.tiers.${tier.toLowerCase()}.name`)
  return t(`plan.tiers.${tier.toLowerCase()}.name`)
}

export function nombreDeGratisEnBeneficios(oferta: OfertaDePlanes, t: TFunction, idioma?: string): string {
  // Los textos de herencia en francés usaban «Free» antes del editor.
  return nombreDelPlanDe(oferta, 'FREE', idioma === 'fr' ? key => t(key, { lng: 'en' }) : t)
}

export function useNombreDelPlan(tier: TierDeNombre, opciones?: { enabled?: boolean }): string {
  const { t } = useTranslation('billing')
  return nombreDelPlanDe(usePlanOffer(opciones), tier, t)
}

/** Para listas y mapas: UNA lectura de la oferta y una función que da el nombre de cualquier plan (un hook no va dentro de un `map`). */
export function useNombresDelPlan(cotizacion?: CotizadoParaNombres): (tier: TierDeNombre | string) => string {
  const { t } = useTranslation('billing')
  const oferta = usePlanOffer()
  return tier => nombreConCotizacion(oferta, tier, t, cotizacion)
}

/** Lo único que se lee de la cotización firmada de GET `/plan`: el nombre de cada plan de esa versión. */
export type CotizadoParaNombres = { planes?: Partial<Record<'PRO' | 'PREMIUM', { displayName: string } | undefined>> } | undefined

/** Con una cotización firmada, el nombre sale de ELLA (el mismo que el precio que se cobra); si no, de la oferta vigente. */
export function nombreConCotizacion(
  oferta: OfertaDePlanes,
  tier: string,
  t: (key: string) => string,
  cotizacion?: CotizadoParaNombres,
): string {
  const nivel = tier.toUpperCase()
  const cotizado = nivel === 'PRO' || nivel === 'PREMIUM' ? cotizacion?.planes?.[nivel]?.displayName : undefined
  return cotizado ?? nombreDelPlanDe(oferta, nivel as TierDeNombre, t)
}
