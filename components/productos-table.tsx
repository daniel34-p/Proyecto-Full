'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/lib/auth-context';
import { formatearCostoReal } from '@/lib/encryption';
import { BarcodeDisplay } from '@/components/barcode-display';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MoreVertical, Edit, Printer, Trash2, ChevronLeft, ChevronRight, X, Building2, Loader2, Power, PowerOff, CheckCircle2, XCircle, ListRestart, RefreshCw } from 'lucide-react';
import { getCentroCostoColor } from '@/lib/centro-costo-colors';

interface Producto {
  id: string;
  proveedor: string;
  referencia: string;
  producto: string;
  cantidad: number;
  cantidadDanada: number;
  unidades: string;
  seccion?: string;
  costo: string;
  costoReal: number;
  precioVenta: string;
  codigo: string;
  codigoBarras: string;
  embalaje?: string;
  anioInventario: number;
  createdAt: string;
  // Cuándo se registró el último movimiento de inventario relevante (ver
  // ultimoConteoAt en schema.prisma) - null si nunca tuvo uno.
  ultimoConteoAt?: string | null;
  // Qué tipo fue ese último movimiento ('conteo' | 'conteo_igual' | 'suma'
  // | 'resta') - ver ultimoMovimientoTipo en schema.prisma.
  ultimoMovimientoTipo?: string | null;
  centroCosto?: {
    id: string;
    nombre: string;
  };
  creadoPor?: {
    nombre: string;
    email: string;
    rol: string;
  };
  editadoPor?: {
    nombre: string;
    email: string;
    rol: string;
  };
}

interface OpcionesFiltro {
  proveedores: string[];
  unidades: string[];
  secciones: string[];
  // Nombres únicos (no cuentas): si la misma persona tiene dos cuentas con
  // el mismo nombre, aparece una sola vez - el filtro (ver filtros.creadoPorId
  // y app/api/productos/route.ts) junta todas las cuentas que comparten ese
  // nombre.
  creadores: string[];
  centrosCosto: { id: string; nombre: string }[];
}

interface Paginacion {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  // Solo vienen cuando el filtro "Usuario" está activo (ver
  // app/api/productos/route.ts) - cuántos de los productos filtrados
  // creó esa persona y cuántos editó por última vez.
  totalCreados?: number;
  totalEditados?: number;
}

interface Filtros {
  search: string;
  proveedor: string;
  unidades: string;
  seccion: string;
  creadoPorId: string;
  centroCostoId: string;
  estado: string; // 'activos' | 'inactivos' | 'todos'
  cantidad: string; // 'con' | 'sin' | 'todos'
}

interface ProductosTableProps {
  productos: Producto[]; // Solo la página actual (ya viene filtrada/paginada del servidor)
  onDelete: (id: string) => void;
  onEdit: (producto: Producto) => void;
  onMarcarActualizado: (id: string, actualizar: boolean) => void;
  // Acción masiva (opcional - no todas las pantallas la ofrecen, p.ej. la
  // vista de asesor no la recibe): marca como pendientes todos los
  // productos con cantidad 0 del centro de costo que esté en pantalla.
  onMarcarPendientesMasivo?: () => void | Promise<void>;
  // Acción masiva, SOLO SuperAdmin (a diferencia de onMarcarPendientesMasivo,
  // que también permite admin): deja en rojo TODOS los productos del centro
  // en pantalla que sigan en el año actual, sin importar su cantidad - ver
  // app/api/productos/iniciar-inventario-anual/route.ts. Pensada para
  // arrancar deliberadamente un nuevo ciclo de inventario, en vez de dejar
  // que el simple paso del calendario lo vaya mostrando en rojo solo.
  onIniciarInventarioAnual?: () => void | Promise<void>;
  // Opcional - vuelve a pedir la lista de productos (misma página y
  // filtros actuales) sin recargar toda la pantalla. Si no se pasa, el
  // botón de refrescar no se muestra.
  onRefresh?: () => void | Promise<void>;
  loading: boolean;
  filtros: Filtros;
  onFiltrosChange: (filtros: Partial<Filtros>) => void;
  onLimpiarFiltros: () => void;
  opciones: OpcionesFiltro;
  paginacion: Paginacion;
  onPageChange: (page: number) => void;
}

// Si el último movimiento fue "hoy" (día calendario local) se calcula al
// vuelo comparando contra la fecha actual, nunca se guarda como booleano -
// así la etiqueta se "apaga" sola al cambiar de día, sin ningún job ni
// limpieza manual.
function esDeHoy(fecha?: string | null): boolean {
  if (!fecha) return false;
  const d = new Date(fecha);
  const ahora = new Date();
  return (
    d.getFullYear() === ahora.getFullYear() &&
    d.getMonth() === ahora.getMonth() &&
    d.getDate() === ahora.getDate()
  );
}

// Pequeña etiqueta de color para marcar, en la propia tabla, qué le pasó a
// un producto HOY: lo editaron ("Actualizar Producto"/"Actualizar e
// Imprimir"), le sumaron cantidad o le descontaron cantidad - ver
// ultimoConteoAt/ultimoMovimientoTipo en schema.prisma. Un producto sin
// ultimoMovimientoTipo (dato de antes de que existiera este campo) se trata
// como 'conteo', que es la única etiqueta que existía entonces.
type EtiquetaMovimiento = { texto: string; clase: string };

function etiquetasMovimiento(producto: Pick<Producto, 'ultimoConteoAt' | 'ultimoMovimientoTipo'>): EtiquetaMovimiento[] {
  if (!esDeHoy(producto.ultimoConteoAt)) return [];
  const tipo = producto.ultimoMovimientoTipo || 'conteo';

  const HOY: EtiquetaMovimiento = {
    texto: 'HOY',
    clase: 'bg-red-100 text-red-700 border-red-300',
  };
  const SUMO: EtiquetaMovimiento = {
    texto: 'SUMÓ CANTIDAD',
    clase: 'bg-emerald-100 text-emerald-700 border-emerald-300',
  };
  const DESCONTO: EtiquetaMovimiento = {
    texto: 'DESCONTÓ CANTIDAD',
    clase: 'bg-amber-100 text-amber-700 border-amber-300',
  };

  switch (tipo) {
    // "Agregar Cantidad"/"Descontar Cantidad" sobre un producto que ya
    // estaba activo: solo la etiqueta de cantidad, sin "HOY" (ver regla en
    // app/api/productos/[id]/route.ts).
    case 'suma':
      return [SUMO];
    case 'resta':
      return [DESCONTO];
    // Edición completa (Actualizar Producto/Actualizar e Imprimir) que
    // además cambió la cantidad: "HOY" + la etiqueta de cantidad juntas.
    case 'edicion_suma':
      return [HOY, SUMO];
    case 'edicion_resta':
      return [HOY, DESCONTO];
    case 'conteo_igual':
      return [HOY, { texto: 'CANTIDAD IGUAL', clase: 'bg-slate-100 text-slate-600 border-slate-300' }];
    case 'creado':
      return [HOY, { texto: 'CREADO', clase: 'bg-blue-100 text-blue-700 border-blue-300' }];
    default:
      return [HOY];
  }
}

// "Creador/Editor" para la columna "Creado / Editado por" - ej. "Ivanna/Omar"
// si Ivanna lo creó y Omar lo editó después. Si nadie lo editó todavía, o
// quien lo editó por última vez fue la misma persona que lo creó, se
// muestra un solo nombre (no tiene sentido repetirlo).
function textoCreadoEditado(producto: Pick<Producto, 'creadoPor' | 'editadoPor'>): string {
  const creador = producto.creadoPor?.nombre;
  const editor = producto.editadoPor?.nombre;
  if (creador && editor && creador !== editor) return `${creador}/${editor}`;
  return creador || editor || 'Sin info';
}

// Solo visual: 1000 -> "1.000", 62.5 -> "62,5" (igual que en el formulario).
const formatearMiles = (valor: number | string) => {
  const [entero, decimal] = String(valor).split('.');
  const conPuntos = entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decimal === undefined ? conPuntos : `${conPuntos},${decimal}`;
};

export function ProductosTable({
  productos,
  onDelete,
  onEdit,
  onMarcarActualizado,
  onMarcarPendientesMasivo,
  onIniciarInventarioAnual,
  onRefresh,
  loading,
  filtros,
  onFiltrosChange,
  onLimpiarFiltros,
  opciones,
  paginacion,
  onPageChange,
}: ProductosTableProps) {
  const { isAdmin, isSuperAdmin } = useAuth();
  const anioActual = new Date().getFullYear();
  const [marcandoPendientes, setMarcandoPendientes] = useState(false);
  const [iniciandoInventario, setIniciandoInventario] = useState(false);
  // Estado propio del botón de refrescar, independiente de "loading" (que
  // también se prende en cada cambio de filtro/página) - así el ícono solo
  // gira mientras la refrescada la pidió este botón, y nunca se queda
  // deshabilitado de más si el refresco es casi instantáneo.
  const [refrescando, setRefrescando] = useState(false);

  const handleClickMarcarPendientesMasivo = async () => {
    if (!onMarcarPendientesMasivo || marcandoPendientes) return;
    setMarcandoPendientes(true);
    try {
      await onMarcarPendientesMasivo();
    } finally {
      setMarcandoPendientes(false);
    }
  };

  const handleClickIniciarInventarioAnual = async () => {
    if (!onIniciarInventarioAnual || iniciandoInventario) return;
    setIniciandoInventario(true);
    try {
      await onIniciarInventarioAnual();
    } finally {
      setIniciandoInventario(false);
    }
  };

  const handleClickRefrescar = async () => {
    if (!onRefresh || refrescando) return;
    setRefrescando(true);
    try {
      await onRefresh();
    } finally {
      setRefrescando(false);
    }
  };
  const [barcodeModal, setBarcodeModal] = useState<{
    isOpen: boolean;
    codigo: string;
    producto: string;
    embalaje?: string;
    referencia?: string;
  }>({
    isOpen: false,
    codigo: '',
    producto: '',
    embalaje: undefined,
    referencia: undefined,
  });

  // Input de búsqueda local con debounce, para no disparar una petición
  // al servidor en cada tecla presionada.
  const [searchInput, setSearchInput] = useState(filtros.search);

  useEffect(() => {
    setSearchInput(filtros.search);
  }, [filtros.search]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      if (searchInput !== filtros.search) {
        onFiltrosChange({ search: searchInput });
      }
    }, 400);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const hayFiltrosActivos =
    filtros.search !== '' ||
    filtros.proveedor !== 'todos' ||
    filtros.unidades !== 'todos' ||
    filtros.seccion !== 'todos' ||
    filtros.creadoPorId !== 'todos' ||
    filtros.centroCostoId !== 'todos' ||
    filtros.estado !== 'todos' ||
    filtros.cantidad !== 'todos';

  const topRef = useRef<HTMLDivElement>(null);
  const tableWrapperRef = useRef<HTMLDivElement>(null);

  const irAPagina = (pagina: number) => {
    onPageChange(pagina);
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    // El contenedor interno de la tabla (columnas/encabezados congelados)
    // tiene su propio scroll vertical, separado del scroll de la página.
    // Si quedó desplazado hacia el último producto, hay que reiniciarlo
    // también o la página nueva se ve "cortada" por abajo.
    const innerContainer = tableWrapperRef.current?.querySelector<HTMLDivElement>(
      '[data-slot="table-container"]'
    );
    if (innerContainer) innerContainer.scrollTop = 0;
  };

  // Estado totalmente vacío: no hay productos en el sistema y no hay filtros aplicados
  if (!loading && paginacion.total === 0 && !hayFiltrosActivos) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Lista de Productos</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-center text-gray-500 py-8">
            No hay productos registrados. Agrega uno usando el formulario.
          </p>
        </CardContent>
      </Card>
    );
  }

  const indiceInicio = (paginacion.page - 1) * paginacion.pageSize;
  const indiceFin = indiceInicio + productos.length;

  return (
    <Card ref={topRef}>
      <CardHeader>
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <CardTitle className="flex items-center gap-2">
              Lista de Productos ({paginacion.total})
              {loading && <Loader2 className="h-4 w-4 animate-spin text-gray-400" />}
            </CardTitle>
            {onRefresh && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClickRefrescar}
                disabled={loading || refrescando}
                title="Actualizar lista de productos"
                className="h-8 w-8 p-0 text-gray-500 hover:text-gray-900"
              >
                <RefreshCw className={`h-4 w-4 ${refrescando ? 'animate-spin' : ''}`} />
              </Button>
            )}
          </div>

          {/* Desglose por persona: solo aparece con el filtro "Usuario"
              activo y la respuesta trae las cuentas (ver
              totalCreados/totalEditados en app/api/productos/route.ts). No
              reemplaza el total de arriba, solo lo complementa. */}
          {filtros.creadoPorId !== 'todos' &&
            paginacion.totalCreados !== undefined &&
            paginacion.totalEditados !== undefined && (
              <div className="flex flex-wrap gap-2">
                <span className="text-xs font-semibold px-2 py-1 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                  Productos creados ({paginacion.totalCreados})
                </span>
                <span className="text-xs font-semibold px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Productos editados ({paginacion.totalEditados})
                </span>
              </div>
            )}

          {/* Filtros y búsqueda */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:flex lg:flex-nowrap lg:items-start lg:gap-3 lg:overflow-x-auto lg:pb-1">
              {/* Búsqueda */}
              <div className="col-span-2 space-y-1 md:col-span-1 lg:w-48 lg:shrink-0">
                <p className="text-xs font-medium text-gray-500">Buscar</p>
                <Input
                  placeholder="Código, nombre..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="w-full"
                />
              </div>

              {/* Filtro Proveedor */}
              <div className="space-y-1 lg:w-36 lg:shrink-0">
                <p className="text-xs font-medium text-gray-500">Proveedor</p>
                <Select value={filtros.proveedor} onValueChange={(v) => onFiltrosChange({ proveedor: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Proveedor" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    {opciones.proveedores.map((prov) => (
                      <SelectItem key={prov} value={prov} className="capitalize">
                        {prov}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Filtro Unidades */}
              <div className="space-y-1 lg:w-32 lg:shrink-0">
                <p className="text-xs font-medium text-gray-500">Unidad</p>
                <Select value={filtros.unidades} onValueChange={(v) => onFiltrosChange({ unidades: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Unidad" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todas</SelectItem>
                    {opciones.unidades.map((unidad) => (
                      <SelectItem key={unidad} value={unidad} className="capitalize">
                        {unidad}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Filtro Sección */}
              <div className="space-y-1 lg:w-36 lg:shrink-0">
                <p className="text-xs font-medium text-gray-500">Departamento</p>
                <Select value={filtros.seccion} onValueChange={(v) => onFiltrosChange({ seccion: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Departamento" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todos</SelectItem>
                    {opciones.secciones.map((sec) => (
                      <SelectItem key={sec} value={sec}>
                        {sec}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Filtro Estado (año de inventario) */}
              <div className="space-y-1 lg:w-36 lg:shrink-0">
                <p className="text-xs font-medium text-gray-500">Estado</p>
                <Select value={filtros.estado} onValueChange={(v) => onFiltrosChange({ estado: v })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Estado" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="activos">Actualizados {anioActual}</SelectItem>
                    <SelectItem value="inactivos">Pendientes</SelectItem>
                    <SelectItem value="todos">Todos</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Filtro Cantidad: con stock / sin stock */}
              <div className="space-y-1 lg:w-32 lg:shrink-0">
                <p className="text-xs font-medium text-gray-500">Cantidad</p>
                <Select
                  value={filtros.cantidad}
                  onValueChange={(v) => onFiltrosChange({ cantidad: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Cantidad" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todas</SelectItem>
                    <SelectItem value="con">Con stock</SelectItem>
                    <SelectItem value="sin">Sin stock</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Filtro Centro de Costo - Solo visible para SuperAdmin */}
              {isSuperAdmin && opciones.centrosCosto.length > 0 && (
                <div className="space-y-1 lg:w-36 lg:shrink-0">
                  <p className="text-xs font-medium text-gray-500">Centro</p>
                  <Select value={filtros.centroCostoId} onValueChange={(v) => onFiltrosChange({ centroCostoId: v })}>
                    <SelectTrigger>
                      <SelectValue placeholder="Centro" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos</SelectItem>
                      {opciones.centrosCosto.map((centro) => (
                        <SelectItem key={centro.id} value={centro.id}>
                          {centro.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Filtro Creado Por - Solo visible para admins */}
              {isAdmin && (
                <div className="space-y-1 lg:w-36 lg:shrink-0">
                  <p className="text-xs font-medium text-gray-500">Usuario</p>
                  <Select value={filtros.creadoPorId} onValueChange={(v) => onFiltrosChange({ creadoPorId: v })}>
                    <SelectTrigger>
                      <SelectValue placeholder="Usuario" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todos">Todos</SelectItem>
                      {opciones.creadores.map((nombre) => (
                        <SelectItem key={nombre} value={nombre}>
                          {nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {/* Acciones masivas (conteo físico / inventario anual) + botón limpiar filtros */}
            {((isAdmin || isSuperAdmin) && onMarcarPendientesMasivo) ||
            (isSuperAdmin && onIniciarInventarioAnual) ||
            hayFiltrosActivos ? (
              <div className="flex justify-between items-center gap-2">
                <div className="flex flex-wrap gap-2">
                  {(isAdmin || isSuperAdmin) && onMarcarPendientesMasivo && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleClickMarcarPendientesMasivo}
                      disabled={marcandoPendientes}
                      className="text-xs font-semibold border-amber-400 bg-amber-50 text-amber-800 hover:bg-amber-100 hover:text-amber-900"
                      title="Deja en rojo (pendiente) todos los productos con cantidad en 0, para empezar el conteo físico con un punto de partida claro"
                    >
                      <ListRestart className="h-3.5 w-3.5 mr-1.5" />
                      {marcandoPendientes ? 'Marcando...' : 'Iniciar Conteo Físico'}
                    </Button>
                  )}
                  {/* Solo SuperAdmin - deja en rojo TODOS los productos del
                      centro (con o sin cantidad), para arrancar el nuevo
                      ciclo de inventario a propósito en vez de esperar a
                      que el calendario lo vaya mostrando en rojo solo. */}
                  {isSuperAdmin && onIniciarInventarioAnual && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleClickIniciarInventarioAnual}
                      disabled={iniciandoInventario}
                      className="text-xs font-semibold border-red-400 bg-red-50 text-red-800 hover:bg-red-100 hover:text-red-900"
                      title={`Deja en rojo (pendiente) TODOS los productos de esta agencia, tengan o no cantidad, para arrancar el inventario ${anioActual}`}
                    >
                      <ListRestart className="h-3.5 w-3.5 mr-1.5" />
                      {iniciandoInventario ? 'Iniciando...' : `Iniciar Inventario ${anioActual}`}
                    </Button>
                  )}
                </div>
                {hayFiltrosActivos && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchInput('');
                      onLimpiarFiltros();
                    }}
                    className="text-xs"
                  >
                    <X className="h-3 w-3 mr-1" />
                    Limpiar filtros
                  </Button>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {paginacion.total === 0 ? (
          <p className="text-center text-gray-500 py-8 text-sm">
            No se encontraron productos con los filtros aplicados
          </p>
        ) : (
          <div
            ref={tableWrapperRef}
            className={loading ? 'opacity-50 transition-opacity' : 'transition-opacity'}
          >
            {/* Mensaje informativo en móvil */}
            <div className="block lg:hidden mb-4 p-3 bg-blue-50 rounded-md text-xs text-blue-700">
              💡 Desliza horizontalmente para ver más columnas. La columna de Acciones se mantiene fija (y también Referencia desde tablet en adelante).
            </div>

            <Table containerClassName="-mx-4 sm:mx-0 max-h-[calc(100vh-220px)] overflow-y-auto">
              <TableHeader>
                <TableRow>
                  <TableHead className="sticky left-0 top-0 z-30 w-24 min-w-24 bg-card">Acciones</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card lg:left-24 lg:z-30">Referencia</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Producto</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Proveedor</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Departamento</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Estado</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Cantidad</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Buen Estado</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Mal Estado</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Embalaje</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Código</TableHead>
                  <TableHead className="sticky top-0 z-20 bg-card">Costo</TableHead>
                  {isAdmin && (
                    <TableHead className="sticky top-0 z-20 bg-blue-50 text-blue-700 font-semibold">
                      Costo Real
                    </TableHead>
                  )}
                  <TableHead className="sticky top-0 z-20 bg-card">Precio Venta</TableHead>
                  {isSuperAdmin && (
                    <TableHead className="sticky top-0 z-20 bg-purple-50 text-purple-700 font-semibold">
                      Centro de Costo
                    </TableHead>
                  )}
                  <TableHead className="sticky top-0 z-20 bg-green-50 text-green-700 font-semibold">
                    Creado / Editado por
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {productos.map((producto) => {
                  const pendiente = producto.anioInventario !== anioActual;
                  const etiquetas = etiquetasMovimiento(producto);
                  // Las columnas fijas (Acciones/Referencia) quedan encima de
                  // las columnas que se desplazan por debajo al hacer scroll
                  // horizontal: si el hover usa un color con transparencia,
                  // ese contenido desplazado se transparenta por debajo. Por
                  // eso aquí el hover va siempre con color sólido (sin /50 ni
                  // /70), a diferencia del resto de columnas no fijas.
                  const stickyColClass = pendiente
                    ? 'bg-red-50 group-hover:bg-red-100'
                    : 'bg-card group-hover:bg-muted';
                  return (
                    <TableRow
                      key={producto.id}
                      className={pendiente ? 'group bg-red-50 hover:bg-red-100/70' : 'group'}
                    >
                      <TableCell className={`sticky left-0 z-10 w-24 min-w-24 ${stickyColClass}`}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm">
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            onCloseAutoFocus={(e) => e.preventDefault()}
                          >
                            <DropdownMenuItem onClick={() => onEdit(producto)}>
                              <Edit className="h-4 w-4 mr-2" />
                              Editar
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                setBarcodeModal({
                                  isOpen: true,
                                  codigo: producto.codigoBarras,
                                  producto: producto.producto,
                                  embalaje: producto.embalaje,
                                  referencia: producto.referencia,
                                });
                              }}
                            >
                              <Printer className="h-4 w-4 mr-2" />
                              Imprimir Código
                            </DropdownMenuItem>
                            {isAdmin && (
                              <DropdownMenuItem
                                onClick={() => onMarcarActualizado(producto.id, producto.anioInventario !== anioActual)}
                              >
                                {producto.anioInventario === anioActual ? (
                                  <>
                                    <PowerOff className="h-4 w-4 mr-2" />
                                    Marcar como pendiente
                                  </>
                                ) : (
                                  <>
                                    <Power className="h-4 w-4 mr-2" />
                                    Marcar como {anioActual}
                                  </>
                                )}
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => onDelete(producto.id)}
                              className="text-red-600"
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              Eliminar
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                      <TableCell className={`font-medium lg:sticky lg:left-24 lg:z-10 ${stickyColClass}`}>
                        <div className="flex flex-col gap-0.5">
                          {etiquetas.length > 0 && (
                            <div className="flex flex-wrap gap-1 mb-0.5">
                              {etiquetas.map((etiqueta) => (
                                <span
                                  key={etiqueta.texto}
                                  className={`text-[9px] font-bold uppercase leading-none px-1.5 py-0.5 rounded-sm border whitespace-nowrap ${etiqueta.clase}`}
                                >
                                  {etiqueta.texto}
                                </span>
                              ))}
                            </div>
                          )}
                          {producto.referencia}
                        </div>
                      </TableCell>
                      <TableCell>{producto.producto}</TableCell>
                      <TableCell className="capitalize">{producto.proveedor}</TableCell>
                      <TableCell>
                        {producto.seccion ? (
                          <Badge variant="outline">{producto.seccion}</Badge>
                        ) : (
                          <span className="text-gray-400">-</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {producto.anioInventario === anioActual ? (
                          <Badge variant="outline" className="bg-green-50 text-green-700 border-green-300">
                            {producto.anioInventario}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="bg-red-100 text-red-600 border-red-300">
                            {producto.anioInventario}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {formatearMiles(producto.cantidad)} {producto.unidades}
                      </TableCell>
                      <TableCell>
                        {(() => {
                          const buena = Math.max(0, producto.cantidad - (producto.cantidadDanada || 0));
                          return buena > 0 ? (
                            <span className="inline-flex items-center gap-1 text-green-700">
                              <CheckCircle2 className="h-4 w-4" /> {formatearMiles(buena)}
                            </span>
                          ) : (
                            <span className="text-gray-400">-</span>
                          );
                        })()}
                      </TableCell>
                      <TableCell>
                        {producto.cantidadDanada > 0 ? (
                          <span className="inline-flex items-center gap-1 text-red-600">
                            <XCircle className="h-4 w-4" /> {formatearMiles(producto.cantidadDanada)}
                          </span>
                        ) : (
                          <span className="text-gray-400">-</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {producto.embalaje || '-'}
                      </TableCell>
                      <TableCell className="font-medium">{producto.codigo}</TableCell>
                      <TableCell className="uppercase font-mono">
                        {producto.costo}
                      </TableCell>
                      {isAdmin && (
                        <TableCell className="bg-blue-50 font-semibold text-blue-900">
                          ${formatearCostoReal(producto.costoReal)}
                        </TableCell>
                      )}
                      <TableCell>${formatearMiles(producto.precioVenta)}</TableCell>
                      {isSuperAdmin && (
                        <TableCell className="bg-purple-50">
                          {producto.centroCosto ? (
                            <Badge
                              variant="outline"
                              className={`${getCentroCostoColor(producto.centroCosto.nombre).bg} ${getCentroCostoColor(producto.centroCosto.nombre).text} ${getCentroCostoColor(producto.centroCosto.nombre).border}`}
                            >
                              <Building2 className="h-3 w-3 mr-1" />
                              {producto.centroCosto.nombre}
                            </Badge>
                          ) : (
                            <span className="text-gray-400 text-xs">Sin asignar</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell className="bg-green-50 text-green-900 text-sm whitespace-nowrap">
                        {/* Creador y, si alguien más lo editó después,
                            quién lo tocó por última vez - "Creador/Editor"
                            (ej. "Ivanna/Omar"). Si nadie más lo editó, o
                            quien lo editó fue la misma persona que lo creó,
                            se muestra un solo nombre. */}
                        {textoCreadoEditado(producto)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            {/* Paginación */}
            {paginacion.totalPages > 1 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mt-6">
                <div className="text-sm text-gray-600">
                  Mostrando {indiceInicio + 1} a {indiceFin} de {paginacion.total} productos
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => irAPagina(paginacion.page - 1)}
                    disabled={paginacion.page === 1 || loading}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span className="hidden sm:inline ml-1">Anterior</span>
                  </Button>

                  <div className="flex gap-1">
                    {[...Array(paginacion.totalPages)].map((_, index) => {
                      const numeroPagina = index + 1;

                      // Mostrar solo algunas páginas en móvil
                      if (paginacion.totalPages > 7) {
                        if (
                          numeroPagina === 1 ||
                          numeroPagina === paginacion.totalPages ||
                          (numeroPagina >= paginacion.page - 1 && numeroPagina <= paginacion.page + 1)
                        ) {
                          return (
                            <Button
                              key={numeroPagina}
                              variant={paginacion.page === numeroPagina ? 'default' : 'outline'}
                              size="sm"
                              onClick={() => irAPagina(numeroPagina)}
                              disabled={loading}
                              className="w-8 h-8 p-0"
                            >
                              {numeroPagina}
                            </Button>
                          );
                        } else if (
                          numeroPagina === paginacion.page - 2 ||
                          numeroPagina === paginacion.page + 2
                        ) {
                          return <span key={numeroPagina} className="px-1">...</span>;
                        }
                        return null;
                      }

                      return (
                        <Button
                          key={numeroPagina}
                          variant={paginacion.page === numeroPagina ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => irAPagina(numeroPagina)}
                          disabled={loading}
                          className="w-8 h-8 p-0"
                        >
                          {numeroPagina}
                        </Button>
                      );
                    })}
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => irAPagina(paginacion.page + 1)}
                    disabled={paginacion.page === paginacion.totalPages || loading}
                  >
                    <span className="hidden sm:inline mr-1">Siguiente</span>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </CardContent>

      {/* Modal de código de barras */}
      <BarcodeDisplay
        codigo={barcodeModal.codigo}
        producto={barcodeModal.producto}
        embalaje={barcodeModal.embalaje}
        referencia={barcodeModal.referencia}
        isOpen={barcodeModal.isOpen}
        onClose={() => setBarcodeModal({ isOpen: false, codigo: '', producto: '', embalaje: undefined, referencia: undefined })}
      />
    </Card>
  );
}
