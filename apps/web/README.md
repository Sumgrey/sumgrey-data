# Sumgrey Data · web

Interfaz web y gateway de Sumgrey Data: React + TypeScript en el navegador y un servidor Node que
sirve la aplicación y reenvía las peticiones a los servicios (`services/*`).

## Desarrollo

Necesitas Node.js 22 y pnpm 10. Levanta primero el resto de servicios con Docker
(ver el [README principal](../../README.md)) y después:

```bash
cd apps/web
pnpm install --frozen-lockfile
pnpm run dev
```

La aplicación queda en <http://localhost:8080>. Si usas el compose, para antes el servicio `web`
para liberar el puerto: `docker compose -f deploy/compose/docker-compose.yml stop web`.

## Estructura

```
src/ui/              aplicación React (unidades: wizard, dash, datasets, connections, ql…)
src/server/          gateway Node: configuración, rutas, motor de gráficos
src/shared/          tipos y constantes comunes a navegador y servidor
src/i18n-keysets/    textos de la interfaz en inglés (en.json) y español (es.json)
dist/public/         ficheros estáticos (favicon)
patches/             parches de dependencias que aplica pnpm al instalar
```

## Parches de dependencias

`patches/` contiene cambios a paquetes de terceros, declarados en `pnpm.patchedDependencies` de
`package.json`. pnpm los aplica en cada `pnpm install`.

- `@gravity-ui__charts@1.42.0.patch`: los ejes de los gráficos formatean los números en el idioma
  de la página (`<html lang>`), con "mil", "M" y "mil M" en español. El paquete original solo trae
  inglés y ruso y usaba el formato ruso por defecto.

Si actualizas un paquete parcheado, rehaz el parche para la versión nueva (`pnpm patch <paquete>`)
o quítalo si ya no hace falta.

## Comprobaciones

```bash
pnpm run typecheck
pnpm run lint
pnpm test
python ../../scripts/check-i18n.py
```

## Imagen Docker

```bash
bash ../../deploy/build-images.sh web    # sumgrey/web:0.1.0
```
