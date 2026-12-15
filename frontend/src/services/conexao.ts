/**
 * Estado da conexão com o servidor.
 * navigator.onLine diz só se o celular "acha" que tem rede; em campo é comum ele dizer que sim
 * sem nada passar. Por isso registramos também as falhas reais das chamadas.
 */
let ultimaFalha = 0;
let ultimoSucesso = 0;
const JANELA_MS = 45000;

export function marcarFalhaConexao(): void {
  ultimaFalha = Date.now();
}

export function marcarConexaoOk(): void {
  ultimoSucesso = Date.now();
}

/** Sem conexão agora: navegador offline, ou a última chamada falhou por rede há pouco e nenhuma funcionou depois. */
export function semConexao(): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return ultimaFalha > 0 && ultimaFalha > ultimoSucesso && Date.now() - ultimaFalha < JANELA_MS;
}

/** Erro típico de rede/tempo esgotado (não é erro de regra/validação). */
export function ehErroDeRede(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return /failed to fetch|network|load failed|timeout|tempo esgotado|abort|fetch|offline|conex/.test(msg);
}

/** fetch com tempo limite, usado pelo cliente do Supabase. */
export function criarFetchComTempoLimite(base: typeof fetch = fetch): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const limite = url.includes('/storage/') ? 45000 : 15000;
    const controller = new AbortController();
    const externo = init?.signal;
    if (externo) {
      if (externo.aborted) controller.abort();
      else externo.addEventListener('abort', () => controller.abort(), { once: true });
    }
    const timer = setTimeout(() => controller.abort(), limite);
    try {
      const resp = await base(input, { ...init, signal: controller.signal });
      marcarConexaoOk();
      return resp;
    } catch (err: any) {
      if (!externo?.aborted) marcarFalhaConexao();
      if (err?.name === 'AbortError' && !externo?.aborted) {
        throw new TypeError('Tempo esgotado: sem resposta do servidor (network timeout)');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Teste rápido (até 4s) se o servidor responde. */
export async function testarConexao(url: string, apikey: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    await fetch(`${url}/auth/v1/health`, { method: 'GET', headers: { apikey }, signal: controller.signal, cache: 'no-store' });
    marcarConexaoOk();
    return true;
  } catch {
    marcarFalhaConexao();
    return false;
  } finally {
    clearTimeout(timer);
  }
}
