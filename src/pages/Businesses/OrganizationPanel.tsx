import { useParams } from 'react-router-dom'
import { KeepScroll } from '@/components/KeepScroll'
import { useOpenVenue } from '@/hooks/useOpenVenue'
import { BusinessPanel } from './BusinessPanel'

/** El Inicio de un negocio: el mismo panel, sólo con sus sucursales. */
export default function OrganizationPanel() {
  const { orgId } = useParams<{ orgId: string }>()
  const abrirSucursal = useOpenVenue()
  return (
    // OrganizationLayout ya pone su margen y el panel trae el suyo.
    <div className="-m-6">
      <KeepScroll />
      <BusinessPanel scope={{ kind: 'ORGANIZATION', organizationId: orgId! }} onOpenVenue={abrirSucursal} />
    </div>
  )
}
