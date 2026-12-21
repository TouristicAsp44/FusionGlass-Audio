# Guía de contribución

Gracias por revisar o proponer cambios en FusionGlass Audio.

## Entorno local

1. Clona el repositorio:
   ```bash
   git clone https://github.com/TouristicAsp44/FusionGlass-Audio.git
   cd FusionGlass-Audio
   ```
2. Instala las dependencias (Node.js 18 o superior; en Windows PowerShell usa `npm.cmd` si `npm.ps1` está bloqueado):
   ```bash
   npm install
   ```
3. Inicia el servidor de desarrollo:
   ```bash
   npm run dev
   ```

## Comprobaciones antes de abrir un Pull Request

Ejecuta el chequeo de tipos y la compilación de producción:

```bash
npm run typecheck
npm run build
```

Ambos comandos deben terminar sin errores. Si tocas los argumentos de FFmpeg en `src/audioEngine.ts`, actualiza también la tabla de perfiles en `README.md`.

## Convenciones

- Usa TypeScript estricto sin añadir `any` innecesarios.
- Mantén todo el procesamiento en el cliente; no añadas llamadas a APIs externas ni subidas de archivos.
- Revisa que la compilación siga usando rutas relativas (`base: './'` en `vite.config.ts`) para que GitHub Pages funcione en `/FusionGlass-Audio/`.
- Escribe los commits en formato convencional (`feat:`, `fix:`, `docs:`, `chore:`).

## Cómo enviar cambios

1. Crea una rama a partir de `main`: `git checkout -b fix/descripcion-corta`.
2. Haz tus cambios y verifica `npm run typecheck` y `npm run build`.
3. Abre un Pull Request explicando qué cambió y en qué navegador lo probaste.

Para publicar una nueva versión o tag sigue el estándar definido en [docs/RELEASING.md](docs/RELEASING.md).
