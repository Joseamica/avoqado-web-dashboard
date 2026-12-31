/**
 * hz:4830814c:D2: en celular el menú cerrado sólo se corre fuera de la pantalla; con Tab se entraba a sus botones invisibles.
 * Cerrado va `inert`; abierto no.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true }))

import { Sidebar, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'

afterEach(cleanup)

const menu = () => document.querySelector('[data-mobile="true"]') as HTMLElement

describe('Menú lateral en celular', () => {
  it('🔴 cerrado no se puede tocar ni enfocar; al abrirlo sí, y al cerrarlo vuelve a quedar quieto', () => {
    render(
      <SidebarProvider>
        <Sidebar>
          <a href="/x">Inicio</a>
        </Sidebar>
        <SidebarTrigger />
      </SidebarProvider>,
    )
    expect(menu().hasAttribute('inert')).toBe(true)

    fireEvent.click(screen.getByRole('button'))
    expect(menu().hasAttribute('inert')).toBe(false)

    fireEvent.click(document.querySelector('[data-sidebar="mobile-overlay"]') as HTMLElement)
    expect(menu().hasAttribute('inert')).toBe(true)
  })
})
