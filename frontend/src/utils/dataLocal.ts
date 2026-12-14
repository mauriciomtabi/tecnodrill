/**
 * Datas no fuso da operação (Brasília). Nunca usar toISOString() para "que dia é":
 * depois das 21h ele já devolve o dia seguinte (UTC).
 */
const FUSO = 'America/Sao_Paulo';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Data (AAAA-MM-DD) no fuso de Brasília. Aceita Date, ISO com horário ou data pura. */
export function dataBR(valor?: Date | string | null): string {
  if (valor === undefined || valor === null || valor === '') return fmt.format(new Date());
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return typeof valor === 'string' ? valor.slice(0, 10) : fmt.format(new Date());
  return fmt.format(d);
}

/** Hoje (AAAA-MM-DD) em Brasília. */
export function hojeBR(): string {
  return fmt.format(new Date());
}

/** Mês (AAAA-MM) em Brasília. */
export function mesBR(valor?: Date | string | null): string {
  return dataBR(valor).slice(0, 7);
}
