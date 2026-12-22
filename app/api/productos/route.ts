import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { desencriptarCosto } from '@/lib/encryption';
import { generarCodigoBarrasUnico } from '@/lib/barcode-generator';
import { verifyToken } from '@/lib/jwt';
import { derivarCentrosDeUsuario } from '@/lib/user-centros';
import { esPrecioMenorQueCosto, registrarAlertaPrecioMenorCosto } from '@/lib/historial-alertas';

// GET - Listar productos filtrados por centro de costo, con paginación, filtros y búsqueda
export async function GET(request: Request) {
  try {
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
      where: { id: payload.userId },
      include: {
        centroCosto: true,
        centrosCostoAdicionales: { include: { centroCosto: true } },
      }
    });

    if (!usuario) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const pageSize = Math.min(20000, Math.max(1, parseInt(searchParams.get('pageSize') || '50', 10) || 50));
    const search = searchParams.get('search')?.trim();
    const proveedor = searchParams.get('proveedor');
    const unidades = searchParams.get('unidades');
    const seccion = searchParams.get('seccion');
    // Pese al nombre del parámetro (se mantiene así para no tocar al
    // frontend), esto ya no es un id de usuario sino su NOMBRE - ver
    // filtroPersonaId más abajo, que lo resuelve a todas las cuentas que
    // comparten ese nombre.
    const nombrePersona = searchParams.get('creadoPorId');
    const centroCostoId = searchParams.get('centroCostoId');
    // Coincidencia exacta por referencia, usada por el flujo de "agregar cantidad"
    const referencia = searchParams.get('referencia')?.trim();
    const estado = searchParams.get('estado') || 'todos';
    const cantidadFiltro = searchParams.get('cantidad') || 'todos'; // 'con' | 'sin' | 'todos'
    const anioActual = new Date().getFullYear();

    // Construir filtro según el rol
    let whereClause: any = {};

    if (usuario.rol === 'superadmin') {
      // SuperAdmin ve TODOS los productos, opcionalmente filtrados por un centro específico
      if (centroCostoId && centroCostoId !== 'todos') {
        whereClause.centroCostoId = centroCostoId;
      }
    } else if (usuario.rol === 'admin' || usuario.rol === 'asesor') {
      // Usuario multi-centro: se filtra por el centro activo indicado por
      // el frontend (menú hamburguesa), validando que tenga acceso a él.
      // Si no viene ninguno, se filtra por TODOS sus centros asignados -
      // para un usuario de un solo centro esto equivale exactamente al
      // comportamiento de siempre (whereClause.centroCostoId = su único id).
      const centrosAsignados = derivarCentrosDeUsuario(usuario);

      if (centrosAsignados.length === 0) {
        return NextResponse.json(
          { error: 'Usuario sin centro de costo asignado' },
          { status: 403 }
        );
      }

      if (centroCostoId && centroCostoId !== 'todos') {
        const tieneAcceso = centrosAsignados.some((c) => c.id === centroCostoId);
        if (!tieneAcceso) {
          return NextResponse.json(
            { error: 'No tienes acceso a ese centro de costo' },
            { status: 403 }
          );
        }
        whereClause.centroCostoId = centroCostoId;
      } else {
        whereClause.centroCostoId = { in: centrosAsignados.map((c) => c.id) };
      }
    }

    if (proveedor && proveedor !== 'todos') whereClause.proveedor = proveedor;
    if (unidades && unidades !== 'todos') whereClause.unidades = unidades;
    if (seccion && seccion !== 'todos') whereClause.seccion = seccion;
    if (referencia) whereClause.referencia = referencia.toUpperCase();

    if (estado === 'activos') {
      whereClause.anioInventario = anioActual;
    } else if (estado === 'inactivos') {
      whereClause.anioInventario = { not: anioActual };
    }
    // 'todos' -> sin filtro por año

    if (cantidadFiltro === 'con') {
      whereClause.cantidad = { gt: 0 };
    } else if (cantidadFiltro === 'sin') {
      whereClause.cantidad = 0;
    }
    // 'todos' -> sin filtro por cantidad

    // Filtro "Usuario": coincide si la persona CREÓ el producto o si fue
    // quien lo EDITÓ por última vez (antes solo miraba quién lo creó) - ver
    // columna "Creado/Editado por" en productos-table.tsx. Se filtra por
    // NOMBRE y no por id de cuenta: si la misma persona tiene dos cuentas
    // con el mismo nombre (p. ej. una por agencia), "filtrar por Ivanna"
    // debe traer lo que CUALQUIERA de sus cuentas creó o editó, no solo
    // una - de ahí la consulta de abajo para resolver el nombre a todas
    // las cuentas que lo comparten.
    let personaIds: string[] | null = null;
    if (nombrePersona && nombrePersona !== 'todos') {
      const cuentasConEseNombre = await prisma.usuario.findMany({
        where: { nombre: nombrePersona },
        select: { id: true },
      });
      personaIds = cuentasConEseNombre.map((u) => u.id);
    }

    const searchOr = search
      ? [
          { producto: { contains: search, mode: 'insensitive' as const } },
          { codigo: { contains: search, mode: 'insensitive' as const } },
          { referencia: { contains: search, mode: 'insensitive' as const } },
          { proveedor: { contains: search, mode: 'insensitive' as const } },
          { embalaje: { contains: search, mode: 'insensitive' as const } },
          { seccion: { contains: search, mode: 'insensitive' as const } },
        ]
      : null;

    // whereClause solo puede tener una clave "OR" - si el filtro de persona
    // y la búsqueda de texto están activos a la vez, cada uno aporta su
    // propio OR, así que se combinan con AND en vez de que uno pise al otro.
    const personaOr = personaIds
      ? [{ creadoPorId: { in: personaIds } }, { editadoPorId: { in: personaIds } }]
      : null;

    // Para el desglose "Productos creados (X)" / "Productos editados (Y)"
    // que se muestra junto al título cuando el filtro "Usuario" está
    // activo: mismos filtros base (centro, proveedor, estado, etc.) más
    // búsqueda si hay, pero cada uno mirando solo su propio campo (sin el
    // OR de arriba) - así "creados" y "editados" se cuentan por separado.
    const whereCreados = personaIds
      ? { ...whereClause, creadoPorId: { in: personaIds }, ...(searchOr ? { OR: searchOr } : {}) }
      : null;
    const whereEditados = personaIds
      ? { ...whereClause, editadoPorId: { in: personaIds }, ...(searchOr ? { OR: searchOr } : {}) }
      : null;

    if (personaOr && searchOr) {
      whereClause.AND = [{ OR: personaOr }, { OR: searchOr }];
    } else if (personaOr) {
      whereClause.OR = personaOr;
    } else if (searchOr) {
      whereClause.OR = searchOr;
    }

    const includeRelaciones = {
      centroCosto: {
        select: {
          id: true,
          nombre: true,
        }
      },
      creadoPor: {
        select: {
          nombre: true,
          email: true,
          rol: true,
        }
      },
      editadoPor: {
        select: {
          nombre: true,
          email: true,
          rol: true,
        }
      }
    };

    const [productosIniciales, totalInicial, totalCreados, totalEditados] = await Promise.all([
      prisma.producto.findMany({
        where: whereClause,
        // Los productos que acaban de pasar de cantidad 0 a una cantidad
        // positiva (ver ultimoConteoAt en schema.prisma) van primero, del
        // más reciente al más antiguo - un simple ajuste de stock sobre un
        // producto que ya tenía cantidad no cambia este orden. El resto
        // cae al orden de siempre (más nuevo primero).
        orderBy: [
          { ultimoConteoAt: { sort: 'desc', nulls: 'last' } },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: includeRelaciones,
      }),
      prisma.producto.count({ where: whereClause }),
      // Solo se piden si el filtro "Usuario" está activo - en el resto de
      // los casos no se agrega ninguna consulta de más.
      whereCreados ? prisma.producto.count({ where: whereCreados }) : Promise.resolve(undefined),
      whereEditados ? prisma.producto.count({ where: whereEditados }) : Promise.resolve(undefined),
    ]);

    let productos = productosIniciales;
    let total = totalInicial;

    // Fallback a coincidencia parcial de referencia si no hubo resultados exactos
    if (referencia && total === 0) {
      const whereFallback = { ...whereClause };
      whereFallback.referencia = { contains: referencia.toUpperCase(), mode: 'insensitive' };

      const [productosFallback, totalFallback] = await Promise.all([
        prisma.producto.findMany({
          where: whereFallback,
          orderBy: [
            { ultimoConteoAt: { sort: 'desc', nulls: 'last' } },
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
          skip: (page - 1) * pageSize,
          take: pageSize,
          include: includeRelaciones,
        }),
        prisma.producto.count({ where: whereFallback }),
      ]);

      productos = productosFallback;
      total = totalFallback;
    }

    return NextResponse.json({
      productos,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        // Solo presentes cuando el filtro "Usuario" está activo (ver
        // personaIds arriba) - el frontend los usa para mostrar
        // "Productos creados (X)" / "Productos editados (Y)" junto al
        // título, en vez del total genérico.
        ...(personaIds ? { totalCreados, totalEditados } : {}),
      },
    });
  } catch (error) {
    console.error('Error al obtener productos:', error);
    return NextResponse.json(
      { error: 'Error al obtener productos' },
      { status: 500 }
    );
  }
}

// POST - Crear un nuevo producto
export async function POST(request: Request) {
  try {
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

    const userId = payload.userId;
    const body = await request.json();

    console.log('📦 Creando producto con código:', body.codigo);

    const [usuario, codigoBarras] = await Promise.all([
      prisma.usuario.findUnique({
        where: { id: userId },
        include: {
          centroCosto: true,
          centrosCostoAdicionales: { include: { centroCosto: true } },
        }
      }),
      generarCodigoBarrasUnico(body.codigo, body.costo, prisma),
    ]);

    if (!usuario) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    // Determinar en qué centro de costo se crea el producto. Para
    // superadmin no aplica (siempre null, como antes). Para admin/asesor:
    // si el frontend manda un centroCostoId explícito (el "activo" del
    // menú hamburguesa), se valida que tenga acceso a él; si no manda
    // nada, se usa su primer centro asignado - así un usuario de un solo
    // centro sigue funcionando exactamente igual que antes.
    let centroCostoIdAsignado: string | null = usuario.centroCostoId;

    if (usuario.rol !== 'superadmin') {
      const centrosAsignados = derivarCentrosDeUsuario(usuario);

      if (centrosAsignados.length === 0) {
        return NextResponse.json(
          { error: 'Usuario sin centro de costo asignado' },
          { status: 403 }
        );
      }

      if (body.centroCostoId) {
        const tieneAcceso = centrosAsignados.some((c) => c.id === body.centroCostoId);
        if (!tieneAcceso) {
          return NextResponse.json(
            { error: 'No tienes acceso a ese centro de costo' },
            { status: 403 }
          );
        }
        centroCostoIdAsignado = body.centroCostoId;
      } else {
        centroCostoIdAsignado = centrosAsignados[0].id;
      }
    }

    // Avisa si ya existe un producto con esta referencia en la misma
    // agencia (la referencia es el criterio que el usuario reconoce como
    // "el mismo producto" - ver buscarPorReferencia en producto-form.tsx).
    // No bloquea: el frontend le pregunta al usuario si quiere continuar
    // de todas formas y, si confirma, reenvía con confirmarDuplicado=true.
    const referenciaNormalizada = body.referencia.trim().toUpperCase();

    if (centroCostoIdAsignado && !body.confirmarDuplicado) {
      const duplicado = await prisma.producto.findFirst({
        where: {
          referencia: referenciaNormalizada,
          centroCostoId: centroCostoIdAsignado,
        },
        select: { id: true },
      });

      if (duplicado) {
        return NextResponse.json(
          { error: 'Ya existe uno o varios productos con esta misma referencia', duplicado: true },
          { status: 409 }
        );
      }
    }

    const costoReal = desencriptarCosto(body.costo);
    const precioVentaNum = parseFloat(body.precioVenta);

    // Si el precio de venta queda por debajo del costo, se bloquea el
    // guardado hasta que el usuario confirme explícitamente que quiere
    // continuar así (mismo patrón que la referencia duplicada arriba). La
    // respuesta nunca incluye los valores, para no exponer el costo
    // descifrado en una alerta que puede ver cualquier rol.
    const precioMenorQueCosto = esPrecioMenorQueCosto(precioVentaNum, costoReal);

    if (precioMenorQueCosto && !body.confirmarPrecioMenorCosto) {
      return NextResponse.json(
        {
          error: 'El precio de venta es menor al costo registrado. Revísalo antes de continuar.',
          precioMenorCosto: true,
        },
        { status: 409 }
      );
    }

    console.log('🔢 Código de barras generado:', codigoBarras);

    const cantidad = parseFloat(body.cantidad);

    // Del conteo físico: cuánto de "cantidad" está en mal estado. Opcional
    // (0 si no viene) y nunca puede superar la cantidad total - se acota en
    // vez de rechazar el guardado por esto, ya que no es un dato sensible
    // como el costo.
    const cantidadDanadaNum = Math.min(
      Math.max(0, parseFloat(body.cantidadDanada) || 0),
      cantidad
    );

    const producto = await prisma.producto.create({
      data: {
        proveedor: body.proveedor.trim().toUpperCase(),
        referencia: referenciaNormalizada,
        producto: body.producto.trim().toUpperCase(),
        cantidad: cantidad,
        cantidadDanada: cantidadDanadaNum,
        unidades: body.unidades.trim().toUpperCase(),
        seccion: body.seccion ? body.seccion.trim().toUpperCase() : null,
        costo: body.costo.trim().toUpperCase(),
        costoReal: costoReal,
        precioVenta: body.precioVenta,
        codigo: body.codigo,
        codigoBarras: codigoBarras,
        embalaje: body.embalaje ? body.embalaje.trim().toUpperCase() : null,
        creadoPorId: userId,
        // Marca el producto como creado ahora: queda de primero en la tabla
        // y muestra "HOY" + "CREADO" durante el día.
        ultimoConteoAt: new Date(),
        ultimoMovimientoTipo: 'creado',
        centroCostoId: centroCostoIdAsignado,
        // Si nace con cantidad 0, arranca en rojo (pendiente) en vez de
        // verde - así cuando después hagan el conteo físico y le pongan
        // cantidad, el cambio de cantidad lo pasa a verde automáticamente
        // (ver cantidadCambio en app/api/productos/[id]/route.ts), igual que
        // cualquier otro producto pendiente.
        anioInventario: cantidad === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear(),
      },
      include: {
        centroCosto: {
          select: {
            id: true,
            nombre: true,
          }
        },
        creadoPor: {
          select: {
            nombre: true,
            email: true,
          }
        }
      }
    });

    console.log('✅ Producto creado:', producto);

    if (precioMenorQueCosto) {
      await registrarAlertaPrecioMenorCosto({
        productoId: producto.id,
        centroCostoId: centroCostoIdAsignado,
        usuarioId: userId,
        costoNuevo: costoReal,
        precioVentaNuevo: precioVentaNum,
      });
    }

    // No se registra movimiento de valor al crear: "Movimientos" solo
    // trackea cambios de costo (ver lib/movimientos-inventario.ts), y un
    // producto nuevo no tiene un costo "anterior" con el que compararse.

    return NextResponse.json(producto, { status: 201 });
  } catch (error: any) {
    console.error('❌ Error al crear producto:', error);

    if (error.code === 'P2002') {
      return NextResponse.json(
        { error: 'Error al generar código de barras único. Intenta de nuevo.' },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: 'Error al crear producto' },
      { status: 500 }
    );
  }
}