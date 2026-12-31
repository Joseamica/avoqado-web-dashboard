/** El aviso común de lista que no cargó: qué dice y qué salidas ofrece. */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const estables = vi.hoisted(() => {
  const t = (k: string) => k
  return { i18n: { t, i18n: { language: 'es' } } }
})
vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))

import { Actualizando, AvisoDeCarga } from '../AvisoDeCarga'
import type { EstadoDeCarga } from '@/lib/falloDeCarga'

const consulta = (extra: Partial<EstadoDeCarga> = {}): EstadoDeCarga => ({
  isError: true,
  isFetching: false,
  isPaused: false,
  error: { response: { status: 500 } },
  refetch: vi.fn(),
  ...extra,
})

describe('AvisoDeCarga', () => {
  it('sin fallo no pinta nada, ni con consulta nula', () => {
    const { container, rerender } = render(<AvisoDeCarga query={consulta({ isError: false })} hayDatos={false} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<AvisoDeCarga query={null} hayDatos={false} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('mientras reintenta no avisa: si vuelve a fallar, regresa', () => {
    const { container } = render(<AvisoDeCarga query={consulta({ isFetching: true })} hayDatos />)
    expect(container).toBeEmptyDOMElement()
  })

  it('«Reintentar» repite la consulta, o pide la página que faltó de una lista infinita', () => {
    const refetch = vi.fn()
    const fetchNextPage = vi.fn()
    const { rerender } = render(<AvisoDeCarga query={consulta({ refetch, fetchNextPage })} hayDatos />)
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    expect(refetch).toHaveBeenCalledTimes(1)
    expect(fetchNextPage).not.toHaveBeenCalled()

    rerender(<AvisoDeCarga query={consulta({ refetch, fetchNextPage, isFetchNextPageError: true })} hayDatos />)
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    expect(fetchNextPage).toHaveBeenCalledTimes(1)
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('ofrece volver a la primera página sólo si la pantalla se lo pide (Codex r1)', () => {
    const volver = vi.fn()
    const { rerender } = render(<AvisoDeCarga query={consulta()} hayDatos={false} />)
    expect(screen.queryByRole('button', { name: 'loadFailure.backToFirstPage' })).not.toBeInTheDocument()

    rerender(<AvisoDeCarga query={consulta()} hayDatos={false} volverAlInicio={volver} />)
    fireEvent.click(screen.getByRole('button', { name: 'loadFailure.backToFirstPage' }))
    expect(volver).toHaveBeenCalledTimes(1)
  })

  it('`textoConDatos` sólo cambia lo que dice de una lista que se ve vieja: ni sin datos, ni sin permiso, ni si ya no existe', () => {
    const decir = (props: { hayDatos: boolean; status?: number; textoConDatos?: string }) => {
      const { hayDatos, status = 500, textoConDatos = 'Es de antes' } = props
      const query = consulta({ error: { response: { status } } })
      const { container, unmount } = render(<AvisoDeCarga query={query} hayDatos={hayDatos} deUnRegistro textoConDatos={textoConDatos} />)
      const dicho = container.querySelector('p')!.textContent
      unmount()
      return dicho
    }
    expect(decir({ hayDatos: true })).toBe('Es de antes')
    expect(decir({ hayDatos: true, textoConDatos: '' })).toBe('loadFailure.partial')
    expect(decir({ hayDatos: false })).toBe('loadFailure.empty')
    expect(decir({ hayDatos: true, status: 403 })).toBe('loadFailure.forbidden')
    expect(decir({ hayDatos: true, status: 404 })).toBe('loadFailure.notFound')
  })

  // hz:0a8a6dbd:D4: al dueño le decía que él no tenía permiso.
  it.each([[{ subscriptionRequired: true }], [{ trialExpired: true }], [{ suspended: true }]])(
    '🔴 un 403 del plan del negocio (%j) no culpa a los permisos de la persona, ni ofrece reintentar',
    data => {
      render(<AvisoDeCarga query={consulta({ error: { response: { status: 403, data } } })} hayDatos={false} />)
      expect(screen.getByText('loadFailure.notInPlan')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'retry' })).toBeNull()
    },
  )
})

// hz:fefe1a4f:D4: tras guardar, lo de atrás queda a la vista con sus botones apagados hasta que se relee: si tarda, se dice por qué.
describe('Actualizando', () => {
  const alDia = { isError: false, isFetching: false, error: null }
  it('🔴 si lo viejo tarda en releerse lo dice; una relectura rápida no parpadea', () => {
    vi.useFakeTimers()
    try {
      const { rerender } = render(<Actualizando query={consulta({ ...alDia, isFetching: true, vieja: true })} />)
      act(() => void vi.advanceTimersByTime(500))
      expect(screen.queryByRole('status')).toBeNull()
      act(() => void vi.advanceTimersByTime(500))
      expect(screen.getByRole('status')).toHaveTextContent('updating')
      rerender(<Actualizando query={consulta(alDia)} />)
      expect(screen.queryByRole('status')).toBeNull()
      // La siguiente vuelve a esperar antes de decirlo.
      rerender(<Actualizando query={consulta({ ...alDia, isFetching: true, vieja: true })} />)
      expect(screen.queryByRole('status')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  // Codex código r12 #3: cortar una lectura en camino tiraba respuestas buenas. Una muda se rinde sola (`leerConPlazoTotal`) y entonces sí se ofrece.
  it('🔴 mientras la lectura va en camino nunca ofrece cortarla', () => {
    vi.useFakeTimers()
    try {
      render(<Actualizando query={consulta({ ...alDia, isFetching: true, vieja: true })} />)
      act(() => void vi.advanceTimersByTime(29_000))
      expect(screen.getByRole('status')).toHaveTextContent('updating')
      expect(screen.queryByRole('button')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  // Codex código r10 #2: lo que está apagado siempre dice por qué, aunque nadie esté pidiendo el dato en ese instante.
  it('🔴 vieja y sin nadie pidiéndola: también lo dice y ofrece «Reintentar»; si falló, eso ya lo dice el otro aviso', () => {
    vi.useFakeTimers()
    try {
      const { rerender } = render(<Actualizando query={consulta({ ...alDia, isFetching: false, vieja: true })} />)
      act(() => void vi.advanceTimersByTime(1_000))
      expect(screen.getByRole('button', { name: 'retry' })).toBeInTheDocument()
      rerender(<Actualizando query={consulta({ ...alDia, isFetching: false, isError: true, vieja: true })} />)
      expect(screen.queryByRole('status')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('una relectura normal, sin que nada se haya guardado, no dice nada', () => {
    vi.useFakeTimers()
    try {
      render(<Actualizando query={consulta({ ...alDia, isFetching: true, vieja: false })} />)
      act(() => void vi.advanceTimersByTime(5_000))
      expect(screen.queryByRole('status')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
