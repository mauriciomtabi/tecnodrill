import type { PerfilUsuario } from '../types';

/**
 * Perfis de acesso.
 * GESTOR_OPERACAO: mesmo acesso de gestão (obras, vistorias, registros, equipe, manutenção),
 * mas SEM ver valores (R$, retorno, custos, preços por metro).
 */

/** Página Gestão Executiva de Terceiros: oculta dos menus. Para voltar a mostrar, troque para true. */
export const MOSTRAR_TERCEIROS = false;

/** Perfil com acesso de gestão (vê todas as obras e registros). */
export function isPerfilGestao(perfil?: PerfilUsuario | string | null): boolean {
  return perfil === 'ADMIN' || perfil === 'GESTOR' || perfil === 'GESTOR_OPERACAO';
}

/** Perfil pode ver valores financeiros (R$). */
export function podeVerValores(perfil?: PerfilUsuario | string | null): boolean {
  return perfil === 'ADMIN' || perfil === 'GESTOR';
}

export function labelPerfil(perfil?: PerfilUsuario | string | null): string {
  switch (perfil) {
    case 'ADMIN': return 'ADMIN';
    case 'GESTOR': return 'GESTOR';
    case 'GESTOR_OPERACAO': return 'GESTOR OPERAÇÃO';
    case 'NAVEGADOR': return 'NAVEGADOR';
    case 'OPERADOR': return 'OPERADOR';
    default: return String(perfil || '');
  }
}
