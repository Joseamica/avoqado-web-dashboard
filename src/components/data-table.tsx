import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga, type EstadoDeCarga } from '@/lib/falloDeCarga'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, ClickableTableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Settings2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import SearchBar from '@/components/search-bar'
import { cn } from '@/lib/utils'
import {
  ColumnDef,
  Row,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  PaginationState,
  RowSelectionState,
  VisibilityState,
  ColumnSizingState,
} from '@tanstack/react-table'
import { Dispatch, ReactNode, SetStateAction, useCallback, useEffect, useRef, useState, useMemo } from 'react'
import { DataTablePagination } from './pagination'
import TableSkeleton from './skeleton-table'

type DataTableProps<TData> = {
  data: TData[]
  rowCount: number
  columns: ColumnDef<TData, any>[]
  isLoading?: boolean
  /**
   * La consulta de la que salen las filas: si falla, la tabla lo dice en vez de «Sin resultados». Es obligatoria para que ninguna
   * tabla nueva se olvide. `null` si los datos no vienen de una consulta, o si la pantalla ya resuelve su propio fallo.
   */
  query: EstadoDeCarga | null
  /** Lo que explicó el SERVIDOR si la consulta dio «sin permiso» (403); sin él, el texto genérico. */
  motivoDelServidor?: string
  /** Qué decir cuando no hay filas, si «Sin resultados» no basta. */
  sinResultados?: string
  clickableRow?: (row: TData) => { to: string; state?: Record<string, any> }
  onRowClick?: (row: TData) => void
  pagination?: PaginationState
  setPagination?: Dispatch<SetStateAction<PaginationState>>
  showColumnCustomizer?: boolean
  tableId?: string
  // Search functionality
  enableSearch?: boolean
  searchPlaceholder?: string
  onSearch?: (searchTerm: string, data: TData[]) => TData[]
  /** Controlled search value (for server-side search). When provided, the internal search state is bypassed. */
  searchValue?: string
  /** Called when the search input changes. Use with searchValue for controlled/server-side search. */
  onSearchChange?: (value: string) => void
  // Row styling
  getRowClassName?: (row: TData) => string | undefined
  /** Enable sticky first column with shadow indicator on horizontal scroll (Stripe/Linear pattern) */
  stickyFirstColumn?: boolean
  /** Enable column resizing by dragging column borders */
  enableColumnResizing?: boolean
  /** Render expandable sub-content below a row. Return null/undefined to skip. */
  renderSubComponent?: (row: TData) => ReactNode | null | undefined
  /**
   * Stable id per row (e.g. `row => row.id`). Without it rows are keyed by POSITION: when a refetch reorders or removes rows, React
   * reuses a row's cells (an open popover or menu) for whatever row now sits there. Pass it whenever cells hold state.
   */
  getRowId?: (row: TData, index: number) => string
  /** Enable row selection with checkboxes */
  enableRowSelection?: boolean
  /** Callback with selected row data whenever selection changes */
  onRowSelectionChange?: (selectedRows: TData[]) => void
  /** Change this value to programmatically clear row selection (e.g., increment a counter) */
  clearSelectionTrigger?: number
  /** Optional content rendered on the left side of the toolbar row (filters, badges, etc.) */
  toolbarLeft?: ReactNode
  /** Optional content rendered on the right side of the toolbar row (next to the column customizer) */
  toolbarRight?: ReactNode
  /** Hide the built-in pagination footer (use when rendering infinite scroll / custom load-more controls below the table) */
  hidePagination?: boolean
  /** Most rows per page the backend accepts for this list; the selector offers nothing above it. */
  maxPageSize?: number
  /** Optional content rendered directly below the table (replaces the pagination footer when hidePagination is true) */
  footer?: ReactNode
  /** Optional content rendered as a Chrome-style tab attached to the top-right edge of the table border */
  tableTab?: ReactNode
  /** Optional content rendered as a Chrome-style tab attached to the top-LEFT edge of the table border. Expands toward the right tab. */
  tableTabLeft?: ReactNode
}

/**
 * Pinta una celda o un encabezado. `flexRender` usa la función de la columna como componente: si la pantalla rearma sus columnas al
 * repintarse (basta un aviso que se va), React vuelve a montar todas las celdas y se cierra el menú abierto (hz:c222f6db:D5).
 */
function Pintar<TContexto extends object>({ que, contexto }: { que: unknown; contexto: TContexto }) {
  return typeof que === 'function' ? que(contexto) : flexRender(que as ReactNode, contexto)
}

/** Fuera del componente para no estrenarse en cada pintada. */
const idDelRegistro = (fila: unknown) => (fila as { id: string }).id

function DataTable<TData>({
  data,
  rowCount: _rowCount,
  columns,
  isLoading = false,
  query,
  motivoDelServidor,
  sinResultados,
  clickableRow,
  onRowClick,
  pagination,
  setPagination,
  showColumnCustomizer = false,
  tableId,
  enableSearch = false,
  searchPlaceholder,
  onSearch,
  searchValue,
  onSearchChange,
  getRowClassName,
  stickyFirstColumn = false,
  enableColumnResizing = false,
  renderSubComponent,
  getRowId,
  enableRowSelection: enableRowSelectionProp = false,
  onRowSelectionChange: onRowSelectionChangeProp,
  clearSelectionTrigger,
  toolbarLeft,
  toolbarRight,
  hidePagination = false,
  maxPageSize,
  footer,
  tableTab,
  tableTabLeft,
}: DataTableProps<TData>) {
  // MUST call ALL hooks at the very top, before ANY conditional logic or returns
  const { t } = useTranslation()
  const { t: tCommon } = useTranslation('common')

  // Row selection state to prevent React Table errors
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(() => {
    if (!tableId) return {}
    try {
      const raw = localStorage.getItem(`table:visibility:${tableId}`)
      return raw ? (JSON.parse(raw) as VisibilityState) : {}
    } catch {
      return {}
    }
  })

  // Column sizing state with localStorage persistence
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>(() => {
    if (!tableId || !enableColumnResizing) return {}
    try {
      const raw = localStorage.getItem(`table:sizing:${tableId}`)
      return raw ? (JSON.parse(raw) as ColumnSizingState) : {}
    } catch {
      return {}
    }
  })

  // Drag-to-select: hold mousedown on checkbox column and drag to select multiple rows
  const dragRef = useRef<{ active: boolean; startIdx: number; selectValue: boolean }>({
    active: false,
    startIdx: -1,
    selectValue: true,
  })

  const handleDragStart = useCallback((rowIndex: number, isCurrentlySelected: boolean) => {
    dragRef.current = { active: true, startIdx: rowIndex, selectValue: !isCurrentlySelected }
  }, [])

  // Drag works with positions in `data`; the selection is keyed by row id (the position itself when there is no getRowId).
  const rowIdAt = useRef<(index: number) => string>(index => String(index))

  const handleDragEnter = useCallback((rowIndex: number) => {
    if (!dragRef.current.active) return
    const { startIdx, selectValue } = dragRef.current
    const min = Math.min(startIdx, rowIndex)
    const max = Math.max(startIdx, rowIndex)
    setRowSelection(prev => {
      const next = { ...prev }
      for (let i = min; i <= max; i++) {
        if (selectValue) {
          next[rowIdAt.current(i)] = true
        } else {
          delete next[rowIdAt.current(i)]
        }
      }
      return next
    })
  }, [])

  const handleDragEnd = useCallback(() => {
    dragRef.current.active = false
  }, [])

  // Global mouseup listener to end drag even if mouse leaves the table
  useEffect(() => {
    if (!enableRowSelectionProp) return
    const onMouseUp = () => { dragRef.current.active = false }
    window.addEventListener('mouseup', onMouseUp)
    return () => window.removeEventListener('mouseup', onMouseUp)
  }, [enableRowSelectionProp])

  // Search state (internal, used when not controlled via searchValue/onSearchChange)
  const [internalSearchTerm, setInternalSearchTerm] = useState('')
  const isControlledSearch = searchValue !== undefined
  const currentSearchTerm = isControlledSearch ? searchValue : internalSearchTerm
  const handleSearchChange = isControlledSearch
    ? (onSearchChange || (() => {}))
    : setInternalSearchTerm

  // Internal pagination state (used when pagination/setPagination not provided)
  const [internalPagination, setInternalPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 20,
  })

  // Filter data based on search (only for client-side/uncontrolled search)
  const filteredData = useMemo(() => {
    if (!enableSearch || isControlledSearch || !currentSearchTerm || !onSearch) {
      return data || []
    }
    return onSearch(currentSearchTerm, data || [])
  }, [enableSearch, isControlledSearch, currentSearchTerm, onSearch, data])

  // Con celdas que ya no se vuelven a montar, la llave debe ser el registro y no su lugar: si la lista cambia de orden, un menú abierto
  // pasaría a otro renglón. Sin `getRowId` se usa el `id` del registro, si todos traen uno distinto.
  const llavePorId = useMemo(() => {
    const ids = filteredData.map(fila => (fila as { id?: unknown } | null)?.id)
    return ids.every(id => typeof id === 'string') && new Set(ids).size === ids.length
  }, [filteredData])
  const llaveDe = (row: Row<TData>) => (!getRowId && llavePorId ? idDelRegistro(row.original) : row.id)
  // Lo marcado con las casillas también va por registro: así una lista que se relee sola no lo pierde ni lo pasa a otro renglón.
  const idDeFila = getRowId ?? (enableRowSelectionProp && llavePorId ? idDelRegistro : undefined)
  useEffect(() => {
    rowIdAt.current = index => (idDeFila ? idDeFila(filteredData[index], index) : String(index))
  }, [filteredData, idDeFila])

  // Prepend checkbox column when row selection is enabled
  const allColumns = useMemo<ColumnDef<TData, any>[]>(() => {
    if (!enableRowSelectionProp) return columns
    const selectColumn: ColumnDef<TData, any> = {
      id: 'select',
      header: ({ table: tbl }) => {
        const isAllSelected = tbl.getIsAllPageRowsSelected()
        const isSomeSelected = tbl.getIsSomePageRowsSelected()
        return (
          <div className="flex items-center justify-center">
            <Checkbox
              checked={isAllSelected ? true : isSomeSelected ? 'indeterminate' : false}
              onCheckedChange={value => tbl.toggleAllPageRowsSelected(!!value)}
              aria-label="Select all"
              className="translate-y-[2px]"
            />
          </div>
        )
      },
      cell: ({ row }) => (
        <div
          className="flex items-center justify-center -mx-4 -my-3 px-4 py-3 cursor-pointer select-none"
          onClick={e => { e.stopPropagation(); e.preventDefault() }}
          onMouseDown={e => {
            e.stopPropagation()
            e.preventDefault()
            row.toggleSelected(!row.getIsSelected())
            handleDragStart(row.index, row.getIsSelected())
          }}
          onMouseEnter={() => handleDragEnter(row.index)}
          onMouseUp={handleDragEnd}
        >
          <Checkbox
            checked={row.getIsSelected()}
            tabIndex={-1}
            aria-label="Select row"
            className="translate-y-[2px] pointer-events-none"
          />
        </div>
      ),
      size: 40,
      enableSorting: false,
      enableHiding: false,
      enableResizing: false,
    }
    return [selectColumn, ...columns]
  }, [columns, enableRowSelectionProp])

  // Al cambiar los datos (se releen, otro filtro, otra página) sigue marcado sólo lo que sigue en la lista. El objeto nuevo hace que
  // `onRowSelectionChange` avise con los datos nuevos. Sin id por fila la posición ya es otra fila: se limpia.
  useEffect(() => {
    const vivos = new Set(idDeFila ? filteredData.map((fila, i) => idDeFila(fila, i)) : [])
    setRowSelection(antes => Object.fromEntries(Object.entries(antes).filter(([id]) => vivos.has(id))))
    // El arrastre a medias iba por posición, y las posiciones ya son otras.
    dragRef.current.active = false
    // Sólo con datos nuevos: un `getRowId` escrito en línea se estrena en cada pintada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredData])

  // Clear selection when parent triggers it
  useEffect(() => {
    if (clearSelectionTrigger !== undefined) setRowSelection({})
  }, [clearSelectionTrigger])

  // Notify parent of selection changes
  const handleRowSelectionChange = useCallback(
    (updater: RowSelectionState | ((old: RowSelectionState) => RowSelectionState)) => {
      setRowSelection(updater)
    },
    [],
  )

  // Use external pagination if provided, otherwise use internal state
  const currentPagination = pagination || internalPagination
  const currentSetPagination = setPagination || setInternalPagination

  const table = useReactTable({
    data: filteredData,
    columns: allColumns,
    state: {
      pagination: currentPagination,
      rowSelection,
      columnVisibility,
      columnSizing,
    },
    onPaginationChange: currentSetPagination,
    onRowSelectionChange: handleRowSelectionChange,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnSizingChange: setColumnSizing,
    manualPagination: !!setPagination, // Use manual pagination when pagination state is controlled externally
    rowCount: _rowCount, // Total number of rows for server-side pagination
    getCoreRowModel: getCoreRowModel(),
    getRowId: idDeFila,
    defaultColumn: {
      size: 150, // Default column width
      minSize: 50, // Minimum column width when resizing
      maxSize: 500, // Maximum column width when resizing
    },
    // Column resizing configuration
    enableColumnResizing,
    columnResizeMode: 'onChange', // 'onChange' for live resize, 'onEnd' for resize on mouse up
    debugTable: false, // Disable debug mode to prevent console errors
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    sortDescFirst: true, //sort by all columns in descending order first (default is ascending for string columns and descending for number columns)
    getPaginationRowModel: getPaginationRowModel(),
    enableRowSelection: enableRowSelectionProp,
  })

  // Notify parent when selection changes
  useEffect(() => {
    if (!onRowSelectionChangeProp) return
    const selectedRows = table.getSelectedRowModel().rows.map(row => row.original)
    onRowSelectionChangeProp(selectedRows)
  }, [rowSelection, onRowSelectionChangeProp, table])

  // Persist visibility per tableId
  useEffect(() => {
    if (!tableId) return
    try {
      localStorage.setItem(`table:visibility:${tableId}`, JSON.stringify(columnVisibility))
    } catch {
      /* Intentionally ignore localStorage write errors (e.g., Safari private mode or quota exceeded) */
    }
  }, [tableId, columnVisibility])

  // Persist column sizing per tableId
  useEffect(() => {
    if (!tableId || !enableColumnResizing) return
    try {
      localStorage.setItem(`table:sizing:${tableId}`, JSON.stringify(columnSizing))
    } catch {
      /* Intentionally ignore localStorage write errors */
    }
  }, [tableId, enableColumnResizing, columnSizing])

  // Handle case where there's no data yet
  const hasRows = table.getRowModel() && table.getRowModel().rows && table.getRowModel().rows.length > 0
  // Lo leído sigue valiendo aunque falle la recarga: una lista vacía de verdad sigue diciendo «sin resultados», con su aviso.
  const yaLeida = (query as { data?: unknown } | null | undefined)?.data !== undefined || data.length > 0

  // Cargar o reintentar sólo pone a esperar el cuerpo: el buscador, los filtros y las pestañas siguen donde estaban.
  const controles = (
    <>
      {/* Toolbar - Only render if has content */}
      {(enableSearch || showColumnCustomizer || toolbarLeft || toolbarRight) && (
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Bar */}
            {enableSearch && <SearchBar value={currentSearchTerm} onChange={handleSearchChange} placeholder={searchPlaceholder || t('search')} />}
            {toolbarLeft}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {toolbarRight}
            {/* Column Customizer */}
            {showColumnCustomizer && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="default" className="gap-2">
                    <Settings2 className="h-4 w-4" /> {t('customize_columns')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56" sideOffset={5}>
                  {table
                    .getAllLeafColumns()
                    .filter(col => col.getCanHide())
                    .map(col => (
                      <DropdownMenuCheckboxItem
                        key={col.id}
                        className="capitalize"
                        checked={col.getIsVisible()}
                        onCheckedChange={val => col.toggleVisibility(!!val)}
                      >
                        {(col.columnDef as any)?.meta?.label ??
                          (typeof col.columnDef.header === 'string' ? (col.columnDef.header as string) : col.id)}
                      </DropdownMenuCheckboxItem>
                    ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      )}
      <AvisoDeCarga query={query} hayDatos={yaLeida} motivoDelServidor={motivoDelServidor} />
      {(tableTab || tableTabLeft) && (
        // `@container`: en una caja angosta (celular) los filtros van en su propio recuadro, arriba, y bajan de renglón si no caben.
        <div className="@container relative z-10">
          <div className="flex flex-col gap-2 @4xl:flex-row @4xl:items-end @4xl:justify-between">
            {tableTabLeft ? (
              <div
                className={cn(
                  'relative z-10 flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-border bg-background px-2 py-1.5 @4xl:-mb-px @4xl:ml-6 @4xl:flex-1 @4xl:flex-nowrap @4xl:rounded-b-none @4xl:border-b-0',
                  !tableTab && 'mb-2',
                )}
              >
                {tableTabLeft}
              </div>
            ) : (
              <div className="hidden @4xl:block" />
            )}
            {tableTab && (
              <div className="relative z-10 -mb-px mr-6 flex shrink-0 items-center gap-1 self-end rounded-t-xl border border-b-0 border-border bg-background px-2 py-1.5">
                {tableTab}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )

  if (isLoading) {
    return (
      <>
        {controles}
        <TableSkeleton columns={columns.length} rows={currentPagination.pageSize} />
      </>
    )
  }

  return (
    <>
      {controles}
      <Table
        containerClassName="mb-4 rounded-xl border border-border bg-background overflow-hidden"
        className="table-sticky"
        stickyFirstColumn={stickyFirstColumn}
        style={enableColumnResizing ? { width: table.getCenterTotalSize(), tableLayout: 'fixed' } : undefined}
      >
        {/* <TableCaption>{t('dashboard.tableTexts.paymentsList')}</TableCaption> */}
        <TableHeader className="sticky top-0 z-10 bg-muted dark:bg-[#262626] text-muted-foreground">
          {table.getHeaderGroups().map(headerGroup => (
            <TableRow key={headerGroup.id} className="border-border">
              {headerGroup.headers.map(header => {
                const canResize = enableColumnResizing && header.column.getCanResize()
                return (
                  <TableHead
                    key={header.id}
                    className="px-4 py-3 font-medium first:rounded-tl-xl last:rounded-tr-xl relative group"
                    style={{
                      width: enableColumnResizing ? header.getSize() : undefined,
                    }}
                  >
                    {header.isPlaceholder ? null : <Pintar que={header.column.columnDef.header} contexto={header.getContext()} />}

                    {/* Column resize handle - visible line at column edge */}
                    {canResize && (
                      <div
                        onMouseDown={header.getResizeHandler()}
                        onTouchStart={header.getResizeHandler()}
                        onDoubleClick={() => header.column.resetSize()}
                        className={`
                          absolute right-0 top-1/2 -translate-y-1/2 h-4 w-[3px] rounded-full
                          cursor-col-resize select-none touch-none transition-all duration-150
                          ${
                            header.column.getIsResizing()
                              ? 'bg-primary h-full rounded-none'
                              : 'bg-border/60 hover:bg-primary/70 hover:h-6 group-hover:bg-border'
                          }
                        `}
                        title={tCommon('doubleClickToReset', 'Double-click to reset')}
                      />
                    )}
                  </TableHead>
                )
              })}
            </TableRow>
          ))}
        </TableHeader>
        {hasRows ? (
          table.getRowModel().rows.map(row => {
            const customRowClass = getRowClassName?.(row.original) || ''
            const subContent = renderSubComponent?.(row.original)
            // When selection mode is active (any row selected) and row selection is enabled,
            // clicking anywhere on the row toggles selection instead of navigating.
            // This prevents accidental navigation when users miss the small checkbox target.
            const isSelectionModeActive = enableRowSelectionProp && Object.keys(rowSelection).length > 0
            if (clickableRow && !isSelectionModeActive) {
              const { to, state } = clickableRow(row.original)
              return (
                <TableBody key={llaveDe(row)}>
                  <ClickableTableRow
                    data-state={row.getIsSelected() && 'selected'}
                    to={to}
                    state={state}
                    className={`bg-background border-border ${row.getIsSelected() ? 'bg-primary/5 dark:bg-primary/10' : ''} ${customRowClass}`}
                    onMouseEnter={() => handleDragEnter(row.index)}
                  >
                    {row.getVisibleCells().map(cell => (
                      <TableCell
                        key={cell.column.id}
                        className="px-4 py-3"
                        style={{
                          width: enableColumnResizing ? cell.column.getSize() : undefined,
                        }}
                      >
                        <Pintar que={cell.column.columnDef.cell} contexto={cell.getContext()} />
                      </TableCell>
                    ))}
                  </ClickableTableRow>
                </TableBody>
              )
            }

            return (
              <TableBody key={llaveDe(row)} className={subContent ? 'group' : undefined}>
                <TableRow
                  data-state={row.getIsSelected() && 'selected'}
                  className={`bg-background border-border ${row.getIsSelected() ? 'bg-primary/5! dark:bg-primary/10!' : 'data-[state=selected]:bg-background'} ${
                    onRowClick || isSelectionModeActive ? 'cursor-pointer transition-colors hover:bg-muted/30' : 'hover:bg-background'
                  } ${subContent ? 'group-hover:bg-muted/30' : ''} ${customRowClass}`}
                  onClick={() => {
                    if (isSelectionModeActive) {
                      row.toggleSelected(!row.getIsSelected())
                    } else {
                      onRowClick?.(row.original)
                    }
                  }}
                  onMouseEnter={() => handleDragEnter(row.index)}
                >
                  {row.getVisibleCells().map(cell => (
                    <TableCell
                      key={cell.column.id}
                      className="px-4 py-3"
                      style={{
                        width: enableColumnResizing ? cell.column.getSize() : undefined,
                      }}
                    >
                      <Pintar que={cell.column.columnDef.cell} contexto={cell.getContext()} />
                    </TableCell>
                  ))}
                </TableRow>
                {subContent && (
                  <TableRow className="bg-background border-border group-hover:bg-muted/30">
                    <TableCell colSpan={allColumns.length} className="p-0">
                      {subContent}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            )
          })
        ) : falloDeCarga(query) && !yaLeida ? null : (
          <TableBody>
            <TableRow>
              <TableCell colSpan={allColumns.length} className={`h-10 text-center text-muted-foreground`}>
                {sinResultados ?? t('no_results')}
              </TableCell>
            </TableRow>
          </TableBody>
        )}
      </Table>
      {footer}
      {!hidePagination && <DataTablePagination table={table} ocultarConteo={falloDeCarga(query) && !yaLeida} maxPageSize={maxPageSize} />}
    </>
  )
}
export default DataTable
