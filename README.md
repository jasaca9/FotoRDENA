# FotoRDENA

Aplicación web para ordenar fotos y vídeos y archivarlos. Funciona en **Google Chrome o Microsoft Edge** en el ordenador. No hay que instalar nada y **las fotos no salen de tu ordenador**.

- **Copia, nunca borra.** La carpeta de origen (las fotos en bruto) no se modifica.
- Crea `FOTOS AAAA` en la carpeta de destino que elijas, con viajes (`Londres_Marzo_26`), `SIN CLASIFICAR` (zona de casa), `SinLugar_Mes_AA` y `FOTOS PARA BORRAR`.
- Separa fotos y vídeos, y no copia los duplicados.

Las reglas completas están en [REGLAS.md](REGLAS.md).

## Uso
1. Abre la app en Chrome o Edge.
2. **Carpeta de origen**: la carpeta con las fotos en bruto. Se revisan también sus subcarpetas.
3. **Carpeta de destino**: dónde se crearán las carpetas `FOTOS AAAA`.
4. **Analizar**, y después la **barra espaciadora** para ver cómo se ordenan.
5. Revisa las carpetas propuestas y pulsa **Copiar**.

Con el botón **Demo** se ve cómo funciona sin usar fotos reales.

## Privacidad
Para poner nombre a los viajes se consultan las coordenadas, redondeadas, en OpenStreetMap (Nominatim). Nunca se envían fotos.

## Desarrollo
- `npm test`: pruebas de las reglas de agrupación.
- `npm start`: servidor local en http://localhost:8000.
- `js/vendor/exifr.mjs`: librería [exifr](https://github.com/MikeKovarik/exifr) 7.1.3 (MIT) para leer EXIF.
