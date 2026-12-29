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
let transmision = null, ultimo = "", vistoEn = 0;
const lienzo = document.createElement("canvas");
const pincel = lienzo.getContext("2d", { willReadFrequently: true });

// El analisis corre en lector.js, en otro hilo. Le mandamos una imagen y esperamos la respuesta.
let lector = null, siguienteId = 0;
const esperando = new Map();
function leerImagen(imagen, contraste) {
  if (!lector) {
    lector = new Worker("lector.js?v=5");
    lector.onmessage = ({ data }) => {
      const e = esperando.get(data.id); esperando.delete(data.id);
      if (e) data.error ? e.reject(new Error(data.error)) : e.resolve(data.codigo);
    };
    lector.onerror = () => {
      esperando.forEach((e) => e.reject(new Error("fallo el lector"))); esperando.clear();
      lector.terminate(); lector = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = siguienteId++, pixeles = imagen.data.buffer;
    esperando.set(id, { resolve, reject });
    // El segundo parametro ENTREGA la memoria al otro hilo en vez de copiarla.
    lector.postMessage({ id, pixeles, ancho: imagen.width, alto: imagen.height, contraste }, [pixeles]);
  });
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
  transmision = null; $("camara").hidden = $("controles").hidden = true; $("escanear").textContent = "Escanear producto";
}

// Pide la mejor imagen posible. Muchos celulares tienen varias camaras traseras
// y el navegador a veces elige una que no enfoca de cerca: por eso se puede cambiar.
async function abrirCamara(id) {
  if (transmision) transmision.getTracks().forEach((t) => t.stop());
  transmision = null;
  const calidad = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } };
  const pedir = (cual) => navigator.mediaDevices.getUserMedia({ video: { ...cual, ...calidad } });
  let nueva;
  try { nueva = await pedir(id ? { deviceId: { exact: id } } : { facingMode: "environment" }); }
  catch (e) { if (!id || e.name === "NotAllowedError") throw e; nueva = await pedir({ facingMode: "environment" }); }
  transmision = nueva;
  $("video").srcObject = nueva; $("camara").hidden = $("controles").hidden = false;
  await $("video").play();
  await ajustarCamara(nueva.getVideoTracks()[0]);
  leerCuadros(nueva);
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

  let encendida = false, tocoLuz = false;
  const ponerLuz = async (si) => { encendida = si; await poner({ torch: si }); $("luz").textContent = si ? "Apagar luz" : "Encender luz"; };
  $("luz").hidden = !puede.torch; $("luz").textContent = "Encender luz";
  $("luz").onclick = () => { tocoLuz = true; return ponerLuz(!encendida); };
  vigilar(pista, puede, poner, () => !tocoLuz && !encendida && puede.torch, ponerLuz);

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

// Con poca luz, algunos Android alargan cada foto para aclarar la imagen y el
// video cae a 4 o 5 cuadros por segundo. Aqui medimos y corregimos, paso a paso.
async function vigilar(pista, puede, poner, puedeLuz, ponerLuz) {
  const video = $("video"), viva = () => transmision && transmision.getVideoTracks()[0] === pista;
  if (!("requestVideoFrameCallback" in video)) return;
  let cuadros = 0, paso = "normal", historia = [];
  const contar = () => { cuadros++; if (viva()) video.requestVideoFrameCallback(contar); };
  video.requestVideoFrameCallback(contar);

  const pasos = [];
  if ((puede.exposureMode || []).includes("manual") && puede.exposureTime) pasos.push(["exposicion fija", async () => {
    // exposureTime va en unidades de 0.1 ms: 200 = 20 ms, suficiente para 30 cuadros por segundo.
    const antes = pista.getSettings(), limitar = (n, r) => Math.max(r.min, Math.min(r.max, n));
    const tiempo = limitar(200, puede.exposureTime), ajuste = { exposureMode: "manual", exposureTime: tiempo };
    // Menos tiempo es menos luz: se compensa subiendo la sensibilidad (ISO).
    if (puede.iso) ajuste.iso = Math.round(limitar(Math.min(3200, (antes.iso || 400) * Math.max(1, (antes.exposureTime || 800) / tiempo)), puede.iso));
    await poner(ajuste);
  }]);
  if (puede.torch) pasos.push(["luz", async () => {
    if ((puede.exposureMode || []).includes("continuous")) await poner({ exposureMode: "continuous" });
    if (puedeLuz()) await ponerLuz(true);
  }]);

  while (viva()) {
    cuadros = 0; await new Promise((r) => setTimeout(r, 1000));
    if (!viva()) return;
    historia.push(cuadros);
    if (location.search.includes("prueba")) {
      const v = pista.getSettings();
      $("medidas").textContent = `v5 | ${paso} | exp ${v.exposureTime || "?"} (${puede.exposureTime ? puede.exposureTime.min + "-" + puede.exposureTime.max : "no"}) iso ${v.iso || "?"} (${puede.iso ? puede.iso.min + "-" + puede.iso.max : "no"}) luz ${puede.torch ? "si" : "no"}\ncamara: ${historia.slice(-25).join(" ")}`;
    }
    if (cuadros < 15 && pasos.length) {
      const [nombre, aplicar] = pasos.shift();
      paso = nombre; historia.push(`[${nombre}]`);
      await aplicar(); await new Promise((r) => setTimeout(r, 1000)); // darle tiempo de hacer efecto
    }
  }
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

// Tres formas de mirar el centro del recuadro. Se turnan, de la mas rapida a la mas fuerte.
const MODOS = [
  { aumento: 1, ancho: 1, alto: 0.5, contraste: false },
  { aumento: 1, ancho: 1, alto: 0.5, contraste: true },
  { aumento: 2, ancho: 0.6, alto: 0.25, contraste: true },
];

// Recorta solo la parte que interesa: menos pixeles, menos trabajo y menos calor.
function recortar(video, modo) {
  const { videoWidth: vw, videoHeight: vh, clientWidth: w, clientHeight: h } = video;
  if (!vw || !w) return null;
  const escala = Math.max(w / vw, h / vh);
  const ancho = Math.round((w / escala) * modo.ancho), alto = Math.round((h / escala) * modo.alto);
  const reducir = Math.min(modo.aumento, 1300 / ancho); // nunca mas de 1300 px de ancho
  const a = Math.round(ancho * reducir), b = Math.round(alto * reducir);
  if (lienzo.width !== a || lienzo.height !== b) { lienzo.width = a; lienzo.height = b; }
  pincel.drawImage(video, (vw - ancho) / 2, (vh - alto) / 2, ancho, alto, 0, 0, a, b);
  return pincel.getImageData(0, 0, a, b);
}

async function leerCuadros(mia) {
  let turno = 0, dudoso = "", ultimaLectura = Date.now();
  while (transmision === mia) {
    const inicio = performance.now();
    try {
      const modo = MODOS[turno++ % MODOS.length], imagen = recortar($("video"), modo);
      const codigo = imagen ? await leerImagen(imagen, modo.contraste) : null;
      if (codigo && transmision === mia) {
        ultimaLectura = Date.now();
        // Un codigo que no esta en la lista puede ser una mala lectura: se confirma dos veces.
        if (buscarCodigo(codigo) || codigo === dudoso) alLeer(codigo);
        dudoso = codigo;
      }
    } catch (e) { if (transmision === mia) fallo(e); return; }
    if (transmision === mia && Date.now() - ultimaLectura > 60000) {
      detener(); return avisar("Cerré la cámara para ahorrar batería. Tocá Escanear para seguir.");
    }
    // Descansar al menos lo mismo que se trabajo: en celulares lentos baja el ritmo solo.
    await new Promise((r) => setTimeout(r, Math.max(80, performance.now() - inicio)));
  }
}

// Plan B: una foto con la camara normal del celular, que enfoca mejor que el video.
$("foto").onchange = async () => {
  const archivo = $("foto").files[0];
  if (!archivo) return;
  detener(); avisar("Leyendo la foto…");
  try {
    const foto = await createImageBitmap(archivo);
    let codigo = null;
    for (const lado of [1600, 3000, 900]) {
      const escala = Math.min(1, lado / Math.max(foto.width, foto.height));
      const c = document.createElement("canvas");
      c.width = foto.width * escala; c.height = foto.height * escala;
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(foto, 0, 0, c.width, c.height);
      for (const contraste of [false, true])
        codigo = codigo || await leerImagen(x.getImageData(0, 0, c.width, c.height), contraste);
      if (codigo) break;
    }
    ultimo = "";
    if (codigo) alLeer(codigo); else avisar("No se ve el código en la foto. Acercate un poco y que no salga movida.", true);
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
