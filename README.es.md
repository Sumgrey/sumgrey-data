# Sumgrey Data

[English](README.md) · **Español**

[![Licencia: AGPL v3](https://img.shields.io/badge/licencia-AGPL--3.0-blue.svg)](LICENSE)

**Business intelligence open source y autoalojable, en español e inglés.**
Conecta tus bases de datos, crea datasets, gráficos y dashboards, y compártelos con tu equipo.
Todo corre en tu propia infraestructura con Docker.

> Estado: **v0.7**. Interfaz en español e inglés, equipo con roles, mapas libres, datos abiertos de
> España y la UE, Grey (el asistente de IA), favoritos, informes y conexiones a archivos, Google
> Sheets y Excel en OneDrive que se actualizan solas. Ver la [hoja de ruta](docs/roadmap.md).

## Qué incluye

- Interfaz completa en **español** (por defecto) e **inglés**.
- Conexiones a PostgreSQL, MySQL, ClickHouse, SQL Server, Oracle, Greenplum, Trino, Prometheus y
  StarRocks (la lista se edita en `services/backend/app/app_configs/api.yaml`).
- **Conexiones a archivos y hojas de cálculo:** CSV o Excel subido, **Google Sheets** (públicas, o
  privadas con una cuenta de servicio), **Excel en OneDrive o SharePoint** y archivos por URL. Los
  datos se copian y se actualizan a mano, cada hora o cada día.
- **Datos abiertos** del INE, Eurostat y el BCE, convertidos en datasets listos para usar.
- Datasets con campos calculados (lenguaje de fórmulas), gráficos (líneas, áreas, columnas, barras,
  circular, anillo, dispersión, treemap, embudo, cascada, Sankey, radar, tablas, indicador,
  combinado), gráficos SQL y dashboards con selectores, pestañas y filtrado.
- **Mapas** con MapLibre (puntos, clústeres, polígonos, mapa de calor) con un mapa base de España y
  el mundo incluido: sin claves ni servicios externos. Festivos de España en los ejes de fecha.
- **Grey, el asistente de IA** (OpenAI, Claude o Gemini, a elegir en Ajustes → IA):
  responde con datos reales de tus datasets, dibuja gráficos en el chat y, cuando se lo pides, guarda
  gráficos, importa datos abiertos y crea dashboards e informes.
- **Informes** de varias páginas (A4, A3 o 16:9) con gráficos, títulos, textos, imágenes e
  insights de Grey; modo presentación y exportación a PDF.
- Menú lateral con secciones (libros de trabajo, conexiones, datasets, gráficos, dashboards,
  informes), **favoritos** y recientes.
- Usuarios con login propio y roles (lector, editor, administrador); colecciones y libros de trabajo.
- Exportar e importar libros de trabajo.
- Libro de demo: una tienda online española ficticia (pedidos por provincias y ciudades, en euros)
  con un dashboard que enseña todos los tipos de gráfico, mapas, fórmulas, parámetros y cohortes.
  Ver [deploy/postgres/demo-data/README.md](deploy/postgres/demo-data/README.md).
- Sin claves por defecto: cada instalación genera las suyas.

## Requisitos

- Docker (Docker Desktop en Windows/macOS) con al menos **4 GB de RAM** asignados (8 GB para
  construir las imágenes).
- `git`, `bash` y `openssl`: vienen con Git Bash (Windows), WSL, macOS y Linux.

## Puesta en marcha

En Git Bash / WSL / terminal:

```bash
git clone https://github.com/sumgrey/sumgrey-data.git
cd sumgrey-data
bash deploy/init.sh              # genera deploy/compose/.env con claves aleatorias y la contraseña de admin
bash deploy/build-images.sh      # construye las imágenes en local
docker compose -f deploy/compose/docker-compose.yml up -d
```

La primera construcción tarda bastante (la imagen web, entre 15 y 30 minutos; el backend depende de
la velocidad de descarga de los paquetes de Python). Las siguientes reutilizan la caché.

Abre <http://localhost:8080> y entra con el usuario `admin` y la contraseña que mostró `init.sh`
(también está en `deploy/compose/.env`, variable `AUTH_ADMIN_PASSWORD`).

Si el puerto 8080 ya está ocupado en tu máquina, cambia `SG_PORT` en `deploy/compose/.env` y vuelve a
lanzar `docker compose ... up -d`.

La primera vez la base de datos tarda un minuto en prepararse. Para ver el estado:

```bash
docker compose -f deploy/compose/docker-compose.yml ps
docker compose -f deploy/compose/docker-compose.yml logs -f web
```

Parar y borrar todo (incluidos los datos):

```bash
docker compose -f deploy/compose/docker-compose.yml down -v
```

## Configuración

Se edita en `deploy/compose/.env` (y se aplica con `docker compose ... up -d`):

| Variable | Por defecto | Para qué sirve |
|---|---|---|
| `SG_PORT` | `8080` | Puerto en tu máquina |
| `SG_DEFAULT_LANG` | `es` | Idioma por defecto (`es` o `en`); cada usuario puede cambiarlo |
| `SG_DEMO_DATA` | `1` | Cargar el libro de demo en el primer arranque |
| `SG_SIGNUP_DISABLED` | `true` | Si es `false`, cualquiera con acceso a la página puede registrarse |
| `SG_PUBLIC_URL` | vacío | Dirección pública de la instalación |
| `SG_SOURCE_CODE_URL` | este repositorio | Enlace al código fuente en el menú (obligación de la AGPL si ofreces el servicio a terceros: si cambias el código, apunta a tu versión) |
| `SG_DOCS_URL` | vacío | Enlace a tu documentación |
| `SG_MAPS_ENABLED` | `true` | Mapas en los gráficos |
| `SG_MAP_STYLE_URL` | vacío | Estilo MapLibre propio para el mapa base (si no, el mapa incluido, sin calles). Por ejemplo `https://tiles.openfreemap.org/styles/positron` (OpenFreeMap, datos de OpenStreetMap) |
| `SG_MAP_STYLE_URL_DARK` | vacío | Estilo para el tema oscuro, por ejemplo `https://tiles.openfreemap.org/styles/dark` (si no, `SG_MAP_STYLE_URL`) |
| `SG_AI_PROVIDER` | vacío | Fija el proveedor del asistente (`openai`, `anthropic` o `gemini`) y bloquea Ajustes → IA |
| `SG_AI_MODEL` | vacío | Modelo (si no, el predeterminado del proveedor) |
| `SG_AI_API_KEY` | vacío | Clave del proveedor |
| `SG_AI_BASE_URL` | vacío | Servidor compatible con OpenAI (Ollama, vLLM, Mistral, OpenRouter...) |
| `SG_SOURCES_SYNC` | `true` | Actualización programada de las conexiones a hojas de cálculo y archivos por URL |
| `SG_TIMEZONE` | `Europe/Madrid` | Zona horaria de la actualización «cada día, hacia las 6:00» |
| `SG_URL_ALLOW_PRIVATE` | `false` | Si es `true`, se pueden conectar archivos de la red interna (intranet) por URL |

Lo normal es dejar vacías las variables `SG_AI_*` y que un administrador configure la IA en
**Ajustes → IA**: la clave se guarda cifrada con `SG_SECRETS_KEY` (generada por
`init.sh`). Sin configurar, el asistente no aparece para los usuarios.

## Estructura del repositorio

```
apps/web/            interfaz web + gateway (React, TypeScript, Node)
services/backend/    control-api y data-api: conexiones, datasets, consultas, fórmulas (Python)
services/meta/       almacén de objetos: gráficos, dashboards, libros de trabajo (Node, PostgreSQL)
services/auth/       usuarios, roles y sesiones (Node)
services/exporter/   exportar/importar libros de trabajo (Node, Temporal)
deploy/              docker compose, scripts de inicio y build, imágenes de PostgreSQL y Temporal
design/              logo y recursos de marca (generados por scripts/brand/build_brand.py)
docs/                hoja de ruta y glosario de traducción
scripts/             comprobaciones (traducciones, marca) y generadores
```

## Comprobaciones

```bash
python scripts/check-i18n.py       # todas las claves de la interfaz existen en inglés y español
python scripts/check-branding.py   # no quedan menciones a la marca original fuera de lo permitido
```

## Participar

Las propuestas y correcciones son bienvenidas: lee [CONTRIBUTING.md](CONTRIBUTING.md). Para
vulnerabilidades, sigue [SECURITY.md](SECURITY.md). El proyecto sigue un
[código de conducta](CODE_OF_CONDUCT.md).

## Licencia

Sumgrey Data se distribuye bajo la **GNU Affero General Public License v3** ([LICENSE](LICENSE)).
Incluye código derivado de un proyecto publicado bajo Apache-2.0; las atribuciones están en
[NOTICE](NOTICE) y [LICENSES/](LICENSES).
