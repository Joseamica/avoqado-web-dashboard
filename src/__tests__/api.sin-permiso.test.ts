/**
 * hz:10fba840:D1: cientos de pantallas leen `error.response.data.message` por su cuenta, y a quien le falta un permiso le salía
 * «Permission 'inventory:update' required» o «Forbidden». El cliente deja ahí el texto en palabras; lo demás de la respuesta no cambia.
 * Usa la instancia de axios de verdad con un adaptador falso.
 */
import { AxiosError } from 'axios'
import i18next from 'i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import api from '@/api'
import { mensajeDeVariantes } from '@/features/product-variants/errors'
import { IMPERSONATION_ERROR_CODES, subscribeToImpersonationErrors } from '@/lib/impersonation-errors'
import { avisoDeError } from '@/pages/GiftCards/giftCardText'
import { explicarErrorShopify } from '@/services/shopify.service'
import { apiErrorDescription, mensajeDelServidor4xx, textoDelServidor } from '@/utils/apiError'

const SIN_PERMISO = 'No tienes permiso para hacer esto. Pídeselo a quien administra el negocio.'
const FALTA_UNO = {
  error: 'Forbidden',
  message: "Permission 'inventory:update' required",
  required: 'inventory:update',
  userRole: 'CASHIER',
}
const SIN_SUCURSAL = { error: 'Forbidden', message: 'No access to this venue' }

const adaptadorOriginal = api.defaults.adapter
beforeAll(() => i18n.changeLanguage('es'))
beforeEach(() => vi.stubGlobal('location', { pathname: '/venues/x/menu', search: '', hash: '', href: '/venues/x/menu' }))
afterEach(() => {
  api.defaults.adapter = adaptadorOriginal
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Lo que recibe la pantalla cuando el SERVIDOR contesta eso. */
async function rechazo(status: number, data: unknown): Promise<any> {
  api.defaults.adapter = async config => {
    const cuerpo = data && typeof data === 'object' && !(data instanceof Blob) ? { ...data } : data
    throw new AxiosError(`Request failed with status code ${status}`, AxiosError.ERR_BAD_REQUEST, config, null, {
      status,
      statusText: '',
      headers: {},
      config,
      data: cuerpo,
    })
  }
  return api.post('/api/v1/x', {}).then(
    () => expect.unreachable('debía fallar'),
    e => e,
  )
}

describe('el 403 de falta de permiso llega a la pantalla en palabras', () => {
  it.each([
    FALTA_UNO,
    { error: 'Forbidden', message: 'One of these permissions required: a, b', required: ['a', 'b'], userRole: 'CASHIER' },
    SIN_SUCURSAL,
    { message: "Permission 'tpv:read' required", code: 'PERMISSION_DENIED' }, // `verifyAccess`: sin `error` ni `required`
  ])('cambia sólo los textos: %o', async data => {
    const e = await rechazo(403, data)
    expect(e.response.status).toBe(403)
    expect(e.response.data).toEqual({ ...data, ...('error' in data && { error: SIN_PERMISO }), message: SIN_PERMISO })
    // Las que ya lo traducían siguen diciendo lo mismo sobre la respuesta reescrita.
    for (const leer of [textoDelServidor, apiErrorDescription, mensajeDelServidor4xx]) expect(leer(e)).toBe(SIN_PERMISO)
  })

  it.each([
    ['Ver como, por rol', 403, { error: 'Forbidden', message: 'Solo un SUPERADMIN puede impersonar.' }],
    ['plan', 403, { error: 'Función no incluida en tu plan', message: 'Esta función es del plan Pro.', required: 'PRO' }],
    ['regla del servicio', 403, { message: 'Sólo el dueño de la organización puede…', code: 'ORG_OWNER_REQUIRED' }],
    ['otro status', 400, FALTA_UNO],
    ['sesión vencida', 401, { error: 'Unauthorized', message: 'No autorizado' }],
    ['cuerpo que no es JSON', 403, '<html>Forbidden</html>'],
    ['descarga', 403, new Blob(['{}'])],
  ])('otro rechazo (%s) pasa tal cual', async (_, status, data) => {
    expect((await rechazo(status, data)).response.data).toEqual(data)
  })

  it('una función apagada no se confunde con un permiso: dice que está apagada y conserva su código', async () => {
    expect((await rechazo(403, { message: "Feature 'X' is not enabled", code: 'FEATURE_NOT_ENABLED' })).response.data).toEqual({
      message: 'Este módulo no está habilitado para tu sucursal. Por favor contacta a soporte para activarlo.',
      code: 'FEATURE_NOT_ENABLED',
    })
  })

  it('un rechazo de «Ver como» conserva su texto y se avisa con él', async () => {
    const vistos: unknown[] = []
    const dejarDeOir = subscribeToImpersonationErrors(ev => vistos.push(ev.message))
    const data = { error: 'Forbidden', code: IMPERSONATION_ERROR_CODES.READ_ONLY, message: 'Estás viendo como otra persona.' }
    const e = await rechazo(403, data)
    dejarDeOir()
    expect(e.response.data).toEqual(data)
    expect(vistos).toEqual([data.message])
  })

  it('sin traducciones cargadas deja lo que mandó el SERVIDOR', async () => {
    vi.spyOn(i18next, 't').mockReturnValue(undefined as never)
    expect((await rechazo(403, FALTA_UNO)).response.data).toEqual(FALTA_UNO)
  })

  it.each([FALTA_UNO, SIN_SUCURSAL])('las pantallas con texto propio conservan el suyo: %o', async data => {
    const e = await rechazo(403, data)
    const t = ((k: string) => k) as any
    expect(mensajeDeVariantes(e, t, null)).toBe('variants:errors.noPermission')
    expect(avisoDeError(e, t)).toBe('errors.forbidden')
    expect(explicarErrorShopify(e)).toEqual({ clave: 'errors.forbidden', accion: null })
  })
})
