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
  const hallados = palabras.length ? PRODUCTOS.filter((p) => palabras.every((w) => simple(p.nombre).includes(w) || (w.length >= 4 && p.codigo.includes(w)))).slice(0, 8) : [];
  $("resultados").replaceChildren(...hallados.map((p) => fila(p, colones(p.precio),
    boton("Agregar", `Agregar ${p.nombre}`, () => { cambiar(p.codigo, 1); avisar(`Agregado: ${p.nombre}`); }))));
};

// ---- 4. Escaner ----
let transmision = null, ultimo = "", vistoEn = 0, detectorListo = null;
const lienzo = document.createElement("canvas");
const pincel = lienzo.getContext("2d", { willReadFrequently: true });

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
// Se crea una sola vez y se reutiliza.
const obtenerDetector = () => (detectorListo = detectorListo || crearDetector());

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
  transmision = null; $("camara").hidden = $("controles").hidden = true; $("escanear").textContent = "Escanear producto";
}

// Pide la mejor imagen posible. Muchos celulares tienen varias camaras traseras
// y el navegador a veces elige una que no enfoca de cerca: por eso se puede cambiar.
async function abrirCamara(id) {
  if (transmision) transmision.getTracks().forEach((t) => t.stop());
  transmision = null;
  const calidad = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const pedir = (cual) => navigator.mediaDevices.getUserMedia({ video: { ...cual, ...calidad } });
  let nueva;
  try { nueva = await pedir(id ? { deviceId: { exact: id } } : { facingMode: "environment" }); }
  catch (e) { if (!id || e.name === "NotAllowedError") throw e; nueva = await pedir({ facingMode: "environment" }); }
  transmision = nueva;
  $("video").srcObject = nueva; $("camara").hidden = $("controles").hidden = false;
  await $("video").play();
  await ajustarCamara(nueva.getVideoTracks()[0]);
  leerCuadros(await obtenerDetector(), nueva);
}

// Enfoque continuo, zoom y luz: solo se activan si el celular los permite.
async function ajustarCamara(pista) {
  const puede = pista.getCapabilities ? pista.getCapabilities() : {};
  const poner = (ajuste) => pista.applyConstraints({ advanced: [ajuste] }).catch(() => {});
  if ((puede.focusMode || []).includes("continuous")) await poner({ focusMode: "continuous" });

  const hayZoom = puede.zoom && puede.zoom.max > puede.zoom.min;
  $("cajaZoom").hidden = !hayZoom;
  if (hayZoom) {
    const z = $("zoom");
    z.min = puede.zoom.min; z.max = Math.min(puede.zoom.max, 5); z.step = puede.zoom.step || 0.1;
    // Con zoom 2x se puede alejar el celular, y asi la camara logra enfocar.
    z.value = Math.min(2, puede.zoom.max);
    z.oninput = () => poner({ zoom: Number(z.value) });
    await poner({ zoom: Number(z.value) });
  }

  let encendida = false;
  $("luz").hidden = !puede.torch; $("luz").textContent = "Encender luz";
  $("luz").onclick = async () => { encendida = !encendida; await poner({ torch: encendida }); $("luz").textContent = encendida ? "Apagar luz" : "Encender luz"; };

  const camaras = (await navigator.mediaDevices.enumerateDevices())
    .filter((d) => d.kind === "videoinput" && !/front|frontal|delantera|user/i.test(d.label));
  $("otra").hidden = camaras.length < 2;
  $("otra").onclick = async () => {
    const actual = camaras.findIndex((d) => d.deviceId === pista.getSettings().deviceId);
    const siguiente = camaras[(actual + 1) % camaras.length].deviceId;
    // Recordar la camara elegida para la proxima vez.
    try { localStorage.setItem("camara", siguiente); } catch {}
    $("otra").disabled = true;
    try { await abrirCamara(siguiente); avisar("Cámara cambiada. Probá de nuevo."); } catch (e) { fallo(e); }
    $("otra").disabled = false;
  };
}

function fallo(e) {
  console.error(e); detener();
  avisar(e.name === "NotAllowedError" ? "Falta el permiso de cámara. Activalo en el navegador o buscá por nombre." : "No se pudo abrir el escáner. Probá con una foto o buscá por nombre.", true);
}

$("escanear").onclick = async () => {
  if (transmision) { detener(); return avisar(""); }
  $("escanear").disabled = true; avisar("Abriendo la cámara…");
  let guardada = null;
  try { guardada = localStorage.getItem("camara"); } catch {}
  try {
    if (!navigator.mediaDevices) throw new Error("sin camara");
    await abrirCamara(guardada);
    $("escanear").textContent = "Cerrar cámara"; avisar("Alejá el celular unos 20 cm y poné el código sobre la línea roja.");
  } catch (e) { fallo(e); }
  $("escanear").disabled = false;
};

// Pasa la imagen a grises y separa mas lo claro de lo oscuro: ayuda con codigos borrosos.
function masContraste(c, x) {
  const imagen = x.getImageData(0, 0, c.width, c.height), d = imagen.data;
  for (let i = 0; i < d.length; i += 4) {
    const gris = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = (gris - 128) * 2 + 128; // el navegador limita a 0-255
  }
  x.putImageData(imagen, 0, 0);
}

// Tres formas de mirar cada cuadro. Se van turnando, de la mas rapida a la mas fuerte.
const MODOS = [
  { aumento: 1, franja: 1, contraste: false },
  { aumento: 1, franja: 1, contraste: true },
  { aumento: 2, franja: 0.4, contraste: true },
];

// Recorta solo lo que se ve en el recuadro: menos imagen que revisar, lectura mas rapida.
function recortar(video, { aumento, franja, contraste }) {
  const { videoWidth: vw, videoHeight: vh, clientWidth: w, clientHeight: h } = video;
  if (!vw || !w) return null;
  const escala = Math.max(w / vw, h / vh), ancho = Math.round(w / escala), alto = Math.round((h / escala) * franja);
  lienzo.width = ancho * aumento; lienzo.height = alto * aumento;
  pincel.imageSmoothingQuality = "high";
  pincel.drawImage(video, (vw - ancho) / 2, (vh - alto) / 2, ancho, alto, 0, 0, lienzo.width, lienzo.height);
  if (contraste) masContraste(lienzo, pincel);
  return lienzo;
}

async function leerCuadros(detector, mia) {
  let turno = 0, dudoso = "";
  while (transmision === mia) {
    try {
      const imagen = recortar($("video"), MODOS[turno++ % MODOS.length]);
      const [hallado] = imagen ? await detector.detect(imagen) : [];
      if (hallado && transmision === mia) {
        const codigo = hallado.rawValue;
        // Un codigo que no esta en la lista puede ser una mala lectura: se confirma dos veces.
        if (buscarCodigo(codigo) || codigo === dudoso) alLeer(codigo);
        dudoso = codigo;
      }
    } catch (e) { if (transmision === mia) fallo(e); return; }
    await new Promise((r) => setTimeout(r, 30));
  }
}

// Plan B: una foto con la camara normal del celular, que enfoca mejor que el video.
$("foto").onchange = async () => {
  const archivo = $("foto").files[0];
  if (!archivo) return;
  detener(); avisar("Leyendo la foto…");
  try {
    const foto = await createImageBitmap(archivo), detector = await obtenerDetector();
    let hallado;
    for (const lado of [1600, 3000, 900]) {
      const escala = Math.min(1, lado / Math.max(foto.width, foto.height));
      const c = document.createElement("canvas");
      c.width = foto.width * escala; c.height = foto.height * escala;
      c.getContext("2d").drawImage(foto, 0, 0, c.width, c.height);
      [hallado] = await detector.detect(c);
      if (!hallado) { masContraste(c, c.getContext("2d")); [hallado] = await detector.detect(c); }
      if (hallado) break;
    }
    ultimo = "";
    if (hallado) alLeer(hallado.rawValue); else avisar("No se ve el código en la foto. Acercate un poco y que no salga movida.", true);
  } catch (e) { console.error(e); avisar("No se pudo leer la foto. Buscá el producto por nombre.", true); }
  $("foto").value = "";
};
document.addEventListener("visibilitychange", () => { if (document.hidden && transmision) { detener(); avisar(""); } });

// ---- 5. Enviar ----
$("nombre").oninput = guardar;
$("enviar").onclick = () => {
  const nombre = $("nombre").value.trim();
  if (!nombre) { $("nombre").focus(); return avisar("Escribí tu nombre o negocio antes de enviar.", true); }
  location.href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(crearMensaje(nombre, lineasDelCarrito()))}`;
};
dibujar();
