import { beforeAll, describe, expect, it } from 'vitest'
import i18n from '@/i18n'
import { apiErrorDescription, mensajeDelServidor4xx, textoDelServidor } from '../apiError'

// Caso real (2026-09-01): el server respondía el motivo exacto del 409 en
// { error: '...' }, el toast leía sólo data.message y el founder vio el
// genérico de axios «Request failed with status code 409» 7 veces seguidas.
describe('apiErrorDescription', () => {
  it('prefiere data.message cuando existe', () => {
    const err = { response: { data: { message: 'mensaje del server' } }, message: 'Request failed with status code 409' }
    expect(apiErrorDescription(err)).toBe('mensaje del server')
  })

  it('cae a data.error cuando el server responde { error } (contrato de los controladores CFDI)', () => {
    const err = {
      response: { data: { error: 'El emisor debe provisionarse antes de subir el CSD' } },
      message: 'Request failed with status code 409',
    }
    expect(apiErrorDescription(err)).toBe('El emisor debe provisionarse antes de subir el CSD')
  })

  it('cae al message de axios cuando el body no trae nada legible', () => {
    const err = { response: { data: {} }, message: 'Network Error' }
    expect(apiErrorDescription(err)).toBe('Network Error')
  })

  it('devuelve cadena vacía ante un error sin forma conocida', () => {
    expect(apiErrorDescription(undefined)).toBe('')
    expect(apiErrorDescription({})).toBe('')
  })
})

// 17-oct: los toasts de la configuración de la organización muestran el motivo del 403 («Sólo el dueño de la
// organización puede…») en vez del genérico. Sólo para 4xx y sólo `message`.
describe('mensajeDelServidor4xx', () => {
  it('un 4xx con `message` → ese texto', () => {
    expect(mensajeDelServidor4xx({ response: { status: 403, data: { message: 'Sólo el dueño…', code: 'ORG_OWNER_REQUIRED' } } })).toBe(
      'Sólo el dueño…',
    )
  })

  it('un 5xx, aunque traiga `message`, no sale al usuario', () => {
    expect(mensajeDelServidor4xx({ response: { status: 500, data: { message: 'Cannot read properties of undefined' } } })).toBeUndefined()
  })

  it('lo que averiguó el panel sí sale, aunque sea 503: «no pudimos confirmar» en vez de «no se guardó»', () => {
    const duda = { response: { status: 503, data: { code: 'GUARDADO_POR_CONFIRMAR', message: 'No pudimos confirmar si se guardó.' } } }
    expect(mensajeDelServidor4xx(duda)).toBe('No pudimos confirmar si se guardó.')
  })

  it('un 4xx que sólo trae un código en `error` (no un texto para personas) → nada', () => {
    expect(mensajeDelServidor4xx({ response: { status: 403, data: { error: 'forbidden' } } })).toBeUndefined()
  })

  it('sin respuesta (red) o con `message` vacío → nada', () => {
    expect(mensajeDelServidor4xx(new Error('Network Error'))).toBeUndefined()
    expect(mensajeDelServidor4xx({ response: { status: 400, data: { message: '  ' } } })).toBeUndefined()
    expect(mensajeDelServidor4xx(undefined)).toBeUndefined()
  })
})

// hz:446f6f48:D6 (23-dic): la cajera cambiaba una categoría sin `menu:update` y le salía «Error al guardar · Forbidden».
describe('el 403 de falta de permiso se dice en palabras, y sólo ése', () => {
  beforeAll(() => i18n.changeLanguage('es'))
  const con403 = (data: object) => ({ response: { status: 403, data }, message: 'Request failed with status code 403' })
  const SIN_PERMISO = 'No tienes permiso para hacer esto. Pídeselo a quien administra el negocio.'

  it.each([
    { error: 'Forbidden', message: "Permission 'menu:update' required", required: 'menu:update', userRole: 'CASHIER' },
    { error: 'Forbidden', message: 'One of these permissions required: a, b', required: ['a', 'b'], userRole: 'CASHIER' },
    { error: 'Forbidden', message: 'No access to this venue' }, // le quitaron la sucursal con el panel abierto
  ])('checkPermission: %o', data => {
    for (const leer of [textoDelServidor, apiErrorDescription, mensajeDelServidor4xx]) expect(leer(con403(data))).toBe(SIN_PERMISO)
  })

  it.each([
    ['Ver como', { error: 'Forbidden', message: 'Solo un SUPERADMIN puede impersonar.' }],
    ['plan', { error: 'Función no incluida en tu plan', message: 'Esta función es del plan Pro.', required: 'PRO' }],
    ['regla del servicio', { message: 'Sólo el dueño de la organización puede…', code: 'ORG_OWNER_REQUIRED' }],
  ])('otro rechazo (%s) conserva su texto', (_, data) => {
    expect(apiErrorDescription(con403(data))).toBe(data.message)
    expect(mensajeDelServidor4xx(con403(data))).toBe(data.message)
    expect(textoDelServidor(con403(data))).toBe('error' in data && data.error !== 'Forbidden' ? data.error : data.message)
  })

  it('el mismo cuerpo con otro status no es falta de permiso: va el texto del servidor', () => {
    const data = { error: 'Forbidden', message: 'x', required: 'menu:update' }
    expect(textoDelServidor({ response: { status: 400, data } })).toBe('x')
  })
})
