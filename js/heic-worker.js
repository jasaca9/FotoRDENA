// Descodifica fotos HEIC en segundo plano (worker clásico: libheif.js no es un módulo ES).
// Recibe { id, file, maxSide, minSide } y devuelve { id, bmp, w, h, embedded } o { id, error }.
// minSide: tamaño mínimo para aceptar la miniatura incrustada (Infinity = abrir siempre la foto entera).
/* global libheif, importScripts */
importScripts('./vendor/libheif/libheif.js');

const RGB = 1, RGBA = 11, INTERLEAVED = 10; // heif_colorspace, heif_chroma, heif_channel
let ready = null;

function load() {
  ready ??= new Promise((resolve, reject) => {
    const M = libheif({
      locateFile: (f) => new URL(`./vendor/libheif/${f}`, self.location.href).href,
      onRuntimeInitialized: () => setTimeout(() => resolve(M)),
      onAbort: (e) => reject(new Error(String(e))),
      print() {}, printErr() {},
    });
  });
  return ready;
}

/** Llama a una función de libheif que devuelve heif_error { code, subcode, message }. */
function call(M, name, ...args) {
  const err = M._malloc(12);
  M[name](err, ...args);
  const code = M.HEAP32[err >> 2];
  M._free(err);
  if (code) throw new Error(`${name}: ${code}`);
}

function decode(M, buf, minSide) {
  const cleanup = [];
  const alloc = (n) => { const p = M._malloc(n); if (!p) throw new Error('sin memoria'); cleanup.push(() => M._free(p)); return p; };
  try {
    const data = alloc(buf.byteLength);
    M.HEAPU8.set(new Uint8Array(buf), data);
    const out = alloc(4);
    const read = () => M.HEAPU32[out >> 2];
    const ctx = M._heif_context_alloc();
    cleanup.push(() => M._heif_context_free(ctx));
    call(M, '_heif_context_read_from_memory_without_copy', ctx, data, buf.byteLength, 0);
    call(M, '_heif_context_get_primary_image_handle', ctx, out);
    const main = read();
    cleanup.push(() => M._heif_image_handle_release(main));
    const w = M._heif_image_handle_get_width(main), h = M._heif_image_handle_get_height(main);

    // Los móviles guardan dentro una versión pequeña: abrirla es muchísimo más rápido que la foto entera.
    const thumb = embedded(M, main, w, h, minSide, alloc, read, out, cleanup);
    if (thumb) {
      try { return { ...pixels(M, thumb, out, read, cleanup), w, h, embedded: true }; } catch { /* se abre la foto entera */ }
    }
    return { ...pixels(M, main, out, read, cleanup), w, h, embedded: false };
  } finally {
    while (cleanup.length) cleanup.pop()();
  }
}

/** Miniatura incrustada, si es lo bastante grande y tiene la misma forma que la foto (mismo giro). */
function embedded(M, main, w, h, minSide, alloc, read, out, cleanup) {
  const n = M._heif_image_handle_get_number_of_thumbnails(main);
  if (!n) return 0;
  const ids = alloc(4 * n);
  const got = M._heif_image_handle_get_list_of_thumbnail_IDs(main, ids, n);
  for (let i = 0; i < got; i++) {
    try { call(M, '_heif_image_handle_get_thumbnail', main, M.HEAPU32[(ids >> 2) + i], out); } catch { continue; }
    const t = read();
    cleanup.push(() => M._heif_image_handle_release(t));
    const tw = M._heif_image_handle_get_width(t), th = M._heif_image_handle_get_height(t);
    if (Math.max(tw, th) >= minSide && Math.abs((tw / th) / (w / h) - 1) < 0.05) return t;
  }
  return 0;
}

function pixels(M, handle, out, read, cleanup) {
  call(M, '_heif_decode_image', handle, out, RGB, RGBA, 0);
  const img = read();
  cleanup.push(() => M._heif_image_release(img));
  const iw = M._heif_image_get_width(img, INTERLEAVED), ih = M._heif_image_get_height(img, INTERLEAVED);
  const strideP = M._malloc(4);
  const plane = M._heif_image_get_plane_readonly(img, INTERLEAVED, strideP);
  const stride = M.HEAP32[strideP >> 2];
  M._free(strideP);
  if (!plane) throw new Error('sin píxeles');
  const image = new ImageData(iw, ih);
  for (let y = 0; y < ih; y++) image.data.set(M.HEAPU8.subarray(plane + y * stride, plane + y * stride + iw * 4), y * iw * 4);
  return { image };
}

self.onmessage = async ({ data: { id, file, maxSide, minSide } }) => {
  try {
    const M = await load();
    const { image, w, h, embedded } = decode(M, await file.arrayBuffer(), minSide);
    const s = Math.min(1, maxSide / Math.max(image.width, image.height));
    const bmp = await createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(image.width * s)), resizeHeight: Math.max(1, Math.round(image.height * s)), resizeQuality: 'medium',
    });
    self.postMessage({ id, bmp, w, h, embedded }, [bmp]);
  } catch (e) {
    self.postMessage({ id, error: String(e?.message || e) });
  }
};
