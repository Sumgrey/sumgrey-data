# Sumgrey Data · auth

Servicio de usuarios de Sumgrey Data: inicio de sesión, roles (lector, editor, administrador),
sesiones y emisión de tokens para el resto de servicios.

## Desarrollo

```bash
cd services/auth
npm ci
npm run dev
```

## Imagen Docker

```bash
bash ../../deploy/build-images.sh auth
```
