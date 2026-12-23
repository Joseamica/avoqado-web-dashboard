import { describe, expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'

type Bitacora = { activityLog: { actions: Record<string, string>; detailKeys: Record<string, string> } }

// hz:de3ca3e4:D1 (plan v12 §1): contrato del SERVIDOR (`cashDrawerPosting.ts` y `cash-drawer.mobile.service.ts`). Un movimiento que
// entró a una caja ya cerrada deja esta acción sobre `CashDrawerSession`, con estos campos según quién lo escribió.
const CAMPOS = ['cause', 'eventId', 'amount', 'source', 'localId', 'amountPesos', 'insertedCount', 'localIds']

describe('bitácora: movimiento que llegó después de cerrar la caja', () => {
  for (const [lng, bundle] of [
    ['es', es],
    ['en', en],
  ] as const) {
    const b = (bundle as unknown as Bitacora).activityLog
    it(`${lng}: CASH_DRAWER_EVENT_AFTER_CLOSE y sus campos se leen`, () => {
      expect(b.actions.CASH_DRAWER_EVENT_AFTER_CLOSE).toEqual(expect.stringMatching(/\S/))
      for (const c of CAMPOS) expect(b.detailKeys[c], c).toEqual(expect.stringMatching(/\S/))
    })
  }
})
