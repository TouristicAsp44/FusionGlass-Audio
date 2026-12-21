# FusionGlass Audio

FusionGlass Audio es una aplicación web para convertir y comprimir archivos de audio directamente en el navegador mediante FFmpeg.wasm. También extrae la pista de audio de videos MP4, MOV, MKV, AVI y WEBM. Todo el procesamiento ocurre en el dispositivo del usuario y los archivos no se suben a ningún servidor.

## Qué hace

- Convierte archivos de audio a OGG (Vorbis), OPUS, MP3, M4A (AAC), FLAC y WAV.
- Extrae el audio de archivos de video compatibles y descarta cualquier pista de imagen o portada incrustada mediante `-vn`.
- Permite elegir entre tres perfiles de compresión (Fusión Óptima, Alta Fidelidad y Ultra Ligero / Voz).
- Incluye opciones para limpiar metadatos (`-map_metadata -1`) y normalizar volumen con EBU R128 (`loudnorm` a `-14 LUFS` en música o `-16 LUFS` en el perfil Ultra Ligero / Voz).
- Muestra duración, frecuencia de muestreo, canales y una forma de onda interactiva de 64 barras en SVG que acepta clic y flechas de teclado.
- Ofrece comparación A/B entre el archivo original y el convertido manteniendo el mismo segundo de reproducción.
- Permite convertir o reintentar un archivo suelto, cancelar un lote en curso y descargar los resultados por separado o agrupados en un archivo `.zip`.
- Avisa con notificaciones breves cuando se omiten archivos incompatibles, cuando se cancela un lote o cuando falla la descarga del motor WASM.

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
- `npm run build`: comprueba tipos con TypeScript y genera la compilación estática en `dist/`.
- `npm run preview`: sirve en local el contenido de `dist/` para probar la compilación final.

## Notas técnicas

La aplicación usa `@ffmpeg/core@0.12.10` en modo de un solo hilo para funcionar en alojamientos estáticos (GitHub Pages, Netlify, Vercel o Cloudflare Pages) sin configurar cabeceras HTTP `COOP` y `COEP`.

El binario WASM pesa cerca de 31 MB y se descarga la primera vez que abres la página desde `cdn.jsdelivr.net`. Si esa ruta falla, la app reintenta automáticamente desde `unpkg.com`. Las conversiones posteriores reutilizan el motor ya cargado en memoria hasta que se cierre la pestaña o se cancele un lote (al cancelar se termina el worker y se vuelve a cargar).

La lectura de metadatos y forma de onda usa `Web Audio API` en cola con un único `AudioContext` reutilizado. Para archivos mayores de 60 MB o contenedores que el navegador no sabe decodificar (como algunos `.mkv`), se recurre a un elemento multimedia solo para obtener la duración; si la pista proviene de video, los picos se calculan sobre el audio ya convertido.

El proyecto usa React 19, TypeScript, Vite 6, Tailwind CSS v4 y JSZip. Las animaciones de fondo y del botón se pausan cuando el sistema tiene activa la preferencia `prefers-reduced-motion`.

## Estructura del proyecto

```text
fusionglass-audio/
├── .github/workflows/ci.yml
├── index.html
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

## Licencia

Este proyecto se distribuye bajo la licencia [MIT](LICENSE).
