import { expect, it } from 'vitest'

import en from '@/locales/en/reports.json'
import es from '@/locales/es/reports.json'

// Los valores de `JournalEntrySource` del SERVIDOR. Sin texto, el libro diario enseñaba la clave: «EXPENSE» (hz:5c5a6715:D7).
const ORIGENES = ['MANUAL', 'PAYMENT', 'REFUND', 'CFDI', 'COGS', 'ADJUSTMENT', 'OPENING', 'EXPENSE', 'DEPRECIATION']

it('cada origen de póliza tiene su etiqueta en los dos idiomas', () => {
  expect(Object.keys(es.journal.source).sort()).toEqual([...ORIGENES].sort())
  expect(Object.keys(en.journal.source).sort()).toEqual([...ORIGENES].sort())
})
