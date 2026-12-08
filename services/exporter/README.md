# Sumgrey Data · exporter

Ejecuta tareas largas con flujos de [Temporal](https://temporal.io/), como exportar e importar
libros de trabajo.

## Desarrollo

```bash
cd services/exporter
npm ci
npm run dev
```

Las variables de entorno de desarrollo van en `.env.development`. Necesita PostgreSQL y Temporal
(los del compose sirven).

## Imagen Docker

```bash
bash ../../deploy/build-images.sh exporter
```
