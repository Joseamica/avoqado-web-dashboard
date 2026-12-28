// hz:dffff673:D9 · la franja de arriba dice qué pasa con un guardado que tarda o del que todavía no se sabe, y con algo pendiente no ofrece
// «Reintentar», que recarga la página.
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OfflineBanner } from '../OfflineBanner'

const con = { isOnline: true, isServerReachable: true, isConnected: true, tarda: false, pendiente: false }
const m = vi.hoisted(() => ({ estado: {} as Record<string, boolean> }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/api', () => ({ getConnectionStatus: () => m.estado, subscribeToConnection: () => () => undefined }))
const pintar = (cambios: Partial<typeof con>) => {
  m.estado = { ...con, ...cambios }
  return render(<OfflineBanner />)
}

describe('la franja y los guardados', () => {
  beforeEach(() => vi.clearAllMocks())

  it('con conexión y nada raro: no hay franja', () => {
    expect(pintar({}).container).toBeEmptyDOMElement()
    expect(pintar({ pendiente: true }).container).toBeEmptyDOMElement() // se está averiguando y todavía no tarda
  })

  it('con conexión y algo que tarda: lo dice sin alarmar y sin botones', () => {
    pintar({ tarda: true })
    expect(screen.getByRole('status')).toHaveTextContent('guardado.tarda')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([{ isOnline: false }, { isServerReachable: false }])(
    'sin conexión (%o) y con algo pendiente: dice qué va a pasar y no ofrece recargar',
    sin => {
      const { container } = pintar({ ...sin, isConnected: false, pendiente: true })
      expect(container).toHaveTextContent('guardado.pendiente')
      expect(container).not.toHaveTextContent('Description')
      expect(screen.queryByRole('button')).toBeNull()
    },
  )

  it('sin conexión y nada pendiente: la franja de siempre', () => {
    const { container } = pintar({ isOnline: false, isConnected: false })
    expect(container).toHaveTextContent('errors.offlineDescription')
    expect(screen.getByRole('button')).toHaveTextContent('errors.retry')
  })
})
