# FotoRDENA — Reglas de ordenación

## Principios
- **La carpeta de origen nunca se modifica.** La app solo lee y **copia**; nunca borra, mueve ni renombra nada del origen.
- La app **nunca borra nada**. El usuario decide qué hacer con el origen y con "FOTOS PARA BORRAR".
- Primera versión: aplicación web (Chrome/Edge), las fotos están en el ordenador del usuario y no se suben a ningún sitio.

## Reglas
1. **Carpeta por año**: `FOTOS AAAA`, según la **fecha en que se hizo** la foto/vídeo (EXIF; si no hay, fecha del archivo).
2. **Origen**: el usuario elige la carpeta con las fotos en bruto. Se busca también en todas sus subcarpetas.
3. **Destino**: el usuario elige dónde se crean las carpetas `FOTOS AAAA`.
4. **FOTOS PARA BORRAR** (`FOTOS AAAA/FOTOS PARA BORRAR/`): capturas de pantalla (móvil u ordenador) y fotos de muy mala calidad (movidas, muy oscuras/quemadas, resolución muy baja). Se aplica igual a las fotos HEIC. **Modo estricto**: ante la duda, van aquí.
5. **Viajes / salidas** (`FOTOS AAAA/Lugar_Mes_AA/`, p. ej. `Londres_Marzo_26`): fotos y vídeos cercanos en lugar y tiempo.
   - Se separan grupos por huecos de tiempo y saltos grandes de ubicación.
   - El nombre se adapta al recorrido: ciudad si todo es en una ciudad; región/zona si se recorre una zona; país si se recorre un país.
   - Nombres de lugar mediante **reglas automáticas** (geocodificación inversa con OpenStreetMap; solo se envían coordenadas). Sin IA.
6. **Zona de casa** (`FOTOS AAAA/SIN CLASIFICAR/`): lo tomado cerca de casa (por defecto, 20 km alrededor de cada zona). Las zonas se configuran en **Ajustes** y se guardan solo en el navegador del usuario, no en el código.
7. **Sin GPS**: se asignan al grupo de las fotos con GPS tomadas en fechas/horas cercanas. Si no es posible: `FOTOS AAAA/SinLugar_Mes_AA/`.
8. **Fotos y vídeos separados**: dentro de cada carpeta de grupo (incluidas `SIN CLASIFICAR` y `SinLugar_…`) hay `FOTOS/` y `VIDEOS/`.
9. **Duplicados**: una misma foto (mismo contenido) se copia solo una vez.
10. **Nombres de archivo**: se mantiene el original. Si dos archivos distintos coinciden en nombre en la misma carpeta, se añade sufijo: `IMG_1234 (2).jpg`.
11. **Fechas clave** (`FOTOS AAAA/Cumple Nombre AAAA/`): cumpleaños, aniversarios u otras fechas que el usuario añade en **Ajustes** (tipo, nombre, día y mes). Las fotos y vídeos de ese día, con un margen opcional de días antes y después, van a su carpeta, con `FOTOS/` y `VIDEOS/` dentro. Tienen prioridad sobre la zona de casa y los viajes, pero no sobre «FOTOS PARA BORRAR». Se guardan solo en el navegador del usuario.

12. **Organizar carpetas**: antes de copiar, el usuario revisa las carpetas propuestas en una pantalla completa. Las carpetas se muestran pequeñas para que quepan todas a la vez; al pulsar una se ven algunas de sus fotos. Puede juntarlas (arrastrando, marcando varias o aceptando la sugerencia cuando un lugar se repite en el mismo año), cambiarles el nombre y deshacer. Al juntar, se conservan el nombre y el año de la carpeta que recibe.

## Estructura de ejemplo
```
DESTINO/
  FOTOS 2026/
    Londres_Marzo_26/
      FOTOS/
      VIDEOS/
    SIN CLASIFICAR/
      FOTOS/
      VIDEOS/
    SinLugar_Agosto_26/
      FOTOS/
      VIDEOS/
    FOTOS PARA BORRAR/
```

## Futuras versiones
- Conectar fotos de otras apps (nube) o directamente del móvil.

## Estilo
- Pendiente: se definirá a partir de un vídeo de referencia.
