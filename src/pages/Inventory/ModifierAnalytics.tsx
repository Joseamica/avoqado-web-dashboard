import { FeatureGate } from '@/components/billing/FeatureGate'
import { ModifierInventoryAnalytics } from './components/ModifierInventoryAnalytics'

export default function ModifierAnalyticsPage() {
  return (
    <FeatureGate feature="INVENTORY_TRACKING">
      <ModifierInventoryAnalytics />
    </FeatureGate>
  )
}
