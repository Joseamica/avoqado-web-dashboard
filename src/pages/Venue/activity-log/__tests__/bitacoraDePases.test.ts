import { describe, expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'

type Bitacora = {
  activityLog: {
    entities: Record<string, string>
    detailKeys: Record<string, string>
    detailValues: Record<string, Record<string, string>>
  }
}

// Lo que el server escribe de TotalPass y Wellhub (`src/services/aggregators`): sin etiqueta, el dueño leía «AggregatorBooking».
const ENTIDADES = ['AggregatorBooking', 'AggregatorConnection', 'AggregatorCapacityRule', 'AggregatorVisit']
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
  'late_AggregatorBooking',
  'late_Reservation',
  'maxSpots',
  'weekday_AggregatorCapacityRule',
  'startMinute_AggregatorCapacityRule',
  'scope_AggregatorCapacityRule',
  'classSessionId_AggregatorCapacityRule',
]
const VALORES: Record<string, string[]> = {
  provider: ['TOTALPASS', 'WELLHUB'],
  cause: ['CLASS_RESCHEDULED'],
  reason_AggregatorBooking: ['CLASS_FULL', 'CLASS_CANCELLED', 'NOT_ELIGIBLE', 'ALREADY_IN_CLASS', 'OTHER'],
  reason_AggregatorConnection: ['disconnect'],
  teardown: ['OK', 'NO_KEY', 'UNAUTHORIZED', 'NO_PLACE_ID', 'NETWORK', 'TIMEOUT', 'EXCEPTION'],
  scope_AggregatorCapacityRule: ['DEFAULT', 'WEEKLY'],
}

describe('bitácora: reservas y conexión de pases', () => {
  it.each([
    ['es', es],
    ['en', en],
  ])('%s: cada entidad, cada campo y cada valor del detalle tiene su etiqueta', (_lng, bundle) => {
    const { entities, detailKeys, detailValues } = (bundle as unknown as Bitacora).activityLog
    for (const e of ENTIDADES) expect(entities[e], e).toEqual(expect.any(String))
    for (const c of CAMPOS) expect(detailKeys[c], c).toEqual(expect.any(String))
    for (const [campo, valores] of Object.entries(VALORES))
      for (const v of valores) expect(detailValues[campo]?.[v], `${campo}.${v}`).toEqual(expect.any(String))
  })
})
