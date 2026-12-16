import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://dmwefcngefeonxuukwdl.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_j3AShmEr6aEWjqBv2rruhw_5EE4NnOt';

const FIELDS = 'id,nome,perfil,email,username,ativo,trocar_senha_primeiro_acesso,excluido_em';
const authEmail = (id: string) => `${id}@login.tecnodrill.internal`;

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });

  if (!SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(503).json({ error: 'SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.' });
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const ensureAuth = async (profile: { id: string; senha_hash: string }) => {
    const { data } = await admin.auth.admin.getUserById(profile.id);
    if (data?.user) return;
    const { error } = await admin.auth.admin.createUser({
      id: profile.id,
      email: authEmail(profile.id),
      password_hash: profile.senha_hash,
      email_confirm: true,
      app_metadata: { application: 'tecnodrill' }
    });
    if (error) throw new Error('Não foi possível preparar o acesso seguro.');
  };

  try {
    const input = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});

    if (input.action === 'login') {
      const identifier = String(input.identifier || '').trim();
      const password = String(input.password || '');
      if (!identifier || identifier.length > 200 || !password || password.length > 512) {
        return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
      }
      const escaped = identifier.replace(/[\\%_]/g, '\\$&');
      let { data: profile } = await admin.from('tecnodrill_usuarios').select('*').ilike('username', escaped).maybeSingle();
      if (!profile && identifier.includes('@')) {
        ({ data: profile } = await admin.from('tecnodrill_usuarios').select('*').ilike('email', escaped).maybeSingle());
      }
      if (!profile?.ativo) return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
      if (profile.perfil === 'AUXILIAR') return res.status(403).json({ error: 'O perfil Auxiliar não tem acesso ao app.' });

      await ensureAuth(profile);
      const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      const { data, error } = await client.auth.signInWithPassword({ email: authEmail(profile.id), password });
      if (error || !data.session) return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
      const { data: safe } = await admin.from('tecnodrill_usuarios').select(FIELDS).eq('id', profile.id).single();
      return res.status(200).json({ session: data.session, usuario: safe });
    }

    const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
    const token = String(authHeader).replace(/^Bearer\s+/i, '').trim();
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return res.status(401).json({ error: 'Entre novamente para continuar.' });

    const { data: caller } = await admin.from('tecnodrill_usuarios').select('id,perfil,ativo').eq('id', user.id).single();
    if (!caller?.ativo || !['ADMIN', 'GESTOR', 'GESTOR_OPERACAO'].includes(caller.perfil)) {
      return res.status(403).json({ error: 'Acesso restrito à gestão.' });
    }
    // Gestor Operação (sem acesso a valores) só gerencia perfis sem acesso a valores
    const PERFIS_SEM_VALORES = ['GESTOR_OPERACAO', 'PROJETOS', 'NAVEGADOR', 'OPERADOR', 'AUXILIAR'];
    const callerSemValores = caller.perfil === 'GESTOR_OPERACAO';

    if (!['create', 'update', 'delete'].includes(input.action)) {
      return res.status(400).json({ error: 'Ação inválida.' });
    }

    const payload = input.data || {};
    const id = input.action === 'create' ? crypto.randomUUID() : String(input.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: 'Usuário inválido.' });

    if (id === user.id && (input.action === 'delete' || payload.ativo === false || (payload.perfil && payload.perfil !== caller.perfil))) {
      return res.status(400).json({ error: 'Você não pode remover seu próprio acesso de gestão.' });
    }

    if (callerSemValores && input.action !== 'create') {
      const { data: alvo } = await admin.from('tecnodrill_usuarios').select('perfil').eq('id', id).maybeSingle();
      if (alvo && !PERFIS_SEM_VALORES.includes(alvo.perfil)) {
        return res.status(403).json({ error: 'Seu perfil não pode alterar usuários Gestor ou Admin.' });
      }
    }

    if (input.action === 'delete') {
      // Exclusão sem apagar: some da lista e perde o acesso, mas registros e histórico de obras ficam guardados
      const { error } = await admin.from('tecnodrill_usuarios').update({ ativo: false, excluido_em: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Usuário excluído; registros e histórico preservados.' });
    }

    const changes: Record<string, unknown> = {};
    for (const field of ['nome', 'username', 'email', 'perfil', 'ativo', 'trocar_senha_primeiro_acesso']) {
      if (payload[field] !== undefined) changes[field] = payload[field];
    }
    for (const field of ['nome', 'username', 'email']) {
      if (typeof changes[field] === 'string') changes[field] = String(changes[field]).trim();
    }
    if (changes.email === '') changes.email = null;
    if (changes.perfil && !['ADMIN', 'GESTOR', 'GESTOR_OPERACAO', 'PROJETOS', 'OPERADOR', 'NAVEGADOR', 'AUXILIAR'].includes(String(changes.perfil))) {
      return res.status(400).json({ error: 'Perfil inválido.' });
    }
    if (callerSemValores && changes.perfil && !PERFIS_SEM_VALORES.includes(String(changes.perfil))) {
      return res.status(403).json({ error: 'Seu perfil não pode criar usuários Gestor ou Admin.' });
    }

    const password = payload.senha ? String(payload.senha) : '';
    if (password && password.length < 6) {
      return res.status(400).json({ error: 'A senha deve possuir pelo menos 6 caracteres.' });
    }

    for (const field of ['username', 'email']) {
      if (!changes[field]) continue;
      const escaped = String(changes[field]).replace(/[\\%_]/g, '\\$&');
      const { data: matches, error } = await admin.from('tecnodrill_usuarios').select('id').ilike(field, escaped);
      if (error) throw error;
      if (matches?.some((match: { id: string }) => match.id !== id)) {
        return res.status(409).json({
          error: field === 'username'
            ? 'Este login já está cadastrado. Escolha outro login ou edite o usuário existente.'
            : 'Este e-mail já está cadastrado em outro usuário.'
        });
      }
    }

    if (input.action === 'create' && changes.perfil === 'AUXILIAR') {
      // Auxiliar não acessa o app: só o cadastro, sem login nem senha
      if (!changes.nome) return res.status(400).json({ error: 'Preencha o nome do auxiliar.' });
      const { data, error } = await admin
        .from('tecnodrill_usuarios')
        .insert({ nome: changes.nome, perfil: 'AUXILIAR', ativo: changes.ativo ?? true, id, username: null, email: null, senha_hash: 'SEM_ACESSO', trocar_senha_primeiro_acesso: false })
        .select(FIELDS)
        .single();
      if (error) throw error;
      return res.status(200).json(data);
    }

    if (input.action === 'create') {
      if (!password || !changes.nome || !changes.username || !changes.perfil) {
        return res.status(400).json({ error: 'Preencha nome, usuário, perfil e senha.' });
      }
      const { data: created, error } = await admin.auth.admin.createUser({
        id,
        email: authEmail(id),
        password,
        email_confirm: true,
        app_metadata: { application: 'tecnodrill' }
      });
      if (error || !created.user) throw new Error('Não foi possível criar o acesso.');

      const { data, error: insertError } = await admin
        .from('tecnodrill_usuarios')
        .insert({ ...changes, id, senha_hash: 'AUTH_MANAGED', ativo: changes.ativo ?? true, trocar_senha_primeiro_acesso: true })
        .select(FIELDS)
        .single();
      if (insertError) {
        await admin.auth.admin.deleteUser(id);
        throw insertError;
      }
      return res.status(200).json(data);
    }

    const { data: existing } = await admin.from('tecnodrill_usuarios').select('*').eq('id', id).single();
    if (!existing) return res.status(404).json({ error: 'Usuário não encontrado.' });

    if (password) {
      await ensureAuth(existing);
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (error) throw error;
      changes.trocar_senha_primeiro_acesso = true;
    }
    const { data, error } = await admin.from('tecnodrill_usuarios').update(changes).eq('id', id).select(FIELDS).single();
    if (error) throw error;
    return res.status(200).json(data);
  } catch (error: any) {
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'Login ou e-mail já cadastrado. Confira os usuários existentes.' });
    }
    console.error('[tecnodrill-auth] Erro:', error);
    return res.status(400).json({ error: error?.message || 'Não foi possível concluir a operação.' });
  }
}
