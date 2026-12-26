import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const config = vi.hoisted(() => ({ onDestroyed: (() => {}) as () => void }))
vi.mock('driver.js', () => ({
  driver: (c: { onDestroyed: () => void }) => {
    config.onDestroyed = c.onDestroyed
    return { drive: () => {}, destroy: () => {}, moveNext: () => {} }
  },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/useAtomicTourListener', () => ({ useAtomicTourListener: () => {}, notifyAtomicTourCompleted: () => {} }))

import { useStockAdjustmentTour } from '../useStockAdjustmentTour'

afterEach(() => (document.body.innerHTML = ''))

// hz:5b427945:D2, código r3: el recorrido «cancelaba» al terminar y se llevaba el ajuste que pedía tocar «Guardar» otra vez.
it.each([
  ['cierra la ventanita que dejó abierta', '', 1],
  ['🔴 no la cierra si hay un ajuste sin confirmar', 'data-en-duda=""', 0],
])('al terminar el recorrido %s', (_caso, marca, veces) => {
  document.body.innerHTML = `<button data-stock-kind="product" data-tour="stock-edit-trigger"></button>
    <div data-tour="stock-edit-popover" ${marca}><button>Cancelar</button></div>`
  const cancelar = vi.fn()
  document.querySelector('[data-tour="stock-edit-popover"] button')!.addEventListener('click', cancelar)
  const { result } = renderHook(() => useStockAdjustmentTour())
  act(() => result.current.start())
  config.onDestroyed()
  expect(cancelar).toHaveBeenCalledTimes(veces)
})
