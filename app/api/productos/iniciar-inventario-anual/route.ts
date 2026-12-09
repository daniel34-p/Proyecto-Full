import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyToken } from '@/lib/jwt';
import { usuarioTieneAccesoACentro } from '@/lib/user-centros';

// Acción masiva "Iniciar Inventario {año actual}": deja en rojo (pendiente)
// TODOS los productos de un centro de costo que todavía estén en el año
// actual - a diferencia de marcar-pendientes-masivo/route.ts ("Iniciar
// Conteo Físico"), que solo toca los que están en 0, esta acción no mira la
// cantidad en absoluto: un producto con stock sigue con exactamente la
// misma cantidad, solo cambia a pendiente para que se vuelva a confirmar en
// el nuevo ciclo de inventario. Pensada para arrancar el año nuevo de forma
// deliberada (con quien la ejecutó quedando implícito en el log de acceso),
// en vez de depender de que alguien edite cada producto uno por uno o de
// esperar a que el simple paso del calendario lo vaya mostrando en rojo.
//
// GET  ?centroCostoId=x -> cuántos productos se van a marcar (para el
//      diálogo de confirmación antes de ejecutar).
// POST { centroCostoId } -> ejecuta el update masivo.
//
// Solo SuperAdmin - a diferencia de "Iniciar Conteo Físico", que también
// permite admin. Es una acción de mayor alcance (toca todo, incluso
// productos con stock), así que se restringe más.

async function autorizar(request: Request, centroCostoId: string | null) {
  if (!centroCostoId) {
    return { error: NextResponse.json({ error: 'centroCostoId es requerido' }, { status: 400 }) };
  }

  const authHeader = request.headers.get('authorization');
  const token = authHeader?.replace('Bearer ', '');
  if (!token) {
    return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  }

  const payload = verifyToken(token);
  if (!payload) {
    return { error: NextResponse.json({ error: 'Token inválido' }, { status: 401 }) };
  }

  const usuario = await prisma.usuario.findUnique({ where: { id: payload.userId } });
  if (!usuario) {
    return { error: NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 }) };
  }

  if (usuario.rol !== 'superadmin') {
    return { error: NextResponse.json({ error: 'Solo el SuperAdmin puede iniciar el inventario anual' }, { status: 403 }) };
  }

  // Siempre true para superadmin (ver usuarioTieneAccesoACentro), pero se
  // deja la llamada para validar que el centroCostoId recibido existe/es
  // válido, igual que el resto de endpoints de productos.
  const tieneAcceso = await usuarioTieneAccesoACentro(usuario, centroCostoId);
  if (!tieneAcceso) {
    return { error: NextResponse.json({ error: 'No tienes permiso sobre este centro de costo' }, { status: 403 }) };
  }

  return { usuario };
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const centroCostoId = searchParams.get('centroCostoId');

    const resultado = await autorizar(request, centroCostoId);
    if ('error' in resultado) return resultado.error;

    const anioActual = new Date().getFullYear();
    const count = await prisma.producto.count({
      where: { centroCostoId: centroCostoId!, anioInventario: anioActual },
    });

    return NextResponse.json({ count, anioActual });
  } catch (error) {
    console.error('Error al contar productos para iniciar inventario anual:', error);
    return NextResponse.json({ error: 'Error al contar productos' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const centroCostoId: string | null = body.centroCostoId ?? null;

    const resultado = await autorizar(request, centroCostoId);
    if ('error' in resultado) return resultado.error;

    const anioActual = new Date().getFullYear();
    // Solo toca las filas que de verdad necesitan cambiar (las que ya
    // estaban en rojo de antes no se vuelven a escribir) - mismo criterio
    // de eficiencia que "Iniciar Conteo Físico". La cantidad (buena y
    // dañada) no se toca en absoluto.
    const { count } = await prisma.producto.updateMany({
      where: { centroCostoId: centroCostoId!, anioInventario: anioActual },
      data: {
        anioInventario: anioActual - 1,
        // NO se toca editadoPorId: esta acción es exclusiva de superadmin,
        // que nunca cuenta para la columna "Creado / Editado por" - misma
        // regla que el resto de endpoints de productos.
      },
    });

    return NextResponse.json({ actualizados: count, anioActual });
  } catch (error) {
    console.error('Error al iniciar el inventario anual:', error);
    return NextResponse.json({ error: 'Error al iniciar el inventario anual' }, { status: 500 });
  }
}
