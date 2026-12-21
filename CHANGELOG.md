# Historial de cambios

Los cambios relevantes de este proyecto se documentan en este archivo. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.0.0/) y usa [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-21

### Añadido

- Forma de onda interactiva de 64 barras en SVG (`WaveformPlayer`) con clic y controles de teclado (flechas izquierda/derecha y espacio).
- Cambio A/B sincronizado entre la pista original y la optimizada que conserva el segundo exacto de reproducción.
- Lectura de metadatos (`audioMetadata.ts`) para mostrar duración, frecuencia de muestreo y canales con `Web Audio API` y un respaldo mediante elemento `<audio>` o `<video>` cuando el archivo supera 60 MB o no se puede decodificar en el navegador.
- Extracción de audio desde archivos de video MP4, MOV, MKV, AVI, M4V y WEBM, con etiqueta `VIDEO` en la cola.
- Normalización opcional de volumen EBU R128 (`loudnorm` a `-14 LUFS`, o `-16 LUFS` en el perfil Ultra Ligero / Voz).
- Conversión y reintento individual por archivo desde su tarjeta en la cola.
- Cancelación de lotes en curso que termina el worker FFmpeg, restaura el estado previo del archivo interrumpido y recarga el motor.
- Notificaciones breves para archivos omitidos, cancelación de lotes y errores de carga del motor WASM.
- Regla `@media (prefers-reduced-motion: reduce)` en `src/index.css` para pausar las animaciones en equipos que lo soliciten.
- Configuración de repositorio alineada con el resto de proyectos: `ci.yml` (matriz Node 20 y 22), `deploy.yml` para GitHub Pages, plantillas de issues, `CONTRIBUTING.md`, `.gitattributes`, `metadata.json`, `.vscode/` y script `clean` en `package.json`.

### Cambiado

- `vite.config.ts` usa `base: './'`, `target: 'es2022'` y `sourcemap: true` para compatibilidad con GitHub Pages y depuración.

### Corregido

- Los elementos ya convertidos detectan ahora cambios en formato, preset, limpieza de metadatos y normalización LUFS para volver a habilitar la conversión.
- La exportación `.zip` añade sufijos numéricos cuando dos archivos generan el mismo nombre (por ejemplo `tema_opt.ogg` y `tema_opt (2).ogg`) en lugar de sobrescribir el primero.
- La limpieza al desmontar usa `itemsRef` para revocar todas las Object URLs creadas durante la sesión, y reconvertir una pista en reproducción pausa la reproducción antes de revocar la URL antigua.
- El botón principal de reproducción de un archivo convertido controla únicamente la versión optimizada.
- El indicador de error del motor WASM es ahora un botón clicable para reintentar la carga, y `convertAll` espera a que el motor termine de cargar antes de procesar.
- El manejador de progreso descarta valores no finitos para evitar mostrar `NaN%`.
- La zona de arrastrar y soltar aplica `pointer-events-none` en su contenido interior para evitar parpadeos de `onDragLeave`.
- Los archivos OPUS usan el tipo MIME `audio/ogg; codecs=opus` para mejorar la reproducción en navegadores.

## [1.0.0] - 2026-12-21

### Añadido

- Conversor de audio en el navegador basado en React 19, TypeScript, Tailwind CSS v4, Vite 6 y `@ffmpeg/core@0.12.10` de un solo hilo.
- Soporte de salida para OGG (Vorbis), OPUS, MP3, M4A (AAC), FLAC y WAV con tres perfiles de compresión (Fusión Óptima, Alta Fidelidad y Ultra Ligero / Voz).
- Uso obligatorio de `-vn` para descartar carátulas incrustadas y nombres internos sanitizados en el sistema virtual de FFmpeg.
- Respaldo automático de CDN entre `cdn.jsdelivr.net` y `unpkg.com` al descargar FFmpeg WASM.
- Interfaz translúcida con fondo animado, cola de procesamiento por lotes, cálculo de ahorro en peso y descarga individual o en `.zip` con JSZip.
- Opción para limpiar metadatos con `-map_metadata -1`.
