import i18next from 'i18next'
import { describe, expect, it } from 'vitest'
import enPacks from '@/locales/en/creditPacks.json'
import enCustomers from '@/locales/en/customers.json'
import esPacks from '@/locales/es/creditPacks.json'
import esCustomers from '@/locales/es/customers.json'
import { palabrasDelPaquete, tiposDe } from '../palabrasDelPaquete'

const CLASE = 'CLASS'
const CITA = 'APPOINTMENTS_SERVICE'

describe('hz:05efe1a4:D2 · la palabra sale de lo que trae el paquete', () => {
  it.each([
    ['una clase', [CLASE], undefined, undefined],
    ['varias clases', [CLASE, CLASE], undefined, undefined],
    ['citas', [CITA, CITA], 'cita', 'creditos'],
    ['clases y citas', [CLASE, CITA], 'mixto', 'creditos'],
    ['sin productos', [], 'mixto', 'creditos'],
    ['un tipo que no llegó', [CLASE, undefined], 'mixto', 'creditos'],
    ['un evento', ['EVENT'], 'mixto', 'creditos'],
    ['sólo algo que no se reserva', ['FOOD_AND_BEV'], 'mixto', 'creditos'],
    ['una clase y un shake: el shake no decide «clase», pero ya no son puras clases', [CLASE, 'FOOD_AND_BEV'], undefined, 'creditos'],
    ['una cita y un shake', ['REGULAR', CITA], 'cita', 'creditos'],
  ])('%s', (_caso, tipos, reserva, unidad) => {
    expect(palabrasDelPaquete(tipos)).toEqual({ reserva: reserva ? { context: reserva } : {}, unidad: unidad ? { context: unidad } : {} })
  })

  it('de un renglón para varios productos cuentan todos', () => {
    const paraVarios = { product: { type: CLASE }, covers: [{ type: CLASE }, { type: CITA }] }
    expect(tiposDe([paraVarios, { product: { type: CLASE } }])).toEqual([CLASE, CITA, CLASE])
    // Un SERVIDOR anterior no manda el tipo de cada una: no se adivina.
    expect(tiposDe([{ product: { type: CLASE }, covers: [{}, {}] }])).toEqual([undefined, undefined])
  })
})

/** [llave, count, clase (lo de siempre), cita, mezclado]. */
const RESERVA: Record<'es' | 'en', [string, number | undefined, string, string, string][]> = {
  es: [
    [
      'creditPacks:form.fields.validityStartsOnFirstClass',
      undefined,
      'Contar los días desde la primera clase reservada',
      'Contar los días desde la primera cita reservada',
      'Contar los días desde la primera clase o cita reservada',
    ],
    [
      'creditPacks:form.validityStartsOnFirstClassHelp',
      undefined,
      'Si compra hoy y su primera clase es el 15 de enero, sus 30 días empiezan el 15 de enero. Si nunca reserva, no vence. Sólo aplica a compras nuevas.',
      'Si compra hoy y su primera cita es el 15 de enero, sus 30 días empiezan el 15 de enero. Si nunca reserva, no vence. Sólo aplica a compras nuevas.',
      'Si compra hoy y su primera clase o cita es el 15 de enero, sus 30 días empiezan el 15 de enero. Si nunca reserva, no vence. Sólo aplica a compras nuevas.',
    ],
    [
      'creditPacks:form.unlimitedHelp',
      undefined,
      'Personal: sólo a nombre de quien lo compra, un lugar por clase',
      'Personal: sólo a nombre de quien lo compra, un lugar por cita',
      'Personal: sólo a nombre de quien lo compra, un lugar por clase o cita',
    ],
    [
      'creditPacks:expiration.stopsFirstClass',
      undefined,
      'Con una fecha puesta, deja de contar desde la primera clase.',
      'Con una fecha puesta, deja de contar desde la primera cita.',
      'Con una fecha puesta, deja de contar desde la primera clase o cita.',
    ],
    [
      'creditPacks:validity.fromFirstClass',
      1,
      '1 día desde la primera clase',
      '1 día desde la primera cita',
      '1 día desde la primera clase o cita',
    ],
    [
      'creditPacks:validity.fromFirstClass',
      30,
      '30 días desde la primera clase',
      '30 días desde la primera cita',
      '30 días desde la primera clase o cita',
    ],
    [
      'creditPacks:validity.notStarted',
      1,
      'Empieza en su primera clase · 1 día',
      'Empieza en su primera cita · 1 día',
      'Empieza en su primera clase o cita · 1 día',
    ],
    [
      'creditPacks:validity.notStarted',
      30,
      'Empieza en su primera clase · 30 días',
      'Empieza en su primera cita · 30 días',
      'Empieza en su primera clase o cita · 30 días',
    ],
    [
      'creditPacks:unlimited.notStarted',
      1,
      'Ilimitado · empieza en su primera clase · 1 día',
      'Ilimitado · empieza en su primera cita · 1 día',
      'Ilimitado · empieza en su primera clase o cita · 1 día',
    ],
    [
      'creditPacks:unlimited.notStarted',
      30,
      'Ilimitado · empieza en su primera clase · 30 días',
      'Ilimitado · empieza en su primera cita · 30 días',
      'Ilimitado · empieza en su primera clase o cita · 30 días',
    ],
    [
      'customers:detail.credits.notStarted',
      1,
      'Empieza en su primera clase · 1 día',
      'Empieza en su primera cita · 1 día',
      'Empieza en su primera clase o cita · 1 día',
    ],
    [
      'customers:detail.credits.notStarted',
      30,
      'Empieza en su primera clase · 30 días',
      'Empieza en su primera cita · 30 días',
      'Empieza en su primera clase o cita · 30 días',
    ],
    [
      'customers:import.fromFirstClass',
      undefined,
      'sus días empiezan con su primera clase',
      'sus días empiezan con su primera cita',
      'sus días empiezan con su primera clase o cita',
    ],
    [
      'customers:import.acceptAll.NO_SE_PUEDE_USAR',
      3,
      'Aceptar los 3 sin clases disponibles',
      'Aceptar los 3 sin citas disponibles',
      'Aceptar los 3 sin clases ni citas disponibles',
    ],
  ],
  en: [
    [
      'creditPacks:form.fields.validityStartsOnFirstClass',
      undefined,
      'Count the days from the first booked class',
      'Count the days from the first booked appointment',
      'Count the days from the first booked class or appointment',
    ],
    [
      'creditPacks:form.validityStartsOnFirstClassHelp',
      undefined,
      'If they buy today and their first class is on January 15, their 30 days start on January 15. If they never book, it never expires. Only applies to new purchases.',
      'If they buy today and their first appointment is on January 15, their 30 days start on January 15. If they never book, it never expires. Only applies to new purchases.',
      'If they buy today and their first class or appointment is on January 15, their 30 days start on January 15. If they never book, it never expires. Only applies to new purchases.',
    ],
    [
      'creditPacks:form.unlimitedHelp',
      undefined,
      "Personal: only in the buyer's name, one spot per class",
      "Personal: only in the buyer's name, one spot per appointment",
      "Personal: only in the buyer's name, one spot per class or appointment",
    ],
    [
      'creditPacks:expiration.stopsFirstClass',
      undefined,
      'Once you set a date, it stops counting from the first class.',
      'Once you set a date, it stops counting from the first appointment.',
      'Once you set a date, it stops counting from the first class or appointment.',
    ],
    [
      'creditPacks:validity.fromFirstClass',
      1,
      '1 day from the first class',
      '1 day from the first appointment',
      '1 day from the first class or appointment',
    ],
    [
      'creditPacks:validity.fromFirstClass',
      30,
      '30 days from the first class',
      '30 days from the first appointment',
      '30 days from the first class or appointment',
    ],
    [
      'creditPacks:validity.notStarted',
      1,
      'Starts on their first class · 1 day',
      'Starts on their first appointment · 1 day',
      'Starts on their first class or appointment · 1 day',
    ],
    [
      'creditPacks:validity.notStarted',
      30,
      'Starts on their first class · 30 days',
      'Starts on their first appointment · 30 days',
      'Starts on their first class or appointment · 30 days',
    ],
    [
      'creditPacks:unlimited.notStarted',
      1,
      'Unlimited · starts on their first class · 1 day',
      'Unlimited · starts on their first appointment · 1 day',
      'Unlimited · starts on their first class or appointment · 1 day',
    ],
    [
      'creditPacks:unlimited.notStarted',
      30,
      'Unlimited · starts on their first class · 30 days',
      'Unlimited · starts on their first appointment · 30 days',
      'Unlimited · starts on their first class or appointment · 30 days',
    ],
    [
      'customers:detail.credits.notStarted',
      1,
      'Starts on their first class · 1 day',
      'Starts on their first appointment · 1 day',
      'Starts on their first class or appointment · 1 day',
    ],
    [
      'customers:detail.credits.notStarted',
      30,
      'Starts on their first class · 30 days',
      'Starts on their first appointment · 30 days',
      'Starts on their first class or appointment · 30 days',
    ],
    [
      'customers:import.fromFirstClass',
      undefined,
      'its days start with the first class',
      'its days start with the first appointment',
      'its days start with the first class or appointment',
    ],
    [
      'customers:import.acceptAll.NO_SE_PUEDE_USAR',
      3,
      'Accept all 3 with no available classes',
      'Accept all 3 with no available appointments',
      'Accept all 3 with no available classes or appointments',
    ],
  ],
}

/** [llave, clases (lo de siempre), créditos], con 1 y con 3. */
const CANTIDADES: Record<'es' | 'en', [string, string, string][]> = {
  es: [
    ['returned', 'Devuelto por Q el F: $1, {1 clase|3 clases}', 'Devuelto por Q el F: $1, {1 crédito|3 créditos}'],
    ['returnedNoWho', 'Devuelto el F: $1, {1 clase|3 clases}', 'Devuelto el F: $1, {1 crédito|3 créditos}'],
    ['retired', 'Retirado por Q el F: {1 clase|3 clases}', 'Retirado por Q el F: {1 crédito|3 créditos}'],
    ['retiredNoWho', 'Retirado el F: {1 clase|3 clases}', 'Retirado el F: {1 crédito|3 créditos}'],
    ['returnedNoAmount', 'Devuelto por Q el F: {1 clase|3 clases}', 'Devuelto por Q el F: {1 crédito|3 créditos}'],
    ['returnedNoWhoNoAmount', 'Devuelto el F: {1 clase|3 clases}', 'Devuelto el F: {1 crédito|3 créditos}'],
  ],
  en: [
    ['returned', 'Returned by Q on F: $1, {1 class|3 classes}', 'Returned by Q on F: $1, {1 credit|3 credits}'],
    ['returnedNoWho', 'Returned on F: $1, {1 class|3 classes}', 'Returned on F: $1, {1 credit|3 credits}'],
    ['retired', 'Removed by Q on F, {1 class|3 classes}', 'Removed by Q on F, {1 credit|3 credits}'],
    ['retiredNoWho', 'Removed on F, {1 class|3 classes}', 'Removed on F, {1 credit|3 credits}'],
    ['returnedNoAmount', 'Returned by Q on F, {1 class|3 classes}', 'Returned by Q on F, {1 credit|3 credits}'],
    ['returnedNoWhoNoAmount', 'Returned on F, {1 class|3 classes}', 'Returned on F, {1 credit|3 credits}'],
  ],
}

describe.each(['es', 'en'] as const)('los textos reales en %s: clase como siempre, cita y mezclado', lng => {
  const i18n = i18next.createInstance()
  i18n.init({
    lng,
    resources: { es: { creditPacks: esPacks, customers: esCustomers }, en: { creditPacks: enPacks, customers: enCustomers } },
    interpolation: { escapeValue: false },
  })
  const dice = (llave: string, tipos: string[], de: 'reserva' | 'unidad', datos: Record<string, unknown>) =>
    i18n.t(llave, { ...datos, ...palabrasDelPaquete(tipos)[de] })

  it.each(RESERVA[lng])('%s (%s)', (llave, count, clase, cita, mezclado) => {
    const datos = count === undefined ? {} : { count }
    expect(dice(llave, [CLASE], 'reserva', datos)).toBe(clase)
    expect(dice(llave, [CITA], 'reserva', datos)).toBe(cita)
    expect(dice(llave, [CLASE, CITA], 'reserva', datos)).toBe(mezclado)
  })

  it.each(CANTIDADES[lng])('origin.%s', (llave, clases, creditos) => {
    for (const [i, count] of [1, 3].entries()) {
      const con = (texto: string) => texto.replace(/\{(.*)\|(.*)\}/, (_m, uno, varios) => [uno, varios][i])
      const datos = { count, who: 'Q', date: 'F', amount: '$1' }
      expect(dice(`creditPacks:origin.${llave}`, [CLASE], 'unidad', datos)).toBe(con(clases))
      expect(dice(`creditPacks:origin.${llave}`, [CITA], 'unidad', datos)).toBe(con(creditos))
      expect(dice(`creditPacks:origin.${llave}`, [CLASE, CITA], 'unidad', datos)).toBe(con(creditos))
    }
  })

  it.each(['NUEVA', 'EXISTE'])('ya no le quedan … (%s)', clienta => {
    const llave = `customers:import.noPack.SIN_CLASES_${clienta}`
    const [clases, creditos] =
      lng === 'es' ? [/^ya no le quedan clases: /, /^ya no le quedan créditos: /] : [/^no classes left: /, /^no credits left: /]
    expect(dice(llave, [CLASE], 'unidad', {})).toMatch(clases)
    expect(dice(llave, [CITA], 'unidad', {})).toMatch(creditos)
    // Lo que no habla de cantidades no cambia.
    const vencido = `customers:import.noPack.VENCIDO_${clienta}`
    expect(dice(vencido, [CITA], 'unidad', {})).toBe(dice(vencido, [CLASE], 'unidad', {}))
  })
})
