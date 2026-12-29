// Funciones que usan las dos paginas: la del cliente y la de caja.

// Los lectores a veces agregan o quitan ceros al inicio (UPC de 12 digitos
// contra EAN de 13). Para comparar codigos, los ignoramos.
const sinCeros = (codigo) => String(codigo).trim().replace(/^0+/, "");

// Un Map encuentra un producto al instante, aunque haya miles en la lista.
const porCodigo = new Map(PRODUCTOS.map((p) => [sinCeros(p.codigo), p]));
const buscarCodigo = (codigo) => porCodigo.get(sinCeros(codigo));

const colones = (n) => "₡" + Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, " ");

// lineas = [{ producto, cantidad }]
const totalPedido = (lineas) => lineas.reduce((s, l) => s + l.producto.precio * l.cantidad, 0);

// ---- Mensaje de WhatsApp ----
// El enlace del final abre la pagina de caja con el pedido ya cargado.
// Lo que va despues del # no se envia a ningun servidor: solo lo lee la pagina.
function crearMensaje(nombre, lineas) {
  const detalle = lineas.map((l) => `${l.cantidad} x ${l.producto.nombre} - ${colones(l.producto.precio * l.cantidad)}`);
  const codigo = lineas.map((l) => `${l.producto.codigo}x${l.cantidad}`).join("-");
  const cliente = encodeURIComponent(nombre).replace(/[!'()*.~]/g, (c) => "%" + c.charCodeAt(0).toString(16));
  const enlace = new URL(`caja.html#pedido=${codigo}&cliente=${cliente}`, location.href);
  return [`Pedido de: ${nombre}`, "", ...detalle, "", `Total aproximado: ${colones(totalPedido(lineas))}`, "", `Para uso del súper: ${enlace}`].join("\n");
}

function leerMensaje(texto) {
  const encontrado = texto.match(/PEDIDO[:=]\s*([\dx,-]+)/i);
  if (!encontrado) return null;
  let nombre = (texto.match(/Pedido de:[ \t]*(.*)/i) || [])[1] || "";
  const enEnlace = texto.match(/&cliente=([^&\s]*)/);
  if (!nombre && enEnlace) try { nombre = decodeURIComponent(enEnlace[1]); } catch {}
  const lineas = [], desconocidos = [];
  for (const parte of encontrado[1].split(/[,-]/).filter(Boolean)) {
    const [codigo, cantidad] = parte.toLowerCase().split("x");
    const producto = buscarCodigo(codigo);
    const n = Number(cantidad);
    // El precio sale de NUESTRA lista, nunca del mensaje: el cliente podria editarlo.
    if (producto && Number.isInteger(n) && n > 0) lineas.push({ producto, cantidad: n });
    else desconocidos.push(parte);
  }
  return { nombre: nombre.trim(), lineas, desconocidos };
}

// ---- CSV para importar en Invefacon ----
// Invefacon solo necesita tres columnas: codigo, cantidad y precio SIN IVA.
// (El CSV que Invefacon exporta trae mas datos, pero ese no lo sabe importar.)
function crearCSV(lineas) {
  const filas = lineas.map(({ producto: p, cantidad }) => {
    const precioSinIVA = p.precio / (1 + p.iva / 100);
    return [p.codigo, cantidad.toFixed(3), precioSinIVA.toFixed(4)].join(";");
  });
  return ["ArticuloCodigo;ArticuloCantidad;PrecioUnitario", ...filas, ""].join("\n");
}
