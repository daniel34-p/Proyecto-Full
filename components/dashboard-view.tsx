'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';
import {
  LayoutDashboard,
  Building2,
  Package,
  DollarSign,
  CheckCircle2,
  XCircle,
  Sparkles,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
} from 'lucide-react';

interface AgenciaStat {
  id: string;
  nombre: string;
  totalProductos: number;
  totalActualizados: number;
  totalPendientes: number;
  valorActivo: number;
  valorDanado: number;
  tocadosHoy: number;
}

interface GrupoStat {
  nombre: string;
  totalProductos: number;
  valorTotal: number;
}

interface TopProducto {
  referencia: string;
  producto: string;
  proveedor: string;
  seccion: string;
  centroCostoNombre: string;
  cantidad: number;
  valorTotal: number;
}

interface DashboardData {
  anioActual: number;
  resumenGlobal: {
    totalAgencias: number;
    totalProductos: number;
    totalActualizados: number;
    totalPendientes: number;
    valorActivo: number;
    valorDanado: number;
    tocadosHoy: number;
  };
  agencias: AgenciaStat[];
  departamentos: GrupoStat[];
  proveedores: GrupoStat[];
  topProductos: TopProducto[];
}

// Tarjetas KPI arriba de todo: cada una es un número, no un gráfico - ver
// "choosing-a-form" del skill de dataviz (un solo número no necesita un
// chart, solo una tarjeta clara).
function TarjetaKpi({
  icono,
  etiqueta,
  valor,
  sub,
  colorIcono,
}: {
  icono: React.ReactNode;
  etiqueta: string;
  valor: string;
  sub?: string;
  colorIcono: string;
}) {
  return (
    <Card>
      <CardContent className="pt-5 pb-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-gray-500 truncate">{etiqueta}</p>
            <p className="text-2xl font-bold text-gray-900 mt-1 truncate">{valor}</p>
            {sub && <p className="text-xs text-gray-500 mt-0.5">{sub}</p>}
          </div>
          <div className={`shrink-0 p-2 rounded-lg ${colorIcono}`}>{icono}</div>
        </div>
      </CardContent>
    </Card>
  );
}

// Barra horizontal de una sola serie: el VALOR se codifica con el largo de
// la barra, no con el color - todas las barras de una misma lista llevan
// el mismo color (ver color-formula.md: el color no debe repetir lo que ya
// muestra la posición/largo). Cada barra lleva su etiqueta directa al
// lado, así no hace falta leyenda para una sola serie.
function BarraMagnitud({
  nombre,
  valor,
  maximo,
  colorBarra,
  formatearValor,
  detalle,
}: {
  nombre: string;
  valor: number;
  maximo: number;
  colorBarra: string;
  formatearValor: (v: number) => string;
  detalle?: string;
}) {
  const porcentaje = maximo > 0 ? Math.max(2, (valor / maximo) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between items-baseline gap-2 text-sm">
        <span className="font-medium text-gray-800 truncate">{nombre}</span>
        <span className="text-gray-600 text-xs whitespace-nowrap">
          {formatearValor(valor)}
          {detalle && <span className="text-gray-400"> · {detalle}</span>}
        </span>
      </div>
      <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
        <div
          className={`h-full rounded-full ${colorBarra}`}
          style={{ width: `${porcentaje}%` }}
        />
      </div>
    </div>
  );
}

// Barra de estado apilada (actualizado/pendiente) para una agencia - rojo y
// verde son los colores de estado ya establecidos en toda la app (ver
// productos-table.tsx), nunca se reutilizan para otra cosa.
function BarraEstado({ actualizados, pendientes }: { actualizados: number; pendientes: number }) {
  const total = actualizados + pendientes;
  const pctActualizado = total > 0 ? (actualizados / total) * 100 : 0;
  return (
    <div className="flex items-center gap-2 min-w-[140px]">
      <div className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden flex">
        <div className="h-full bg-emerald-500" style={{ width: `${pctActualizado}%` }} />
        <div className="h-full bg-red-400" style={{ width: `${100 - pctActualizado}%` }} />
      </div>
      <span className="text-xs text-gray-500 whitespace-nowrap">{Math.round(pctActualizado)}%</span>
    </div>
  );
}

export function DashboardView() {
  const { isSuperAdmin } = useAuth();
  const [datos, setDatos] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mostrarMontos, setMostrarMontos] = useState(() => {
    if (typeof window === 'undefined') return true;
    const saved = localStorage.getItem('mostrarMontos');
    return saved !== null ? JSON.parse(saved) : true;
  });

  useEffect(() => {
    localStorage.setItem('mostrarMontos', JSON.stringify(mostrarMontos));
  }, [mostrarMontos]);

  const cargar = async () => {
    setLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('token');
      const response = await fetch('/api/productos/dashboard', {
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Error al cargar el dashboard');
      }
      setDatos(data);
    } catch (err: any) {
      setError(err.message || 'Error al cargar el dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const formatearMonto = (valor: number) => {
    if (!mostrarMontos) return '•••••••';
    return `$${Math.round(valor).toLocaleString('es-CO')}`;
  };

  if (loading && !datos) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
      </div>
    );
  }

  if (error) {
    return (
      <Card>
        <CardContent className="py-8">
          <div className="flex items-center gap-2 text-red-600">
            <AlertCircle className="h-5 w-5" />
            <p className="text-sm">{error}</p>
          </div>
          <Button variant="outline" size="sm" className="mt-3" onClick={cargar}>
            Reintentar
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!datos) return null;

  const { resumenGlobal: r, agencias, departamentos, proveedores, topProductos } = datos;
  const maxDepartamento = Math.max(1, ...departamentos.map((d) => d.valorTotal));
  const maxProveedor = Math.max(1, ...proveedores.map((p) => p.valorTotal));
  const maxValorAgencia = Math.max(1, ...agencias.map((a) => a.valorActivo));

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
          <LayoutDashboard className="h-5 w-5 text-indigo-600" />
          Dashboard de Inventario
        </h2>
        <div className="flex items-center gap-2">
          {loading && <Loader2 className="h-4 w-4 animate-spin text-gray-400" />}
          <Button variant="outline" size="sm" onClick={() => setMostrarMontos(!mostrarMontos)}>
            {mostrarMontos ? (
              <>
                <EyeOff className="h-4 w-4 mr-1.5" /> Ocultar montos
              </>
            ) : (
              <>
                <Eye className="h-4 w-4 mr-1.5" /> Mostrar montos
              </>
            )}
          </Button>
          <Button variant="outline" size="sm" onClick={cargar} disabled={loading}>
            Actualizar
          </Button>
        </div>
      </div>

      {/* KPIs globales */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {isSuperAdmin && (
          <TarjetaKpi
            icono={<Building2 className="h-5 w-5 text-purple-700" />}
            colorIcono="bg-purple-50"
            etiqueta="Agencias"
            valor={String(r.totalAgencias)}
          />
        )}
        <TarjetaKpi
          icono={<Package className="h-5 w-5 text-blue-700" />}
          colorIcono="bg-blue-50"
          etiqueta="Productos totales"
          valor={r.totalProductos.toLocaleString('es-CO')}
        />
        <TarjetaKpi
          icono={<DollarSign className="h-5 w-5 text-emerald-700" />}
          colorIcono="bg-emerald-50"
          etiqueta={`Valor activo ${datos.anioActual}`}
          valor={formatearMonto(r.valorActivo)}
        />
        <TarjetaKpi
          icono={<CheckCircle2 className="h-5 w-5 text-green-700" />}
          colorIcono="bg-green-50"
          etiqueta={`Actualizados ${datos.anioActual}`}
          valor={r.totalActualizados.toLocaleString('es-CO')}
          sub={
            r.totalProductos > 0
              ? `${Math.round((r.totalActualizados / r.totalProductos) * 100)}% del total`
              : undefined
          }
        />
        <TarjetaKpi
          icono={<XCircle className="h-5 w-5 text-red-700" />}
          colorIcono="bg-red-50"
          etiqueta="Pendientes (rojo)"
          valor={r.totalPendientes.toLocaleString('es-CO')}
        />
      </div>

      {r.tocadosHoy > 0 && (
        <div className="flex items-center gap-2 text-sm text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md px-3 py-2">
          <Sparkles className="h-4 w-4" />
          <span>
            <strong>{r.tocadosHoy}</strong> producto(s) tuvieron movimiento hoy (editados, sumados o
            descontados).
          </span>
        </div>
      )}

      {/* Por agencia */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Por Agencia</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto -mx-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500 border-b">
                  <th className="px-2 py-2 font-medium">Agencia</th>
                  <th className="px-2 py-2 font-medium text-right">Productos</th>
                  <th className="px-2 py-2 font-medium">Actualizado vs Pendiente</th>
                  <th className="px-2 py-2 font-medium text-right">Valor activo</th>
                  <th className="px-2 py-2 font-medium text-right">Valor dañado</th>
                  <th className="px-2 py-2 font-medium text-right">Hoy</th>
                </tr>
              </thead>
              <tbody>
                {agencias.map((a) => (
                  <tr key={a.id} className="border-b last:border-0 hover:bg-gray-50">
                    <td className="px-2 py-2.5 font-medium text-gray-900 whitespace-nowrap">{a.nombre}</td>
                    <td className="px-2 py-2.5 text-right text-gray-700">
                      {a.totalProductos.toLocaleString('es-CO')}
                    </td>
                    <td className="px-2 py-2.5">
                      <BarraEstado actualizados={a.totalActualizados} pendientes={a.totalPendientes} />
                    </td>
                    <td className="px-2 py-2.5 text-right font-medium text-gray-900 whitespace-nowrap">
                      {formatearMonto(a.valorActivo)}
                    </td>
                    <td className="px-2 py-2.5 text-right text-gray-500 whitespace-nowrap">
                      {a.valorDanado > 0 ? formatearMonto(a.valorDanado) : '-'}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      {a.tocadosHoy > 0 ? (
                        <span className="inline-flex items-center justify-center text-xs font-bold bg-indigo-100 text-indigo-700 rounded-full h-5 min-w-5 px-1.5">
                          {a.tocadosHoy}
                        </span>
                      ) : (
                        <span className="text-gray-300">-</span>
                      )}
                    </td>
                  </tr>
                ))}
                {agencias.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center text-gray-400 py-6">
                      No hay agencias para mostrar
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {/* Barras de valor activo por agencia, mismo dato que la columna
              de arriba pero en forma visual, para comparar de un vistazo. */}
          {agencias.length > 1 && (
            <div className="mt-5 pt-4 border-t space-y-3">
              {agencias.map((a) => (
                <BarraMagnitud
                  key={a.id}
                  nombre={a.nombre}
                  valor={a.valorActivo}
                  maximo={maxValorAgencia}
                  colorBarra="bg-blue-600"
                  formatearValor={formatearMonto}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Por departamento / por proveedor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Por Departamento (año {datos.anioActual})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {departamentos.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-4">Sin datos</p>
            )}
            {departamentos.map((d) => (
              <BarraMagnitud
                key={d.nombre}
                nombre={d.nombre}
                valor={d.valorTotal}
                maximo={maxDepartamento}
                colorBarra="bg-indigo-600"
                formatearValor={formatearMonto}
                detalle={`${d.totalProductos} prod.`}
              />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Por Proveedor (año {datos.anioActual})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {proveedores.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-4">Sin datos</p>
            )}
            {proveedores.map((p) => (
              <BarraMagnitud
                key={p.nombre}
                nombre={p.nombre}
                valor={p.valorTotal}
                maximo={maxProveedor}
                colorBarra="bg-violet-600"
                formatearValor={formatearMonto}
                detalle={`${p.totalProductos} prod.`}
              />
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Top productos por valor */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Productos de Mayor Valor (año {datos.anioActual})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto -mx-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500 border-b">
                  <th className="px-2 py-2 font-medium">Referencia</th>
                  <th className="px-2 py-2 font-medium">Producto</th>
                  <th className="px-2 py-2 font-medium">Proveedor</th>
                  <th className="px-2 py-2 font-medium">Departamento</th>
                  {isSuperAdmin && <th className="px-2 py-2 font-medium">Agencia</th>}
                  <th className="px-2 py-2 font-medium text-right">Cantidad</th>
                  <th className="px-2 py-2 font-medium text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {topProductos.map((p, i) => (
                  <tr key={`${p.referencia}-${i}`} className="border-b last:border-0 hover:bg-gray-50">
                    <td className="px-2 py-2.5 font-medium text-gray-900 whitespace-nowrap">{p.referencia}</td>
                    <td className="px-2 py-2.5 text-gray-700 max-w-[220px] truncate">{p.producto}</td>
                    <td className="px-2 py-2.5 text-gray-600 capitalize whitespace-nowrap">{p.proveedor}</td>
                    <td className="px-2 py-2.5 text-gray-600 whitespace-nowrap">{p.seccion}</td>
                    {isSuperAdmin && (
                      <td className="px-2 py-2.5 text-gray-600 whitespace-nowrap">{p.centroCostoNombre}</td>
                    )}
                    <td className="px-2 py-2.5 text-right text-gray-700">
                      {p.cantidad.toLocaleString('es-CO')}
                    </td>
                    <td className="px-2 py-2.5 text-right font-semibold text-gray-900 whitespace-nowrap">
                      {formatearMonto(p.valorTotal)}
                    </td>
                  </tr>
                ))}
                {topProductos.length === 0 && (
                  <tr>
                    <td colSpan={isSuperAdmin ? 7 : 6} className="text-center text-gray-400 py-6">
                      No hay productos actualizados este año todavía
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
