/** hz:fefe1a4f:D4 · Codex r3: sin ✕ y sin teclado, el único botón para salir seguía apagado cuando la respuesta no llegaba nunca. */
import { act, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import es from '@/locales/es/cfdi.json'
import type { Cfdi } from '@/services/cfdi.service'

const traducir = (key: string) => {
  const raw = key.split('.').reduce<any>((o, k) => o?.[k], es as any)
  return typeof raw === 'string' ? raw : key
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: traducir, i18n: { language: 'es' } }) }))
const mutacion = vi.hoisted(() => ({ mutate: () => {}, reset: () => {}, isPending: false }))
vi.mock('@/hooks/use-cfdi', () => ({ useSendCfdiEmail: () => mutacion, useCancelCfdi: () => mutacion, useReplaceCfdi: () => mutacion }))
vi.mock('../FormaDePagoDeApp', () => ({ FormaDePagoDeApp: () => null })) // tiene su propia prueba

import { CancelCfdiDialog } from '../CancelCfdiDialog'
import { ReplaceCfdiDialog } from '../ReplaceCfdiDialog'
import { SendCfdiEmailDialog } from '../SendCfdiEmailDialog'

const factura = { id: 'c1', serie: 'A', folio: '36', receptorNombre: 'MAVERICKS', receptorRfc: 'XAXX010101000', status: 'STAMPED', total: 100 } as unknown as Cfdi
afterEach(() => {
  vi.useRealTimers()
  mutacion.isPending = false
})

it.each<[string, ComponentType<{ cfdi: Cfdi | null; onOpenChange: (o: boolean) => void }>, string]>([
  ['enviar por correo', SendCfdiEmailDialog, es.sendEmailDialog.cancel],
  ['cancelar', CancelCfdiDialog, es.cancelDialog.cancel],
  ['sustituir', ReplaceCfdiDialog, es.replaceDialog.cancel],
])('%s una factura: su botón para salir espera mientras se manda, y a los 30 s suelta', (_n, Ventana, salir) => {
  vi.useFakeTimers()
  const pinta = () => <Ventana cfdi={factura} onOpenChange={() => {}} />
  const { rerender } = render(pinta())
  expect(screen.getByRole('button', { name: salir })).toBeEnabled()
  mutacion.isPending = true
  rerender(pinta())
  expect(screen.getByRole('button', { name: salir })).toBeDisabled()
  act(() => vi.advanceTimersByTime(30_000))
  expect(screen.getByRole('button', { name: salir })).toBeEnabled()
})
