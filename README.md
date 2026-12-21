# FusionGlass Audio

[![Live Demo](https://img.shields.io/badge/demo-GitHub%20Pages-success.svg)](https://touristicasp44.github.io/FusionGlass-Audio/)
[![Release](https://img.shields.io/badge/version-1.2.0-blue.svg)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![CI](https://github.com/TouristicAsp44/FusionGlass-Audio/actions/workflows/ci.yml/badge.svg)](https://github.com/TouristicAsp44/FusionGlass-Audio/actions/workflows/ci.yml)
[![React](https://img.shields.io/badge/React-19.0-61dafb.svg)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4.0-38bdf8.svg)](https://tailwindcss.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178c6.svg)](https://www.typescriptlang.org/)
[![Local Processing](https://img.shields.io/badge/Procesamiento-100%25%20local-brightgreen.svg)](#notas-técnicas-y-problemas-frecuentes)

Demo web (sin instalación): [https://touristicasp44.github.io/FusionGlass-Audio/](https://touristicasp44.github.io/FusionGlass-Audio/).

FusionGlass Audio es una aplicación web para convertir y comprimir archivos de audio directamente en el navegador mediante FFmpeg.wasm. También extrae la pista de audio de videos MP4, MOV, MKV, AVI y WEBM. Todo el procesamiento ocurre en el dispositivo del usuario y los archivos no se suben a ningún servidor.

## Qué hace

- Convierte archivos de audio a OGG (Vorbis), OPUS, MP3, M4A (AAC), FLAC y WAV.
- Extrae el audio de archivos de video compatibles y descarta cualquier pista de imagen o portada incrustada mediante `-vn`.
- Permite elegir entre tres perfiles de compresión (Fusión Óptima, Alta Fidelidad y Ultra Ligero / Voz).
- Incluye opciones para limpiar metadatos (`-map_metadata -1`) y normalizar volumen con EBU R128 (`loudnorm` a `-14 LUFS` en música o `-16 LUFS` en el perfil Ultra Ligero / Voz).
- Muestra duración, frecuencia de muestreo, canales y una forma de onda interactiva de 64 barras en SVG.
- Ofrece comparación A/B entre el archivo original y el convertido manteniendo el mismo segundo de reproducción.
- Permite convertir o reintentar un archivo suelto, cancelar un lote en curso y descargar los resultados por separado o agrupados en un `.zip`.
- Avisa con notificaciones breves cuando se omiten archivos incompatibles, cuando se cancela un lote o cuando falla la descarga del motor WASM.

## Arquitectura y flujo

```mermaid
flowchart TD
    A["Entradas: audio o video (Drag & Drop o selector)"] --> B["Metadatos y waveform (Web Audio API)"]
    A --> C["Motor FFmpeg.wasm single-thread"]
    B --> D["Tarjeta con duracion, kHz, canales y SVG"]
    C --> E["-vn + perfil VBR + -map_metadata -1 / loudnorm"]
    E --> F["Blob convertido en memoria"]
    F --> G["Comparacion A/B sincronizada"]
    F --> H["Descarga individual o ZIP deduplicado (JSZip)"]
```

## Perfiles de compresión

Además de los argumentos de cada formato, todas las conversiones aplican `-vn`. Cuando están activadas las casillas correspondientes, se añaden `-map_metadata -1` y `-af loudnorm=I=-14:TP=-1.5:LRA=11` (o `I=-16` en el perfil Ultra Ligero / Voz).

| Formato | Fusión Óptima (por defecto) | Alta Fidelidad | Ultra Ligero / Voz |
| :--- | :--- | :--- | :--- |
| OGG | `-c:a libvorbis -q:a 4 -ar 44100` | `-c:a libvorbis -q:a 6 -ar 48000` | `-c:a libvorbis -q:a 2 -ac 1 -ar 44100` |
| OPUS | `-c:a libopus -b:a 96k -vbr on -compression_level 10 -ar 48000` | `-c:a libopus -b:a 160k -vbr on -compression_level 10` | `-c:a libopus -b:a 48k -vbr on -ac 1 -compression_level 10` |
| MP3 | `-c:a libmp3lame -q:a 4 -ar 44100` | `-c:a libmp3lame -q:a 1 -ar 48000` | `-c:a libmp3lame -q:a 6 -ac 1 -ar 44100` |
| M4A | `-c:a aac -b:a 128k -ar 44100` | `-c:a aac -b:a 192k -ar 48000` | `-c:a aac -b:a 64k -ac 1 -ar 44100` |
| FLAC | `-c:a flac -compression_level 8 -ar 44100` | `-c:a flac -compression_level 5` | `-c:a flac -compression_level 12 -ac 1 -ar 44100` |
| WAV | `-c:a pcm_s16le -ar 44100` | `-c:a pcm_s24le` | `-c:a pcm_s16le -ac 1 -ar 22050` |

## Requisitos e instalación

Necesitas Node.js 18 o superior.

```bash
git clone https://github.com/TouristicAsp44/FusionGlass-Audio.git
cd FusionGlass-Audio
npm install
npm run dev
```

En Windows PowerShell, si la política de ejecución bloquea `npm.ps1`, sustituye `npm` por `npm.cmd`.

Scripts disponibles:

- `npm run dev`: inicia el servidor de desarrollo en `http://localhost:5173`.
- `npm run typecheck`: ejecuta `tsc --noEmit` sin generar archivos.
- `npm run build`: comprueba tipos con TypeScript y genera la compilación estática en `dist/` con rutas relativas (`base: './'`).
- `npm run preview`: sirve en local el contenido de `dist/` para probar la compilación final.
- `npm run package`: genera `release/fusionglass-audio-v<version>.zip` y `release/SHA256SUMS.txt` con raíz única y normalización LF.
- `npm run release:notes`: extrae de `CHANGELOG.md` las notas de la versión actual.
- `npm run clean`: borra la carpeta `dist/`.

El repositorio incluye configuración en `.vscode/` con tareas para `build`, `dev` y `typecheck`, además de perfiles de depuración para Chrome y Edge en `http://localhost:5173`.

## Guía de uso

1. Elige el formato de salida (`OGG` viene seleccionado por defecto) y el perfil de compresión.
2. Marca o desmarca las casillas de limpieza de metadatos y normalización `LUFS`.
3. Arrastra archivos de audio o video a la zona de carga, o haz clic para seleccionarlos.
4. Pulsa el botón de conversión global para procesar toda la cola, o usa el botón de cada tarjeta para convertir o reintentar un único archivo.
5. Usa la forma de onda y los botones `Original` y `Optimizado` para comparar la calidad en el mismo punto de la pista.
6. Descarga cada archivo por separado o pulsa `Descargar ZIP` cuando haya dos o más pistas listas.

## Teclado y accesibilidad

La forma de onda tiene `role="slider"` y responde a clic, flechas izquierda y derecha (salto de 5 segundos) y barra espaciadora (reproducir o pausar). Los avisos de archivos omitidos, cancelación o errores de carga usan `role="status"`.

Las animaciones de los orbes de fondo y del botón principal se pausan cuando el sistema tiene activa la preferencia `@media (prefers-reduced-motion: reduce)`.

## Notas técnicas y problemas frecuentes

La aplicación usa `@ffmpeg/core@0.12.10` en modo de un solo hilo para funcionar en alojamientos estáticos (GitHub Pages, Netlify, Vercel o Cloudflare Pages) sin configurar cabeceras HTTP `COOP` y `COEP`.

El binario WASM pesa cerca de 31 MB y se descarga la primera vez que abres la página desde `cdn.jsdelivr.net`, con respaldo automático en `unpkg.com`. Antes de ejecutarse, el navegador comprueba el hash SHA-256 de `ffmpeg-core.js` y `ffmpeg-core.wasm` con `crypto.subtle.digest`, y la página incluye una política `Content-Security-Policy` y `referrer=no-referrer` en `index.html`. Al cancelar un lote se aborta cualquier descarga en curso, se revocan los Blob URLs del motor, se termina el worker y se recarga en segundo plano.

La interfaz usa gradientes radiales en el fondo con `translate3d`, `backdrop-filter: blur(14px)` únicamente en los paneles principales (sin blur anidado en las filas de la cola), `React.memo` en `WaveformPlayer` y pausa automática de las animaciones de fondo mientras FFmpeg está convirtiendo.

La lectura de metadatos y forma de onda usa `Web Audio API` en cola con un único `AudioContext` reutilizado, y lee la frecuencia de muestreo nativa directamente de las cabeceras WAV, FLAC, OGG o MP3 antes de decodificar para evitar que `AudioContext` muestre la frecuencia remuestreada del dispositivo. Para archivos mayores de 60 MB o contenedores que el navegador no sabe decodificar (como algunos `.mkv`), se recurre a un elemento multimedia solo para leer la duración; si la pista proviene de video, los picos se calculan sobre el audio ya convertido.

La cola admite hasta 50 archivos y rechaza archivos vacíos (0 B), no compatibles o mayores de 500 MB. Los nombres de salida se sanean frente a rutas relativas (`../`), caracteres de control o bidireccionales Unicode y nombres reservados de Windows. Si dos archivos distintos comparten nombre base (por ejemplo `tema.mp3` y `tema.wav` convertidos a `OGG`), la exportación `.zip` los guarda como `tema_opt.ogg` y `tema_opt (2).ogg` para evitar sobrescrituras.

Para activar GitHub Pages tras hacer push a `main`, abre en el repositorio `Settings`, entra en `Pages` y selecciona `GitHub Actions` como origen. El flujo `.github/workflows/deploy.yml` publica el contenido de `dist/`.

## Estructura del proyecto

```text
FusionGlass-Audio/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.md
│   │   └── feature_request.md
│   └── workflows/
│       ├── ci.yml
│       ├── deploy.yml
│       └── release.yml
├── .vscode/
│   ├── launch.json
│   └── tasks.json
├── docs/
│   └── RELEASING.md
├── scripts/
│   ├── extract-changelog.mjs
│   └── package-release.mjs
├── .gitattributes
├── .gitignore
├── CHANGELOG.md
├── CONTRIBUTING.md
├── LICENSE
├── README.md
├── index.html
├── metadata.json
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── App.tsx
    ├── audioEngine.ts
    ├── audioMetadata.ts
    ├── index.css
    ├── main.tsx
    └── components/
        └── WaveformPlayer.tsx
```

## Cómo contribuir

Consulta [CONTRIBUTING.md](CONTRIBUTING.md) para ver los comandos de verificación y las convenciones de commits y Pull Requests, y [docs/RELEASING.md](docs/RELEASING.md) para el estándar de tags y releases automatizadas. Para reportar un fallo o sugerir un cambio usa las plantillas de issues del repositorio.

## Licencia

Este proyecto se distribuye bajo la licencia MIT (`Copyright (c) 2026 TouristicAsp44`). Consulta [LICENSE](LICENSE) para ver el texto completo.
