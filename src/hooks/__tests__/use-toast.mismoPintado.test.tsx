import { act, render, screen } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'

import { Toaster } from '@/components/ui/toaster'
import { toast } from '@/hooks/use-toast'

/** hz:5c5a6715:D9: «Cambió la zona horaria» sale de un efecto; si en ese mismo pintado cambiaba otro aviso, no se veía. */
let prender!: (v: boolean) => void
const LanzaDesdeUnEfecto = () => {
  const [prendido, setPrendido] = useState(false)
  prender = setPrendido
  useEffect(() => {
    if (prendido) toast({ title: 'desde un efecto' })
  }, [prendido])
  return null
}

it('un aviso lanzado en el mismo pintado en que cambia otro también se ve', async () => {
  render(
    <MemoryRouter>
      <LanzaDesdeUnEfecto />
      <Toaster />
    </MemoryRouter>,
  )
  await act(async () => {
    toast({ title: 'otro aviso' })
    prender(true)
  })
  expect(screen.getByText('desde un efecto')).toBeInTheDocument()
})
