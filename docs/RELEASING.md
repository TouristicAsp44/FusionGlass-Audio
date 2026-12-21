# Estándar de versiones y releases

Este repositorio sigue un flujo reproducible para tags y releases basado en Semantic Versioning (`vX.Y.Z`) y `CHANGELOG.md` como única fuente de verdad, en línea con el estándar usado en `Arma3-SQF-skill`.

## Convención de tags

- Los tags de publicación usan formato `vMAJOR.MINOR.PATCH` (o `vX.Y.Z-rc.N` para pre-releases).
- Siempre son tags anotados (`git tag -a`), nunca ligeros.
- El asunto del tag (`-m "..."`) se usa directamente como título de la Release en GitHub.
- La versión de `package.json`, `package-lock.json`, `CHANGELOG.md` y el tag deben coincidir exactamente.

## Fuente de notas de release

`CHANGELOG.md` sigue Keep a Changelog con secciones `## [X.Y.Z] - YYYY-MM-DD` y enlaces de comparación al final del archivo (`[X.Y.Z]: https://github.com/TouristicAsp44/FusionGlass-Audio/compare/...`).

El script `scripts/extract-changelog.mjs` extrae el cuerpo exacto de la sección solicitada para publicarlo en GitHub Releases sin duplicar textos manuales.

## Artefactos distribuibles

`npm run package` ejecuta `scripts/package-release.mjs` y genera dos archivos dentro de `release/` (ignorada por Git):

- `fusionglass-audio-vX.Y.Z.zip`: paquete con raíz única `fusionglass-audio/`, `LICENSE`, `README.md`, `CHANGELOG.md` y el contenido de `dist/`. Normaliza archivos de texto a LF, valida rutas relativas (`./assets/`) y rechaza archivos prohibidos (`node_modules`, `.git`, `.github`, `.env`, archivos de sistema).
- `SHA256SUMS.txt`: suma de verificación SHA-256 del `.zip`.

## Automatización en GitHub Actions

Al subir un tag `v*.*.*`, el flujo `.github/workflows/release.yml`:

1. Verifica que `package.json` coincida con el tag.
2. Ejecuta `npm run typecheck`, `npm run build` y `npm run package`.
3. Extrae las notas de `CHANGELOG.md`.
4. Crea o actualiza la Release en GitHub y adjunta `fusionglass-audio-vX.Y.Z.zip` y `SHA256SUMS.txt`. Si el tag contiene guion (por ejemplo `v1.3.0-rc.1`), la marca como pre-release.

También puede lanzarse manualmente desde la pestaña `Actions` indicando el nombre del tag.

## Pasos para publicar una versión nueva

1. Actualiza la versión y las notas en `CHANGELOG.md` (más el enlace de comparación al final).
2. Actualiza el badge de versión en `README.md` y la versión de ejemplo en `.github/ISSUE_TEMPLATE/bug_report.md`.
3. Ejecuta `npm version X.Y.Z --no-git-tag-version`.
4. Verifica en local:
   ```bash
   npm run typecheck
   npm run build
   npm run package
   node scripts/extract-changelog.mjs X.Y.Z
   ```
5. Haz commit en `main`, crea el tag anotado y súbelos:
   ```bash
   git add -A
   git commit -m "chore: release vX.Y.Z"
   git tag -a vX.Y.Z -m "vX.Y.Z: resumen corto de la versión"
   git push origin main
   git push origin vX.Y.Z
   ```
