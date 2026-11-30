# Almacén · Control de material (versión final)

Aplicación web para controlar el material del almacén: los trabajadores registran
sus retiradas y el encargado controla existencias, movimientos, cuentas y el Excel
de inventario. Los datos se guardan en la nube (**Supabase**) y se sincronizan en
tiempo real entre el ordenador y los móviles.

```
Almacen/
├── index.html              → interfaz (login + aplicación)
├── styles.css              → estilos
├── js/
│   ├── config.js           → ⚙️ ÚNICO ARCHIVO A EDITAR (URL y clave de Supabase)
│   └── app.js              → lógica de la aplicación
├── supabase/
│   ├── schema.sql          → base de datos, permisos y registro de movimientos
│   └── functions/
│       └── admin-users/    → alta y baja de cuentas de trabajadores
└── README.md
```

---

## 1. Crear el proyecto en Supabase (5 minutos)

1. Entra en <https://supabase.com> y crea una cuenta gratuita.
2. **New Project** → elige nombre (`almacen`), región (Europa) y guarda la
   **contraseña de base de datos**.
3. Espera a que el proyecto esté listo y abre **SQL Editor → New query**.
4. Pega **todo el contenido de `supabase/schema.sql`** y pulsa **Run**.
   → Se crean las tablas `profiles`, `products` y `movements`, los permisos,
   la función que registra movimientos y el catálogo inicial de material.
5. Abre **Project Settings → API** y copia:
   - **Project URL** → pégala en `js/config.js` (`url`)
   - **anon public** key → pégala en `js/config.js` (`anonKey`)

> El `anonKey` es pública por diseño: la seguridad la dan los permisos (RLS)
> definidos en el esquema. No pegues nunca la clave `service_role` en la web.

## 2. Crear el encargado

Todavía no hay botón de registro en la web a propósito: solo el encargado crea
cuentas. Para crear la **primera cuenta de encargado**:

1. En Supabase ve a **Authentication → Users → Add user**.
2. Rellena **Correo**, **Contraseña** y marca **Auto Confirm User**.
3. En **User Metadata** añade:
   ```json
   { "full_name": "Tu Nombre", "role": "encargado" }
   ```
4. Entra a la web con ese correo y contraseña: verás el panel completo
   (existencias, Excel, notificaciones y la pestaña **Trabajadores**).

Desde ahí ya podrás dar de alta al resto de trabajadores desde la propia web.

## 3. Desplegar la Edge Function (gestión de cuentas)

La pestaña **Trabajadores** usa una función de Supabase para listar, crear y
eliminar usuarios (requiere permisos de administrador que no pueden salir del
navegador).

**Opción A – desde la web (más fácil):**
Supabase → **Edge Functions → New function** → nombre `admin-users` →
pega el contenido de `supabase/functions/admin-users/index.ts` → **Deploy**.

**Opción B – desde la terminal** (requiere [Supabase CLI](https://supabase.com/docs/guides/cli)):
```bash
supabase login
supabase link --project-ref TU-REF-DEL-PROYECTO
supabase functions deploy admin-users
```

> No hace falta configurar secretos: `SUPABASE_URL`, `SUPABASE_ANON_KEY` y
> `SUPABASE_SERVICE_ROLE_KEY` los inyecta Supabase automáticamente.

## 4. Ajustes de autenticación

**Authentication → Providers → Email:**
- **Confirm email**: desactívalo (el encargado crea cuentas ya confirmadas).

## 5. Probar en local

Cualquier servidor estático vale. Por ejemplo con Python:

```bash
cd Almacen
python -m http.server 8080
```

Abre <http://localhost:8080>. Recomendado probar con dos navegadores distintos
(uno de encargado y otro de trabajador) para ver la sincronización en tiempo real.

## 6. Publicar en Vercel o Netlify

La web es 100% estática: no hay build ni dependencias que instalar.

**Netlify (arrastrar y soltar):**
1. Entra en <https://app.netlify.com> → **Add new site → Deploy manually**.
2. Arrastra la carpeta del proyecto → en unos segundos tienes URL pública.
3. **Site settings → Environment variables** no hace falta: la configuración
   está en `js/config.js`.

**Vercel:**
1. Sube el proyecto a GitHub.
2. En <https://vercel.com> → **New Project** → importa el repositorio.
3. Framework: **Other**; no necesita comandos de build → **Deploy**.

**Dominio propio (opcional):** en cualquiera de los dos, pestaña *Domains* →
add your domain. Recuerda añadir el dominio en
**Supabase → Authentication → URL Configuration → Site URL** (para futuros
ajustes de correo) y guardar.

---

## Qué puede hacer cada rol

| | Trabajador | Encargado |
|---|---|---|
| Ver material y preparar retiradas | ✅ | ✅ |
| Ver existencias | solo categoría *Equipos* | ✅ todo |
| Registrar salidas | ✅ | ✅ |
| Registrar entradas | ❌ | ✅ |
| Historial de movimientos | ✅ | ✅ |
| Notificaciones (campana) | ❌ | ✅ |
| Existencias / Excel | ❌ | ✅ |
| Crear o eliminar cuentas | ❌ | ✅ |

## Seguridad y datos

- **Permisos (RLS):** cada tabla tiene políticas en la base de datos; aunque
  alguien abra la consola del navegador, solo puede leer lo que su rol permite.
- **Movimientos:** se registran con una función atómica que comprueba las
  existencias en el servidor (imposible dejar stock en negativo).
- **Excel:** se sigue usando igual que en la beta: el encargada adjunta su
  `.xlsx`, compara existencias y descarga el libro actualizado con las hojas
  *Inventario* y *Movimientos*.
- **Datos de la beta:** los movimientos guardados en `localStorage` de la
  versión anterior no se migran automáticamente. Si quieres conservarlos,
  indícamelo y preparo una migración.

## Funciones pendientes (posibles mejoras)

- Aviso de stock mínimo (columna `min` ya existe en la base de datos).
- Restablecer/olvidar contraseña por correo.
- Informes descargables (CSV/PDF) desde el historial.
