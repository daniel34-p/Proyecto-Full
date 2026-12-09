'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Plus, Trash2, Building2, Loader2, Power, Pencil, Check, X, FolderPlus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

interface CentroCosto {
  id: string;
  nombre: string;
  activo: boolean;
  // Si esta agencia puede crear NUEVOS departamentos además de los que ya
  // tiene (catálogo global de "secciones" - ver puedeCrearDepartamentos en
  // schema.prisma). Por defecto false para todas.
  puedeCrearDepartamentos: boolean;
  _count?: {
    usuarios: number;
    // Usuarios multi-centro que tienen esta agencia como adicional (además
    // de su centro principal) - ver UsuarioCentroCosto en schema.prisma.
    // También bloquea la eliminación, igual que "usuarios".
    usuariosAdicionales: number;
    productos: number;
  };
}

interface CentrosCostoConfigProps {
  isOpen: boolean;
  onClose: () => void;
  onCentroCreado?: () => void;
}

export function CentrosCostoConfig({ isOpen, onClose, onCentroCreado }: CentrosCostoConfigProps) {
  const [centros, setCentros] = useState<CentroCosto[]>([]);
  const [nuevoCentro, setNuevoCentro] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [nombreEditado, setNombreEditado] = useState('');
  const [guardandoId, setGuardandoId] = useState<string | null>(null);
  const [error, setError] = useState('');
  // Confirmación escrita: solo se usa cuando la agencia a borrar tiene
  // productos (o cualquier otra información) - sin eso, un confirm()
  // simple es suficiente porque no hay nada que perder.
  const [centroAEliminar, setCentroAEliminar] = useState<CentroCosto | null>(null);
  const [textoConfirmacion, setTextoConfirmacion] = useState('');

  useEffect(() => {
    if (isOpen) {
      cargarCentros();
    }
  }, [isOpen]);

  const cargarCentros = async () => {
    setLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('token');
      const response = await fetch('/api/centros-costo', {
        headers: {
          'Authorization': token ? `Bearer ${token}` : '',
        },
      });

      if (!response.ok) {
        throw new Error('Error al cargar centros de costo');
      }

      const data = await response.json();
      setCentros(data);
    } catch (err: any) {
      setError(err.message || 'Error al cargar centros de costo');
      console.error('Error:', err);
    } finally {
      setLoading(false);
    }
  };

  const agregarCentro = async () => {
    if (!nuevoCentro.trim()) {
      setError('Ingresa un nombre para el centro de costo');
      return;
    }

    if (centros.some(c => c.nombre.toLowerCase() === nuevoCentro.trim().toLowerCase())) {
      setError('Ya existe un centro de costo con ese nombre');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const token = localStorage.getItem('token');
      const response = await fetch('/api/centros-costo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          nombre: nuevoCentro.trim(),
          activo: true,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al crear centro de costo');
      }

      const nuevoCentroCreado = await response.json();
      setCentros([...centros, nuevoCentroCreado]);
      setNuevoCentro('');

      if (onCentroCreado) {
        onCentroCreado();
      }
    } catch (err: any) {
      setError(err.message || 'Error al crear centro de costo');
      console.error('Error:', err);
    } finally {
      setSubmitting(false);
    }
  };

  const toggleActivoCentro = async (id: string, activo: boolean) => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/centros-costo/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ activo: !activo }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al actualizar centro');
      }

      await cargarCentros();
      // Avisa al padre (p.ej. la vista de Sucursales) para que refresque
      // su propia lista y el centro desaparezca/reaparezca donde aplique.
      if (onCentroCreado) onCentroCreado();
    } catch (err: any) {
      setError(err.message || 'Error al actualizar centro de costo');
      console.error('Error:', err);
    }
  };

  const toggleCrearDepartamentos = async (id: string, puedeCrearDepartamentos: boolean) => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/centros-costo/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ puedeCrearDepartamentos: !puedeCrearDepartamentos }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al actualizar centro');
      }

      await cargarCentros();
    } catch (err: any) {
      setError(err.message || 'Error al actualizar centro de costo');
      console.error('Error:', err);
    }
  };

  const iniciarEdicion = (centro: CentroCosto) => {
    setEditandoId(centro.id);
    setNombreEditado(centro.nombre);
    setError('');
  };

  const cancelarEdicion = () => {
    setEditandoId(null);
    setNombreEditado('');
    setError('');
  };

  const guardarNombre = async (centro: CentroCosto) => {
    const nombre = nombreEditado.trim();

    if (!nombre) {
      setError('El nombre del centro de costo no puede estar vacío');
      return;
    }

    if (nombre === centro.nombre) {
      cancelarEdicion();
      return;
    }

    if (centros.some(c => c.id !== centro.id && c.nombre.toLowerCase() === nombre.toLowerCase())) {
      setError('Ya existe un centro de costo con ese nombre');
      return;
    }

    setGuardandoId(centro.id);
    setError('');

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/centros-costo/${centro.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ nombre }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al actualizar centro de costo');
      }

      setEditandoId(null);
      setNombreEditado('');
      await cargarCentros();
      if (onCentroCreado) onCentroCreado();
    } catch (err: any) {
      setError(err.message || 'Error al actualizar centro de costo');
      console.error('Error:', err);
    } finally {
      setGuardandoId(null);
    }
  };

  // NUEVO: eliminación definitiva, en dos pasos según qué tenga la agencia:
  //   - Usuarios asignados (principal o adicional): bloqueo duro, ni
  //     siquiera se ofrece confirmar - hay que reasignarlos/eliminarlos
  //     primero desde Usuarios.
  //   - Sin usuarios pero CON productos/información: pide escribir la
  //     palabra "confirmar" (ver diálogo más abajo) antes de borrar, ya
  //     que esto también borra todos sus productos.
  //   - Sin usuarios ni productos: no hay nada que perder, un confirm()
  //     simple alcanza.
  const iniciarEliminacion = (centro: CentroCosto) => {
    setError('');

    const totalUsuarios = (centro._count?.usuarios ?? 0) + (centro._count?.usuariosAdicionales ?? 0);
    if (totalUsuarios > 0) {
      setError(
        `No se puede eliminar "${centro.nombre}": tiene ${totalUsuarios} usuario(s) asignado(s). Reasígnalos o elimínalos desde Usuarios antes de eliminar la agencia.`
      );
      return;
    }

    const totalProductos = centro._count?.productos ?? 0;
    if (totalProductos === 0) {
      if (confirm(`¿Eliminar definitivamente "${centro.nombre}"? Esta acción no se puede deshacer.`)) {
        ejecutarEliminacion(centro, false);
      }
      return;
    }

    // Tiene productos/información: se pide escribir "confirmar" en vez de
    // un confirm() del navegador, para que borrar algo con datos reales
    // sea un paso deliberado y no un clic accidental.
    setCentroAEliminar(centro);
    setTextoConfirmacion('');
  };

  const ejecutarEliminacion = async (centro: CentroCosto, confirmar: boolean) => {
    setEliminandoId(centro.id);
    setError('');

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/centros-costo/${centro.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ confirmar }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al eliminar centro de costo');
      }

      setCentroAEliminar(null);
      setTextoConfirmacion('');
      await cargarCentros();
      if (onCentroCreado) onCentroCreado();
    } catch (err: any) {
      setError(err.message || 'Error al eliminar centro de costo');
      console.error('Error:', err);
    } finally {
      setEliminandoId(null);
    }
  };

  return (
    <>
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-blue-600" />
            Gestionar Centros de Costo
          </DialogTitle>
          <DialogDescription>
            Administra los centros de costo disponibles en el sistema
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Agregar nuevo centro */}
          <div className="space-y-2">
            <Label htmlFor="nuevo">Nuevo Centro de Costo</Label>
            <div className="flex gap-2">
              <Input
                id="nuevo"
                value={nuevoCentro}
                onChange={(e) => {
                  setNuevoCentro(e.target.value);
                  setError('');
                }}
                placeholder="Ej: Metroherrajes"
                onKeyPress={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    agregarCentro();
                  }
                }}
                disabled={submitting}
              />
              <Button
                onClick={agregarCentro}
                size="sm"
                disabled={submitting || !nuevoCentro.trim()}
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>

          {/* Mensaje de error */}
          {error && (
            <div className="p-3 text-sm text-red-500 bg-red-50 rounded-md border border-red-200">
              {error}
            </div>
          )}

          {/* Lista de centros actuales */}
          <div className="space-y-2">
            <Label>Centros de Costo Existentes</Label>

            {loading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
              </div>
            ) : centros.length === 0 ? (
              <div className="text-center py-8 text-gray-500 text-sm">
                No hay centros de costo registrados
              </div>
            ) : (
              <div className="border rounded-md p-3 max-h-72 overflow-y-auto space-y-2">
                {centros.map((centro) => (
                  <div
                    key={centro.id}
                    className="flex justify-between items-center p-3 bg-gray-50 rounded-md hover:bg-gray-100 transition-colors"
                  >
                    <div className="flex-1">
                      {editandoId === centro.id ? (
                        <div className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 text-blue-600 flex-shrink-0" />
                          <Input
                            value={nombreEditado}
                            onChange={(e) => {
                              setNombreEditado(e.target.value);
                              setError('');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                guardarNombre(centro);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                cancelarEdicion();
                              }
                            }}
                            className="h-8"
                            autoFocus
                            disabled={guardandoId === centro.id}
                          />
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 text-blue-600" />
                          <span className="font-medium">{centro.nombre}</span>
                          {centro.activo ? (
                            <Badge variant="outline" className="bg-green-50 text-green-700 border-green-300">
                              Activo
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-gray-100 text-gray-600 border-gray-300">
                              Inactivo
                            </Badge>
                          )}
                          {centro.puedeCrearDepartamentos && (
                            <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-300">
                              Puede crear departamentos
                            </Badge>
                          )}
                        </div>
                      )}
                      {centro._count && editandoId !== centro.id && (() => {
                        const totalUsuarios = centro._count.usuarios + centro._count.usuariosAdicionales;
                        return (
                          <div className="text-xs text-gray-500 mt-1 ml-6">
                            {totalUsuarios} usuario{totalUsuarios !== 1 ? 's' : ''} • {' '}
                            {centro._count.productos} producto{centro._count.productos !== 1 ? 's' : ''}
                          </div>
                        );
                      })()}
                    </div>
                    <div className="flex items-center gap-1">
                      {editandoId === centro.id ? (
                        <>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => guardarNombre(centro)}
                            disabled={guardandoId === centro.id || !nombreEditado.trim()}
                            title="Guardar nombre"
                          >
                            {guardandoId === centro.id ? (
                              <Loader2 className="h-4 w-4 animate-spin text-green-600" />
                            ) : (
                              <Check className="h-4 w-4 text-green-600" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={cancelarEdicion}
                            disabled={guardandoId === centro.id}
                            title="Cancelar"
                          >
                            <X className="h-4 w-4 text-gray-500" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => iniciarEdicion(centro)}
                            title="Editar nombre"
                          >
                            <Pencil className="h-4 w-4 text-blue-600" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => toggleActivoCentro(centro.id, centro.activo)}
                            title={centro.activo ? 'Desactivar (deja de verse en Sucursales)' : 'Activar de nuevo'}
                          >
                            <Power className={`h-4 w-4 ${centro.activo ? 'text-amber-600' : 'text-green-600'}`} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => toggleCrearDepartamentos(centro.id, centro.puedeCrearDepartamentos)}
                            title={
                              centro.puedeCrearDepartamentos
                                ? 'Quitar permiso para crear nuevos departamentos'
                                : 'Permitir crear nuevos departamentos'
                            }
                          >
                            <FolderPlus className={`h-4 w-4 ${centro.puedeCrearDepartamentos ? 'text-blue-600' : 'text-gray-400'}`} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => iniciarEliminacion(centro)}
                            disabled={eliminandoId === centro.id}
                            title="Eliminar definitivamente"
                          >
                            {eliminandoId === centro.id ? (
                              <Loader2 className="h-4 w-4 animate-spin text-red-600" />
                            ) : (
                              <Trash2 className="h-4 w-4 text-red-600" />
                            )}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Información */}
          <div className="bg-blue-50 border border-blue-200 rounded-md p-3 text-xs text-blue-700">
            <p className="font-semibold mb-1">💡 Información:</p>
            <ul className="space-y-1 ml-4">
              <li>• Puedes editar el nombre de un centro con el lápiz; el cambio se refleja en todos sus usuarios y productos</li>
              <li>• Un centro desactivado deja de aparecer en la vista de Sucursales y no se puede asignar a nuevos usuarios</li>
              <li>• Los usuarios existentes mantienen su centro aunque esté inactivo</li>
              <li>• Eliminar es permanente. Solo se puede hacer si el centro no tiene usuarios asignados; si tiene productos, hay que escribir &quot;confirmar&quot; para borrarlos junto con la agencia</li>
              <li>• El ícono de carpeta controla si esa agencia puede crear nuevos departamentos (sección) además de los que ya tiene - por defecto ninguna puede</li>
            </ul>
          </div>

          <Button onClick={onClose} className="w-full">
            Cerrar
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    {/* Confirmación escrita: solo aparece cuando la agencia a eliminar
        tiene productos (ver iniciarEliminacion arriba) - sin esto, un
        clic accidental en el ícono de basura podría borrar inventario
        real sin que la persona se detenga a pensarlo. Va como diálogo
        hermano (no anidado dentro del de arriba) para que cada uno
        maneje su propio overlay/foco sin pisarse. */}
    <Dialog
        open={!!centroAEliminar}
        onOpenChange={(open) => {
          if (!open) {
            setCentroAEliminar(null);
            setTextoConfirmacion('');
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700">
              <Trash2 className="h-5 w-5" />
              Eliminar &quot;{centroAEliminar?.nombre}&quot;
            </DialogTitle>
            <DialogDescription>
              Esta agencia tiene <strong>{centroAEliminar?._count?.productos ?? 0} producto(s)</strong>.
              Al eliminarla se borrarán también todos sus productos y la información propia de esta
              agencia (catálogo de proveedores/unidades, etc.), sin afectar a ninguna otra agencia.
              Esta acción no se puede deshacer.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div>
              <Label htmlFor="texto-confirmacion">
                Escribe <strong>confirmar</strong> para continuar
              </Label>
              <Input
                id="texto-confirmacion"
                value={textoConfirmacion}
                onChange={(e) => setTextoConfirmacion(e.target.value)}
                placeholder="confirmar"
                autoFocus
                disabled={!!eliminandoId}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && textoConfirmacion.trim().toLowerCase() === 'confirmar' && centroAEliminar) {
                    e.preventDefault();
                    ejecutarEliminacion(centroAEliminar, true);
                  }
                }}
              />
            </div>

            {error && (
              <div className="p-3 text-sm text-red-500 bg-red-50 rounded-md border border-red-200">
                {error}
              </div>
            )}

            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setCentroAEliminar(null);
                  setTextoConfirmacion('');
                  setError('');
                }}
                disabled={!!eliminandoId}
              >
                Cancelar
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                disabled={textoConfirmacion.trim().toLowerCase() !== 'confirmar' || !!eliminandoId}
                onClick={() => centroAEliminar && ejecutarEliminacion(centroAEliminar, true)}
              >
                {eliminandoId === centroAEliminar?.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'Eliminar definitivamente'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}