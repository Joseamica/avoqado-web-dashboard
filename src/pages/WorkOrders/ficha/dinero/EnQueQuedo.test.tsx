// «a la 1:05» y «a las 5:12», en los doce textos de la duda. Textos reales de es/.
import { render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { beforeAll, expect, it, vi } from 'vitest'
import workOrders from '@/locales/es/workOrders.json'
import { fichaConDinero } from '../../__fixtures__/fichaConDinero'

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))

import { EnQueQuedo } from './EnQueQuedo'

beforeAll(() => i18next.use(initReactI18next).init({ lng: 'es', defaultNS: 'workOrders', resources: { es: { workOrders } } }))

const [abono] = fichaConDinero.conDosAbonos.money.movements.filter(m => m.kind === 'PAYMENT')

it.each([
  ['la 1', '19:05', 'a la 1:05 p.m.'],
  ['las 5', '23:12', 'a las 5:12 p.m.'],
])('🔴 los doce textos de la duda, a %s', (_, utc, hora) => {
  const at = `2027-01-10T${utc}:00.000Z`
  const duda = { desde: new Date(at), importe: 300, vistos: [] }
  const nuevos = [
    { ...abono, id: 'de-ana', amount: 300, tip: 0, at, by: 'Ana' },
    { ...abono, id: 'de-nadie', amount: 50, tip: 0, at, by: null },
  ]
  render(
    <>
      {(['payment', 'correct', 'refund'] as const).map(de => (
        <div key={de}>
          <EnQueQuedo de={de} duda={duda} nuevos={nuevos} esElMio={() => false} />
          <EnQueQuedo de={de} duda={duda} nuevos={[]} esElMio={() => false} />
        </div>
      ))}
    </>,
  )
  const textos = screen.getAllByText(/ a las? /).map(p => p.textContent)
  expect(textos).toEqual([
    `Se anotó un abono de $300.00 ${hora} · Ana.`,
    `Se anotó un abono de $50.00 ${hora}`,
    `El tuyo de $300.00 ${hora} no aparece.`,
    `El abono que intentaste ${hora} no aparece.`,
    `Este abono se corrigió ${hora} · Ana.`,
    `Este abono se corrigió ${hora}`,
    `La tuya ${hora} no aparece.`,
    `La corrección que intentaste ${hora} no aparece.`,
    `Se regresaron $300.00 ${hora} · Ana.`,
    `Se regresaron $50.00 ${hora}`,
    `La tuya de $300.00 ${hora} no aparece.`,
    `La devolución que intentaste ${hora} no aparece.`,
  ])
})
