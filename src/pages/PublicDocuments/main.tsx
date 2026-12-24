import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import PublicDocumentsPage from './PublicDocumentsPage'
import DocumentosDelNegocio from './DocumentosDelNegocio'
import '@/index.css'
import '@/theme.css'

const requestId = window.location.pathname.split('/')[2] || ''
const root = document.getElementById('root')
if (!root) throw new Error('Missing root element')
ReactDOM.createRoot(root).render(
  <QueryClientProvider client={new QueryClient()}>
    {/* La liga de los correos es un JSON en base64url (empieza con «eyJ»); la de WhatsApp, un cuid (empieza con «c»). */}
    {requestId.startsWith('eyJ') ? <DocumentosDelNegocio liga={requestId} /> : <PublicDocumentsPage requestId={requestId} />}
  </QueryClientProvider>,
)
