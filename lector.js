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
// El punto medio va entre lo mas claro y lo mas oscuro: asi tambien sirve con poca luz.
function masContraste(d) {
  const muestra = [];
  for (let i = 0; i < d.length; i += 256) muestra.push(d[i + 1]);
  muestra.sort((a, b) => a - b);
  const oscuro = muestra[Math.floor(muestra.length * 0.02)], claro = muestra[Math.floor(muestra.length * 0.98)];
  const medio = (oscuro + claro) / 2, fuerza = Math.min(6, Math.max(2, 255 / (claro - oscuro + 1)));
  for (let i = 0; i < d.length; i += 4) {
    const gris = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = (gris - medio) * fuerza + 128; // el navegador limita a 0-255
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
