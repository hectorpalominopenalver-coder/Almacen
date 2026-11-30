// ============================================================
//  admin-users · Edge Function de Supabase
//  Gestión de cuentas de trabajadores (solo encargado).
//  GET    → lista de usuarios
//  POST   → crea usuario  { email, password, full_name, role }
//  DELETE → elimina usuario ?id=uuid
// ============================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS"
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" }
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";

    // Cliente con el token del usuario que hace la petición
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) return json({ error: "No autenticado" }, 401);

    const { data: profile } = await userClient
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profile?.role !== "encargado") {
      return json({ error: "Solo el encargado puede gestionar las cuentas" }, 403);
    }

    // Cliente con permisos de administrador
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    if (req.method === "GET") {
      const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
      if (error) return json({ error: error.message }, 400);

      const ids = data.users.map(u => u.id);
      const { data: profiles } = await admin.from("profiles").select("*").in("id", ids);
      const byId = new Map((profiles ?? []).map((p: { id: string }) => [p.id, p] as const));

      const users = data.users
        .map(u => {
          const p = byId.get(u.id) as
            | { full_name?: string; role?: string }
            | undefined;
          return {
            id: u.id,
            email: u.email ?? "",
            full_name: p?.full_name || (u.user_metadata as Record<string, string>)?.full_name || "",
            role: p?.role || (u.user_metadata as Record<string, string>)?.role || "trabajador",
            created_at: u.created_at
          };
        })
        .sort((a, b) => a.full_name.localeCompare(b.full_name, "es"));

      return json(users);
    }

    if (req.method === "POST") {
      const { email, password, full_name, role } = await req.json();

      if (!email || !String(email).includes("@")) return json({ error: "Correo no válido" }, 400);
      if (!password || String(password).length < 6) return json({ error: "La contraseña debe tener al menos 6 caracteres" }, 400);
      if (!full_name || !String(full_name).trim()) return json({ error: "Falta el nombre completo" }, 400);
      const safeRole = role === "encargado" ? "encargado" : "trabajador";

      const { data, error } = await admin.auth.admin.createUser({
        email: String(email).trim().toLowerCase(),
        password: String(password),
        email_confirm: true, // el encargado lo da de alta: no hace falta confirmar el correo
        user_metadata: { full_name: String(full_name).trim(), role: safeRole }
      });
      if (error) {
        const msg = error.message.includes("already")
          ? "Ya existe una cuenta con ese correo."
          : error.message;
        return json({ error: msg }, 400);
      }
      return json({ id: data.user.id, ok: true });
    }

    if (req.method === "DELETE") {
      const id = new URL(req.url).searchParams.get("id");
      if (!id) return json({ error: "Falta el identificador del usuario" }, 400);
      if (id === user.id) return json({ error: "No puedes eliminar tu propia cuenta" }, 400);

      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: "Método no permitido" }, 405);
  } catch (e) {
    return json({ error: (e as Error)?.message ?? "Error interno" }, 500);
  }
});
