// hz:5fad4f26:D10 (Codex r3 #4): desde la página suelta «Crear Grupo Modificador», si el grupo se creó pero no se pudo ligar a algún
// producto, el aviso dice «Te lo abrimos para que lo termines»: tiene que llegar a la LISTA de grupos con ese grupo en su editor, no
// al «Resumen del Menú». Las rutas son las mismas que `venueRoutes.tsx` (la lista y la página son hermanas dentro de `menumaker`).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import CreateModifierGroup from '../createModifierGroup'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('../components/CreateModifierGroupWizard', () => ({
  CreateModifierGroupWizard: ({ onAltaAMedias }: { onAltaAMedias: (groupId: string) => void }) => (
    <button onClick={() => onAltaAMedias('group-nuevo')}>alta a medias</button>
  ),
}))

function Donde({ nombre }: { nombre: string }) {
  const location = useLocation()
  return (
    <p>
      {nombre} · {location.pathname} · {JSON.stringify(location.state)}
    </p>
  )
}

describe('CreateModifierGroup · alta a medias', () => {
  it('🔴 r3 #4 · abre la lista de grupos con el editor de ESE grupo, no el resumen del menú', async () => {
    render(
      <MemoryRouter initialEntries={['/venues/mi-negocio/menumaker/modifier-groups/create']}>
        <Routes>
          <Route path="/venues/:slug">
            <Route path="menumaker">
              <Route element={<Outlet />}>
                <Route index element={<Donde nombre="resumen" />} />
                <Route path="modifier-groups" element={<Donde nombre="lista" />} />
                <Route path="modifier-groups/create" element={<CreateModifierGroup />} />
              </Route>
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'alta a medias' }))

    expect(screen.getByText(/^lista ·/).textContent).toBe(
      'lista · /venues/mi-negocio/menumaker/modifier-groups · {"editarGrupo":"group-nuevo"}',
    )
  })
})
