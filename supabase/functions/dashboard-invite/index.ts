import { createClient } from 'npm:@supabase/supabase-js@2.95.3';

Deno.serve(async (request) => {
  const url = Deno.env.get('SUPABASE_URL')!;
  const project = new URL(url).hostname.split('.')[0];
  const expectedOrigin = `https://dashboard-comercial-${project.slice(0, 8)}.onrender.com`;
  const origin = request.headers.get('Origin');
  const headers = {
    'Access-Control-Allow-Origin': expectedOrigin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
    'Vary': 'Origin',
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST' || (origin && origin !== expectedOrigin)) return reply({ error: 'Solicitud no permitida.' }, 403);
  try {
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    });
    const body = await request.json();
    if (!origin && typeof body.bootstrap === 'string') {
      const { data: email, error } = await admin.rpc('dashboard_consume_invitation', { token_value: body.bootstrap });
      if (error || !email) return reply({ error: 'Invitación inicial inválida.' }, 403);
      const invited = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: expectedOrigin });
      if (invited.error) return reply({ error: invited.error.message }, 502);
      return reply({ sent: true });
    }
    const authorization = request.headers.get('Authorization');
    if (!authorization) return reply({ error: 'Inicia sesión.' }, 401);
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const authenticated = await user.auth.getUser();
    if (authenticated.error || !authenticated.data.user) return reply({ error: 'Sesión inválida.' }, 401);
    const { data: role } = await user.rpc('dashboard_role');
    if (role !== 'admin') return reply({ error: 'Se requiere permiso de administrador.' }, 403);
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: 'Correo inválido.' }, 400);
    const { data: members, error: memberError } = await user.rpc('dashboard_members');
    if (memberError || !members?.some((member: { email: string; active: boolean }) => member.email === email && member.active)) {
      return reply({ error: 'Activa el acceso antes de generar la invitación.' }, 400);
    }
    const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email, options: { redirectTo: expectedOrigin } });
    if (error) return reply({ error: error.message }, 400);
    const link = new URL(expectedOrigin);
    link.searchParams.set('token_hash', data.properties.hashed_token);
    link.searchParams.set('type', 'invite');
    return reply({ link: link.href });
  } catch {
    return reply({ error: 'No se pudo generar la invitación.' }, 500);
  }
});
