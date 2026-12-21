import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: { defaultValue?: string; list?: string }) => (o?.defaultValue ?? k).replace('{{list}}', o?.list ?? '{{list}}'),
  }),
}))

import { PlanComparison } from '../PlanComparison'
import { OFERTA_CON_LISTAS, OFERTA_V1, OFERTA_V1_CON_LISTAS, OFERTA_V2_PLUS, ofertaActual } from '@/hooks/__tests__/planOfferFixtures'

vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})

describe('PlanComparison', () => {
  afterEach(() => {
    ofertaActual.valor = OFERTA_V1
  })

  it('con las listas del servidor: Reservas marcada en Gratis y una fila «Vales por área» generada, marcada en Gratis', async () => {
    ofertaActual.valor = OFERTA_CON_LISTAS
    render(<PlanComparison />)
    await userEvent.setup().click(screen.getByRole('button', { name: /Ver todo lo que incluye/i }))
    // Reservas y Vales por área ya están en los tres planes: van en la línea de «Todos los planes incluyen».
    expect(screen.getByText(/Todos los planes incluyen/).textContent).toMatch(/Vales por área/)
    expect(screen.getByText(/Todos los planes incluyen/).textContent).toMatch(/plan\.compare\.rows\.reservations/)
    expect(screen.getByTestId('compare-promotions-PRO').querySelector('[aria-label="No incluido"]')).not.toBeNull()
  })

  it('si Gratis no la trae, la fila generada sale en la tabla con su nombre y sus palomitas', async () => {
    const o = OFERTA_CON_LISTAS as Extract<typeof OFERTA_CON_LISTAS, { estado: 'servidor' }>
    ofertaActual.valor = { ...o, FREE: { ...o.FREE, features: o.FREE.features!.filter(c => c !== 'AREA_TICKETS') } }
    render(<PlanComparison />)
    await userEvent.setup().click(screen.getByRole('button', { name: /Ver todo lo que incluye/i }))
    expect(screen.getByRole('rowheader', { name: 'Vales por área' })).toBeInTheDocument()
    expect(screen.getByTestId('compare-AREA_TICKETS-FREE').querySelector('[aria-label="No incluido"]')).not.toBeNull()
    expect(screen.getByTestId('compare-AREA_TICKETS-PRO').querySelector('[aria-label="Incluido"]')).not.toBeNull()
  })

  it('🔴 con la v1 de producción (ya con listas) la tabla es idéntica a hoy: sin filas generadas', async () => {
    const { container, unmount } = render(<PlanComparison defaultOpen />)
    const hoy = container.innerHTML
    unmount()
    ofertaActual.valor = OFERTA_V1_CON_LISTAS
    const otra = render(<PlanComparison defaultOpen />)
    expect(otra.container.innerHTML.replace(/:r\w+:/g, '')).toBe(hoy.replace(/:r\w+:/g, ''))
    expect(screen.queryByRole('rowheader', { name: 'Vales por área' })).toBeNull()
  })

  it('arranca cerrada: la elección de plan sigue simple', () => {
    render(<PlanComparison />)
    expect(screen.getByRole('button', { name: /Ver todo lo que incluye/i })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('al abrirla muestra cada función con la palomita del plan que la da', async () => {
    render(<PlanComparison selectedTier="PRO" />)
    await userEvent.setup().click(screen.getByRole('button', { name: /Ver todo lo que incluye/i }))

    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getByTestId('compare-cfdi-FREE').querySelector('[aria-label="No incluido"]')).not.toBeNull()
    expect(screen.getByTestId('compare-cfdi-PREMIUM').querySelector('[aria-label="Incluido"]')).not.toBeNull()
    expect(screen.getByTestId('compare-loyalty-PRO').querySelector('[aria-label="Incluido"]')).not.toBeNull()
    // La columna del plan elegido se resalta.
    expect(screen.getByTestId('compare-loyalty-PRO').className).toMatch(/bg-muted/)
    expect(screen.getByTestId('compare-loyalty-FREE').className).not.toMatch(/bg-muted/)
  })

  it('sólo enseña lo que CAMBIA entre planes; lo común va en una línea', async () => {
    render(<PlanComparison />)
    await userEvent.setup().click(screen.getByRole('button', { name: /Ver todo lo que incluye/i }))
    expect(screen.queryByTestId('compare-pos-FREE')).not.toBeInTheDocument()
    expect(screen.getByText(/Todos los planes incluyen/)).toBeInTheDocument()
    expect(screen.getByTestId('compare-cfdi-FREE')).toBeInTheDocument()
  })
  describe('ocultarGratis (el alta nunca enseña Gratis)', () => {
    const abrir = async (ui: React.ReactElement) => {
      render(ui)
      await userEvent.setup().click(screen.getByRole('button', { name: /Ver todo lo que incluye/i }))
    }

    it('sin la prop sigue igual: tres columnas, Gratis incluida', async () => {
      await abrir(<PlanComparison />)
      expect(screen.getAllByRole('columnheader')).toHaveLength(4) // vacía + Gratis + Pro + Premium
      expect(screen.getByTestId('compare-cfdi-FREE')).toBeInTheDocument()
      expect(screen.getByTestId('compare-seats-FREE')).toBeInTheDocument()
    })

    it('con la prop no pinta la columna de Gratis: ni encabezado ni celdas', async () => {
      await abrir(<PlanComparison ocultarGratis />)
      expect(screen.getAllByRole('columnheader')).toHaveLength(3) // vacía + Pro + Premium
      expect(screen.queryByText('plan.tiers.free.name')).not.toBeInTheDocument()
      expect(screen.queryAllByTestId(/^compare-.*-FREE$/)).toHaveLength(0)
      expect(screen.getByTestId('compare-cfdi-PRO')).toBeInTheDocument()
      expect(screen.getByTestId('compare-cfdi-PREMIUM')).toBeInTheDocument()
    })

    it('lo «común a todos» se calcula sólo entre Pro y Premium', async () => {
      await abrir(<PlanComparison ocultarGratis />)
      // Tienen lo mismo en Pro y Premium (sólo cambiaban contra Gratis): pasan a la línea de arriba.
      expect(screen.queryByTestId('compare-loyalty-PRO')).not.toBeInTheDocument()
      // Lo que sí distingue a Pro de Premium se queda en la tabla.
      expect(screen.getByTestId('compare-cfdi-PRO')).toBeInTheDocument()
    })

    it('«Usuarios» se queda en la tabla con su valor («Ilimitados») aunque Pro y Premium coincidan', async () => {
      await abrir(<PlanComparison ocultarGratis />)
      expect(screen.getByRole('rowheader', { name: 'plan.compare.rows.seats' })).toBeInTheDocument()
      expect(screen.getByTestId('compare-seats-PRO')).toHaveTextContent('plan.compare.values.unlimited')
      expect(screen.getByTestId('compare-seats-PREMIUM')).toHaveTextContent('plan.compare.values.unlimited')
      expect(screen.queryByTestId('compare-seats-FREE')).not.toBeInTheDocument()
    })

    it('el plan resaltado sigue resaltándose', async () => {
      await abrir(<PlanComparison ocultarGratis selectedTier="PREMIUM" />)
      expect(screen.getByTestId('compare-cfdi-PREMIUM').className).toMatch(/bg-muted/)
      expect(screen.getByTestId('compare-cfdi-PRO').className).not.toMatch(/bg-muted/)
    })

    it('defaultOpen la abre sin tocar el botón (así la monta el diálogo del alta)', () => {
      render(<PlanComparison ocultarGratis defaultOpen />)
      expect(screen.getByRole('table')).toBeInTheDocument()
      expect(screen.queryAllByTestId(/^compare-.*-FREE$/)).toHaveLength(0)
    })

    it('siempreAbierta (el diálogo del alta): desplegada y SIN el botón de ocultar, que dejaba el diálogo vacío', () => {
      render(<PlanComparison ocultarGratis siempreAbierta />)
      expect(screen.getByRole('table')).toBeInTheDocument()
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })
  })

  it('M4: con la v2 «Plus», el encabezado de Pro dice Plus', async () => {
    ofertaActual.valor = OFERTA_V2_PLUS
    render(<PlanComparison />)
    await userEvent.setup().click(screen.getByRole('button', { name: /Ver todo lo que incluye/i }))
    expect(screen.getByRole('columnheader', { name: /Plus/ })).toBeInTheDocument()
  })

  describe('planes libres D2-6: con los planes del alta, una columna por plan', () => {
    const planes = [
      { id: 'BASICO_2', nombre: 'Básico', features: ['RESERVATIONS'], usuarios: 3 },
      { id: 'PRO', nombre: 'Pro', features: ['RESERVATIONS', 'PROMOTIONS'], usuarios: null },
      { id: 'PREMIUM', nombre: 'Premium', features: ['RESERVATIONS', 'PROMOTIONS', 'CFDI'], usuarios: null },
    ]

    it('las columnas son esos planes, en ese orden, y cada palomita sale de SUS funciones', () => {
      render(<PlanComparison planes={planes} siempreAbierta />)
      expect(screen.getAllByRole('columnheader').map(c => c.textContent)).toEqual(['', 'Básico', 'Pro', 'Premium'])
      expect(screen.getByTestId('compare-promotions-BASICO_2').querySelector('[aria-label="No incluido"]')).not.toBeNull()
      expect(screen.getByTestId('compare-promotions-PRO').querySelector('[aria-label="Incluido"]')).not.toBeNull()
      // Reservas la traen los tres: va en «Todos los planes incluyen», no en la tabla.
      expect(screen.getByText(/Todos los planes incluyen/).textContent).toMatch(/plan\.compare\.rows\.reservations/)
      expect(screen.queryByTestId('compare-reservations-PRO')).toBeNull()
    })

    it('los usuarios dicen el tope de cada plan', () => {
      render(<PlanComparison planes={planes} siempreAbierta />)
      expect(screen.getByTestId('compare-seats-BASICO_2').textContent).toBe('plan.compare.values.upToN')
      expect(screen.getByTestId('compare-seats-PRO').textContent).toBe('plan.compare.values.unlimited')
    })

    it('🔴 Codex D2 plan r2 #7: más de 6 planes → una columna por cada uno (el SERVIDOR vende hasta 20)', () => {
      const ocho = Array.from({ length: 8 }, (_, i) => ({
        id: `P${i}`,
        nombre: `Plan ${i}`,
        features: i % 2 ? ['PROMOTIONS'] : [],
        usuarios: i,
      }))
      render(<PlanComparison planes={ocho} siempreAbierta />)
      expect(screen.getAllByRole('columnheader').map(c => c.textContent)).toEqual(['', ...ocho.map(p => p.nombre)])
    })

    it('🔴 r2 #7: una lista vacía no vuelve a Gratis/Pro/Premium: no hay tabla', () => {
      render(<PlanComparison planes={[]} siempreAbierta />)
      expect(screen.queryByRole('table')).toBeNull()
    })
  })
})
