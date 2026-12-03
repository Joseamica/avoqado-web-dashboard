/**
 * hz:e9a77248:A (Codex A r1 #4): al llegar al tope de filas, Pedidos (y Pagos) dejan de pedir páginas (`hasMore` = false). El pie no
 * puede quedarse sólo con «Mostrando 1,000 de 1,500»: ofrece «Exportar» para las que no caben. Nunca se trunca en silencio.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => {
      const valores = Object.entries(o ?? {}).filter(([a]) => a !== 'defaultValue')
      return valores.length ? `${k}(${valores.map(([a, b]) => `${a}=${String(b)}`).join(',')})` : k
    },
    i18n: { language: 'es' },
  }),
}))

import { InfiniteScrollFooter } from '../infinite-scroll-footer'

const base = { isFetching: false, onLoadMore: () => undefined, softCap: 500, hardCap: 1000 }

describe('InfiniteScrollFooter · el tope de filas', () => {
  it('en el tope, con más filas en el SERVIDOR (como lo deja Pedidos: ya no hay página siguiente), ofrece «Exportar» y lo abre', () => {
    const exportar = vi.fn()
    render(<InfiniteScrollFooter {...base} loadedCount={1000} totalCount={1500} hasMore={false} onExportClick={exportar} />)
    expect(screen.getByText('infiniteScroll.showingOf(loaded=1000,total=1500)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'infiniteScroll.exportForMore' }))
    expect(exportar).toHaveBeenCalledTimes(1)
  })

  it('sin `onExportClick`, al menos lo dice con texto', () => {
    render(<InfiniteScrollFooter {...base} loadedCount={1000} totalCount={1500} hasMore={false} />)
    expect(screen.getByText('infiniteScroll.exportForMore')).toBeInTheDocument()
  })

  it('si el SERVIDOR no dijo el total, en el tope también lo ofrece (no se sabe si quedan)', () => {
    render(<InfiniteScrollFooter {...base} loadedCount={1000} hasMore={false} onExportClick={() => undefined} />)
    expect(screen.getByRole('button', { name: 'infiniteScroll.exportForMore' })).toBeInTheDocument()
  })

  it('justo 1,000 de 1,000: ya están todas, no ofrece nada', () => {
    render(<InfiniteScrollFooter {...base} loadedCount={1000} totalCount={1000} hasMore={false} onExportClick={() => undefined} />)
    expect(screen.getByText('infiniteScroll.showingOf(loaded=1000,total=1000)')).toBeInTheDocument()
    expect(screen.queryByText('infiniteScroll.exportForMore')).not.toBeInTheDocument()
  })

  it('el tope se mide con las filas CARGADAS, no con las visibles: 1,000 cargadas y 990 tras un filtro local ofrecen «Exportar» (Codex A r2 · R4)', () => {
    const exportar = vi.fn()
    render(
      <InfiniteScrollFooter {...base} loadedCount={990} fetchedCount={1000} totalCount={1400} hasMore={false} onExportClick={exportar} />,
    )
    // El contador sigue diciendo lo que se ve.
    expect(screen.getByText('infiniteScroll.showingOf(loaded=990,total=1400)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'infiniteScroll.exportForMore' }))
    expect(exportar).toHaveBeenCalledTimes(1)
  })

  it('debajo del tope y sin más páginas: sólo el contador', () => {
    render(<InfiniteScrollFooter {...base} loadedCount={40} totalCount={40} hasMore={false} onExportClick={() => undefined} />)
    expect(screen.getByText('infiniteScroll.showingOf(loaded=40,total=40)')).toBeInTheDocument()
    expect(screen.queryByText('infiniteScroll.exportForMore')).not.toBeInTheDocument()
  })
})
