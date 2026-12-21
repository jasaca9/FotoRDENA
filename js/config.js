// Configuración de FotoRDENA. Los valores marcados como "ajustable" se pueden
// cambiar desde la pantalla de Ajustes (se guardan en el navegador).

export const DEFAULT_SETTINGS = {
  // Regla 6: zonas de casa -> carpeta "SIN CLASIFICAR".
  // Vacío a propósito: cada usuario añade las suyas en Ajustes (se guardan solo en su navegador).
  homeZones: [],
  // Fechas clave -> carpeta "Cumple Nombre AAAA" (se añaden en Ajustes, solo en el navegador).
  // Ejemplo: { type: 'Cumple', name: 'Lucía', day: 14, month: 5 }
  keyDates: [],
  keyDateMarginDays: 0,      // días antes/después que también cuentan (p. ej. la fiesta el fin de semana)
  // Regla 5: cuándo empieza un viaje/salida nuevo
  tripGapHours: 48,          // más de este tiempo sin fotos Y habiendo cambiado de sitio => grupo nuevo
  tripSamePlaceKm: 50,       // "mismo sitio": un hueco largo aquí no corta el viaje...
  tripMaxGapDays: 7,         // ...salvo que pasen más de estos días sin fotos
  tripJumpKm: 400,           // salto grande de ubicación...
  tripJumpGapHours: 12,      // ...con este hueco de tiempo => grupo nuevo
  // Regla 7: una foto sin GPS se asigna a un grupo si está a menos de esto de él
  noGpsMatchHours: 6,
};

export const FOLDERS = {
  yearPrefix: 'FOTOS ',
  toDelete: 'FOTOS PARA BORRAR',
  home: 'SIN CLASIFICAR',
  noPlace: 'SinLugar',
  photos: 'FOTOS',
  videos: 'VIDEOS',
};

export const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'dng', 'cr2', 'nef', 'arw', 'raf', 'orf', 'rw2'];
export const VIDEO_EXT = ['mp4', 'mov', 'm4v', '3gp', 'avi', 'mkv', 'mts', 'm2ts', 'wmv', 'webm'];

const STORAGE_KEY = 'fotordena.settings.v1';

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* sin almacenamiento: usar valores por defecto */ }
  return structuredClone(DEFAULT_SETTINGS);
}

export function saveSettings(settings) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* ignorar */ }
}
