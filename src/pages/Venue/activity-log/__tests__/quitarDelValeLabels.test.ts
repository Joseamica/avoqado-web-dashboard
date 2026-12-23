import { describe, expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'
import fr from '@/locales/fr/organization.json'
import { toDetailRows } from '../formatActivity'

type Bitacora = { activityLog: { actions: Record<string, string>; detailKeys: Record<string, string> } }

// `areaTicketV7.mobile.service.ts` (hz:310453f8:D2): lo que se guarda al quitar un producto de un vale, o bajarle piezas, en la caja.
const DATOS = {
  code: '9470000015',
  product: 'Bolillo',
  fromQuantity: 10,
  toQuantity: 8,
  weightKg: '1.250',
  amountBefore: '70.00',
  amountAfter: '56.00',
  ticketTotal: '275.00',
  lineId: 'renglon',
}

describe('bitácora: quitar un producto de un vale en la caja', () => {
  it('el dueño lee qué producto, cuántas piezas y de cuánto a cuánto', () => {
    const { actions, detailKeys } = (es as unknown as Bitacora).activityLog
    expect(actions.AREA_TICKET_LINE_ADJUSTED).toBe('Piezas de un producto de un vale cambiadas en la caja')
    expect(actions.AREA_TICKET_REMOVED_FROM_SALE).toBe('Vale completo quitado de la venta en la caja')
    const filas = toDetailRows(
      DATOS,
      k => detailKeys[k] ?? null,
      w => w,
    ).map(f => `${f.label}: ${f.value}`)
    expect(filas).toEqual([
      'Código: 9470000015',
      'Producto: Bolillo',
      'Piezas antes: 10',
      'Piezas ahora: 8',
      'Peso (kg): 1.250',
      'Importe antes (MXN): 70.00',
      'Importe ahora (MXN): 56.00',
      'Total del vale ahora (MXN): 275.00',
      'Id del renglón: renglon',
    ])
  })

  it('en los tres idiomas ninguna de sus llaves sale con su nombre técnico', () => {
    for (const b of [es, en, fr]) {
      const { actions, detailKeys } = (b as unknown as Bitacora).activityLog
      for (const texto of [
        actions.AREA_TICKET_LINE_ADJUSTED,
        actions.AREA_TICKET_REMOVED_FROM_SALE,
        ...Object.keys(DATOS).map(k => detailKeys[k]),
      ]) {
        expect(texto).toEqual(expect.stringMatching(/\S/))
      }
    }
  })
})
