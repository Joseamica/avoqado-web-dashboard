import { expect, test } from '@playwright/test'

/**
 * page.route simula `/api/v1/**`, pero la conexión de avisos en vivo (Socket.IO) no pasa por ahí y tocaba el servidor de los
 * clientes en cada corrida (hz:bbceb700:D16). playwright.config.ts deja esos nombres sin resolver.
 */
test('el navegador de las pruebas no alcanza el servidor real', async ({ page }) => {
  const alcanza = await page.evaluate(
    () =>
      new Promise<boolean>(resolve => {
        const socket = new WebSocket('wss://api.avoqado.io/socket.io/?EIO=4&transport=websocket')
        socket.onopen = () => {
          socket.close()
          resolve(true)
        }
        socket.onerror = () => resolve(false)
      }),
  )

  expect(alcanza).toBe(false)
})
