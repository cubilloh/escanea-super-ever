// CONFIGURACION: numero de WhatsApp con 506 y sin espacios, ej. "50688887777".
// Si queda vacio, WhatsApp pregunta a quien enviar el mensaje.
const WHATSAPP = "";

const $ = (id) => document.getElementById(id);

// ---- 1. El carrito: { codigo: cantidad }. Se guarda para no perderlo al cerrar. ----
let carrito = {};
try { carrito = JSON.parse(localStorage.getItem("carrito")) || {}; $("nombre").value = localStorage.getItem("nombre") || ""; } catch {}

function guardar() {
  try { localStorage.setItem("carrito", JSON.stringify(carrito)); localStorage.setItem("nombre", $("nombre").value); } catch {}
}
const lineasDelCarrito = () => Object.entries(carrito)
  .map(([codigo, cantidad]) => ({ producto: buscarCodigo(codigo), cantidad }))
  .filter((l) => l.producto);

function cambiar(codigo, diferencia) {
  carrito[codigo] = (carrito[codigo] || 0) + diferencia;
  if (carrito[codigo] <= 0) delete carrito[codigo];
  guardar(); dibujar();
}

// ---- 2. Mostrar en pantalla ----
function boton(texto, etiqueta, accion) {
  const b = document.createElement("button");
  b.textContent = texto; b.setAttribute("aria-label", etiqueta); b.onclick = accion;
  return b;
}
function fila(producto, detalle, controles) {
  const li = document.createElement("li"), datos = document.createElement("div"), nota = document.createElement("div");
  datos.className = "datos"; datos.textContent = producto.nombre;
  nota.className = "nota"; nota.textContent = detalle;
  datos.append(nota); li.append(datos, controles);
  return li;
}
function dibujar() {
  const lineas = lineasDelCarrito();
  $("lista").replaceChildren(...lineas.map(({ producto: p, cantidad }) => {
    const c = document.createElement("div"), n = document.createElement("b");
    c.className = "cant"; n.textContent = cantidad;
    c.append(boton("−", `Quitar uno de ${p.nombre}`, () => cambiar(p.codigo, -1)), n,
             boton("+", `Agregar uno de ${p.nombre}`, () => cambiar(p.codigo, 1)));
    return fila(p, `${colones(p.precio)} c/u · ${colones(p.precio * cantidad)}`, c);
  }));
  $("vacio").hidden = lineas.length > 0;
  $("total").textContent = colones(totalPedido(lineas));
  $("enviar").disabled = lineas.length === 0;
}
function avisar(texto, error = false) { $("aviso").textContent = texto; $("aviso").className = error ? "error" : ""; }

// ---- 3. Buscar por nombre ----
const simple = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
$("buscar").oninput = () => {
  const palabras = simple($("buscar").value).split(/\s+/).filter(Boolean);
  const hallados = palabras.length ? PRODUCTOS.filter((p) => palabras.every((w) => simple(p.nombre).includes(w))).slice(0, 8) : [];
  $("resultados").replaceChildren(...hallados.map((p) => fila(p, colones(p.precio),
    boton("Agregar", `Agregar ${p.nombre}`, () => { cambiar(p.codigo, 1); avisar(`Agregado: ${p.nombre}`); }))));
};

// ---- 4. Escaner ----
let transmision = null, ultimo = "", vistoEn = 0;

async function crearDetector() {
  const formats = ["ean_13", "ean_8", "upc_a"];
  // Algunos celulares ya traen lector propio. Si no, usamos la libreria incluida.
  try {
    if ("BarcodeDetector" in window) {
      const soportados = await window.BarcodeDetector.getSupportedFormats();
      if (formats.every((f) => soportados.includes(f))) return new window.BarcodeDetector({ formats });
    }
  } catch {}
  BarcodeDetectionAPI.prepareZXingModule({ overrides: { locateFile: (archivo, base) => archivo.endsWith(".wasm") ? "lib/zxing_reader.wasm" : base + archivo } });
  return new BarcodeDetectionAPI.BarcodeDetector({ formats });
}

function alLeer(codigo) {
  const ahora = Date.now();
  // Mientras el mismo codigo siga frente a la camara, cuenta una sola vez.
  const repetido = codigo === ultimo && ahora - vistoEn < 1500;
  ultimo = codigo; vistoEn = ahora;
  if (repetido) return;
  const p = buscarCodigo(codigo);
  if (!p) return avisar(`El código ${codigo} no está en la lista. Probá buscarlo por nombre.`, true);
  if (navigator.vibrate) navigator.vibrate(80);
  cambiar(p.codigo, 1); avisar(`Agregado: ${p.nombre}`);
}

function detener() {
  if (transmision) transmision.getTracks().forEach((t) => t.stop());
  transmision = null; $("camara").hidden = true; $("escanear").textContent = "Escanear producto";
}

$("escanear").onclick = async () => {
  if (transmision) { detener(); return avisar(""); }
  $("escanear").disabled = true; avisar("Abriendo la cámara…");
  try {
    if (!navigator.mediaDevices) throw new Error("sin camara");
    transmision = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } });
    $("video").srcObject = transmision; $("camara").hidden = false; await $("video").play();
    const detector = await crearDetector();
    $("escanear").textContent = "Cerrar cámara"; avisar("Poné el código de barras sobre la línea roja.");
    leerCuadros(detector, transmision);
  } catch (e) {
    console.error(e); detener();
    avisar(e.name === "NotAllowedError" ? "Falta el permiso de cámara. Activalo en el navegador o buscá por nombre." : "No se pudo abrir el escáner. Buscá el producto por nombre.", true);
  }
  $("escanear").disabled = false;
};

async function leerCuadros(detector, mia) {
  while (transmision === mia) {
    try { const [hallado] = await detector.detect($("video")); if (hallado && transmision === mia) alLeer(hallado.rawValue); }
    catch (e) { console.error(e); if (transmision === mia) { detener(); avisar("El escáner falló. Buscá el producto por nombre.", true); } return; }
    await new Promise((r) => setTimeout(r, 150));
  }
}
document.addEventListener("visibilitychange", () => { if (document.hidden && transmision) { detener(); avisar(""); } });

// ---- 5. Enviar ----
$("nombre").oninput = guardar;
$("enviar").onclick = () => {
  const nombre = $("nombre").value.trim();
  if (!nombre) { $("nombre").focus(); return avisar("Escribí tu nombre o negocio antes de enviar.", true); }
  location.href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(crearMensaje(nombre, lineasDelCarrito()))}`;
};
dibujar();
