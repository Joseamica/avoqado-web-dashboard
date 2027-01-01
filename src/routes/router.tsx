// src/router.tsx

import { ComingSoon } from '@/components/ComingSoon'
import { StaffRole } from '@/types'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import { lazy } from 'react'

import {
  AcceptAdminInvitation,
  AdminDashboard,
  Aggregators,
  CostStructures,
  CatalogAuditPage,
  CatalogBindingsPage,
  CatalogImportPage,
  CatalogItemPage,
  CatalogItemsPage,
  CatalogPublicationsPage,
  CreditAssessment,
  Dashboard,
  EcommerceMerchants,
  EmailVerification,
  ForgotPassword,
  GlobalConfig,
  GoogleCalendarPicker,
  GoogleOAuthCallback,
  InviteAccept,
  KYCReview,
  Login,
  MasterTotpSetup,
  MasterCatalogLayout,
  MerchantAccounts,
  EcommerceMerchantsGlobal,
  ModuleManagement,
  MyBusinessesLayout,
  OrganizationManagement,
  OnboardingWizard,
  SignupWizard,
  SetupWizard,
  OrganizationLayout,
  OrganizationPanel,
  OrganizationSettings,
  OrganizationServiceCourses,
  OrganizationTeam,
  OrganizationTerminals,
  OrganizationActivityLog,
  OrganizationVenues,
  PartnerKeys,
  PaymentAnalytics,
  PaymentProviders,
  PlayTelecomCommandCenter,
  // PlayTelecom (Serialized Inventory Dashboard)
  PlayTelecomLayout,
  PlayTelecomManagers,
  PlayTelecomPromoters,
  PlayTelecomSales,
  PlayTelecomStock,
  PlayTelecomStores,
  PlayTelecomTpvConfig,
  PlayTelecomComisiones,
  PlayTelecomUsers,
  PlayTelecomSupervisor,
  PlayTelecomReporte,
  PlayTelecomOrgConfig,
  PlayTelecomOrgGoals,
  PlayTelecomOrgCategories,
  PlayTelecomOrgMessages,
  PlayTelecomOrgUsers,
  PlayTelecomOrgStockControl,
  PlayTelecomOrgComisiones,
  PlayTelecomManualSalesUpload,
  Privacy,
  ProfitAnalyticsDashboard,
  PublicBookingPage,
  BookingManagePage,
  ReceiptViewer,
  ResetPassword,
  ConfirmEmailChange,
  EntrarConBoleto,
  RevenueDashboard,
  SerializedSalesDemo,
  SettlementConfigurations,
  // Signup, // Legacy — replaced by SignupWizard (V2)
  StaffManagement,
  SuperadminDashboard,
  SuperadminFeatureManagement,
  SuperadminLayout,
  SuperAdminManagement,
  SuperAdminVenueEdit,
  SuperadminVenueManagement,
  SystemSettings,
  Terminals,
  Terms,
  TestingPayments,
  TpvUpdates,
  PushNotifications,
  MarketingPage,
  CampaignEditor,
  CampaignDetail,
  TemplatesPage,
  OnboardingWizardPage,
  BulkOnboardingPage,
  ServerHealth,
  SuperadminActivityLog,
  TrainingManagement,
  TrainingDetail,
  SuperadminV2Layout,
  UserManagement,
  VenueManagement,
  VenueMerchantAccounts,
  VenuePaymentConfig,
  VenuePricing,
  Venues,
  Webhooks,
  // White-Label Organization pages
  WLOrganizationLayout,
  WLVisionGlobal,
  WLSalesExecutive,
  WLSalesDetail,
  WLOrganizationActivityLog,
  WLTiendasList,
  WLManagersDashboard,
  WLLiveLocation,
  CelularesDePromotores,
} from './lazyComponents'

// Directas (hz:18da2479:D1): la pantalla de error es la salida cuando una pieza no baja, así que no puede ser otra pieza; el reporte
// de liquidación pesa 3 KB y se abre desde una liga, con la señal que haya.
import ErrorPage from '@/error-page'
import SettlementReport from '@/pages/Reports/SettlementReport'
import Root from '@/root'
import { DashboardRouteResolver } from './DashboardRouteResolver'
import { EmailVerifiedRoute } from './EmailVerifiedRoute'
import { ProtectedRoute } from './ProtectedRoute'
import { createVenueRoutes } from './venueRoutes'

import { Layout } from '@/Layout'
import { AdminAccessLevel, AdminProtectedRoute } from './AdminProtectedRoute'
import { ModuleProtectedRoute } from './ModuleProtectedRoute'
import { OwnerProtectedRoute } from './OwnerProtectedRoute'
import { SuperProtectedRoute } from './SuperProtectedRoute'
import { MasterCatalogProtectedRoute } from './MasterCatalogProtectedRoute'

const SupportWhatsappPage = lazy(() => import('@/pages/Account/SupportWhatsappPage'))

// The bootstrap and history guard load this route in an isolated public entry.
const router = createBrowserRouter(
  [
    { path: '/documentos/:id', loader: () => { window.location.reload(); return null }, element: null },
    {
      element: <Root />, // Root element wraps all routes
      // Lo que truene en una ruta sin su propia pantalla de error (entrar, registro…) sale con «Reintentar», no con el mensaje crudo de React Router.
      errorElement: <ErrorPage />,
      children: [
        { path: '/support/whatsapp', element: <SupportWhatsappPage /> },
        {
          path: '/login',
          element: <Login />,
        },
        {
          path: '/signup',
          element: <SignupWizard />,
        },
        {
          path: '/auth/forgot-password',
          element: <ForgotPassword />,
        },
        {
          path: '/auth/reset-password/:token',
          element: <ResetPassword />,
        },
        {
          // El correo de una cuenta cambia SÓLO aquí, al abrir el enlace que llegó al correo nuevo.
          path: '/auth/confirm-email-change',
          element: <ConfirmEmailChange />,
        },
        {
          // Alta con código: canjea el boleto (guardado por capturarBoletoDeAlta) por la sesión.
          path: '/auth/entrar',
          element: <EntrarConBoleto />,
        },
        {
          path: '/auth/verify-email',
          element: <EmailVerification />,
        },
        {
          element: <EmailVerifiedRoute />,
          children: [
            {
              path: '/onboarding',
              element: <OnboardingWizard />,
            },
            {
              path: '/setup',
              element: <SetupWizard />,
            },
          ],
        },
        {
          path: '/terms',
          element: <Terms />,
        },
        {
          path: '/privacy',
          element: <Privacy />,
        },
        {
          path: '/auth/google/callback',
          element: <GoogleOAuthCallback />,
        },
        {
          path: '/admin/accept-invitation',
          element: <AcceptAdminInvitation />,
        },
        {
          path: '/invite/:token',
          element: <InviteAccept />,
        },
        {
          element: <ProtectedRoute />, // Protected routes
          children: [
            // Google Calendar Sync — landing page for Google's OAuth redirect.
            // Lives at top level (NOT inside venue routes) because the dashboard
            // base URL is what we hand to Google as the redirect target; the
            // user's active venue is whatever venue context they had when they
            // hit "Connect" in Reservation Settings or Mi Cuenta.
            {
              path: '/google-calendar/picker',
              element: <GoogleCalendarPicker />,
            },
            {
              path: '/go',
              element: <DashboardRouteResolver />,
            },
            {
              path: '/go/*',
              element: <DashboardRouteResolver />,
            },
            // (removed 2026-08-17) "Executive Analytics" servía `/api/v1/analytics/overview`, un MOCK
            // con `Math.random()` (ARR/MRR/NPS/churn inventados, distintos en cada recarga). Ver la
            // nota en `venueRoutes.tsx`.
            // Add venues route before venues/:slug
            {
              path: '/venues',
              element: <AdminProtectedRoute requiredRole={AdminAccessLevel.SUPERADMIN} />,
              children: [
                {
                  index: true,
                  element: <Venues />,
                },
              ],
            },

            // Nueva sección de administración
            {
              path: '/admin',
              element: <AdminProtectedRoute requiredRole={AdminAccessLevel.SUPERADMIN} />, // Protegido para ADMIN y SUPERADMIN
              children: [
                {
                  index: true,
                  element: <AdminDashboard />,
                },
                {
                  path: 'general',
                  element: <AdminDashboard />,
                },
                {
                  path: 'users',
                  element: <UserManagement />,
                },
                {
                  path: 'venues',
                  element: <AdminProtectedRoute requiredRole={AdminAccessLevel.SUPERADMIN} />,
                  children: [
                    {
                      index: true,
                      element: <VenueManagement />,
                    },
                    {
                      path: ':slug',
                      element: <SuperAdminVenueEdit />,
                    },
                  ],
                },
                {
                  path: 'settings',
                  element: <ComingSoon feature="Admin Account Settings" />,
                },
                // Rutas solo para superadmin
                {
                  path: 'system',
                  element: <AdminProtectedRoute requiredRole={AdminAccessLevel.SUPERADMIN} />,
                  children: [
                    {
                      index: true,
                      element: <SystemSettings />,
                    },
                  ],
                },
                {
                  path: 'global',
                  element: <AdminProtectedRoute requiredRole={AdminAccessLevel.SUPERADMIN} />,
                  children: [
                    {
                      index: true,
                      element: <GlobalConfig />,
                    },
                  ],
                },
                {
                  path: 'superadmins',
                  element: <AdminProtectedRoute requiredRole={AdminAccessLevel.SUPERADMIN} />,
                  children: [
                    {
                      index: true,
                      element: <SuperAdminManagement />,
                    },
                  ],
                },
              ],
            },

            // New Superadmin System Routes
            {
              path: '/superadmin',
              element: <AdminProtectedRoute requiredRole={AdminAccessLevel.SUPERADMIN} />,
              children: [
                {
                  element: <SuperadminLayout />,
                  children: [
                    {
                      index: true,
                      element: <SuperadminDashboard />,
                    },
                    {
                      path: 'venues',
                      element: <SuperadminVenueManagement />,
                    },
                    {
                      path: 'kyc/:venueId',
                      element: <KYCReview />,
                    },
                    // Standalone AngelPay account page removed 2026-05-19;
                    // its operations now live in MerchantAccounts dialog
                    // Section 2 via `AngelPayAccountManageSheet`.
                    {
                      path: 'features',
                      element: <SuperadminFeatureManagement />,
                    },
                    {
                      path: 'analytics',
                      element: <ComingSoon feature="Analytics Dashboard" />,
                    },
                    {
                      path: 'alerts',
                      element: <ComingSoon feature="Alerts Dashboard" />,
                    },
                    {
                      path: 'revenue',
                      element: <RevenueDashboard />,
                    },
                    {
                      path: 'profit-analytics',
                      element: <ProfitAnalyticsDashboard />,
                    },
                    {
                      path: 'customers',
                      element: <ComingSoon feature="Customer Management" />,
                    },
                    {
                      path: 'growth',
                      element: <ComingSoon feature="Growth Analytics" />,
                    },
                    {
                      path: 'system',
                      element: <ComingSoon feature="System Health" />,
                    },
                    {
                      path: 'reports',
                      element: <ComingSoon feature="Reports" />,
                    },
                    {
                      path: 'support',
                      element: <ComingSoon feature="Support Dashboard" />,
                    },
                    {
                      path: 'settings',
                      element: <ComingSoon feature="Superadmin Settings" />,
                    },
                    {
                      path: 'payment-providers',
                      element: <PaymentProviders />,
                    },
                    {
                      path: 'merchant-accounts',
                      element: <MerchantAccounts />,
                    },
                    {
                      // Global cross-venue view of every ecommerce merchant +
                      // Avoqado's platform-fee config. SUPERADMIN-only via the
                      // parent AdminProtectedRoute / route guards.
                      path: 'ecommerce-merchants',
                      element: <EcommerceMerchantsGlobal />,
                    },
                    {
                      path: 'aggregators',
                      element: <Aggregators />,
                    },
                    {
                      path: 'terminals',
                      element: <Terminals />,
                    },
                    {
                      path: 'payment-analytics',
                      element: <PaymentAnalytics />,
                    },
                    {
                      path: 'cost-structures',
                      element: <CostStructures />,
                    },
                    {
                      path: 'settlement-terms',
                      element: <SettlementConfigurations />,
                    },
                    {
                      path: 'venue-pricing',
                      element: <VenuePricing />,
                    },
                    {
                      path: 'testing',
                      element: <TestingPayments />,
                    },
                    {
                      path: 'partner-keys',
                      element: <PartnerKeys />,
                    },
                    {
                      path: 'webhooks',
                      element: <Webhooks />,
                    },
                    {
                      path: 'credit-assessment',
                      element: <CreditAssessment />,
                    },
                    {
                      path: 'modules',
                      element: <ModuleManagement />,
                    },
                    {
                      path: 'organizations',
                      element: <OrganizationManagement />,
                    },
                    {
                      path: 'staff',
                      element: <StaffManagement />,
                    },
                    {
                      path: 'master-totp',
                      element: <MasterTotpSetup />,
                    },
                    {
                      path: 'tpv-updates',
                      element: <TpvUpdates />,
                    },
                    {
                      path: 'push-notifications',
                      element: <PushNotifications />,
                    },
                    {
                      path: 'marketing',
                      element: <MarketingPage />,
                    },
                    {
                      path: 'marketing/new',
                      element: <CampaignEditor />,
                    },
                    {
                      path: 'marketing/:campaignId',
                      element: <CampaignDetail />,
                    },
                    {
                      path: 'marketing/:campaignId/edit',
                      element: <CampaignEditor />,
                    },
                    {
                      path: 'marketing/templates',
                      element: <TemplatesPage />,
                    },
                    {
                      path: 'onboarding',
                      element: <OnboardingWizardPage />,
                    },
                    {
                      path: 'bulk-onboarding',
                      element: <BulkOnboardingPage />,
                    },
                    {
                      path: 'server-health',
                      element: <ServerHealth />,
                    },
                    {
                      path: 'activity-log',
                      element: <SuperadminActivityLog />,
                    },
                    {
                      path: 'trainings',
                      element: <TrainingManagement />,
                    },
                    {
                      path: 'trainings/:trainingId',
                      element: <TrainingDetail />,
                    },
                  ],
                },
              ],
            },

            // Superadmin V2 — experimental layout (same pages, new shell)
            {
              path: '/superadmin-v2',
              element: <AdminProtectedRoute requiredRole={AdminAccessLevel.SUPERADMIN} />,
              children: [
                {
                  element: <SuperadminV2Layout />,
                  children: [
                    { index: true, element: <SuperadminDashboard /> },
                    { path: 'venues', element: <SuperadminVenueManagement /> },
                    { path: 'kyc/:venueId', element: <KYCReview /> },
                    { path: 'features', element: <SuperadminFeatureManagement /> },
                    { path: 'analytics', element: <ComingSoon feature="Analytics Dashboard" /> },
                    { path: 'alerts', element: <ComingSoon feature="Alerts Dashboard" /> },
                    { path: 'revenue', element: <RevenueDashboard /> },
                    { path: 'profit-analytics', element: <ProfitAnalyticsDashboard /> },
                    { path: 'customers', element: <ComingSoon feature="Customer Management" /> },
                    { path: 'growth', element: <ComingSoon feature="Growth Analytics" /> },
                    { path: 'system', element: <ComingSoon feature="System Health" /> },
                    { path: 'reports', element: <ComingSoon feature="Reports" /> },
                    { path: 'support', element: <ComingSoon feature="Support Dashboard" /> },
                    { path: 'settings', element: <ComingSoon feature="Superadmin Settings" /> },
                    { path: 'payment-providers', element: <PaymentProviders /> },
                    { path: 'merchant-accounts', element: <MerchantAccounts /> },
                    { path: 'terminals', element: <Terminals /> },
                    { path: 'payment-analytics', element: <PaymentAnalytics /> },
                    { path: 'cost-structures', element: <CostStructures /> },
                    { path: 'settlement-terms', element: <SettlementConfigurations /> },
                    { path: 'venue-pricing', element: <VenuePricing /> },
                    { path: 'testing', element: <TestingPayments /> },
                    { path: 'webhooks', element: <Webhooks /> },
                    { path: 'credit-assessment', element: <CreditAssessment /> },
                    { path: 'modules', element: <ModuleManagement /> },
                    { path: 'organizations', element: <OrganizationManagement /> },
                    { path: 'staff', element: <StaffManagement /> },
                    { path: 'master-totp', element: <MasterTotpSetup /> },
                    { path: 'tpv-updates', element: <TpvUpdates /> },
                    { path: 'push-notifications', element: <PushNotifications /> },
                    { path: 'marketing', element: <MarketingPage /> },
                    { path: 'marketing/new', element: <CampaignEditor /> },
                    { path: 'marketing/:campaignId', element: <CampaignDetail /> },
                    { path: 'marketing/:campaignId/edit', element: <CampaignEditor /> },
                    { path: 'marketing/templates', element: <TemplatesPage /> },
                    { path: 'onboarding', element: <OnboardingWizardPage /> },
                    { path: 'server-health', element: <ServerHealth /> },
                    { path: 'activity-log', element: <SuperadminActivityLog /> },
                    { path: 'trainings', element: <TrainingManagement /> },
                    { path: 'trainings/:trainingId', element: <TrainingDetail /> },
                  ],
                },
              ],
            },

            // Catalog is deliberately a sibling of the OWNER tree: VIEWERs may
            // read it without inheriting access to organization settings/team.
            {
              path: '/organizations/:orgId/master-catalog',
              element: <MasterCatalogProtectedRoute />,
              children: [
                {
                  element: <MasterCatalogLayout />,
                  children: [
                    { index: true, element: <CatalogItemsPage /> },
                    { path: 'items', element: <CatalogItemsPage /> },
                    { path: 'items/:catalogItemId', element: <CatalogItemPage /> },
                    { path: 'imports', element: <CatalogImportPage /> },
                    { path: 'bindings', element: <CatalogBindingsPage /> },
                    { path: 'publications', element: <CatalogPublicationsPage /> },
                    { path: 'audit', element: <CatalogAuditPage /> },
                  ],
                },
                {
                  element: <MasterCatalogProtectedRoute require="mutate" />,
                  children: [{ path: 'items/new', element: <CatalogItemPage /> }],
                },
              ],
            },

            // «Todos mis negocios»: sin negocio en la dirección, así que no cabe en OwnerProtectedRoute. La pantalla decide si le toca.
            { path: '/my-businesses', element: <MyBusinessesLayout /> },

            // Organization routes (OWNER dashboard for multi-venue management)
            {
              path: '/organizations/:orgId',
              element: <OwnerProtectedRoute />,
              children: [
                {
                  element: <OrganizationLayout />,
                  children: [
                    { index: true, element: <OrganizationPanel /> },
                    { path: 'dashboard', element: <OrganizationPanel /> },
                    { path: 'venues', element: <OrganizationVenues /> },
                    { path: 'team', element: <OrganizationTeam /> },
                    { path: 'settings', element: <OrganizationSettings /> },
                    { path: 'settings/service-courses', element: <OrganizationServiceCourses /> },
                    { path: 'terminals', element: <OrganizationTerminals /> },
                    { path: 'activity-log', element: <OrganizationActivityLog /> },
                    // Era una pantalla «muy pronto»: quien la guardó en favoritos cae en el panel del negocio.
                    { path: 'analytics', element: <Navigate to=".." replace /> },
                    // Organization-level WL config pages (reuse PlayTelecom org components)
                    { path: 'org-config', element: <PlayTelecomOrgConfig /> },
                    { path: 'org-goals', element: <PlayTelecomOrgGoals /> },
                    { path: 'org-categories', element: <PlayTelecomOrgCategories /> },
                    { path: 'org-messages', element: <PlayTelecomOrgMessages /> },
                    { path: 'users', element: <PlayTelecomOrgUsers /> },
                    { path: 'stock-control', element: <PlayTelecomOrgStockControl /> },
                    { path: 'comisiones', element: <PlayTelecomOrgComisiones /> },
                    { path: 'ventas-externas', element: <PlayTelecomManualSalesUpload /> },
                    { path: 'ubicacion-tpvs', element: <WLLiveLocation /> },
                    { path: 'celulares-de-promotores', element: <CelularesDePromotores /> },
                    // PlayTelecom / Walmart back-office sale-verification approval (cross-venue)
                    { path: 'sales', element: <WLSalesExecutive /> },
                    { path: 'sales/detail', element: <WLSalesDetail /> },
                  ],
                },
              ],
            },

            {
              path: '/venues/:slug',
              element: <Dashboard />,
              errorElement: <ErrorPage />,
              children: [
                // ========== SHARED ROUTES (from createVenueRoutes) ==========
                // These routes are shared with /wl/venues/:slug
                ...createVenueRoutes(),

                // ========== VENUE-ONLY ROUTES ==========
                // Public receipts (no permission required)
                { path: 'receipts/:receiptId', element: <ReceiptViewer /> },

                // Demo: Serialized Inventory Sales (hidden route - temporary)
                { path: 'serialized-sales-demo', element: <SerializedSalesDemo /> },

                // PlayTelecom Dashboard (requires SERIALIZED_INVENTORY module)
                // Custom dashboard for venues selling serialized products (SIMs, etc.)
                {
                  path: 'playtelecom',
                  element: <ModuleProtectedRoute requiredModule="SERIALIZED_INVENTORY" />,
                  children: [
                    {
                      element: <PlayTelecomLayout />,
                      children: [
                        {
                          // Enseña toda la cadena: gerente o más, como sus hermanas (hz:172a60d9:D1)
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomCommandCenter /> }],
                        },
                        { path: 'stock', element: <PlayTelecomStock /> },
                        {
                          path: 'sales',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomSales /> }],
                        },
                        {
                          path: 'stores',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomStores /> }],
                        },
                        {
                          path: 'promoters',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomPromoters /> }],
                        },
                        {
                          path: 'comisiones',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomComisiones /> }],
                        },
                        {
                          path: 'managers',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomManagers /> }],
                        },
                        {
                          path: 'users',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomUsers /> }],
                        },
                        {
                          path: 'tpv-config',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomTpvConfig /> }],
                        },
                        {
                          path: 'supervisor',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomSupervisor /> }],
                        },
                        {
                          path: 'reporte',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <PlayTelecomReporte /> }],
                        },
                        {
                          path: 'celulares-de-promotores',
                          element: (
                            <ModuleProtectedRoute
                              requiredModule="SERIALIZED_INVENTORY"
                              allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                            />
                          ),
                          children: [{ index: true, element: <CelularesDePromotores /> }],
                        },
                      ],
                    },
                  ],
                },

                // White-Label Module-Specific Features (accessed via /venues/:slug)
                {
                  path: 'command-center',
                  element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" featureCode="COMMAND_CENTER" />,
                  children: [{ index: true, element: <PlayTelecomCommandCenter /> }],
                },
                {
                  path: 'stock',
                  element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" />,
                  children: [{ index: true, element: <PlayTelecomStock /> }],
                },
                {
                  path: 'promoters',
                  element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" featureCode="PROMOTERS_AUDIT" />,
                  children: [{ index: true, element: <PlayTelecomPromoters /> }],
                },
                {
                  // Enseña las tiendas de toda la cadena: gerente o más (hz:172a60d9:D1)
                  path: 'stores',
                  element: (
                    <ModuleProtectedRoute
                      requiredModule="WHITE_LABEL_DASHBOARD"
                      allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                    />
                  ),
                  children: [{ index: true, element: <PlayTelecomStores /> }],
                },

                // Superadmin-only routes
                {
                  element: <AdminProtectedRoute requiredRole={AdminAccessLevel.SUPERADMIN} />,
                  children: [
                    { path: 'payment-config', element: <VenuePaymentConfig /> },
                    { path: 'merchant-accounts', element: <VenueMerchantAccounts /> },
                    { path: 'ecommerce-merchants', element: <EcommerceMerchants /> },
                  ],
                },

                // Legacy superadmin route
                {
                  path: 'superadmin',
                  element: <SuperProtectedRoute allowedRoles={[StaffRole.OWNER]} />,
                  children: [
                    {
                      index: true,
                      element: <ComingSoon feature="Super Admin Dashboard (Deprecated - use /admin)" />,
                    },
                  ],
                },
              ],
            },

            // ========================================================
            // WHITE-LABEL ORGANIZATION ROUTES (/wl/organizations/:orgSlug)
            // Organization-level dashboard for multi-venue management
            // Uses orgSlug for URL-friendly routing
            // ========================================================
            {
              path: '/wl/organizations/:orgSlug',
              element: <OwnerProtectedRoute />,
              errorElement: <ErrorPage />,
              children: [
                {
                  element: <WLOrganizationLayout />,
                  children: [
                    { index: true, element: <WLVisionGlobal /> },
                    { path: 'venues', element: <WLTiendasList /> },
                    { path: 'managers', element: <WLManagersDashboard /> },
                    { path: 'live-location', element: <WLLiveLocation /> },
                    { path: 'celulares-de-promotores', element: <CelularesDePromotores /> },
                    { path: 'sales', element: <WLSalesExecutive /> },
                    { path: 'sales/detail', element: <WLSalesDetail /> },
                    { path: 'reports', element: <ComingSoon feature="Cross-Store Reports" /> },
                    { path: 'settings/service-courses', element: <OrganizationServiceCourses /> },
                    { path: 'activity-log', element: <WLOrganizationActivityLog /> },
                  ],
                },
              ],
            },

            // ========================================================
            // WHITE-LABEL VENUE ROUTES (/wl/venues/:slug)
            // Venue-level dashboard with white-label mode active
            // Uses venue slug for URL routing
            // ========================================================
            {
              path: '/wl/venues/:slug',
              element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" />,
              errorElement: <ErrorPage />,
              children: [
                {
                  element: <Dashboard />,
                  children: [
                    // ========== SHARED ROUTES (from createVenueRoutes) ==========
                    ...createVenueRoutes(),

                    // ========== WHITE-LABEL SPECIFIC ROUTES ==========
                    // Parent already requires WHITE_LABEL_DASHBOARD module
                    {
                      // Enseña toda la cadena: sin candado la abría un mesero escribiendo la dirección (hz:172a60d9:D1)
                      path: 'command-center',
                      element: (
                        <ModuleProtectedRoute
                          requiredModule="WHITE_LABEL_DASHBOARD"
                          allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                        />
                      ),
                      children: [{ index: true, element: <PlayTelecomCommandCenter /> }],
                    },
                    { path: 'stock', element: <PlayTelecomStock /> },
                    {
                      path: 'sales',
                      element: (
                        <ModuleProtectedRoute
                          requiredModule="WHITE_LABEL_DASHBOARD"
                          featureCode="SALES_REPORT"
                          allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                        />
                      ),
                      children: [{ index: true, element: <PlayTelecomSales /> }],
                    },
                    {
                      path: 'promoters',
                      element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" featureCode="PROMOTERS_AUDIT" />,
                      children: [{ index: true, element: <PlayTelecomPromoters /> }],
                    },
                    {
                      // Enseña las tiendas de toda la cadena: gerente o más (hz:172a60d9:D1)
                      path: 'stores',
                      element: (
                        <ModuleProtectedRoute
                          requiredModule="WHITE_LABEL_DASHBOARD"
                          allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                        />
                      ),
                      children: [{ index: true, element: <PlayTelecomStores /> }],
                    },
                    {
                      path: 'managers',
                      element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" featureCode="MANAGERS_DASHBOARD" />,
                      children: [{ index: true, element: <PlayTelecomManagers /> }],
                    },
                    {
                      path: 'users',
                      element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" featureCode="USERS_MANAGEMENT" />,
                      children: [{ index: true, element: <PlayTelecomUsers /> }],
                    },
                    {
                      path: 'tpv-config',
                      element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" featureCode="TPV_CONFIGURATION" />,
                      children: [{ index: true, element: <PlayTelecomTpvConfig /> }],
                    },
                    {
                      path: 'supervisor',
                      element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" featureCode="SUPERVISOR_DASHBOARD" />,
                      children: [{ index: true, element: <PlayTelecomSupervisor /> }],
                    },
                    {
                      path: 'reporte',
                      element: <ModuleProtectedRoute requiredModule="WHITE_LABEL_DASHBOARD" featureCode="CLOSING_REPORT" />,
                      children: [{ index: true, element: <PlayTelecomReporte /> }],
                    },
                    {
                      // Cash Out / Comisiones — gated by SERIALIZED_INVENTORY (appears wherever
                      // serialized inventory is on, not a separate WL feature). Mirrors the
                      // /venues/:slug/playtelecom/comisiones route so WL users can reach it too.
                      path: 'comisiones',
                      element: (
                        <ModuleProtectedRoute
                          requiredModule="SERIALIZED_INVENTORY"
                          allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                        />
                      ),
                      children: [{ index: true, element: <PlayTelecomComisiones /> }],
                    },
                    {
                      // Celulares de promotores (A7): mismo candado que Comisiones, para que el supervisor la vea sin ser dueño.
                      path: 'celulares-de-promotores',
                      element: (
                        <ModuleProtectedRoute
                          requiredModule="SERIALIZED_INVENTORY"
                          allowedRoles={[StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.OWNER, StaffRole.SUPERADMIN]}
                        />
                      ),
                      children: [{ index: true, element: <CelularesDePromotores /> }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        // Root route for home page redirects
        {
          path: '/',
          element: <Layout />,
        },
        // Ruta pública para acceder a los recibos digitales
        {
          path: '/receipts/public/:accessKey',
          element: <ReceiptViewer />,
          errorElement: <ErrorPage />,
        },
        // Ruta semi-pública para reportes de settlement (acceso por token)
        {
          path: '/reports/settlement/:token',
          element: <SettlementReport />,
          errorElement: <ErrorPage />,
        },
        // Rutas públicas para reservaciones online (legacy fallback).
        // Production customer-facing booking lives at book.avoqado.io and is
        // served by the avoqado-booking-widget Cloudflare Pages project, NOT
        // the dashboard SPA. These routes remain so existing links pointing to
        // dashboard.avoqado.io/book/<slug> keep working until they're rotated.
        // New venues should always share book.avoqado.io URLs.
        {
          path: '/book/:venueSlug',
          element: <PublicBookingPage />,
          errorElement: <ErrorPage />,
        },
        {
          path: '/book/:venueSlug/manage/:cancelSecret',
          element: <BookingManagePage />,
          errorElement: <ErrorPage />,
        },
        {
          path: '*',
          element: <ErrorPage />,
        },
      ],
    },
  ],
  {
    future: {
      v7_startTransition: true,
      v7_relativeSplatPath: true,
      v7_fetcherPersist: true,
      v7_normalizeFormMethod: true,
      v7_partialHydration: true,
      v7_skipActionErrorRevalidation: true,
    } as any,
  },
)

export default router
