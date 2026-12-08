# Datos de la demo

El libro «Demo Sumgrey Data» es una **tienda online española ficticia**: no hay marcas, tiendas ni
personas reales. Su dashboard enseña todos los tipos de gráfico y las funciones de la aplicación
(fechas, ventanas, LOD, parámetros, jerarquías, cohortes y mapas).

| Fichero | Qué es |
|---|---|
| `demo-data.sql` | Las tablas `orders`, `managers`, `plan_managers` y `geo_polygons` de la base `pg-demo-db` |
| `us-d3-data.sql`, `us-hc-data.sql` | Las entradas del libro: conexión, datasets `Pedidos` y `Cohortes`, unos 90 gráficos y el dashboard |
| `generate_demo_data.py` | Genera `demo-data.sql` |
| `provincias.json` | Límites de las provincias (anillos `[lat, lon]`) |

`deploy/postgres/seed-demo-data.sh` carga todo en el primer arranque si `SG_DEMO_DATA=1`. Después
copia en cada pedido el polígono de su provincia desde `geo_polygons`.

## Los datos

- Unos 13.000 pedidos de diciembre de 2024 a noviembre de 2026, con tendencia al alza, Black
  Friday, Navidad, rebajas, días de la semana y horas.
- Península y Baleares: zonas Norte, Centro, Este y Sur, 48 provincias y unas 200 ciudades reales
  con sus coordenadas. Canarias, Ceuta y Melilla se dejan fuera para que el mapa encuadre bien.
- El mapa dibuja cada provincia con un solo contorno (el renderizador no admite varias partes): de
  Baleares solo sale Mallorca y los enclaves sueltos, como el Rincón de Ademuz, quedan fuera.
- 17 categorías con subcategorías y productos genéricos, precios en euros.
- Estados, plataformas (Android, iOS, web), pagos (tarjeta, Bizum, PayPal, contra reembolso),
  tres servicios de reparto y cinco gestores con su plan mensual.

## Regenerar

Los datos son reproducibles (semilla fija). Sin dependencias externas:

```bash
python3 deploy/postgres/demo-data/generate_demo_data.py    # reescribe demo-data.sql
```

Los ficheros SQL van dentro de la imagen de Postgres y se cargan solo la primera vez que arranca, con
el volumen de datos vacío. Después de cambiarlos hay que recompilar la imagen para que las
instalaciones nuevas los tengan:

```bash
bash deploy/build-images.sh postgres
```

En una instalación que ya existe, la base de la demo se recarga a mano: se borran las cuatro tablas,
se carga `demo-data.sql` y se repite el `UPDATE` de polígonos de `seed-demo-data.sh`.

## Las entradas

`us-d3-data.sql` y `us-hc-data.sql` llevan las mismas entradas, una versión por modo de despliegue
(`HC=0` usa la primera). Los datasets leen las columnas de `demo-data.sql` por su nombre: si el
generador cambia alguna columna, hay que cambiarla también en los dos ficheros.

## Créditos

Límites de las provincias: © Instituto Geográfico Nacional, CC BY 4.0, a través de
[es-atlas](https://github.com/martgnz/es-atlas) (MIT).
