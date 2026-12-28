import { describe, expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'
import fr from '@/locales/fr/organization.json'
import { quienLoHizo } from '../formatActivity'
import { leerDe } from './leerDe'

const action = 'CASH_DRAWER_OPENED_NO_SALE'

// hz:e255fb63:D1 (Codex r2 #3 y #4): la bitácora no afirma que el cajón se abrió ni que lo hizo «el sistema».
describe('bitácora: «Abrir cajón» sin una venta', () => {
  it('de alguien cuya ficha se eliminó dice eso, no «Sistema»; lo demás sin ficha sigue siendo el sistema', () => {
    expect(quienLoHizo({ action, staff: null, data: { staffName: 'Alguien que ya no está en el equipo' } })).toBe(
      'Alguien que ya no está en el equipo',
    )
    expect(quienLoHizo({ action, staff: { firstName: 'Ana', lastName: 'Ruiz' }, data: {} })).toBe('Ana Ruiz')
    expect(quienLoHizo({ action, staff: null, data: null })).toBeNull()
    expect(quienLoHizo({ action: 'STAFF_REMOVED', staff: null, data: { staffName: 'Beto' } })).toBeNull()
  })

  it.each([
    ['es', es],
    ['en', en],
    ['fr', fr],
  ])('%s: el resultado y la hora se leen', (_, bundle) => {
    const leer = leerDe(bundle)
    for (const r of ['SENT', 'FAILED', 'UNKNOWN'])
      expect(leer(`activityLog.detailValues.result_CashDrawerNoSaleOpen.${r}`)).toEqual(expect.stringMatching(/\S/))
    for (const k of ['openedAt', 'receivedAt', 'result', 'staffName'])
      expect(leer(`activityLog.detailKeys.${k}_CashDrawerNoSaleOpen`)).toEqual(expect.stringMatching(/\S/))
  })

  it('el título dice que lo tocó, no que se abrió', () => {
    expect(es.activityLog.actions[action]).toBe('Tocó «Abrir cajón» sin una venta')
  })
})
