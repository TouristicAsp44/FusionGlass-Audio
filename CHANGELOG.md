# Historial de cambios

Los cambios relevantes de este proyecto se documentan en este archivo. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.0.0/) y usa [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.0] - 2026-12-21

### Añadido

- Estándar reproducible de tags y releases con `scripts/package-release.mjs` (ZIP con raíz única `fusionglass-audio/`, LF estricto y `SHA256SUMS.txt`), `scripts/extract-changelog.mjs`, flujo `.github/workflows/release.yml` y guía `docs/RELEASING.md`.

### Seguridad

- Verificación de integridad SHA-256 mediante `crypto.subtle.digest` al descargar `ffmpeg-core.js` y `ffmpeg-core.wasm` desde CDN, con `credentials: 'omit'` y `referrerPolicy: 'no-referrer'`.
- Política `Content-Security-Policy` y meta etiqueta `referrer` (`no-referrer`) añadidas en `index.html`.
- Saneamiento estricto de nombres de salida (`sanitizeOutputBaseName`) contra path traversal (`../`, `..\\`), caracteres de control y bidireccionales Unicode, nombres reservados de Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`), puntos iniciales o finales y longitudes mayores de 120 caracteres.
- Lista blanca de extensiones de entrada (`ALLOWED_INPUT_EXTS`) al escribir en el sistema virtual de FFmpeg, usando `.bin` si no coincide.
- Límites de cola (`50` archivos) y de tamaño por archivo (`500 MB`), más rechazo explícito de archivos de 0 B con aviso en toast.

### Cambiado

- Fondo animado migrado de `filter: blur(120px/130px)` a gradientes radiales puros con `translate3d` y pausa automática (`.orbs-paused`) mientras se convierte un lote.
- `.liquid-glass` ajustado a `blur(14px) saturate(165%)` con `contain: layout style`, y nueva clase `.liquid-glass-row` sin `backdrop-filter` anidado en las filas de la cola.
- `WaveformPlayer` envuelto en `React.memo` con callbacks estables por `itemId`, `transition-all` sustituido por transiciones puntuales, throttle de `80 ms` en `onProgress` (sin porcentajes repetidos) y filtro `< 0.08 s` en `onTimeUpdate`.

### Corregido

- El contador de tiempo de la forma de onda muestra `00:00 / 00:01` en lugar de `--:-- / 00:01` antes de iniciar o al terminar la reproducción (`formatTimecode`).
- La frecuencia de muestreo se lee de las cabeceras nativas WAV, FLAC, OGG o MP3 con `DataView` y comprobación de límites antes de llamar a `decodeAudioData`, evitando mostrar la frecuencia remuestreada por el `AudioContext` del sistema (por ejemplo `48 kHz` en un `.wav` de `44.1 kHz`).
- Control de generación (`loadGeneration`), `AbortController` y revocación de Blob URLs del motor WASM al cancelar o fallar la descarga para evitar condiciones de carrera y fugas de memoria.
- Bloqueos síncronos (`isConverting` en `AudioEngine`, `isConvertingRef` y `isZippingRef` en `App.tsx`) para impedir conversiones o descargas `.zip` concurrentes por doble clic.
- Protección ante la eliminación de un elemento mientras se convierte o decodifica, evitando crear Blob URLs huérfanos.
- Error explícito cuando FFmpeg genera una salida vacía (0 bytes), manejador `onError` en `<audio>` y `removeAttribute('src')` al detener la reproducción.
- `formatBytes` protege frente a valores no finitos o negativos, `getDisplayExtension` maneja archivos sin extensión y `onDragOver` fija `dropEffect = 'copy'`.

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

[1.2.0]: https://github.com/TouristicAsp44/FusionGlass-Audio/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/TouristicAsp44/FusionGlass-Audio/releases/tag/v1.1.0
[1.0.0]: https://github.com/TouristicAsp44/FusionGlass-Audio/releases/tag/v1.0.0
