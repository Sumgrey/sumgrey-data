# Sumgrey Data · backend

Servicios en Python 3.12:

- **control-api**: conexiones, datasets, campos calculados y validación de fórmulas.
- **data-api**: ejecuta las consultas de gráficos y dashboards contra las fuentes de datos.

El código está repartido en paquetes: las aplicaciones en `app/` y las librerías en `lib/`
(núcleo, motor de fórmulas, un paquete por conector). Los conectores son plugins que se registran
con entry points de Python.

## Imágenes Docker

Se construyen con `docker buildx bake`:

```bash
bash ../../deploy/build-images.sh backend   # sumgrey/control-api y sumgrey/data-api
```

## Documentación interna

En [kb/](kb/index.md): cómo está organizado el código, cómo desarrollar un conector nuevo y las
herramientas de desarrollo.
