import type { TabelaDiametroItem } from '../types';

/**
 * Faixas de diâmetro (LPU por faixa).
 *
 * Uma linha da tabela de diâmetros pode ser:
 *  - EXATO (padrão, comportamento antigo): vale para um diâmetro específico (ex.: 150mm)
 *  - FAIXA: vale para qualquer diâmetro entre diametro_min_mm e diametro_max_mm (inclusive)
 *
 * O técnico continua registrando o diâmetro normal; o sistema encaixa na faixa no cálculo do valor.
 */

/** Extrai o primeiro número de um texto de diâmetro ("DN 150mm" -> 150, "150" -> 150). */
export function extrairDiametroMm(valor?: string | number | null): number {
  if (valor === null || valor === undefined) return 0;
  if (typeof valor === 'number') return isNaN(valor) ? 0 : valor;
  const m = String(valor).replace(',', '.').match(/\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : 0;
}

export function isFaixa(item?: Partial<TabelaDiametroItem> | null): boolean {
  return !!item && item.tipo === 'FAIXA';
}

export function limitesFaixa(item: Partial<TabelaDiametroItem>): { min: number; max: number } {
  const a = Number(item.diametro_min_mm) || 0;
  const b = Number(item.diametro_max_mm) || 0;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

export function labelFaixa(min?: number, max?: number): string {
  const a = Number(min) || 0;
  const b = Number(max) || 0;
  if (!a && !b) return 'Faixa';
  return `${a} a ${b}mm`;
}

/**
 * Encontra a linha da tabela que vale para o diâmetro registrado.
 * 1º procura diâmetro exato (comportamento antigo); 2º procura uma faixa que contenha o diâmetro.
 */
export function encontrarItemTabela<T extends Partial<TabelaDiametroItem>>(
  tabela: T[] | undefined | null,
  diametro?: string | number | null
): T | undefined {
  if (!tabela || !Array.isArray(tabela) || tabela.length === 0) return undefined;
  if (diametro === null || diametro === undefined || String(diametro).trim() === '') return undefined;

  // Busca exata: mesma regra que o sistema já usava antes das faixas (não alterar)
  const rawNum = parseFloat(String(diametro).replace(/[^\d.]/g, ''));
  const normStr = String(diametro).toLowerCase().trim();

  const exato = tabela.find(item => {
    if (isFaixa(item)) return false;
    if (item.diametro_mm && rawNum && item.diametro_mm === rawNum) return true;
    const itemNum = parseFloat(String(item.diametro).replace(/[^\d.]/g, ''));
    if (itemNum && rawNum && itemNum === rawNum) return true;
    return item.diametro?.toLowerCase().trim() === normStr;
  });
  if (exato) return exato;

  // Faixas (LPU): só entram se a obra tiver faixas cadastradas
  const num = extrairDiametroMm(diametro);

  if (!num) return undefined;
  return tabela.find(item => {
    if (!isFaixa(item)) return false;
    const { min, max } = limitesFaixa(item);
    return max > 0 && num >= min && num <= max;
  });
}

/** Chave estável de uma linha da tabela (para agrupar metros executados). */
export function chaveItemTabela(item: Partial<TabelaDiametroItem>): string {
  if (isFaixa(item)) return item.id || labelFaixa(item.diametro_min_mm, item.diametro_max_mm);
  return String(item.diametro || '');
}

/** Catálogo de diâmetros comerciais usado para sugerir botões ao técnico dentro de uma faixa. */
export const CATALOGO_DIAMETROS_MM = [40, 50, 63, 75, 90, 100, 110, 125, 140, 150, 160, 180, 200, 225, 250, 280, 300, 315, 355, 400, 450, 500];

/**
 * Lista de diâmetros (texto "150mm") que aparecem como botões para o técnico.
 * Linhas exatas aparecem como hoje; faixas viram os diâmetros comerciais que caem dentro delas.
 */
export function diametrosParaTecnico(tabela?: Partial<TabelaDiametroItem>[] | null): string[] {
  if (!tabela || tabela.length === 0) return [];
  // Obra sem faixas: exatamente a mesma lista e ordem de sempre
  if (!tabela.some(isFaixa)) {
    return Array.from(new Set(tabela.map(t => t.diametro as string)));
  }
  const lista: { label: string; num: number }[] = [];
  const add = (label: string) => {
    const num = extrairDiametroMm(label);
    if (!lista.some(x => x.label === label || (num && x.num === num))) lista.push({ label, num });
  };

  for (const item of tabela) {
    if (isFaixa(item)) {
      const { min, max } = limitesFaixa(item);
      if (!max) continue;
      const dentro = CATALOGO_DIAMETROS_MM.filter(d => d >= min && d <= max);
      if (dentro.length === 0) add(`${min}mm`);
      dentro.forEach(d => add(`${d}mm`));
    } else if (item.diametro && item.diametro !== 'PERSONALIZADO') {
      add(item.diametro);
    }
  }
  return lista.sort((a, b) => a.num - b.num).map(x => x.label);
}

/** Retorna mensagem de erro se houver faixa inválida ou faixas que se sobrepõem; senão null. */
export function validarFaixas(tabela?: Partial<TabelaDiametroItem>[] | null): string | null {
  if (!tabela) return null;
  const faixas = tabela.filter(isFaixa);
  for (const f of faixas) {
    const a = Number(f.diametro_min_mm) || 0;
    const b = Number(f.diametro_max_mm) || 0;
    if (!a || !b) return 'Preencha o diâmetro inicial e final de todas as faixas.';
    if (a > b) return `Faixa ${a} a ${b}mm: o diâmetro inicial não pode ser maior que o final.`;
  }
  for (let i = 0; i < faixas.length; i++) {
    for (let j = i + 1; j < faixas.length; j++) {
      const x = limitesFaixa(faixas[i]);
      const y = limitesFaixa(faixas[j]);
      if (x.min <= y.max && y.min <= x.max) {
        return `As faixas ${labelFaixa(x.min, x.max)} e ${labelFaixa(y.min, y.max)} se sobrepõem. Ajuste para não haver diâmetro em duas faixas.`;
      }
    }
  }
  return null;
}
