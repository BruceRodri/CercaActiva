# CercaActiva

Aplicación comunitaria para solicitudes de brigadas en Santo Domingo de los Tsáchilas.

## Arquitectura

Monorepo con frontend y API desplegables por separado. El backend es un monolito modular pequeño; Supabase proporciona PostgreSQL y autenticación administrada. La API valida el token de Supabase y consulta con el token de la persona, por lo que las políticas RLS también se aplican a sus consultas.

```text
Navegador (Vite + Tailwind + Leaflet)
    ├── Supabase Auth: registro e inicio de sesión
    └── API REST (Fastify, JWT verificado por Supabase)
          └── Supabase PostgreSQL (RLS también se aplica a las consultas de la API)
                ├── profiles
                ├── requests
                └── request_events (bitácora automática)
```

### Carpetas

- `frontend/`: interfaz, estilos, mapas, cliente de autenticación y adaptadores API; modo demo y modo staging separados por configuración.
- `backend/api/`: Fastify, rutas por dominio, validación de entrada y verificación de sesión.
- `backend/supabase/migrations/`: esquema SQL, reglas de acceso y bitácora.
- `render.yaml`: dos servicios separados para el entorno de staging.

## Herramientas elegidas

- **Frontend:** Vite, JavaScript modular, Tailwind CSS compilado y Leaflet.
- **API:** Node.js 24 LTS, TypeScript, Fastify y Zod. El frontend y la API tienen builds separados.
- **Base de datos y autenticación:** Supabase Auth + PostgreSQL. Usar **South America (São Paulo)** como región inicial para reducir distancia desde Ecuador; la región no se puede cambiar después sin migrar el proyecto.
- **Alojamiento de staging:** Render Static Site para el frontend y Render Web Service para la API. El Blueprint `render.yaml` declara los dos servicios; los secretos y URLs se completan en el dashboard.
- **Versionado del esquema:** migraciones SQL de Supabase en Git; las políticas RLS aíslan solicitudes ciudadanas y operaciones administrativas.

## Ejecutar localmente

```powershell
npm install
Copy-Item frontend/.env.example frontend/.env.local
Copy-Item backend/api/.env.example backend/api/.env
```

Completa las variables copiadas con las credenciales del **proyecto de staging**. Para usar la API desde local, copia además las variables de `backend/api/.env.example` a `backend/api/.env`. En dos terminales:

```powershell
npm run dev
npm run dev:api
```

El frontend de Vite se sirve en `http://localhost:5173`; la API Fastify en `http://localhost:4000/health`.

Para una base local aislada se puede usar Supabase CLI con Docker: ejecutar `supabase start` y `supabase migration up` desde `backend` (la carpeta que contiene `supabase/config.toml`) y copiar la URL y la llave pública local a los `.env.local`.

## Staging y despliegue

1. Crear un proyecto Supabase separado llamado `cercaactiva-staging`, en São Paulo. No apuntar la prueba a una base que contenga solicitudes reales.
2. Aplicar la migración SQL incluida y probar las políticas de acceso con una cuenta ciudadana y una administrativa distintas. El rol admin se concede manualmente a personal verificado; el registro público siempre crea un ciudadano.
3. Publicar el repositorio en GitHub y conectar el Blueprint `render.yaml` en Render. Render construye y sirve el frontend y API por separado.
4. Configurar `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_API_BASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `FRONTEND_ORIGIN` en Render. La llave publishable puede estar en el frontend porque RLS protege las filas; la secret/service-role nunca debe salir al navegador.
5. Usar el dominio del frontend exacto en CORS; verificar `/health`, registro, permisos, creación, historial y respuesta administrativa antes de invitar a más participantes.

En local, la interfaz queda en `http://localhost:5173`, la API en `http://localhost:4000/health`, Supabase Studio en `http://127.0.0.1:55423` y Mailpit (correo de confirmación de pruebas) en `http://127.0.0.1:55424`. La primera cuenta se registra como ciudadana y el administrador de confianza se promueve manualmente desde Studio; los pasos y el SQL están en `backend/README.md`.

Supabase ofrece ramas/proyectos aislados de preview para probar cambios de esquema. La rama de producción y la de staging deben tener credenciales independientes; no se debe copiar información real de salud o seguridad al entorno de prueba.

## Límite de esta etapa

La interfaz ya puede usar registro/inicio de sesión, API, historial y roles autorizados al configurar `VITE_APP_MODE=staging` y las tres variables de entorno del frontend. Sin esas variables, corre en modo de demostración local y no se conecta a ningún servicio remoto. El Blueprint de Render configura el despliegue separado de web y API, pero aún requiere el repositorio remoto, un proyecto Supabase, sus credenciales y los dominios reales para CORS. Hasta aplicar las migraciones, probar las dos cuentas y confirmar RLS, no invitar usuarios ni registrar datos reales.

Para el piloto, usar datos ficticios y participantes que sepan que es una prueba. No pedir diagnósticos, cédulas, teléfonos ni detalles identificables de emergencias. La autorización por RLS es una barrera técnica, pero no reemplaza el consentimiento, la política de conservación de datos ni la revisión de requisitos legales para información de salud y ubicación.

## Modelo de suscripción

Ciudadanos no pagan por pedir ayuda. La suscripción se ofrece a la organización que coordina las brigadas. Los precios de la interfaz actual son referencias de demostración y no están conectados a cobros. La integración de pagos debe ser una fase posterior, con una pasarela y webhooks, cuando el piloto valide el modelo.
