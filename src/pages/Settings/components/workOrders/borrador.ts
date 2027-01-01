import type { ReactNode } from 'react'
import { normalizeSearch } from '@/lib/utils'
import type { AjustesInput, AjustesVista, Plantilla } from '@/types/workOrder'
import { decimalesDe, normalizarNumero } from '@/utils/leerNumero'

/** Los mismos topes que el SERVIDOR (`workOrder.schema.ts` y `ajustes.service.ts`), que vuelve a revisar. */
export const MAX_ETAPAS = 10
export const MAX_DATOS = 12

export type EtapaDelBorrador = AjustesInput['stages'][number]
export type DatoDelBorrador = AjustesInput['fields'][number]
/** Lo que se está escribiendo: los números van como texto, para poder vaciarlos. `markupPercent: null` = no puede ver costos. */
export interface Borrador extends Pick<
  AjustesVista,
  'enabled' | 'preset' | 'itemNoun' | 'ivaTratamiento' | 'satProductKey' | 'satUnitKey'
> {
  depositPercent: string
  markupPercent: string | null
  validityDays: string
  terms: string
  howToPay: string
  contactPhone: string
  fields: DatoDelBorrador[]
  stages: EtapaDelBorrador[]
}
/** `falta`: está vacío. Se dice hasta que se toca «Guardar»; lo que no cabe, de inmediato. */
export interface ErrorDeCampo {
  texto: string
  datos?: Record<string, unknown>
  falta?: boolean
}
/** Lo que un campo necesita para decir su error: `props` lo liga (y le da su id, `wo-<campo>`) y `texto` lo escribe debajo. */
export interface AvisosDeCampo {
  props: (campo: string) => { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }
  texto: (campo: string) => ReactNode
}

const mismoNombre = (a: string, b: string) => normalizeSearch(a.trim()) === normalizeSearch(b.trim())
export const plantillaDe = (ajustes: AjustesVista, key: Plantilla['key']) => ajustes.presets.find(p => p.key === key)

export function borradorDe(a: AjustesVista): Borrador {
  return {
    enabled: a.enabled,
    preset: a.preset,
    itemNoun: a.itemNoun,
    ivaTratamiento: a.ivaTratamiento,
    satProductKey: a.satProductKey,
    satUnitKey: a.satUnitKey,
    depositPercent: String(a.depositPercent),
    markupPercent: a.markupPercent === null ? null : String(a.markupPercent),
    validityDays: String(a.validityDays),
    terms: a.terms ?? '',
    howToPay: a.howToPay ?? '',
    contactPhone: a.contactPhone ?? '',
    fields: a.fields.map(({ key, label, visibleToCustomer }) => ({ key, label, visibleToCustomer })),
    // Quien nunca la configuró no tiene etapas: empieza con las de su plantilla, a la vista y sin guardar.
    stages: a.configured
      ? a.stages.map(({ id, name }) => ({ id, name }))
      : (plantillaDe(a, a.preset)?.stages ?? []).map(name => ({ name })),
  }
}

/** ¿Cambiar de plantilla se llevaría algo del negocio? No, si todavía no guarda etapas y lo que se ve es la plantilla tal cual. */
export function tieneAlgoPropio(b: Borrador, plantilla: Plantilla | undefined): boolean {
  const deLaPlantilla = {
    itemNoun: plantilla?.itemNoun,
    stages: plantilla?.stages,
    fields: plantilla?.fields.map(f => [f.label, f.visibleToCustomer]),
  }
  const escrito = { itemNoun: b.itemNoun, stages: b.stages.map(s => s.name), fields: b.fields.map(f => [f.label, f.visibleToCustomer]) }
  return b.stages.some(s => s.id) || JSON.stringify(escrito) !== JSON.stringify(deLaPlantilla)
}

/** Lo que ya existía con ese nombre sigue siendo lo mismo: conserva sus piezas (etapa) o lo ya anotado (dato). */
export function conPlantilla(b: Borrador, p: Plantilla): Borrador {
  return {
    ...b,
    preset: p.key,
    itemNoun: p.itemNoun,
    stages: p.stages.map(name => ({ ...b.stages.find(s => s.id && mismoNombre(s.name, name)), name })),
    fields: p.fields.map(f => b.fields.find(actual => actual.key && mismoNombre(actual.label, f.label)) ?? f),
  }
}

const conMiles = (n: number) => n.toLocaleString('es-MX')

/** Qué está mal, por campo y en el orden de la pantalla, y lo que se manda si no hay nada mal. */
export function revisar(b: Borrador, ajustes: AjustesVista): { errores: Record<string, ErrorDeCampo>; input: AjustesInput } {
  const errores: Record<string, ErrorDeCampo> = {}
  const texto = (campo: string, valor: string, max: number, falta?: string) => {
    const limpio = valor.trim()
    if (!limpio && falta) errores[campo] = { texto: falta, falta: true }
    if (limpio.length > max) errores[campo] = { texto: 'errors.tooLong', datos: { max: conMiles(max), n: conMiles(limpio.length) } }
    return limpio
  }
  const numero = (campo: string, valor: string, [min, max]: [number, number], decimales: number, mal: string) => {
    const escrito = normalizarNumero(valor)
    const n = escrito === null ? NaN : Number(escrito)
    // `max` sin coma: en estos campos «1,000» no se entiende, y el aviso no puede pedirlo así.
    if (!(n >= min && n <= max) || decimalesDe(escrito!) > decimales)
      errores[campo] = { texto: mal, datos: { max }, falta: valor.trim() === '' }
    return n
  }

  const itemNoun = texto('itemNoun', b.itemNoun, 40, 'itemNoun.required')
  const stages = b.stages.map((etapa, i) => {
    const name = texto(`stage-${i}`, etapa.name, 60, 'stages.required')
    if (name && b.stages.some((otra, j) => j !== i && mismoNombre(otra.name, name))) errores[`stage-${i}`] = { texto: 'stages.repeated' }
    return { ...etapa, name }
  })
  if (stages.length === 0 && (b.enabled || ajustes.hasLive)) errores.stages = { texto: 'stages.none', falta: true }
  const fields = b.fields.map((dato, i) => ({ ...dato, label: texto(`field-${i}`, dato.label, 60, 'fields.required') }))
  const depositPercent = numero('depositPercent', b.depositPercent, [0, 100], 2, 'errors.percent')
  const markupPercent = b.markupPercent === null ? undefined : numero('markupPercent', b.markupPercent, [0, 1000], 2, 'errors.percent')
  const validityDays = numero('validityDays', b.validityDays, [1, 365], 0, 'errors.days')
  const terms = texto('terms', b.terms, 3000)
  const howToPay = texto('howToPay', b.howToPay, 2000)
  // Un número de México lleva 10 dígitos; el de otro país lo revisa el SERVIDOR.
  if (b.contactPhone && !/^\+(?!52)|^\+52\d{10}$/.test(b.contactPhone)) errores.contactPhone = { texto: 'errors.phone' }
  // Las dos o ninguna; se dice en la que falta.
  if (!b.satProductKey !== !b.satUnitKey)
    errores[b.satProductKey ? 'satUnitKey' : 'satProductKey'] = { texto: 'errors.satPair', falta: true }

  return {
    errores,
    input: {
      enabled: b.enabled,
      preset: b.preset,
      itemNoun,
      depositPercent,
      ...(markupPercent === undefined ? {} : { markupPercent }),
      validityDays,
      ivaTratamiento: b.ivaTratamiento,
      terms: terms || null,
      howToPay: howToPay || null,
      contactPhone: b.contactPhone || null,
      satProductKey: b.satProductKey,
      satUnitKey: b.satUnitKey,
      fields,
      stages,
      expectedVersion: ajustes.version,
    },
  }
}

/** ¿Lo escrito es justo lo que tiene el SERVIDOR? Sin contar los ids: a una etapa o un dato nuevo se los pone él. */
export function yaEstaGuardado(b: Borrador, ajustes: AjustesVista): boolean {
  const huella = (de: Borrador) =>
    JSON.stringify(revisar(de, ajustes).input, (llave, valor) => (llave === 'id' || llave === 'key' ? undefined : valor))
  return huella(b) === huella(borradorDe(ajustes))
}
