import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getPublicBasicPlan = vi.fn()
const offers = vi.fn()
const current = vi.fn()
vi.mock('@/services/hybridBilling.service', () => ({
  getPublicBasicPlan: (...a: unknown[]) => getPublicBasicPlan(...a),
  hybridBilling: { offers: (...a: unknown[]) => offers(...a), current: (...a: unknown[]) => current(...a) },
}))
// El mock expone el `onClose` que le pasa el padre: así se prueba que «Volver a los planes» cierra la ventana de verdad.
vi.mock('../HybridCheckout', () => ({
  HybridCheckout: ({ onClose }: { onClose?: () => void }) => (
    <button data-testid="checkout" onClick={onClose}>
      cerrar-checkout
    </button>
  ),
}))
vi.mock('@/components/ui/full-screen-modal', () => ({
  FullScreenModal: ({ open, children }: any) => (open ? <div data-testid="modal">{children}</div> : null),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

import { HybridOnboardingButton } from '../HybridOnboardingButton'

beforeEach(() => {
  localStorage.clear()
  getPublicBasicPlan.mockReset()
  offers.mockReset()
  current.mockReset()
  offers.mockResolvedValue({ items: [{ id: 'o1' }], total: 1 })
  current.mockResolvedValue(null)
})

describe('HybridOnboardingButton — recomendación hybridOffer', () => {
  it('slug del Básico: NO abre la compra inmediata', async () => {
    getPublicBasicPlan.mockResolvedValue({ slug: 'plan-basico' })
    render(<HybridOnboardingButton venueId="v1" initialSlug="plan-basico" onNext={() => {}} />)
    await waitFor(() => expect(getPublicBasicPlan).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(screen.queryByTestId('modal')).not.toBeInTheDocument()
  })

  it('regresión: otro slug abre la compra como hoy', async () => {
    getPublicBasicPlan.mockResolvedValue({ slug: 'plan-basico' })
    render(<HybridOnboardingButton venueId="v1" initialSlug="paquete-x" onNext={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('modal')).toBeInTheDocument())
  })

  it('regresión: si el Básico no responde, otro slug abre igual (un error nunca bloquea)', async () => {
    getPublicBasicPlan.mockRejectedValue(new Error('x'))
    render(<HybridOnboardingButton venueId="v1" initialSlug="paquete-x" onNext={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('modal')).toBeInTheDocument())
  })

  it('sin recomendación no abre ni pide el Básico', async () => {
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    expect(getPublicBasicPlan).not.toHaveBeenCalled()
    expect(screen.queryByTestId('modal')).not.toBeInTheDocument()
  })
})

describe('HybridOnboardingButton — «Ver ofertas y funciones» sólo si hay algo que ver', () => {
  // Se arma UNA vez. Con `savedAt: Date.now()` dentro del mock, si el reloj avanzaba un milisegundo entre que `readHybridDraft`
  // tomaba su `now` y leía el carrito, éste quedaba «del futuro», se descartaba y el enlace no salía (CI lento, hz:fee4d2f0:D2).
  const carritoGuardado = JSON.stringify({
    lines: [{ id: 'o1', slug: 'oferta-1', codes: ['CFDI'] }],
    replace: [],
    drop: [],
    savedAt: Date.now() - 1000,
  })
  const abrir = () => screen.queryByRole('button', { name: 'hybrid.open' })

  it('con ofertas publicadas el enlace se ve', async () => {
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    expect(await screen.findByRole('button', { name: 'hybrid.open' })).toBeInTheDocument()
  })

  it('lista vacía: no hay enlace', async () => {
    offers.mockResolvedValue({ items: [], total: 0 })
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    await waitFor(() => expect(offers).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(abrir()).not.toBeInTheDocument()
  })

  it('lista que no cargó: no hay enlace', async () => {
    offers.mockRejectedValue(new Error('x'))
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    await waitFor(() => expect(offers).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(abrir()).not.toBeInTheDocument()
  })

  it('mientras carga: no se pinta (sin parpadeo)', () => {
    offers.mockReturnValue(new Promise(() => {}))
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    expect(abrir()).not.toBeInTheDocument()
  })

  it('lista vacía pero con un intento de compra sin cerrar: el enlace sigue para retomarlo', async () => {
    offers.mockResolvedValue({ items: [], total: 0 })
    // setup.ts sustituye localStorage por stubs de vi.fn(): se lee con getItem, no se guarda con setItem.
    vi.mocked(localStorage.getItem).mockImplementation(key =>
      key === 'avq_hybrid_attempt_v1:v1' ? JSON.stringify({ id: 'p1', clientKey: 'k1' }) : null,
    )
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    expect(screen.getByTestId('modal')).toBeInTheDocument() // con un intento sin cerrar la ventana nace abierta
    fireEvent.click(screen.getByTestId('checkout')) // la cierra: ahora sí se lee la lista (vacía) y la compra en curso (ninguna)…
    await waitFor(() => expect(current).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(abrir()).toBeInTheDocument() // …y el enlace sigue, por el intento
  })

  it('lista vacía pero con un carrito guardado: el enlace sigue para retomarlo', async () => {
    offers.mockResolvedValue({ items: [], total: 0 })
    vi.mocked(localStorage.getItem).mockImplementation(key => (key === 'avq_hybrid_draft_v1:v1' ? carritoGuardado : null))
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    await waitFor(() => expect(current).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(abrir()).toBeInTheDocument()
  })

  it('lista vacía pero con una compra en curso en el servidor (otro navegador): el enlace aparece', async () => {
    offers.mockResolvedValue({ items: [], total: 0 })
    current.mockResolvedValue({ id: 'p1' })
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    expect(await screen.findByRole('button', { name: 'hybrid.open' })).toBeInTheDocument()
    // lectura de fondo: un 401 o un corte de esta pregunta opcional no saca del alta
    expect(current).toHaveBeenCalledWith('v1', expect.objectContaining({ deFondo: true }))
  })

  it('con ofertas no pregunta por la compra en curso (una sola lectura)', async () => {
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    await screen.findByRole('button', { name: 'hybrid.open' })
    expect(current).not.toHaveBeenCalled()
  })

  it('la lista falló y luego vuelve la conexión: el enlace aparece sin recargar', async () => {
    offers.mockRejectedValueOnce(new Error('sin red'))
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    await waitFor(() => expect(current).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 20))
    expect(abrir()).not.toBeInTheDocument()
    await act(async () => {
      window.dispatchEvent(new Event('online'))
    })
    expect(await screen.findByRole('button', { name: 'hybrid.open' })).toBeInTheDocument()
  })

  it('el padre le pasa a la ventana cómo cerrarse: el botón de salida la cierra', async () => {
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'hybrid.open' }))
    expect(screen.getByTestId('modal')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('checkout'))
    expect(screen.queryByTestId('modal')).not.toBeInTheDocument()
  })

  it('al cerrarse la ventana vuelve a leer: si ya no hay ofertas, el enlace se va', async () => {
    offers.mockResolvedValueOnce({ items: [{ id: 'o1' }], total: 1 }).mockResolvedValue({ items: [], total: 0 })
    render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'hybrid.open' }))
    fireEvent.click(screen.getByTestId('checkout')) // «Volver a los planes»
    await waitFor(() => expect(abrir()).not.toBeInTheDocument())
  })

  it('una lectura cancelada (se desmonta el paso) no cuenta como lista vacía ni pregunta por la compra en curso', async () => {
    offers.mockImplementation(
      (_params: unknown, signal: AbortSignal) =>
        new Promise((_, rechazar) => signal.addEventListener('abort', () => rechazar(new Error('cancelada')))),
    )
    const { unmount } = render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
    await waitFor(() => expect(offers).toHaveBeenCalled())
    unmount()
    await new Promise(r => setTimeout(r, 20))
    expect(current).not.toHaveBeenCalled()
  })

  it('si la lectura falló reintenta sola: el servidor se recupera sin evento `online` y el enlace aparece', async () => {
    vi.useFakeTimers()
    try {
      offers.mockRejectedValueOnce(new Error('503'))
      render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(abrir()).not.toBeInTheDocument()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4100)
      })
      expect(abrir()).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('la compra en curso no se pudo leer (503): también reintenta, y con 2 reintentos se detiene', async () => {
    vi.useFakeTimers()
    try {
      offers.mockResolvedValue({ items: [], total: 0 })
      current.mockRejectedValue(new Error('503'))
      render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
      for (let i = 0; i < 5; i++) {
        // cada pasada deja que React corra el efecto del reintento antes de adelantar el reloj otra vez
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10000)
        })
      }
      expect(current).toHaveBeenCalledTimes(3) // la lectura inicial + 2 reintentos, sin bucle
      expect(abrir()).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('una lista vacía limpia no se reintenta (es «no hay», no un fallo)', async () => {
    vi.useFakeTimers()
    try {
      offers.mockResolvedValue({ items: [], total: 0 })
      render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60000)
      })
      expect(offers).toHaveBeenCalledTimes(1)
      expect(abrir()).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('cerrar la ventana renueva los reintentos: tras agotarlos, una lectura nueva que falla vuelve a reintentar', async () => {
    vi.useFakeTimers()
    try {
      offers.mockRejectedValue(new Error('503'))
      // con un carrito guardado el enlace se ve aunque la lectura falle, y la ventana se puede abrir y cerrar
      vi.mocked(localStorage.getItem).mockImplementation(key => (key === 'avq_hybrid_draft_v1:v1' ? carritoGuardado : null))
      render(<HybridOnboardingButton venueId="v1" onNext={() => {}} />)
      for (let i = 0; i < 5; i++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10000)
        })
      }
      expect(offers).toHaveBeenCalledTimes(3) // lectura inicial + 2 reintentos: agotados
      fireEvent.click(abrir()!)
      fireEvent.click(screen.getByTestId('checkout')) // la cierra
      for (let i = 0; i < 5; i++) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10000)
        })
      }
      expect(offers).toHaveBeenCalledTimes(6) // otra lectura + sus 2 reintentos
    } finally {
      vi.useRealTimers()
    }
  })
})
