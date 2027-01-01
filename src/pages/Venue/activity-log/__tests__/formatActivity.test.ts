import { describe, expect, it } from 'vitest'
import {
  accionesQueSeLlaman,
  actionTone,
  dateFilterToRange,
  detailValueOf,
  detailValueWithPeopleOf,
  formatActionFallback,
  formatDetailValue,
  formatEntityId,
  groupByDay,
  isOpaqueId,
  redactSensitive,
  toDetailRows,
} from '../formatActivity'
import { leerDe } from './leerDe'

describe('isOpaqueId', () => {
  it('reconoce un cuid de Prisma', () => {
    expect(isOpaqueId('cmhvejgq300ad2gtxbrawgh7w')).toBe(true)
    expect(isOpaqueId('cmtdlxl300aakna2agcago6qk')).toBe(true)
  })

  it('reconoce un uuid', () => {
    expect(isOpaqueId('6eeface3-8258-4e11-ab9f-a0b368090007')).toBe(true)
  })

  // 🔴 El defecto que originó este módulo: PERMISSION_DENIED guarda el NOMBRE
  // del permiso en entityId, y la tabla lo cortaba a 8 caracteres — el usuario
  // leía "#settleme", que no significa nada.
  it('NO trata un nombre de permiso como id opaco', () => {
    expect(isOpaqueId('settlements:read')).toBe(false)
    expect(isOpaqueId('billing:subscriptions:read')).toBe(false)
    expect(isOpaqueId('role-config:read')).toBe(false)
    expect(isOpaqueId('venues:manage')).toBe(false)
  })

  it('NO trata un texto corto legible como id opaco', () => {
    expect(isOpaqueId('Mesa 4')).toBe(false)
    expect(isOpaqueId('AVQD-2841548624')).toBe(false)
  })
})

describe('formatEntityId', () => {
  it('muestra completo lo que se puede leer', () => {
    expect(formatEntityId('settlements:read')).toEqual({ text: 'settlements:read', truncated: false })
  })

  it('acorta un id opaco y avisa que está acortado', () => {
    expect(formatEntityId('cmhvejgq300ad2gtxbrawgh7w')).toEqual({ text: 'cmhvejgq…', truncated: true })
  })

  it('tolera vacío', () => {
    expect(formatEntityId(null)).toBeNull()
    expect(formatEntityId('')).toBeNull()
    expect(formatEntityId('   ')).toBeNull()
  })
})

describe('redactSensitive', () => {
  it('oculta contraseñas y tokens en cualquier nivel', () => {
    const out = redactSensitive({ password: 'hunter2', nested: { apiKey: 'sk-123', ok: 1 } }) as any
    expect(out.password).toBe('••• redacted')
    expect(out.nested.apiKey).toBe('••• redacted')
    expect(out.nested.ok).toBe(1)
  })

  it('recorre arreglos', () => {
    const out = redactSensitive([{ token: 'abc' }]) as any[]
    expect(out[0].token).toBe('••• redacted')
  })
})

describe('formatDetailValue', () => {
  it('traduce booleanos a palabras', () => {
    expect(formatDetailValue(true, k => (k === 'yes' ? 'Sí' : 'No'))).toBe('Sí')
    expect(formatDetailValue(false, k => (k === 'yes' ? 'Sí' : 'No'))).toBe('No')
  })

  it('marca los vacíos en vez de imprimir "null"', () => {
    expect(formatDetailValue(null, () => '—')).toBe('—')
    expect(formatDetailValue(undefined, () => '—')).toBe('—')
  })

  it('deja los números y textos tal cual', () => {
    expect(formatDetailValue(42, () => '')).toBe('42')
    expect(formatDetailValue('WAITER', () => '')).toBe('WAITER')
  })

  it('serializa objetos de forma compacta', () => {
    expect(formatDetailValue({ a: 1 }, () => '')).toBe('{"a":1}')
    expect(formatDetailValue([{ a: 1 }], () => '')).toBe('[{"a":1}]')
  })

  it('una lista de textos o números se lee separada por comas, sin corchetes', () => {
    expect(formatDetailValue([1, 2], () => '')).toBe('1, 2')
    expect(formatDetailValue(['PLAN_PRO', 'RESERVATIONS'], () => '')).toBe('PLAN_PRO, RESERVATIONS')
  })

  // hz:nube0000:na9a2722: el detalle de anular la cuenta mostraba `["cmd…","cmd…"]` y `{"cmd…":2}`. Un id interno no le dice
  // nada a una persona: se dice cuántos son.
  it('una lista de ids internos se lee como cuántos son', () => {
    expect(formatDetailValue(['cmhvejgq300ad2gtxbrawgh7w', 'cmtdlxl300aakna2agcago6qk'], () => '')).toBe('2')
    expect(formatDetailValue({ cmhvejgq300ad2gtxbrawgh7w: 2 }, () => '')).toBe('1')
  })

  it('una lista vacía se marca vacía', () => {
    expect(formatDetailValue([], () => '—')).toBe('—')
  })
})

describe('toDetailRows', () => {
  // El llamador devuelve null cuando no hay traducción — así el módulo no
  // depende de que i18next haga eco de la clave, que es un detalle suyo.
  const labelOf = (key: string) => (key === 'permission' ? 'Permiso' : null)

  it('traduce la clave cuando existe y conserva la cruda si no', () => {
    const rows = toDetailRows({ permission: 'tpv:read', weirdKey: 1 }, labelOf, () => '—')
    expect(rows).toEqual([
      { key: 'permission', label: 'Permiso', value: 'tpv:read' },
      { key: 'weirdKey', label: 'weirdKey', value: '1' },
    ])
  })

  it('aplica la redacción antes de mostrar', () => {
    const rows = toDetailRows({ password: 'hunter2' }, labelOf, () => '—')
    expect(rows[0].value).toBe('••• redacted')
  })

  it('pone nombre a un valor conocido y deja como viene el que no conoce', () => {
    const valueOf = (key: string, value: string) => (key === 'camino' && value === 'cancelOrder' ? 'Cancelar la cuenta en el POS' : null)
    const rows = toDetailRows({ camino: 'cancelOrder', otro: 'cancelOrder', camino2: 'x' }, labelOf, () => '—', valueOf)
    expect(rows.map(r => r.value)).toEqual(['Cancelar la cuenta en el POS', 'cancelOrder', 'x'])
  })

  it('devuelve vacío cuando no hay datos', () => {
    expect(toDetailRows(null, labelOf, () => '—')).toEqual([])
    expect(toDetailRows({}, labelOf, () => '—')).toEqual([])
  })
})

// Planes libres B4 (hz:e5b93316:D6): al abrir un renglón del plan salían fechas en ISO, códigos de funciones y objetos en JSON.
describe('toDetailRows: fechas, listas y objetos de un nivel', () => {
  const ID = 'cmhvejgq300ad2gtxbrawgh7w'
  const OTRO_ID = 'cmtdlxl300aakna2agcago6qk'
  const HORA = '2027-01-23T08:40:29.000Z'
  const etiquetas: Record<string, string> = { planId: 'Plan', tope: 'Tope', importeCents: 'Importe (MXN)', terminado: 'Terminado' }
  const palabras = { yes: 'Sí', no: 'No', empty: '—' }
  const textos: Record<string, unknown> = {
    'activityLog.detailValues.planId.PRO': 'Pro',
    'billing:hybrid.featureNames.RESERVATIONS': 'Reservas y citas',
  }
  const valores = (data: Record<string, unknown>, personas?: Record<string, string>) =>
    toDetailRows(
      data,
      k => etiquetas[k] ?? null,
      w => palabras[w],
      detailValueWithPeopleOf(
        k => textos[k],
        personas,
        iso => `«${iso}»`,
      ),
    ).map(r => r.value)

  it('una fecha con hora sale con el formato del negocio; un día suelto o lo que no es fecha, como viene', () => {
    expect(valores({ cancelAt: HORA, sinMilisegundos: '2027-01-23T08:40:29Z' })).toEqual([`«${HORA}»`, '«2027-01-23T08:40:29Z»'])
    const comoViene = ['2026-12-20', '2026-99-99T99:99:99Z', `Desde ${HORA}`]
    expect(valores({ ...comoViene })).toEqual(comoViene)
  })

  it('una lista busca el nombre de cada uno; el que no conoce sigue como viene', () => {
    expect(
      valores({
        featureCodes: ['RESERVATIONS', 'ALGO_NUEVO'],
        featureCode: 'RESERVATIONS',
        planId: ['PRO'],
        otra: ['RESERVATIONS'],
        fechas: [HORA],
      }),
    ).toEqual(['Reservas y citas, ALGO_NUEVO', 'Reservas y citas', 'Pro', 'RESERVATIONS', `«${HORA}»`])
  })

  it('una lista de ids: sin conocer a nadie dice cuántos son; si conoce a alguno, sus nombres y el código corto de los demás (hz:2d85d6fc:D16)', () => {
    expect(valores({ customerIds: [ID, OTRO_ID] })).toEqual(['2'])
    expect(valores({ customerIds: [ID, OTRO_ID] }, { [ID]: 'Rosa Lirio', [OTRO_ID]: 'Ana Ruiz' })).toEqual(['Rosa Lirio, Ana Ruiz'])
    expect(valores({ customerIds: [ID, OTRO_ID] }, { [ID]: 'Rosa Lirio' })).toEqual([`Rosa Lirio, ${OTRO_ID.slice(0, 8)}…`])
  })

  it('un objeto de un nivel se lee «Etiqueta: valor · …», con los centavos en pesos', () => {
    const antes = { planId: 'PRO', importeCents: 99900, hasta: HORA, tope: null, terminado: false, nuevo: 'X', nuevoCents: 500 }
    expect(valores({ antes })).toEqual([
      `Plan: Pro · Importe (MXN): 999.00 · hasta: «${HORA}» · Tope: — · Terminado: No · nuevo: X · nuevoCents: 500`,
    ])
  })

  it('lo más hondo, lo vacío y un mapa por id se quedan como estaban', () => {
    expect(valores({ hondo: { a: { b: 1 } }, conLista: { a: [1] }, vacio: {}, porId: { [ID]: 2 } })).toEqual([
      '{"a":{"b":1}}',
      '{"a":[1]}',
      '{}',
      '1',
    ])
  })

  it('dentro de un objeto se sigue tapando lo sensible y el correo de relleno', () => {
    expect(valores({ antes: { token: 'x', email: 'tpv-un-negocio-1764500000000-ab12cd@internal.avoqado.io' } })).toEqual([
      'token: ••• redacted · email: Sin correo',
    ])
  })
})

// Permisos 4e-3 (hz:1c2e2347:D7): el dueño tiene que leer quién autorizó con su PIN.
describe('quién autorizó', () => {
  const GERENTE = 'cmhvejgq300ad2gtxbrawgh7w'
  const personas = { [GERENTE]: 'Gerente Uno' }
  const t = (key: string) => key
  const filas = (data: unknown, con?: Record<string, string>) =>
    Object.fromEntries(
      toDetailRows(data, () => null, () => '—', detailValueWithPeopleOf(t, con)).map(r => [r.key, r.value]),
    )

  it('un gerente que autorizó se lee con su nombre', () => {
    const data = { autorizadoPor: GERENTE, authorizedByStaffVenueId: GERENTE, overrideAuthorizedBy: GERENTE, authorizedByName: 'Gerente Uno' }
    expect(filas(data, personas)).toEqual({
      autorizadoPor: 'Gerente Uno',
      authorizedByStaffVenueId: 'Gerente Uno',
      overrideAuthorizedBy: 'Gerente Uno',
      authorizedByName: 'Gerente Uno',
    })
  })

  it('un PIN que no alcanzó dice de quién era', () => {
    const data = { authorizedByStaffVenueId: GERENTE, authorizerRole: 'WAITER', requesterRole: 'CASHIER' }
    expect(filas(data, personas)).toEqual({ authorizedByStaffVenueId: 'Gerente Uno', authorizerRole: 'WAITER', requesterRole: 'CASHIER' })
  })

  it('sin personas (SERVIDOR viejo) el detalle sale como viene', () => {
    expect(filas({ autorizadoPor: GERENTE, otro: 'constructor' })).toEqual({ autorizadoPor: GERENTE, otro: 'constructor' })
    expect(filas({ otro: 'constructor' }, personas)).toEqual({ otro: 'constructor' })
  })

  it('los nombres no quitan los de `detailValues`', () => {
    const tConValores = leerDe({ activityLog: { detailValues: { camino: { cancelOrder: 'Cancelar la cuenta' } } } })
    expect(detailValueWithPeopleOf(tConValores, personas)('camino', 'cancelOrder')).toBe('Cancelar la cuenta')
    expect(detailValueOf(tConValores)('camino', 'cancelOrder')).toBe('Cancelar la cuenta')
  })

  it('los datos sensibles se siguen tapando', () => {
    const data = {
      authorization: 'x',
      authorizationCode: 'x',
      authorizationNumber: 'x',
      auth: 'x',
      authToken: 'x',
      oauthCode: 'x',
      password: 'x',
    }
    expect(Object.values(filas(data, { x: 'Gerente Uno' }))).toEqual(Array(7).fill('••• redacted'))
  })

  it.each([
    ['es', 'Autorizó', 'PIN de', 'Rol de quien puso el PIN', 'Rol de quien lo pidió', 'Lo puso', 'Persona', 'Lo capturó', 'Lo entregó'],
    ['en', 'Authorized by', 'PIN of', 'Role of the PIN owner', 'Role of the requester', 'Applied by', 'Person', 'Captured by', 'Fulfilled by'],
    ['fr', 'Autorisé par', 'Code PIN de', 'Rôle du titulaire du PIN', 'Rôle du demandeur', 'Appliqué par', 'Personne', 'Saisi par', 'Remis par'],
  ])('%s: cada campo de quién autorizó tiene su etiqueta', async (idioma, autorizo, pinDe, rolPin, rolPide, loPuso, persona, capturo, entrego) => {
    const { detailKeys } = (await import(`../../../../locales/${idioma}/organization.json`)).default.activityLog
    expect(detailKeys).toMatchObject({
      autorizadoPor: autorizo,
      aprobadoPor: autorizo,
      overrideAuthorizedBy: autorizo,
      authorizedByName: autorizo,
      autorizoStaffVenueId: autorizo,
      managerStaffVenueId: autorizo,
      authorizedByStaffVenueId: pinDe,
      autorizadoPorStaffVenueId: pinDe,
      authorizerRole: rolPin,
      requesterRole: rolPide,
      aplicadoPor: loPuso,
      staffVenueId: persona,
      capturedByStaffVenueId: capturo,
      fulfilledByStaffVenueId: entrego,
    })
  })
  it.each([
    ['es', 'Productos', 'Insumos', 'Folio', 'Cargo por servicio'],
    ['en', 'Products', 'Ingredients', 'Order number', 'Service charge'],
  ])('%s: los datos de una cortesía y de un cargo por servicio se leen', async (idioma, items, insumos, orderNumber, serviceChargeId) => {
    const { detailKeys } = (await import(`../../../../locales/${idioma}/organization.json`)).default.activityLog
    // `items` de una producción deshecha son insumos, no productos.
    expect(detailKeys).toMatchObject({ items, items_InventoryProductionRun: insumos, orderNumber, serviceChargeId })
  })
  it.each([
    ['es', 'Tarjetas de regalo', 'Clave de la operación', 'Lo pidió', 'El cliente', 'El personal'],
    ['en', 'Gift cards', 'Operation key', 'Requested by', 'The customer', 'The staff'],
    ['fr', 'Cartes-cadeaux', 'Clé de l\'opération', 'Demandé par'],
  ])('%s: los datos de tarjetas de regalo se leen', async (idioma, tarjetas, clave, pidio, clienta, personal) => {
    const { activityLog } = (await import(`../../../../locales/${idioma}/organization.json`)).default
    expect(activityLog.detailKeys).toMatchObject({
      giftCardIds: tarjetas,
      sobres: tarjetas,
      operationKey: clave,
      idempotencyKey: clave,
      por: pidio,
    })
    // El francés no tiene `detailValues`: sus valores caen al inglés.
    if (idioma === 'fr') return
    const valueOf = detailValueOf(leerDe({ activityLog }))
    expect([valueOf('por', 'CLIENTA'), valueOf('por', 'STAFF')]).toEqual([clienta, personal])
  })
})

describe('groupByDay', () => {
  // La bitácora se lee "qué pasó ese día", así que la tabla se corta por día.
  // La clave del grupo la da el formateador en la zona del NEGOCIO, nunca la
  // del navegador — por eso entra como parámetro y no se calcula aquí.
  const dayKey = (iso: string) => iso.slice(0, 10)

  it('agrupa conservando el orden de llegada', () => {
    const logs = [
      { id: 'a', createdAt: '2026-08-31T23:00:00Z' },
      { id: 'b', createdAt: '2026-08-31T10:00:00Z' },
      { id: 'c', createdAt: '2026-08-30T10:00:00Z' },
    ]
    const groups = groupByDay(logs, dayKey)
    expect(groups.map(g => g.day)).toEqual(['2026-08-31', '2026-08-30'])
    expect(groups[0].logs.map(l => l.id)).toEqual(['a', 'b'])
    expect(groups[1].logs.map(l => l.id)).toEqual(['c'])
  })

  it('no se rompe con una lista vacía', () => {
    expect(groupByDay([], dayKey)).toEqual([])
  })
})

describe('actionTone', () => {
  // Con 539 códigos de acción, un mapa exacto es inmantenible: se clasifica
  // por familia para que una acción nueva del servidor NO salga sin color.
  it('marca en rojo lo que destruye o se niega', () => {
    expect(actionTone('PRODUCT_DELETED')).toBe('destructive')
    expect(actionTone('PERMISSION_DENIED')).toBe('destructive')
    expect(actionTone('PURCHASE_ORDER_REJECTED')).toBe('destructive')
    expect(actionTone('ORDER_CANCELLED')).toBe('destructive')
    expect(actionTone('MASTER_LOGIN_FAILED')).toBe('destructive')
  })

  it('marca en verde lo que crea o aprueba', () => {
    expect(actionTone('PRODUCT_CREATED')).toBe('positive')
    expect(actionTone('PURCHASE_ORDER_APPROVED')).toBe('positive')
    expect(actionTone('WALLET_PASS_ISSUED')).toBe('positive')
  })

  it('marca en ámbar lo que un dueño querría revisar', () => {
    expect(actionTone('ORDER_COMPED')).toBe('attention')
    expect(actionTone('ITEM_VOIDED')).toBe('attention')
    expect(actionTone('PERMISSION_OVERRIDE_USED')).toBe('attention')
    expect(actionTone('STOCK_WENT_NEGATIVE')).toBe('attention')
  })

  it('deja en neutro los cambios de configuración', () => {
    expect(actionTone('SETTINGS_UPDATED')).toBe('neutral')
    expect(actionTone('MENU_UPDATED')).toBe('neutral')
  })

  it('nunca se queda sin respuesta ante un código desconocido', () => {
    expect(actionTone('ALGO_QUE_NO_EXISTE_TODAVIA')).toBe('neutral')
    expect(actionTone('')).toBe('neutral')
  })

  // 🔴 "Denegado" gana sobre "creado": PERMISSION_DENIED sobre una creación no
  // puede pintarse de verde como si hubiera ocurrido.
  it('la negación gana sobre la creación', () => {
    expect(actionTone('CREATE_DENIED')).toBe('destructive')
  })
})

describe('dateFilterToRange', () => {
  const today = new Date('2026-08-31T12:00:00Z')

  it('un día concreto acota los dos extremos', () => {
    expect(dateFilterToRange({ operator: 'on', value: '2026-08-20' }, today)).toEqual({
      startDate: '2026-08-20',
      endDate: '2026-08-20',
    })
  })

  it('entre dos fechas', () => {
    expect(dateFilterToRange({ operator: 'between', value: '2026-08-01', value2: '2026-08-15' }, today)).toEqual({
      startDate: '2026-08-01',
      endDate: '2026-08-15',
    })
  })

  it('antes / después dejan el otro extremo abierto', () => {
    expect(dateFilterToRange({ operator: 'before', value: '2026-08-20' }, today)).toEqual({ endDate: '2026-08-20' })
    expect(dateFilterToRange({ operator: 'after', value: '2026-08-20' }, today)).toEqual({ startDate: '2026-08-20' })
  })

  it('"en los últimos N días" se cuenta desde hoy', () => {
    expect(dateFilterToRange({ operator: 'last', value: 7, unit: 'days' }, today)).toEqual({ startDate: '2026-08-24' })
  })

  // El 31 de junio no existe: restar 2 meses al 31 de agosto se desborda al
  // 1 de julio. Se fija el comportamiento en vez de fingir que no pasa.
  it('"en los últimos N meses" también', () => {
    expect(dateFilterToRange({ operator: 'last', value: 2, unit: 'months' }, today)).toEqual({ startDate: '2026-07-01' })
  })

  it('sin filtro no acota nada', () => {
    expect(dateFilterToRange(null, today)).toEqual({})
  })

  // Un filtro a medio llenar no puede mandar `startDate=undefined` al servidor.
  it('ignora un filtro incompleto', () => {
    expect(dateFilterToRange({ operator: 'between', value: '2026-08-01' }, today)).toEqual({})
    expect(dateFilterToRange({ operator: 'on', value: null }, today)).toEqual({})
  })
})

describe('catálogo i18n: dinero sin turno está registrado en los 3 idiomas', () => {
  const catalogos = {
    es: () => import('@/locales/es/organization.json'),
    en: () => import('@/locales/en/organization.json'),
    fr: () => import('@/locales/fr/organization.json'),
  }

  for (const [idioma, cargar] of Object.entries(catalogos)) {
    it(`${idioma}: muestra la acción canónica, la histórica y el payload en pesos`, async () => {
      const { activityLog } = ((await cargar()) as { default: any }).default
      expect(activityLog.actions.PAYMENT_WITHOUT_SHIFT).toBeTruthy()
      expect(activityLog.actions.CRYPTO_PAYMENT_WITHOUT_SHIFT).toBeTruthy()
      for (const llave of [
        'amountPesos',
        'tipPesos',
        'totalPesos',
        'reason',
        'candidateShiftId',
        'observedShiftStatus',
        'processor',
        'orderId',
      ]) {
        expect(activityLog.detailKeys[llave]).toBeTruthy()
      }
    })
  }

  it('la acción histórica PAYMENT_PENDING_POST_CLOSE_RECONCILIATION sigue legible por fallback', () => {
    expect(formatActionFallback('PAYMENT_PENDING_POST_CLOSE_RECONCILIATION')).toBe('Payment pending post close reconciliation')
  })
})

describe('accionesQueSeLlaman (hz:a9657299:D5)', () => {
  const nombres: Record<string, string> = {
    'activityLog.actions.ORDER_PREVIOUS_PRICE_HONORED': 'Precio anterior respetado',
    'activityLog.actions.SHIFT_CLOSED': 'Caja cerrada automáticamente',
  }
  const t = (key: string, opts?: Record<string, unknown>) => nombres[key] ?? String(opts?.defaultValue)
  const acciones = ['ORDER_PREVIOUS_PRICE_HONORED', 'SHIFT_CLOSED', 'ALGO_NUEVO_DE_PRECIO']

  it('encuentra por el nombre que se ve, sin acentos ni mayúsculas, también el de respaldo', () => {
    expect(accionesQueSeLlaman('  PRECIO ', acciones, t)).toBe('ORDER_PREVIOUS_PRICE_HONORED,ALGO_NUEVO_DE_PRECIO')
    expect(accionesQueSeLlaman('automaticamente', acciones, t)).toBe('SHIFT_CLOSED')
  })

  it('sin coincidencias, sin texto o con la lista sin cargar no manda nada', () => {
    expect(accionesQueSeLlaman('zzz', acciones, t)).toBeUndefined()
    expect(accionesQueSeLlaman('  ', acciones, t)).toBeUndefined()
    expect(accionesQueSeLlaman('precio', undefined, t)).toBeUndefined()
  })
})
