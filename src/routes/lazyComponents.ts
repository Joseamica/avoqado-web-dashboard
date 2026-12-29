// src/routes/lazyComponents.ts
import { lazyWithRetry } from '@/lib/lazyWithRetry'

export const Dashboard = lazyWithRetry(() => import('@/dashboard'))
export const ErrorPage = lazyWithRetry(() => import('@/error-page'))
export const Login = lazyWithRetry(() => import('@/pages/Auth/Login'))
export const Signup = lazyWithRetry(() => import('@/pages/Auth/Signup'))
export const SignupWizard = lazyWithRetry(() => import('@/pages/Auth/SignupWizard'))
export const SetupWizard = lazyWithRetry(() => import('@/pages/Setup/SetupWizard'))
export const ForgotPassword = lazyWithRetry(() => import('@/pages/Auth/ForgotPassword'))
export const ResetPassword = lazyWithRetry(() => import('@/pages/Auth/ResetPassword'))
export const EntrarConBoleto = lazyWithRetry(() => import('@/pages/Auth/EntrarConBoleto'))
export const ConfirmEmailChange = lazyWithRetry(() => import('@/pages/Auth/ConfirmEmailChange'))
export const EmailVerification = lazyWithRetry(() => import('@/pages/Auth/EmailVerification'))
export const GoogleOAuthCallback = lazyWithRetry(() => import('@/pages/Auth/GoogleOAuthCallback'))
export const OnboardingWizard = lazyWithRetry(() => import('@/pages/Onboarding/OnboardingWizard'))
export const Home = lazyWithRetry(() => import('@/pages/Home'))
export const AvailableBalance = lazyWithRetry(() => import('@/pages/AvailableBalance/AvailableBalance'))
export const Categories = lazyWithRetry(() => import('@/pages/Menu/Categories/Categories'))
export const CategoryId = lazyWithRetry(() => import('@/pages/Menu/Categories/categoryId'))
export const CreateCategory = lazyWithRetry(() => import('@/pages/Menu/Categories/createCategory'))
export const MenuMakerLayout = lazyWithRetry(() => import('@/pages/Menu/MenuMakerLayout'))
export const CreateMenu = lazyWithRetry(() => import('@/pages/Menu/Menus/createMenu'))
export const Menus = lazyWithRetry(() => import('@/pages/Menu/Menus/Menus'))
export const ModifierGroups = lazyWithRetry(() => import('@/pages/Menu/Modifiers/ModifierGroups'))
export const ProductOptions = lazyWithRetry(() => import('@/pages/Menu/ProductOptions/ProductOptions'))
export const CreateModifierGroup = lazyWithRetry(() => import('@/pages/Menu/Modifiers/createModifierGroup'))
export const MenuOverview = lazyWithRetry(() => import('@/pages/Menu/MenuOverview'))
export const CreateProduct = lazyWithRetry(() => import('@/pages/Menu/Products/createProduct'))
export const Products = lazyWithRetry(() => import('@/pages/Menu/Products/Products'))
export const ProductId = lazyWithRetry(() => import('@/pages/Menu/Products/productId'))
export const Services = lazyWithRetry(() => import('@/pages/Menu/Services/Services'))
export const ReceiptViewer = lazyWithRetry(() => import('@/pages/Payment/ReceiptViewer'))

export const CreateTpv = lazyWithRetry(() => import('@/pages/Tpv/createTpv'))
export const Tpv = lazyWithRetry(() => import('@/pages/Tpv/Tpvs'))
/** «Activar cobros» (§4.2): datos fiscales, dirección del local y cuenta para depósitos. */
export const PaymentActivation = lazyWithRetry(() => import('@/pages/PaymentActivation/PaymentActivationPage'))
export const TpvId = lazyWithRetry(() => import('@/pages/Tpv/TpvId'))
export const TerminalOrderDetail = lazyWithRetry(() => import('@/pages/Tpv/TerminalOrderDetail'))
export const ProfileSettings = lazyWithRetry(() => import('@/pages/Account/ProfileSettings'))
export const SecuritySettings = lazyWithRetry(() => import('@/pages/Account/SecuritySettings'))
export const PreferenceSettings = lazyWithRetry(() => import('@/pages/Account/PreferenceSettings'))
export const Payments = lazyWithRetry(() => import('@/pages/Payment/Payments'))
export const Exchanges = lazyWithRetry(() => import('@/pages/Payment/Exchanges'))
export const PaymentId = lazyWithRetry(() => import('@/pages/Payment/PaymentId'))
export const MenuId = lazyWithRetry(() => import('@/pages/Menu/Menus/menuId'))
export const Reviews = lazyWithRetry(() => import('@/pages/Review/Reviews'))
// export const Waiters = lazyWithRetry(() => import('@/pages/Waiter/Waiters'))
export const Teams = lazyWithRetry(() => import('@/pages/Team/Teams'))
export const Attendance = lazyWithRetry(() => import('@/pages/Attendance/Attendance'))
export const TeamId = lazyWithRetry(() => import('@/pages/Team/TeamId'))
// RH (fase 1a): catálogo de puestos
export const PuestosPage = lazyWithRetry(() => import('@/pages/Rh/Puestos/PuestosPage'))
export const VenueEditLayout = lazyWithRetry(() => import('@/pages/Venue/VenueEditLayout'))
export const BasicInfo = lazyWithRetry(() => import('@/pages/Venue/Edit/BasicInfo'))
export const ContactImages = lazyWithRetry(() => import('@/pages/Venue/Edit/ContactImages'))
export const VenueDocuments = lazyWithRetry(() => import('@/pages/Venue/Edit/Documents'))
export const VenueFiscalProfile = lazyWithRetry(() => import('@/pages/Venue/Edit/FiscalProfile'))
export const VenuePrivacyNotice = lazyWithRetry(() => import('@/pages/Venue/Edit/PrivacyNotice'))
export const VenueIntegrations = lazyWithRetry(() => import('@/pages/Venue/Edit/Integrations'))
export const VenueActivityLog = lazyWithRetry(() => import('@/pages/Venue/VenueActivityLog'))
export const VenuePaymentConfig = lazyWithRetry(() => import('@/pages/Venue/VenuePaymentConfig'))
export const VenueMerchantAccounts = lazyWithRetry(() => import('@/pages/Venue/VenueMerchantAccounts'))
export const EcommerceMerchants = lazyWithRetry(() => import('@/pages/Venue/EcommerceMerchants'))
export const Shifts = lazyWithRetry(() => import('@/pages/Shift/Shifts'))
// export const WaiterId = lazyWithRetry(() => import('@/pages/Waiter/waiterId'))
export const ShiftId = lazyWithRetry(() => import('@/pages/Shift/ShiftId'))
export const CashMachineDoubts = lazyWithRetry(() => import('@/pages/Shift/CashMachineDoubts'))

// Bill components
export const Orders = lazyWithRetry(() => import('@/pages/Order/Orders'))

// Admin components
export const AcceptAdminInvitation = lazyWithRetry(() => import('@/pages/Admin/AcceptAdminInvitation'))
export const InviteAccept = lazyWithRetry(() => import('@/pages/InviteAccept'))
export const AdminDashboard = lazyWithRetry(() => import('@/pages/Admin/DEPRECATEDAdminDashboard'))
export const UserManagement = lazyWithRetry(() => import('@/pages/Admin/DEPRECATEDUserManagement'))
export const SystemSettings = lazyWithRetry(() => import('@/pages/Admin/DEPRECATEDSystemSettings'))
export const VenueManagement = lazyWithRetry(() => import('@/pages/Admin/DEPRECATEDVenueManagement'))
export const GlobalConfig = lazyWithRetry(() => import('@/pages/Admin/DEPRECATEDGlobalConfig'))
export const SuperAdminManagement = lazyWithRetry(() => import('@/pages/Admin/SuperAdminManagement'))
export const SuperAdminVenueEdit = lazyWithRetry(() => import('@/pages/Admin/SuperAdminVenueEdit'))

export const Venues = lazyWithRetry(() => import('@/pages/Venue/Venues'))
export const Notifications = lazyWithRetry(() => import('@/pages/Notifications/Notifications'))
export const ExportRunPage = lazyWithRetry(() => import('@/pages/Exports/ExportRunPage'))
export const NotificationPreferences = lazyWithRetry(() => import('@/pages/Notifications/NotificationPreferences'))
export const NotificationPreferences1 = lazyWithRetry(() => import('@/pages/Notifications/NotificationPreferences1'))
export const NotificationPreferences2 = lazyWithRetry(() => import('@/pages/Notifications/NotificationPreferences2'))
export const NotificationPreferences3 = lazyWithRetry(() => import('@/pages/Notifications/NotificationPreferences3'))
export const NotificationPreferences4 = lazyWithRetry(() => import('@/pages/Notifications/NotificationPreferences4'))
export const NotificationPreferences5 = lazyWithRetry(() => import('@/pages/Notifications/NotificationPreferences5'))

// New Superadmin System Components (temporary direct imports for debugging)
export { default as SuperadminLayout } from '@/pages/Superadmin/SuperadminLayout'
export { default as SuperadminDashboard } from '@/pages/Superadmin/SuperadminDashboard'
export { default as SuperadminFeatureManagement } from '@/pages/Superadmin/FeatureManagement'
export { default as SuperadminVenueManagement } from '@/pages/Superadmin/VenueManagement'
export { default as KYCReview } from '@/pages/Superadmin/KYCReview'
// Standalone AngelPay account page removed 2026-05-19 — all management
// operations are now consolidated into the MerchantAccounts dialog Section 2
// via `AngelPayAccountManageSheet`.
export { default as RevenueDashboard } from '@/pages/Superadmin/RevenueDashboard'
export { default as ProfitAnalyticsDashboard } from '@/pages/Superadmin/ProfitAnalyticsDashboard'
export { default as TestingPayments } from '@/pages/Superadmin/Testing/TestingPayments'
export { default as PaymentProviders } from '@/pages/Superadmin/PaymentProviders'
export { default as MerchantAccounts } from '@/pages/Superadmin/MerchantAccounts'
export { default as EcommerceMerchantsGlobal } from '@/pages/Superadmin/EcommerceMerchantsGlobal'
export { default as Aggregators } from '@/pages/Superadmin/Aggregators'
export { default as SettlementReport } from '@/pages/Reports/SettlementReport'
export { default as Terminals } from '@/pages/Superadmin/Terminals'
export { default as PaymentAnalytics } from '@/pages/Superadmin/PaymentAnalytics'
export { default as CostStructures } from '@/pages/Superadmin/CostStructures'
export { default as SettlementConfigurations } from '@/pages/Superadmin/SettlementConfigurations'
export { default as VenuePricing } from '@/pages/Superadmin/VenuePricing'
export { default as Webhooks } from '@/pages/Superadmin/Webhooks'
export { default as PartnerKeys } from '@/pages/Superadmin/PartnerKeys'
export { default as CreditAssessment } from '@/pages/Superadmin/CreditAssessment'
export { default as ModuleManagement } from '@/pages/Superadmin/ModuleManagement'
export { default as OrganizationManagement } from '@/pages/Superadmin/OrganizationManagement'
export { default as StaffManagement } from '@/pages/Superadmin/StaffManagement'
export { default as MasterTotpSetup } from '@/pages/Superadmin/MasterTotpSetup'
export { default as TpvUpdates } from '@/pages/Superadmin/TpvUpdates'
export { default as PushNotifications } from '@/pages/Superadmin/PushNotifications'
export { default as MarketingPage } from '@/pages/Superadmin/Marketing/MarketingPage'
export { default as CampaignEditor } from '@/pages/Superadmin/Marketing/CampaignEditor'
export { default as CampaignDetail } from '@/pages/Superadmin/Marketing/CampaignDetail'
export { default as TemplatesPage } from '@/pages/Superadmin/Marketing/TemplatesPage'
export { default as OnboardingWizardPage } from '@/pages/Superadmin/Onboarding/OnboardingWizardPage'
export { default as BulkOnboardingPage } from '@/pages/Superadmin/BulkOnboarding/BulkOnboardingPage'
export { default as ServerHealth } from '@/pages/Superadmin/ServerHealth'
export { default as SuperadminActivityLog } from '@/pages/Superadmin/ActivityLog'
export { default as TrainingManagement } from '@/pages/Superadmin/TrainingManagement'
export { default as TrainingDetail } from '@/pages/Superadmin/TrainingDetail'
// Superadmin V2 Layout
export { default as SuperadminV2Layout } from '@/pages/SuperadminV2/SuperadminV2Layout'

// Legal components
export const Terms = lazyWithRetry(() => import('@/pages/Legal/Terms'))
export const Privacy = lazyWithRetry(() => import('@/pages/Legal/Privacy'))

// Inventory
export const InventoryLayout = lazyWithRetry(() => import('@/pages/Inventory/InventoryLayout'))
export const InventorySummary = lazyWithRetry(() => import('@/pages/Inventory/InventorySummary'))
export const RawMaterials = lazyWithRetry(() => import('@/pages/Inventory/RawMaterials'))
export const ProductStock = lazyWithRetry(() => import('@/pages/Inventory/ProductStock'))
export const InventoryHistory = lazyWithRetry(() => import('@/pages/Inventory/InventoryHistory'))
export const InventoryWastePage = lazyWithRetry(() => import('@/pages/Inventory/Waste/InventoryWastePage'))
export const Recipes = lazyWithRetry(() => import('@/pages/Inventory/Recipes'))
export const Profitability = lazyWithRetry(() => import('@/pages/Inventory/Profitability'))
export const ModifierInventory = lazyWithRetry(() => import('@/pages/Inventory/ModifierInventory'))
export const ModifierAnalytics = lazyWithRetry(() => import('@/pages/Inventory/ModifierAnalytics'))
export const SuppliersPage = lazyWithRetry(() => import('@/pages/Inventory/Suppliers/SuppliersPage'))
export const PurchaseOrdersPage = lazyWithRetry(() => import('@/pages/Inventory/PurchaseOrders/PurchaseOrdersPage'))
export const PurchaseOrderDetailPage = lazyWithRetry(() => import('@/pages/Inventory/PurchaseOrders/PurchaseOrderDetailPage'))
export const StockCountsPage = lazyWithRetry(() => import('@/pages/Inventory/StockCounts/StockCountsPage'))
export const StockCountDetailPage = lazyWithRetry(() => import('@/pages/Inventory/StockCounts/StockCountDetailPage'))
export const InventoryTransfersPage = lazyWithRetry(() => import('@/pages/Inventory/Transfers/TransfersPage'))
export const InventoryTransferDetailPage = lazyWithRetry(() => import('@/pages/Inventory/Transfers/TransferDetailPage'))
export const InterVenueTransfersPage = lazyWithRetry(() => import('@/pages/Inventory/InterVenueTransfers/InterVenueTransfersPage'))
export const InterVenueTransferDetailPage = lazyWithRetry(
  () => import('@/pages/Inventory/InterVenueTransfers/InterVenueTransferDetailPage'),
)
export const AutoReorderSettings = lazyWithRetry(() => import('@/pages/Inventory/AutoReorderSettings'))
export const MerchantRoutingRules = lazyWithRetry(() => import('@/pages/Payment/MerchantRoutingRules'))

// Settings
export const SettingsLayout = lazyWithRetry(() => import('@/pages/Settings/SettingsLayout'))
export const RolePermissions = lazyWithRetry(() => import('@/pages/Settings/RolePermissions'))
export const PrintStations = lazyWithRetry(() => import('@/pages/Settings/PrintStations'))
export const FloorPlanSettings = lazyWithRetry(() => import('@/pages/Settings/FloorPlan/FloorPlanPage'))
export const ReceiptLayout = lazyWithRetry(() => import('@/pages/Settings/ReceiptLayout'))
export const TenderTypes = lazyWithRetry(() => import('@/pages/Settings/TenderTypes'))
export const ServiceCharges = lazyWithRetry(() => import('@/pages/Settings/ServiceCharges'))
export const WorkOrderSettings = lazyWithRetry(() => import('@/pages/Settings/WorkOrderSettings'))
export const WorkOrdersPage = lazyWithRetry(() => import('@/pages/WorkOrders/WorkOrdersPage'))
export const WorkOrderDetailPage = lazyWithRetry(() => import('@/pages/WorkOrders/WorkOrderDetailPage'))
export const AreaTickets = lazyWithRetry(() => import('@/pages/Settings/AreaTickets'))
// Colas de sólo lectura de la ruta externa (§caja externa fase 1, Task 15) — vive en
// su propia carpeta (no en Settings/) porque es trabajo operativo del día a día, no
// configuración.
export const ExternalSettlements = lazyWithRetry(() => import('@/pages/AreaTickets/ExternalSettlements'))
export const GoogleIntegration = lazyWithRetry(() => import('@/pages/Settings/GoogleIntegration'))
export const PassIntegrations = lazyWithRetry(() => import('@/pages/Settings/PassIntegrations'))
export const ShopifyIntegration = lazyWithRetry(() => import('@/pages/Settings/ShopifyIntegration'))

// Google Calendar Sync — picker page the OAuth callback redirects to with ?session=<token>
export const GoogleCalendarPicker = lazyWithRetry(() => import('@/pages/GoogleCalendar/Picker'))

// Billing pages
export const BillingLayout = lazyWithRetry(() => import('@/pages/Settings/Billing/BillingLayout'))
export const BillingSubscriptions = lazyWithRetry(() => import('@/pages/Settings/Billing/Subscriptions'))
export const BillingHistory = lazyWithRetry(() => import('@/pages/Settings/Billing/History'))
export const BillingPaymentMethods = lazyWithRetry(() => import('@/pages/Settings/Billing/PaymentMethods'))
export const BillingTokens = lazyWithRetry(() => import('@/pages/Settings/Billing/Tokens'))

// Customers
export const Customers = lazyWithRetry(() => import('@/pages/Customers/Customers'))
export const CustomerDetail = lazyWithRetry(() => import('@/pages/Customers/CustomerDetail'))
export const CustomerGroups = lazyWithRetry(() => import('@/pages/Customers/CustomerGroups'))
export const Campaigns = lazyWithRetry(() => import('@/pages/Customers/Campaigns'))

// Public Booking
export const PublicBookingPage = lazyWithRetry(() => import('@/pages/Booking/PublicBookingPage'))
export const BookingManagePage = lazyWithRetry(() => import('@/pages/Booking/BookingManagePage'))

// Reservations
export const ReservationsPage = lazyWithRetry(() => import('@/pages/Reservations/Reservations'))
export const ReservationDetail = lazyWithRetry(() => import('@/pages/Reservations/ReservationDetail'))
export const CreateReservation = lazyWithRetry(() => import('@/pages/Reservations/CreateReservation'))
export const ReservationCalendar = lazyWithRetry(() => import('@/pages/Reservations/ReservationCalendar'))
export const PassVisits = lazyWithRetry(() => import('@/pages/Reservations/PassVisits'))
export const ReservationWaitlist = lazyWithRetry(() => import('@/pages/Reservations/Waitlist'))
export const ReservationSettingsPage = lazyWithRetry(() => import('@/pages/Reservations/ReservationSettings'))
export const OnlineBookingPage = lazyWithRetry(() => import('@/pages/Reservations/OnlineBookingPage'))

// Payment Links
export const PaymentLinks = lazyWithRetry(() => import('@/pages/PaymentLinks/PaymentLinks'))
export const PaymentLinkSettings = lazyWithRetry(() => import('@/pages/PaymentLinks/PaymentLinkSettings'))
export const PaymentLinkBranding = lazyWithRetry(() => import('@/pages/PaymentLinks/PaymentLinkBranding'))
export const Ecommerce = lazyWithRetry(() => import('@/pages/Ecommerce/Ecommerce'))
export const ReservationBranding = lazyWithRetry(() => import('@/pages/Reservations/ReservationBranding'))

// New Sales sub-pages (Coming Soon)
export const Disputes = lazyWithRetry(() => import('@/pages/Disputes/Disputes'))
export const Subscriptions = lazyWithRetry(() => import('@/pages/Subscriptions/Subscriptions'))
export const VirtualTerminal = lazyWithRetry(() => import('@/pages/VirtualTerminal/VirtualTerminal'))

// Loyalty
export const LoyaltySettings = lazyWithRetry(() => import('@/pages/Loyalty/LoyaltySettings'))
export const WalletCardDesigner = lazyWithRetry(() => import('@/pages/Loyalty/WalletCardDesigner'))
export const LoyaltyPromotions = lazyWithRetry(() => import('@/pages/Loyalty/LoyaltyPromotions'))

// Referrals
export const ReferralsSettings = lazyWithRetry(() => import('@/pages/Referrals/ReferralsSettings'))

// Tarjetas de regalo (fase 1a): la lista con sus reportes, y su configuración en el hub de Ajustes.
export const GiftCardsPage = lazyWithRetry(() => import('@/pages/GiftCards/GiftCardsPage'))
export const GiftCardSettings = lazyWithRetry(() => import('@/pages/Settings/GiftCardSettings'))

// Facturación (CFDI)
export const CfdiList = lazyWithRetry(() => import('@/pages/Cfdi/CfdiList'))
export const CfdiConfiguracion = lazyWithRetry(() => import('@/pages/Cfdi/CfdiConfiguracion'))

// Delivery — visible teaser (Premium feature, 4 data-driven states inside the page)
export const DeliveryPage = lazyWithRetry(() => import('@/pages/Delivery/DeliveryPage'))
export const OnlineOrderingPage = lazyWithRetry(() => import('@/pages/OnlineOrdering/OnlineOrderingPage'))

// Promotions
export const Discounts = lazyWithRetry(() => import('@/pages/Promotions/Discounts'))
export const DiscountForm = lazyWithRetry(() => import('@/pages/Promotions/DiscountForm'))
export const DiscountDetail = lazyWithRetry(() => import('@/pages/Promotions/Discounts/DiscountDetail'))
export const Coupons = lazyWithRetry(() => import('@/pages/Promotions/Coupons'))
export const Upsell = lazyWithRetry(() => import('@/pages/Promotions/Upsell'))
export const CouponForm = lazyWithRetry(() => import('@/pages/Promotions/CouponForm'))
export const Bundles = lazyWithRetry(() => import('@/pages/Promotions/Bundles'))
export const CreditPacks = lazyWithRetry(() => import('@/pages/CreditPacks/CreditPacks'))

// Organization (OWNER dashboard)
export const OrganizationLayout = lazyWithRetry(() => import('@/pages/Organization/OrganizationLayout'))
export const MasterCatalogLayout = lazyWithRetry(() =>
  import('@/pages/Organization/OrganizationLayout').then(module => ({ default: module.MasterCatalogLayout })),
)
export const MasterCatalogLanding = lazyWithRetry(() =>
  import('@/pages/Organization/OrganizationLayout').then(module => ({ default: module.MasterCatalogLanding })),
)
export const CatalogItemsPage = lazyWithRetry(() => import('@/pages/Organization/MasterCatalog/CatalogItemsPage'))
export const CatalogItemPage = lazyWithRetry(() => import('@/pages/Organization/MasterCatalog/CatalogItemPage'))
export const CatalogImportPage = lazyWithRetry(() => import('@/pages/Organization/MasterCatalog/CatalogImportPage'))
export const CatalogBindingsPage = lazyWithRetry(() => import('@/pages/Organization/MasterCatalog/CatalogBindingsPage'))
export const CatalogPublicationsPage = lazyWithRetry(() => import('@/pages/Organization/MasterCatalog/CatalogPublicationsPage'))
export const CatalogAuditPage = lazyWithRetry(() => import('@/pages/Organization/MasterCatalog/CatalogAuditPage'))
export const MyBusinessesLayout = lazyWithRetry(() => import('@/pages/Businesses/MyBusinessesLayout'))
export const OrganizationPanel = lazyWithRetry(() => import('@/pages/Businesses/OrganizationPanel'))
export const OrganizationVenues = lazyWithRetry(() => import('@/pages/Organization/OrganizationVenues'))
export const OrganizationTeam = lazyWithRetry(() => import('@/pages/Organization/OrganizationTeam'))
export const OrganizationSettings = lazyWithRetry(() => import('@/pages/Organization/OrganizationSettings'))
export const OrganizationServiceCourses = lazyWithRetry(() => import('@/pages/Organization/OrganizationServiceCourses'))
export const VenueServiceCourses = lazyWithRetry(() => import('@/pages/Settings/ServiceCourses'))
export const OrganizationTerminals = lazyWithRetry(() => import('@/pages/Organization/OrganizationTerminals'))
export const OrganizationActivityLog = lazyWithRetry(() => import('@/pages/Organization/OrganizationActivityLog'))

// White-Label Organization (multi-venue dashboard using orgSlug)
export const WLOrganizationLayout = lazyWithRetry(() => import('@/pages/organizations/WLOrganizationLayout'))
export const WLVisionGlobal = lazyWithRetry(() => import('@/pages/organizations/VisionGlobal/VisionGlobal'))
export const WLTiendasList = lazyWithRetry(() => import('@/pages/organizations/TiendasList/TiendasList'))
export const WLManagersDashboard = lazyWithRetry(() => import('@/pages/organizations/ManagersDashboard/ManagersDashboard'))
export const WLSalesExecutive = lazyWithRetry(() => import('@/pages/organizations/SalesExecutive/SalesExecutive'))
export const WLSalesDetail = lazyWithRetry(() => import('@/pages/organizations/SalesDetail/SalesDetail'))
export const WLOrganizationActivityLog = lazyWithRetry(() => import('@/pages/organizations/WLOrganizationActivityLog'))
export const WLLiveLocation = lazyWithRetry(() => import('@/pages/organizations/LiveLocation/LiveLocation'))
export const CelularesDePromotores = lazyWithRetry(() => import('@/pages/Organization/CelularesDePromotores/CelularesDePromotores'))

// Bancos hub (banca en vivo, PRO)
export const BancosResumen = lazyWithRetry(() => import('@/pages/Bancos/BancosResumen'))
export const BancosMovimientos = lazyWithRetry(() => import('@/pages/Bancos/BancosMovimientos'))
export const BancosTransferencias = lazyWithRetry(() => import('@/pages/Bancos/BancosTransferencias'))
export const BancosBeneficiarios = lazyWithRetry(() => import('@/pages/Bancos/BancosBeneficiarios'))
export const BancosReportes = lazyWithRetry(() => import('@/pages/Bancos/BancosReportes'))
export const BancosSpei = lazyWithRetry(() => import('@/pages/Bancos/BancosSpei'))
export const BancosDispersiones = lazyWithRetry(() => import('@/pages/Bancos/BancosDispersiones'))

// Reports
export const PayLaterAging = lazyWithRetry(() => import('@/pages/Reports/PayLaterAging'))
export const SalesSummary = lazyWithRetry(() => import('@/pages/Reports/SalesSummary'))
export const IncomeStatement = lazyWithRetry(() => import('@/pages/Reports/IncomeStatement'))
export const BankReconciliation = lazyWithRetry(() => import('@/pages/Reports/BankReconciliation'))
export const BusinessSummary = lazyWithRetry(() => import('@/pages/Reports/BusinessSummary'))
export const BankAndCash = lazyWithRetry(() => import('@/pages/Reports/BankAndCash'))
export const ChartOfAccounts = lazyWithRetry(() => import('@/pages/Reports/ChartOfAccounts'))
export const AccountMapping = lazyWithRetry(() => import('@/pages/Reports/AccountMapping'))
export const Journal = lazyWithRetry(() => import('@/pages/Reports/Journal'))
export const TrialBalance = lazyWithRetry(() => import('@/pages/Reports/TrialBalance'))
export const AccountingReports = lazyWithRetry(() => import('@/pages/Reports/AccountingReports'))
export const CashBasisVat = lazyWithRetry(() => import('@/pages/Reports/CashBasisVat'))
export const Expenses = lazyWithRetry(() => import('@/pages/Reports/Expenses'))
export const Isr = lazyWithRetry(() => import('@/pages/Reports/Isr'))
export const FixedAssets = lazyWithRetry(() => import('@/pages/Reports/FixedAssets'))
export const Nomina = lazyWithRetry(() => import('@/pages/Reports/Nomina'))
export const FiscalReadiness = lazyWithRetry(() => import('@/pages/Reports/FiscalReadiness'))
export const AccountsPayable = lazyWithRetry(() => import('@/pages/Reports/AccountsPayable'))
export const SalesByItem = lazyWithRetry(() => import('@/pages/Reports/SalesByItem'))
export const SalesByCategory = lazyWithRetry(() => import('@/pages/Reports/SalesByCategory'))
export const PaymentMethods = lazyWithRetry(() => import('@/pages/Reports/PaymentMethods'))
export const Refunds = lazyWithRetry(() => import('@/pages/Reports/Refunds'))
export const PromotionSales = lazyWithRetry(() => import('@/pages/Reports/PromotionSales'))
export const AppliedDiscounts = lazyWithRetry(() => import('@/pages/Reports/AppliedDiscounts'))
export const ClassAttendance = lazyWithRetry(() => import('@/pages/Reports/ClassAttendance'))
export const KitchenHistory = lazyWithRetry(() => import('@/pages/Reports/KitchenHistory'))
export const HomeDashboardCharts = lazyWithRetry(() => import('@/pages/Reports/HomeDashboardCharts'))

// Demo Pages (temporary)
export const SerializedSalesDemo = lazyWithRetry(() => import('@/pages/SerializedSalesDemo'))

// Commissions
export const CommissionsPage = lazyWithRetry(() => import('@/pages/Commissions/CommissionsPage'))
export const CommissionConfigDetailPage = lazyWithRetry(() => import('@/pages/Commissions/CommissionConfigDetailPage'))

// Pago por servicio
export const StaffPayPage = lazyWithRetry(() => import('@/pages/StaffPay/StaffPayPage'))

// PlayTelecom (Serialized Inventory Dashboard)
export const PlayTelecomLayout = lazyWithRetry(() => import('@/pages/playtelecom/PlayTelecomLayout'))
export const PlayTelecomCommandCenter = lazyWithRetry(() => import('@/pages/playtelecom/CommandCenter/CommandCenter'))
export const PlayTelecomStock = lazyWithRetry(() => import('@/pages/playtelecom/Stock/StockControl'))
export const PlayTelecomSales = lazyWithRetry(() => import('@/pages/playtelecom/Sales/SalesReport'))
export const PlayTelecomStores = lazyWithRetry(() => import('@/pages/playtelecom/Stores/StoresAnalysis'))
export const PlayTelecomManagers = lazyWithRetry(() => import('@/pages/playtelecom/Managers/ManagersDashboard'))
export const PlayTelecomPromoters = lazyWithRetry(() => import('@/pages/playtelecom/PromotersAudit/PromotersAuditPage'))
export const PlayTelecomUsers = lazyWithRetry(() => import('@/pages/playtelecom/Users/UsersManagement'))
export const PlayTelecomTpvConfig = lazyWithRetry(() => import('@/pages/playtelecom/TpvConfig/TpvConfiguration'))
export const PlayTelecomSupervisor = lazyWithRetry(() => import('@/pages/playtelecom/Supervisor/SupervisorDashboard'))
export const PlayTelecomReporte = lazyWithRetry(() => import('@/pages/playtelecom/Reporte/ReportePage'))
export const PlayTelecomComisiones = lazyWithRetry(() => import('@/pages/playtelecom/Comisiones/ComisionesPage'))

// Organization pages (WL OWNER-only)
export const PlayTelecomOrgConfig = lazyWithRetry(() => import('@/pages/playtelecom/Organization/OrgConfigPage'))
export const PlayTelecomOrgGoals = lazyWithRetry(() => import('@/pages/playtelecom/Organization/OrgGoalsPage'))
export const PlayTelecomOrgCategories = lazyWithRetry(() => import('@/pages/playtelecom/Organization/OrgCategoriesPage'))
export const PlayTelecomOrgMessages = lazyWithRetry(() => import('@/pages/playtelecom/Organization/OrgMessagesPage'))
export const PlayTelecomOrgUsers = lazyWithRetry(() => import('@/pages/playtelecom/Organization/OrgUsersPage'))
export const PlayTelecomOrgStockControl = lazyWithRetry(() => import('@/pages/playtelecom/Organization/OrgStockControlPage'))
export const PlayTelecomOrgComisiones = lazyWithRetry(() => import('@/pages/playtelecom/Organization/OrgComisionesPage'))
export const PlayTelecomManualSalesUpload = lazyWithRetry(() => import('@/pages/playtelecom/ManualSales/ManualSalesUpload'))

// White-Label Builder (Superadmin)
// Note: WhiteLabelDashboardLayout, WhiteLabelIndex, WhiteLabelFeatureRouter removed
// White-label now uses direct routes, not a separate /wl/ section
export const WhiteLabelWizard = lazyWithRetry(() => import('@/pages/Superadmin/WhiteLabelBuilder/WhiteLabelWizard'))
