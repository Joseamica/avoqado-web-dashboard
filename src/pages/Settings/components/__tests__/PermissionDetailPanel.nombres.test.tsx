import { beforeAll, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { PermissionDetailPanel } from '../PermissionDetailPanel'
import { textoDelCercano } from '@/lib/permissions/nivelesDePermisos'

/** hz:30cef9bc:D4: la casilla madre de un grupo se anuncia con su nombre, y el «Se parece a…» respeta el singular. */
describe('Editor de puestos: nombres y textos', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })

  // Desde hz:ca1aa9d3:D2 la cabecera es el título «Comandos remotos» y el permiso madre tiene su propia casilla: las dos se anuncian.
  it('la cabecera «Comandos remotos» y la casilla «Enviar comandos remotos» tienen nombre para el lector de pantalla', () => {
    render(
      <PermissionDetailPanel
        categoryKey="TPV"
        selectedPermissions={new Set(['tpv:command:bulk'])}
        defaultPermissions={[]}
        onChange={() => {}}
      />,
    )
    expect(screen.getByRole('checkbox', { name: 'Comandos remotos' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /^Enviar comandos remotos/ })).toBeInTheDocument()
  })

  it('dice «le sobra 1 casilla» en singular y calla lo que está en cero', () => {
    const t = i18n.getFixedT('es', 'settings')
    expect(textoDelCercano(t, { cercano: 'ampliado', sobran: 1, faltan: 0 })).toBe('Se parece a Ampliado: le sobra 1 casilla.')
    expect(textoDelCercano(t, { cercano: 'ampliado', sobran: 0, faltan: 1 })).toBe('Se parece a Ampliado: le falta 1 casilla.')
    expect(textoDelCercano(t, { cercano: 'basico', sobran: 2, faltan: 3 })).toBe(
      'Se parece a Básico: le sobran 2 casillas y le faltan 3 casillas.',
    )
  })
})
