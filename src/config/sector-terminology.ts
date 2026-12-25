/**
 * Sector-Aware Terminology Configuration
 *
 * Single source of truth for bilingual (ES/EN) UI labels per business sector.
 * Each business category has specific terminology that adapts the dashboard labels
 * to match the sector's vocabulary.
 *
 * Resolution order: VenueRoleConfig DB override > sector default > FOOD_SERVICE fallback
 */

import { getBusinessCategory, type BusinessCategory } from '@/types'

// ==========================================
// Term Keys
// ==========================================

export type TermKey =
  | 'menu'
  | 'menuPlural'
  | 'item'
  | 'itemPlural'
  | 'order'
  | 'orderPlural'
  | 'table'
  | 'tablePlural'
  | 'waiter'
  | 'waiterPlural'
  | 'cashier'
  | 'cashierPlural'
  | 'kitchen'
  | 'kitchenPlural'
  | 'host'
  | 'hostPlural'
  | 'printStation'
  | 'printStationPlural'

export type SectorTerms = Record<TermKey, string>

export type SupportedLocale = 'es' | 'en'

// ==========================================
// Bilingual Terminology Data
// ==========================================

export const SECTOR_TERMINOLOGY: Record<BusinessCategory, Record<SupportedLocale, SectorTerms>> = {
  FOOD_SERVICE: {
    es: {
      menu: 'Menú',
      menuPlural: 'Menús',
      item: 'Producto',
      itemPlural: 'Productos',
      order: 'Venta',
      orderPlural: 'Ventas',
      table: 'Mesa',
      tablePlural: 'Mesas',
      waiter: 'Mesero',
      waiterPlural: 'Meseros',
      cashier: 'Cajero',
      cashierPlural: 'Cajeros',
      kitchen: 'Cocina',
      kitchenPlural: 'Cocinas',
      host: 'Host',
      hostPlural: 'Hosts',
      printStation: 'Estación de impresión',
      printStationPlural: 'Estaciones de impresión',
    },
    en: {
      menu: 'Menu',
      menuPlural: 'Menus',
      item: 'Dish',
      itemPlural: 'Dishes',
      order: 'Order',
      orderPlural: 'Orders',
      table: 'Table',
      tablePlural: 'Tables',
      waiter: 'Waiter',
      waiterPlural: 'Waiters',
      cashier: 'Cashier',
      cashierPlural: 'Cashiers',
      kitchen: 'Kitchen',
      kitchenPlural: 'Kitchens',
      host: 'Host',
      hostPlural: 'Hosts',
      printStation: 'Print station',
      printStationPlural: 'Print stations',
    },
  },
  RETAIL: {
    es: {
      menu: 'Catálogo',
      menuPlural: 'Catálogos',
      item: 'Producto',
      itemPlural: 'Productos',
      order: 'Venta',
      orderPlural: 'Ventas',
      table: 'Caja',
      tablePlural: 'Cajas',
      waiter: 'Vendedor',
      waiterPlural: 'Vendedores',
      cashier: 'Cajero',
      cashierPlural: 'Cajeros',
      kitchen: 'Almacén',
      kitchenPlural: 'Almacenes',
      host: 'Recepcionista',
      hostPlural: 'Recepcionistas',
      printStation: 'Estación de surtido',
      printStationPlural: 'Estaciones de surtido',
    },
    en: {
      menu: 'Catalog',
      menuPlural: 'Catalogs',
      item: 'Product',
      itemPlural: 'Products',
      order: 'Sale',
      orderPlural: 'Sales',
      table: 'Register',
      tablePlural: 'Registers',
      waiter: 'Sales Associate',
      waiterPlural: 'Sales Associates',
      cashier: 'Cashier',
      cashierPlural: 'Cashiers',
      kitchen: 'Warehouse',
      kitchenPlural: 'Warehouses',
      host: 'Receptionist',
      hostPlural: 'Receptionists',
      printStation: 'Fulfillment station',
      printStationPlural: 'Fulfillment stations',
    },
  },
  SERVICES: {
    es: {
      menu: 'Productos/Servicios',
      menuPlural: 'Productos/Servicios',
      item: 'Servicio',
      itemPlural: 'Servicios',
      order: 'Cita/Orden',
      orderPlural: 'Citas/Órdenes',
      table: 'Estación',
      tablePlural: 'Estaciones',
      waiter: 'Especialista',
      waiterPlural: 'Especialistas',
      cashier: 'Recepción y caja',
      cashierPlural: 'Recepción y caja',
      kitchen: 'Área de servicio',
      kitchenPlural: 'Áreas de servicio',
      host: 'Recepcionista',
      hostPlural: 'Recepcionistas',
      printStation: 'Estación de servicio',
      printStationPlural: 'Estaciones de servicio',
    },
    en: {
      menu: 'Items/Services',
      menuPlural: 'Items/Services',
      item: 'Service',
      itemPlural: 'Services',
      order: 'Appointment/Order',
      orderPlural: 'Appointments/Orders',
      table: 'Station',
      tablePlural: 'Stations',
      waiter: 'Specialist',
      waiterPlural: 'Specialists',
      cashier: 'Front desk & checkout',
      cashierPlural: 'Front desk & checkout',
      kitchen: 'Service Area',
      kitchenPlural: 'Service Areas',
      host: 'Receptionist',
      hostPlural: 'Receptionists',
      printStation: 'Service station',
      printStationPlural: 'Service stations',
    },
  },
  HOSPITALITY: {
    es: {
      menu: 'Servicios',
      menuPlural: 'Servicios',
      item: 'Servicio',
      itemPlural: 'Servicios',
      order: 'Reservación',
      orderPlural: 'Reservaciones',
      table: 'Habitación',
      tablePlural: 'Habitaciones',
      waiter: 'Concierge',
      waiterPlural: 'Concierges',
      cashier: 'Recepción y caja',
      cashierPlural: 'Recepción y caja',
      kitchen: 'Servicio a Cuartos',
      kitchenPlural: 'Servicios a Cuartos',
      host: 'Recepcionista',
      hostPlural: 'Recepcionistas',
      printStation: 'Estación',
      printStationPlural: 'Estaciones',
    },
    en: {
      menu: 'Services',
      menuPlural: 'Services',
      item: 'Service',
      itemPlural: 'Services',
      order: 'Reservation',
      orderPlural: 'Reservations',
      table: 'Room',
      tablePlural: 'Rooms',
      waiter: 'Concierge',
      waiterPlural: 'Concierges',
      cashier: 'Front desk & checkout',
      cashierPlural: 'Front desk & checkout',
      kitchen: 'Room Service',
      kitchenPlural: 'Room Services',
      host: 'Receptionist',
      hostPlural: 'Receptionists',
      printStation: 'Station',
      printStationPlural: 'Stations',
    },
  },
  ENTERTAINMENT: {
    es: {
      menu: 'Cartelera',
      menuPlural: 'Carteleras',
      item: 'Evento',
      itemPlural: 'Eventos',
      order: 'Entrada',
      orderPlural: 'Entradas',
      table: 'Sala',
      tablePlural: 'Salas',
      waiter: 'Staff',
      waiterPlural: 'Staff',
      cashier: 'Taquillero',
      cashierPlural: 'Taquilleros',
      kitchen: 'Backstage',
      kitchenPlural: 'Backstages',
      host: 'Recepcionista',
      hostPlural: 'Recepcionistas',
      printStation: 'Estación',
      printStationPlural: 'Estaciones',
    },
    en: {
      menu: 'Events',
      menuPlural: 'Events',
      item: 'Event',
      itemPlural: 'Events',
      order: 'Ticket',
      orderPlural: 'Tickets',
      table: 'Hall',
      tablePlural: 'Halls',
      waiter: 'Staff',
      waiterPlural: 'Staff',
      cashier: 'Ticket Agent',
      cashierPlural: 'Ticket Agents',
      kitchen: 'Backstage',
      kitchenPlural: 'Backstages',
      host: 'Receptionist',
      hostPlural: 'Receptionists',
      printStation: 'Station',
      printStationPlural: 'Stations',
    },
  },
  OTHER: {
    es: {
      menu: 'Catálogo',
      menuPlural: 'Catálogos',
      item: 'Producto',
      itemPlural: 'Productos',
      order: 'Venta',
      orderPlural: 'Ventas',
      table: 'Ubicación',
      tablePlural: 'Ubicaciones',
      waiter: 'Asistente',
      waiterPlural: 'Asistentes',
      cashier: 'Cajero',
      cashierPlural: 'Cajeros',
      kitchen: 'Almacén',
      kitchenPlural: 'Almacenes',
      host: 'Recepcionista',
      hostPlural: 'Recepcionistas',
      printStation: 'Estación',
      printStationPlural: 'Estaciones',
    },
    en: {
      menu: 'Catalog',
      menuPlural: 'Catalogs',
      item: 'Item',
      itemPlural: 'Items',
      order: 'Order',
      orderPlural: 'Orders',
      table: 'Location',
      tablePlural: 'Locations',
      waiter: 'Assistant',
      waiterPlural: 'Assistants',
      cashier: 'Cashier',
      cashierPlural: 'Cashiers',
      kitchen: 'Storage',
      kitchenPlural: 'Storages',
      host: 'Receptionist',
      hostPlural: 'Receptionists',
      printStation: 'Station',
      printStationPlural: 'Stations',
    },
  },
}

/**
 * Get sector terms for a specific category and locale.
 * Falls back to FOOD_SERVICE if category is unknown, and 'es' if locale is unsupported.
 */
export function getSectorTerms(category: BusinessCategory, locale: string): SectorTerms {
  const normalizedLocale = (locale.startsWith('en') ? 'en' : 'es') as SupportedLocale
  const sectorData = SECTOR_TERMINOLOGY[category] || SECTOR_TERMINOLOGY.FOOD_SERVICE
  return sectorData[normalizedLocale] || sectorData.es
}

/**
 * Deriva la categoría de negocio a partir del tipo del venue.
 *
 * Vive aquí y no en `use-terminology.ts` porque `use-role-config.ts` también la necesita,
 * y ese hook NO puede importar de `use-terminology` (ése ya importa de él: sería un ciclo).
 * Este archivo es configuración pura, sin hooks, así que lo pueden usar los dos.
 */
export function deriveBusinessCategory(venueType: string | undefined): BusinessCategory {
  if (!venueType) return 'FOOD_SERVICE'
  // Valores heredados de VenueType que no existen en BusinessType
  if (venueType === 'HOTEL_RESTAURANT') return 'FOOD_SERVICE'
  if (venueType === 'FITNESS_STUDIO') return 'SERVICES'
  try {
    return getBusinessCategory(venueType as never)
  } catch {
    return 'OTHER'
  }
}

/**
 * Nombres de rol por defecto para un giro.
 *
 * 🔴 Los cuatro roles de PISO (quien atiende, caja, cocina, recepción) cambian de nombre según
 * el giro: en una estética el `WAITER` es una «Especialista», en una tienda un «Vendedor».
 * Los administrativos (propietario, gerente…) NO cambian: se llaman igual en todos lados.
 *
 * Es el escalón de en medio de la cadena que documenta este archivo — override del venue >
 * ESTO > FOOD_SERVICE. Antes faltaba, y todos los giros heredaban el vocabulario de
 * restaurante.
 */
export function getSectorRoleDisplayNames(category: BusinessCategory, locale: string): Record<string, string> {
  const t = getSectorTerms(category, locale)
  const en = locale.startsWith('en')
  return {
    SUPERADMIN: en ? 'Super Administrator' : 'Super Administrador',
    OWNER: en ? 'Owner' : 'Propietario',
    ADMIN: en ? 'Administrator' : 'Administrador',
    MANAGER: en ? 'Manager' : 'Gerente',
    VIEWER: en ? 'Viewer' : 'Observador',
    WAITER: t.waiter,
    CASHIER: t.cashier,
    KITCHEN: t.kitchen,
    HOST: t.host,
  }
}
