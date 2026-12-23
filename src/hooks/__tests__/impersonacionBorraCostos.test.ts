/**
 * Al suplantar o dejar de suplantar, el reporte de «Ventas por categoría» que está ABIERTO deja de enseñar los costos de la
 * identidad anterior en ese momento (hz:5fad4f26:D19, Codex D19 #3). `use-impersonation` usa `resetQueries`: esta prueba fija que
 * vacía también una consulta con alguien mirándola, cosa que `removeQueries` no hacía.
 */
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { salesByCategoryKeys } from '@/services/reports/salesByCategory.service'

describe('cambiar de identidad vacía el reporte abierto de ventas por categoría', () => {
  it('la pantalla abierta pierde el costo al instante y vuelve a pedirlo', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const clave = salesByCategoryKeys.report({ venueId: 'v1', startDate: 'a', endDate: 'b', reportType: 'summary' } as never)
    let pedidos = 0
    const queryFn = () => {
      pedidos += 1
      return Promise.resolve(pedidos === 1 ? { costIncluded: true } : { sinCosto: true })
    }
    const pantalla = new QueryObserver(client, { queryKey: clave, queryFn })
    const vistos: unknown[] = []
    const dejar = pantalla.subscribe(r => vistos.push(r.data))
    await client.fetchQuery({ queryKey: clave, queryFn })
    expect(pantalla.getCurrentResult().data).toEqual({ costIncluded: true })

    const reinicio = client.resetQueries({ queryKey: salesByCategoryKeys.all })
    // Antes de que llegue la respuesta nueva, la pantalla ya no tiene la anterior.
    expect(pantalla.getCurrentResult().data).toBeUndefined()
    await reinicio
    expect(pantalla.getCurrentResult().data).toEqual({ sinCosto: true })
    expect(vistos).toContain(undefined)
    dejar()
  })
})
