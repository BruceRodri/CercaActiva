# Backend de CercaActiva

Backend administrado con Supabase: PostgreSQL, autenticación y políticas RLS. Las migraciones son la fuente versionada del esquema; no se cambia el esquema manualmente en producción.

## Módulos

- `profiles`: identidad y rol (`citizen` o `admin`). Toda alta pública recibe rol ciudadano.
- `requests`: solicitud, brigada, coordenadas, código y estado.
- `request_events`: bitácora automática de creación y cambios de estado.
- RLS: el ciudadano consulta sus casos; el administrador autenticado consulta los casos y actualiza estados.

No se expone la llave secreta/service-role al frontend. Para elevar un perfil a administrador se verifica la cuenta y se modifica el rol desde el dashboard seguro de Supabase; nunca se ofrece esa opción en el registro público.

## Preparación local

1. Instalar Docker Desktop y Supabase CLI.
2. Ejecutar `supabase start` desde `backend/supabase`.
3. Aplicar migraciones con `supabase migration up`.
4. Copiar las credenciales locales públicas (`API URL` y `publishable key`) a `frontend/.env.local` y `backend/api/.env`.
5. Crear usuarios de prueba y asignar manualmente el rol admin a una cuenta de confianza.

Producción controlada significa un proyecto Supabase separado llamado `cercaactiva-staging`, sin datos reales de salud ni emergencias. No usar la base de datos de desarrollo como producción.
