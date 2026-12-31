/** Paridad es ↔ en de `workOrders`, sus entradas del menú y de Configuración, las palabras del glosario y que Notificaciones siga igual. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import es from '@/locales/es/workOrders.json'
import en from '@/locales/en/workOrders.json'
import settingsEs from '@/locales/es/settings.json'
import settingsEn from '@/locales/en/settings.json'
import sidebarEs from '@/locales/es/sidebar.json'
import sidebarEn from '@/locales/en/sidebar.json'
import { NotificationType } from '@/services/notification.service'

const hojas = (valor: unknown, prefijo = ''): [string, unknown][] =>
  valor && typeof valor === 'object'
    ? Object.entries(valor).flatMap(([llave, hijo]) => hojas(hijo, prefijo ? `${prefijo}.${llave}` : llave))
    : [[prefijo, valor]]
const variables = (texto: unknown) => (String(texto).match(/{{\w+}}/g) ?? []).sort()

describe('textos de Encargos', () => {
  it('es y en tienen las mismas llaves, con las mismas variables', () => {
    const deEn = new Map(hojas(en))
    expect([...deEn.keys()].sort()).toEqual(
      hojas(es)
        .map(([llave]) => llave)
        .sort(),
    )
    for (const [llave, texto] of hojas(es)) expect(variables(deEn.get(llave)), llave).toEqual(variables(texto))
  })

  it('ninguno está vacío y ninguno dice «orden de trabajo» ni «work order»', () => {
    for (const [llave, texto] of [...hojas(es), ...hojas(en)]) {
      expect(String(texto).trim(), llave).not.toBe('')
      expect(String(texto), llave).not.toMatch(/[oó]rden(es)? de trabajo|work[- ]?orders?/i)
    }
  })

  it('en inglés el IVA se llama igual en todas sus pantallas, y como en el resto del panel: «VAT»', () => {
    const deEn = new Map(hojas(en))
    for (const [llave, texto] of hojas(es)) if (/\bIVA\b/.test(String(texto))) expect(deEn.get(llave), llave).toMatch(/\bVAT\b/)
    for (const [llave, texto] of hojas(en)) expect(texto, llave).not.toMatch(/\btax\b/i)
  })

  it('el menú y Configuración la nombran en los dos idiomas', () => {
    expect([sidebarEs.salesMenu.workOrders, settingsEs.hub.items.workOrders]).toEqual(['Encargos', 'Encargos'])
    expect([sidebarEn.salesMenu.workOrders, settingsEn.hub.items.workOrders]).toEqual(['Custom orders', 'Custom orders'])
  })

  // Un tipo nuevo saldría en el filtro de TODOS los negocios (`NotificationsPage` los recorre) aunque Encargos siga escondido: nace al prenderla.
  it('Notificaciones, sus filtros y sus preferencias no la mencionan', () => {
    expect(Object.values(NotificationType).filter(tipo => /WORK_ORDER|ENCARGO/i.test(tipo))).toEqual([])
    for (const archivo of [
      'src/pages/Notifications/NotificationPreferences5.tsx',
      'src/components/notifications/NotificationsPage.tsx',
      'src/locales/es/notifications.json',
      'src/locales/en/notifications.json',
    ])
      expect(readFileSync(archivo, 'utf8'), archivo).not.toMatch(/WORK_?ORDER|\bencargos?\b|custom order/i)
  })
})
