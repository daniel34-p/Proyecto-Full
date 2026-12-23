'use client';

import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { productoSchema, ProductoFormData } from '@/lib/validations';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useState, useEffect, useId } from 'react';
import { Plus, Search, X, PackagePlus, PackageMinus, ChevronRight, Printer, AlertTriangle } from 'lucide-react';
import { OpcionesConfig } from '@/components/opciones-config';
import { BarcodeDisplay } from '@/components/barcode-display';
import { useAuth } from '@/lib/auth-context';
import { marcarCambiosSinGuardar } from '@/lib/unsaved-changes';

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
  createdAt: string;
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

interface ProductoFormProps {
  onSuccess: (producto?: Producto, wasEditing?: boolean) => void;
  productoToEdit?: Producto | null;
  onCancelEdit?: () => void;
  mostrarBusqueda?: boolean; // Nuevo prop para controlar si se muestra la búsqueda
  centroCostoId?: string;       // NUEVO: centro de costo activo (multi-centro)
  centroCostoNombre?: string;   // NUEVO: nombre del centro activo, para mensajes
  // NUEVO: llega desde el botón "Revisar" del Historial (ver
  // historial-alertas-view.tsx) - resalta el/los campos que originaron la
  // alerta y hace scroll+foco hacia el primero, para que no se pierdan
  // entre el resto del formulario.
  camposConAdvertencia?: { campos: Array<'costo' | 'precioVenta'>; mensaje: string } | null;
}

// Resultado del buscador cruzado entre agencias (GET /api/productos/buscar-referencia).
// Es intencionalmente más liviano que Producto: no trae id, costoReal, ni
// datos de la agencia salvo el nombre (no está disponible ni debería
// mostrarse info de otra sucursal más allá de lo necesario para clonar).
interface CatalogoResultado {
  proveedor: string;
  referencia: string;
  producto: string;
  unidades: string;
  seccion: string | null;
  costo: string;
  precioVenta: string;
  codigo: string;
  embalaje: string | null;
  agencias: string[];
}

// Ocultado temporalmente a pedido del usuario - la lógica y los estados de
// búsqueda siguen intactos, solo no se renderiza la sección en el formulario.
const MOSTRAR_REIMPRIMIR_ETIQUETA = false;

// Departamento retirado (fusionado con "HERRAJES"). Se filtra siempre, aunque
// algún navegador todavía lo tenga guardado en su localStorage de una
// personalización previa, para que nadie vuelva a verlo ni a seleccionarlo.
const DEPARTAMENTO_RETIRADO = 'HERRAJES ALEA';
const sinDepartamentoRetirado = (lista: string[]) =>
  lista.filter((s) => s.trim().toUpperCase() !== DEPARTAMENTO_RETIRADO);

// Garantiza que el valor actual del campo (al editar un producto, al
// clonarlo desde el catálogo de otra agencia, o mientras el catálogo del
// centro todavía está cargando) aparezca en el desplegable aunque todavía
// no esté en la lista que llegó del servidor - así el campo nunca se ve
// vacío aunque el dato sí esté guardado. Es solo para esta lectura (no
// modifica el catálogo real), por eso se calcula al renderizar en vez de
// guardarse en el estado - evita el problema de que un fetch que llega
// tarde pise con un setState lo que ya se había agregado.
const conValorAsegurado = (lista: string[], valor?: string | null) =>
  valor && !lista.includes(valor) ? [...lista, valor] : lista;

// Cantidad con separadores de miles (formato colombiano: 1.234,56).
// El formulario guarda el valor SIN separadores ("1234.56"), porque
// parseFloat("1.234") daría 1.234 en vez de 1234; el formato es solo visual.
const formatearMiles = (valor: string) => {
  const [entero, decimal] = valor.split('.');
  const conPuntos = entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decimal === undefined ? conPuntos : `${conPuntos},${decimal}`;
};

// Convierte lo escrito en el input al valor que se guarda (máx. 2 decimales,
// igual que el step="0.01" que tenía antes).
const quitarMiles = (texto: string) => {
  const [entero, ...resto] = texto.replace(/[^\d,]/g, '').split(',');
  return resto.length ? `${entero || '0'}.${resto.join('').slice(0, 2)}` : entero;
};

const manejarCantidad = (
  e: React.ChangeEvent<HTMLInputElement>,
  onChange: (valor: string) => void
) => {
  const input = e.target;
  let texto = input.value;
  const cursor = input.selectionStart ?? texto.length;

  // Si el usuario teclea un punto como decimal ("62.5"), se toma como coma;
  // si no, se borraría como separador de miles y quedaría 625.
  if ((e.nativeEvent as InputEvent).data === '.') {
    texto = `${texto.slice(0, cursor - 1)},${texto.slice(cursor)}`;
  }

  const valor = quitarMiles(texto);
  onChange(valor);

  // Al reformatear, React manda el cursor al final: se devuelve a su sitio
  // contando cuántos dígitos/comas había antes de él.
  let faltan = texto.slice(0, cursor).replace(/[^\d,]/g, '').length;
  requestAnimationFrame(() => {
    const formateado = formatearMiles(valor);
    let posicion = 0;
    while (posicion < formateado.length && faltan > 0) {
      if (formateado[posicion] !== '.') faltan--;
      posicion++;
    }
    input.setSelectionRange(posicion, posicion);
  });
};

export function ProductoForm({
  onSuccess,
  productoToEdit,
  onCancelEdit,
  mostrarBusqueda = false,
  centroCostoId,       // NUEVO
  centroCostoNombre,   // NUEVO
  camposConAdvertencia = null,
}: ProductoFormProps) {
  const tieneAdvertencia = (campo: 'costo' | 'precioVenta') =>
    !!camposConAdvertencia?.campos.includes(campo);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  // Cuando una acción falla por sesión vencida (401), se muestra un aviso
  // claro y accionable en vez del mensaje crudo "Token inválido".
  const [sessionExpired, setSessionExpired] = useState(false);
  const { logout, centroCosto } = useAuth();
  // NUEVO: nombre del centro activo, priorizando el prop explícito
  // (multi-centro) sobre el centro único del contexto de auth.
  const nombreCentroActivo = centroCostoNombre ?? centroCosto?.nombre;
  // Mismo criterio para el id: lo usan proveedores/unidades, que ahora son
  // un catálogo propio de cada centro (ver useEffect de cargarOpciones). Al
  // editar, el centro que importa es el del PROPIO producto (su
  // centroCosto) - puede no coincidir con el prop explícito ni con el
  // centro único del usuario (p. ej. un superadmin, que no tiene centro
  // propio, o un asesor multi-centro editando un producto de otra agencia
  // distinta a la que tiene activa ahora mismo). Las vistas que abren el
  // modal de editar no siempre pasan centroCostoId/centroCostoNombre -ver
  // asesor-view.tsx y sucursal-inventario.tsx-, así que sin esto el
  // catálogo se pedía para el centro equivocado (o no se pedía).
  const centroActivoId = productoToEdit?.centroCosto?.id ?? centroCostoId ?? centroCosto?.id;
  const [configModal, setConfigModal] = useState<'proveedores' | 'unidades' | 'secciones' | null>(null);
  // Proveedores y unidades ya no tienen un valor "por defecto" razonable
  // acá: son propios de cada centro, y mostrar BODEGA/ALEA mientras carga
  // sería engañoso para un centro que nunca los ha usado. Arrancan vacíos y
  // se llenan con lo que de verdad tiene ese centro, igual que el resto de
  // desplegables de la app que dependen del centro activo.
  const [proveedores, setProveedores] = useState<string[]>([]);
  const [unidades, setUnidades] = useState<string[]>([]);
  const [secciones, setSecciones] = useState<string[]>(['SESGOS', 'HILOS', 'ENTRETELAS', 'CIERRES', 'REATAS',
        'HERRAJES', 'NAVIDAD', 'MILLARES','ADORNOS', 'CACHARRERIA', 'ELASTICO', 'CORDONES', 'BISUTERIA', 'CINTAS', 'BOTONES',
        'ENCAJES', 'VARIOS', 'APLIQUES']);
  // Si esta agencia tiene permiso para crear NUEVOS departamentos (lo
  // habilita el superadmin desde "Gestionar Centros de Costo") - controla
  // si se muestra el botón "Gestionar Departamentos". Arranca en false
  // (el default real) hasta que responda el GET de abajo, para no mostrar
  // el botón un instante de más mientras carga.
  const [puedeCrearDepartamentos, setPuedeCrearDepartamentos] = useState(false);
  const isEditing = !!productoToEdit;

  // Modal de código de barras para el botón "Guardar e Imprimir"
  const [barcodeModal, setBarcodeModal] = useState<{
    isOpen: boolean;
    codigo: string;
    producto: string;
    embalaje?: string;
    referencia?: string;
    // Opcional: se ejecuta recién cuando el usuario cierra este modal, no
    // al abrirlo. Lo usa "Actualizar e Imprimir" (ver guardarProducto) para
    // no cerrar el formulario de edición antes de tiempo - en pantallas
    // donde ese formulario vive dentro de un modal propio (p. ej. la vista
    // de asesor), cerrarlo de inmediato lo desmonta junto con este mismo
    // modal de código de barras, y nunca llega a mostrarse.
    alCerrar?: () => void;
  }>({ isOpen: false, codigo: '', producto: '' });

  // Estados para búsqueda por referencia
  const [searchRef, setSearchRef] = useState('');
  const [searching, setSearching] = useState(false);
  const [productosEncontrados, setProductosEncontrados] = useState<Producto[]>([]);
  const [productoSeleccionado, setProductoSeleccionado] = useState<Producto | null>(null);
  const [cantidadAgregar, setCantidadAgregar] = useState('');
  const [modoAgregar, setModoAgregar] = useState(false);
  // 'sumar' = entrada de mercancía (comportamiento original), 'restar' =
  // descuento por venta. Mismo buscador y mismo producto seleccionado, solo
  // cambia el signo de la operación sobre la cantidad actual.
  const [operacionCantidad, setOperacionCantidad] = useState<'sumar' | 'restar'>('sumar');

  // Estados para el apartado de "Reimprimir Etiqueta": búsqueda por
  // referencia independiente de la de "Agregar Cantidad" de arriba. Como
  // la referencia puede repetirse (varios productos con la misma), se
  // muestra la lista completa de coincidencias para que el usuario elija
  // cuál etiqueta imprimir, reutilizando el mismo modal BarcodeDisplay.
  const [searchRefEtiqueta, setSearchRefEtiqueta] = useState('');
  const [buscandoEtiqueta, setBuscandoEtiqueta] = useState(false);
  const [productosParaEtiqueta, setProductosParaEtiqueta] = useState<Producto[]>([]);
  const [errorEtiqueta, setErrorEtiqueta] = useState('');
  const [buscoEtiqueta, setBuscoEtiqueta] = useState(false);

  // Buscador de catálogo entre agencias (para clonar un producto que ya
  // existe en otra sucursal, en vez de llenar el formulario desde cero)
  const [searchCatalogo, setSearchCatalogo] = useState('');
  const [resultadosCatalogo, setResultadosCatalogo] = useState<CatalogoResultado[]>([]);
  const [buscandoCatalogo, setBuscandoCatalogo] = useState(false);
  const [mostrarResultadosCatalogo, setMostrarResultadosCatalogo] = useState(false);
  const [avisoYaExisteEnMiAgencia, setAvisoYaExisteEnMiAgencia] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
    setValue,
    reset,
    watch,
    control,
  } = useForm<ProductoFormData>({
    resolver: zodResolver(productoSchema),
    defaultValues: { cantidad: '', precioVenta: '' },
  });

  // Mientras este formulario tenga cambios sin guardar, VersionWatcher no
  // recarga la página sola aunque detecte un despliegue nuevo.
  const formId = useId();
  useEffect(() => {
    marcarCambiosSinGuardar(formId, isDirty);
    return () => marcarCambiosSinGuardar(formId, false);
  }, [formId, isDirty]);

  // Cargar el catálogo de opciones personalizadas (proveedor, unidades,
  // departamento) - antes vivía en localStorage, una copia distinta por
  // navegador; ahora es compartido vía GET /api/opciones. 'secciones' es
  // global; 'proveedores'/'unidades' son propios del centro activo, por eso
  // esta petición necesita centroActivoId y se repite si ese centro cambia
  // (p. ej. al cambiar de agencia en el menú hamburguesa). Una sola
  // petición trae los 3 catálogos juntos.
  useEffect(() => {
    if (!centroActivoId) return;
    let cancelado = false;

    const cargarOpciones = async () => {
      try {
        const token = localStorage.getItem('token');
        const response = await fetch(`/api/opciones?centroCostoId=${encodeURIComponent(centroActivoId)}`, {
          headers: { Authorization: token ? `Bearer ${token}` : '' },
        });

        if (response.status === 401) {
          logout();
          return;
        }
        if (!response.ok || cancelado) return;

        const data = await response.json();
        setProveedores(data.proveedores);
        setUnidades(data.unidades);
        setSecciones(sinDepartamentoRetirado(data.secciones));
        setPuedeCrearDepartamentos(!!data.puedeCrearDepartamentos);
      } catch (error) {
        console.error('Error al cargar opciones del catálogo:', error);
      }
    };

    cargarOpciones();
    return () => {
      cancelado = true;
    };
    // logout() no cambia de identidad de forma relevante para esto, y
    // dejarlo en las dependencias dispararía un fetch de más cada vez que
    // cambia el contexto de auth sin que el centro activo haya cambiado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centroActivoId]);

  // Cargar datos cuando se va a editar
  useEffect(() => {
    if (productoToEdit) {
      setValue('proveedor', productoToEdit.proveedor);
      setValue('referencia', productoToEdit.referencia);
      setValue('producto', productoToEdit.producto);
      // El campo "cantidad" del formulario ahora es solo la cantidad en BUEN
      // estado - se deriva restándole la dañada al total guardado en la BD.
      const danadaActual = productoToEdit.cantidadDanada || 0;
      const buenaActual = Math.max(0, productoToEdit.cantidad - danadaActual);
      setValue('cantidad', buenaActual.toString());
      setValue('cantidadDanada', danadaActual.toString());
      setValue('unidades', productoToEdit.unidades);
      setValue('seccion', productoToEdit.seccion || '');
      setValue('costo', productoToEdit.costo);
      setValue('precioVenta', productoToEdit.precioVenta);
      setValue('codigo', productoToEdit.codigo);
      setValue('embalaje', productoToEdit.embalaje || '');

      // Si el proveedor/unidad/departamento de este producto no está en el
      // catálogo cargado (p. ej. productos importados por Excel, o el
      // catálogo del centro todavía no terminó de cargar), el Select lo
      // sigue mostrando igual gracias a conValorAsegurado() en el render -
      // no hace falta parchear el estado del catálogo acá.
    } else {
      reset();
      setAvisoYaExisteEnMiAgencia(null);
    }
  }, [productoToEdit, setValue, reset]);

  // Viene del botón "Revisar" del Historial: lleva la vista directo al
  // campo marcado, para que la advertencia no se pierda entre el resto del
  // formulario.
  useEffect(() => {
    if (!productoToEdit || !camposConAdvertencia || camposConAdvertencia.campos.length === 0) return;
    const primerCampo = camposConAdvertencia.campos[0];
    const timeoutId = setTimeout(() => {
      const elemento = document.getElementById(primerCampo);
      elemento?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      elemento?.focus();
    }, 150);
    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productoToEdit?.id]);

  // Buscador de catálogo entre agencias, con debounce: espera a que el
  // usuario deje de escribir ~350ms antes de consultar, y solo busca a
  // partir de 2 caracteres para no disparar consultas por cada tecla.
  useEffect(() => {
    if (searchCatalogo.trim().length < 2) {
      setResultadosCatalogo([]);
      setMostrarResultadosCatalogo(false);
      return;
    }

    const timer = setTimeout(async () => {
      setBuscandoCatalogo(true);
      try {
        const token = localStorage.getItem('token');
        const response = await fetch(
          `/api/productos/buscar-referencia?q=${encodeURIComponent(searchCatalogo.trim())}`,
          { headers: { Authorization: token ? `Bearer ${token}` : '' } }
        );
        if (response.ok) {
          const data = await response.json();
          setResultadosCatalogo(data.resultados || []);
          setMostrarResultadosCatalogo(true);
        }
      } catch (err) {
        console.error('Error buscando en el catálogo de otras agencias:', err);
      } finally {
        setBuscandoCatalogo(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchCatalogo]);

  // Prellena el formulario con un producto encontrado en otra agencia.
  // Cantidad siempre en 0 (editable) - es un producto nuevo para ESTA
  // agencia, aunque ya exista en otra.
  const seleccionarDeCatalogo = (item: CatalogoResultado) => {
    setValue('proveedor', item.proveedor);
    setValue('referencia', item.referencia);
    setValue('producto', item.producto);
    setValue('cantidad', '0');
    setValue('cantidadDanada', '0');
    setValue('unidades', item.unidades);
    setValue('seccion', item.seccion || '');
    setValue('costo', item.costo);
    setValue('precioVenta', item.precioVenta);
    setValue('codigo', item.codigo);
    setValue('embalaje', item.embalaje || '');

    // Si el proveedor/unidad/sección de la otra agencia no está en el
    // catálogo de este centro, el Select lo sigue mostrando igual gracias a
    // conValorAsegurado() en el render.
    setSearchCatalogo('');
    setMostrarResultadosCatalogo(false);

    // Aviso (no bloqueante) si esta referencia ya existe en la propia
    // agencia del usuario - probablemente debería usar "Agregar Cantidad"
    // en vez de crear un producto nuevo, pero se le deja decidir.
    // NUEVO: usa el centro activo (prop, multi-centro) con fallback al
    // centro único del contexto de auth.
    if (nombreCentroActivo && item.agencias.includes(nombreCentroActivo)) {
      setAvisoYaExisteEnMiAgencia(nombreCentroActivo);
    } else {
      setAvisoYaExisteEnMiAgencia(null);
    }
  };

  // Buscar producto por referencia
  const buscarPorReferencia = async () => {
    if (!searchRef.trim()) {
      setError('Ingresa una referencia para buscar');
      return;
    }

    setSearching(true);
    setError('');
    setProductosEncontrados([]);
    setProductoSeleccionado(null);
    setOperacionCantidad('sumar');

    try {
      const token = localStorage.getItem('token');
      // NUEVO: si hay un centro activo explícito (multi-centro), la
      // búsqueda se restringe a ese centro - cada módulo/centro se
      // comporta como su propio inventario independiente.
      const centroQuery = centroCostoId ? `&centroCostoId=${encodeURIComponent(centroCostoId)}` : '';
      const response = await fetch(`/api/productos?referencia=${encodeURIComponent(searchRef.trim())}&pageSize=100${centroQuery}`, {
        headers: {
          'Authorization': token ? `Bearer ${token}` : '',
        },
      });

      if (!response.ok) {
        throw new Error('Error al buscar productos');
      }

      const data = await response.json();
      const encontrados: Producto[] = data.productos;

      if (encontrados.length > 0) {
        setProductosEncontrados(encontrados);
        
        // Si solo hay uno, seleccionarlo automáticamente
        if (encontrados.length === 1) {
          setProductoSeleccionado(encontrados[0]);
          setModoAgregar(true);
        }
        // Si hay múltiples, mostrar lista para elegir
        else {
          setModoAgregar(false); // Mostrar lista de selección primero
        }
        
        setCantidadAgregar('');
      } else {
        setError(`No se encontró ningún producto con la referencia "${searchRef}"`);
      }
    } catch (err) {
      setError('Error al buscar el producto');
      console.error(err);
    } finally {
      setSearching(false);
    }
  };

  // Buscar producto(s) por referencia para reimprimir su etiqueta. A
  // diferencia de buscarPorReferencia() (que es para agregar cantidad),
  // esta siempre deja ver la lista completa de coincidencias -incluso si
  // hay una sola- para que el usuario confirme cuál está por imprimir.
  const buscarParaImprimirEtiqueta = async () => {
    if (!searchRefEtiqueta.trim()) {
      setErrorEtiqueta('Ingresa una referencia para buscar');
      return;
    }

    setBuscandoEtiqueta(true);
    setErrorEtiqueta('');
    setProductosParaEtiqueta([]);
    setBuscoEtiqueta(true);

    try {
      const token = localStorage.getItem('token');
      const centroQuery = centroCostoId ? `&centroCostoId=${encodeURIComponent(centroCostoId)}` : '';
      const response = await fetch(`/api/productos?referencia=${encodeURIComponent(searchRefEtiqueta.trim())}&pageSize=100${centroQuery}`, {
        headers: {
          'Authorization': token ? `Bearer ${token}` : '',
        },
      });

      if (!response.ok) {
        throw new Error('Error al buscar productos');
      }

      const data = await response.json();
      const encontrados: Producto[] = data.productos;

      if (encontrados.length > 0) {
        setProductosParaEtiqueta(encontrados);
      } else {
        setErrorEtiqueta(`No se encontró ningún producto con la referencia "${searchRefEtiqueta}"`);
      }
    } catch (err) {
      setErrorEtiqueta('Error al buscar el producto');
      console.error(err);
    } finally {
      setBuscandoEtiqueta(false);
    }
  };

  // Abre el modal de código de barras con los datos del producto elegido
  // de la lista de resultados de "Reimprimir Etiqueta".
  const imprimirEtiquetaDe = (producto: Producto) => {
    setBarcodeModal({
      isOpen: true,
      codigo: producto.codigoBarras,
      producto: producto.producto,
      embalaje: producto.embalaje,
      referencia: producto.referencia,
    });
  };

  const cancelarBusquedaEtiqueta = () => {
    setSearchRefEtiqueta('');
    setProductosParaEtiqueta([]);
    setErrorEtiqueta('');
    setBuscoEtiqueta(false);
  };

  // Agregar o descontar cantidad al producto encontrado, según
  // operacionCantidad ('sumar' = entrada de mercancía, 'restar' = venta).
  const agregarCantidad = async () => {
    if (!productoSeleccionado) return;
    if (!cantidadAgregar || parseFloat(cantidadAgregar) <= 0) {
      setError(
        operacionCantidad === 'sumar'
          ? 'Ingresa una cantidad válida para agregar'
          : 'Ingresa una cantidad válida para descontar'
      );
      return;
    }

    const cantidadActual = parseFloat(productoSeleccionado.cantidad.toString());
    const cantidadInput = parseFloat(cantidadAgregar);
    const nuevaCantidad =
      operacionCantidad === 'sumar' ? cantidadActual + cantidadInput : cantidadActual - cantidadInput;

    if (operacionCantidad === 'restar' && nuevaCantidad < 0) {
      setError(
        `No puedes descontar más de lo que hay en stock (cantidad actual: ${cantidadActual} ${productoSeleccionado.unidades})`
      );
      return;
    }

    setIsSubmitting(true);
    setError('');
    setSessionExpired(false);

    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/productos/${productoSeleccionado.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          proveedor: productoSeleccionado.proveedor,
          referencia: productoSeleccionado.referencia,
          producto: productoSeleccionado.producto,
          cantidad: nuevaCantidad.toString(),
          unidades: productoSeleccionado.unidades,
          costo: productoSeleccionado.costo,
          precioVenta: productoSeleccionado.precioVenta,
          codigo: productoSeleccionado.codigo,
          embalaje: productoSeleccionado.embalaje,
          userId: JSON.parse(localStorage.getItem('user') || '{}').id,
          // Para que la tabla pueda mostrar "Sumó Cantidad"/"Descontó
          // Cantidad" en vez de "Hoy" - ver ultimoMovimientoTipo en
          // app/api/productos/[id]/route.ts.
          origenActualizacion: operacionCantidad === 'sumar' ? 'suma' : 'resta',
        }),
      });

      if (response.status === 401) {
        // La sesión venció justo al momento de guardar. En vez del mensaje
        // crudo del servidor, mostramos un aviso claro con la opción de
        // volver a iniciar sesión - sin perder de golpe lo que el usuario
        // ya tenía en pantalla.
        setSessionExpired(true);
        return;
      }

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Error al actualizar cantidad');
      }

      const productoActualizado = await response.json();

      // Limpiar formulario de búsqueda
      setSearchRef('');
      setProductosEncontrados([]);
      setProductoSeleccionado(null);
      setCantidadAgregar('');
      setModoAgregar(false);
      setOperacionCantidad('sumar');

      onSuccess(productoActualizado, true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Cancelar modo agregar
  const cancelarAgregar = () => {
    setSearchRef('');
    setProductosEncontrados([]);
    setProductoSeleccionado(null);
    setCantidadAgregar('');
    setModoAgregar(false);
    setOperacionCantidad('sumar');
    setError('');
  };

  // Hace el POST/PUT real. Si el backend avisa que la referencia ya existe
  // en esta agencia (duplicado=true) y todavía no se confirmó, le pregunta
  // al usuario si quiere continuar de todas formas y, si acepta, se vuelve
  // a llamar a sí misma con confirmarDuplicado=true para forzar la creación.
  const guardarProducto = async (
    data: ProductoFormData,
    imprimir: boolean,
    confirmarDuplicado: boolean,
    confirmarPrecioMenorCosto: boolean = false
  ): Promise<void> => {
    const url = isEditing
      ? `/api/productos/${productoToEdit!.id}`
      : '/api/productos';

    const method = isEditing ? 'PUT' : 'POST';

    const token = localStorage.getItem('token');
    // "data.cantidad" es lo que el usuario puso en "Cantidad en Buen Estado".
    // El total que de verdad se guarda (y que entra al Gran Total) es esa
    // más la cantidad en mal estado - se suman recién acá, al enviar, para
    // que el backend siga recibiendo "cantidad" como el total de siempre.
    const cantidadTotal =
      (parseFloat(data.cantidad) || 0) + (parseFloat(data.cantidadDanada || '0') || 0);
    const response = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': token ? `Bearer ${token}` : '',
      },
      body: JSON.stringify({
        ...data,
        cantidad: cantidadTotal.toString(),
        userId: JSON.parse(localStorage.getItem('user') || '{}').id,
        // NUEVO: solo al crear (nunca al editar) - le dice al backend en
        // qué centro de costo (módulo activo) se está registrando el
        // producto. Si no viene, el backend usa el centro principal del
        // usuario, igual que siempre.
        ...(!isEditing && centroCostoId ? { centroCostoId } : {}),
        ...(!isEditing && confirmarDuplicado ? { confirmarDuplicado: true } : {}),
        ...(confirmarPrecioMenorCosto ? { confirmarPrecioMenorCosto: true } : {}),
        // "Actualizar Producto"/"Actualizar e Imprimir": siempre marca el
        // producto como tocado hoy y lo pone en el año actual, cambie o no
        // la cantidad - ver ultimoMovimientoTipo en
        // app/api/productos/[id]/route.ts. Solo aplica al editar, nunca al
        // crear un producto nuevo.
        ...(isEditing ? { origenActualizacion: 'edicion' } : {}),
      }),
    });

    if (response.status === 401) {
      // La sesión venció justo al momento de guardar. En vez del mensaje
      // crudo del servidor, mostramos un aviso claro con la opción de
      // volver a iniciar sesión - sin perder de golpe lo que el usuario
      // ya tenía en el formulario.
      setSessionExpired(true);
      return;
    }

    if (!response.ok) {
      const errorData = await response.json();

      // Referencia duplicada en esta agencia: no se bloquea, se le
      // pregunta al usuario si de todas formas quiere continuar.
      if (!isEditing && errorData.duplicado && !confirmarDuplicado) {
        const continuar = confirm(
          `${errorData.error}\n\n¿Deseas continuar creando este producto de todas formas?`
        );
        if (continuar) {
          return guardarProducto(data, imprimir, true, confirmarPrecioMenorCosto);
        }
        return;
      }

      // Precio de venta por debajo del costo (al crear o al editar): no se
      // bloquea para siempre, pero se le pide confirmar explícitamente.
      // Si confirma, el backend guarda el producto y deja la alerta
      // registrada en el Historial para que admin/superadmin la revisen.
      if (errorData.precioMenorCosto && !confirmarPrecioMenorCosto) {
        const continuar = confirm(
          `${errorData.error}\n\n¿Deseas guardar de todas formas? Quedará registrado en el Historial para revisión.`
        );
        if (continuar) {
          return guardarProducto(data, imprimir, confirmarDuplicado, true);
        }
        return;
      }

      throw new Error(errorData.error || 'Error al guardar producto');
    }

    const productoGuardado = await response.json();

    // Si el departamento de este producto no está en el catálogo global
    // (p. ej. venía de una importación vieja, de antes de que existiera
    // este catálogo), se agrega automáticamente al actualizar - así deja
    // de ser un caso aislado y queda disponible para todos los centros
    // desde ahora. Solo al EDITAR (nunca al crear, que ya obliga a elegir
    // uno de la lista) y solo si de verdad hace falta. Best-effort: si
    // falla (p. ej. otro usuario lo agregó al mismo tiempo), no interrumpe
    // el guardado del producto, que ya se completó con éxito.
    if (isEditing && productoGuardado.seccion && !secciones.includes(productoGuardado.seccion)) {
      try {
        const respOpcion = await fetch('/api/opciones', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: token ? `Bearer ${token}` : '' },
          body: JSON.stringify({ tipo: 'secciones', valor: productoGuardado.seccion, centroCostoId: centroActivoId }),
        });
        if (respOpcion.ok) {
          setSecciones((prev) => (prev.includes(productoGuardado.seccion) ? prev : [...prev, productoGuardado.seccion]));
        }
      } catch (error) {
        console.error('Error al agregar departamento al catálogo:', error);
      }
    }

    reset();
    setAvisoYaExisteEnMiAgencia(null);

    const notificarExito = () => {
      onSuccess(productoGuardado, isEditing);
      if (onCancelEdit) onCancelEdit();
    };

    // "Guardar/Actualizar e Imprimir": mismo diálogo de código de barras
    // que se usa en la tabla de productos ("Imprimir Código"), con los
    // datos del producto recién guardado.
    if (imprimir && productoGuardado?.codigoBarras) {
      setBarcodeModal({
        isOpen: true,
        codigo: productoGuardado.codigoBarras,
        producto: productoGuardado.producto,
        embalaje: productoGuardado.embalaje || undefined,
        referencia: productoGuardado.referencia || undefined,
        // Al EDITAR, se espera a que cierren este modal antes de avisar que
        // terminó - si no, en pantallas donde el formulario de edición vive
        // dentro de un Dialog (ver asesor-view.tsx), onSuccess/onCancelEdit
        // cierran ese Dialog de inmediato, lo que desmonta este mismo modal
        // de código de barras antes de que el usuario llegue a verlo.
        alCerrar: isEditing ? notificarExito : undefined,
      });
      if (!isEditing) notificarExito();
    } else {
      notificarExito();
    }
  };

  const onSubmit = async (data: ProductoFormData, imprimir: boolean = false) => {
    setIsSubmitting(true);
    setError('');
    setSessionExpired(false);

    try {
      await guardarProducto(data, imprimir, false, false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            {modoAgregar
              ? operacionCantidad === 'sumar'
                ? '📦 Agregar Cantidad'
                : '🛒 Descontar Cantidad (Venta)'
              : isEditing
              ? 'Editar Producto'
              : 'Nuevo Producto'}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {/* LISTA DE SELECCIÓN - Cuando hay múltiples productos */}
          {productosEncontrados.length > 1 && !modoAgregar ? (
            <div className="space-y-4">
              <div className="bg-blue-50 p-4 rounded-lg border border-blue-200">
                <h3 className="font-semibold text-blue-900 mb-2">
                  Se encontraron {productosEncontrados.length} productos con la referencia "{searchRef}"
                </h3>
                <p className="text-sm text-blue-700">Selecciona el producto al que quieres agregar o descontar cantidad:</p>
              </div>

              {/* Lista de productos encontrados */}
              <div className="space-y-2">
                {productosEncontrados.map((producto) => (
                  <button
                    key={producto.id}
                    onClick={() => {
                      setProductoSeleccionado(producto);
                      setModoAgregar(true);
                    }}
                    className="w-full text-left p-4 border-2 border-gray-200 rounded-lg hover:border-blue-500 hover:bg-blue-50 transition-all"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <p className="font-semibold text-gray-900">{producto.producto}</p>
                        <div className="grid grid-cols-2 gap-2 mt-2 text-sm text-gray-600">
                          <p><strong>Código:</strong> {producto.codigo}</p>
                          <p><strong>Proveedor:</strong> {producto.proveedor}</p>
                          <p><strong>Cantidad:</strong> {producto.cantidad} {producto.unidades}</p>
                          {producto.embalaje && <p><strong>Embalaje:</strong> {producto.embalaje}</p>}
                        </div>
                      </div>
                      <ChevronRight className="h-5 w-5 text-gray-400" />
                    </div>
                  </button>
                ))}
              </div>

              {/* Botón cancelar */}
              <Button 
                type="button" 
                variant="outline" 
                onClick={cancelarAgregar}
                className="w-full"
              >
                <X className="h-4 w-4 mr-2" />
                Cancelar
              </Button>
            </div>
          ) : /* MODO AGREGAR CANTIDAD */
          modoAgregar && productoSeleccionado ? (
            <div className="space-y-4">
              {/* Info del producto encontrado */}
              <div className="bg-blue-50 p-4 rounded-lg border border-blue-200">
                <h3 className="font-semibold text-blue-900 mb-2">Producto Seleccionado:</h3>
                <div className="space-y-1 text-sm">
                  <p><strong>Producto:</strong> {productoSeleccionado.producto}</p>
                  <p><strong>Referencia:</strong> {productoSeleccionado.referencia}</p>
                  <p><strong>Costo:</strong> {productoSeleccionado.costo}</p>
                  <p><strong>Proveedor:</strong> {productoSeleccionado.proveedor}</p>
                  <p><strong>Precio Venta:</strong> ${productoSeleccionado.precioVenta}</p>
                  <p className="text-lg font-bold text-blue-700">
                    Cantidad actual: {productoSeleccionado.cantidad} {productoSeleccionado.unidades}
                  </p>
                </div>
              </div>

              {/* Elegir si es entrada (suma) o venta (resta) */}
              <div className="flex gap-2">
                <Button
                  type="button"
                  onClick={() => setOperacionCantidad('sumar')}
                  className={`flex-1 ${
                    operacionCantidad === 'sumar'
                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                      : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  <PackagePlus className="h-4 w-4 mr-2" />
                  Entrada (Agregar)
                </Button>
                <Button
                  type="button"
                  onClick={() => setOperacionCantidad('restar')}
                  className={`flex-1 ${
                    operacionCantidad === 'restar'
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  <PackageMinus className="h-4 w-4 mr-2" />
                  Venta (Descontar)
                </Button>
              </div>

              {/* Input para agregar/descontar cantidad */}
              <div className="space-y-2">
                <Label htmlFor="cantidadAgregar">
                  {operacionCantidad === 'sumar' ? 'Cantidad a Agregar' : 'Cantidad a Descontar'} *
                </Label>
                <Input
                  id="cantidadAgregar"
                  type="number"
                  step="0.01"
                  value={cantidadAgregar}
                  onChange={(e) => setCantidadAgregar(e.target.value)}
                  placeholder="Ej: 62.2"
                  className="text-lg"
                />
                <p className="text-xs text-gray-500">
                  Nueva cantidad será:{' '}
                  <strong
                    className={
                      operacionCantidad === 'restar' &&
                      productoSeleccionado.cantidad - (parseFloat(cantidadAgregar) || 0) < 0
                        ? 'text-red-600'
                        : ''
                    }
                  >
                    {operacionCantidad === 'sumar'
                      ? productoSeleccionado.cantidad + (parseFloat(cantidadAgregar) || 0)
                      : productoSeleccionado.cantidad - (parseFloat(cantidadAgregar) || 0)}{' '}
                    {productoSeleccionado.unidades}
                  </strong>
                </p>
              </div>

              {/* Error */}
              {error && (
                <div className="p-3 text-sm text-red-500 bg-red-50 rounded-md">
                  {error}
                </div>
              )}

              {/* Sesión vencida al guardar */}
              {sessionExpired && (
                <div className="p-3 text-sm text-amber-800 bg-amber-50 rounded-md border border-amber-200 space-y-2">
                  <p>No se pudo guardar porque tu sesión expiró. Antes de continuar, puedes anotar estos datos - al iniciar sesión de nuevo vas a tener que volver a ingresarlos.</p>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => logout('Tu sesión expiró. Por favor inicia sesión de nuevo.')}
                  >
                    Iniciar sesión de nuevo
                  </Button>
                </div>
              )}

              {/* Botones */}
              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  onClick={agregarCantidad}
                  disabled={isSubmitting || !cantidadAgregar}
                  className={`flex-1 w-full ${operacionCantidad === 'restar' ? 'bg-red-600 hover:bg-red-700' : ''}`}
                >
                  {operacionCantidad === 'sumar' ? (
                    <PackagePlus className="h-4 w-4 mr-2" />
                  ) : (
                    <PackageMinus className="h-4 w-4 mr-2" />
                  )}
                  {isSubmitting
                    ? operacionCantidad === 'sumar'
                      ? 'Agregando...'
                      : 'Descontando...'
                    : operacionCantidad === 'sumar'
                    ? 'Agregar Cantidad'
                    : 'Descontar Cantidad'}
                </Button>
                <Button 
                  type="button" 
                  variant="outline" 
                  onClick={cancelarAgregar}
                  disabled={isSubmitting}
                  className="w-full sm:w-auto"
                >
                  <X className="h-4 w-4 mr-2" />
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            /* MODO NORMAL - FORMULARIO COMPLETO */
            <div className="space-y-4">
              {/* Búsqueda por referencia */}
              <div className="bg-gradient-to-r from-blue-50 to-indigo-50 p-4 rounded-lg border border-blue-200">
                <Label htmlFor="searchRef" className="text-blue-900 font-semibold mb-2 block">
                  🔍 Buscar por Referencia
                </Label>
                <p className="text-xs text-blue-700 mb-3">
                  Si el producto ya existe, podrás agregar o descontar cantidad directamente
                </p>
                <div className="flex gap-2">
                  <Input
                    id="searchRef"
                    value={searchRef}
                    onChange={(e) => setSearchRef(e.target.value.toUpperCase())}
                    placeholder="Ej: ABG-69"
                    className="flex-1 uppercase"
                    onKeyPress={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        buscarPorReferencia();
                      }
                    }}
                  />
                  <Button 
                    type="button"
                    onClick={buscarPorReferencia} 
                    disabled={searching || !searchRef.trim()}
                    variant="default"
                  >
                    <Search className="h-4 w-4" />
                    <span className="ml-2 hidden sm:inline">
                      {searching ? 'Buscando...' : 'Buscar'}
                    </span>
                  </Button>
                </div>
              </div>

              {/* Reimprimir Etiqueta: búsqueda por referencia independiente de la
                  de arriba, pensada solo para volver a imprimir una etiqueta ya
                  existente. Si la referencia está repetida (puede haber varios
                  productos con la misma), se muestra la lista completa para que
                  el usuario elija cuál imprimir. */}
              {MOSTRAR_REIMPRIMIR_ETIQUETA && (
              <div className="bg-gradient-to-r from-amber-50 to-orange-50 p-4 rounded-lg border border-amber-200">
                <Label htmlFor="searchRefEtiqueta" className="text-amber-900 font-semibold mb-2 block">
                  🏷️ Reimprimir Etiqueta
                </Label>
                <p className="text-xs text-amber-700 mb-3">
                  Busca por referencia para volver a imprimir la etiqueta de un producto ya registrado
                </p>
                <div className="flex gap-2">
                  <Input
                    id="searchRefEtiqueta"
                    value={searchRefEtiqueta}
                    onChange={(e) => setSearchRefEtiqueta(e.target.value.toUpperCase())}
                    placeholder="Ej: ABG-69"
                    className="flex-1 uppercase"
                    onKeyPress={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        buscarParaImprimirEtiqueta();
                      }
                    }}
                  />
                  <Button
                    type="button"
                    onClick={buscarParaImprimirEtiqueta}
                    disabled={buscandoEtiqueta || !searchRefEtiqueta.trim()}
                    variant="default"
                    className="bg-amber-600 hover:bg-amber-700"
                  >
                    <Search className="h-4 w-4" />
                    <span className="ml-2 hidden sm:inline">
                      {buscandoEtiqueta ? 'Buscando...' : 'Buscar'}
                    </span>
                  </Button>
                </div>

                {errorEtiqueta && (
                  <div className="mt-3 p-2 text-sm text-red-600 bg-red-50 rounded border border-red-200">
                    {errorEtiqueta}
                  </div>
                )}

                {productosParaEtiqueta.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <p className="text-xs text-amber-800 font-medium">
                      {productosParaEtiqueta.length > 1
                        ? `Se encontraron ${productosParaEtiqueta.length} productos con esta referencia. Elige cuál imprimir:`
                        : 'Producto encontrado:'}
                    </p>
                    {productosParaEtiqueta.map((producto) => (
                      <div
                        key={producto.id}
                        className="w-full p-3 border-2 border-amber-200 bg-white rounded-lg flex items-center justify-between gap-3"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-gray-900 truncate">{producto.producto}</p>
                          <div className="grid grid-cols-2 gap-x-2 mt-1 text-xs text-gray-600">
                            <p><strong>Código:</strong> {producto.codigo}</p>
                            <p><strong>Proveedor:</strong> {producto.proveedor}</p>
                            <p><strong>Cantidad:</strong> {producto.cantidad} {producto.unidades}</p>
                            {producto.embalaje && <p><strong>Embalaje:</strong> {producto.embalaje}</p>}
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => imprimirEtiquetaDe(producto)}
                          className="bg-amber-600 hover:bg-amber-700 shrink-0"
                        >
                          <Printer className="h-4 w-4 mr-1" />
                          Imprimir
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {buscoEtiqueta && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={cancelarBusquedaEtiqueta}
                    className="mt-2 text-amber-700 hover:text-amber-900"
                  >
                    <X className="h-4 w-4 mr-1" />
                    Limpiar búsqueda
                  </Button>
                )}
              </div>
              )}

              {/* Buscador de catálogo entre agencias - solo al crear, no al editar */}
              {!isEditing && (
                <div className="bg-gradient-to-r from-purple-50 to-fuchsia-50 p-4 rounded-lg border border-purple-200">
                  <Label htmlFor="searchCatalogo" className="text-purple-900 font-semibold mb-2 block">
                    🏢 Buscar en otras agencias
                  </Label>
                  <p className="text-xs text-purple-700 mb-3">
                    Si el producto ya existe en otra sucursal, se prellenan sus datos (cantidad en 0 para esta agencia)
                  </p>
                  <div className="relative">
                    <Input
                      id="searchCatalogo"
                      value={searchCatalogo}
                      onChange={(e) => setSearchCatalogo(e.target.value)}
                      onFocus={() => {
                        if (resultadosCatalogo.length > 0) setMostrarResultadosCatalogo(true);
                      }}
                      onBlur={() => {
                        // Pequeño retraso para que el clic en un resultado
                        // alcance a registrarse antes de cerrar la lista.
                        setTimeout(() => setMostrarResultadosCatalogo(false), 150);
                      }}
                      placeholder="Busca por referencia o nombre del producto..."
                    />
                    {buscandoCatalogo && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-purple-500">
                        Buscando...
                      </span>
                    )}

                    {mostrarResultadosCatalogo && resultadosCatalogo.length > 0 && (
                      <div className="absolute z-20 mt-1 w-full bg-white border border-purple-200 rounded-md shadow-lg max-h-72 overflow-y-auto">
                        {resultadosCatalogo.map((item, idx) => (
                          <button
                            key={`${item.proveedor}-${item.referencia}-${idx}`}
                            type="button"
                            onClick={() => seleccionarDeCatalogo(item)}
                            className="w-full text-left px-3 py-2 hover:bg-purple-50 border-b last:border-b-0 text-sm"
                          >
                            <div className="font-medium text-gray-900">{item.producto}</div>
                            <div className="text-xs text-gray-500">
                              Ref: {item.referencia} · {item.proveedor}
                            </div>
                            <div className="text-xs text-purple-600 mt-0.5">
                              Ya existe en: {item.agencias.join(', ')}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {mostrarResultadosCatalogo &&
                      resultadosCatalogo.length === 0 &&
                      !buscandoCatalogo &&
                      searchCatalogo.trim().length >= 2 && (
                        <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-md shadow-lg px-3 py-2 text-sm text-gray-500">
                          No se encontró en ninguna agencia. Puedes registrarlo como nuevo abajo.
                        </div>
                      )}
                  </div>

                  {avisoYaExisteEnMiAgencia && (
                    <div className="mt-3 p-2 text-xs text-amber-800 bg-amber-50 rounded border border-amber-200">
                      ⚠️ Esta referencia ya existe en tu agencia ({avisoYaExisteEnMiAgencia}). Si es el mismo
                      producto, considera usar &quot;Buscar por Referencia&quot; arriba para agregarle cantidad en
                      vez de crear uno nuevo. Aun así, puedes continuar y guardarlo si es intencional.
                    </div>
                  )}
                </div>
              )}

              <div className="border-t pt-4">
                <p className="text-sm text-gray-600 mb-4 text-center">
                  O registra un producto nuevo:
                </p>

                <form onSubmit={handleSubmit((data) => onSubmit(data))} className="space-y-4" autoComplete="off">
                  {/* Proveedor */}
                  <div className="space-y-2">
                    <Label htmlFor="proveedor">Proveedor *</Label>
                    <div className="flex gap-2">
                      <Select
                        value={watch('proveedor') || ''}
                        // El guard `value &&` ignora notificaciones con valor
                        // vacío: Radix Select sincroniza un <select> nativo
                        // oculto (para autocompletado/accesibilidad) y, si sus
                        // opciones todavía no estaban listas en el momento en
                        // que se fijó el valor (p. ej. al editar un producto,
                        // justo después de setValue), el navegador puede
                        // "corregir" ese <select> a vacío y Radix reenvía eso
                        // como un onValueChange('') espontáneo - sin que el
                        // usuario haya tocado nada - borrando el campo. Como
                        // este campo es obligatorio, una selección real nunca
                        // es un string vacío, así que ignorarla es seguro.
                        onValueChange={(value) => value && setValue('proveedor', value)}
                      >
                        <SelectTrigger className="flex-1">
                          <SelectValue placeholder="Selecciona un proveedor">
                            {watch('proveedor') || undefined}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {conValorAsegurado(proveedores, watch('proveedor')).map((prov) => (
                            <SelectItem key={prov} value={prov}>
                              {prov}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => setConfigModal('proveedores')}
                        title="Gestionar proveedores"
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                    {errors.proveedor && (
                      <p className="text-sm text-red-500">{errors.proveedor.message}</p>
                    )}
                  </div>

                  {/* Referencia */}
                  <div className="space-y-2">
                    <Label htmlFor="referencia">Referencia *</Label>
                    <Input
                      id="referencia"
                      autoComplete="off"
                      {...register('referencia')}
                      placeholder="Ej: REF-001"
                      className="uppercase"
                      onChange={(e) => {
                        e.target.value = e.target.value.toUpperCase();
                        register('referencia').onChange(e);
                      }}
                    />
                    {errors.referencia && (
                      <p className="text-sm text-red-500">{errors.referencia.message}</p>
                    )}
                  </div>

                  {/* Producto */}
                  <div className="space-y-2">
                    <Label htmlFor="producto">Producto *</Label>
                    <Input
                      id="producto"
                      autoComplete="off"
                      {...register('producto')}
                      placeholder="Nombre del producto"
                    />
                    {errors.producto && (
                      <p className="text-sm text-red-500">{errors.producto.message}</p>
                    )}
                  </div>

                  {/* Cantidad en Buen Estado - AHORA ACEPTA DECIMALES */}
                  <div className="space-y-2">
                    <Label htmlFor="cantidad">Cantidad en Buen Estado *</Label>
                    <Controller
                      name="cantidad"
                      control={control}
                      render={({ field }) => (
                        <Input
                          id="cantidad"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          ref={field.ref}
                          name={field.name}
                          onBlur={field.onBlur}
                          value={formatearMiles(field.value ?? '')}
                          onChange={(e) => manejarCantidad(e, field.onChange)}
                          placeholder="Ej: 10 o 1.250,5"
                        />
                      )}
                    />
                    {errors.cantidad && (
                      <p className="text-sm text-red-500">{errors.cantidad.message}</p>
                    )}
                    <p className="text-xs text-gray-500">Acepta números enteros y decimales, incluyendo 0</p>
                  </div>

                  {/* Cantidad en mal estado - del conteo físico. Opcional, 0 por
                      defecto. Es independiente de la de arriba: el total que se
                      guarda y suma al Gran Total es la suma de ambas. */}
                  <div className="space-y-2">
                    <Label htmlFor="cantidadDanada">Cantidad en Mal Estado</Label>
                    <Input
                      id="cantidadDanada"
                      type="number"
                      step="0.01"
                      autoComplete="off"
                      {...register('cantidadDanada')}
                      placeholder="0"
                    />
                    {errors.cantidadDanada && (
                      <p className="text-sm text-red-500">{errors.cantidadDanada.message}</p>
                    )}
                    <p className="text-xs text-gray-500">
                      Cuánto está dañado o en mal estado. Déjalo en 0 si todo está bien. El total
                      registrado será{' '}
                      <strong>
                        {(parseFloat(watch('cantidad') || '0') || 0) + (parseFloat(watch('cantidadDanada') || '0') || 0)}
                      </strong>{' '}
                      (buen estado + mal estado).
                    </p>
                  </div>

                  {/* Unidades */}
                  <div className="space-y-2">
                    <Label htmlFor="unidades">Unidades *</Label>
                    <div className="flex gap-2">
                      <Select
                        value={watch('unidades') || ''}
                        // Ver comentario en el Select de Proveedor: ignora
                        // notificaciones con valor vacío de Radix.
                        onValueChange={(value) => value && setValue('unidades', value)}
                      >
                        <SelectTrigger className="flex-1">
                          <SelectValue placeholder="Selecciona unidad">
                            {watch('unidades') || undefined}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {conValorAsegurado(unidades, watch('unidades')).map((unidad) => (
                            <SelectItem key={unidad} value={unidad}>
                              {unidad}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => setConfigModal('unidades')}
                        title="Gestionar unidades"
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                    {errors.unidades && (
                      <p className="text-sm text-red-500">{errors.unidades.message}</p>
                    )}
                  </div>

                  {/* Sección */}
                  <div className="space-y-2">
                    <Label htmlFor="seccion">Departamento *</Label>
                    <div className="flex gap-2">
                      <Select
                        value={watch('seccion') || ''}
                        // Ver comentario en el Select de Proveedor: ignora
                        // notificaciones con valor vacío de Radix.
                        onValueChange={(value) => value && setValue('seccion', value)}
                      >
                        <SelectTrigger className="flex-1">
                          <SelectValue placeholder="Selecciona un departamento">
                            {watch('seccion') || undefined}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {conValorAsegurado(secciones, watch('seccion')).map((sec) => (
                            <SelectItem key={sec} value={sec}>
                              {sec}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {/* Solo si el superadmin habilitó esta agencia para
                          crear departamentos nuevos (ver puedeCrearDepartamentos
                          en schema.prisma) - si no, el botón ni se muestra. */}
                      {puedeCrearDepartamentos && (
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => setConfigModal('secciones')}
                          title="Gestionar departamentos"
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    {errors.seccion && (
                      <p className="text-sm text-red-500">{errors.seccion.message}</p>
                    )}
                  </div>

                  {/* Costo */}
                  <div className="space-y-2">
                    <Label htmlFor="costo">Costo (Código) *</Label>
                    {tieneAdvertencia('costo') && (
                      <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-300 rounded-md px-2 py-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                        <span>{camposConAdvertencia?.mensaje}</span>
                      </div>
                    )}
                    <Input
                      id="costo"
                      autoComplete="off"
                      {...register('costo')}
                      placeholder="X"
                      className={`uppercase ${tieneAdvertencia('costo') ? 'border-amber-400 ring-2 ring-amber-200 focus-visible:ring-amber-400' : ''}`}
                    />
                    {errors.costo && (
                      <p className="text-sm text-red-500">{errors.costo.message}</p>
                    )}
                  </div>

                  {/* Precio de Venta */}
                  <div className="space-y-2">
                    <Label htmlFor="precioVenta">Precio de Venta *</Label>
                    {tieneAdvertencia('precioVenta') && (
                      <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-300 rounded-md px-2 py-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                        <span>{camposConAdvertencia?.mensaje}</span>
                      </div>
                    )}
                    <Controller
                      name="precioVenta"
                      control={control}
                      render={({ field }) => (
                        <Input
                          id="precioVenta"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          ref={field.ref}
                          name={field.name}
                          // Quita una coma sin decimales ("1.500,") al salir del campo
                          onBlur={() => {
                            if (field.value?.endsWith('.')) field.onChange(field.value.slice(0, -1));
                            field.onBlur();
                          }}
                          value={formatearMiles(field.value ?? '')}
                          onChange={(e) => manejarCantidad(e, field.onChange)}
                          placeholder="0"
                          className={tieneAdvertencia('precioVenta') ? 'border-amber-400 ring-2 ring-amber-200 focus-visible:ring-amber-400' : ''}
                        />
                      )}
                    />
                    {errors.precioVenta && (
                      <p className="text-sm text-red-500">{errors.precioVenta.message}</p>
                    )}
                  </div>

                  {/* Código */}
                  <div className="space-y-2">
                    <Label htmlFor="codigo">Código *</Label>
                    <Input
                      id="codigo"
                      type="number"
                      autoComplete="off"
                      {...register('codigo')}
                      placeholder="Ej: 123"
                    />
                    {errors.codigo && (
                      <p className="text-sm text-red-500">{errors.codigo.message}</p>
                    )}
                    <p className="text-xs text-gray-500">Solo números</p>
                  </div>

                  {/* Embalaje */}
                  <div className="space-y-2">
                    <Label htmlFor="embalaje">Embalaje</Label>
                    <Input
                      id="embalaje"
                      autoComplete="off"
                      {...register('embalaje')}
                      placeholder="Ej: Caja, Paquete, Bolsa (Opcional)"
                    />
                    {errors.embalaje && (
                      <p className="text-sm text-red-500">{errors.embalaje.message}</p>
                    )}
                  </div>

                  {/* Error general del formulario (solo si no es error de búsqueda) */}
                  {error && (mostrarBusqueda ? modoAgregar : true) && (
                    <div className="p-3 text-sm text-red-500 bg-red-50 rounded-md">
                      {error}
                    </div>
                  )}

                  {/* Sesión vencida al guardar */}
                  {sessionExpired && (
                    <div className="p-3 text-sm text-amber-800 bg-amber-50 rounded-md border border-amber-200 space-y-2">
                      <p>No se pudo guardar porque tu sesión expiró. Antes de continuar, puedes anotar estos datos - al iniciar sesión de nuevo vas a tener que volver a ingresarlos.</p>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => logout('Tu sesión expiró. Por favor inicia sesión de nuevo.')}
                      >
                        Iniciar sesión de nuevo
                      </Button>
                    </div>
                  )}

                  {/* Botones */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Button type="submit" disabled={isSubmitting} className="flex-1 w-full">
                      {isSubmitting 
                        ? 'Guardando...' 
                        : isEditing 
                          ? 'Actualizar Producto' 
                          : 'Guardar Producto'}
                    </Button>
                    {!isEditing && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isSubmitting}
                        onClick={handleSubmit((data) => onSubmit(data, true))}
                        className="flex-1 w-full"
                      >
                        <Printer className="h-4 w-4 mr-2" />
                        {isSubmitting ? 'Guardando...' : 'Guardar e Imprimir'}
                      </Button>
                    )}
                    {isEditing && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={isSubmitting}
                        onClick={handleSubmit((data) => onSubmit(data, true))}
                        className="flex-1 w-full"
                      >
                        <Printer className="h-4 w-4 mr-2" />
                        {isSubmitting ? 'Actualizando...' : 'Actualizar e Imprimir'}
                      </Button>
                    )}
                    {isEditing && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={onCancelEdit}
                        disabled={isSubmitting}
                        className="w-full sm:w-auto"
                      >
                        Cancelar
                      </Button>
                    )}
                  </div>
                </form>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modales de configuración */}
      {configModal && (
        <OpcionesConfig
          isOpen={true}
          onClose={() => setConfigModal(null)}
          tipo={configModal}
          centroCostoId={centroActivoId}
          opciones={configModal === 'proveedores' ? proveedores : configModal === 'unidades' ? unidades : secciones}
          onOpcionesChange={
            configModal === 'proveedores' ? setProveedores : configModal === 'unidades' ? setUnidades : setSecciones
          }
        />
      )}

      {/* Modal de código de barras (botón "Guardar e Imprimir") */}
      <BarcodeDisplay
        isOpen={barcodeModal.isOpen}
        onClose={() => {
          barcodeModal.alCerrar?.();
          setBarcodeModal((prev) => ({ ...prev, isOpen: false, alCerrar: undefined }));
        }}
        codigo={barcodeModal.codigo}
        producto={barcodeModal.producto}
        embalaje={barcodeModal.embalaje}
        referencia={barcodeModal.referencia}
      />
    </>
  );
}