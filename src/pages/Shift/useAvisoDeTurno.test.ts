import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { toast, useToast } from '@/hooks/use-toast'
import { useAvisoDeTurno } from './useAvisoDeTurno'

const alaVista = () => {
  const { result, unmount } = renderHook(() => useToast())
  const titulos = result.current.toasts.filter(t => t.open).map(t => t.title)
  unmount()
  return titulos
}
beforeEach(() => act(() => void toast({ title: 'Cambiado a Puerto' })))

// hz:nube0000:na9ffc0c (Codex r6): el aviso de una sucursal acompañaba unos segundos a quien ya veía otra.
it.each([
  ['al cambiar de sucursal', (v: ReturnType<typeof montar>) => v.rerender('puerto')],
  ['al salir de la pantalla', (v: ReturnType<typeof montar>) => v.unmount()],
])('🔴 %s se quita, y los demás avisos se quedan', (_, irse) => {
  const vista = montar()
  act(() => vista.result.current({ title: 'Caja cerrada' }))
  vista.rerender('centro')
  expect(alaVista()).toContain('Caja cerrada')
  act(() => irse(vista))
  expect(alaVista()).toEqual(['Cambiado a Puerto'])
})

const montar = () => renderHook((venueId: string) => useAvisoDeTurno(venueId), { initialProps: 'centro' })
