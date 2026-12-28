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

  // Codex código r9 #3: una conexión que se queda abierta sin contestar ni falla ni se pausa; la edición quedaba apagada sin salida.
  it('🔴 a los 15 s sin respuesta ofrece «Reintentar», y vuelve a contar', () => {
    vi.useFakeTimers()
    try {
      const refetch = vi.fn()
      render(<Actualizando query={consulta({ ...alDia, isFetching: true, vieja: true, refetch })} />)
      act(() => void vi.advanceTimersByTime(14_000))
      expect(screen.queryByRole('button', { name: 'retry' })).toBeNull()
      act(() => void vi.advanceTimersByTime(1_500))
      fireEvent.click(screen.getByRole('button', { name: 'retry' }))
      expect(refetch).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: 'retry' })).toBeNull()
      act(() => void vi.advanceTimersByTime(15_500))
      expect(screen.getByRole('button', { name: 'retry' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  // Codex código r11 #2
  it('🔴 los 15 s son de la lectura que va en camino, no de lo que lleva abierta la pantalla', () => {
    vi.useFakeTimers()
    try {
      const pidiendo = (desde: number) => <Actualizando query={consulta({ ...alDia, isFetching: true, vieja: true, desde })} />
      // La lectura salió hace 12 s y la pantalla apenas la enseña (la lista de periodos llegó antes que el reporte).
      const { rerender } = render(pidiendo(Date.now() - 12_000))
      act(() => void vi.advanceTimersByTime(3_500))
      expect(screen.getByRole('button', { name: 'retry' })).toBeInTheDocument()
      // Otro guardado la volvió a pedir: el aviso sigue sin parpadear, pero todavía no ofrece cortarla.
      rerender(pidiendo(Date.now()))
      expect(screen.getByRole('status')).toHaveTextContent('updating')
      expect(screen.queryByRole('button', { name: 'retry' })).toBeNull()
      act(() => void vi.advanceTimersByTime(15_500))
      expect(screen.getByRole('button', { name: 'retry' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  // Codex código r10 #2: lo que está apagado siempre dice por qué, aunque nadie esté pidiendo el dato en ese instante.
  it('🔴 vieja y sin nadie pidiéndola: también lo dice y ofrece «Reintentar»; si falló, eso ya lo dice el otro aviso', () => {
    vi.useFakeTimers()
    try {
      const { rerender } = render(<Actualizando query={consulta({ ...alDia, isFetching: false, vieja: true })} />)
      act(() => void vi.advanceTimersByTime(15_500))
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
