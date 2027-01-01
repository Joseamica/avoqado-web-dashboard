/** Lo que se está escribiendo en el Cotizador, qué le falta y lo que se manda. Sin pantalla: se prueba desde `CotizadorModal.test.tsx`. */
import { llaveNueva } from '@/lib/llaveDeEnvio'
import type { ErrorDeCampo } from '@/pages/Settings/components/workOrders/borrador'
import type { PaymentLinkCustomer } from '@/services/paymentLink.service'
import type {
  AjustesVista,
  BorradorInput,
  CampoDeAjustes,
  CostosInput,
  CotizacionVista,
  DineroVista,
  FichaVista,
  PiezaInput,
  PiezaVista,
  TasaDeEncargo,
} from '@/types/workOrder'
import { aCentavos, Currency } from '@/utils/currency'
import { decimalesDe, leerImporte, leerNumero, normalizarNumero } from '@/utils/leerNumero'
import { comoSeEscribe } from '../ficha/dinero/campos'
import { anticipoDe, gananciaDe, precioCalculado, totalDe, vigenciaDe } from './calculo'

/** Los mismos topes que el SERVIDOR (`workOrder.schema.ts`), que vuelve a revisar. */
export const MAX = { piezas: 20, renglones: 30, costos: 40, datos: 12, fotos: 6, pesoDeFoto: 8 * 1024 * 1024 }
const TOTAL_MAXIMO = 99_999_999.99

/** Los números van como texto, para poder vaciarlos. `unitPrice: null` = nadie lo ha escrito: sale de los costos. */
export interface RenglonEscrito {
  id: string
  concept: string
  quantity: string
  unitPrice: string | null
  satProductKey?: string | null
  satUnitKey?: string | null
}
export interface CostoEscrito {
  id: string
  concept: string
  quantity: string
  unit: string
  unitCost: string
  extraPercent: string
}
/** `id` es también su `clientKey`: la misma en cada reintento. Sin `photoId`, todavía no se sube. */
export interface FotoEscrita {
  id: string
  photoId?: string
  archivo?: File
  previewUrl?: string
  visible: boolean
  locked?: boolean
  estado?: 'preparando' | 'subiendo' | 'fallo'
  /** Un intento se quedó sin respuesta: puede que ya esté en el SERVIDOR, aunque otro intento haya dicho que no. */
  enDuda?: boolean
}
export interface PiezaEscrita {
  id: string
  itemId?: string
  title: string
  /** Sólo lo que se capturó, con el nombre y la visibilidad que tenía al escribirse. */
  fields: PiezaInput['fields']
  lines: RenglonEscrito[]
  markupPercent: string
  costs: CostoEscrito[]
  /** Esta persona cambió los costos o la ganancia desde el último guardado. */
  costosTocados?: boolean
  photos: FotoEscrita[]
}
/** En un día o una hora: escrito a medias, o uno que no existe (31/02). No es lo mismo que vacío. Ordena después de cualquier día. */
export const A_MEDIAS = '¿?'

/** `depositAmount` y `validUntil` en `null` = nadie los ha tocado: siguen a los ajustes. */
export interface Escrito {
  customer: PaymentLinkCustomer | null
  ivaTratamiento: TasaDeEncargo
  pieces: PiezaEscrita[]
  depositAmount: string | null
  /** Lo recibido antes de usar Avoqado: va aparte del borrador. Vacío es que no hay. */
  receivedBefore: string
  validUntil: string | null
  promisedOn: string
  promisedTime: string
  terms: string
}

/** El SERVIDOR sólo acepta la forma con guiones, y `llaveNueva` no los pone fuera de HTTPS. */
export const uuid = () => llaveNueva().replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')

export const renglonNuevo = (unitPrice: string | null): RenglonEscrito => ({ id: uuid(), concept: '', quantity: '1', unitPrice })
export const costoNuevo = (unit: string): CostoEscrito => ({
  id: uuid(),
  concept: '',
  quantity: '1',
  unit,
  unitCost: '',
  extraPercent: '',
})
export const piezaNueva = (ajustes: AjustesVista): PiezaEscrita => ({
  id: uuid(),
  title: '',
  fields: [],
  lines: [renglonNuevo(null)],
  markupPercent: String(ajustes.markupPercent ?? ''),
  costs: [],
  photos: [],
})

/** ¿El precio de esta pieza guardada es justo el que sale de sus costos? Uno en $0 no: se vería como si faltara escribirlo. */
function salioDeSusCostos({ lines, costs }: PiezaVista, tasa: TasaDeEncargo): boolean {
  const [{ quantity, unitPrice }] = lines
  return lines.length === 1 && quantity === 1 && unitPrice > 0 && !!costs && precioCalculado(costs, tasa) === unitPrice
}

/** Con uno basta, aunque ya se haya regresado: desde ahí el SERVIDOR no acepta otra tasa de IVA. */
export const yaHayAbonos = (ficha: FichaVista | null) => !!ficha?.money?.movements.some(m => m.kind === 'PAYMENT')

/**
 * Lo que se ve al abrir. Un cambio nuevo a lo aprobado hereda la entrega de HOY (`ficha.promisedOn`), que se pudo mover después de aprobar. La
 * vigencia sólo se conserva si es de un borrador que sigue vigente: por eso «Renovar» es abrir esta misma ficha. El anticipo y el precio que habían
 * salido solos lo siguen siendo, salvo que ya haya algo acordado. Con un abono la tasa es la aprobada: un borrador de antes con otra ya no se podría guardar,
 * y no habría cómo corregirlo.
 */
export function escritoDe(ficha: FichaVista | null, ajustes: AjustesVista, hoy: string): Escrito {
  const cambio = ficha && (ficha.draft ?? ficha.pending)
  const cotizacion = ficha && (cambio ?? ficha.agreed)
  const entrega = cambio ?? ficha
  const borrador = ficha?.draft
  const sinAcordar = !ficha?.agreed
  return {
    customer: ficha && { ...ficha.customer, firstName: ficha.customer.name, lastName: null, email: null },
    ivaTratamiento: (yaHayAbonos(ficha) && ficha?.agreed ? ficha.agreed : cotizacion)?.ivaTratamiento ?? ajustes.ivaTratamiento,
    pieces: cotizacion
      ? cotizacion.pieces.map(p => ({
          id: uuid(),
          itemId: p.itemId,
          title: p.title,
          fields: p.fields.map(f => ({ ...f, ...ajustes.fields.find(hoy => hoy.key === f.key) })),
          lines: p.lines.map(({ amount: _amount, ...l }) => ({
            ...l,
            id: uuid(),
            quantity: String(l.quantity),
            unitPrice: sinAcordar && salioDeSusCostos(p, cotizacion.ivaTratamiento) ? null : l.unitPrice.toFixed(2),
          })),
          markupPercent: String(p.costs?.markupPercent ?? ajustes.markupPercent ?? ''),
          costs: (p.costs?.lines ?? []).map(c => ({
            id: uuid(),
            concept: c.concept,
            quantity: String(c.quantity),
            unit: c.unit,
            unitCost: c.unitCost.toFixed(2),
            extraPercent: String(c.extraPercent),
          })),
          photos: ficha!.photos
            .filter(f => f.itemId === p.itemId)
            .map(f => ({ id: f.id, photoId: f.id, previewUrl: f.previewUrl, locked: f.locked, visible: p.photoIds.includes(f.id) })),
        }))
      : [piezaNueva(ajustes)],
    depositAmount:
      !cotizacion || (sinAcordar && cotizacion.depositAmount === anticipoDe(cotizacion.total, ajustes.depositPercent))
        ? null
        : cotizacion.depositAmount.toFixed(2),
    receivedBefore: ficha?.receivedBefore ? comoSeEscribe(ficha.receivedBefore) : '',
    validUntil: borrador && borrador.validUntil >= hoy ? borrador.validUntil : null,
    promisedOn: entrega?.promisedOn ?? '',
    promisedTime: entrega?.promisedTime ?? '',
    terms: (cotizacion ? cotizacion.terms : ajustes.terms) ?? '',
  }
}

/** Un dato como se enseña. `deHoy`: ya se escribió, y desde entonces cambió en Configuración. */
export interface DatoDeLaPieza extends CampoDeAjustes {
  value: string
  deHoy?: CampoDeAjustes
}
/** Los que se piden hoy, y los que esta pieza ya traía aunque ya no se pidan. Lo escrito se queda como se capturó; lo vacío sigue a los ajustes. */
export function datosDe(pieza: PiezaEscrita, ajustes: AjustesVista): DatoDeLaPieza[] {
  return [
    ...ajustes.fields.map(({ key, label, visibleToCustomer }): DatoDeLaPieza => {
      const deHoy = { key, label, visibleToCustomer }
      const escrito = pieza.fields.find(f => f.key === key)
      if (!escrito?.value.trim()) return { ...deHoy, value: escrito?.value ?? '' }
      return { ...escrito, ...((escrito.label !== label || escrito.visibleToCustomer !== visibleToCustomer) && { deHoy }) }
    }),
    ...pieza.fields.filter(f => !ajustes.fields.some(a => a.key === f.key)),
  ]
}
export const conDato = (pieza: PiezaEscrita, { key, label, visibleToCustomer, value }: DatoDeLaPieza): PiezaEscrita => {
  const dato = { key, label, visibleToCustomer, value }
  const estaba = pieza.fields.some(f => f.key === key)
  return { ...pieza, fields: estaba ? pieza.fields.map(f => (f.key === key ? dato : f)) : [...pieza.fields, dato] }
}

/** `null`: algo no se puede leer. Lo que sigue vacío cuenta como cero, para que agregar un costo no borre el precio mientras se llena. */
function costosDe(p: PiezaEscrita): CostosInput | null {
  const leer = (texto: string, lee = leerNumero) => (texto.trim() ? lee(texto) : 0)
  const markupPercent = leer(p.markupPercent)
  const lines = p.costs.map(c => ({
    concept: c.concept.trim(),
    quantity: leer(c.quantity),
    unit: c.unit.trim(),
    unitCost: leer(c.unitCost, leerImporte),
    extraPercent: leer(c.extraPercent),
  }))
  const seLee = markupPercent !== null && lines.every(c => c.quantity !== null && c.unitCost !== null && c.extraPercent !== null)
  return seLee ? ({ markupPercent, lines } as CostosInput) : null
}

/** El precio que sale de los costos, si llena el renglón, lo que se ve en cada precio, y con eso el total y la ganancia. */
export function cuentasDe(p: PiezaEscrita, tasa: TasaDeEncargo, veCostos: boolean) {
  const costos = veCostos && p.costs.some(c => c.unitCost.trim()) ? costosDe(p) : null
  const calculado = (costos && precioCalculado(costos, tasa)) || null
  const llena = p.lines.length === 1 && leerNumero(p.lines[0].quantity) === 1
  const precios = p.lines.map(l => l.unitPrice ?? (llena && calculado ? calculado.toFixed(2) : ''))
  const total = totalDe(
    p.lines.flatMap((l, i) => {
      const [quantity, unitPrice] = [leerNumero(l.quantity), leerImporte(precios[i])]
      return quantity === null || unitPrice === null ? [] : [{ quantity, unitPrice }]
    }),
  )
  return { calculado, llena, precios, total, ganancia: costos && total > 0 ? gananciaDe(total, costos, tasa) : null }
}

/** Los precios que salían de los costos, como si los hubiera escrito: para cuando los costos ya no están o ya no se pueden ver. */
export const conPrecioFijo = (p: PiezaEscrita, tasa: TasaDeEncargo): PiezaEscrita => {
  const { precios } = cuentasDe(p, tasa, true)
  return { ...p, lines: p.lines.map((l, j) => ({ ...l, unitPrice: l.unitPrice ?? (precios[j] || null) })) }
}

const conMiles = (n: number) => n.toLocaleString('es-MX')
/** Vacío o a media escritura («12.», «$»): decirlo en cada tecla sólo estorba. */
const aMedias = (texto: string) => /(^|[.,$])$/.test(texto.trim())

export interface Contexto {
  ajustes: AjustesVista
  /** El día de hoy en la sucursal, 'YYYY-MM-DD'. */
  hoy: string
  veCostos: boolean
  /** Se puede anotar lo recibido antes de usar Avoqado. */
  puedeLoDeAntes: boolean
  /** El total aprobado, si ya lo hay. */
  acordado?: number
}

/**
 * Qué está mal, por campo y en el orden de la pantalla, y lo que se manda si no hay nada mal. `alMandar`: lo que se puede guardar (y aprobar), pero el
 * SERVIDOR no deja mandar.
 */
export function revisar(e: Escrito, { ajustes, hoy, veCostos, puedeLoDeAntes, acordado }: Contexto) {
  const errores: Record<string, ErrorDeCampo> = {}
  const alMandar: Record<string, ErrorDeCampo> = {}
  const texto = (campo: string, valor: string, max: number, falta?: string) => {
    const limpio = valor.trim()
    if (!limpio && falta) errores[campo] = { texto: falta, falta: true }
    if (limpio.length > max) errores[campo] = { texto: 'errors.tooLong', datos: { max: conMiles(max), n: conMiles(limpio.length) } }
    return limpio
  }
  const numero = (campo: string, valor: string, vale: (n: number) => boolean, decimales: number, mal: string, datos?: object) => {
    const escrito = normalizarNumero(valor)
    const n = Number(escrito ?? NaN)
    if (!vale(n) || decimalesDe(escrito!) > decimales) errores[campo] = { texto: mal, datos: { ...datos }, falta: aMedias(valor) }
    return n
  }
  const cantidad = (campo: string, valor: string) => numero(campo, valor, n => n > 0 && n < 1e8, 4, 'errors.quantity')
  const porcentaje = (campo: string, valor: string) => numero(campo, valor, n => n >= 0 && n <= 1000, 2, 'errors.percent', { max: 1000 })
  const importe = (campo: string, valor: string) => {
    const n = leerImporte(valor) ?? NaN
    if (!(n < 1e8)) errores[campo] = { texto: 'errors.amount', falta: aMedias(valor) }
    return n
  }

  if (!e.customer) errores['customer-search'] = { texto: 'customer.required', falta: true }
  let total = 0
  const pieces = e.pieces.map((p, i): PiezaInput => {
    const de = `piece-${i}`
    const cuentas = cuentasDe(p, e.ivaTratamiento, veCostos)
    total = totalDe([
      { quantity: 1, unitPrice: total },
      { quantity: 1, unitPrice: cuentas.total },
    ])
    const title = texto(`${de}-title`, p.title, 120, 'piece.nameRequired')
    const fields = datosDe(p, ajustes)
      .map(({ key, label, visibleToCustomer, value }) => ({
        key,
        label,
        value: texto(`${de}-field-${key}`, value, 200),
        visibleToCustomer,
      }))
      .filter(f => f.value)
    if (fields.length > MAX.datos) errores[`${de}-fields`] = { texto: 'piece.tooManyFields', datos: { max: MAX.datos, n: fields.length } }
    // Sin mandar, el SERVIDOR los deja como estaban: van sólo los de una pieza nueva o los que esta persona cambió. La lista vacía los quita.
    const mandaCostos = veCostos && (p.itemId ? p.costosTocados : p.costs.length > 0)
    const costs = mandaCostos && {
      lines: p.costs.map((c, j) => ({
        concept: texto(`${de}-cost-${j}-concept`, c.concept, 160, 'lines.conceptRequired'),
        quantity: cantidad(`${de}-cost-${j}-quantity`, c.quantity),
        unit: texto(`${de}-cost-${j}-unit`, c.unit, 40, 'costs.unitRequired'),
        unitCost: importe(`${de}-cost-${j}-unitCost`, c.unitCost),
        extraPercent: porcentaje(`${de}-cost-${j}-extraPercent`, c.extraPercent.trim() || '0'),
      })),
      // Sin costos la ganancia no sale en la pantalla: nadie podría corregirla.
      markupPercent: p.costs.length ? porcentaje(`${de}-markupPercent`, p.markupPercent) : 0,
    }
    const lines = p.lines.map(({ id: _id, ...l }, j) => ({
      ...l,
      concept: texto(`${de}-line-${j}-concept`, l.concept, 160, 'lines.conceptRequired'),
      quantity: cantidad(`${de}-line-${j}-quantity`, l.quantity),
      unitPrice: importe(`${de}-line-${j}-unitPrice`, cuentas.precios[j]),
    }))
    const photoIds = p.photos.flatMap(f => (f.visible && f.photoId ? [f.photoId] : []))
    return { ...(p.itemId && { itemId: p.itemId }), title, fields, lines, ...(costs && { costs }), photoIds }
  })

  const validUntil = e.validUntil ?? vigenciaDe(hoy, ajustes.validityDays, e.promisedOn)
  if (e.promisedOn === A_MEDIAS) errores.promisedOn = { texto: 'delivery.dayIncomplete' }
  if (e.promisedTime === A_MEDIAS) errores.promisedTime = { texto: 'delivery.timeIncomplete' }
  if (e.promisedTime && !e.promisedOn) errores.promisedOn = { texto: 'delivery.dayMissing', falta: true }
  if (e.promisedOn && e.promisedOn < hoy) alMandar.promisedOn = { texto: 'delivery.past' }
  if (validUntil === A_MEDIAS) errores.validUntil = { texto: 'delivery.dayIncomplete' }
  else if (!validUntil) errores.validUntil = { texto: 'delivery.validUntilRequired', falta: true }
  else if (validUntil < hoy) alMandar.validUntil = { texto: 'delivery.validityPast' }
  else if (e.promisedOn && validUntil > e.promisedOn && !alMandar.promisedOn)
    alMandar.validUntil = { texto: 'delivery.validityAfterDelivery' }
  const terms = texto('terms', e.terms, 3000)

  if (total > TOTAL_MAXIMO) errores.total = { texto: 'money.tooMuch' }
  const anticipoDeHoy = anticipoDe(total, ajustes.depositPercent)
  const anticipo = e.depositAmount ?? anticipoDeHoy.toFixed(2)
  const depositAmount = importe('depositAmount', anticipo)
  if (depositAmount > total) errores.depositAmount = { texto: 'money.depositTooMuch', falta: total === 0 }
  const recibidoAntes = puedeLoDeAntes && e.receivedBefore.trim() ? importe('receivedBefore', e.receivedBefore) : 0
  const tope = acordado ?? total
  if (recibidoAntes > tope)
    errores.receivedBefore = { texto: 'money.receivedBeforeTooMuch', datos: { amount: Currency(tope) }, falta: tope === 0 }

  const draft: BorradorInput = {
    ivaTratamiento: e.ivaTratamiento,
    pieces,
    depositAmount,
    validUntil,
    promisedOn: e.promisedOn || null,
    promisedTime: e.promisedTime || null,
    terms: terms || null,
  }
  return { errores, alMandar, draft, total, anticipo, anticipoDeHoy, recibidoAntes, vigencia: validUntil }
}

/**
 * Qué pasaría con lo recibido si el cliente aprueba este total: sus frases, en orden. Sólo adelanta, mientras se escribe; el «no» es del SERVIDOR. Sin sus
 * cifras, o sin nada recibido, no dice nada. `antes`: lo recibido antes de usar Avoqado, como está escrito.
 */
export function avisoDelPrecio(
  total: number,
  money: DineroVista | undefined,
  antes: number,
): { texto: string; datos?: Record<string, string> }[] {
  if (!money || !total || money.received + antes <= 0) return []
  const sube = aCentavos(total - money.agreed)
  if (!sube) return []
  const frase = (texto: string, amount: number) => ({ texto, datos: { amount: Currency(amount) } })
  const sigue = frase('priceStays', money.agreed)
  const abierta = money.accounts.find(a => a.state === 'OPEN')
  // Una cuenta pagada no se vuelve a escribir: lo que suba va en otra.
  if (sube > 0)
    return [!abierta && money.accounts.some(a => a.state === 'PAID') ? { texto: 'priceAdditional' } : frase('priceAdds', sube), sigue]

  const sobra = aCentavos(-sube - (money.remaining + money.receivedBefore - antes))
  if (sobra <= 0) return [sigue]
  const recibido = aCentavos(money.received + antes)
  if (abierta && sobra <= aCentavos(abierta.total - abierta.remaining))
    return [{ texto: 'priceBelowPaid', datos: { received: Currency(recibido), amount: Currency(sobra) } }]
  if (!money.received && antes > total) return [{ texto: 'priceBelowBefore' }]
  // Ya pagado, regresar dinero no dejaría bajarlo: aquí sólo se dice lo que sí se sabe.
  return recibido > total ? [frase('priceUnderReceived', recibido)] : []
}

/**
 * ¿Lo guardado es justo esto? Una pieza que ya existía tiene que ser la misma; el id de una nueva lo pone el SERVIDOR y no se compara. Tampoco los costos
 * que no se mandaron de una que ya existía: se quedan como estén. Los datos en blanco no van en ninguno de los dos.
 * `fotos: false`: sin mirar cuáles eligió, porque todavía faltan por subir y las elegidas se guardan juntas al final.
 */
export function esLoMismo(draft: BorradorInput, guardado: CotizacionVista | null, { fotos = true } = {}): boolean {
  const huella = (d: BorradorInput) =>
    JSON.stringify([
      d.ivaTratamiento,
      d.depositAmount,
      d.validUntil,
      d.promisedOn,
      d.promisedTime,
      d.terms || null,
      d.pieces.map((p, i) => [
        draft.pieces[i]?.itemId && p.itemId,
        p.title,
        p.fields.map(f => [f.key, f.label, f.value, f.visibleToCustomer]),
        p.lines.map(l => [l.concept, l.quantity, l.unitPrice, l.satProductKey ?? null, l.satUnitKey ?? null]),
        p.costs?.lines.length && !(draft.pieces[i]?.itemId && !draft.pieces[i].costs)
          ? [p.costs.markupPercent, p.costs.lines.map(c => [c.concept, c.quantity, c.unit, c.unitCost, c.extraPercent])]
          : null,
        fotos && [...(p.photoIds ?? [])].sort(),
      ]),
    ])
  return !!guardado && huella(draft) === huella(guardado)
}

/** Lo que la persona perdería al salir: lo escrito, sin lo que pone el sistema. Lo recibido antes, por su cifra: «300» y «300.00» son lo mismo. */
export const loEscrito = (e: Escrito) =>
  JSON.stringify([
    {
      ...e,
      customer: e.customer?.id,
      pieces: null,
      receivedBefore: e.receivedBefore.trim() ? (leerImporte(e.receivedBefore) ?? e.receivedBefore) : 0,
    },
    e.pieces.map(p => [
      p.itemId, // quitar una y poner otra igual también es un cambio
      p.title,
      p.fields.filter(f => f.value.trim()),
      p.markupPercent,
      [...p.lines, ...p.costs].map(({ id: _id, ...renglon }) => renglon),
      p.photos.map(f => [f.photoId ?? f.id, f.visible]),
    ]),
  ])

export const estaVacia = (p: PiezaEscrita) =>
  !p.title.trim() &&
  !p.costs.length &&
  !p.photos.length &&
  !p.fields.some(f => f.value.trim()) &&
  !p.lines.some(l => l.concept.trim() || l.unitPrice?.trim())
