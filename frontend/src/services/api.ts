import { isPerfilGestao } from '../utils/perfis';
import { dataBR, hojeBR } from '../utils/dataLocal';
import { supabase, SUPABASE_URL, PUBLIC_KEY } from './supabaseClient';
import { semConexao, ehErroDeRede, testarConexao } from './conexao';
import { withPrivatePhotos } from './privatePhotos';
import { OfflineDatabase } from './offlineDatabase';
import { encontrarItemTabela } from '../utils/diametroFaixas';
import { isRegistroVistoria } from '../utils/vistoria';
import { Usuario, Servico, Furo, Barra, DashboardGestorMetrics, ResumoFinanceiroServico, PerfilUsuario, TipoServico, TipoRegistroBarra, TerceiroLancamento, TabelaDiametroItem } from '../types';

export interface ServicoMetaTag {
  tipo_servico?: TipoServico;
  /** OBRA (padrão) ou VISTORIA */
  categoria?: 'OBRA' | 'VISTORIA';
  min_fotos_registro?: number;
  os_obrigatoria?: boolean;
  logo_cliente?: string;
  logo_escala?: number;
  custo_metro?: number;
  custo_equipe_diario?: number;
  custo_combustivel_diario?: number;
  custo_equipamento_diario?: number;
  custo_outros_diario?: number;
  navegadores?: Array<{ id: string; nome: string }>;
  operadores?: Array<{ id: string; nome: string }>;
  /** Usuários do perfil Projetos com acesso (somente visualização) */
  projetos?: Array<{ id: string; nome: string }>;
  /** Auxiliares alocados (não acessam o app) */
  auxiliares?: Array<{ id: string; nome: string }>;
  tabela_diametros?: TabelaDiametroItem[];
  /** Nome do gestor responsável (vistoria) */
  gestor_nome?: string;
}

/**
 * Calcula o valor por metro (R$/m) aplicável a uma barra/lance com base no modelo
 * financeiro do serviço e no diâmetro registrado.
 */
export function calcularValorMetroBarra(
  servico?: Partial<Servico> | null,
  diametroBarra?: string | null
): number {
  if (!servico) return 0;

  // 1. Cenário: VALOR_METRO
  if (servico.cenario_financeiro === 'VALOR_METRO' || !servico.cenario_financeiro) {
    const tabela = servico.tabela_diametros;
    if (tabela && Array.isArray(tabela) && tabela.length > 0) {
      if (diametroBarra) {
        // Busca o diâmetro exato e, se não houver, a faixa (LPU) que contém o diâmetro
        const match = encontrarItemTabela(tabela, diametroBarra);

        if (match && Number(match.valor_metro) > 0) {
          return Number(match.valor_metro);
        }
      }
      // Se não informou diâmetro ou não encontrou na tabela, usa o 1º item como fallback
      if (tabela[0]?.valor_metro) {
        return Number(tabela[0].valor_metro);
      }
    }
    return Number(servico.valor_metro) || 0;
  }

  // 2. Cenário: FATOR_DIAMETRO_METRO
  if (servico.cenario_financeiro === 'FATOR_DIAMETRO_METRO') {
    const fator = Number(servico.fator_financeiro) || 0.8;
    const defaultDiam = Number(servico.diametro_furo_mm) || 150;
    let diamNum = defaultDiam;
    if (diametroBarra) {
      const parsed = parseFloat(String(diametroBarra).replace(/[^\d.]/g, ''));
      if (!isNaN(parsed) && parsed > 0) diamNum = parsed;
    }
    return fator * diamNum;
  }

  // 3. Cenário: VALOR_FECHADO
  if (servico.cenario_financeiro === 'VALOR_FECHADO') {
    const prevMetros = Number(servico.metragem_prevista_total) || 1;
    return prevMetros > 0 ? (Number(servico.valor_total_fechado) || 0) / prevMetros : 0;
  }

  return Number(servico.valor_metro) || 0;
}

export function parseServicoDescricao(raw?: string | null): { descricao: string; meta: ServicoMetaTag } {
  if (!raw) return { descricao: '', meta: {} };
  const match = raw.match(/<!--TD_META:(.*?)-->/);
  if (match) {
    try {
      const meta = JSON.parse(match[1]);
      const descricao = raw.replace(/<!--TD_META:.*?-->\n?/, '').trim();
      return { descricao, meta };
    } catch (_) {}
  }
  return { descricao: raw, meta: {} };
}

export function buildServicoDescricao(cleanDescricao: string, meta: ServicoMetaTag): string {
  const metaStr = `<!--TD_META:${JSON.stringify(meta)}-->`;
  return cleanDescricao ? `${metaStr}\n${cleanDescricao}` : metaStr;
}

export interface BarraMetaTag {
  tipo_registro?: TipoRegistroBarra;
  diametro?: string;
  tipo_cabo?: string;
  numero_os?: string;
  fotos?: string[];
  registrado_por_id?: string;
  registrado_por_nome?: string;
  usuario_perfil?: string;
  mes_referencia?: string;
  data_referencia?: string;
  endereco?: string;
  atualizado_em?: string;
  atualizado_por_nome?: string;
  atualizado_por_id?: string;
}

export function parseBarraObservacao(raw?: string | null): { observacao: string; meta: BarraMetaTag } {
  if (!raw) return { observacao: '', meta: {} };
  let observacao = raw;
  let meta: BarraMetaTag = {};

  const match = raw.match(/<!--BARRA_META:(.*?)-->/);
  if (match) {
    try {
      meta = JSON.parse(match[1]);
      observacao = raw.replace(/<!--BARRA_META:.*?-->\n?/, '').trim();
    } catch (_) {}
  }

  // Inferência automática de mês de referência retroativo se não estiver explícito na tag
  if (!meta.mes_referencia) {
    const upper = (raw + ' ' + observacao).toUpperCase();
    const yearMatch = upper.match(/20\d\d/);
    const year = yearMatch ? yearMatch[0] : '';
    if (year) {
      if (upper.includes('JAN')) meta.mes_referencia = `${year}-01`;
      else if (upper.includes('FEV')) meta.mes_referencia = `${year}-02`;
      else if (upper.includes('MAR')) meta.mes_referencia = `${year}-03`;
      else if (upper.includes('ABR')) meta.mes_referencia = `${year}-04`;
      else if (upper.includes('MAI')) meta.mes_referencia = `${year}-05`;
      else if (upper.includes('JUN')) meta.mes_referencia = `${year}-06`;
      else if (upper.includes('JUL')) meta.mes_referencia = `${year}-07`;
      else if (upper.includes('AGO')) meta.mes_referencia = `${year}-08`;
      else if (upper.includes('SET')) meta.mes_referencia = `${year}-09`;
      else if (upper.includes('OUT')) meta.mes_referencia = `${year}-10`;
      else if (upper.includes('NOV')) meta.mes_referencia = `${year}-11`;
      else if (upper.includes('DEZ')) meta.mes_referencia = `${year}-12`;
    }
  }

  return { observacao, meta };
}

export function buildBarraObservacao(cleanObs: string, meta: BarraMetaTag): string {
  // Garantir que nenhuma foto em Base64 seja serializada dentro da coluna de texto observacao
  const sanitizedMeta: BarraMetaTag = { ...meta };
  if (Array.isArray(sanitizedMeta.fotos)) {
    sanitizedMeta.fotos = sanitizedMeta.fotos.filter(f => typeof f === 'string' && !f.startsWith('data:image'));
  }
  const metaStr = `<!--BARRA_META:${JSON.stringify(sanitizedMeta)}-->`;
  return cleanObs ? `${metaStr}\n${cleanObs}` : metaStr;
}

/**
 * Remove repetições consecutivas ou acúmulos de "Cidade - UF • Cidade - UF" no texto de localização.
 */
export function sanitizeLocalidade(local?: string | null, cidade?: string | null, uf?: string | null): string {
  const fallback = cidade && uf 
    ? `${cidade.trim()} - ${uf.trim().toUpperCase()}` 
    : (cidade?.trim() || 'Brasil');

  if (!local || !local.trim()) {
    return fallback;
  }

  // Divide por marcadores '•'
  const rawParts = local.split('•').map(p => p.trim()).filter(Boolean);
  const uniqueParts: string[] = [];
  const seen = new Set<string>();

  for (const part of rawParts) {
    const normalized = part.toLowerCase().replace(/\s+/g, ' ');
    if (!seen.has(normalized)) {
      seen.add(normalized);
      uniqueParts.push(part);
    }
  }

  if (uniqueParts.length === 0) {
    return fallback;
  }

  return uniqueParts.join(' • ');
}

export class ApiService {
  private static getToken(): string | null {
    return localStorage.getItem('tecnodrill_token');
  }

  public static setAuth(token: string, usuario: Usuario) {
    localStorage.setItem('tecnodrill_token', token);
    localStorage.setItem('tecnodrill_usuario', JSON.stringify(usuario));
  }

  public static getUsuarioAtual(): Usuario | null {
    const raw = localStorage.getItem('tecnodrill_usuario');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  public static logout() {
    void supabase.auth.signOut();
    localStorage.removeItem('tecnodrill_token');
    localStorage.removeItem('tecnodrill_usuario');
  }

  /**
   * Faz upload de imagem (Base64 DataURL ou Blob) diretamente para o bucket tecnodrill-fotos do Supabase Storage.
   * Retorna a URL pública direta da imagem na CDN, economizando 99% de tráfego no banco de dados.
   */
  public static async uploadFoto(base64Data: string, furoId: string, prefix = 'foto'): Promise<string> {
    if (!base64Data || !base64Data.startsWith('data:image')) {
      return base64Data || '';
    }
    try {
      // Conversão nativa ultrarrápida (sem alocar milhões de elementos na heap do V8)
      let blob: Blob;
      try {
        const res = await fetch(base64Data);
        blob = await res.blob();
      } catch {
        const mimeMatch = base64Data.match(/^data:(image\/[a-zA-Z0-9.+]+);base64,/);
        const contentType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        const base64Clean = base64Data.replace(/^data:image\/[a-zA-Z0-9.+]+;base64,/, '');
        const binaryStr = atob(base64Clean);
        const len = binaryStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: contentType });
      }

      const fileName = `${this.getUsuarioAtual()?.id}/furo_${furoId}/${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.jpg`;

      // Até 3 tentativas (15s, 30s, 45s) para a foto sempre ir para o Storage, mesmo com 3G/4G oscilando.
      // Foto em Base64 dentro do banco deixa a obra inteira lenta para abrir.
      let result: any = null;
      for (let tentativa = 1; tentativa <= 3; tentativa++) {
        const uploadPromise = supabase.storage
          .from('tecnodrill-fotos')
          .upload(fileName, blob, {
            contentType: blob.type || 'image/jpeg',
            upsert: true
          });

        const timeoutPromise = new Promise<{ error: Error }>((resolve) =>
          setTimeout(() => resolve({ error: new Error('Upload timeout') }), 15000 * tentativa)
        );

        result = await Promise.race([uploadPromise, timeoutPromise]);
        if (!result?.error) break;
        console.warn(`[UploadFoto Storage Error] tentativa ${tentativa}/3:`, result.error);
        // Sem sinal: não insiste (cada tentativa travava o técnico por até 1min30 por foto)
        if (semConexao()) break;
      }

      if (result?.error) {
        return base64Data;
      }

      const { data: publicUrlData } = supabase.storage
        .from('tecnodrill-fotos')
        .getPublicUrl(fileName);

      return publicUrlData.publicUrl;
    } catch (err) {
      console.warn('[UploadFoto Catch]:', err);
      return base64Data;
    }
  }

  // ============================================================================
  // AUTH & USUÁRIOS
  // ============================================================================
  private static readonly userFields = 'id,nome,perfil,email,username,ativo,trocar_senha_primeiro_acesso,excluido_em';

  public static async restoreSession(): Promise<{ token: string; usuario: Usuario } | null> {
    const savedUser = this.getUsuarioAtual();
    const savedToken = this.getToken();

    // 1. Se o navegador estiver explicitamente offline, restaura do armazenamento local seguro
    if (semConexao()) {
      if (savedUser && savedToken) {
        this.setAuth(savedToken, savedUser);
        return { token: savedToken, usuario: savedUser };
      }
      return null;
    }

    try {
      const { data: { user }, error } = await supabase.auth.getUser();
      if (error || !user) {
        // Se for erro de rede (Failed to fetch, sem sinal 3G/4G), preserva a sessão local do operador
        const isNetworkErr = !navigator.onLine || 
          error?.message?.toLowerCase().includes('failed to fetch') || 
          error?.message?.toLowerCase().includes('network') ||
          error?.message?.toLowerCase().includes('load failed');
        if (isNetworkErr && savedUser && savedToken) {
          this.setAuth(savedToken, savedUser);
          return { token: savedToken, usuario: savedUser };
        }
        return null;
      }
      const { data: usuario, error: profileError } = await supabase.from('tecnodrill_usuarios').select(this.userFields).eq('id', user.id).single();
      if (profileError || !usuario?.ativo) { 
        if (profileError && (!navigator.onLine || profileError.message?.toLowerCase().includes('failed to fetch'))) {
          if (savedUser && savedToken) {
            this.setAuth(savedToken, savedUser);
            return { token: savedToken, usuario: savedUser };
          }
        }
        await supabase.auth.signOut(); 
        return null; 
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        if (savedUser && savedToken) {
          this.setAuth(savedToken, savedUser);
          return { token: savedToken, usuario: savedUser };
        }
        return null;
      }
      this.setAuth(session.access_token, usuario as Usuario);
      return { token: session.access_token, usuario: usuario as Usuario };
    } catch (_) {
      // Falha de rede catastrófica (sem conexão ou timeout)
      if (savedUser && savedToken) {
        this.setAuth(savedToken, savedUser);
        return { token: savedToken, usuario: savedUser };
      }
      return null;
    }
  }

  private static async authAction(body: Record<string, unknown>): Promise<any> {
    // 1. Tenta Edge Function do Supabase
    try {
      const { data, error } = await supabase.functions.invoke('tecnodrill-auth', { body });
      if (!error && data && !data.error) return data;
      if (data?.error) throw new Error(data.error);
    } catch (err: any) {
      // Se foi erro de negócio retornado pela função, propaga imediatamente
      if (err?.message && !/fetch|network|404|non-2xx|edge function/i.test(err.message)) {
        throw err;
      }
    }

    // 2. Fallback para Serverless Function da Vercel (/api/tecnodrill-auth)
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || this.getToken() || '';
      const resp = await fetch('/api/tecnodrill-auth', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify(body)
      });
      const json = await resp.json().catch(() => null);
      if (resp.ok && json && !json.error) return json;
      if (json?.error && resp.status !== 503 && resp.status !== 404) {
        throw new Error(json.error);
      }
    } catch (err: any) {
      if (err?.message && !/fetch|network|503|404|json/i.test(err.message)) {
        throw err;
      }
    }
    return null;
  }

  public static async login(identifier: string, senha: string): Promise<{ token: string; usuario: Usuario }> {
    const cleanId = (identifier || '').trim();
    if (!cleanId || !senha) {
      throw new Error('Informe o usuário/e-mail e a senha.');
    }

    // 1. Localizar o usuário pelo username ou e-mail.
    // Primeiro pela função segura do banco (não expõe a tabela de usuários antes do login);
    // se ela ainda não existir, usa a consulta antiga.
    let profile: any = null;
    let searchError: any = null;
    const { data: lookup, error: lookupError } = await supabase.rpc('tecnodrill_login_lookup', { p_identifier: cleanId });
    if (!lookupError) {
      const row = Array.isArray(lookup) ? lookup[0] : lookup;
      profile = row ? { id: row.id, ativo: row.ativo, email: row.email || null } : null;
    } else {
      const escaped = cleanId.replace(/[\%_]/g, '\\$&');
      const r1 = await supabase
        .from('tecnodrill_usuarios')
        .select(this.userFields)
        .ilike('username', escaped)
        .maybeSingle();
      profile = r1.data;
      searchError = r1.error;
      if (!profile && cleanId.includes('@')) {
        const { data: emailProfile } = await supabase
          .from('tecnodrill_usuarios')
          .select(this.userFields)
          .ilike('email', escaped)
          .maybeSingle();
        profile = emailProfile;
      }
    }

    if (searchError || !profile) {
      throw new Error('Usuário ou senha inválidos.');
    }

    if (!profile.ativo) {
      throw new Error('Este usuário está inativo no sistema TecnoDrill.');
    }
    if (profile.perfil === 'AUXILIAR') {
      throw new Error('O perfil Auxiliar não tem acesso ao app. Ele serve só para o gestor alocar nas obras.');
    }

    // 2. Realizar autenticação direta com Supabase GoTrue Auth
    const authEmail = `${profile.id}@login.tecnodrill.internal`;
    let { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: authEmail,
      password: senha
    });

    // Se falhar e o usuário tiver email regular corporativo, tentar pelo email direto
    if ((authError || !authData?.session) && profile.email) {
      const { data: directData, error: directErr } = await supabase.auth.signInWithPassword({
        email: profile.email,
        password: senha
      });
      if (!directErr && directData?.session) {
        authData = directData;
        authError = null;
      }
    }

    if (authError || !authData?.session) {
      // Fallback para função legado caso exista
      const legacyRes = await this.authAction({ action: 'login', identifier: cleanId, password: senha });
      if (legacyRes?.session) {
        await supabase.auth.setSession({ access_token: legacyRes.session.access_token, refresh_token: legacyRes.session.refresh_token });
        this.setAuth(legacyRes.session.access_token, legacyRes.usuario);
        return { token: legacyRes.session.access_token, usuario: legacyRes.usuario };
      }
      throw new Error('Usuário ou senha inválidos.');
    }

    // Com a sessão aberta, carrega o perfil completo do próprio usuário
    const { data: perfilCompleto } = await supabase.from('tecnodrill_usuarios').select(this.userFields).eq('id', profile.id).maybeSingle();
    const usuarioFinal = (perfilCompleto || profile) as Usuario;
    if (perfilCompleto && perfilCompleto.perfil === 'AUXILIAR') {
      await supabase.auth.signOut();
      throw new Error('O perfil Auxiliar não tem acesso ao app. Ele serve só para o gestor alocar nas obras.');
    }
    if (perfilCompleto && !perfilCompleto.ativo) {
      await supabase.auth.signOut();
      throw new Error('Este usuário está inativo no sistema TecnoDrill.');
    }
    this.setAuth(authData.session.access_token, usuarioFinal);
    return { token: authData.session.access_token, usuario: usuarioFinal };
  }

  public static async trocarSenhaPrimeiroAcesso(usuarioId: string, novaSenha: string): Promise<Usuario> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || user.id !== usuarioId) throw new Error('Acesso negado.');
    if (novaSenha.length < 6) throw new Error('A senha deve possuir pelo menos 6 caracteres.');
    const { error } = await supabase.auth.updateUser({ password: novaSenha });
    if (error) throw new Error('Não foi possível alterar a senha.');
    try {
      await supabase.rpc('tecnodrill_complete_first_access');
    } catch {}
    await supabase.from('tecnodrill_usuarios').update({ trocar_senha_primeiro_acesso: false }).eq('id', usuarioId);
    const restored = await this.restoreSession();
    if (!restored) throw new Error('Entre novamente para continuar.');
    return restored.usuario;
  }

  public static async getUsuarios(): Promise<Usuario[]> {
    const { data, error } = await supabase.from('tecnodrill_usuarios').select(this.userFields).order('criado_em', { ascending: false });
    if (error) throw new Error('Erro ao carregar usuários.');
    return (data || []) as Usuario[];
  }

  public static async createUsuario(data: Partial<Usuario> & { senha?: string }): Promise<Usuario> {
    const legacy = await this.authAction({ action: 'create', data });
    if (legacy && !legacy.error) return legacy;

    const id = crypto.randomUUID();
    const { senha, ...fieldsToInsert } = data;
    const { data: created, error } = await supabase.from('tecnodrill_usuarios').insert({
      ...fieldsToInsert,
      email: fieldsToInsert.email?.trim() || null,
      id,
      senha_hash: 'AUTH_MANAGED',
      ativo: fieldsToInsert.ativo ?? true,
      trocar_senha_primeiro_acesso: true
    }).select(this.userFields).single();
    if (error) throw new Error('Erro ao criar usuário: ' + error.message);
    return created as Usuario;
  }

  public static async updateUsuario(id: string, data: Partial<Usuario> & { senha?: string }): Promise<Usuario> {
    const legacy = await this.authAction({ action: 'update', id, data });
    if (legacy && !legacy.error) return legacy;

    const { senha, ...fieldsToUpdate } = data;
    const { data: updated, error } = await supabase.from('tecnodrill_usuarios').update(fieldsToUpdate).eq('id', id).select(this.userFields).single();
    if (error) throw new Error('Erro ao atualizar usuário.');
    return updated as Usuario;
  }

  public static async deleteUsuario(id: string): Promise<{ success: boolean; message: string }> {
    const legacy = await this.authAction({ action: 'delete', id });
    if (legacy && !legacy.error) return legacy;

    const { error } = await supabase.from('tecnodrill_usuarios').update({ ativo: false, excluido_em: new Date().toISOString() }).eq('id', id);
    if (error) throw new Error('Erro ao excluir usuário.');
    return { success: true, message: 'Usuário excluído. O histórico foi mantido.' };
  }

  // ============================================================================
  // SERVIÇOS / OBRAS
  // ============================================================================
  public static async getServicos(): Promise<Servico[]> {
    // 1. Se estiver offline no navegador, tenta carregar imediatamente do cache IndexedDB
    if (semConexao()) {
      const cached = await OfflineDatabase.getCachedServicos();
      if (cached && cached.length > 0) return cached;
    }

    let servicosData: any[] = [];
    let lastError: any = null;

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const { data, error } = await supabase
          .from('tecnodrill_servicos')
          .select('*')
          .order('criado_em', { ascending: false });

        if (!error && data && data.length > 0) {
          servicosData = data;
          break;
        }

        if (error) {
          lastError = error;
          console.warn(`[Get Servicos attempt ${attempt} error]:`, error);
        }
      } catch (error) {
        lastError = error;
        console.warn(`[Get Servicos attempt ${attempt} catch]:`, error);
      }

      if (attempt < 3) {
        await new Promise(r => setTimeout(r, 600 * attempt));
      }
    }

    // Fallback para API backend se Supabase estiver vazio ou inacessível
    if (servicosData.length === 0) {
      try {
        const res = await fetch('/api/servicos');
        if (res.ok) {
          servicosData = await res.json();
        }
      } catch (_) {}
    }

    if (!servicosData || servicosData.length === 0) {
      const cached = await OfflineDatabase.getCachedServicos();
      if (cached && cached.length > 0) return cached;
      if (lastError) {
        throw new Error(lastError.message || 'Erro ao carregar serviços do banco de dados.');
      }
      return [];
    }

    const usuarioAtual = this.getUsuarioAtual();
    const result: Servico[] = [];

    // Busca otimizada em lote de todos os furos e barras (elimina o gargalo 2N+1)
    let allFuros: any[] = [];
    let allBarras: any[] = [];
    try {
      const [furosRes, barrasRes] = await Promise.all([
        supabase.from('tecnodrill_furos').select('*'),
        supabase.from('tecnodrill_barras').select('furo_id, metros, tipo_registro, tem_caixa, diametro, observacao, registrado_por')
      ]);
      allFuros = furosRes.data || [];
      allBarras = barrasRes.data || [];
    } catch (_) {}

    // Indexação O(1) em memória
    const furosPorServico = new Map<string, any[]>();
    for (const f of allFuros) {
      const list = furosPorServico.get(f.servico_id) || [];
      list.push(f);
      furosPorServico.set(f.servico_id, list);
    }

    const metrosPorFuro = new Map<string, number>();
    const registrosPorFuro = new Map<string, number>();
    for (const b of allBarras) {
      registrosPorFuro.set(b.furo_id, (registrosPorFuro.get(b.furo_id) || 0) + 1);
      // Registros de vistoria não têm metragem
      if (isRegistroVistoria(b)) continue;
      const isCaixa = b.tipo_registro === 'CAIXA' || b.tem_caixa;
      if (isCaixa) continue;
      const m = Number(b.metros) || 3;
      metrosPorFuro.set(b.furo_id, (metrosPorFuro.get(b.furo_id) || 0) + m);
    }

    for (const s of servicosData) {
      const furos = furosPorServico.get(s.id) || [];
      const { descricao: cleanDesc, meta } = parseServicoDescricao(s.descricao);

      const navList = meta.navegadores || [];
      const opList = meta.operadores || [];

      const navNome = (navList.length > 0) ? navList.map(n => n.nome).join(' / ') : (s.navegador_nome || furos?.[0]?.navegador_nome || '');
      const navId = s.navegador_id || furos?.[0]?.navegador_id || '';
      const opNome = (opList.length > 0) ? opList.map(o => o.nome).join(' / ') : (s.operador_nome || furos?.[0]?.operador_nome || '');
      const opId = s.operador_id || furos?.[0]?.operador_id || '';

      // Regra de Filtro Estrita por Perfil:
      // Se for NAVEGADOR ou OPERADOR, só aparece se estiver vinculado expressamente!
      if (usuarioAtual && usuarioAtual.perfil === 'NAVEGADOR') {
        const vinculadoNav = (navId && navId === usuarioAtual.id) ||
          (navNome && navNome.toLowerCase().includes(usuarioAtual.nome.toLowerCase().trim())) ||
          (navNome && navNome.toLowerCase().includes(usuarioAtual.username.toLowerCase().trim())) ||
          navList.some(n => n.id === usuarioAtual.id || n.nome.toLowerCase().trim() === usuarioAtual.nome.toLowerCase().trim()) ||
          furos.some(f => 
            (f.navegador_id && f.navegador_id === usuarioAtual.id) ||
            (f.navegador_nome && f.navegador_nome.toLowerCase().trim() === usuarioAtual.nome.toLowerCase().trim()) ||
            (f.navegador_nome && f.navegador_nome.toLowerCase().trim() === usuarioAtual.username.toLowerCase().trim())
          );
        if (!vinculadoNav) continue;
      } else if (usuarioAtual && usuarioAtual.perfil === 'OPERADOR') {
        const vinculadoOp = (opId && opId === usuarioAtual.id) ||
          (opNome && opNome.toLowerCase().includes(usuarioAtual.nome.toLowerCase().trim())) ||
          (opNome && opNome.toLowerCase().includes(usuarioAtual.username.toLowerCase().trim())) ||
          opList.some(o => o.id === usuarioAtual.id || o.nome.toLowerCase().trim() === usuarioAtual.nome.toLowerCase().trim()) ||
          furos.some(f => 
            (f.operador_id && f.operador_id === usuarioAtual.id) ||
            (f.operador_nome && f.operador_nome.toLowerCase().trim() === usuarioAtual.nome.toLowerCase().trim()) ||
            (f.operador_nome && f.operador_nome.toLowerCase().trim() === usuarioAtual.username.toLowerCase().trim())
          );
        if (!vinculadoOp) continue;
      }

      let metrosExecutados = 0;
      let totalRegistros = 0;
      for (const f of furos) {
        metrosExecutados += metrosPorFuro.get(f.id) || 0;
        totalRegistros += registrosPorFuro.get(f.id) || 0;
      }

      const totalPrevisto = Number(s.metragem_prevista_total) || 1000;
      const percentual = totalPrevisto > 0 ? Math.min(100, Math.round((metrosExecutados / totalPrevisto) * 100)) : 0;

      let retornoCalculado = 0;
      if (s.cenario_financeiro === 'VALOR_METRO') {
        const tabelaDiametrosServico = (meta.tabela_diametros && Array.isArray(meta.tabela_diametros)) ? meta.tabela_diametros : s.tabela_diametros;
        const servicoCalcRef = { ...s, tabela_diametros: tabelaDiametrosServico };
        if (tabelaDiametrosServico && tabelaDiametrosServico.length > 0) {
          let somaRetorno = 0;
          let countBarras = 0;
          for (const f of furos) {
            const bList = allBarras.filter(b => b.furo_id === f.id);
            for (const b of bList) {
              if (isRegistroVistoria(b)) continue;
              const isCaixa = b.tipo_registro === 'CAIXA' || b.tem_caixa;
              if (isCaixa) continue;
              const m = Number(b.metros) || 3;
              const { meta: bMeta } = parseBarraObservacao(b.observacao);
              const dStr = b.diametro || bMeta.diametro;
              somaRetorno += m * calcularValorMetroBarra(servicoCalcRef, dStr);
              countBarras++;
            }
          }
          retornoCalculado = countBarras > 0 ? somaRetorno : (metrosExecutados * (Number(s.valor_metro) || 0));
        } else {
          retornoCalculado = metrosExecutados * (Number(s.valor_metro) || 0);
        }
      } else if (s.cenario_financeiro === 'FATOR_DIAMETRO_METRO') {
        const diamDefault = Number(s.diametro_furo_mm) || 150;
        const fator = Number(s.fator_financeiro) || 0.8;
        let somaRetornoBarras = 0;
        let countBarras = 0;
        for (const f of furos) {
          const bList = allBarras.filter(b => b.furo_id === f.id);
          for (const b of bList) {
            if (isRegistroVistoria(b)) continue;
            const isCaixa = b.tipo_registro === 'CAIXA' || b.tem_caixa;
            if (isCaixa) continue;
            const m = Number(b.metros) || 3;
            const { meta: bMeta } = parseBarraObservacao(b.observacao);
            const rawDiam = b.diametro || bMeta.diametro;
            const numDiam = parseFloat(String(rawDiam || '').replace(/[^\d.]/g, '')) || diamDefault;
            somaRetornoBarras += m * fator * numDiam;
            countBarras++;
          }
        }
        retornoCalculado = countBarras > 0 ? somaRetornoBarras : (metrosExecutados * fator * diamDefault);
      } else if (s.cenario_financeiro === 'VALOR_FECHADO') {
        retornoCalculado = percentual >= 100 ? (Number(s.valor_total_fechado) || 0) : (metrosExecutados / totalPrevisto) * (Number(s.valor_total_fechado) || 0);
      }

      const metricasResumo: ResumoFinanceiroServico = {
        servicoId: s.id,
        nome: s.nome,
        cliente: s.cliente || '',
        cenarioFinanceiro: s.cenario_financeiro,
        metrosExecutados,
        metragemPrevistaTotal: totalPrevisto,
        percentualConcluido: percentual,
        retornoFinanceiroCalculado: retornoCalculado,
        totalRegistros,
        detalhesCalculo: {
          formula: s.cenario_financeiro,
          parametros: { valor_metro: s.valor_metro, fator: s.fator_financeiro, diametro: s.diametro_furo_mm }
        },
        meta: {
          tipo: s.tipo_meta || 'DIARIA',
          valorMetaMetros: Number(s.meta_metros) || 100,
          metrosPeriodoAtual: metrosExecutados,
          percentualMetaPeriodo: percentual,
          metaAtingida: percentual >= 100
        }
      };

      const tipoServicoFinal = s.tipo_servico || meta.tipo_servico || (s.nome?.toUpperCase().includes('SANEAMENTO') ? 'SANEAMENTO' : 'TELECOM');
      const minFotosFinal = (s.min_fotos_registro !== undefined && s.min_fotos_registro !== null && !isNaN(Number(s.min_fotos_registro)) && Number(s.min_fotos_registro) > 0)
        ? Number(s.min_fotos_registro)
        : (Number(meta.min_fotos_registro) || 2);
      const logoClienteFinal = s.logo_cliente || meta.logo_cliente || undefined;
      const logoEscalaFinal = Number(s.logo_escala) || Number(meta.logo_escala) || 1.0;

      result.push({
        id: s.id,
        nome: s.nome,
        descricao: cleanDesc,
        cliente: s.cliente || '',
        projeto: s.projeto || '',
        obra: s.obra || '',
        centro_custo: s.centro_custo || '',
        local: sanitizeLocalidade(s.local, s.cidade, s.uf),
        cidade: s.cidade || undefined,
        uf: s.uf || undefined,
        gestor_id: s.gestor_id,
        gestor_nome: meta.gestor_nome,
        navegador_id: navId || s.navegador_id,
        navegador_nome: navNome || s.navegador_nome,
        navegadores: navList.length > 0 ? navList : (navId && navNome ? [{ id: navId, nome: navNome }] : []),
        operador_id: opId || s.operador_id,
        operador_nome: opNome || s.operador_nome,
        operadores: opList.length > 0 ? opList : (opId && opNome ? [{ id: opId, nome: opNome }] : []),
        projetos: Array.isArray(meta.projetos) ? meta.projetos : [],
        auxiliares: Array.isArray(meta.auxiliares) ? meta.auxiliares : [],
        status: s.status,
        cenario_financeiro: s.cenario_financeiro,
        valor_metro: Number(s.valor_metro) || 0,
        tabela_diametros: (meta.tabela_diametros && Array.isArray(meta.tabela_diametros)) ? meta.tabela_diametros : s.tabela_diametros,
        fator_financeiro: Number(s.fator_financeiro) || 0,
        diametro_furo_mm: Number(s.diametro_furo_mm) || 0,
        valor_total_fechado: Number(s.valor_total_fechado) || 0,
        metragem_prevista_total: totalPrevisto,
        tipo_servico: tipoServicoFinal,
        categoria: meta.categoria === 'VISTORIA' ? 'VISTORIA' : 'OBRA',
        min_fotos_registro: minFotosFinal,
        os_obrigatoria: meta.os_obrigatoria ?? false,
        custo_metro: Number(meta.custo_metro) || 0,
        custo_equipe_diario: Number(meta.custo_equipe_diario) || 0,
        custo_combustivel_diario: Number(meta.custo_combustivel_diario) || 0,
        custo_equipamento_diario: Number(meta.custo_equipamento_diario) || 0,
        custo_outros_diario: Number(meta.custo_outros_diario) || 0,
        tipo_meta: s.tipo_meta || 'DIARIA',
        meta_metros: Number(s.meta_metros) || 100,
        logo_cliente: logoClienteFinal,
        logo_escala: logoEscalaFinal,
        criado_em: s.criado_em,
        metricas: metricasResumo
      });
    }

    // Armazena no cache local IndexedDB para navegação offline autônoma
    OfflineDatabase.cacheServicos(result).catch(() => {});
    return result;
  }

  public static async getServico(id: string): Promise<Servico & { furos: Furo[] }> {
    let s: any = null;
    try {
      const { data, error } = await supabase
        .from('tecnodrill_servicos')
        .select('*')
        .eq('id', id)
        .single();
      if (!error && data) s = data;
    } catch (_) {}

    if (!s) {
      // Tenta recuperar do cache local se estiver offline
      const cachedList = await OfflineDatabase.getCachedServicos();
      const match = cachedList.find(item => item.id === id);
      if (match) {
        const cachedFuros = await OfflineDatabase.getCachedFuros(id);
        return { ...match, furos: cachedFuros };
      }
      try {
        const res = await fetch(`/api/servicos/${id}`);
        if (res.ok) s = await res.json();
      } catch (_) {}
    }

    if (!s) {
      throw new Error('Serviço não encontrado.');
    }

    let furosData: any[] = [];
    try {
      const { data } = await supabase
        .from('tecnodrill_furos')
        .select('*')
        .eq('servico_id', id)
        .order('criado_em', { ascending: true });
      furosData = data || [];
    } catch (_) {}

    const { descricao: cleanDesc, meta } = parseServicoDescricao(s.descricao);
    const tipoServicoFinal = s.tipo_servico || meta.tipo_servico || (s.nome?.toUpperCase().includes('SANEAMENTO') ? 'SANEAMENTO' : 'TELECOM');
    const minFotosFinal = (s.min_fotos_registro !== undefined && s.min_fotos_registro !== null && !isNaN(Number(s.min_fotos_registro)) && Number(s.min_fotos_registro) > 0)
      ? Number(s.min_fotos_registro)
      : (Number(meta.min_fotos_registro) || 2);
    const navId = furosData.length > 0 ? furosData[0].navegador_id : s.navegador_id;
    const navNome = furosData.length > 0 ? furosData[0].navegador_nome : s.navegador_nome;
    const opId = furosData.length > 0 ? furosData[0].operador_id : s.operador_id;
    const opNome = furosData.length > 0 ? furosData[0].operador_nome : s.operador_nome;

    const furos: Furo[] = furosData.map(f => ({
      id: f.id,
      servico_id: f.servico_id,
      data_furo: f.data_furo,
      navegador_nome: f.navegador_nome || navNome || '',
      operador_nome: f.operador_nome || opNome || '',
      tubo_aplicado: f.tubo_aplicado || '',
      diametro_furo: f.diametro_furo || '',
      comprimento_furo: Number(f.comprimento_furo) || 0,
      tipo_perfuracao: f.tipo_perfuracao || [],
      utilizacao_tubo: f.utilizacao_tubo || [],
      hora_inicio_furo: f.hora_inicio_furo || '',
      hora_fim_furo: f.hora_fim_furo || '',
      status: f.status || 'EM_EXECUCAO',
      barras: []
    }));

    return {
      id: s.id,
      nome: s.nome,
      descricao: cleanDesc,
      cliente: s.cliente || '',
      projeto: s.projeto || '',
      obra: s.obra || '',
      centro_custo: s.centro_custo || '',
      local: sanitizeLocalidade(s.local, s.cidade, s.uf),
      cidade: s.cidade || undefined,
      uf: s.uf || undefined,
      gestor_id: s.gestor_id,
      gestor_nome: meta.gestor_nome,
      navegador_id: navId,
      navegador_nome: (meta.navegadores && meta.navegadores.length > 0) ? meta.navegadores.map(n => n.nome).join(' / ') : navNome,
      navegadores: meta.navegadores || (navId && navNome ? [{ id: navId, nome: navNome }] : []),
      operador_id: opId,
      operador_nome: (meta.operadores && meta.operadores.length > 0) ? meta.operadores.map(o => o.nome).join(' / ') : opNome,
      operadores: meta.operadores || (opId && opNome ? [{ id: opId, nome: opNome }] : []),
      projetos: Array.isArray(meta.projetos) ? meta.projetos : [],
        auxiliares: Array.isArray(meta.auxiliares) ? meta.auxiliares : [],
      status: s.status,
      cenario_financeiro: s.cenario_financeiro,
      valor_metro: Number(s.valor_metro) || 0,
      tabela_diametros: (meta.tabela_diametros && Array.isArray(meta.tabela_diametros)) ? meta.tabela_diametros : s.tabela_diametros,
      fator_financeiro: Number(s.fator_financeiro) || 0,
      diametro_furo_mm: Number(s.diametro_furo_mm) || 0,
      valor_total_fechado: Number(s.valor_total_fechado) || 0,
      metragem_prevista_total: Number(s.metragem_prevista_total) || 1000,
      tipo_servico: tipoServicoFinal,
      categoria: meta.categoria === 'VISTORIA' ? 'VISTORIA' : 'OBRA',
      min_fotos_registro: minFotosFinal,
      os_obrigatoria: meta.os_obrigatoria ?? false,
      custo_metro: Number(meta.custo_metro) || 0,
      custo_equipe_diario: Number(meta.custo_equipe_diario) || 0,
      custo_combustivel_diario: Number(meta.custo_combustivel_diario) || 0,
      custo_equipamento_diario: Number(meta.custo_equipamento_diario) || 0,
      custo_outros_diario: Number(meta.custo_outros_diario) || 0,
      tipo_meta: s.tipo_meta || 'DIARIA',
      meta_metros: Number(s.meta_metros) || 100,
      logo_cliente: s.logo_cliente || meta.logo_cliente || undefined,
      logo_escala: Number(s.logo_escala) || Number(meta.logo_escala) || 1.0,
      criado_em: s.criado_em,
      furos
    };
  }

  public static async createServico(data: Partial<Servico>): Promise<Servico> {
    // 1. Calcular o próximo ID seguro (TD-01, TD-02, TD-03...)
    let nextNum = 1;
    try {
      const { data: existing } = await supabase.from('tecnodrill_servicos').select('id');
      if (existing && existing.length > 0) {
        const nums = existing
          .map((s: any) => {
            const m = s.id?.match(/\d+/);
            return m ? parseInt(m[0], 10) : 0;
          })
          .filter((n: any) => !isNaN(n));
        if (nums.length > 0) {
          nextNum = Math.max(...nums) + 1;
        }
      }
    } catch (_) {}

    const servicoId = data.id || `TD-${String(nextNum).padStart(2, '0')}`;

    const { descricao: cleanDesc } = parseServicoDescricao(data.descricao || '');
    const encodedDesc = buildServicoDescricao(cleanDesc, {
      tipo_servico: data.tipo_servico || 'TELECOM',
      ...(data.categoria === 'VISTORIA' ? { categoria: 'VISTORIA' as const } : {}),
      min_fotos_registro: Number(data.min_fotos_registro) || 2,
      os_obrigatoria: !!data.os_obrigatoria,
      logo_cliente: data.logo_cliente || undefined,
      logo_escala: data.logo_escala ? Number(data.logo_escala) : 1.0,
      custo_metro: Number(data.custo_metro) || 0,
      custo_equipe_diario: Number(data.custo_equipe_diario) || 0,
      custo_combustivel_diario: Number(data.custo_combustivel_diario) || 0,
      custo_equipamento_diario: Number(data.custo_equipamento_diario) || 0,
      custo_outros_diario: Number(data.custo_outros_diario) || 0,
      navegadores: data.navegadores,
      operadores: data.operadores,
      tabela_diametros: data.tabela_diametros,
      ...(data.gestor_nome ? { gestor_nome: data.gestor_nome } : {})
    });

    const supabasePayload: any = {
      id: servicoId,
      nome: data.nome?.toUpperCase().trim(),
      descricao: encodedDesc,
      cliente: data.cliente || '',
      projeto: data.projeto || null,
      obra: data.obra || null,
      centro_custo: data.centro_custo || null,
      local: sanitizeLocalidade(data.local, data.cidade, data.uf),
      cidade: data.cidade || null,
      uf: data.uf || null,
      gestor_id: data.gestor_id || null,
      status: data.status || 'EM_ANDAMENTO',
      cenario_financeiro: data.cenario_financeiro || 'VALOR_METRO',
      valor_metro: Number(data.valor_metro) || 0,
      fator_financeiro: Number(data.fator_financeiro) || 0,
      diametro_furo_mm: Number(data.diametro_furo_mm) || 0,
      valor_total_fechado: Number(data.valor_total_fechado) || 0,
      metragem_prevista_total: Number(data.metragem_prevista_total) || 1000,
      min_fotos_registro: Number(data.min_fotos_registro) || 2,
      tipo_meta: data.tipo_meta || 'DIARIA',
      meta_metros: Number(data.meta_metros) || 100
    };

    const { data: created, error } = await supabase.from('tecnodrill_servicos')
      .insert(supabasePayload).select().single();
    if (error || !created) throw new Error(error?.code === '23505'
      ? 'O código desta obra já existe. Atualize a lista e tente novamente.'
      : 'Não foi possível salvar a obra. Verifique sua sessão e tente novamente.');
    const createdServico = {
          ...created,
          descricao: cleanDesc,
          tipo_servico: data.tipo_servico || 'TELECOM',
          categoria: data.categoria === 'VISTORIA' ? 'VISTORIA' : 'OBRA',
          gestor_nome: data.gestor_nome || undefined,
          min_fotos_registro: Number(data.min_fotos_registro) || 2,
          os_obrigatoria: !!data.os_obrigatoria,
          logo_cliente: data.logo_cliente || undefined,
          logo_escala: data.logo_escala ? Number(data.logo_escala) : 1.0,
          custo_metro: Number(data.custo_metro) || 0,
          custo_equipe_diario: Number(data.custo_equipe_diario) || 0,
          custo_combustivel_diario: Number(data.custo_combustivel_diario) || 0,
          custo_equipamento_diario: Number(data.custo_equipamento_diario) || 0,
          custo_outros_diario: Number(data.custo_outros_diario) || 0,
          navegador_id: data.navegador_id,
          navegador_nome: data.navegador_nome,
          operador_id: data.operador_id,
          operador_nome: data.operador_nome,
          tabela_diametros: data.tabela_diametros
        };

    const { error: furoError } = await supabase.from('tecnodrill_furos').insert({
      servico_id: servicoId,
      navegador_id: data.navegador_id || null,
      navegador_nome: data.navegador_nome || 'Navegador',
      operador_id: data.operador_id || null,
      operador_nome: data.operador_nome || 'Operador',
      status: 'EM_EXECUCAO'
    });
    if (furoError) throw new Error('A obra foi salva, mas o furo inicial não foi criado. Abra a obra para adicionar o furo; não cadastre a obra novamente.');

    return createdServico;
  }

  public static async updateServico(id: string, data: Partial<Servico>): Promise<Servico> {
    const supabasePayload: any = {};
    if (data.nome !== undefined) supabasePayload.nome = data.nome.toUpperCase().trim();
    if (data.cliente !== undefined) supabasePayload.cliente = data.cliente.trim();
    if (data.local !== undefined) supabasePayload.local = sanitizeLocalidade(data.local, data.cidade, data.uf);
    if (data.cidade !== undefined) supabasePayload.cidade = data.cidade || null;
    if (data.uf !== undefined) supabasePayload.uf = data.uf || null;
    if (data.projeto !== undefined) supabasePayload.projeto = data.projeto || null;
    if (data.obra !== undefined) supabasePayload.obra = data.obra || null;
    if (data.centro_custo !== undefined) supabasePayload.centro_custo = data.centro_custo || null;
    if (data.gestor_id !== undefined) supabasePayload.gestor_id = data.gestor_id || null;
    if (data.status !== undefined) supabasePayload.status = data.status;
    if (data.cenario_financeiro !== undefined) supabasePayload.cenario_financeiro = data.cenario_financeiro;
    if (data.valor_metro !== undefined) supabasePayload.valor_metro = Number(data.valor_metro) || 0;
    if (data.fator_financeiro !== undefined) supabasePayload.fator_financeiro = Number(data.fator_financeiro) || 0;
    if (data.diametro_furo_mm !== undefined) supabasePayload.diametro_furo_mm = Number(data.diametro_furo_mm) || 0;
    if (data.valor_total_fechado !== undefined) supabasePayload.valor_total_fechado = Number(data.valor_total_fechado) || 0;
    if (data.metragem_prevista_total !== undefined) supabasePayload.metragem_prevista_total = Number(data.metragem_prevista_total) || 1000;
    if (data.tipo_meta !== undefined) supabasePayload.tipo_meta = data.tipo_meta || 'DIARIA';
    if (data.meta_metros !== undefined) supabasePayload.meta_metros = Number(data.meta_metros) || 100;
    if (data.min_fotos_registro !== undefined) supabasePayload.min_fotos_registro = Number(data.min_fotos_registro) || 2;
    supabasePayload.atualizado_em = new Date().toISOString();

    let cleanDesc = '';
    let existingMeta: ServicoMetaTag = {};

    if (data.descricao !== undefined) {
      const parsed = parseServicoDescricao(data.descricao);
      cleanDesc = parsed.descricao;
      existingMeta = parsed.meta;
    } else {
      try {
        const { data: currentRecord } = await supabase
          .from('tecnodrill_servicos')
          .select('descricao')
          .eq('id', id)
          .single();
        if (currentRecord?.descricao) {
          const parsed = parseServicoDescricao(currentRecord.descricao);
          cleanDesc = parsed.descricao;
          existingMeta = parsed.meta;
        }
      } catch (_) {}
    }

    const categoriaFinal = data.categoria !== undefined ? data.categoria : existingMeta.categoria;
    const metaToSave: ServicoMetaTag = {
      tipo_servico: data.tipo_servico || existingMeta.tipo_servico || 'TELECOM',
      ...(categoriaFinal === 'VISTORIA' ? { categoria: 'VISTORIA' as const } : {}),
      min_fotos_registro: data.min_fotos_registro !== undefined ? Number(data.min_fotos_registro) : (existingMeta.min_fotos_registro || 2),
      os_obrigatoria: data.os_obrigatoria !== undefined ? !!data.os_obrigatoria : (existingMeta.os_obrigatoria ?? false),
      logo_cliente: data.logo_cliente !== undefined ? (data.logo_cliente || undefined) : existingMeta.logo_cliente,
      logo_escala: data.logo_escala !== undefined ? Number(data.logo_escala) : (existingMeta.logo_escala || 1.0),
      custo_metro: data.custo_metro !== undefined ? Number(data.custo_metro) : (existingMeta.custo_metro || 0),
      custo_equipe_diario: data.custo_equipe_diario !== undefined ? Number(data.custo_equipe_diario) : (existingMeta.custo_equipe_diario || 0),
      custo_combustivel_diario: data.custo_combustivel_diario !== undefined ? Number(data.custo_combustivel_diario) : (existingMeta.custo_combustivel_diario || 0),
      custo_equipamento_diario: data.custo_equipamento_diario !== undefined ? Number(data.custo_equipamento_diario) : (existingMeta.custo_equipamento_diario || 0),
      custo_outros_diario: data.custo_outros_diario !== undefined ? Number(data.custo_outros_diario) : (existingMeta.custo_outros_diario || 0),
      navegadores: data.navegadores !== undefined ? data.navegadores : (existingMeta.navegadores || []),
      operadores: data.operadores !== undefined ? data.operadores : (existingMeta.operadores || []),
      projetos: data.projetos !== undefined ? data.projetos : (existingMeta.projetos || []),
      auxiliares: data.auxiliares !== undefined ? data.auxiliares : (existingMeta.auxiliares || []),
      tabela_diametros: data.tabela_diametros !== undefined ? data.tabela_diametros : existingMeta.tabela_diametros,
      gestor_nome: data.gestor_nome !== undefined ? (data.gestor_nome || undefined) : existingMeta.gestor_nome
    };
    supabasePayload.descricao = buildServicoDescricao(cleanDesc, metaToSave);

    let updatedServico: any = null;

    // 1. Atualiza tecnodrill_servicos com colunas que existem no schema
    try {
      const { data: updated, error } = await supabase
        .from('tecnodrill_servicos')
        .update(supabasePayload)
        .eq('id', id)
        .select()
        .single();

      if (!error && updated) {
        updatedServico = {
          ...updated,
          descricao: cleanDesc,
          tipo_servico: metaToSave.tipo_servico,
          categoria: metaToSave.categoria === 'VISTORIA' ? 'VISTORIA' : 'OBRA',
          gestor_nome: metaToSave.gestor_nome,
          min_fotos_registro: metaToSave.min_fotos_registro,
          os_obrigatoria: metaToSave.os_obrigatoria,
          custo_metro: metaToSave.custo_metro,
          custo_equipe_diario: metaToSave.custo_equipe_diario,
          custo_combustivel_diario: metaToSave.custo_combustivel_diario,
          custo_equipamento_diario: metaToSave.custo_equipamento_diario,
          custo_outros_diario: metaToSave.custo_outros_diario,
          logo_cliente: metaToSave.logo_cliente,
          logo_escala: metaToSave.logo_escala,
          navegador_id: data.navegador_id !== undefined ? data.navegador_id : updated.navegador_id,
          navegador_nome: data.navegador_nome !== undefined ? data.navegador_nome : updated.navegador_nome,
          navegadores: metaToSave.navegadores || [],
          operador_id: data.operador_id !== undefined ? data.operador_id : updated.operador_id,
          operador_nome: data.operador_nome !== undefined ? data.operador_nome : updated.operador_nome,
          tabela_diametros: metaToSave.tabela_diametros,
          operadores: metaToSave.operadores || [],
          projetos: metaToSave.projetos || [],
          auxiliares: metaToSave.auxiliares || []
        };
      } else if (error) {
        console.error('[Supabase updateServico error]:', error);
      }
    } catch (err) {
      console.warn('[Supabase updateServico catch]:', err);
    }

    // 2. Atualizar todos os furos associados para manter a equipe sincronizada
    if (data.navegador_id !== undefined || data.navegador_nome !== undefined || data.operador_id !== undefined || data.operador_nome !== undefined) {
      try {
        const { data: furosExistentes } = await supabase
          .from('tecnodrill_furos')
          .select('id')
          .eq('servico_id', id);

        const furoTeam = {
          navegador_id: data.navegador_id || null,
          navegador_nome: data.navegador_nome || null,
          operador_id: data.operador_id || null,
          operador_nome: data.operador_nome
        };

        if (furosExistentes && furosExistentes.length > 0) {
          await supabase
            .from('tecnodrill_furos')
            .update(furoTeam)
            .eq('servico_id', id);
        } else {
          await supabase
            .from('tecnodrill_furos')
            .insert({
              servico_id: id,
              ...furoTeam,
              status: 'EM_EXECUCAO'
            });
        }
      } catch (err) {
        console.warn('[Supabase updateFuros team]:', err);
      }
    }

    // 3. Sincronizar na API backend local
    try {
      const res = await fetch(`/api/servicos/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      if (res.ok && !updatedServico) {
        updatedServico = await res.json();
      }
    } catch (_) {}

    if (!updatedServico) {
      updatedServico = { id, ...data };
    }

    return updatedServico;
  }

  /**
   * Extrai e normaliza a lista de membros a partir dos metadados ou do campo de texto com barras (/)
   */
  private static extractTeamMembers(
    explicitList?: Array<{ id: string; nome: string }>,
    singleId?: string | null,
    combinedName?: string | null
  ): Array<{ id: string; nome: string }> {
    if (explicitList && explicitList.length > 0) {
      return explicitList
        .map(item => ({ id: item.id || `custom_${item.nome}`, nome: item.nome.trim() }))
        .filter(item => Boolean(item.nome));
    }
    if (!combinedName || !combinedName.trim()) return [];
    const parts = combinedName.split(/\s*\/\s*/).map(p => p.trim()).filter(Boolean);
    return parts.map((nome, idx) => ({
      id: idx === 0 && singleId ? singleId : `member_${nome.replace(/\s+/g, '_')}`,
      nome
    }));
  }

  /**
   * Guarda no histórico quem entrou ou saiu da equipe de uma obra (para não perder a participação).
   */
  private static async registrarMovimentoEquipe(
    servico: Servico,
    membro: { id?: string; nome: string },
    funcao: string,
    tipo: 'ENTRADA' | 'SAIDA'
  ): Promise<void> {
    try {
      await supabase.from('tecnodrill_logs').insert({
        usuario_id: this.getUsuarioAtual()?.id || null,
        acao: tipo === 'ENTRADA' ? 'EQUIPE_ENTRADA' : 'EQUIPE_SAIDA',
        detalhes: JSON.stringify({
          servico_id: servico.id,
          servico_nome: servico.nome,
          membro_id: membro.id || null,
          membro_nome: membro.nome.trim(),
          funcao,
          feito_por: this.getUsuarioAtual()?.nome || null
        })
      });
    } catch (err) {
      console.warn('[historico equipe] não foi possível registrar o movimento:', err);
    }
  }

  /** Histórico de entradas e saídas das equipes das obras. */
  public static async getMovimentosEquipe(): Promise<Array<{
    tipo: 'ENTRADA' | 'SAIDA'; data: string; servico_id: string; servico_nome: string;
    membro_id: string | null; membro_nome: string; funcao: string; feito_por: string | null;
  }>> {
    const { data, error } = await supabase
      .from('tecnodrill_logs')
      .select('acao, detalhes, criado_em')
      .in('acao', ['EQUIPE_ENTRADA', 'EQUIPE_SAIDA'])
      .order('criado_em', { ascending: false });
    if (error) throw new Error('Não foi possível carregar o histórico das equipes.');
    return (data || []).flatMap((row: any) => {
      try {
        const d = typeof row.detalhes === 'string' ? JSON.parse(row.detalhes) : (row.detalhes || {});
        return [{
          tipo: row.acao === 'EQUIPE_ENTRADA' ? 'ENTRADA' as const : 'SAIDA' as const,
          data: row.criado_em,
          servico_id: d.servico_id,
          servico_nome: d.servico_nome || 'Obra',
          membro_id: d.membro_id || null,
          membro_nome: d.membro_nome || '',
          funcao: d.funcao || '',
          feito_por: d.feito_por || null
        }];
      } catch { return []; }
    });
  }

  /**
   * Adiciona um novo operador ou navegador à equipe da obra sem substituir os atuais (apenas acrescenta)
   */
  public static async addEquipeMembro(
    servicoId: string, 
    membro: { id?: string; nome: string; perfil?: 'NAVEGADOR' | 'OPERADOR'; cargo?: 'NAVEGADOR' | 'OPERADOR' }
  ): Promise<Servico> {
    const s = await this.getServico(servicoId);
    const { meta, descricao: cleanDesc } = parseServicoDescricao(s.descricao);
    
    let novosNavs = this.extractTeamMembers(meta.navegadores || s.navegadores, s.navegador_id, s.navegador_nome);
    let novosOps = this.extractTeamMembers(meta.operadores || s.operadores, s.operador_id, s.operador_nome);

    const funcao = membro.perfil || membro.cargo;
    const membroId = membro.id || `custom_${Date.now()}`;
    const cleanNome = membro.nome.trim();

    if (funcao === 'NAVEGADOR') {
      if (!novosNavs.some(n => (membro.id && n.id === membro.id) || n.nome.toLowerCase() === cleanNome.toLowerCase())) {
        novosNavs.push({ id: membroId, nome: cleanNome });
      }
    } else if (funcao === 'OPERADOR') {
      if (!novosOps.some(o => (membro.id && o.id === membro.id) || o.nome.toLowerCase() === cleanNome.toLowerCase())) {
        novosOps.push({ id: membroId, nome: cleanNome });
      }
    }

    const navNomeFormatted = novosNavs.map(n => n.nome).join(' / ');
    const opNomeFormatted = novosOps.map(o => o.nome).join(' / ');

    const jaEstava = funcao === 'NAVEGADOR'
      ? this.extractTeamMembers(meta.navegadores || s.navegadores, s.navegador_id, s.navegador_nome).length === novosNavs.length
      : this.extractTeamMembers(meta.operadores || s.operadores, s.operador_id, s.operador_nome).length === novosOps.length;
    const atualizado = await this.updateServico(servicoId, {
      descricao: cleanDesc,
      navegadores: novosNavs,
      operadores: novosOps,
      navegador_id: novosNavs.length > 0 ? novosNavs[0].id : null,
      navegador_nome: navNomeFormatted,
      operador_id: novosOps.length > 0 ? novosOps[0].id : null,
      operador_nome: opNomeFormatted
    });
    if (!jaEstava && funcao) {
      await this.registrarMovimentoEquipe(s, { id: membroId, nome: cleanNome }, funcao, 'ENTRADA');
    }
    return atualizado;
  }

  /**
   * Remove um operador ou navegador da equipe da obra e sincroniza furos e filtros
   */
  public static async removeEquipeMembro(
    servicoId: string, 
    membro: { id?: string; nome: string; perfil: 'NAVEGADOR' | 'OPERADOR' }
  ): Promise<Servico> {
    const s = await this.getServico(servicoId);
    const { meta, descricao: cleanDesc } = parseServicoDescricao(s.descricao);

    let currentNavs = this.extractTeamMembers(meta.navegadores || s.navegadores, s.navegador_id, s.navegador_nome);
    let currentOps = this.extractTeamMembers(meta.operadores || s.operadores, s.operador_id, s.operador_nome);

    const normTarget = membro.nome.toLowerCase().trim();

    if (membro.perfil === 'NAVEGADOR') {
      currentNavs = currentNavs.filter(n => {
        if (membro.id && n.id && n.id === membro.id) return false;
        if (n.nome.toLowerCase().trim() === normTarget) return false;
        return true;
      });
    } else if (membro.perfil === 'OPERADOR') {
      currentOps = currentOps.filter(o => {
        if (membro.id && o.id && o.id === membro.id) return false;
        if (o.nome.toLowerCase().trim() === normTarget) return false;
        return true;
      });
    }

    const navNomeFormatted = currentNavs.map(n => n.nome).join(' / ');
    const opNomeFormatted = currentOps.map(o => o.nome).join(' / ');

    const atualizado = await this.updateServico(servicoId, {
      descricao: cleanDesc,
      navegadores: currentNavs,
      operadores: currentOps,
      navegador_id: currentNavs.length > 0 ? currentNavs[0].id : null,
      navegador_nome: navNomeFormatted || null,
      operador_id: currentOps.length > 0 ? currentOps[0].id : null,
      operador_nome: opNomeFormatted || null
    });
    await this.registrarMovimentoEquipe(s, membro, membro.perfil, 'SAIDA');
    return atualizado;
  }

  /**
   * Libera ou retira o acesso de um usuário do perfil Projetos a esta obra (somente visualização).
   */
  public static async setAcessoProjetos(
    servicoId: string,
    usuario: { id: string; nome: string },
    liberar: boolean
  ): Promise<Servico> {
    const s = await this.getServico(servicoId);
    const atual = (s.projetos || []).filter(p => p && p.id);
    const semEle = atual.filter(p => p.id !== usuario.id);
    const novaLista = liberar ? [...semEle, { id: usuario.id, nome: usuario.nome.trim() }] : semEle;
    const atualizado = await this.updateServico(servicoId, { projetos: novaLista });
    await this.registrarMovimentoEquipe(s, usuario, 'PROJETOS', liberar ? 'ENTRADA' : 'SAIDA');
    return atualizado;
  }

  /**
   * Aloca ou retira um auxiliar da obra. Auxiliar não acessa o app: serve só para o gestor acompanhar.
   * Pode ser um usuário cadastrado (perfil Auxiliar) ou um nome digitado.
   */
  public static async setAuxiliarObra(
    servicoId: string,
    auxiliar: { id?: string; nome: string },
    alocar: boolean
  ): Promise<Servico> {
    const s = await this.getServico(servicoId);
    const nome = auxiliar.nome.trim();
    const mesmo = (a: { id: string; nome: string }) =>
      (auxiliar.id && a.id === auxiliar.id) || a.nome.trim().toLowerCase() === nome.toLowerCase();
    const atual = (s.auxiliares || []).filter(a => a && a.nome);
    const semEle = atual.filter(a => !mesmo(a));
    const registro = { id: auxiliar.id || atual.find(mesmo)?.id || `aux_${Date.now()}`, nome };
    const novaLista = alocar ? [...semEle, registro] : semEle;
    const atualizado = await this.updateServico(servicoId, { auxiliares: novaLista });
    await this.registrarMovimentoEquipe(s, registro, 'AUXILIAR', alocar ? 'ENTRADA' : 'SAIDA');
    return atualizado;
  }

  public static async deleteServico(id: string): Promise<{ success: boolean }> {
    const { error } = await supabase.from('tecnodrill_servicos').delete().eq('id', id);
    if (error) throw new Error('Erro ao excluir serviço.');
    return { success: true };
  }

  // ============================================================================
  // FUROS & BARRAS
  // ============================================================================
  public static async getFuros(servicoId?: string): Promise<Furo[]> {
    if (semConexao()) {
      const cached = await OfflineDatabase.getCachedFuros(servicoId);
      if (cached && cached.length > 0) return cached;
    }

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        let query = supabase.from('tecnodrill_furos').select('*').order('criado_em', { ascending: true });
        if (servicoId) query = query.eq('servico_id', servicoId);

        const { data, error } = await query;
        if (error) {
          console.warn(`[getFuros attempt ${attempt} error]:`, error);
          if (attempt < 3) {
            await new Promise(r => setTimeout(r, 600 * attempt));
            continue;
          }
          const cached = await OfflineDatabase.getCachedFuros(servicoId);
          if (cached && cached.length > 0) return cached;
          return [];
        }
        const mapped = (data || []).map((f: any) => ({
          id: f.id,
          servico_id: f.servico_id,
          data_furo: f.data_furo,
          navegador_nome: f.navegador_nome || '',
          operador_nome: f.operador_nome || '',
          tubo_aplicado: f.tubo_aplicado || '',
          diametro_furo: f.diametro_furo || '',
          comprimento_furo: Number(f.comprimento_furo) || 0,
          tipo_perfuracao: f.tipo_perfuracao || [],
          utilizacao_tubo: f.utilizacao_tubo || [],
          hora_inicio_furo: f.hora_inicio_furo || '',
          hora_fim_furo: f.hora_fim_furo || '',
          status: f.status || 'EM_EXECUCAO',
          barras: []
        }));
        OfflineDatabase.cacheFuros(mapped).catch(() => {});
        return mapped;
      } catch (err) {
        console.warn(`[getFuros attempt ${attempt} catch]:`, err);
        if (attempt < 3) {
          await new Promise(r => setTimeout(r, 600 * attempt));
        }
      }
    }
    const cachedFallback = await OfflineDatabase.getCachedFuros(servicoId);
    if (cachedFallback && cachedFallback.length > 0) return cachedFallback;
    return [];
  }

  public static async getFuro(id: string): Promise<Furo> {
    const { data: f, error } = await supabase
      .from('tecnodrill_furos')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !f) throw new Error('Furo não encontrado.');

    const barras = await this.getBarras(id);

    return {
      id: f.id,
      servico_id: f.servico_id,
      data_furo: f.data_furo,
      navegador_nome: f.navegador_nome || '',
      operador_nome: f.operador_nome || '',
      tubo_aplicado: f.tubo_aplicado || '',
      diametro_furo: f.diametro_furo || '',
      comprimento_furo: Number(f.comprimento_furo) || 0,
      tipo_perfuracao: f.tipo_perfuracao || [],
      utilizacao_tubo: f.utilizacao_tubo || [],
      hora_inicio_furo: f.hora_inicio_furo || '',
      hora_fim_furo: f.hora_fim_furo || '',
      status: f.status || 'EM_EXECUCAO',
      barras
    };
  }

  public static async createFuro(data: Partial<Furo>): Promise<Furo> {
    const { data: created, error } = await supabase
      .from('tecnodrill_furos')
      .insert(data)
      .select()
      .single();

    if (error) throw new Error('Erro ao criar registro de furo.');
    return created;
  }

  public static async updateFuro(id: string, data: Partial<Furo>): Promise<Furo> {
    const { data: updated, error } = await supabase
      .from('tecnodrill_furos')
      .update(data)
      .eq('id', id)
      .select()
      .single();

    if (error) throw new Error('Erro ao atualizar registro de furo.');
    return updated;
  }

  private static mapRawBarra(b: any, includePhotos = true): Barra {
    const { observacao: cleanObs, meta } = parseBarraObservacao(b.observacao);
    const allFotos = includePhotos
      ? ((b.fotos && b.fotos.length > 0)
          ? b.fotos
          : (meta.fotos && meta.fotos.length > 0 ? meta.fotos : (b.foto_url ? [b.foto_url] : [])))
      : [];
    const isCaixa = b.tipo_registro === 'CAIXA' || meta.tipo_registro === 'CAIXA' || Boolean(b.tem_caixa && !b.diametro && !meta.diametro && !meta.tipo_cabo && !b.tipo_registro && !meta.tipo_registro);
    const metrosValor = isCaixa ? 0 : (b.metros !== undefined && b.metros !== null ? Number(b.metros) : 3);
    return {
      id: b.id,
      furo_id: b.furo_id,
      numero_barra: b.numero_barra,
      tipo_registro: isCaixa ? 'CAIXA' : (b.tipo_registro || meta.tipo_registro || 'CANALIZACAO'),
      metros: metrosValor,
      metros_acumulados: Number(b.metros_acumulados) || 0,
      diametro: isCaixa ? '' : (b.diametro || meta.diametro || ''),
      tipo_cabo: isCaixa ? '' : (b.tipo_cabo || meta.tipo_cabo || ''),
      numero_os: b.numero_os || meta.numero_os || '',
      tem_caixa: isCaixa || Boolean(b.tem_caixa),
      angulo_pitch: b.angulo_pitch || '',
      profundidade_cm: Number(b.profundidade_cm) || 0,
      distancia_pista_cm: Number(b.distancia_pista_cm) || 0,
      foto_url: includePhotos ? (b.foto_url || (allFotos.length > 0 ? allFotos[0] : '')) : '',
      fotos: allFotos,
      latitude: b.latitude ? Number(b.latitude) : undefined,
      longitude: b.longitude ? Number(b.longitude) : undefined,
      endereco: (b as any).endereco || meta.endereco || undefined,
      observacao: cleanObs,
      horario_registro: b.horario_registro,
      registrado_por: b.registrado_por || meta.registrado_por_id || undefined,
      registrado_por_nome: meta.registrado_por_nome || undefined,
      mes_referencia: meta.mes_referencia || (b.horario_registro ? dataBR(b.horario_registro).slice(0, 7) : undefined),
      data_referencia: meta.data_referencia || (b.horario_registro ? dataBR(b.horario_registro) : undefined),
      data_registro: meta.data_referencia || (b.horario_registro ? dataBR(b.horario_registro) : undefined),
      created_at: b.horario_registro,
      atualizado_em: meta.atualizado_em,
      atualizado_por_nome: meta.atualizado_por_nome,
      atualizado_por_id: meta.atualizado_por_id
    };
  }

  public static async getBarrasAnalitico(furoId: string): Promise<Barra[]> {
    if (semConexao()) {
      const cached = await OfflineDatabase.getCachedBarras(furoId);
      if (cached && cached.length > 0) return cached;
    }

    const { data, error } = await supabase
      .from('tecnodrill_barras')
      .select('id, furo_id, numero_barra, tipo_registro, metros, metros_acumulados, diametro, numero_os, tem_caixa, angulo_pitch, profundidade_cm, distancia_pista_cm, latitude, longitude, endereco, observacao, horario_registro, registrado_por')
      .eq('furo_id', furoId)
      .order('numero_barra', { ascending: true });

    if (error) {
      const cached = await OfflineDatabase.getCachedBarras(furoId);
      if (cached && cached.length > 0) return cached;
      return [];
    }

    return (data || []).map((b: any) => this.mapRawBarra(b, false));
  }

  /**
   * Carrega em lote (poucas consultas) todos os furos e registros visíveis ao usuário, sem fotos.
   * Usado pelas telas analíticas (Produção, Metas), que antes faziam uma consulta por furo, em fila.
   * Retorna null quando não for possível (offline ou erro), para a tela usar o caminho antigo.
   */
  public static async getFurosEBarrasAnalitico(): Promise<{ furos: Furo[]; barras: Barra[] } | null> {
    if (semConexao()) return null;
    const PAGE = 1000;
    const fetchAll = async (table: string, columns: string, order: string) => {
      const rows: any[] = [];
      for (let from = 0; from < 50000; from += PAGE) {
        const { data, error } = await supabase.from(table).select(columns).order(order, { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE - 1);
        if (error) throw error;
        rows.push(...(data || []));
        if (!data || data.length < PAGE) break;
      }
      return rows;
    };
    try {
      const [rawFuros, rawBarras] = await Promise.all([
        fetchAll('tecnodrill_furos', 'id, servico_id, data_furo, status', 'criado_em'),
        fetchAll('tecnodrill_barras', 'id, furo_id, numero_barra, tipo_registro, metros, metros_acumulados, diametro, numero_os, tem_caixa, angulo_pitch, profundidade_cm, distancia_pista_cm, latitude, longitude, endereco, observacao, horario_registro, registrado_por', 'numero_barra')
      ]);
      const furos = rawFuros.map((f: any) => ({ id: f.id, servico_id: f.servico_id, data_furo: f.data_furo, status: f.status || 'EM_EXECUCAO', barras: [] } as unknown as Furo));
      const barras = rawBarras.map((b: any) => this.mapRawBarra(b, false));
      return { furos, barras };
    } catch (err) {
      console.warn('[getFurosEBarrasAnalitico] falhou, usando carregamento por furo:', err);
      return null;
    }
  }

  public static async getBarras(furoId: string): Promise<Barra[]> {
    if (semConexao()) {
      const cached = await OfflineDatabase.getCachedBarras(furoId);
      if (cached && cached.length > 0) return cached;
    }

    // Registros cuja foto ficou em Base64 no banco (upload falhou no campo) NÃO são baixados com a foto:
    // cada um pesa megabytes e travava a abertura da obra. Eles vêm sem a foto e são reparados em segundo plano.
    const [comUrl, pendentes] = await Promise.all([
      supabase
        .from('tecnodrill_barras')
        .select('*')
        .eq('furo_id', furoId)
        .or('foto_url.is.null,foto_url.not.like."data:*"')
        .order('numero_barra', { ascending: true }),
      supabase
        .from('tecnodrill_barras')
        .select(this.barraCamposSemFoto)
        .eq('furo_id', furoId)
        .like('foto_url', 'data:%')
        .order('numero_barra', { ascending: true })
    ]);
    const error = comUrl.error || pendentes.error;

    if (error) {
      const cached = await OfflineDatabase.getCachedBarras(furoId);
      if (cached && cached.length > 0) return cached;
      return [];
    }

    const idsPendentes = new Set<string>(((pendentes.data as any[]) || []).map((b: any) => b.id));
    const rawBarras: any[] = [
      ...((comUrl.data as any[]) || []),
      ...((pendentes.data as any[]) || []).map((b: any) => ({ ...b, foto_url: null, fotos: null }))
    ].sort((a, b) => (Number(a.numero_barra) || 0) - (Number(b.numero_barra) || 0));
    if (idsPendentes.size > 0) {
      this.repararFotosPendentes(furoId, Array.from(idsPendentes)).catch(() => {});
    }
    let needsRecalculation = false;
    for (const b of rawBarras) {
      const { meta } = parseBarraObservacao(b.observacao);
      const isCaixa = b.tipo_registro === 'CAIXA' || meta.tipo_registro === 'CAIXA' || Boolean(b.tem_caixa && !b.diametro && !meta.diametro);
      if (isCaixa && (Number(b.metros) > 0 || b.metros === null || b.metros === undefined)) {
        needsRecalculation = true;
        break;
      }
    }

    const gestor = isPerfilGestao(this.getUsuarioAtual()?.perfil);
    if (needsRecalculation && gestor) {
      return await this.resequenceBarras(furoId);
    }

    const parsedBarras = (await withPrivatePhotos(rawBarras.map((b: any) => this.mapRawBarra(b, true))))
      .map(b => (idsPendentes.has(b.id) ? { ...b, foto_pendente: true } : b));
    OfflineDatabase.cacheBarras(furoId, parsedBarras).catch(() => {});
    return parsedBarras;
  }

  private static readonly barraCamposSemFoto = 'id, furo_id, numero_barra, tipo_registro, metros, metros_acumulados, diametro, numero_os, tem_caixa, angulo_pitch, profundidade_cm, distancia_pista_cm, latitude, longitude, endereco, observacao, horario_registro, registrado_por';
  private static readonly reparosEmAndamento = new Set<string>();

  /**
   * Envia para o Storage as fotos que ficaram em Base64 no banco e troca pelo link.
   * Roda em segundo plano, um registro por vez, e avisa a tela quando termina.
   */
  private static async repararFotosPendentes(furoId: string, ids: string[]): Promise<void> {
    if (semConexao()) return;
    if (this.reparosEmAndamento.has(furoId)) return;
    this.reparosEmAndamento.add(furoId);
    let reparados = 0;
    try {
      for (const id of ids) {
        try {
          const { data: row } = await supabase
            .from('tecnodrill_barras')
            .select('id, furo_id, numero_barra, foto_url, fotos')
            .eq('id', id)
            .single();
          if (!row) continue;
          const enviados = new Map<string, string>();
          const enviar = async (f: string, nome: string): Promise<string> => {
            if (!enviados.has(f)) enviados.set(f, await this.uploadFoto(f, furoId, nome));
            return enviados.get(f) as string;
          };
          const originais: any[] = Array.isArray((row as any).fotos) ? (row as any).fotos : [];
          const fotos: string[] = [];
          for (let i = 0; i < originais.length; i++) {
            const f = originais[i];
            fotos.push(typeof f === 'string' && f.startsWith('data:image') ? await enviar(f, `barra_${(row as any).numero_barra}_sub_${i}`) : f);
          }
          let principal: string = (row as any).foto_url || '';
          if (principal.startsWith('data:image')) principal = await enviar(principal, `barra_${(row as any).numero_barra}`);
          // Só grava se TODAS as fotos subiram (nunca troca foto boa por nada)
          if (principal.startsWith('data:') || fotos.some(f => typeof f === 'string' && f.startsWith('data:'))) continue;
          const patch: any = { foto_url: principal || null };
          if (originais.length > 0) patch.fotos = fotos;
          const { data: upd, error: updErr } = await supabase.from('tecnodrill_barras').update(patch).eq('id', id).select('id');
          if (!updErr && upd && upd.length === 1) reparados++;
        } catch (e) {
          console.warn('[Reparo de foto]:', e);
        }
      }
    } finally {
      this.reparosEmAndamento.delete(furoId);
    }
    if (reparados > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tecnodrill:fotos-reparadas', { detail: { furoId } }));
    }
  }

  public static async resequenceBarras(furoId: string): Promise<Barra[]> {
    if (!isPerfilGestao(this.getUsuarioAtual()?.perfil)) return this.getBarras(furoId);
    const { data: existing, error } = await supabase
      .from('tecnodrill_barras')
      .select('*')
      .eq('furo_id', furoId)
      .order('horario_registro', { ascending: true });

    if (error || !existing) return [];

    let runningTotal = 0;
    const updatedList: Barra[] = [];

    for (let i = 0; i < existing.length; i++) {
      const b = existing[i];
      const newNum = i + 1;
      const { observacao: cleanObs, meta } = parseBarraObservacao(b.observacao);
      const isCaixa = b.tipo_registro === 'CAIXA' || meta.tipo_registro === 'CAIXA' || Boolean(b.tem_caixa && !b.diametro && !meta.diametro);
      const m = isCaixa ? 0 : (b.metros !== undefined && b.metros !== null && !isNaN(Number(b.metros)) ? Number(b.metros) : 3);
      runningTotal += m;

      if (b.numero_barra !== newNum || Number(b.metros_acumulados) !== runningTotal || Number(b.metros) !== m) {
        b.numero_barra = newNum;
        b.metros = m;
        b.metros_acumulados = runningTotal;

        await supabase
          .from('tecnodrill_barras')
          .update({ numero_barra: newNum, metros: m, metros_acumulados: runningTotal })
          .eq('id', b.id);
      }

      const allFotos = (b.fotos && b.fotos.length > 0)
        ? b.fotos
        : (meta.fotos && meta.fotos.length > 0 ? meta.fotos : (b.foto_url ? [b.foto_url] : []));

      updatedList.push({
        id: b.id,
        furo_id: b.furo_id,
        numero_barra: newNum,
        tipo_registro: isCaixa ? 'CAIXA' : (b.tipo_registro || meta.tipo_registro || 'CANALIZACAO'),
        metros: m,
        metros_acumulados: runningTotal,
        diametro: isCaixa ? '' : (b.diametro || meta.diametro || ''),
        numero_os: b.numero_os || meta.numero_os || '',
        tem_caixa: isCaixa || Boolean(b.tem_caixa),
        angulo_pitch: b.angulo_pitch || '',
        profundidade_cm: Number(b.profundidade_cm) || 0,
        distancia_pista_cm: Number(b.distancia_pista_cm) || 0,
        foto_url: b.foto_url || (allFotos.length > 0 ? allFotos[0] : ''),
        fotos: allFotos,
        latitude: b.latitude ? Number(b.latitude) : undefined,
        longitude: b.longitude ? Number(b.longitude) : undefined,
        endereco: (b as any).endereco || meta.endereco || undefined,
        observacao: cleanObs,
        horario_registro: b.horario_registro,
        atualizado_em: meta.atualizado_em,
        atualizado_por_nome: meta.atualizado_por_nome,
        atualizado_por_id: meta.atualizado_por_id
      });
    }

    // Atualizar comprimento total do furo
    await supabase.from('tecnodrill_furos').update({ comprimento_furo: runningTotal }).eq('id', furoId);

    return withPrivatePhotos(updatedList);
  }

  /**
   * Salva um registro de campo sem nunca travar o técnico:
   * - sem sinal (ou servidor sem responder em 4s): guarda no aparelho e envia depois sozinho;
   * - com sinal: envia normalmente; se a rede cair no meio, guarda no aparelho.
   * Erros de regra (ex.: fotos mínimas) continuam aparecendo para o técnico.
   */
  public static async salvarRegistroCampo(furoId: string, data: Partial<Barra>): Promise<{
    barra: Barra;
    celebrarMeta: boolean;
    mensagem: string;
    offline?: boolean;
  }> {
    const guardarNoAparelho = async () => {
      const { OfflineSyncService } = await import('./offlineSync');
      const item = await OfflineSyncService.enqueueBarra(furoId, data);
      const barraLocal = {
        ...data,
        id: item.id,
        furo_id: furoId,
        numero_barra: data.numero_barra || 0,
        metros_acumulados: data.metros_acumulados || 0,
        registrado_por: this.getUsuarioAtual()?.id,
        registrado_por_nome: this.getUsuarioAtual()?.nome,
        horario_registro: new Date().toISOString(),
        foto_pendente: true
      } as Barra;
      return {
        barra: barraLocal,
        celebrarMeta: false,
        mensagem: 'Sem sinal: registro guardado no aparelho. Ele será enviado sozinho quando a conexão voltar.',
        offline: true
      };
    };

    if (semConexao() || !(await testarConexao(SUPABASE_URL, PUBLIC_KEY))) {
      return guardarNoAparelho();
    }
    try {
      return await this.addBarra(furoId, data);
    } catch (err) {
      if (ehErroDeRede(err) || semConexao()) return guardarNoAparelho();
      throw err;
    }
  }

  public static async addBarra(furoId: string, data: Partial<Barra>): Promise<{
    barra: Barra;
    celebrarMeta: boolean;
    mensagem: string;
  }> {
    const creatorId = this.getUsuarioAtual()?.id;
    if (!creatorId) throw new Error('Entre novamente antes de registrar produção.');
    const { data: existingList } = await supabase
      .from('tecnodrill_barras')
      .select('id, metros, metros_acumulados, horario_registro, tem_caixa, observacao, tipo_registro, diametro')
      .eq('furo_id', furoId)
      .order('horario_registro', { ascending: true });

    const currentBarras = existingList || [];
    const nextNum = currentBarras.length + 1;

    const isVistoriaRegistro = data.tipo_registro === 'VISTORIA';
    const isCaixaRegistro = !isVistoriaRegistro && (data.tipo_registro === 'CAIXA' || Boolean(data.tem_caixa && !data.diametro));

    // Metros anteriores: desconsidera registros de caixa
    const metrosAnteriores = currentBarras.reduce((acc: number, b: any) => {
      const { meta } = parseBarraObservacao(b.observacao);
      const isCaixa = b.tipo_registro === 'CAIXA' || meta.tipo_registro === 'CAIXA' || Boolean(b.tem_caixa && !b.diametro && !meta.diametro);
      if (isCaixa) return acc;
      return acc + (b.metros !== undefined && b.metros !== null ? Number(b.metros) : 3);
    }, 0);

    const metrosDesteRegistro = (isCaixaRegistro || isVistoriaRegistro) ? 0 : (data.metros !== undefined && data.metros !== null ? Number(data.metros) : 3);
    const metrosAcumulados = metrosAnteriores + metrosDesteRegistro;

    // 1. Upload das fotos para o Supabase Storage (se vierem em Base64)
    const rawFotos = Array.isArray(data.fotos) && data.fotos.length > 0
      ? data.fotos
      : (data.foto_url ? [data.foto_url] : []);

    // Validação estrita do mínimo de fotos configurado na obra
    try {
      const { data: furoData } = await supabase.from('tecnodrill_furos').select('servico_id').eq('id', furoId).single();
      if (furoData?.servico_id) {
        const { data: servicoData } = await supabase.from('tecnodrill_servicos').select('min_fotos_registro, descricao').eq('id', furoData.servico_id).single();
        if (servicoData) {
          const { meta } = parseServicoDescricao(servicoData.descricao);
          const minExigido = (servicoData.min_fotos_registro !== undefined && servicoData.min_fotos_registro !== null && Number(servicoData.min_fotos_registro) > 0)
            ? Number(servicoData.min_fotos_registro)
            : (Number(meta.min_fotos_registro) || 2);
          const totalFotosValidas = rawFotos.filter(f => f && typeof f === 'string' && f.trim().length > 0).length;
          if (totalFotosValidas < minExigido) {
            throw new Error(`Este serviço exige no mínimo ${minExigido} foto(s) para registrar. Você enviou ${totalFotosValidas}.`);
          }
        }
      }
    } catch (valErr: any) {
      if (valErr?.message?.includes('foto(s) para registrar')) {
        throw valErr;
      }
      console.warn('[Add Barra Validation Warning]:', valErr);
    }

    const uploadedFotos: string[] = [];
    for (let i = 0; i < rawFotos.length; i++) {
      const f = rawFotos[i];
      if (f && f.startsWith('data:image')) {
        const url = await this.uploadFoto(f, furoId, `barra_${nextNum}_sub_${i}`);
        uploadedFotos.push(url);
      } else if (f) {
        uploadedFotos.push(f);
      }
    }

    let mainFotoUrl = data.foto_url || '';
    if (mainFotoUrl && mainFotoUrl.startsWith('data:image')) {
      mainFotoUrl = uploadedFotos.length > 0 ? uploadedFotos[0] : await this.uploadFoto(mainFotoUrl, furoId, `barra_${nextNum}`);
    } else if (!mainFotoUrl && uploadedFotos.length > 0) {
      mainFotoUrl = uploadedFotos[0];
    }

    const usuarioAtual = this.getUsuarioAtual();
    const { observacao: cleanObs } = parseBarraObservacao(data.observacao || '');
    // Data de trabalho sempre no fuso de Brasília (antes usava UTC e jogava registros após 21h para o dia seguinte)
    const defaultDataRef = data.data_referencia || dataBR(data.data_registro || new Date());
    const defaultMesRef = data.mes_referencia || defaultDataRef.slice(0, 7);

    const encodedObs = buildBarraObservacao(cleanObs, {
      tipo_registro: isCaixaRegistro ? 'CAIXA' : (data.tipo_registro || 'CANALIZACAO'),
      diametro: isCaixaRegistro ? '' : (data.diametro || ''),
      tipo_cabo: isCaixaRegistro ? '' : (data.tipo_cabo || ''),
      numero_os: data.numero_os || '',
      fotos: uploadedFotos,
      registrado_por_id: usuarioAtual?.id,
      registrado_por_nome: usuarioAtual?.nome,
      usuario_perfil: usuarioAtual?.perfil,
      mes_referencia: defaultMesRef,
      data_referencia: defaultDataRef,
      endereco: data.endereco || undefined
    });

    const supabaseBarraPayload: any = {
      furo_id: furoId,
      numero_barra: nextNum,
      metros: metrosDesteRegistro,
      metros_acumulados: metrosAcumulados,
      tem_caixa: Boolean(data.tem_caixa || isCaixaRegistro),
      diametro: isCaixaRegistro ? '' : (data.diametro || null),
      numero_os: data.numero_os || null,
      registrado_por: usuarioAtual?.id || null,
      angulo_pitch: data.angulo_pitch || '',
      profundidade_cm: Number(data.profundidade_cm) || 0,
      distancia_pista_cm: Number(data.distancia_pista_cm) || 0,
      foto_url: mainFotoUrl || null,
      fotos: uploadedFotos,
      latitude: data.latitude || null,
      longitude: data.longitude || null,
      observacao: encodedObs,
      // Vistoria: grava o tipo na coluna para nunca entrar em metragem/valores (demais registros seguem como antes)
      ...(isVistoriaRegistro ? { tipo_registro: 'VISTORIA', diametro: null } : {})
    };

    const { data: { user: authenticatedCreator } } = await supabase.auth.getUser();
    if (authenticatedCreator?.id !== creatorId || usuarioAtual?.id !== creatorId) {
      throw new Error('A sessão mudou durante o registro. Entre novamente na conta de origem.');
    }
    let created: any = null;
    const res1 = await supabase
      .from('tecnodrill_barras')
      .insert(supabaseBarraPayload)
      .select()
      .single();

    if (res1.error) {
      console.error('[Add Barra Error]:', res1.error);
      throw new Error('Erro ao salvar apontamento.');
    } else {
      created = {
        ...res1.data,
        diametro: res1.data.diametro || (isCaixaRegistro ? '' : (data.diametro || '')),
        registrado_por: res1.data.registrado_por || usuarioAtual?.id,
        registrado_por_nome: usuarioAtual?.nome,
        mes_referencia: defaultMesRef,
        data_referencia: defaultDataRef,
        endereco: data.endereco || undefined
      };
    }

    // O trigger do banco calcula o total com todos os registros, inclusive os de outros autores.

    // Validação estrita e precisa de Meta Diária / Semanal
    let metaAtingidaAgora = false;
    try {
      const { data: furoData } = await supabase.from('tecnodrill_furos').select('servico_id').eq('id', furoId).single();
      if (furoData) {
        const { data: servicoData } = await supabase.from('tecnodrill_servicos').select('*').eq('id', furoData.servico_id).single();
        if (servicoData && Number(servicoData.meta_metros) > 0 && !isCaixaRegistro && !isVistoriaRegistro) {
          const metaValor = Number(servicoData.meta_metros);
          const tipoMeta = servicoData.tipo_meta || 'DIARIA';
          const hojeStr = hojeBR();
          const seteDiasAtras = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

          const { data: furosDoServico } = await supabase.from('tecnodrill_furos').select('id').eq('servico_id', servicoData.id);
          const fIds = (furosDoServico || []).map((f: any) => f.id);

          let metrosPeriodoAntes = 0;
          if (fIds.length > 0) {
            const { data: todasBarras } = await supabase.from('tecnodrill_barras').select('id, metros, horario_registro, tem_caixa, observacao, tipo_registro, diametro').in('furo_id', fIds);
            for (const b of (todasBarras || [])) {
              if (b.id === created.id) continue;
              if (isRegistroVistoria(b)) continue;
              const { meta } = parseBarraObservacao(b.observacao);
              const isCaixa = b.tipo_registro === 'CAIXA' || meta.tipo_registro === 'CAIXA' || Boolean(b.tem_caixa && !b.diametro && !meta.diametro);
              if (isCaixa) continue;
              const m = Number(b.metros) || 3;
              const dtStr = b.horario_registro ? dataBR(b.horario_registro) : hojeStr;
              const dtObj = b.horario_registro ? new Date(b.horario_registro) : new Date();

              if (tipoMeta === 'DIARIA' && dtStr === hojeStr) {
                metrosPeriodoAntes += m;
              } else if (tipoMeta === 'SEMANAL' && dtObj >= seteDiasAtras) {
                metrosPeriodoAntes += m;
              }
            }
          }

          const metrosPeriodoDepois = metrosPeriodoAntes + metrosDesteRegistro;
          // Dispara celebração APENAS no momento exato em que a meta é atingida pela primeira vez
          if (metrosPeriodoAntes < metaValor && metrosPeriodoDepois >= metaValor) {
            metaAtingidaAgora = true;
          }
        }
      }
    } catch (_) {}

    const barra: Barra = {
      id: created.id,
      furo_id: created.furo_id,
      numero_barra: created.numero_barra,
      registrado_por: created.registrado_por || usuarioAtual?.id,
      registrado_por_nome: usuarioAtual?.nome,
      mes_referencia: defaultMesRef,
      data_referencia: defaultDataRef,
      tipo_registro: isCaixaRegistro ? 'CAIXA' : (data.tipo_registro || 'CANALIZACAO'),
      metros: (isCaixaRegistro || isVistoriaRegistro) ? 0 : (created.metros !== undefined && created.metros !== null ? Number(created.metros) : metrosDesteRegistro),
      metros_acumulados: Number(created.metros_acumulados) || metrosAcumulados,
      diametro: isCaixaRegistro ? '' : (data.diametro || ''),
      tipo_cabo: isCaixaRegistro ? '' : (data.tipo_cabo || ''),
      numero_os: data.numero_os || '',
      tem_caixa: Boolean(created.tem_caixa || isCaixaRegistro),
      angulo_pitch: created.angulo_pitch,
      profundidade_cm: Number(created.profundidade_cm) || 0,
      foto_url: created.foto_url || (uploadedFotos.length > 0 ? uploadedFotos[0] : ''),
      fotos: uploadedFotos,
      latitude: created.latitude ? Number(created.latitude) : undefined,
      longitude: created.longitude ? Number(created.longitude) : undefined,
      endereco: created.endereco || data.endereco || undefined,
      observacao: cleanObs,
      horario_registro: created.horario_registro
    };

    const [privateBarra] = await withPrivatePhotos([barra]);
    // Disparar evento para atualização em tempo real sem precisar de reload
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tecnodrill:barra_added', {
        detail: { barra: privateBarra, furoId }
      }));
    }

    return {
      barra: privateBarra,
      celebrarMeta: metaAtingidaAgora,
      mensagem: isCaixaRegistro
        ? `Instalação de Caixa #${nextNum} registrada com sucesso!`
        : `Registro ${nextNum} apontado com sucesso (+${metrosDesteRegistro}m)!`
    };
  }

  public static async deleteBarra(id: string): Promise<{ success: boolean; furoId?: string; remainingBarras?: Barra[] }> {
    let furoId = '';
    try {
      const { data } = await supabase.from('tecnodrill_barras').select('furo_id').eq('id', id).single();
      if (data) furoId = data.furo_id;
    } catch (_) {}

    const { error } = await supabase.from('tecnodrill_barras').delete().eq('id', id);
    if (error) throw new Error('Erro ao excluir registro.');

    let remainingBarras: Barra[] = [];
    if (furoId) {
      remainingBarras = await this.resequenceBarras(furoId);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tecnodrill:barra_deleted', {
        detail: { barraId: id, furoId, remainingBarras }
      }));
    }

    return { success: true, furoId, remainingBarras };
  }

  public static async updateBarra(barraId: string, updates: Partial<Barra>): Promise<Barra> {
    const { data: current, error: fetchErr } = await supabase
      .from('tecnodrill_barras')
      .select('*')
      .eq('id', barraId)
      .single();
    if (fetchErr || !current) throw new Error('Registro não encontrado.');

    const { observacao: cleanObs, meta } = parseBarraObservacao(current.observacao);
    const newMeta: BarraMetaTag = {
      ...meta,
      diametro: updates.diametro !== undefined ? updates.diametro : meta.diametro,
      tipo_cabo: updates.tipo_cabo !== undefined ? updates.tipo_cabo : meta.tipo_cabo,
      numero_os: updates.numero_os !== undefined ? updates.numero_os : meta.numero_os,
      mes_referencia: updates.mes_referencia !== undefined ? updates.mes_referencia : meta.mes_referencia,
      data_referencia: updates.data_referencia !== undefined ? updates.data_referencia : meta.data_referencia,
      registrado_por_id: updates.registrado_por !== undefined ? updates.registrado_por : meta.registrado_por_id,
      registrado_por_nome: updates.registrado_por_nome !== undefined ? updates.registrado_por_nome : meta.registrado_por_nome,
      endereco: updates.endereco !== undefined ? updates.endereco : meta.endereco,
      atualizado_em: updates.atualizado_em !== undefined ? updates.atualizado_em : meta.atualizado_em,
      atualizado_por_nome: updates.atualizado_por_nome !== undefined ? updates.atualizado_por_nome : meta.atualizado_por_nome,
      atualizado_por_id: updates.atualizado_por_id !== undefined ? updates.atualizado_por_id : meta.atualizado_por_id
    };

    const encodedObs = buildBarraObservacao(updates.observacao !== undefined ? updates.observacao : cleanObs, newMeta);
    
    const dbPayload: any = {
      observacao: encodedObs
    };
    if (updates.diametro !== undefined) dbPayload.diametro = updates.diametro;
    if (updates.metros !== undefined) dbPayload.metros = updates.metros;
    if (updates.numero_os !== undefined) dbPayload.numero_os = updates.numero_os;
    if (updates.registrado_por !== undefined) dbPayload.registrado_por = updates.registrado_por;

    const { data: updated, error: updateErr } = await supabase
      .from('tecnodrill_barras')
      .update(dbPayload)
      .eq('id', barraId)
      .select()
      .single();

    if (updateErr) throw new Error(updateErr.message || 'Erro ao atualizar registro.');

    // Se a metragem foi alterada, recalcula os metros acumulados de todo o furo
    if (updates.metros !== undefined && current.furo_id) {
      try {
        const { data: furoBarras } = await supabase
          .from('tecnodrill_barras')
          .select('id, metros, tipo_registro, tem_caixa, diametro, observacao, numero_barra')
          .eq('furo_id', current.furo_id)
          .order('numero_barra', { ascending: true });

        if (furoBarras && furoBarras.length > 0) {
          let runningTotal = 0;
          let updatedAccum = 0;
          for (const b of furoBarras) {
            const { meta: bMeta } = parseBarraObservacao(b.observacao);
            const isCaixa = b.tipo_registro === 'CAIXA' || bMeta.tipo_registro === 'CAIXA' || Boolean(b.tem_caixa && !b.diametro && !bMeta.diametro);
            const m = b.id === barraId 
              ? Number(updates.metros) 
              : (isCaixa ? 0 : (b.metros !== undefined && b.metros !== null && !isNaN(Number(b.metros)) ? Number(b.metros) : 3));
            runningTotal += m;

            if (b.id === barraId) {
              updatedAccum = runningTotal;
            }

            await supabase
              .from('tecnodrill_barras')
              .update({ metros: m, metros_acumulados: runningTotal })
              .eq('id', b.id);
          }

          await supabase
            .from('tecnodrill_furos')
            .update({ comprimento_furo: runningTotal })
            .eq('id', current.furo_id);

          updated.metros_acumulados = updatedAccum;
        }
      } catch (errRecalc) {
        console.warn('[updateBarra] Falha ao recalcular acumulados:', errRecalc);
      }
    }

    return (await withPrivatePhotos([{
      ...updated,
      diametro: updated.diametro || newMeta.diametro,
      numero_os: updated.numero_os || newMeta.numero_os,
      registrado_por: updated.registrado_por || newMeta.registrado_por_id,
      registrado_por_nome: newMeta.registrado_por_nome,
      fotos: updated.fotos?.length ? updated.fotos : (newMeta.fotos || []),
      mes_referencia: newMeta.mes_referencia,
      data_referencia: newMeta.data_referencia,
      atualizado_em: newMeta.atualizado_em,
      atualizado_por_nome: newMeta.atualizado_por_nome,
      atualizado_por_id: newMeta.atualizado_por_id
    }]))[0];
  }

  // ============================================================================
  // DASHBOARD GESTOR
  // ============================================================================
  public static async getDashboard(): Promise<DashboardGestorMetrics> {
    // Vistorias não entram nos indicadores de obras (sem metragem nem valores)
    const servicos = (await this.getServicos()).filter(s => s.categoria !== 'VISTORIA');
    const servicosAtivos = servicos.filter(s => s.status === 'EM_ANDAMENTO').length;
    const servicosConcluidos = servicos.filter(s => s.status === 'CONCLUIDO').length;

    let totalMetrosPerfurados = 0;
    let totalRetornoFinanceiro = 0;

    const metricasServicos: ResumoFinanceiroServico[] = [];

    servicos.forEach(s => {
      if (s.metricas) {
        totalMetrosPerfurados += s.metricas.metrosExecutados;
        totalRetornoFinanceiro += s.metricas.retornoFinanceiroCalculado;
        metricasServicos.push(s.metricas);
      }
    });

    return {
      totalMetrosPerfurados,
      totalRetornoFinanceiro,
      totalServicosAtivos: servicosAtivos,
      totalFurosFinalizados: servicosConcluidos,
      taxaAtingimentoMetas: servicosConcluidos > 0 ? 100 : 0,
      servicos: metricasServicos,
      evolucaoDiaria: []
    };
  }

  public static getExcelUrl(furoId: string): string {
    return `/api/relatorios/furo/${furoId}/excel`;
  }

  // ============================================================================
  // TERCEIROS (PRODUTIVIDADE E CUSTOS COM TERCEIROS)
  // ============================================================================
  public static async getTerceirosLancamentos(): Promise<TerceiroLancamento[]> {
    try {
      const { data, error } = await supabase
        .from('tecnodrill_logs')
        .select('*')
        .eq('acao', 'LANCAMENTO_TERCEIRO')
        .order('criado_em', { ascending: false });

      if (!error && data && data.length > 0) {
        return data.map((row: any) => {
          try {
            const parsed = typeof row.detalhes === 'string' ? JSON.parse(row.detalhes) : (row.detalhes || {});
            return {
              ...parsed,
              id: parsed.id || row.id,
              log_id: row.id,
              criado_em: row.criado_em || parsed.criado_em
            } as TerceiroLancamento;
          } catch {
            return {
              id: row.id,
              data: row.criado_em?.split('T')[0] || '2026-09-01',
              mes_referencia: row.criado_em?.slice(0, 7) || '2026-09',
              terceiro_nome: 'Terceiro',
              descricao: String(row.detalhes || ''),
              categoria: 'Terceiros',
              tipo_transacao: 'PIX',
              valor: 0,
              status: 'PAGO'
            } as TerceiroLancamento;
          }
        });
      }
    } catch (err) {
      console.warn('Erro ao buscar terceiros do Supabase:', err);
    }

    // Fallback: carregar dados históricos do JSON
    try {
      const hist = await import('../data/terceirosHistorico.json');
      return (hist.default || hist) as TerceiroLancamento[];
    } catch {
      return [];
    }
  }

  public static async createTerceiroLancamento(payload: Omit<TerceiroLancamento, 'id'> & { id?: string }): Promise<TerceiroLancamento> {
    const user = this.getUsuarioAtual();
    const newId = payload.id || `TERC-${Date.now().toString(36).toUpperCase()}`;
    const fullItem: TerceiroLancamento = {
      ...payload,
      id: newId,
      criado_em: new Date().toISOString()
    };

    try {
      const { data, error } = await supabase
        .from('tecnodrill_logs')
        .insert({
          usuario_id: user?.id || null,
          acao: 'LANCAMENTO_TERCEIRO',
          detalhes: JSON.stringify(fullItem)
        })
        .select()
        .single();

      if (error || !data) throw new Error('Não foi possível salvar o lançamento. Verifique sua sessão e tente novamente.');
      if (data) {
        return {
          ...fullItem,
          id: fullItem.id || data.id
        };
      }
    } catch (err) {
      console.error('Erro ao salvar lançamento de terceiro:', err);
      throw err;
    }

    throw new Error('Não foi possível confirmar o lançamento.');
  }

  public static async deleteTerceiroLancamento(id: string): Promise<boolean> {
    const { data: logs, error } = await supabase.from('tecnodrill_logs')
      .select('id, detalhes').eq('acao', 'LANCAMENTO_TERCEIRO');
    if (error) throw new Error('Não foi possível consultar o lançamento para exclusão.');
    for (const log of logs || []) {
      let parsed: any;
      try { parsed = typeof log.detalhes === 'string' ? JSON.parse(log.detalhes) : (log.detalhes || {}); }
      catch { continue; }
      if (parsed.id === id || log.id === id) {
        const { data: removed, error: deleteError } = await supabase.from('tecnodrill_logs')
          .delete().eq('id', log.id).select('id');
        if (deleteError || !removed?.length) throw new Error('Não foi possível excluir o lançamento.');
        return true;
      }
    }
    throw new Error('Lançamento não encontrado para exclusão.');
  }
}
