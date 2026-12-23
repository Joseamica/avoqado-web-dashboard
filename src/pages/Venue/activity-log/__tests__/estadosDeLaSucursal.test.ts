// La bitácora dice el estado de la sucursal en palabras (hz:nube0000:nb4b4dc6): los valores que escribe el SERVIDOR cuando
// Avoqado aprueba, suspende, reactiva o cierra un negocio. Sin su palabra saldría «ADMIN_SUSPENDED» tal cual.
import { describe, expect, it } from 'vitest'
import en from '@/locales/en/organization.json'
import es from '@/locales/es/organization.json'
import { detailValueOf, toDetailRows } from '../formatActivity'

// `VALID_TRANSITIONS` de `avoqado-server/src/services/dashboard/superadmin.service.ts`.
const ESTADOS = ['ONBOARDING', 'TRIAL', 'PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED', 'ADMIN_SUSPENDED', 'CLOSED']

describe('estado anterior y nuevo de la sucursal, en palabras', () => {
  it.each([
    ['es', es],
    ['en', en],
  ])('%s: todos los estados tienen su palabra en los dos campos', (_idioma, bundle) => {
    const valueOf = detailValueOf(() => bundle.activityLog.detailValues)
    for (const campo of ['previousStatus', 'newStatus']) {
      for (const estado of ESTADOS) expect(valueOf(campo, estado), `${campo} ${estado}`).toEqual(expect.stringMatching(/\S/))
    }
  })

  it('una suspensión hecha por Avoqado se lee completa, sin inglés', () => {
    const claves = es.activityLog.detailKeys as Record<string, string>
    const filas = toDetailRows(
      { previousStatus: 'ACTIVE', newStatus: 'ADMIN_SUSPENDED', reason: 'Falta de pago' },
      key => claves[key] ?? null,
      word => word,
      detailValueOf(() => es.activityLog.detailValues),
    )
    expect(filas.map(f => `${f.label}: ${f.value}`)).toEqual([
      'Estado anterior: Activa',
      'Estado nuevo: Suspendida por Avoqado',
      'Motivo: Falta de pago',
    ])
  })
})
