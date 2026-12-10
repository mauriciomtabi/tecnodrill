import type { Servico } from '../types';

/**
 * VISTORIA: serviço só com registros fotográficos (sem metros, diâmetro ou valores).
 * Depois pode ser convertido em obra; os registros da vistoria continuam na ficha,
 * mas nunca entram em metragem, produtividade ou retorno financeiro.
 */

/** Serviço é uma vistoria (serviços sem categoria são OBRA, como sempre foram). */
export function isServicoVistoria(servico?: Partial<Servico> | null): boolean {
  return !!servico && servico.categoria === 'VISTORIA';
}

/** Registro (barra) é de vistoria: olha a coluna tipo_registro e o meta gravado na observação. */
export function isRegistroVistoria(b?: any): boolean {
  if (!b) return false;
  if (b.tipo_registro === 'VISTORIA') return true;
  const obs = typeof b.observacao === 'string' ? b.observacao : '';
  return obs.includes('"tipo_registro":"VISTORIA"');
}
