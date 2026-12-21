import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearPagoAhora,
  clearTarjetaPendiente,
  readPagoAhora,
  readTarjetaPendiente,
  savePagoAhora,
  saveTarjetaPendiente,
} from '../hybridIntent'

// Planes libres D3b (T1): «Pagar ahora» y la tarjeta guardan su intento ANTES de tocar la red, uno por negocio, y sólo lo borra quien
// lo cerró (una pestaña vieja no borra el intento de otra).
describe('intentos de «Tu plan» (D3b)', () => {
  let data: Map<string, string>
  beforeEach(() => {
    data = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
        removeItem: (key: string) => data.delete(key),
      },
    })
  })

  it('«Pagar ahora»: una llave por negocio, que gana su compra y sólo se borra con su llave', () => {
    savePagoAhora('a', { clientKey: 'llave-12345' })
    expect(readPagoAhora('a')).toEqual({ clientKey: 'llave-12345' })
    expect(readPagoAhora('b')).toBeNull()
    savePagoAhora('a', { clientKey: 'llave-12345', purchaseId: 'compra1' })
    expect(readPagoAhora('a')).toEqual({ clientKey: 'llave-12345', purchaseId: 'compra1' })
    clearPagoAhora('a', 'otra-llave-999')
    expect(readPagoAhora('a')).not.toBeNull()
    clearPagoAhora('a', 'llave-12345')
    expect(readPagoAhora('a')).toBeNull()
  })

  it('🔴 la llave de «Pagar ahora» vale 24 h: una de otro día no se reusa para otra deuda', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2027-01-20T10:00:00Z'))
      savePagoAhora('a', { clientKey: 'llave-12345' })
      vi.setSystemTime(new Date('2027-01-21T09:59:00Z'))
      expect(readPagoAhora('a')).toEqual({ clientKey: 'llave-12345' })
      vi.setSystemTime(new Date('2027-01-21T10:01:00Z'))
      expect(readPagoAhora('a')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('la tarjeta: el SetupIntent guardado, y sólo se borra el mismo', () => {
    saveTarjetaPendiente('a', { setupIntentId: 'seti_abc123' })
    expect(readTarjetaPendiente('a')).toEqual({ setupIntentId: 'seti_abc123' })
    clearTarjetaPendiente('a', 'seti_otro')
    expect(readTarjetaPendiente('a')).not.toBeNull()
    clearTarjetaPendiente('a', 'seti_abc123')
    expect(readTarjetaPendiente('a')).toBeNull()
  })

  it('lo que no cuadra no se lee (una llave que el SERVIDOR rechazaría, otro id)', () => {
    data.set('avq_plan_pagar_ahora_v1:a', JSON.stringify({ clientKey: 'corta' }))
    data.set('avq_plan_tarjeta_v1:a', JSON.stringify({ setupIntentId: 'pi_123' }))
    expect(readPagoAhora('a')).toBeNull()
    expect(readTarjetaPendiente('a')).toBeNull()
    data.set('avq_plan_pagar_ahora_v1:a', '{')
    expect(readPagoAhora('a')).toBeNull()
  })

  it('🔴 si el almacenamiento falla, guardar lanza (y la pantalla no toca la red)', () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => null,
        setItem: () => {
          throw new Error('QuotaExceededError')
        },
        removeItem: () => {},
      },
    })
    expect(() => savePagoAhora('a', { clientKey: 'llave-12345' })).toThrow()
    expect(() => saveTarjetaPendiente('a', { setupIntentId: 'seti_abc123' })).toThrow()
  })
})
