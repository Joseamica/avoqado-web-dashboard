import { useEffect, useState } from 'react'
import { I18nextProvider, useTranslation } from 'react-i18next'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, FileCheck2, LockKeyhole, TriangleAlert, Upload } from 'lucide-react'
import avoqadoLogo from '@/assets/logo/avoqado-logo-light.png'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { documentosDelNegocio, getDocumentToken, type DocumentoDelNegocio } from '@/services/publicDocuments.service'
import i18n from './i18n'
import './public-documents.css'

/**
 * La liga privada del correo (hz:7ec64f51:D4): el dueño sube los documentos de su negocio sin contraseña ni entrar al panel. El SERVIDOR dice qué
 * falta y qué se puede cambiar; aquí no se decide nada. Volver a subir o a enviar es seguro: lo mismo dos veces cuenta una.
 */
const respuesta = (error: unknown) => (error as { response?: { status?: number; data?: { code?: string; message?: string } } })?.response
const yaNoSirve = (error: unknown) => [404, 410].includes(respuesta(error)?.status ?? 0) && respuesta(error)?.data?.code !== YA_ENVIADOS
const YA_ENVIADOS = 'DOCUMENTOS_YA_ENVIADOS'
const SUBIR = ['subir-documento-del-negocio']
const ENVIAR = ['enviar-documentos-del-negocio']

function Pagina({ liga }: { liga: string }) {
  const { t } = useTranslation('publicDocuments', { keyPrefix: 'negocio' })
  const { t: comun } = useTranslation('publicDocuments')
  const queryClient = useQueryClient()
  const [token] = useState(() => getDocumentToken(liga))
  const [enLinea, setEnLinea] = useState(navigator.onLine)
  const [noGuardado, setNoGuardado] = useState(false) // otro teléfono envió mientras éste subía: ese archivo se quedó fuera
  const queryKey = ['documentos-del-negocio', liga]
  const consulta = useQuery({
    queryKey,
    queryFn: () => documentosDelNegocio.ver(liga, token!),
    enabled: Boolean(token),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
  })
  const subiendo = useIsMutating({ mutationKey: SUBIR }) > 0
  const recargar = () => queryClient.invalidateQueries({ queryKey })
  const enviar = useMutation({
    mutationKey: ENVIAR,
    mutationFn: () => documentosDelNegocio.enviar(liga, token!),
    networkMode: 'always',
    retry: false,
    onSuccess: () => {
      queryClient.setQueryData(queryKey, (d: typeof consulta.data) => d && { ...d, estado: 'ENVIADO' as const })
      void recargar() // ya enviado, el SERVIDOR dice si falta la dirección del local
    },
    onError: error => void (respuesta(error) && recargar()),
  })
  useEffect(() => {
    const cambio = () => setEnLinea(navigator.onLine)
    window.addEventListener('online', cambio)
    window.addEventListener('offline', cambio)
    document.title = t('titulo')
    document.documentElement.lang = i18n.language
    return () => {
      window.removeEventListener('online', cambio)
      window.removeEventListener('offline', cambio)
    }
  }, [t])

  const data = consulta.data
  const obligatorios = data?.documentos.filter(d => !d.opcional) ?? []
  const listos = obligatorios.filter(d => d.estado === 'GUARDADO').length

  const aviso = (titulo: string, cuerpo: string, accion?: React.ReactNode, recibido = false) => (
    <section className="document-notice" role="status">
      {recibido && (
        <span className="document-receipt-icon">
          <Check className="size-7" aria-hidden="true" />
        </span>
      )}
      <h1 className="text-3xl font-semibold tracking-tight">{titulo}</h1>
      <p className="mt-4 leading-relaxed text-muted-foreground">{cuerpo}</p>
      {accion}
    </section>
  )
  const alPanel = (
    <Button asChild className="mt-6 min-h-11">
      <a href="/">{t('irAlPanel')}</a>
    </Button>
  )

  const contenido = () => {
    if (!token) return aviso(t('sinClaveTitulo'), t('sinClave'), alPanel)
    if (consulta.isError && (!data || yaNoSirve(consulta.error))) {
      if (respuesta(consulta.error)?.data?.code === 'LIGA_VENCIDA') return aviso(t('vencidaTitulo'), t('vencida'), alPanel)
      if (yaNoSirve(consulta.error)) return aviso(t('noDisponibleTitulo'), t('noDisponible'), alPanel)
      return aviso(
        t('errorAlAbrir'),
        comun('connection'),
        <Button className="mt-6 min-h-11" disabled={consulta.isFetching} onClick={() => void consulta.refetch()}>
          {comun('retry')}
        </Button>,
      )
    }
    if (!data)
      return (
        <p className="py-16" role="status">
          {t('abriendo')}
        </p>
      )
    if (data.estado === 'ENVIADO' || data.estado === 'APROBADO') {
      const enviado = data.estado === 'ENVIADO'
      return aviso(
        enviado ? comun('successTitle') : t('aprobadosTitulo'),
        t(enviado ? 'recibidos' : 'aprobados', { negocio: data.negocio }),
        <>
          {noGuardado && (
            <p className="mt-4 rounded-xl border border-destructive/40 p-4 text-sm" role="alert">
              {t('noGuardado')}
            </p>
          )}
          {data.faltaDireccion && (
            <>
              <p className="mt-4 leading-relaxed">{t('faltaDireccion')}</p>
              <Button asChild className="mt-6 min-h-11">
                <a href={data.faltaDireccion}>{t('ponerDireccion')}</a>
              </Button>
            </>
          )}
          {!enviado && !data.faltaDireccion && alPanel}
        </>,
        true,
      )
    }
    return (
      <div className="document-form mx-auto mt-8 max-w-2xl">
        <p className="document-eyebrow">{data.negocio}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{t(data.estado === 'RECHAZADO' ? 'tituloRechazado' : 'titulo')}</h1>
        <p className="mt-3 leading-relaxed text-muted-foreground">{t('intro')}</p>
        {data.estado === 'RECHAZADO' && data.motivo && (
          <div className="mt-5 flex gap-3 rounded-xl border border-destructive/40 p-4 text-sm" role="note">
            <TriangleAlert className="size-5 shrink-0 text-destructive" aria-hidden="true" />
            <p className="min-w-0 whitespace-pre-line break-words">{data.motivo}</p>
          </div>
        )}
        {!enLinea && (
          <p className="mt-5 rounded-xl bg-muted p-4 text-sm" role="status">
            {t('sinConexion')}
          </p>
        )}
        <div className="mt-6">
          <p className="document-completion" aria-live="polite">
            <FileCheck2 className="size-4" aria-hidden="true" />
            {/* Un rechazo que no señaló cuáles: están todos, pero el SERVIDOR espera al menos uno nuevo. */}
            {data.estado === 'RECHAZADO' && !data.puedeEnviar && listos === obligatorios.length
              ? t('cambiaAlMenosUno')
              : t('cuantos', { listos, total: obligatorios.length })}
          </p>
        </div>
        {data.documentos.map(documento => (
          <Documento
            key={documento.key}
            documento={documento}
            maxBytes={data.maxBytes}
            bloqueado={!enLinea || enviar.isPending}
            subir={async (archivo, avance) => {
              await documentosDelNegocio.subir(liga, token, documento.key, archivo, avance)
              setNoGuardado(false) // el aviso habla del último archivo, y éste sí entró
            }}
            alTerminar={recargar}
            alQuedarFuera={() => setNoGuardado(true)}
          />
        ))}
        {enviar.isError && (
          <p className="mt-5 text-sm text-destructive" role="alert">
            {respuesta(enviar.error)?.data?.message ?? t('errorAlEnviar')}
          </p>
        )}
        <Button
          className="document-submit mt-6 min-h-12 w-full text-base"
          disabled={!data.puedeEnviar || !enLinea || subiendo || consulta.isFetching || enviar.isPending}
          onClick={() => !queryClient.isMutating({ mutationKey: ENVIAR }) && enviar.mutate()}
        >
          {t(enviar.isPending ? 'enviando' : 'enviar')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
        <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
          {t('alEnviar')}{' '}
          <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            {comun('privacy')}
          </a>
        </p>
      </div>
    )
  }

  return (
    <main className="document-portal min-h-svh bg-background text-foreground">
      <div className="document-container">
        <header className="document-header">
          <img src={avoqadoLogo} alt={comun('brand')} className="document-logo" width="154" height="32" />
          <span className="document-private-label">
            <LockKeyhole className="size-3.5" aria-hidden="true" />
            {comun('privateSpace')}
          </span>
        </header>
        {contenido()}
        <footer className="document-footer">
          <LockKeyhole className="size-3.5" aria-hidden="true" />
          {comun('security')}
        </footer>
      </div>
    </main>
  )
}

function Documento(props: {
  documento: DocumentoDelNegocio
  maxBytes: number
  bloqueado: boolean
  subir: (archivo: File, avance: (porcentaje: number) => void) => Promise<unknown>
  alTerminar: () => Promise<unknown>
  alQuedarFuera: () => void
}) {
  const { documento, maxBytes, bloqueado } = props
  const { t } = useTranslation('publicDocuments', { keyPrefix: 'negocio' })
  const { t: comun } = useTranslation('publicDocuments')
  const [avance, setAvance] = useState(0)
  const [rechazado, setRechazado] = useState('')
  const carga = useMutation({
    mutationKey: SUBIR,
    mutationFn: async (archivo: File) => {
      setAvance(0)
      await props.subir(archivo, setAvance)
      // «Guardado» sale de lo que el SERVIDOR dice que tiene, no de aquí.
      await props.alTerminar()
    },
    networkMode: 'always',
    retry: false,
    onError: error => {
      const enviados = respuesta(error)?.data?.code === YA_ENVIADOS
      if (enviados) props.alQuedarFuera()
      if (enviados || yaNoSirve(error)) void props.alTerminar()
    },
  })
  const elegir = (archivo?: File) => {
    if (!archivo) return
    carga.reset()
    const muyGrande = archivo.size > maxBytes
    setRechazado(muyGrande || !archivo.size ? comun('invalidFile', { size: maxBytes / 1024 / 1024 }) : '')
    if (!muyGrande && archivo.size) carga.mutate(archivo)
  }
  const nombre = t(`documentos.${documento.key}.nombre`)
  const guardado = documento.estado === 'GUARDADO'
  const estatus = respuesta(carga.error)?.status ?? 0
  const permanente = estatus === 400
  // Un 429 también trae su razón («Van muchos archivos por hoy…»); lo demás es la conexión.
  const error =
    rechazado || (carga.isError && (([400, 429].includes(estatus) && respuesta(carga.error)?.data?.message) || t('errorAlSubir')))
  const apagado = bloqueado || carga.isPending
  return (
    <section className="document-requirement" aria-labelledby={`doc-${documento.key}`}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={`doc-${documento.key}`} className="document-file-heading">
          {nombre}
        </h2>
        <span className="document-required-label flex shrink-0 items-center gap-1">
          {guardado && <Check className="size-3" aria-hidden="true" />}
          {t(guardado ? 'guardado' : documento.estado === 'CAMBIAR' ? 'cambiar' : documento.opcional ? 'opcional' : 'falta')}
        </span>
      </div>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t(`documentos.${documento.key}.ayuda`)}</p>
      {carga.isPending && (
        <div className="mt-3" aria-live="polite">
          <p className="mb-2 break-words text-sm">
            {avance > 0 && avance < 100
              ? comun('uploading', { percent: avance })
              : comun(avance === 100 ? 'confirming' : 'uploadingUnknown')}
          </p>
          <Progress value={avance} aria-label={nombre} />
        </div>
      )}
      {error && (
        <div className="mt-3 text-sm" role="alert">
          <p className="text-destructive">{error}</p>
          {carga.isError && !permanente && (
            <Button
              type="button"
              variant="outline"
              className="mt-2 min-h-11"
              disabled={apagado}
              onClick={() => carga.mutate(carga.variables!)}
            >
              {comun('retry')}
            </Button>
          )}
        </div>
      )}
      {documento.editable && !carga.isPending && (
        <Label
          className={`document-upload mt-3 flex min-h-14 items-center gap-3 rounded-lg px-4 text-sm font-medium focus-within:ring-2 focus-within:ring-ring ${apagado ? 'opacity-50' : 'cursor-pointer'}`}
        >
          <span className="document-upload-icon">
            <Upload className="size-4" aria-hidden="true" />
          </span>
          {guardado ? (
            <span>
              {t('cambiarArchivo')}
              <span className="block text-xs font-normal text-muted-foreground">{t('cambiarReemplaza')}</span>
            </span>
          ) : (
            t('elegirArchivo')
          )}
          <input
            className="sr-only"
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            disabled={apagado}
            aria-label={comun('uploadLabel', { label: nombre })}
            onChange={evento => {
              elegir(evento.target.files?.[0])
              evento.target.value = ''
            }}
          />
        </Label>
      )}
    </section>
  )
}

export default function DocumentosDelNegocio({ liga }: { liga: string }) {
  return (
    <I18nextProvider i18n={i18n}>
      <Pagina liga={liga} />
    </I18nextProvider>
  )
}
