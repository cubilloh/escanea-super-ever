// Este archivo corre en un "Web Worker": un hilo aparte de la pantalla.
// Asi, analizar imagenes no traba el video ni los botones.
importScripts("lib/barcode-detector.js");

async function crearDetector() {
  const formats = ["ean_13", "ean_8", "upc_a"];
  // Algunos celulares ya traen lector propio. Si no, usamos la libreria incluida.
  try {
    if ("BarcodeDetector" in self) {
      const soportados = await self.BarcodeDetector.getSupportedFormats();
      if (formats.every((f) => soportados.includes(f))) return new self.BarcodeDetector({ formats });
    }
  } catch {}
  BarcodeDetectionAPI.prepareZXingModule({ overrides: { locateFile: (archivo, base) => archivo.endsWith(".wasm") ? "lib/zxing_reader.wasm" : base + archivo } });
  return new BarcodeDetectionAPI.BarcodeDetector({ formats });
}
const detectorListo = crearDetector();

// Pasa la imagen a grises y separa mas lo claro de lo oscuro: ayuda con codigos borrosos.
// Parte del brillo promedio, para que tambien sirva con imagenes oscuras.
function masContraste(d) {
  let suma = 0, n = 0;
  for (let i = 0; i < d.length; i += 64) { suma += d[i + 1]; n++; }
  const medio = suma / n;
  for (let i = 0; i < d.length; i += 4) {
    const gris = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = (gris - medio) * 2 + 128; // el navegador limita a 0-255
  }
}

// Recibe una imagen y contesta con el codigo encontrado (o null).
onmessage = async ({ data: { id, pixeles, ancho, alto, contraste } }) => {
  try {
    const detector = await detectorListo;
    const imagen = new ImageData(new Uint8ClampedArray(pixeles), ancho, alto);
    if (contraste) masContraste(imagen.data);
    const [hallado] = await detector.detect(imagen);
    postMessage({ id, codigo: hallado ? hallado.rawValue : null });
  } catch (e) { postMessage({ id, error: String(e) }); }
};
