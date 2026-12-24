import type { TFunction } from 'i18next'

/**
 * Niveles de «Roles y permisos» (Básico · Ampliado · Completo), «Permisos como Square» fase 5 (hz:1d10e3f9:D12).
 *
 * Un nivel es un ATAJO: marca una lista exacta de casillas, que sigue a la vista y se afina. No concede nada por su cuenta; el
 * guardado es el de siempre (`cambiosDelRol` + `version`). Las tres listas salen de `CLASIFICACION`, una tabla EXPLÍCITA de cada
 * casilla del catálogo (no de restar a «todo»): una casilla nueva del catálogo sin decidir hace fallar la prueba, y mientras
 * tanto no entra a ningún nivel ni a «Completo».
 *
 * - Básico   = lo común de mesero y cajero, sin dinero delicado (más «Crear pedidos»).
 * - Ampliado = lo que hoy tiene el gerente de fábrica (decisión A del founder, 5-dic).
 * - Completo = todo menos pagar o cambiar el plan de Avoqado (`fuera`).
 */
import { PERMISSION_CATEGORIES, DEFAULT_PERMISSIONS } from './defaultPermissions'
import { resolvePermissions } from './permissionDependencies'
import { cambiosDelRol, loQueNecesita, losQueLoNecesitan, type CambiosDeCasillas, type Dependencias } from './cambiosDelRol'

export type NivelDePermisos = 'basico' | 'ampliado' | 'completo'
type Clase = NivelDePermisos | 'fuera'

/** `basico`: desde Básico · `ampliado`: desde Ampliado · `completo`: sólo Completo · `fuera`: ningún nivel. */
export const CLASIFICACION: Readonly<Record<string, Clase>> = {
  // Panel Principal
  'home:read': 'basico',
  // Analíticas
  'analytics:read': 'basico',
  'analytics:export': 'ampliado',
  // Reportes
  'reports:read': 'ampliado',
  'reports:export': 'completo',
  // Liquidaciones
  'settlements:read': 'ampliado',
  'settlements:simulate': 'ampliado',
  // Contabilidad
  'accounting:read': 'ampliado',
  'accounting:reconcile': 'completo',
  'accounting:manage': 'completo',
  // Retiros de efectivo
  'cash-out:read': 'ampliado',
  'cash-out:view_own': 'completo',
  'cash-out:withdraw': 'completo',
  'cash-out:manage': 'completo',
  'cash-out:report': 'ampliado',
  // Registro de actividad
  'activity:read': 'completo',
  // Gestión de Menú
  'menu:read': 'basico',
  'menu:create': 'ampliado',
  'menu:update': 'ampliado',
  'menu:delete': 'ampliado',
  'menu:import': 'completo',
  // Productos
  'products:read': 'basico',
  'products:create': 'completo',
  'products:update': 'completo',
  'products:delete': 'completo',
  // Órdenes
  'orders:read': 'basico',
  'orders:read-all': 'basico',
  'orders:create': 'basico',
  'orders:update': 'basico',
  'orders:attach-customer': 'ampliado',
  'orders:cancel': 'ampliado',
  'orders:cancel-unpaid': 'basico',
  'orders:comp': 'ampliado',
  'orders:void': 'ampliado',
  'orders:merge': 'ampliado',
  // Pedidos en línea
  'online-orders:manage': 'ampliado',
  'online-orders:pause': 'ampliado',
  // Cotizaciones
  'estimates:create': 'basico',
  // Ventas manuales
  'manual-sales:create': 'completo',
  // Pagos
  'payments:read': 'basico',
  'payments:create': 'basico',
  'payments:refund': 'ampliado',
  'payments:refund-to-cash': 'ampliado',
  'payments:routing-read': 'ampliado',
  'payments:routing-manage': 'completo',
  'payments:resolve-no-instrument': 'ampliado',
  'payments:reconcile-uncharged': 'ampliado',
  'payments:pos-section': 'ampliado', // hz:a3cf9914:D28 (4c): de fábrica cajero para arriba; Básico = lo que el mesero ya trae
  'payment:create-manual': 'completo',
  // Links de pago
  'payment-link:read': 'ampliado',
  'payment-link:create': 'ampliado',
  'payment-link:update': 'ampliado',
  // Tipos de pago
  'tender-types:read': 'ampliado',
  'tender-types:manage': 'completo',
  // Cobros por servicio (el catálogo; ponerlos en una cuenta es `orders:update`)
  'service-charges:read': 'ampliado',
  'service-charges:manage': 'completo',
  // Verificación de ventas
  'sale-verifications:review': 'ampliado',
  'sale-verifications:approve': 'ampliado',
  'sale-verifications:reopen': 'completo',
  'sale-verifications:edit': 'completo',
  // Sugerencias de venta
  'upsells:read': 'basico',
  'upsells:create': 'ampliado',
  'upsells:update': 'ampliado',
  'upsells:delete': 'ampliado',
  // Vales por área
  'area-tickets:issue': 'ampliado',
  'area-tickets:checkout': 'ampliado',
  'area-tickets:cancel': 'ampliado',
  'area-tickets:deliver': 'ampliado',
  'area-tickets:configure': 'ampliado',
  'area-tickets:confirm-external': 'ampliado',
  // Turnos
  'shifts:read': 'basico',
  'shifts:create': 'basico',
  'shifts:update': 'ampliado',
  'shifts:delete': 'completo',
  'shifts:close': 'basico',
  // Cajón de efectivo
  'cash-drawer:view-expected': 'ampliado',
  'cash-drawer:pay-out': 'ampliado',
  'cash-drawer:pos-section': 'ampliado', // hz:a3cf9914:D28 (4c): de fábrica cajero para arriba
  // Varias cajas (hz:de3ca3e4:D1): el gerente la trae de fábrica, como las dos de arriba.
  'cash-registers:manage': 'ampliado',
  // Máquina de efectivo
  'cash-machine:configure': 'ampliado',
  'cash-machine:resolve': 'ampliado',
  // Gestión de TPV
  'tpv:read': 'ampliado',
  'tpv:create': 'ampliado',
  'tpv:update': 'ampliado',
  'tpv:delete': 'ampliado',
  'tpv:command': 'ampliado',
  'tpv:command:lock': 'ampliado',
  'tpv:command:maintenance': 'ampliado',
  'tpv:command:restart': 'ampliado',
  'tpv:command:shutdown': 'completo',
  'tpv:command:config': 'ampliado',
  'tpv:command:wipe': 'completo',
  'tpv:command:bulk': 'completo',
  // Inventario
  'inventory:read': 'basico',
  'inventory:create': 'ampliado',
  'inventory:update': 'ampliado',
  'inventory:delete': 'ampliado',
  'inventory:adjust': 'ampliado',
  'inventory:log-waste': 'basico',
  'inventory:org-manage': 'completo',
  'inventory:pos-section': 'ampliado', // hz:a3cf9914:D28 (4c): de fábrica, gerente para arriba
  // Traspasos entre sucursales
  'inventory-transfers:read': 'ampliado',
  'inventory-transfers:request': 'ampliado',
  'inventory-transfers:approve': 'ampliado',
  'inventory-transfers:dispatch': 'ampliado',
  'inventory-transfers:receive': 'ampliado',
  // Impresoras
  'printers:read': 'ampliado',
  'printers:manage': 'ampliado',
  // Diseño del ticket
  'receipt-layout:read': 'completo',
  'receipt-layout:manage': 'completo',
  // Pantalla del cliente
  'customer-display:read': 'ampliado',
  'customer-display:update': 'ampliado',
  // Básculas
  'scale:use': 'ampliado',
  'scale:configure': 'ampliado',
  // Canales de entrega
  'delivery-channels:read': 'ampliado',
  'delivery-channels:manage': 'completo',
  'delivery-channels:request': 'completo',
  'delivery-channels:snooze': 'basico',
  // Catálogo del negocio
  'catalog-venue:read': 'ampliado',
  'catalog-venue:request-override': 'ampliado',
  // Inventario serializado
  'serialized-inventory:sell': 'basico',
  'serialized-inventory:create': 'basico',
  // Reseñas
  'reviews:read': 'basico',
  'reviews:respond': 'ampliado',
  // Gestión de Mesas
  'tables:read': 'basico',
  'tables:update': 'basico',
  'tables:manage-all': 'ampliado',
  'tables:pay-any': 'ampliado',
  'tables:configure': 'ampliado',
  // Reservaciones
  'reservations:read': 'ampliado',
  'reservations:create': 'ampliado',
  'reservations:update': 'ampliado',
  'reservations:cancel': 'ampliado',
  'reservations:manage-passes': 'completo',
  // Clases asignadas
  'class-sessions:read-assigned': 'ampliado',
  // Autoservicio
  'self-service:check-in': 'ampliado',
  // Calendario
  'calendar:manage_venue': 'completo',
  'calendar:connect_self': 'basico',
  'calendar:disconnect_staff': 'completo',
  'calendar:view_status': 'ampliado',
  // Gestión de Equipo
  'teams:read': 'basico',
  'teams:create': 'ampliado',
  'teams:update': 'ampliado',
  'teams:delete': 'ampliado',
  'teams:invite': 'ampliado',
  // Asistencia
  'attendance:read': 'ampliado',
  'attendance:manage': 'ampliado',
  // Expediente del personal
  'staff-documents:read': 'completo',
  'staff-documents:write': 'completo',
  // Configuración de roles
  'role-config:read': 'ampliado',
  'role-config:update': 'completo',
  // Comisiones
  'commissions:read': 'ampliado',
  'commissions:create': 'completo',
  'commissions:update': 'completo',
  'commissions:delete': 'completo',
  'commissions:view_own': 'basico',
  'commissions:approve': 'completo',
  'commissions:payout': 'completo',
  'commissions:org-manage': 'completo',
  // Pago al personal
  'staffpay:read': 'completo',
  'staffpay:manage': 'completo',
  'staffpay:close': 'completo',
  // Metas de la organización
  'goals:org-manage': 'completo',
  // Configuración
  'settings:read': 'completo',
  'settings:manage': 'completo',
  // Configuración del Venue
  'venues:read': 'completo',
  'venues:update': 'completo',
  'venues:edit-info': 'completo',
  // Módulos y funciones
  'features:read': 'ampliado',
  'features:update': 'ampliado',
  // Notificaciones
  'notifications:send': 'ampliado',
  // Facturación y Suscripciones
  'billing:read': 'completo',
  'billing:subscriptions:read': 'completo',
  'billing:subscriptions:manage': 'fuera',
  'billing:history:read': 'completo',
  'billing:payment-methods:read': 'completo',
  'billing:payment-methods:manage': 'fuera',
  'billing:tokens:read': 'completo',
  'billing:tokens:purchase': 'fuera',
  // Facturación de plataforma
  'platform-billing:view': 'completo',
  'platform-billing:configure': 'completo',
  'platform-billing:issue': 'completo',
  'platform-billing:delete': 'completo',
  // Facturación CFDI
  'cfdi:configure': 'completo',
  'cfdi:issue': 'ampliado',
  'cfdi:view': 'ampliado',
  // Perfil fiscal
  'venue-fiscal-profile:manage': 'completo',
  // Gestión de Clientes
  'customers:read': 'basico',
  'customers:create': 'basico',
  'customers:update': 'ampliado',
  'customers:delete': 'ampliado',
  'customers:settle-balance': 'ampliado',
  'customers:approve': 'completo',
  // Grupos de Clientes
  'customer-groups:read': 'ampliado',
  'customer-groups:create': 'ampliado',
  'customer-groups:update': 'ampliado',
  'customer-groups:delete': 'ampliado',
  // Programa de Lealtad
  'loyalty:read': 'basico',
  'loyalty:create': 'ampliado',
  'loyalty:update': 'ampliado',
  'loyalty:delete': 'ampliado',
  'loyalty:redeem': 'ampliado',
  'loyalty:adjust': 'ampliado',
  'loyalty:expire': 'ampliado',
  // Programa de referidos
  'referral:read': 'basico',
  'referral:configure': 'completo',
  'referral:override-existing-customer': 'ampliado',
  'referral:void-manual': 'completo',
  'referral:export-csv': 'completo',
  'referral:fulfill-courtesy': 'ampliado',
  // Descuentos
  'discounts:read': 'basico',
  'discounts:create': 'ampliado',
  'discounts:update': 'ampliado',
  'discounts:delete': 'ampliado',
  'discounts:apply': 'ampliado',
  // Cupones
  'coupons:read': 'basico',
  'coupons:create': 'ampliado',
  'coupons:update': 'ampliado',
  'coupons:delete': 'ampliado',
  'coupons:redeem': 'basico',
  // Paquetes y membresías
  'creditPacks:read': 'basico',
  'creditPacks:create': 'ampliado',
  'creditPacks:update': 'ampliado',
  'creditPacks:delete': 'ampliado',
  'creditPacks:sell': 'basico',
  'creditPacks:redeem': 'basico',
  // Tarjetas de regalo
  'giftCards:read': 'ampliado',
  'giftCards:sell': 'ampliado',
  'giftCards:redeem': 'ampliado',
  'giftCards:manage': 'ampliado',
  'giftCards:enable': 'completo',
  // Marketing
  'marketing:read': 'basico',
  'marketing:manage': 'completo',
  'marketing:send': 'completo',
  // Configuración de Terminal
  'tpv-terminal:settings': 'completo',
  // Dispositivos TPV
  'tpv-devices:manage': 'completo',
  // Turnos TPV
  'tpv-shifts:create': 'basico',
  'tpv-shifts:close': 'basico',
  // Modo kiosco
  'tpv-kiosk:enable': 'completo',
  // Restablecer de Fábrica (CRÍTICO)
  'tpv-factory-reset:execute': 'completo',
  // Órdenes TPV (Avanzado)
  'tpv-orders:void': 'ampliado',
  'tpv-orders:discount': 'ampliado',
  // Pagos TPV (Avanzado)
  'tpv-payments:send-receipt': 'ampliado',
  'tpv-payments:pay-later': 'basico',
  // Mesas TPV
  'tpv-tables:assign': 'basico',
  'tpv-tables:write': 'ampliado',
  'tpv-tables:delete': 'ampliado',
  // Elementos del Piso
  'tpv-floor-elements:read': 'ampliado',
  'tpv-floor-elements:write': 'ampliado',
  'tpv-floor-elements:delete': 'ampliado',
  // Clientes TPV
  'tpv-customers:read': 'completo',
  'tpv-customers:create': 'completo',
  // Productos TPV (Scan & Go)
  'tpv-products:read': 'ampliado',
  'tpv-products:write': 'ampliado',
  // Control de Tiempo
  'tpv-time-entries:read': 'ampliado',
  'tpv-time-entries:write': 'basico',
  // Reportes TPV
  'tpv-reports:read': 'ampliado',
  'tpv-reports:export': 'completo',
  'tpv-reports:pay-later-aging': 'ampliado',
  // Mensajes TPV
  'tpv-messages:read': 'ampliado',
  'tpv-messages:send': 'completo',
  // Configuración de TPV
  'tpv-settings:read': 'ampliado',
  'tpv-settings:update': 'ampliado',
  // Pagos Crypto
  'venue-crypto:manage': 'completo',
}

const ORDEN: Record<Clase, number> = { basico: 0, ampliado: 1, completo: 2, fuera: 3 }
export const NIVELES: readonly NivelDePermisos[] = ['basico', 'ampliado', 'completo']

/** Las casillas de cada nivel (cada nivel incluye al anterior). */
export function casillasDelNivel(nivel: NivelDePermisos): string[] {
  return Object.entries(CLASIFICACION)
    .filter(([, clase]) => ORDEN[clase] <= ORDEN[nivel])
    .map(([permiso]) => permiso)
}

/** Casillas que mueven dinero (reembolsos, cortesías, descuentos, retiros, ajustes): el aviso de un nivel las nombra aparte. */
export const CASILLAS_DE_DINERO: readonly string[] = [
  'payments:refund',
  'payments:refund-to-cash',
  'orders:comp',
  'orders:void',
  'tpv-orders:void',
  'tpv-orders:discount',
  'discounts:apply',
  'area-tickets:confirm-external',
  'cash-out:withdraw',
  'cash-out:manage',
  'cash-drawer:pay-out',
  'cash-drawer:view-expected',
  'commissions:payout',
  'commissions:approve',
  'customers:settle-balance',
  'staffpay:manage',
  'staffpay:close',
  'payments:reconcile-uncharged',
  'payments:resolve-no-instrument',
  'payment:create-manual',
  'tables:pay-any',
  'orders:cancel',
  'orders:merge',
  'cash-machine:resolve',
  'referral:void-manual',
  'referral:fulfill-courtesy',
  'accounting:reconcile',
  'settlements:simulate',
  'creditPacks:delete',
  'giftCards:manage',
  'loyalty:adjust',
  'payments:routing-manage',
  'billing:subscriptions:manage',
  'billing:payment-methods:manage',
  'billing:tokens:purchase',
  'tender-types:manage',
  'service-charges:manage',
]

export type NivelDeLaLista =
  { nivel: NivelDePermisos } | { nivel: 'personalizado'; cercano: NivelDePermisos; sobran: number; faltan: number }

/**
 * ¿Qué nivel es lo marcado? Se comparan SÓLO las casillas del catálogo (y, si se pasa `visibles`, sólo las visibles): lo que
 * no tiene casilla o está oculto por módulo no cambia el nivel. Mismo cálculo para la lista de puestos y para el editor.
 */
export function nivelDeLaLista(marcadas: Iterable<string>, visibles?: ReadonlySet<string>): NivelDeLaLista {
  const catalogo = new Set(Object.keys(CLASIFICACION))
  const m = new Set([...marcadas].filter(p => catalogo.has(p) && (!visibles || visibles.has(p))))
  let mejor: NivelDeLaLista | null = null
  let distancia = Infinity
  for (const nivel of NIVELES) {
    const lista = casillasDelNivel(nivel).filter(p => !visibles || visibles.has(p))
    const l = new Set(lista)
    const sobran = [...m].filter(p => !l.has(p)).length
    const faltan = lista.filter(p => !m.has(p)).length
    if (sobran === 0 && faltan === 0) return { nivel }
    if (sobran + faltan < distancia) {
      distancia = sobran + faltan
      mejor = { nivel: 'personalizado', cercano: nivel, sobran, faltan }
    }
  }
  return mejor!
}

const MIOS = new Map<string, Set<string>>()
/**
 * ¿Puede quien edita conceder `permiso`? Igual que el guardado de lista exacta del SERVIDOR: sólo frena lo SENSIBLE (todo el acceso
 * y lo de sistema), que mide contra lo de fábrica de SU puesto. Ninguna casilla del catálogo es sensible: cualquier otra se concede,
 * porque a mano el SERVIDOR también la acepta (r3 #4: «Permitir pagar después»).
 */
export function puedeConceder(puestoDeQuienEdita: string, permiso: string): boolean {
  if (permiso !== '*:*' && !permiso.startsWith('system:')) return true
  let mios = MIOS.get(puestoDeQuienEdita)
  if (!mios) {
    mios = resolvePermissions([...((DEFAULT_PERMISSIONS as Record<string, readonly string[]>)[puestoDeQuienEdita] ?? [])])
    MIOS.set(puestoDeQuienEdita, mios)
  }
  return mios.has('*:*') || mios.has(permiso)
}

export interface OpcionesDeNivel {
  /** Casillas del catálogo en categorías VISIBLES para quien edita (las ocultas por módulo no se tocan). */
  visibles: ReadonlySet<string>
  dependencias: Dependencias
  /** Puesto de quien edita, para no marcar lo que no puede conceder. */
  puestoDeQuienEdita: string
  /** Lo que ya tiene el puesto (también lo que no tiene casilla): lo oculto se conserva tal cual. */
  actuales: readonly string[]
}

export interface ResultadoDeNivel {
  /** La lista completa que queda marcada. */
  marcadas: string[]
  /** Casillas del nivel que NO se marcaron (quien edita no puede conceder ellas o lo que necesitan, o lo que necesitan no es visible). */
  omitidas: string[]
  /** Casillas que el nivel apagaría pero se quedan prendidas porque algo que no se ve (o que sigue prendido) depende de ellas. */
  noQuitadas: string[]
  /** Lo que cambió ESTE toque, contra el borrador de antes (`cambiosDelRol`). */
  cambios: CambiosDeCasillas
  /** Alias de `cambios.marcar` y `cambios.desmarcar`. */
  suben: string[]
  bajan: string[]
}

/**
 * Aplica un nivel (rumbo C, founder 5-dic): el nivel SÓLO marca las casillas que el dueño ve en pantalla. Lo oculto y lo que no
 * tiene casilla (p. ej. `venues:manage`) se queda exactamente como estaba; nunca se arrastra algo de ahí. Una casilla del nivel
 * que necesita algo oculto (y no marcado), o que quien edita no puede conceder, se omite; una casilla que habría que apagar
 * pero de la que depende algo no visible (o algo que sigue prendido) se queda prendida. Todo se dice en el resultado.
 */
export function aplicarNivel(nivel: NivelDePermisos, o: OpcionesDeNivel): ResultadoDeNivel {
  const actuales = new Set(o.actuales)
  const omitidas = new Set<string>()
  const noQuitadas = new Set<string>()
  const deseadas = new Set(casillasDelNivel(nivel).filter(x => o.visibles.has(x)))
  const necesita = (p: string) => loQueNecesita(p, o.dependencias)
  let cambio = true
  while (cambio) {
    cambio = false
    // Encender: todo lo nuevo que hace falta tiene que ser visible y concedible; si no, la casilla se omite.
    for (const p of [...deseadas]) {
      if (actuales.has(p)) continue
      const faltan = [p, ...necesita(p).filter(d => !actuales.has(d))]
      const sePuede = faltan.every(x => o.visibles.has(x) && puedeConceder(o.puestoDeQuienEdita, x))
      if (!sePuede) {
        deseadas.delete(p)
        omitidas.add(p)
        cambio = true
        continue
      }
      for (const d of faltan)
        if (!deseadas.has(d)) {
          deseadas.add(d)
          cambio = true
        }
    }
    // Apagar: una casilla visible prendida que el nivel no quiere se queda si algo prendido que NO se apaga depende de ella.
    const quedan = new Set([...deseadas, ...[...actuales].filter(x => !o.visibles.has(x))])
    for (const q of [...actuales].filter(x => o.visibles.has(x) && !deseadas.has(x))) {
      const dependientesQueQuedan = losQueLoNecesitan([q], quedan, o.dependencias)
      if (dependientesQueQuedan.length > 0) {
        deseadas.add(q)
        noQuitadas.add(q)
        quedan.add(q)
        cambio = true
      }
    }
    // Lo que se queda prendido arrastra su cadena: nada de lo que necesita se apaga.
    for (const x of [...deseadas, ...[...actuales].filter(y => !o.visibles.has(y))]) {
      for (const d of necesita(x)) {
        if (actuales.has(d) && o.visibles.has(d) && !deseadas.has(d)) {
          deseadas.add(d)
          noQuitadas.add(d)
          cambio = true
        }
      }
    }
  }
  const marcadas = [...new Set([...[...actuales].filter(p => !o.visibles.has(p)), ...deseadas])]
  const cambios = cambiosDelRol(o.actuales, marcadas, o.dependencias)
  return { marcadas, omitidas: [...omitidas], noQuitadas: [...noQuitadas], cambios, suben: cambios.marcar, bajan: cambios.desmarcar }
}

/** Las casillas visibles de una lista de categorías (clave de `PERMISSION_CATEGORIES`). */
export function casillasDeCategorias(claves: readonly string[]): Set<string> {
  const s = new Set<string>()
  for (const k of claves) for (const p of PERMISSION_CATEGORIES[k as keyof typeof PERMISSION_CATEGORIES]?.permissions ?? []) s.add(p)
  return s
}

/** «Se parece a Ampliado: le sobra 1 casilla.» En singular o plural, y sin la parte que está en cero (hz:30cef9bc:D4). */
export function textoDelCercano(t: TFunction, n: { cercano: string; sobran: number; faltan: number }): string {
  const nivel = t(`rolePermissions.niveles.${n.cercano}.nombre`)
  const sobran = t('rolePermissions.niveles.sobran', { count: n.sobran })
  const faltan = t('rolePermissions.niveles.faltan', { count: n.faltan })
  if (n.sobran > 0 && n.faltan > 0) return t('rolePermissions.niveles.cercanoAmbos', { nivel, sobran, faltan })
  return t('rolePermissions.niveles.cercano', { nivel, diferencia: n.sobran > 0 ? sobran : faltan })
}
