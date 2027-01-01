/**
 * Shared venue routes used by both /venues/:slug and /wl/venues/:slug
 *
 * This file eliminates route duplication between the two route families.
 * Any changes to venue-level routes should be made here, NOT in router.tsx.
 *
 * Usage:
 *   { path: '/venues/:slug', element: <Dashboard />, children: createVenueRoutes() }
 *   { path: '/wl/venues/:slug', element: <Dashboard />, children: createVenueRoutes() }
 */

import { Navigate } from 'react-router-dom'
import type { RouteObject } from 'react-router-dom'
import { KYCSetupRequired } from '@/pages/KYCSetupRequired'

import { AdminAccessLevel, AdminProtectedRoute } from './AdminProtectedRoute'
import { AjustesDeReservasRoute } from './AjustesDeReservasRoute'
import { PrimeraPestanaDeFacturacion } from '@/pages/Settings/Billing/pestanasDeFacturacion'
import { EsteLocalProtectedRoute } from './EsteLocalProtectedRoute'
import { KYCProtectedRoute } from './KYCProtectedRoute'
import { PermissionProtectedRoute } from './PermissionProtectedRoute'
import { NotWhiteLabelRoute } from './NotWhiteLabelRoute'
import LegacyRedirect from './LegacyRedirect'
import SettingsIndexRedirect from './SettingsIndexRedirect'

import {
  AvailableBalance,
  Exchanges,
  BasicInfo,
  BillingHistory,
  BillingLayout,
  BillingPaymentMethods,
  BillingSubscriptions,
  BillingTokens,
  Bundles,
  Categories,
  CategoryId,
  CommissionConfigDetailPage,
  CommissionsPage,
  StaffPayPage,
  ContactImages,
  CouponForm,
  Coupons,
  CreditPacks,
  CreateCategory,
  CreateMenu,
  CreateModifierGroup,
  CustomerDetail,
  Campaigns,
  CustomerGroups,
  Customers,
  DiscountDetail,
  DiscountForm,
  Discounts,
  Upsell,
  GoogleIntegration,
  Home,
  HomeDashboardCharts,
  InventoryLayout,
  InventorySummary,
  InventoryHistory,
  InventoryWastePage,
  LoyaltySettings,
  WalletCardDesigner,
  LoyaltyPromotions,
  ReferralsSettings,
  GiftCardsPage,
  GiftCardSettings,
  MenuId,
  MenuMakerLayout,
  MenuOverview,
  Menus,
  ModifierGroups,
  ProductOptions,
  ModifierInventory,
  ModifierAnalytics,
  NotificationPreferences,
  NotificationPreferences1,
  NotificationPreferences2,
  NotificationPreferences3,
  NotificationPreferences4,
  NotificationPreferences5,
  Notifications,
  ExportRunPage,
  Orders,
  PayLaterAging,
  PaymentActivation,
  PaymentLinkBranding,
  PaymentLinks,
  Ecommerce,
  PaymentLinkSettings,
  PassIntegrations,
  ShopifyIntegration,
  ReservationBranding,
  Payments,
  ProductId,
  Products,
  ProductStock,
  RawMaterials,
  Services,
  Recipes,
  Profitability,
  ProfileSettings,
  SecuritySettings,
  PreferenceSettings,
  SettingsLayout,
  ReservationsPage,
  ReservationDetail,
  ReservationCalendar,
  PassVisits,
  ReservationWaitlist,
  ReservationSettingsPage,
  OnlineBookingPage,
  Reviews,
  CfdiList,
  CfdiConfiguracion,
  DeliveryPage,
  OnlineOrderingPage,
  RolePermissions,
  PrintStations,
  FloorPlanSettings,
  ReceiptLayout,
  VenueServiceCourses,
  TenderTypes,
  ServiceCharges,
  WorkOrderSettings,
  WorkOrderDetailPage,
  WorkOrdersPage,
  AreaTickets,
  ExternalSettlements,
  SalesByItem,
  SalesByCategory,
  PaymentMethods,
  Refunds,
  PromotionSales,
  AppliedDiscounts,
  KitchenHistory,
  ClassAttendance,
  SalesSummary,
  IncomeStatement,
  BankReconciliation,
  BusinessSummary,
  BankAndCash,
  BancosResumen,
  BancosMovimientos,
  BancosTransferencias,
  BancosBeneficiarios,
  BancosReportes,
  BancosSpei,
  BancosDispersiones,
  ChartOfAccounts,
  AccountMapping,
  Journal,
  TrialBalance,
  AccountingReports,
  CashBasisVat,
  Expenses,
  Isr,
  FixedAssets,
  Nomina,
  FiscalReadiness,
  AccountsPayable,
  ShiftId,
  Shifts,
  CashMachineDoubts,
  SuppliersPage,
  PurchaseOrdersPage,
  PurchaseOrderDetailPage,
  StockCountsPage,
  StockCountDetailPage,
  InventoryTransfersPage,
  InventoryTransferDetailPage,
  InterVenueTransfersPage,
  InterVenueTransferDetailPage,
  AutoReorderSettings,
  MerchantRoutingRules,
  TeamId,
  Teams,
  PuestosPage,
  Attendance,
  TerminalOrderDetail,
  Tpv,
  TpvId,
  VenueDocuments,
  VenueFiscalProfile,
  VenuePrivacyNotice,
  VenueActivityLog,
  VenueEditLayout,
  VenueIntegrations,
  Disputes,
  Subscriptions,
  VirtualTerminal,
} from './lazyComponents'

/**
 * Creates the shared route children for venue-level dashboards.
 * These routes are used in both /venues/:slug/* and /wl/venues/:slug/* paths.
 */
export function createVenueRoutes(): RouteObject[] {
  return [
    // KYC setup page (used by KYCProtectedRoute redirects)
    { path: 'kyc-required', element: <KYCSetupRequired /> },

    // Home Dashboard (requires home:read permission)
    {
      element: <PermissionProtectedRoute permission="home:read" />,
      children: [
        { index: true, element: <Home /> },
        { path: 'home', element: <Home /> },
      ],
    },

    // Legacy: account page moved into the Settings Hub
    { path: 'account', element: <LegacyRedirect to="settings/profile" /> },

    // Menu Management (requires menu:read permission)
    {
      path: 'menumaker',
      element: <PermissionProtectedRoute permission="menu:read" />,
      children: [
        {
          element: <MenuMakerLayout />,
          children: [
            { index: true, element: <MenuOverview /> },
            { path: 'overview', element: <MenuOverview /> },
            { path: 'menus', element: <Menus /> },
            { path: 'menus/:menuId', element: <MenuId /> },
            { path: 'menus/create', element: <CreateMenu /> },
            { path: 'categories', element: <Categories /> },
            { path: 'categories/:categoryId', element: <CategoryId /> },
            { path: 'categories/create', element: <CreateCategory /> },
            { path: 'products', element: <Products /> },
            { path: 'products/:productId', element: <ProductId /> },
            { path: 'products/create', element: <Navigate to="../products" replace /> },
            { path: 'services', element: <Services /> },
            { path: 'modifier-groups', element: <ModifierGroups /> },
            { path: 'modifier-groups/create', element: <CreateModifierGroup /> },
            { path: 'product-options', element: <ProductOptions /> },
            { path: 'credit-packs', element: <CreditPacks /> },
          ],
        },
      ],
    },

    // Turnos de caja — SIN candado de KYC (§4.4): el corte registra el efectivo del cajón, no
    // mueve dinero de un procesador. Bloquearlo dejaba a un negocio sin poder cerrar su caja por
    // un trámite bancario que no toca ese dinero.
    {
      element: <PermissionProtectedRoute permission="shifts:read" />,
      children: [
        { path: 'shifts', element: <Shifts /> },
        { path: 'shifts/:shiftId', element: <ShiftId /> },
      ],
    },

    // Máquina de efectivo · «Cobros de la máquina en duda» (fase 1a, R4-4): la PC no supo cómo terminó un cobro y un gerente lo
    // resuelve con SU sesión. El permiso es el EXACTO del servidor; sin él, la guardia explica que no tiene acceso.
    {
      path: 'cash-machine-doubts',
      element: <PermissionProtectedRoute permission="cash-machine:resolve" />,
      children: [{ index: true, element: <CashMachineDoubts /> }],
    },

    // Payments (requires payments:read permission + KYC verification)
    // Both /payments and /payments/:paymentId render the same <Payments /> component.
    // When :paymentId is present the component opens an inline drawer over its list
    // (Square-style). The full-page <PaymentId /> is kept @deprecated.
    {
      element: <PermissionProtectedRoute permission="payments:read" />,
      children: [
        // LECTURA de transacciones — libre (§4.4, D6). Sin KYC no existe cuenta procesadora (la
        // crea la aprobación del KYC), así que aquí no hay cobros con tarjeta que reembolsar; un
        // reembolso en efectivo no usa procesador.
        { path: 'payments', element: <Payments /> },
        { path: 'payments/exchanges', element: <Exchanges /> },
        { path: 'payments/:paymentId', element: <Payments /> },
        // 🔴 Reglas de cuentas de cobro: DECIDEN a qué cuenta procesadora va el dinero, así que
        // conservan el candado. Self-gates además con <FeatureGate feature="MERCHANT_ROUTING_RULES"> (PREMIUM).
        {
          element: <KYCProtectedRoute />,
          children: [{ path: 'payments/routing-rules', element: <MerchantRoutingRules /> }],
        },
      ],
    },

    // Orders (requires orders:read permission + KYC verification)
    // Both /orders and /orders/:orderId render the same <Orders /> component.
    // When :orderId is present the component opens an inline drawer over its list
    // (Square-style OrderDrawerContent).
    {
      element: <PermissionProtectedRoute permission="orders:read" />,
      children: [
        // Operación diaria — sin candado de KYC (§4.4).
        { path: 'orders', element: <Orders /> },
        { path: 'orders/:orderId', element: <Orders /> },
      ],
    },

    // Pedidos en línea — la Bandeja no tiene candado de plan; el <FeatureGate> va DENTRO de la página (pestañas de configurar).
    {
      path: 'online-ordering',
      element: <PermissionProtectedRoute permission="orders:read" />,
      children: [{ index: true, element: <OnlineOrderingPage /> }],
    },

    // (removed 2026-08-17) La ruta 'analytics' servía `/api/v1/analytics/overview`, que era un MOCK
    // con `Math.random()`: ARR/MRR/NPS/churn inventados —métricas de SaaS, ni siquiera de un venue—
    // que cambiaban en cada recarga y cualquier MANAGER/OWNER/VIEWER podía abrir como si fueran suyos.
    // No estaba enlazada en ningún lado. Los reportes REALES viven en /reports y /command-center.

    // Reports
    // Reportes — solo LECTURA, sin candado de KYC (§4.4).
    {
      path: 'reports/pay-later-aging',
      element: <PermissionProtectedRoute permission="tpv-reports:pay-later-aging" />,
      children: [{ index: true, element: <PayLaterAging /> }],
    },
    {
      path: 'reports/sales-summary',
      children: [{ index: true, element: <SalesSummary /> }],
    },
    {
      path: 'reports/sales-by-item',
      children: [{ index: true, element: <SalesByItem /> }],
    },
    {
      path: 'reports/sales-by-category',
      children: [{ index: true, element: <SalesByCategory /> }],
    },
    {
      path: 'reports/payment-methods',
      children: [{ index: true, element: <PaymentMethods /> }],
    },
    {
      path: 'reports/refunds',
      children: [{ index: true, element: <Refunds /> }],
    },
    // Promociones: el COMBO como renglón. Complemento de reports/sales-by-item,
    // que muestra los componentes marcados "dentro de «Combo X»".
    {
      path: 'reports/promotions',
      children: [{ index: true, element: <PromotionSales /> }],
    },
    // Descuentos dados en el periodo, agrupados por motivo (encargo f998c8). Todos los planes; permiso reports:read como los demás.
    {
      path: 'reports/discounts',
      children: [{ index: true, element: <AppliedDiscounts /> }],
    },
    // Historial de cocina (hz:nube0000:na45839e). El FeatureGate KITCHEN_DISPLAY vive dentro de la página; can('reports:read') ya llega
    // filtrado por marca blanca desde el SERVIDOR, así que este candado también cubre la entrada por la dirección.
    {
      path: 'reports/kitchen-history',
      element: <PermissionProtectedRoute permission="reports:read" />,
      children: [{ index: true, element: <KitchenHistory /> }],
    },
    // Asistencia a clases (hz:99e19f75:D4). El FeatureGate RESERVATIONS vive dentro de la página.
    {
      path: 'reports/class-attendance',
      element: <PermissionProtectedRoute permission="reports:read" />,
      children: [{ index: true, element: <ClassAttendance /> }],
    },
    // Bancos — hub de banca en vivo (PRO, teaser visible). Permiso financialConnections:manage;
    // el FeatureGate PRO vive dentro de cada página. Distinto de contabilidad/bancos (conciliación).
    {
      path: 'bancos',
      element: <PermissionProtectedRoute permission="financialConnections:manage" />,
      children: [{ index: true, element: <BancosResumen /> }],
    },
    {
      path: 'bancos/movimientos',
      element: <PermissionProtectedRoute permission="financialConnections:manage" />,
      children: [{ index: true, element: <BancosMovimientos /> }],
    },
    {
      path: 'bancos/transferencias',
      element: <PermissionProtectedRoute permission="financialConnections:manage" />,
      children: [{ index: true, element: <BancosTransferencias /> }],
    },
    {
      path: 'bancos/beneficiarios',
      element: <PermissionProtectedRoute permission="financialConnections:manage" />,
      children: [{ index: true, element: <BancosBeneficiarios /> }],
    },
    {
      path: 'bancos/reportes',
      element: <PermissionProtectedRoute permission="financialConnections:manage" />,
      children: [{ index: true, element: <BancosReportes /> }],
    },
    {
      // SPEI externo: LIVE — envío real a cualquier banco (backend con idempotencia + auditoría).
      path: 'bancos/spei',
      element: <PermissionProtectedRoute permission="financialConnections:manage" />,
      children: [{ index: true, element: <BancosSpei /> }],
    },
    {
      // Dispersiones: ruta viva (por si alguien llega por URL directa), pero el sidebar la
      // mantiene comingSoon — la página deja el submit deshabilitado (sin backend de lote aún).
      path: 'bancos/dispersiones',
      element: <PermissionProtectedRoute permission="financialConnections:manage" />,
      children: [{ index: true, element: <BancosDispersiones /> }],
    },
    {
      // Contabilidad → ¿Cuánto gané? (Capa A, gerencial). Incluido, gateado por accounting:read.
      path: 'contabilidad/ingresos',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <IncomeStatement /> }],
    },
    {
      // Contabilidad → Conciliación con IA (Bancos). Gateado por permiso + FeatureGate PRO en la página.
      path: 'contabilidad/conciliacion',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <BankReconciliation /> }],
    },
    {
      // Contabilidad → Resumen del negocio (Capa A, portada). Incluido, gateado por accounting:read.
      path: 'contabilidad/resumen',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <BusinessSummary /> }],
    },
    {
      // Contabilidad → Bancos y cajas (Capa A, cuentas de dinero). Incluido, gateado por accounting:read.
      path: 'contabilidad/bancos',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <BankAndCash /> }],
    },
    {
      // Contabilidad → Buzón de CFDIs / Gastos (Capa B fiscal). Permiso accounting:read +
      // FeatureGate CFDI (PREMIUM) en la página. CFDIs recibidos → IVA acreditable + DIOT.
      path: 'contabilidad/buzon',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <Expenses /> }],
    },
    {
      // Contabilidad → Preparación fiscal (onboarding, Capa B). Permiso accounting:read +
      // FeatureGate CFDI (PREMIUM) en la página. Checklist read-only de qué falta para operar.
      path: 'contabilidad/preparacion',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <FiscalReadiness /> }],
    },
    {
      // Contabilidad → ISR · Pago provisional (Capa B fiscal). Permiso accounting:read +
      // FeatureGate CFDI (PREMIUM) en la página. Estimación RESICO / régimen general.
      path: 'contabilidad/isr',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <Isr /> }],
    },
    {
      // Contabilidad → Activos fijos · depreciación (Capa B fiscal). Permiso accounting:read +
      // FeatureGate CFDI (PREMIUM) en la página. Deducción de inversiones (LISR 34-35), opt-in.
      path: 'contabilidad/activos-fijos',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <FixedAssets /> }],
    },
    {
      // Contabilidad → Nómina (Capa B fiscal). Permiso accounting:read + FeatureGate CFDI (PREMIUM)
      // en la página. Empleados + corrida de nómina (ISR/IMSS) + póliza.
      path: 'contabilidad/nomina',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <Nomina /> }],
    },
    {
      // Contabilidad → Catálogo de cuentas (Capa B fiscal). Permiso accounting:read + FeatureGate
      // CFDI (PREMIUM, bundle con facturación) en la página.
      path: 'contabilidad/catalogo',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <ChartOfAccounts /> }],
    },
    {
      // Contabilidad → Configuración contable (AccountMapping, Capa B). Permiso accounting:read +
      // FeatureGate CFDI (PREMIUM) en la página.
      path: 'contabilidad/configuracion',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <AccountMapping /> }],
    },
    {
      // Contabilidad → Libro diario · Pólizas (motor de doble partida, Capa B). Permiso
      // accounting:read + FeatureGate CFDI (PREMIUM) en la página.
      path: 'contabilidad/libro-diario',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <Journal /> }],
    },
    {
      // Contabilidad → Balanza de comprobación (read-model sobre pólizas, Capa B). Permiso
      // accounting:read + FeatureGate CFDI (PREMIUM) en la página.
      path: 'contabilidad/balanza',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <TrialBalance /> }],
    },
    {
      // Contabilidad → Reportes contables (Estado de resultados + Balance general, Capa B).
      // Permiso accounting:read + FeatureGate CFDI (PREMIUM) en la página.
      path: 'contabilidad/reportes',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <AccountingReports /> }],
    },
    {
      // Contabilidad → IVA en flujo de efectivo · DIOT (read-model honesto sobre lo cobrado, Capa B).
      // Permiso accounting:read + FeatureGate CFDI (PREMIUM) en la página.
      path: 'contabilidad/impuestos',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <CashBasisVat /> }],
    },
    {
      // Contabilidad → Cuentas por pagar (antigüedad de saldos a proveedores, Capa B). Permiso
      // accounting:read + FeatureGate CFDI (PREMIUM) en la página. Read-only sobre el Buzón.
      path: 'contabilidad/cuentas-por-pagar',
      element: <PermissionProtectedRoute permission="accounting:read" />,
      children: [{ index: true, element: <AccountsPayable /> }],
    },
    // LEGACY (founder, 2-dic-2026): «Gráficas (Home)» ya no tiene entrada en el menú; la ruta se conserva.
    {
      path: 'reports/home-charts',
      element: <PermissionProtectedRoute permission="analytics:read" />,
      children: [{ index: true, element: <HomeDashboardCharts /> }],
    },

    // Available Balance (requires settlements:read permission + KYC verification)
    {
      element: <PermissionProtectedRoute permission="settlements:read" />,
      children: [
        {
          element: <KYCProtectedRoute />,
          children: [{ path: 'available-balance', element: <AvailableBalance /> }],
        },
      ],
    },

    // Legacy: venue edit moved into the Settings Hub (settings/local + settings/integrations)
    {
      path: 'edit',
      children: [
        { index: true, element: <LegacyRedirect to="settings/local/basic-info" /> },
        { path: 'basic-info', element: <LegacyRedirect to="settings/local/basic-info" /> },
        { path: 'general', element: <LegacyRedirect to="settings/local/basic-info" /> },
        { path: 'contact-images', element: <LegacyRedirect to="settings/local/contact-images" /> },
        { path: 'documents', element: <LegacyRedirect to="settings/local/documents" /> },
        { path: 'chat', element: <LegacyRedirect to="settings/integrations" /> },
        { path: 'integrations', element: <LegacyRedirect to="settings/integrations" /> },
        { path: 'integrations/google', element: <LegacyRedirect to="settings/integrations/google" /> },
      ],
    },

    // Aparatos — listado y detalle son LECTURA y quedan libres (§4.4). La COMPRA de terminal
    // vive DENTRO de la pantalla: se paga desde el día 1 y se envía al aprobar los documentos (founder,
    // 23-dic-2026; cambia su D5). El freno del envío está en el SERVIDOR.
    {
      element: <PermissionProtectedRoute permission="tpv:read" />,
      children: [
        {
          children: [
            { path: 'devices', element: <Tpv /> },
            // Order detail comes BEFORE :tpvId so it matches first
            // (otherwise `devices/orders/:id` would be captured by `devices/:tpvId`).
            { path: 'devices/orders/:id', element: <TerminalOrderDetail /> },
            // La ruta de arriba del pedido enlaza aquí; sin ella caía en `devices/:tpvId` con «orders».
            { path: 'devices/orders', element: <LegacyRedirect to="devices?tab=orders" /> },
            { path: 'devices/:tpvId', element: <TpvId /> },

            // Legacy aliases preserve bookmarks while canonical navigation moves to /devices.
            { path: 'tpv', element: <LegacyRedirect to="devices" preserveSearchAndHash /> },
            {
              path: 'tpv/orders/:id',
              element: (
                <LegacyRedirect to={({ fullBasePath, params }) => `${fullBasePath}/devices/orders/${params.id}`} preserveSearchAndHash />
              ),
            },
            {
              path: 'tpv/:tpvId',
              element: (
                <LegacyRedirect to={({ fullBasePath, params }) => `${fullBasePath}/devices/${params.tpvId}`} preserveSearchAndHash />
              ),
            },
          ],
        },
      ],
    },

    // «Activar cobros» — lo que el alta corta dejó de pedir (§4.2). ADMIN+, como el resto de la
    // configuración del local. NO va tras `KYCProtectedRoute`: es justamente la pantalla que
    // existe para SALIR de ese estado, y meterla detrás del candado sería un callejón.
    {
      path: 'activar-cobros',
      element: <AdminProtectedRoute requiredRole={AdminAccessLevel.ADMIN} />,
      children: [{ index: true, element: <PaymentActivation /> }],
    },

    // Reviews (requires reviews:read permission)
    {
      element: <PermissionProtectedRoute permission="reviews:read" />,
      children: [{ path: 'reviews', element: <Reviews /> }],
    },

    // Team Management (requires teams:read permission)
    {
      path: 'team',
      element: <PermissionProtectedRoute permission="teams:read" />,
      children: [
        { index: true, element: <Teams /> },
        { path: ':memberId', element: <TeamId /> },
      ],
    },

    // Asistencia — revisar checadas. Marcar entrada/salida NO vive aqui: eso pasa en la
    // terminal y en la app. 🔴 Bloqueada en white-label: PlayTelecom tiene su propia pantalla
    // de asistencia y el sidebar ya la oculta, pero `createVenueRoutes()` se monta entero bajo
    // /wl/venues/:slug, así que sin este guard era alcanzable por URL (auditoría Codex, P1).
    {
      element: <NotWhiteLabelRoute />,
      children: [
        {
          element: <PermissionProtectedRoute permission="attendance:read" />,
          children: [{ path: 'asistencia', element: <Attendance /> }],
        },
        // RH · Puestos (fase 1a, gratis: sin candado de plan). Misma regla: en white-label no existe (el sidebar tampoco lo muestra).
        // `rh` solo (el enlace «RH» de la miga de pan) no es una página: manda a Puestos.
        {
          element: <PermissionProtectedRoute permission="teams:read" />,
          children: [
            { path: 'rh', element: <Navigate to="puestos" replace /> },
            { path: 'rh/puestos', element: <PuestosPage /> },
          ],
        },
      ],
    },

    // Commission Management (requires commissions:read permission)
    {
      path: 'commissions',
      element: <PermissionProtectedRoute permission="commissions:read" />,
      // Comisiones CALCULA, no paga: sin candado de KYC (§4.4).
      children: [
        { index: true, element: <CommissionsPage /> },
        { path: 'config/:configId', element: <CommissionConfigDetailPage /> },
      ],
    },

    // Pago por servicio (requires staffpay:read). Apagado se ve y se explica dentro de la página.
    {
      path: 'servicio-pago',
      element: <PermissionProtectedRoute permission="staffpay:read" />,
      children: [{ index: true, element: <StaffPayPage /> }],
    },

    // Customer Management (requires customers:read permission)
    {
      path: 'customers',
      element: <PermissionProtectedRoute permission="customers:read" />,
      children: [
        { index: true, element: <Customers /> },
        { path: 'groups', element: <CustomerGroups /> },
        { path: ':customerId', element: <CustomerDetail /> },
      ],
    },

    // Campañas de correo a clientes (PRO). 🔴 NO cuelga de `customers`: ese padre exige
    // `customers:read`, que tienen roles de piso, y aquí el permiso es `marketing:manage`
    // — el mismo que el servidor exige para listar. La pantalla además se pinta dentro de
    // <FeatureGate feature="CUSTOMER_CAMPAIGNS">, que es el candado del PLAN.
    {
      path: 'campaigns',
      element: <PermissionProtectedRoute permission="marketing:manage" />,
      children: [{ index: true, element: <Campaigns /> }],
    },

    // Reservation Management (core feature — permission-gated only)
    {
      path: 'reservations',
      element: <PermissionProtectedRoute permission="reservations:read" />,
      children: [
        { index: true, element: <ReservationsPage /> },
        { path: 'calendar', element: <ReservationCalendar /> },
        { path: 'waitlist', element: <ReservationWaitlist /> },
        // Check-ins de pases (TotalPass · Wellhub). Plan Pro: el gate vive DENTRO de la página.
        { path: 'passes', element: <PassVisits /> },
        {
          element: <AjustesDeReservasRoute />,
          children: [
            { path: 'settings', element: <ReservationSettingsPage /> },
            { path: 'online-booking', element: <OnlineBookingPage /> },
            { path: 'branding', element: <ReservationBranding /> },
          ],
        },
        { path: ':reservationId', element: <ReservationDetail /> },
      ],
    },

    // Payment Links
    {
      path: 'payment-links',
      element: <PermissionProtectedRoute permission="payment-link:read" />,
      children: [
        { index: true, element: <PaymentLinks /> },
        { path: 'settings', element: <PaymentLinkSettings /> },
        { path: 'branding', element: <PaymentLinkBranding /> },
      ],
    },

    // E-commerce (connected processors + embeddable checkout widget)
    {
      path: 'ecommerce',
      element: <PermissionProtectedRoute permission="payment-link:read" />,
      children: [{ index: true, element: <Ecommerce /> }],
    },

    // Disputes (Coming Soon)
    {
      path: 'disputes',
      element: <PermissionProtectedRoute permission="payments:read" />,
      children: [{ index: true, element: <Disputes /> }],
    },

    // Subscriptions (Coming Soon)
    {
      path: 'subscriptions',
      element: <PermissionProtectedRoute permission="payments:read" />,
      children: [{ index: true, element: <Subscriptions /> }],
    },

    // Virtual Terminal (Coming Soon)
    {
      path: 'virtual-terminal',
      element: <PermissionProtectedRoute permission="payments:read" />,
      children: [{ index: true, element: <VirtualTerminal /> }],
    },

    // Loyalty Settings (requires loyalty:read permission)
    // El diseñador de la credencial cuelga de aquí a propósito: hereda el mismo
    // permiso y, en el backend, el mismo candado de plan PRO que el resto de
    // `/loyalty/*` — sin declarar un segundo gate que se pueda desincronizar.
    {
      path: 'loyalty',
      element: <PermissionProtectedRoute permission="loyalty:read" />,
      children: [
        { index: true, element: <LoyaltySettings /> },
        { path: 'card', element: <WalletCardDesigner /> },
        // «Promociones de lealtad» (sello doble, puntos dobles): mismo permiso y mismo candado de plan que sus hermanas.
        { path: 'promotions', element: <LoyaltyPromotions /> },
      ],
    },

    // Referrals Program (requires referral:read permission)
    {
      path: 'referrals',
      element: <PermissionProtectedRoute permission="referral:read" />,
      children: [{ index: true, element: <ReferralsSettings /> }],
    },

    // Tarjetas de regalo (fase 1a) — TEASER VISIBLE por permiso, como Delivery: la página decide el cartel de Pro DENTRO
    // (FeatureProtectedRoute no gatea por plan, T3). 🔴 Sólo vender y prender son de Pro (R9): ver saldos, el historial,
    // las acciones del gerente y los reportes siguen aunque baje de plan.
    {
      path: 'gift-cards',
      element: <PermissionProtectedRoute permission="giftCards:read" />,
      children: [{ index: true, element: <GiftCardsPage /> }],
    },

    // Encargos: la lista con su tablero, y la ficha de uno. Mientras el SERVIDOR no los ofrezca, la página dice que no está disponible.
    {
      path: 'work-orders',
      element: <PermissionProtectedRoute permission="work-orders:read" />,
      children: [{ index: true, element: <WorkOrdersPage /> }],
    },
    {
      path: 'work-orders/:workOrderId',
      element: <PermissionProtectedRoute permission="work-orders:read" />,
      children: [{ index: true, element: <WorkOrderDetailPage /> }],
    },

    // Facturación (CFDI) — VISIBLE TEASER, no FeatureProtectedRoute wrapper.
    // The pages always render so the feature stays discoverable; when the venue
    // lacks the CFDI VenueFeature the page shows an upsell teaser (FeatureTeaser)
    // instead of redirecting away. Still gated by granular permissions:
    // cfdi:view to read the list, cfdi:configure to manage emisores / CSD /
    // merchant config.
    {
      path: 'cfdi',
      element: <PermissionProtectedRoute permission="cfdi:view" />,
      children: [{ index: true, element: <CfdiList /> }],
    },
    {
      path: 'cfdi/configuracion',
      element: <PermissionProtectedRoute permission="cfdi:configure" />,
      children: [{ index: true, element: <CfdiConfiguracion /> }],
    },

    // Delivery — VISIBLE TEASER (Premium feature DELIVERY_CHANNELS, plan-catalog.ts), same pattern
    // as CFDI above: no FeatureProtectedRoute wrapper, the page always renders so it stays
    // discoverable and the <FeatureGate> INSIDE DeliveryPage handles the paywall for venues that
    // lack the feature. Gated by the delivery-channels:read permission only.
    {
      path: 'delivery',
      element: <PermissionProtectedRoute permission="delivery-channels:read" />,
      children: [{ index: true, element: <DeliveryPage /> }],
    },

    // Legacy: activity log moved into the Settings Hub
    { path: 'activity-log', element: <LegacyRedirect to="settings/activity-log" /> },

    // La miga de pan enlaza CADA segmento, así que "Promociones" era un enlace
    // que llevaba a un 404 — en Descuentos, Cupones y Sugerencias por igual.
    // Cae en la primera página del grupo, como hace Configuración con su índice.
    { path: 'promotions', element: <LegacyRedirect to="promotions/discounts" /> },

    // Promotions - Discounts (requires discounts:read permission)
    {
      path: 'promotions/discounts',
      element: <PermissionProtectedRoute permission="discounts:read" />,
      children: [
        { index: true, element: <Discounts /> },
        { path: 'create', element: <DiscountForm /> },
        { path: ':discountId', element: <DiscountDetail /> },
      ],
    },

    // Promotions - Upsell "¿Algo más?" (requiere upsells:read; la página se auto-gatea
    // con <FeatureGate feature="UPSELL"> para que PRO lo vea y FREE reciba el upsell)
    {
      path: 'promotions/upsell',
      element: <PermissionProtectedRoute permission="upsells:read" />,
      children: [{ index: true, element: <Upsell /> }],
    },

    // Promotions - Coupons (requires coupons:read permission)
    {
      path: 'promotions/coupons',
      element: <PermissionProtectedRoute permission="coupons:read" />,
      children: [
        { index: true, element: <Coupons /> },
        { path: 'create', element: <CouponForm /> },
        { path: ':couponId', element: <CouponForm /> },
      ],
    },

    // Catálogo - Combos y paquetes. Conserva el permiso y tier existentes.
    // Ruta hermana de menumaker: no agrega menu:read al acceso discounts:read.
    // El permiso protege la ruta; el tier lo gatea <FeatureGate> DENTRO de la
    // página para que FREE vea el candado y el upsell, no un redirect.
    {
      path: 'menumaker/bundles',
      element: <PermissionProtectedRoute permission="discounts:read" />,
      children: [{ index: true, element: <Bundles /> }],
    },
    { path: 'promotions/bundles', element: <LegacyRedirect to="menumaker/bundles" preserveSearchAndHash /> },

    // Notifications
    { path: 'notifications', element: <Notifications /> },
    { path: 'exports/:runId', element: <ExportRunPage /> },
    { path: 'notifications/preferences', element: <NotificationPreferences /> },
    { path: 'notifications/preferences/1', element: <NotificationPreferences1 /> },
    { path: 'notifications/preferences/2', element: <NotificationPreferences2 /> },
    { path: 'notifications/preferences/3', element: <NotificationPreferences3 /> },
    { path: 'notifications/preferences/4', element: <NotificationPreferences4 /> },
    { path: 'notifications/preferences/5', element: <NotificationPreferences5 /> },

    // ── Settings Hub — "Tu cuenta" + "Este local" in one two-pane layout ──
    {
      path: 'settings',
      element: <SettingsLayout />,
      children: [
        { index: true, element: <SettingsIndexRedirect /> },

        // Tu cuenta (no special permission — mirrors the old /account route)
        { path: 'profile', element: <ProfileSettings /> },
        { path: 'security', element: <SecuritySettings /> },
        { path: 'preferences', element: <PreferenceSettings /> },
        { path: 'notifications', element: <NotificationPreferences /> },

        // Este local — venue information (ex /edit, minus integrations)
        {
          path: 'local',
          // hz:a3cf9914:D31: ADMIN o DUEÑO, o quien tiene «Editar datos de la sucursal» (también un GERENTE).
          element: <EsteLocalProtectedRoute />,
          children: [
            {
              element: <VenueEditLayout />,
              children: [
                { index: true, element: <Navigate to="basic-info" replace /> },
                { path: 'basic-info', element: <BasicInfo /> },
                { path: 'contact-images', element: <ContactImages /> },
                // Documentación (KYC): sigue siendo de ADMIN o DUEÑO aunque «Este local» ya lo abra un GERENTE con la casilla (D31).
                {
                  path: 'documents',
                  element: <AdminProtectedRoute requiredRole={AdminAccessLevel.ADMIN} />,
                  children: [{ index: true, element: <VenueDocuments /> }],
                },
                // El aviso de privacidad del negocio (uno solo: lo usan Clientes, campañas y Pedidos en línea). Mismo permiso con
                // el que se edita en Clientes.
                {
                  path: 'privacy',
                  // hz:a3cf9914:D31 (Codex r19 #4): la página lee el aviso con marketing:read y lo edita con marketing:manage.
                  element: <PermissionProtectedRoute permissions={['marketing:read', 'marketing:manage']} requireAll />,
                  children: [{ index: true, element: <VenuePrivacyNotice /> }],
                },
                // Datos fiscales del venue como receptor de las facturas de Avoqado — más
                // estricto que el resto de "local" (ADMIN): sólo OWNER captura estos datos.
                {
                  path: 'fiscal',
                  element: <AdminProtectedRoute requiredRole={AdminAccessLevel.OWNER} />,
                  children: [{ index: true, element: <VenueFiscalProfile /> }],
                },
              ],
            },
            // Legacy: WhatsApp chat moved into the Integrations catalog
            { path: 'chat', element: <LegacyRedirect to="settings/integrations" /> },
          ],
        },

        // Este local — integrations, promoted to its own section
        {
          path: 'integrations',
          element: <AdminProtectedRoute requiredRole={AdminAccessLevel.ADMIN} />,
          children: [
            { index: true, element: <VenueIntegrations /> },
            { path: 'google', element: <GoogleIntegration /> },
          ],
        },
        // Conector de pases (TotalPass · Wellhub) — ruta HERMANA de `integrations`, protegida por PERMISO y no por rol:
        // un MANAGER con reservations:read la ve en sólo lectura (P2-12). Plan Pro: el gate vive DENTRO de la página.
        {
          path: 'integrations/pases',
          element: <PermissionProtectedRoute permission="reservations:read" />,
          children: [{ index: true, element: <PassIntegrations /> }],
        },
        // Conector Shopify — HERMANA de `integrations` con la URL /settings/integrations/shopify, a la que ligan los avisos de
        // la campanita y el detalle del conteo (#por-revisar). Protegida por PERMISO, como la de pases: con inventory:read se ve
        // en sólo lectura; resolver pide inventory:adjust y conectar settings:manage (los exige el server). El acceso al piloto
        // lo decide la página con lo que concede el server (sin paywall: en la Fase 1 contratar un plan no da Shopify).
        {
          path: 'integrations/shopify',
          element: <PermissionProtectedRoute permission="inventory:read" />,
          children: [{ index: true, element: <ShopifyIntegration /> }],
        },

        // Este local — roles (URL unchanged: settings/role-permissions)
        {
          path: 'role-permissions',
          element: <AdminProtectedRoute requiredRole={AdminAccessLevel.ADMIN} />,
          children: [{ index: true, element: <RolePermissions /> }],
        },

        // Este local — billing (URL unchanged: settings/billing/*) — inner block moved VERBATIM from the old settings/billing route
        {
          // hz:11b514ad:D1 (founder, 21-dic): por PERMISO, sin piso de ADMIN (un GERENTE con «Ver…» la abre en sólo lectura);
          // «Tokens IA» conserva el piso porque su SERVIDOR pide el puesto. Ver pestanasDeFacturacion.tsx.
          path: 'billing',
          element: <PermissionProtectedRoute permission="billing:read" />,
          children: [
            {
              element: <BillingLayout />,
              children: [
                { index: true, element: <PrimeraPestanaDeFacturacion /> },
                {
                  path: 'subscriptions',
                  element: <PermissionProtectedRoute permission="billing:subscriptions:read" />,
                  children: [{ index: true, element: <BillingSubscriptions /> }],
                },
                {
                  path: 'history',
                  element: <PermissionProtectedRoute permission="billing:history:read" />,
                  children: [{ index: true, element: <BillingHistory /> }],
                },
                {
                  path: 'payment-methods',
                  element: <PermissionProtectedRoute permission="billing:payment-methods:read" />,
                  children: [{ index: true, element: <BillingPaymentMethods /> }],
                },
                {
                  path: 'tokens',
                  element: <AdminProtectedRoute requiredRole={AdminAccessLevel.ADMIN} />,
                  children: [
                    {
                      element: <PermissionProtectedRoute permission="billing:tokens:read" />,
                      children: [{ index: true, element: <BillingTokens /> }],
                    },
                  ],
                },
              ],
            },
          ],
        },

        // Este local — activity log (page self-gates with FeatureGate VENUE_AUDIT_LOG)
        {
          path: 'activity-log',
          element: <PermissionProtectedRoute permission="activity:read" />,
          children: [{ index: true, element: <VenueActivityLog /> }],
        },

        // Este local — impresoras y estaciones (FREE; ruteo de comandas cocina/barra)
        {
          path: 'print-stations',
          element: <PermissionProtectedRoute permission="printers:read" />,
          children: [{ index: true, element: <PrintStations /> }],
        },
        // Este local — plano de mesas (Servicio de mesas · PRO; el candado vive en la página para que
        // un negocio en Gratis vea su plano con la explicación encima)
        {
          path: 'floor-plan',
          element: <PermissionProtectedRoute permission="tables:read" />,
          children: [{ index: true, element: <FloorPlanSettings /> }],
        },
        // Este local — diseño del ticket en papel (core/GRATIS, sin FeatureGate ni interruptor:
        // el único candado es el permiso. Los tres intérpretes lo consumen desde el servidor).
        {
          path: 'service-courses',
          element: <PermissionProtectedRoute permission="settings:read" />,
          children: [{ index: true, element: <VenueServiceCourses /> }],
        },
        {
          path: 'receipt-layout',
          element: <PermissionProtectedRoute permission="receipt-layout:read" />,
          children: [{ index: true, element: <ReceiptLayout /> }],
        },
        // Este local — tipos de pago personalizados (VenueTenderType, core/FREE; el POS
        // los consumirá en la slice B — mientras tanto la pantalla lo dice con un badge)
        {
          path: 'tender-types',
          element: <PermissionProtectedRoute permission="tender-types:read" />,
          children: [{ index: true, element: <TenderTypes /> }],
        },
        // Cobros por servicio (hz:bbceb700:D9): sin el plan, la página lo explica (FeatureGate TABLE_SERVICE).
        {
          path: 'service-charges',
          element: <PermissionProtectedRoute permission="service-charges:read" />,
          children: [{ index: true, element: <ServiceCharges /> }],
        },
        // Encargos: mientras el SERVIDOR no la ofrezca, la página dice que no está disponible.
        {
          path: 'work-orders',
          element: <PermissionProtectedRoute permission="work-orders:configure" />,
          children: [{ index: true, element: <WorkOrderSettings /> }],
        },
        // Tarjetas de regalo — el switch canónico (apagado de fábrica), los términos y las reglas de venta. Por PERMISO y no
        // por rol: con giftCards:read se ve en sólo lectura; cambiar pide giftCards:manage (lo exige el server).
        {
          path: 'gift-cards',
          element: <PermissionProtectedRoute permission="giftCards:read" />,
          children: [{ index: true, element: <GiftCardSettings /> }],
        },
        {
          path: 'area-tickets',
          element: <PermissionProtectedRoute permission="area-tickets:configure" />,
          children: [{ index: true, element: <AreaTickets /> }],
        },
        // Cobros por confirmar + incidencias de la ruta externa (§caja externa fase 1,
        // Task 15) — misma permiso que la configuración de arriba: quien puede
        // encender la ruta externa puede ver su cola de trabajo. Sólo lectura.
        {
          path: 'area-tickets/external-settlements',
          element: <PermissionProtectedRoute permission="area-tickets:configure" />,
          children: [{ index: true, element: <ExternalSettlements /> }],
        },
      ],
    },

    // Inventory Management (inventory:read permission + KYC verification)
    // Granular permission only — venue admins can grant `inventory:read` to MANAGER
    // (or any other role) via the per-venue role customization editor and have it
    // actually take effect. The legacy `AdminProtectedRoute` was removed because it
    // bypassed the customization system: even after granting the permission,
    // non-ADMIN roles were redirected back to home.
    {
      path: 'inventory',
      element: <PermissionProtectedRoute permission="inventory:read" />,
      // Inventario es OPERACIÓN: sin candado de KYC (§4.4).
      children: [
        {
          children: [
            {
              element: <InventoryLayout />,
              children: [
                { index: true, element: <Navigate to="stock-overview" replace /> },
                { path: 'stock-overview', element: <InventorySummary /> },
                { path: 'raw-materials', element: <RawMaterials /> },
                { path: 'history', element: <InventoryHistory /> },
                { path: 'waste', element: <InventoryWastePage /> },
                // Stock counts — READ-ONLY audit view. Counts are created in the mobile POS apps.
                { path: 'stock-counts', element: <StockCountsPage /> },
                { path: 'stock-counts/:countId', element: <StockCountDetailPage /> },
                { path: 'counts', element: <Navigate to="../stock-counts" replace /> },
                // Inventory transfers — READ-ONLY audit view. Transfers are created in the mobile POS apps.
                { path: 'transfers', element: <InventoryTransfersPage /> },
                { path: 'transfers/:transferId', element: <InventoryTransferDetailPage /> },
                {
                  element: <PermissionProtectedRoute permission="inventory-transfers:read" />,
                  children: [
                    { path: 'inter-venue-transfers', element: <InterVenueTransfersPage /> },
                    { path: 'inter-venue-transfers/:transferId', element: <InterVenueTransferDetailPage /> },
                  ],
                },
                { path: 'purchase-orders', element: <PurchaseOrdersPage /> },
                { path: 'purchase-orders/:poId', element: <PurchaseOrderDetailPage /> },
                { path: 'vendors', element: <div>Vendors</div> }, // Placeholder
                { path: 'suppliers', element: <SuppliersPage /> },
                { path: 'restocks', element: <div>Restocks</div> }, // Placeholder
                { path: 'ingredients', element: <RawMaterials /> }, // Ingredients = Raw Materials
                { path: 'product-stock', element: <ProductStock /> },
                { path: 'recipes', element: <Recipes /> },
                { path: 'profitability', element: <Profitability /> },
                { path: 'pricing', element: <Navigate to="../recipes" replace /> },
                { path: 'modifiers', element: <ModifierInventory /> },
                { path: 'modifier-analytics', element: <ModifierAnalytics /> },
                // Auto-reorder settings — page self-gates with <FeatureGate feature="AUTO_REORDER"> (PREMIUM)
                { path: 'auto-reorder', element: <AutoReorderSettings /> },
              ],
            },
          ],
        },
      ],
    },
  ]
}
