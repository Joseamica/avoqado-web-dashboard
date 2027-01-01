import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { z } from 'zod'
import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { Contacto, NombreRepetido, useContacto } from '@/components/ContactoOculto'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAccess } from '@/hooks/use-access'
import { useDebounce } from '@/hooks/useDebounce'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { conTope } from '@/lib/lecturaVieja'
import { nombreCompleto } from '@/lib/nombreCompleto'
import customerService from '@/services/customer.service'
import type { PaymentLinkCustomer } from '@/services/paymentLink.service'
import { CountryCodePicker, DEFAULT_COUNTRY, type Country } from '@/pages/PaymentLinks/CountryCodePicker'
import { customerPhoneNumber } from '@/pages/PaymentLinks/stored-customer-phone'

interface Props {
  venueId: string
  selected: PaymentLinkCustomer | null
  onChange: (customer: PaymentLinkCustomer | null) => void
  readOnly?: boolean
  /** Con uno ya elegido sólo se ve él: «Cambiar cliente» (`change`) abre y cierra la búsqueda. Sin esto, la lista se queda y él se quita (`remove`). */
  seCierraAlElegir?: boolean
  onBusyChange: (busy: boolean) => void
  /** Hay un cliente nuevo a medio escribir a la vista: guardar ahora se iría con el que ya estaba elegido, o sin ninguno. */
  onPendienteChange?: (pendiente: boolean) => void
  /** Va junto a ese alta: qué falta para seguir. */
  avisoDelAlta?: ReactNode
  /** Los textos los pone cada pantalla: aquí sólo se pide su llave (`search`, `new`, `chooseExisting`…). */
  texto: (llave: string, datos?: Record<string, unknown>) => string
  /** `<idPrefix>-search`, `-name`, `-email` y `-phone`. */
  idPrefix: string
  /** `data-tour`: `<tour>-search`, `-new`, `-create`, `-name`, `-email`, `-phone` y `-save`. */
  tour: string
}

/**
 * Buscar un cliente o darlo de alta ahí mismo: en un encargo y en una liga de pago. Un alta que se cortó no se repite a ciegas: se busca, y sólo se
 * elige si hay una única ficha con justo esos datos.
 */
export function SelectorDeCliente({
  venueId,
  selected,
  onChange,
  readOnly,
  seCierraAlElegir,
  onBusyChange,
  onPendienteChange,
  avisoDelAlta,
  texto,
  idPrefix,
  tour,
}: Props) {
  const { ambosOcultos, correo, telefono, nombre } = useContacto()
  const { can } = useAccess()
  const queryClient = useQueryClient()
  const canRead = can('customers:read')
  const canCreate = canRead && can('customers:create')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounce(search, 300)
  const [page, setPage] = useState(1)
  const [newCustomer, setNewCustomer] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  /** Se quiso dar de alta y ya existía: a quién se eligió, y con cuál de sus datos se encontró. */
  const [yaEra, setYaEra] = useState<{ id: string; llave: 'phoneTaken' | 'emailTaken' } | null>(null)
  const [cambiando, setCambiando] = useState(false)
  const cerrada = !!seCierraAlElegir && !!selected && !cambiando
  const pendiente = newCustomer && !cerrada && [name, email, phone].some(v => v.trim())
  useEffect(() => {
    onPendienteChange?.(pendiente)
    return () => onPendienteChange?.(false)
  }, [pendiente, onPendienteChange])
  const inFlight = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // Al elegir, lo que tenía el foco se va con la lista: pasa a «Cambiar cliente».
  const botonCambiar = useRef<HTMLButtonElement>(null)
  const acabaDeElegir = useRef(false)
  useEffect(() => {
    if (acabaDeElegir.current) botonCambiar.current?.focus()
    acabaDeElegir.current = false
  })
  const elegir = (customer: PaymentLinkCustomer, llave?: 'phoneTaken' | 'emailTaken') => {
    acabaDeElegir.current = true
    setYaEra(llave ? { id: customer.id, llave } : null)
    setCambiando(false)
    onChange(customer)
    setNewCustomer(false)
    // Junto con el cliente: si se avisara hasta el efecto, un clic en ese instante se perdería como «alta a medias».
    onPendienteChange?.(false)
    // La siguiente alta empieza en blanco, también su país.
    setName('')
    setEmail('')
    setPhone('')
    setCountry(DEFAULT_COUNTRY)
  }

  const customers = useQuery({
    queryKey: ['customers', venueId, 'payment-link-picker', debouncedSearch, page],
    queryFn: () => customerService.getCustomers(venueId, { page, pageSize: 20, search: debouncedSearch }),
    enabled: !!venueId && canRead && !readOnly,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: 1,
    refetchOnWindowFocus: false,
  })

  async function saveCustomer() {
    if (inFlight.current || !canCreate) return
    const fullPhone = phone.trim() ? customerPhoneNumber(phone, country) : null
    const data = {
      ...(name.trim() ? { firstName: name.trim() } : {}),
      ...(email.trim() ? { email: email.trim().toLowerCase() } : {}),
      ...(fullPhone ? { phone: fullPhone } : {}),
    }
    if (
      (!data.email && !data.phone) ||
      (data.email && !z.string().email().safeParse(data.email).success) ||
      (phone.trim() && !fullPhone) ||
      name.trim().length > 50
    ) {
      setError('invalidContact')
      return
    }
    inFlight.current = true
    setBusy(true)
    onBusyChange(true)
    setError('')
    try {
      const result = await customerService.createCustomer(venueId, data)
      queryClient.invalidateQueries({ queryKey: ['customers', venueId] })
      queryClient.invalidateQueries({ queryKey: ['customers-pending-balance-count', venueId] })
      if (!alive.current) return
      elegir(result.customer)
    } catch (err) {
      if (!alive.current) return
      const status = (err as { response?: { status?: number } }).response?.status
      if (status === undefined || status === 400 || status === 409) {
        try {
          // Con tope: un SERVIDOR mudo dejaría apagados los botones sin fin. Sin saber es lo mismo que no poder buscar.
          const matches = await conTope(customerService.getCustomers(venueId, { page: 1, pageSize: 20, search: data.email || data.phone }))
          if (!alive.current) return
          if (!matches) return setError('createFailed')
          // Un dato oculto no se puede comparar aquí: si sólo se escribió ése, vale lo que encontró el SERVIDOR (busca exacto; hz:e255fb63:D1).
          const exact = matches.data.filter(
            c =>
              c.active === true &&
              (!data.email || c.email?.trim().toLowerCase() === data.email || (c.contactoOculto?.correo && !data.phone)) &&
              (!data.phone || c.phone?.replace(/\D/g, '') === data.phone.replace(/\D/g, '') || (c.contactoOculto?.telefono && !data.email)),
          )
          // A truncated page cannot prove uniqueness. Ask the operator instead.
          if (exact.length === 1 && !matches.meta.searchCapped && matches.meta.totalCount <= matches.data.length) {
            // Sin respuesta y con el nombre que se escribió, es la que acaba de nacer: no «ya era» de nadie.
            const esLaNueva = status === undefined && nombreCompleto(exact[0]) === (data.firstName ?? '')
            elegir(exact[0], esLaNueva ? undefined : data.phone ? 'phoneTaken' : 'emailTaken')
            return
          }
          setSearch(data.email || data.phone || '')
          setPage(1)
          setError('chooseExisting')
        } catch {
          if (alive.current) setError('createFailed')
        }
      } else {
        setError('createFailed')
      }
    } finally {
      inFlight.current = false
      if (alive.current) {
        setBusy(false)
        onBusyChange(false)
      }
    }
  }

  if (!canRead) return <p className="text-sm text-muted-foreground">{texto('noReadPermission')}</p>
  return (
    <>
      {selected && (
        <div className="space-y-1 rounded-lg bg-muted p-3" data-testid="selected-customer">
          <p className="font-medium">{nombre(selected)}</p>
          <div className="text-sm text-muted-foreground">
            <Contacto de={selected} />
          </div>
          {!readOnly &&
            (seCierraAlElegir ? (
              <Button
                ref={botonCambiar}
                type="button"
                variant="outline"
                size="sm"
                className="mt-1"
                disabled={busy}
                aria-expanded={cambiando}
                onClick={() => setCambiando(!cambiando)}
                data-tour={`${tour}-change`}
              >
                {texto('change')}
              </Button>
            ) : (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onChange(null)}>
                {texto('remove')}
              </Button>
            ))}
        </div>
      )}
      {selected && yaEra?.id === selected.id && (
        <p role="status" className="text-sm">
          {texto(yaEra.llave, { name: nombre(selected) })}
        </p>
      )}
      {readOnly ? (
        <p className="text-sm text-muted-foreground">{texto(selected ? 'readOnly' : 'none')}</p>
      ) : cerrada ? null : (
        <>
          <div className="space-y-2">
            <Label htmlFor={`${idPrefix}-search`}>{texto('search')}</Label>
            <Input
              id={`${idPrefix}-search`}
              data-tour={`${tour}-search`}
              disabled={busy}
              value={search}
              onChange={e => {
                setSearch(e.target.value)
                setPage(1)
              }}
              className="h-12 text-base"
            />
          </div>
          <div aria-live="polite" aria-busy={customers.isFetching} className="space-y-2">
            {customers.data === undefined && falloDeCarga(customers) ? (
              <div role="alert">
                <p>{texto('loadFailed')}</p>
                <BotonReintentar query={customers} />
              </div>
            ) : customers.data === undefined ? (
              <p>{texto('loading')}</p>
            ) : (
              <>
                <AvisoDeCarga query={customers} hayDatos />
                {customers.data?.data.length === 0 && (
                  <p className="text-sm text-muted-foreground">{texto(debouncedSearch ? 'noResults' : 'empty')}</p>
                )}
                <div className="max-h-56 space-y-2 overflow-y-auto">
                  {customers.data?.data.map(customer => (
                    <Button
                      key={customer.id}
                      type="button"
                      variant="outline"
                      className="h-auto w-full justify-start whitespace-normal p-3 text-left"
                      disabled={busy || customer.active !== true || customers.isPlaceholderData}
                      aria-pressed={selected?.id === customer.id}
                      onClick={() => {
                        elegir(customer)
                        setError('')
                      }}
                    >
                      <span>
                        <span className="block font-medium">{nombre(customer)}</span>
                        <span className="block text-xs text-muted-foreground">
                          {ambosOcultos(customer) || [correo(customer), telefono(customer)].filter(Boolean).join(' · ')}
                          {customer.active !== true && ` · ${texto('inactive')}`}
                        </span>
                        <NombreRepetido de={customer} />
                      </span>
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    {texto('total', {
                      count: customers.data?.meta.totalMatches ?? customers.data?.meta.totalCount ?? 0,
                      page,
                      pages: Math.max(1, customers.data?.meta.totalPages ?? 1),
                    })}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || page <= 1 || customers.isFetching}
                      onClick={() => setPage(p => p - 1)}
                    >
                      {texto('previous')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || !customers.data?.meta.hasNextPage || customers.isFetching}
                      onClick={() => setPage(p => p + 1)}
                    >
                      {texto('next')}
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
          {customers.data?.meta.searchCapped && (
            <p className="text-sm text-muted-foreground">{texto('searchCapped', { count: customers.data.meta.totalCount })}</p>
          )}
          {canCreate ? (
            <Button type="button" variant="outline" data-tour={`${tour}-new`} disabled={busy} onClick={() => setNewCustomer(!newCustomer)}>
              {texto(newCustomer ? 'cancelNew' : 'new')}
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">{texto('noCreatePermission')}</p>
          )}
          {newCustomer && (
            <fieldset disabled={busy} className="space-y-3" data-tour={`${tour}-create`}>
              <div>
                <Label htmlFor={`${idPrefix}-name`}>{texto('name')}</Label>
                <Input
                  id={`${idPrefix}-name`}
                  data-tour={`${tour}-name`}
                  maxLength={50}
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor={`${idPrefix}-email`}>{texto('email')}</Label>
                <Input
                  id={`${idPrefix}-email`}
                  data-tour={`${tour}-email`}
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor={`${idPrefix}-phone`}>{texto('phone')}</Label>
                <div className="flex gap-2">
                  <CountryCodePicker value={country} onChange={setCountry} disabled={busy} />
                  <Input
                    id={`${idPrefix}-phone`}
                    data-tour={`${tour}-phone`}
                    type="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                  />
                </div>
              </div>
              <Button type="button" data-tour={`${tour}-save`} onClick={saveCustomer} disabled={busy}>
                {texto(busy ? 'saving' : 'save')}
              </Button>
              {avisoDelAlta}
            </fieldset>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {texto(error)}
            </p>
          )}
        </>
      )}
    </>
  )
}
