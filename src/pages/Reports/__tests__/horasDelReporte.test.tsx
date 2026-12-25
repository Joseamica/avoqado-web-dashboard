/**
 * «Horas de los informes diarios» › «Personalizado» en «Ventas por categoría» y «Ventas por producto».
 *
 * 🔴 Lo que protege:
 *  1. Con una hora borrada, «Aplicar» se apaga y dice por qué: el SERVIDOR no filtra con una hora vacía y salía el día entero.
 *  2. Un horario que pasa de medianoche (22:00 a 06:00) sí se aplica, avisa que termina al día siguiente y viaja tal cual.
 *  3. Con ese horario, la leyenda junto a la fecha dice el día que de verdad se lee: ya no va de 4:00 a. m. a 4:00 a. m.
 *  4. Lo mismo si el corte de las 4:00 le cae dentro (hz:08222a89:D3): 03:00 a 11:00 es esa mañana; 01:00 a 05:00, la madrugada siguiente.
 */
import i18n from '@/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentType } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => {
  const totals = { itemsSold: 0, unitsSold: 0, grossSales: 0, discounts: 0, netSales: 0 }
  const base = { dateRange: { startDate: '2026-11-17T10:00:00.000Z', endDate: '2026-11-18T09:59:59.999Z' }, reportType: 'summary', totals }
  return {
    categoria: vi.fn((_filtros: unknown) => Promise.resolve({ ...base, categories: [] })),
    producto: vi.fn((_filtros: unknown) => Promise.resolve({ ...base, items: [] })),
  }
})

vi.mock('@/services/reports/salesByCategory.service', () => ({
  fetchSalesByCategory: m.categoria,
  salesByCategoryKeys: { all: ['salesByCategory'], report: (f: unknown) => ['salesByCategory', 'report', f] },
}))
vi.mock('@/services/reports/salesByItem.service', () => ({
  fetchSalesByItem: m.producto,
  salesByItemKeys: { all: ['salesByItem'], report: (f: unknown) => ['salesByItem', 'report', f] },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('../components/SalesByCategoryChart', () => ({ SalesByCategoryChart: () => null }))
vi.mock('../components/SalesByItemChart', () => ({ SalesByItemChart: () => null }))

import SalesByCategory from '../SalesByCategory'
import SalesByItem from '../SalesByItem'
import { LeyendaDelDia } from '../components/AvisoDeHoras'

const FALTA = 'Escribe la hora de inicio y la de fin.'
const SIGUIENTE = 'Termina al día siguiente.'
const DEL_CORTE = 'Días de 4:00 a. m. a 4:00 a. m. del día siguiente'
const DEL_HORARIO = 'Días de 22:00 a 06:00 del día siguiente'

async function abrirPersonalizado(Pantalla: ComponentType) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <MemoryRouter>
        <Pantalla />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  // La pastilla de la pantalla abre el panel ya en las horas.
  fireEvent.click(await screen.findByRole('button', { name: /Horas de los informes diarios/ }))
  fireEvent.click(await screen.findByRole('radio', { name: /Personalizado/ }))
}

const inicio = () => screen.getByLabelText('Hora inicio')
const fin = () => screen.getByLabelText('Hora fin')
const escribir = (campo: HTMLElement, value: string) => fireEvent.change(campo, { target: { value } })
// Los paneles ocultos siguen en el DOM con su propio «Aplicar»: el de las horas es el del panel que tiene los campos.
const aplicar = () => {
  const panel = inicio().closest('.absolute') as HTMLElement
  return [...panel.querySelectorAll('button')].find(b => b.textContent === 'Aplicar') as HTMLButtonElement
}

describe.each([
  ['Ventas por categoría', SalesByCategory, m.categoria],
  ['Ventas por producto', SalesByItem, m.producto],
])('%s — horas personalizadas', { timeout: 20_000 }, (_nombre, Pantalla, pedir) => {
  beforeEach(async () => {
    localStorage.clear()
    pedir.mockClear()
    await i18n.changeLanguage('es')
  })

  it('con una hora vacía «Aplicar» se apaga y dice qué falta; al escribirla se prende', async () => {
    await abrirPersonalizado(Pantalla)
    expect(aplicar()).toBeEnabled()
    for (const campo of [inicio, fin]) {
      escribir(campo(), '')
      expect(aplicar()).toBeDisabled()
      expect(screen.getByText(FALTA)).toBeInTheDocument()
      escribir(campo(), '14:18')
      expect(aplicar()).toBeEnabled()
      expect(screen.queryByText(FALTA)).toBeNull()
    }
  })

  it('de 22:00 a 06:00 se aplica, avisa que termina al día siguiente, pide esas horas y la leyenda dice ese día', async () => {
    await abrirPersonalizado(Pantalla)
    expect(screen.queryByText(SIGUIENTE)).toBeNull()
    escribir(inicio(), '22:00')
    escribir(fin(), '06:00')
    expect(screen.getByText(SIGUIENTE)).toBeInTheDocument()
    expect(aplicar()).toBeEnabled()
    // Todavía sin aplicar, el reporte sigue siendo el de antes.
    expect(screen.getByText(DEL_CORTE)).toBeInTheDocument()
    fireEvent.click(aplicar())
    await waitFor(() => expect(pedir).toHaveBeenLastCalledWith(expect.objectContaining({ startHour: '22:00', endHour: '06:00' })))
    expect(screen.getByText(DEL_HORARIO)).toBeInTheDocument()
    expect(screen.queryByText(DEL_CORTE)).toBeNull()
    // De vuelta a «Todo el día», regresa la del corte.
    fireEvent.click(await screen.findByRole('button', { name: /Horas de los informes diarios/ }))
    fireEvent.click(await screen.findByRole('radio', { name: /Todo el día/ }))
    const todoElDia = screen.getByRole('radio', { name: /Todo el día/ }).closest('.absolute') as HTMLElement
    fireEvent.click([...todoElDia.querySelectorAll('button')].find(b => b.textContent === 'Aplicar') as HTMLButtonElement)
    expect(await screen.findByText(DEL_CORTE)).toBeInTheDocument()
  })

  it.each([
    ['03:00', '11:00', 'Días de 03:00 a 11:00'],
    ['01:00', '05:00', 'Días de 01:00 a 05:00 de la madrugada siguiente'],
    ['06:00', '14:18', DEL_CORTE],
  ])('un horario que no pasa de medianoche, de %s a %s: «%s»', async (desde, hasta, leyenda) => {
    await abrirPersonalizado(Pantalla)
    escribir(inicio(), desde)
    escribir(fin(), hasta)
    expect(screen.queryByText(SIGUIENTE)).toBeNull()
    fireEvent.click(aplicar())
    await waitFor(() => expect(pedir).toHaveBeenLastCalledWith(expect.objectContaining({ startHour: desde, endHour: hasta })))
    expect(screen.getByText(leyenda)).toBeInTheDocument()
  })
})

// Los mismos bordes que `recorridoDelHorario` del SERVIDOR (`sales-by-item.horaReal.test.ts`).
describe('LeyendaDelDia: el día que lee el SERVIDOR', () => {
  it.each([
    ['es', '02:00', '06:00', 'Días de 02:00 a 06:00'],
    ['es', '03:00', '04:59', 'Días de 03:00 a 04:59'],
    ['es', '03:00', '04:58', 'Días de 03:00 a 04:58 de la madrugada siguiente'],
    ['es', '03:59', '04:00', 'Días de 03:59 a 04:00'],
    ['es', '00:01', '03:59', DEL_CORTE],
    ['es', '04:00', '11:00', DEL_CORTE],
    ['es', '00:00', '14:18', DEL_CORTE],
    ['es', '00:00', '23:59', DEL_CORTE],
    ['es', '22:00', '06:00', DEL_HORARIO],
    ['en', '03:00', '11:00', 'Days run from 03:00 to 11:00'],
    ['en', '01:00', '05:00', 'Days run from 01:00 to 05:00 early the next morning'],
  ])('[%s] de %s a %s: «%s»', async (idioma, desde, hasta, leyenda) => {
    await i18n.changeLanguage(idioma)
    render(<LeyendaDelDia inicio={desde} fin={hasta} />)
    expect(screen.getByText(leyenda)).toBeInTheDocument()
  })
})
