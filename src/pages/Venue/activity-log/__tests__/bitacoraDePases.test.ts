import { describe, expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'

type Bitacora = { activityLog: { entities: Record<string, string>; detailKeys: Record<string, string> } }

// Lo que el server escribe de TotalPass y Wellhub (`src/services/aggregators`): sin etiqueta, el dueño leía «AggregatorBooking».
const ENTIDADES = ['AggregatorBooking', 'AggregatorConnection', 'AggregatorCapacityRule']
const CAMPOS = [
  'provider',
  'externalBookingId',
  'sinClase',
  'externalPlaceName',
  'forced',
  'leftPublished',
  'futureBookings',
  'teardown',
  'linked_AggregatorConnection',
  'removed_AggregatorConnection',
]

describe('bitácora: reservas y conexión de pases', () => {
  it.each([
    ['es', es],
    ['en', en],
  ])('%s: cada entidad y cada campo del detalle tiene su etiqueta', (_lng, bundle) => {
    const { entities, detailKeys } = (bundle as unknown as Bitacora).activityLog
    for (const e of ENTIDADES) expect(entities[e], e).toEqual(expect.any(String))
    for (const c of CAMPOS) expect(detailKeys[c], c).toEqual(expect.any(String))
  })
})
