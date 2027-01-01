import type { ReactElement } from 'react'
import { describe, expect, it } from 'vitest'
import { PAGINAS_PUBLICAS } from '@/lib/paginasPublicas'
import { EmailVerifiedRoute } from '@/routes/EmailVerifiedRoute'
import { ProtectedRoute } from '@/routes/ProtectedRoute'
import router from '@/routes/router'

/**
 * hz:dffff673:D9 (Codex código r23): la lista se escribió a mano y le faltaba el recibo público, donde el cliente llena sus datos para facturar.
 * ¿Agregaste una página que se abre sin iniciar sesión? Va en `PAGINAS_PUBLICAS`. ¿Pide sesión por su cuenta, sin `ProtectedRoute`? Va en `PIDEN_SESION`.
 */
const PIDEN_SESION = ['/', '*', '/support/whatsapp']
const rutas = router.routes.flatMap(r => (r.path ? [] : (r.children ?? []))) as {
  path?: string
  element?: ReactElement
  children?: { path?: string }[]
}[]
const conGuardia = rutas.filter(r => r.element?.type === ProtectedRoute || r.element?.type === EmailVerifiedRoute)
const alEntrar = (r: { path?: string }) => r.path!.replace(/:\w+/g, 'x')

describe('páginas públicas: la lista cuadra con las rutas', () => {
  it.each(rutas.filter(r => r.path && !PIDEN_SESION.includes(r.path)).map(alEntrar))('%s se abre sin sesión: está en la lista', ruta => {
    expect(ruta).toMatch(PAGINAS_PUBLICAS)
    expect(ruta.toUpperCase()).toMatch(PAGINAS_PUBLICAS) // el router no distingue mayúsculas
  })

  it('las que piden sesión no están', () => {
    const privadas = [...PIDEN_SESION, ...conGuardia.flatMap(r => r.children!.filter(c => c.path).map(alEntrar))]
    expect(privadas.length).toBeGreaterThan(10)
    expect(privadas.filter(r => PAGINAS_PUBLICAS.test(r))).toEqual([])
  })
})
