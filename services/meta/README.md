# Sumgrey Data · meta

Almacén de objetos de Sumgrey Data sobre PostgreSQL: guarda gráficos, dashboards, datasets,
conexiones, colecciones y libros de trabajo, con sus versiones.

## Desarrollo

```bash
cd services/meta
pnpm install
pnpm run dev
```

Necesita una base de datos PostgreSQL; la del compose sirve (`deploy/compose`).

## Imagen Docker

```bash
bash ../../deploy/build-images.sh meta
```
