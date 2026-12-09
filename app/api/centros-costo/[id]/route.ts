import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyToken } from '@/lib/jwt';

// PUT - Actualizar centro de costo (activar/desactivar)
export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const authHeader = request.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '');

    if (!token) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    const payload = verifyToken(token);
    if (!payload) {
      return NextResponse.json(
        { error: 'Token inválido' },
        { status: 401 }
      );
    }

    const usuario = await prisma.usuario.findUnique({
      where: { id: payload.userId }
    });

    if (!usuario) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    if (usuario.rol !== 'superadmin') {
      return NextResponse.json(
        { error: 'No tienes permisos para actualizar centros de costo' },
        { status: 403 }
      );
    }

    const body = await request.json();

    const centroExistente = await prisma.centroCosto.findUnique({
      where: { id }
    });

    if (!centroExistente) {
      return NextResponse.json(
        { error: 'Centro de costo no encontrado' },
        { status: 404 }
      );
    }

    // Si se está desactivando, verificar que no tenga usuarios activos
    // asignados - ni como centro principal, ni como centro adicional
    // (usuarios multi-centro).
    if (body.activo === false) {
      const [usuariosActivosPrincipal, usuariosActivosAdicionales] = await Promise.all([
        prisma.usuario.count({
          where: { centroCostoId: id, activo: true },
        }),
        prisma.usuarioCentroCosto.count({
          where: { centroCostoId: id, usuario: { activo: true } },
        }),
      ]);

      const totalUsuariosActivos = usuariosActivosPrincipal + usuariosActivosAdicionales;

      if (totalUsuariosActivos > 0) {
        return NextResponse.json(
          { error: `No se puede desactivar. Hay ${totalUsuariosActivos} usuario(s) activo(s) asignado(s) a este centro` },
          { status: 400 }
        );
      }
    }

    const centroCosto = await prisma.centroCosto.update({
      where: { id },
      data: {
        nombre: body.nombre || centroExistente.nombre,
        activo: body.activo !== undefined ? body.activo : centroExistente.activo,
        puedeCrearDepartamentos:
          body.puedeCrearDepartamentos !== undefined
            ? body.puedeCrearDepartamentos
            : centroExistente.puedeCrearDepartamentos,
      },
      include: {
        _count: {
          select: {
            usuarios: true,
            usuariosAdicionales: true,
            productos: true,
          }
        }
      }
    });

    return NextResponse.json(centroCosto);
  } catch (error: any) {
    console.error('Error al actualizar centro de costo:', error);

    if (error.code === 'P2025') {
      return NextResponse.json(
        { error: 'Centro de costo no encontrado' },
        { status: 404 }
      );
    }

    if (error.code === 'P2002') {
      return NextResponse.json(
        { error: 'Ya existe un centro de costo con ese nombre' },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: 'Error al actualizar centro de costo' },
      { status: 500 }
    );
  }
}

// DELETE - Eliminar centro de costo
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const authHeader = request.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '');

    if (!token) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    const payload = verifyToken(token);
    if (!payload) {
      return NextResponse.json(
        { error: 'Token inválido' },
        { status: 401 }
      );
    }

    const usuario = await prisma.usuario.findUnique({
      where: { id: payload.userId }
    });

    if (!usuario) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    if (usuario.rol !== 'superadmin') {
      return NextResponse.json(
        { error: 'No tienes permisos para eliminar centros de costo' },
        { status: 403 }
      );
    }

    const centroExistente = await prisma.centroCosto.findUnique({ where: { id } });

    if (!centroExistente) {
      return NextResponse.json(
        { error: 'Centro de costo no encontrado' },
        { status: 404 }
      );
    }

    // Regla dura, sin excepción posible: no se puede eliminar una agencia
    // que todavía tenga algún usuario asociado (como centro principal o
    // como centro adicional de un usuario multi-centro) - hay que
    // reasignarlos o eliminarlos primero, desde la pantalla de usuarios.
    // Esto nunca se salta, ni siquiera con confirmación.
    const [usuariosCount, usuariosAdicionalesCount] = await Promise.all([
      prisma.usuario.count({ where: { centroCostoId: id } }),
      prisma.usuarioCentroCosto.count({ where: { centroCostoId: id } }),
    ]);

    const totalUsuarios = usuariosCount + usuariosAdicionalesCount;

    if (totalUsuarios > 0) {
      return NextResponse.json(
        {
          error: `No se puede eliminar "${centroExistente.nombre}": tiene ${totalUsuarios} usuario(s) asignado(s). Reasígnalos o elimínalos antes de eliminar la agencia.`,
        },
        { status: 400 }
      );
    }

    const productosCount = await prisma.producto.count({
      where: { centroCostoId: id }
    });

    // Si tiene productos (o cualquier otra información propia del
    // centro), no se borra directo: el frontend debe reenviar la petición
    // con { confirmar: true } después de que el superadmin escriba la
    // palabra "confirmar" - ver centros-costo-config.tsx. Sin productos,
    // no hace falta: no hay nada que perder.
    const body = await request.json().catch(() => ({}));
    const confirmar = body?.confirmar === true;

    if (productosCount > 0 && !confirmar) {
      return NextResponse.json(
        {
          error: `"${centroExistente.nombre}" tiene ${productosCount} producto(s) registrados. Para eliminarla junto con toda su información, hay que confirmarlo explícitamente.`,
          requiereConfirmacion: true,
          productosCount,
        },
        { status: 409 }
      );
    }

    // Transacción: si borrar los productos funciona pero borrar la agencia
    // falla (o viceversa), se revierte todo - nunca queda la agencia
    // "a medias" (productos ya borrados pero agencia todavía viva, o al
    // revés). El timeout se amplía porque borrar muchos productos de una
    // sola agencia puede tardar más que el límite por defecto de Prisma;
    // esto es una transacción aislada de esta única petición, no afecta
    // el rendimiento del resto del sistema. Solo se tocan los productos de
    // ESTA agencia (centroCostoId = id, columna indexada) - el resto de
    // agencias queda completamente intacto.
    await prisma.$transaction(
      async (tx) => {
        if (productosCount > 0) {
          await tx.producto.deleteMany({ where: { centroCostoId: id } });
        }
        await tx.centroCosto.delete({ where: { id } });
      },
      { timeout: 30000 }
    );

    return NextResponse.json({
      mensaje: 'Agencia eliminada correctamente',
      productosEliminados: productosCount,
    });
  } catch (error: any) {
    console.error('Error al eliminar centro de costo:', error);

    if (error.code === 'P2025') {
      return NextResponse.json(
        { error: 'Centro de costo no encontrado' },
        { status: 404 }
      );
    }

    if (error.code === 'P2003') {
      return NextResponse.json(
        { error: 'No se puede eliminar el centro porque tiene información asociada que lo impide' },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: 'Error al eliminar centro de costo' },
      { status: 500 }
    );
  }
}