import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
import { verifyToken } from '@/lib/jwt';
import { derivarCentrosDeUsuario } from '@/lib/user-centros';

// GET - Dashboard de inventario, con la información de la tabla de
// productos agrupada por agencia, departamento y proveedor, más un ranking
// de los productos de mayor valor. Solo lectura (ningún UPDATE/DELETE) -
// cero riesgo para los datos.
//
// Visibilidad (igual regla de acceso que el resto de endpoints de
// productos, ver lib/user-centros.ts):
//   - SuperAdmin: ve TODAS las agencias del sistema.
//   - Admin: ve solo sus agencias asignadas (principal + adicionales).
//   - Asesor: sin acceso (403) - este panel es solo para quienes
//     administran, no para operación diaria.
//
// Para que cargue rápido aunque haya miles de productos, las sumas y
// conteos se calculan con SQL agregado (GROUP BY) directamente en la base
// de datos - nunca se traen todas las filas de "Producto" a Node para
// sumarlas ahí. Todas las columnas usadas en los filtros (centroCostoId,
// anioInventario, ultimoConteoAt) ya tienen índice (ver schema.prisma).
export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '');

    if (!token) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const payload = verifyToken(token);
    if (!payload) {
      return NextResponse.json({ error: 'Token inválido' }, { status: 401 });
    }

    const usuario = await prisma.usuario.findUnique({
      where: { id: payload.userId },
      include: {
        centroCosto: true,
        centrosCostoAdicionales: { include: { centroCosto: true } },
      },
    });

    if (!usuario) {
      return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
    }

    if (usuario.rol === 'asesor') {
      return NextResponse.json(
        { error: 'Este panel es solo para administradores' },
        { status: 403 }
      );
    }

    // null = SuperAdmin, ve todas las agencias sin filtrar.
    let centroIds: string[] | null = null;
    if (usuario.rol !== 'superadmin') {
      const centros = derivarCentrosDeUsuario(usuario);
      if (centros.length === 0) {
        return NextResponse.json(
          { error: 'Usuario sin centro de costo asignado' },
          { status: 403 }
        );
      }
      centroIds = centros.map((c) => c.id);
    }

    const anioActual = new Date().getFullYear();

    // Límites del día calendario LOCAL de este servidor - mismo criterio
    // que "esDeHoy" en productos-table.tsx, solo que acá se necesita un
    // rango de fechas real para el WHERE en SQL, no una comparación de
    // año/mes/día en JS.
    const inicioHoy = new Date();
    inicioHoy.setHours(0, 0, 0, 0);
    const finHoy = new Date(inicioHoy);
    finHoy.setDate(finHoy.getDate() + 1);

    // Fragmentos de filtro reutilizados en varias consultas - Prisma.sql
    // parametriza los valores (sin riesgo de inyección), Prisma.empty no
    // agrega nada cuando no aplica (SuperAdmin, sin restricción de centro).
    const filtroCentroProducto = centroIds
      ? Prisma.sql`AND p."centroCostoId" IN (${Prisma.join(centroIds)})`
      : Prisma.empty;
    const filtroCentroAgencia = centroIds
      ? Prisma.sql`WHERE c.id IN (${Prisma.join(centroIds)})`
      : Prisma.empty;

    type AgenciaRow = {
      id: string;
      nombre: string;
      totalProductos: number;
      totalActualizados: number;
      totalPendientes: number;
      valorActivo: number;
      valorDanado: number;
      tocadosHoy: number;
    };
    type GrupoRow = { nombre: string; totalProductos: number; valorTotal: number };
    type TopProductoRow = {
      referencia: string;
      producto: string;
      proveedor: string;
      seccion: string;
      centroCostoNombre: string;
      cantidad: number;
      valorTotal: number;
    };

    const [agencias, departamentos, proveedores, topProductos] = await Promise.all([
      // Por agencia: todas las que el usuario puede ver, incluso sin
      // productos (LEFT JOIN) - así una agencia nueva/vacía también
      // aparece en el panel, con todo en cero.
      prisma.$queryRaw<AgenciaRow[]>(Prisma.sql`
        SELECT
          c.id AS "id",
          c.nombre AS "nombre",
          COUNT(p.id)::int AS "totalProductos",
          COUNT(*) FILTER (WHERE p."anioInventario" = ${anioActual})::int AS "totalActualizados",
          COUNT(*) FILTER (WHERE p."anioInventario" != ${anioActual})::int AS "totalPendientes",
          COALESCE(SUM(p."costoReal" * p.cantidad) FILTER (WHERE p."anioInventario" = ${anioActual}), 0)::float8 AS "valorActivo",
          COALESCE(SUM(p."costoReal" * p."cantidadDanada") FILTER (WHERE p."anioInventario" = ${anioActual}), 0)::float8 AS "valorDanado",
          COUNT(*) FILTER (WHERE p."ultimoConteoAt" >= ${inicioHoy} AND p."ultimoConteoAt" < ${finHoy})::int AS "tocadosHoy"
        FROM "CentroCosto" c
        LEFT JOIN "Producto" p ON p."centroCostoId" = c.id
        ${filtroCentroAgencia}
        GROUP BY c.id, c.nombre
        ORDER BY "valorActivo" DESC
      `),
      // Por departamento (top 8 por valor) - solo productos del año
      // actual, mismo criterio que /api/productos/estadisticas.
      prisma.$queryRaw<GrupoRow[]>(Prisma.sql`
        SELECT
          COALESCE(p.seccion, 'SIN DEPARTAMENTO') AS "nombre",
          COUNT(*)::int AS "totalProductos",
          COALESCE(SUM(p."costoReal" * p.cantidad), 0)::float8 AS "valorTotal"
        FROM "Producto" p
        WHERE p."anioInventario" = ${anioActual} ${filtroCentroProducto}
        GROUP BY COALESCE(p.seccion, 'SIN DEPARTAMENTO')
        ORDER BY "valorTotal" DESC
        LIMIT 8
      `),
      // Por proveedor (top 8 por valor), mismo criterio.
      prisma.$queryRaw<GrupoRow[]>(Prisma.sql`
        SELECT
          p.proveedor AS "nombre",
          COUNT(*)::int AS "totalProductos",
          COALESCE(SUM(p."costoReal" * p.cantidad), 0)::float8 AS "valorTotal"
        FROM "Producto" p
        WHERE p."anioInventario" = ${anioActual} ${filtroCentroProducto}
        GROUP BY p.proveedor
        ORDER BY "valorTotal" DESC
        LIMIT 8
      `),
      // Los 15 productos individuales de mayor valor (cantidad x costo
      // real), para bajar hasta el nivel de referencia concreta.
      prisma.$queryRaw<TopProductoRow[]>(Prisma.sql`
        SELECT
          p.referencia AS "referencia",
          p.producto AS "producto",
          p.proveedor AS "proveedor",
          COALESCE(p.seccion, 'SIN DEPARTAMENTO') AS "seccion",
          c.nombre AS "centroCostoNombre",
          p.cantidad AS "cantidad",
          (p."costoReal" * p.cantidad)::float8 AS "valorTotal"
        FROM "Producto" p
        JOIN "CentroCosto" c ON c.id = p."centroCostoId"
        WHERE p."anioInventario" = ${anioActual} ${filtroCentroProducto}
        ORDER BY "valorTotal" DESC
        LIMIT 15
      `),
    ]);

    // Resumen global: se suma en JS a partir de "agencias" (como mucho
    // unas pocas decenas de filas) - no es una consulta nueva.
    const resumenGlobal = agencias.reduce(
      (acc, a) => ({
        totalAgencias: acc.totalAgencias + 1,
        totalProductos: acc.totalProductos + a.totalProductos,
        totalActualizados: acc.totalActualizados + a.totalActualizados,
        totalPendientes: acc.totalPendientes + a.totalPendientes,
        valorActivo: acc.valorActivo + a.valorActivo,
        valorDanado: acc.valorDanado + a.valorDanado,
        tocadosHoy: acc.tocadosHoy + a.tocadosHoy,
      }),
      {
        totalAgencias: 0,
        totalProductos: 0,
        totalActualizados: 0,
        totalPendientes: 0,
        valorActivo: 0,
        valorDanado: 0,
        tocadosHoy: 0,
      }
    );

    return NextResponse.json({
      anioActual,
      resumenGlobal,
      agencias,
      departamentos,
      proveedores,
      topProductos,
    });
  } catch (error) {
    console.error('Error al obtener el dashboard:', error);
    return NextResponse.json({ error: 'Error al obtener el dashboard' }, { status: 500 });
  }
}
