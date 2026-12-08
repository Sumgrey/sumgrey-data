# Hoja de ruta

Sumgrey Data avanza por versiones. Cada una se puede instalar y usar por sí sola.

| Versión | Contenido | Estado |
|---|---|---|
| **v0.1** | Base rebrandeada, interfaz en español e inglés, tema y logo de Sumgrey, despliegue con Docker y claves generadas en cada instalación | Hecha |
| v0.2 | Equipo, lo esencial para una instalación propia: usuarios y roles lector, editor y administrador | Hecha |
| v0.3 | Mapas libres sin claves, mapa base de España y el mundo, nuevas visualizaciones | Hecha |
| v0.4 | Datos: subida de CSV/Excel y datos abiertos de España y la UE | Hecha |
| v0.5 | Asistente de IA: el chat como base para consultar datos, crear gráficos y dashboards; proveedor (OpenAI, Claude o Gemini) elegido en Ajustes | Hecha |
| v0.6 | Interfaz: Grey como puerta de entrada, historial de chats y adjuntos, menú lateral con secciones, favoritos, informes y estilo más redondeado | Hecha |
| v0.7 | Conexiones a archivos y hojas de cálculo (CSV/Excel, Google Sheets, OneDrive/SharePoint, URL) con actualización programada; Ajustes en una sola página | Hecha |

La versión autoalojada llega hasta la v0.7. Compartir y embeber dashboards, envíos programados,
alertas, SSO y permisos por objeto se dejan para una futura versión en la nube (SaaS).

## v0.1: base

- [x] Código importado en un repositorio propio, con licencia AGPL-3.0 y las atribuciones en `NOTICE`.
- [x] Interfaz en español (por defecto) e inglés; ruso eliminado.
- [x] Tema claro y oscuro con la paleta de Sumgrey; tipografía Inter servida en local, sin Google Fonts.
- [x] Logo, favicon y pantallas de acceso de Sumgrey Data.
- [x] `deploy/init.sh`: claves RSA, tokens y contraseña de admin aleatorios; registro abierto desactivado.
- [x] Docker Compose con imágenes `sumgrey/*` construidas en local.
- [x] Datos de demo en español.
- [x] Comprobaciones: `scripts/check-i18n.py` y `scripts/check-branding.py`.
- [x] Desactivar los plugins de mapas y de gráficos con licencia comercial: ya no se pueden activar
  por variables de entorno y no se carga nada desde CDN externos. (El plugin de mapas antiguo se
  borró en la v0.3.)
- [x] Ocultar los conectores ligados a servicios rusos (lista en
  `services/backend/app/app_configs/api.yaml`). (Borrar su código: pendiente.)
- [x] Traducir al español los mensajes del backend y la referencia de funciones de fórmulas.
- [x] Traducir al español los textos internos de los componentes de interfaz (selector de fechas,
  tablas, paginación).
- [x] Ejes de los gráficos con formato español ("mil", "M", coma decimal), mediante un parche de la
  librería de gráficos (`apps/web/patches`).
- [x] Textos del libro de demo en español (gráficos, pestañas, textos y selectores).
- [x] Nombres de campos y valores de los datos de demo en español (en la v0.7.1, con la demo nueva).
- [x] Errores de validación de fórmulas en español (la interfaz traduce los mensajes del backend).
- [x] Imágenes del backend compiladas desde el código (caché de pip y reintentos para conexiones
  lentas a PyPI).

## v0.2: equipo

Lo que necesita un equipo pequeño en su propia instalación, ya incluido:

- [x] El administrador crea usuarios, cambia su rol y su contraseña (Ajustes del servicio →
  Usuarios).
- [x] Roles: lector (solo consulta), editor (crea y edita) y administrador (además gestiona
  usuarios y ajustes).
- [x] Sin registro abierto: solo el administrador da de alta cuentas.

## v0.3: mapas y visualizaciones

- [x] Mapas con MapLibre GL JS para las visualizaciones de mapa del asistente de gráficos (puntos,
  clústeres, polígonos, mapa de calor, polilíneas y capas), sin claves ni servicios externos:
  leyenda, tooltips, selección de capas y filtrado al hacer clic.
- [x] Mapa base incluido y sin conexión (países, comunidades autónomas y provincias); estilo de
  teselas opcional con `SG_MAP_STYLE_URL`. Los mapas se desactivan con `SG_MAPS_ENABLED=false`.
- [x] Embudo.
- [x] Cascada, diagrama de Sankey, gráfico de radar y mapa de calor de tabla.
- [x] Festivos nacionales de España (y fines de semana) en los gráficos con fechas: se activan en
  los ajustes del eje X.
- [x] Fechas en formato español (`DD/MM/AAAA`) en tablas, ejes y exportaciones.
- [x] Datos de demo con geometrías: los mapas de la demo ya dibujan sus polígonos y puntos.

## v0.4: datos

- [x] Subida de CSV y Excel (hasta 200.000 filas y 50 MB) a una base de datos de la propia
  instalación, con conexión y dataset creados solos. Detecta separador, codificación (UTF-8 o
  Windows-1252), coma decimal, fechas `DD/MM/AAAA` y códigos con ceros a la izquierda.
- [x] Datos abiertos de España y la UE: INE (población, IPC, paro, actividad, o cualquier tabla por
  su número), Eurostat (paro, PIB per cápita, inflación, población, o cualquier dataset por su
  código) y tipos de cambio del BCE. Los territorios llevan coordenadas, listos para mapas.

## v0.5: asistente de IA

- [x] Ajustes del servicio → IA (solo administradores): proveedor OpenAI, Claude o Gemini, modelo,
  clave (cifrada) y URL base para servidores compatibles con OpenAI (Ollama, vLLM...). Botón para
  probar la conexión. Las variables `SG_AI_*` fijan el proveedor y bloquean la página.
- [x] Chat lateral, disponible en toda la aplicación y consciente de la página abierta: responde con
  resultados reales de las consultas, dibuja gráficos rápidos dentro del chat y dice qué ha
  consultado.
- [x] El chat primero: nada se guarda hasta que el usuario lo pide o lo confirma. Desde el chat se
  guarda un gráfico en un libro de trabajo, y el asistente crea libros, gráficos, dashboards
  completos (KPIs, evolución, desgloses, mapas) e importa datos abiertos.
- [x] Herramientas del asistente con el formato de herramientas de MCP; siempre con los permisos del
  usuario (un lector consulta, pero no puede guardar).
- [ ] Servidor MCP externo para usar Sumgrey Data desde otros agentes: necesita tokens de API
  personales (hoy la sesión solo se abre con la cookie del navegador). Se deja para más adelante.

## v0.6: interfaz

- [x] Estilo más redondeado con Gravity UI: radios mayores en todos los componentes y la página
  como una hoja sobre el menú lateral.
- [x] Menú lateral con secciones: libros de trabajo, conexiones, datasets, gráficos, dashboards e
  informes. Cada una abre un cajón con buscador, orden, "Todos / Míos" y Crear, y tiene su página
  completa.
- [x] Favoritos (estrella en la cabecera, el libro, los cajones y Recientes) y página `/favorites`.
- [x] Grey, el asistente:
  - nombre propio y página de inicio con su caja de preguntas y Recientes;
  - panel acoplado y redimensionable que reajusta la página;
  - historial de chats guardado en el servidor, con buscador;
  - "+" para adjuntar dashboards, gráficos, datasets, conexiones o informes como contexto.
- [x] Informes:
  - páginas A4, A3 o 16:9 que se pueden mezclar;
  - gráficos, títulos, textos, imágenes e insights de Grey colocados libremente sobre una rejilla, con capas;
  - modo presentación y exportación a PDF desde el navegador;
  - Grey crea informes desde el chat.

## v0.7: archivos, hojas de cálculo y Ajustes

- [x] Conexiones → Crear: base de datos, archivo CSV o Excel, Google Sheets, Excel en OneDrive o
  SharePoint y archivo por URL. También desde el libro de trabajo y en la página de nueva conexión.
- [x] Los datos se copian a la base de datos propia (una tabla por hoja) y la conexión puede crear un
  dataset por hoja. Varias hojas por conexión; se pueden añadir y quitar.
- [x] Actualización a mano, cada hora o cada día hacia las 6:00, en segundo plano. Cada
  actualización cambia la tabla entera de una vez; si falla, se conservan los datos anteriores.
  Las columnas conservan nombre y tipo para que los datasets no se rompan.
- [x] Google Sheets públicas sin configurar nada; privadas con una cuenta de servicio que el
  administrador guarda cifrada en Ajustes → Integraciones.
- [x] Descargas protegidas: no se leen direcciones de la red interna ni de la nube
  (`SG_URL_ALLOW_PRIVATE` para la intranet), con límite de tamaño, tiempo y redirecciones.
- [x] Página propia de la conexión: estado, programación, hojas, datasets y avisos. Iconos propios.
- [x] Ajustes en una sola página con menú: Tu cuenta (perfil, apariencia, idioma) y Servicio
  (usuarios, paletas, IA, integraciones).
- [ ] Excel privado de Microsoft 365 e inicio de sesión con Google (OAuth): versión en la nube.

## v0.7.1: Grey con tus datos y mapas por zonas

- [x] Grey trabaja con lo adjunto y con la página abierta: entiende conexiones y libros, lista las
  tablas de una conexión y crea sus datasets (con títulos legibles y agregaciones), y cambia tipos
  de campo (coordenadas a geopunto, límites a geopolígono).
- [x] Títulos legibles y decimales justos en los indicadores. Nunca cambia tus datos por datos
  abiertos sin que lo pidas.
- [x] Mapas con nombres: etiquetas en zonas y puntos que no se pisan (las que chocan se ocultan).
- [x] Puntos de tamaño contenido al acercar, para que una ciudad no se vuelva una mancha.
- [x] Mapas de zonas con límites reales y varias capas de datasets distintos (zonas debajo, puntos
  encima), también desde Grey.
- [x] Mapa base con calles opcional (`SG_MAP_STYLE_URL`, `SG_MAP_STYLE_URL_DARK`), por ejemplo
  OpenFreeMap. La atribución se pliega en el botón (i) a los 5 segundos o al mover el mapa.
- [x] Demo nueva: una tienda online española ficticia. Unos 13.000 pedidos de diciembre de 2024 a
  noviembre de 2026 en la península y Baleares:
  - zonas Norte, Centro, Este y Sur; 48 provincias con sus límites; unas 200 ciudades reales;
  - categorías, productos, estados, plataformas y pagos (Bizum, PayPal...) en español, en euros;
  - campos, fórmulas, parámetros (calculadora EUR/USD/GBP), filtros y textos del dashboard en
    español; campos «Ciudad» y «Ubicación del cliente» para los mapas de puntos;
  - pestaña «Mapas» en el dashboard con los ocho mapas de la demo (polígonos, puntos, clústeres,
    calor y varias capas);
  - las pruebas internas que había en el libro de la demo pasan a un libro «Pruebas».
  - Datos reproducibles con `deploy/postgres/demo-data/generate_demo_data.py` (ver
    `deploy/postgres/demo-data/README.md`).
- [x] Restos del proyecto original fuera de la interfaz:
  - las imágenes del backend ya no descargan ni dan por fiable el certificado raíz de la nube del
    proyecto original;
  - las peticiones a bases de datos, APIs y fuentes de los gráficos se identifican como
    `SumgreyData/0.7` en lugar de con el nombre del proyecto original;
  - dos textos en inglés con letras cirílicas parecidas a las latinas («Axis», «New QL chart»);
  - nombre, descripción y autor de los paquetes de Node y Python, y contacto de las traducciones,
    pasan a Sumgrey. Las cabeceras de copyright del proyecto original se mantienen (Apache 2.0).

## Más adelante

- Renombrar los identificadores internos heredados del proyecto original (paquetes, módulos,
  nombres de bases de datos), con migraciones de datos. Incluye los nombres de los roles de
  usuario, el ajuste del mapa antiguo en la configuración de la página y quitar del backend los
  conectores ocultos del proyecto original (Metrica, CHYT, YDB).
- Editor de gráficos con código. Selectores (filtros) dentro de los informes.
