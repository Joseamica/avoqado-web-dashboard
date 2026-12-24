import { expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import { toDetailRows } from '../formatActivity'

// hz:7ec64f51:D15 — lo que escribe `corregirGuia` del servidor se lee en español, también lo de adentro de «Antes» y «Después».
it('la guía corregida dice paquetería y número, antes y después', () => {
  const claves = es.activityLog.detailKeys as Record<string, string>
  const filas = toDetailRows(
    { orderNumber: 'TPV-1', antes: { carrier: 'DHL', trackingNumber: 'MALA' }, despues: { carrier: 'Estafeta', trackingNumber: 'BUENA' } },
    k => claves[k] ?? null,
    w => w,
  )
  expect(filas.map(f => `${f.label}: ${f.value}`)).toEqual([
    'Folio: TPV-1',
    'Antes: Paquetería: DHL · Número de guía: MALA',
    'Después: Paquetería: Estafeta · Número de guía: BUENA',
  ])
})

it('el renglón nombra el pedido en español, no «TerminalOrder»', () => {
  expect((es.activityLog.entities as Record<string, string>).TerminalOrder).toBe('Pedido de terminales')
})
