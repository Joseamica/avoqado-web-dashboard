/**
 * Redondeo de efectivo (27-nov): el dueño elige cómo redondea el POS el cobro en efectivo (al $0.50). Nace «Apagado»; el aviso de
 * Profeco sale SÓLO en «Hacia arriba»; la vista previa usa sus cobros de 30 días y lo dice («Aproximado: …»); «Guardar» manda
 * `cashRoundingMode` por el PUT de ajustes. Los textos se leen de `es/venue.json` (los fijos del plan, palabra por palabra).
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FormEvent } from 'react'
import es from '@/locales/es/venue.json'

const h = vi.hoisted(() => ({
  puts: [] as Array<{ url: string; body: unknown }>,
  gets: [] as string[],
  preview: null as unknown,
  falla: false,
  puede: true,
}))

/** `t` con los textos reales en español: plural `_one`/`_other` con `count` e `{{x}}` interpolado. */
function t(key: string, o: Record<string, unknown> = {}) {
  const partes = key.split('.')
  const padre = partes.slice(0, -1).reduce<any>((n, k) => n?.[k], es)
  const ultimo = partes[partes.length - 1]
  const plural = typeof o.count === 'number' ? padre?.[`${ultimo}_${o.count === 1 ? 'one' : 'other'}`] : undefined
  const texto = plural ?? padre?.[ultimo]
  if (typeof texto !== 'string') return key
  return texto.replace(/{{(\w+)}}/g, (_, v) => String(o[v]))
}

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.puede && p === 'venues:update' }) }))
vi.mock('@/api', () => ({
  default: {
    get: (url: string) => {
      h.gets.push(url)
      return h.preview instanceof Error ? Promise.reject(h.preview) : Promise.resolve({ data: h.preview })
    },
    put: (url: string, body: unknown) => {
      h.puts.push({ url, body })
      return h.falla ? Promise.reject({ response: { status: 500 } }) : Promise.resolve({ data: {} })
    },
  },
}))

import { CashRoundingSetting } from './CashRoundingSetting'

const PREVIEW = {
  days: 30,
  cashPayments: 3,
  withOddCents: 2,
  byMode: { DOWN: { sum: -0.54 }, NEAREST: { sum: -0.04 }, UP: { sum: 0.46 } },
  examples: [
    { dueCents: 3992, DOWN: -42, NEAREST: 8, UP: 8 },
    { dueCents: 3962, DOWN: -12, NEAREST: -12, UP: 38 },
  ],
}

function pintar(stored?: 'OFF' | 'DOWN' | 'NEAREST' | 'UP', onSubmit?: (e: FormEvent) => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const ajuste = <CashRoundingSetting venueId="venue-1" storedMode={stored} />
  return render(<QueryClientProvider client={client}>{onSubmit ? <form onSubmit={onSubmit}>{ajuste}</form> : ajuste}</QueryClientProvider>)
}

const opcion = (nombre: RegExp) => screen.getByRole('radio', { name: nombre })
const AVISO = 'Subir el cobro sin preguntarle al cliente puede causar quejas ante Profeco.'
const APROXIMADO = 'Aproximado: cuenta todos tus cobros en efectivo de los últimos 30 días, también los de la terminal y los abonos.'

beforeEach(() => {
  h.puts = []
  h.gets = []
  h.preview = PREVIEW
  h.falla = false
  h.puede = true
})

describe('CashRoundingSetting', () => {
  it('cuatro opciones y «Apagado» marcado de fábrica (sin el campo del servidor)', () => {
    pintar()
    for (const n of [/^Apagado/, /^Hacia abajo/, /^Al más cercano/, /^Hacia arriba/]) expect(opcion(n)).toBeInTheDocument()
    expect(screen.getAllByRole('radio')).toHaveLength(4)
    expect(opcion(/^Apagado/)).toBeChecked()
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
  })

  it('dice que el POS de iPad todavía no redondea (iOS va después)', () => {
    pintar()
    expect(screen.getByText('El POS de iPad todavía no redondea: cobra exacto.')).toBeInTheDocument()
  })

  it('🔴 el aviso de Profeco sale sólo en «Hacia arriba»', () => {
    pintar()
    fireEvent.click(opcion(/^Hacia abajo/))
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    fireEvent.click(opcion(/^Al más cercano/))
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    fireEvent.click(opcion(/^Hacia arriba/))
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    fireEvent.click(opcion(/^Apagado/))
    expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
  })

  it('la vista previa: «N de tus cobros…», los ejemplos de la opción elegida, la diferencia y «Aproximado: …»', async () => {
    pintar()
    expect(await screen.findByText('2 de tus 3 cobros en efectivo de los últimos 30 días tenían centavos.')).toBeInTheDocument()
    expect(h.gets).toEqual(['/api/v1/dashboard/venues/venue-1/settings/cash-rounding-preview'])
    expect(screen.getByText(APROXIMADO)).toBeInTheDocument()
    // Apagado: nada que comparar todavía.
    expect(screen.queryByText('$39.92 → $40.00')).not.toBeInTheDocument()

    fireEvent.click(opcion(/^Hacia arriba/))
    expect(screen.getByText('$39.92 → $40.00')).toBeInTheDocument()
    expect(screen.getByText('$39.62 → $40.00')).toBeInTheDocument()
    expect(screen.getByText('Con esta opción, la diferencia en esos días habría sido de +$0.46.')).toBeInTheDocument()

    fireEvent.click(opcion(/^Hacia abajo/))
    expect(screen.getByText('$39.92 → $39.50')).toBeInTheDocument()
    expect(screen.getByText('Con esta opción, la diferencia en esos días habría sido de −$0.54.')).toBeInTheDocument()
  })

  it('a lo más 3 ejemplos, aunque el servidor mande más', async () => {
    h.preview = { ...PREVIEW, examples: [3992, 3962, 1001, 2003].map(d => ({ dueCents: d, DOWN: 0, NEAREST: 0, UP: 10 })) }
    pintar('UP')
    await screen.findByText('$39.92 → $40.02')
    expect(screen.queryByText('$20.03 → $20.13')).not.toBeInTheDocument()
  })

  it('sólo enseña los ejemplos que SÍ cambian con la opción elegida (y ninguna lista si ninguno cambia)', async () => {
    h.preview = {
      ...PREVIEW,
      examples: [
        { dueCents: 10, DOWN: 0, NEAREST: 0, UP: 40 },
        { dueCents: 3992, DOWN: -42, NEAREST: 8, UP: 8 },
      ],
    }
    const { unmount } = pintar('DOWN')
    expect(await screen.findByText('$39.92 → $39.50')).toBeInTheDocument()
    expect(screen.queryByText('$0.10 → $0.10')).not.toBeInTheDocument()

    fireEvent.click(opcion(/^Hacia arriba/))
    expect(screen.getByText('$0.10 → $0.50')).toBeInTheDocument()
    expect(screen.getByText('$39.92 → $40.00')).toBeInTheDocument()

    unmount()

    // Ninguno cambia en «Al más cercano»: sin lista, el resto de la vista previa igual.
    h.preview = { ...PREVIEW, examples: [{ dueCents: 10, DOWN: 0, NEAREST: 0, UP: 40 }] }
    pintar('NEAREST')
    expect(await screen.findByText('Con esta opción, la diferencia en esos días habría sido de −$0.04.')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  // Codex final #3: los cobros más comunes son de $0.10, $0.15 y $0.20, que «Hacia abajo» no cambia (nunca a $0). Con los ejemplos
  // del modo que manda el SERVIDOR, «Hacia abajo» enseña el de $39.92 y dice cuántos cobros cambiarían.
  it('🔴 usa los ejemplos y el conteo del modo elegido: «Hacia abajo» enseña $39.92 → $39.50 y «cambiaría 1 cobro»', async () => {
    h.preview = {
      days: 30,
      cashPayments: 25,
      withOddCents: 25,
      byMode: {
        DOWN: { sum: -0.42, changed: 1, examples: [{ dueCents: 3992, r: -42 }] },
        NEAREST: { sum: 0.08, changed: 1, examples: [{ dueCents: 3992, r: 8 }] },
        UP: {
          sum: 9.08,
          changed: 25,
          examples: [
            { dueCents: 10, r: 40 },
            { dueCents: 15, r: 35 },
            { dueCents: 20, r: 30 },
          ],
        },
      },
      examples: [10, 15, 20].map(d => ({ dueCents: d, DOWN: 0, NEAREST: 0, UP: 50 - d })),
    }
    pintar('DOWN')
    expect(await screen.findByText('$39.92 → $39.50')).toBeInTheDocument()
    expect(screen.getByText('Con esta opción cambiaría 1 cobro.')).toBeInTheDocument()

    fireEvent.click(opcion(/^Hacia arriba/))
    expect(screen.getByText('$0.10 → $0.50')).toBeInTheDocument()
    expect(screen.queryByText('$39.92 → $40.00')).not.toBeInTheDocument()
    expect(screen.getByText('Con esta opción cambiarían 25 cobros.')).toBeInTheDocument()
  })

  it('con un SERVIDOR que no manda el conteo por modo, no dice cuántos cambian', async () => {
    pintar('DOWN')
    expect(await screen.findByText('$39.92 → $39.50')).toBeInTheDocument()
    expect(screen.queryByText(/^Con esta opción cambiar/)).not.toBeInTheDocument()
  })

  it('sin cobros en efectivo lo dice, y un error se distingue del vacío', async () => {
    h.preview = { ...PREVIEW, cashPayments: 0, withOddCents: 0, examples: [] }
    const { unmount } = pintar()
    expect(await screen.findByText('No tuviste cobros en efectivo en los últimos 30 días.')).toBeInTheDocument()
    unmount()

    h.preview = new Error('500')
    pintar()
    expect(await screen.findByText('No se pudo calcular con tus cobros.')).toBeInTheDocument()
    expect(screen.queryByText('No tuviste cobros en efectivo en los últimos 30 días.')).not.toBeInTheDocument()
  })

  it('«Guardar» manda cashRoundingMode por el PUT de ajustes, y sólo si cambió', async () => {
    pintar('OFF')
    const guardar = screen.getByRole('button', { name: 'Guardar' })
    expect(guardar).toBeDisabled()

    fireEvent.click(opcion(/^Hacia arriba/))
    expect(guardar).toBeEnabled()
    fireEvent.click(guardar)

    await waitFor(() => expect(h.puts).toHaveLength(1))
    expect(h.puts[0]).toEqual({ url: '/api/v1/dashboard/venues/venue-1/settings', body: { cashRoundingMode: 'UP' } })
    await waitFor(() => expect(guardar).toBeDisabled())
  })

  it('si el PUT falla, vuelve a lo guardado', async () => {
    h.falla = true
    pintar('DOWN')
    fireEvent.click(opcion(/^Hacia arriba/))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(opcion(/^Hacia abajo/)).toBeChecked())
  })

  it('sin permiso venues:update no se puede cambiar ni se pide la vista previa', () => {
    h.puede = false
    pintar('NEAREST')
    expect(opcion(/^Al más cercano/)).toBeChecked()
    for (const r of screen.getAllByRole('radio')) expect(r).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    expect(screen.getByText('Necesitas permiso para actualizar la configuración de la sucursal.')).toBeInTheDocument()
    expect(h.gets).toEqual([])
  })

  it('🔴 dentro del formulario general (BasicInfo): Guardar, Reintentar y las opciones NO lo envían', async () => {
    const enviar = vi.fn((e: FormEvent) => e.preventDefault())
    h.preview = new Error('500')
    pintar('OFF', enviar)

    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(h.gets).toHaveLength(2))

    fireEvent.click(opcion(/^Hacia arriba/))
    expect(opcion(/^Hacia arriba/)).toBeChecked()

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(h.puts).toEqual([{ url: '/api/v1/dashboard/venues/venue-1/settings', body: { cashRoundingMode: 'UP' } }]))

    expect(enviar).not.toHaveBeenCalled()
  })
})
