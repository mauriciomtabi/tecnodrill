import { isPerfilGestao, podeVerValores, isPerfilProjetos, MOSTRAR_TERCEIROS } from '../utils/perfis';
import React from 'react';
import { useAuth } from '../context/AuthContext';
import { 
  HardHat, 
  Users, 
  Camera, 
  Trophy,
  TrendingUp,
  Briefcase,
  Wrench
} from 'lucide-react';


interface BottomNavProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onQuickAddBarra?: () => void;
  onOpenNovoServico?: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ 
  currentPath, 
  onNavigate, 
  onQuickAddBarra,
  onOpenNovoServico 
}) => {
  const { user } = useAuth();

  if (!user) return null;
  const isGestor = isPerfilGestao(user.perfil);
  // Projetos: só a lista de serviços liberados, sem câmera
  const isProjetos = isPerfilProjetos(user.perfil);

  // Itens do menu (texto curto para caber no celular)
  const todosItens: Array<{ id: string; label: string; titulo: string; path: string; ativo: boolean; Icone: React.ElementType }> = [
    {
      id: 'obras', label: 'Serviços', titulo: 'Serviços',
      path: isGestor ? '/app/obras' : '/tecnico/obras',
      ativo: currentPath.includes('/obras') || currentPath.includes('/obra/') || currentPath === '/',
      Icone: HardHat
    },
    {
      id: 'produtividade', label: 'Produção', titulo: isGestor ? 'Produtividade & Custos' : 'Minha Produção',
      path: '/app/produtividade', ativo: currentPath === '/app/produtividade', Icone: TrendingUp
    },
    {
      id: 'manutencao', label: 'Frota', titulo: 'Frota & Manutenção',
      path: '/app/manutencao', ativo: currentPath === '/app/manutencao', Icone: Wrench
    },
    {
      id: 'performance', label: 'Metas', titulo: 'Performance & Metas',
      path: '/app/performance', ativo: currentPath === '/app/performance', Icone: Trophy
    },
    // Terceiros oculto por enquanto (MOSTRAR_TERCEIROS em utils/perfis)
    ...(MOSTRAR_TERCEIROS && isGestor && podeVerValores(user.perfil) ? [{
      id: 'terceiros', label: 'Terceiros', titulo: 'Gestão de Terceiros',
      path: '/app/terceiros', ativo: currentPath.includes('/app/terceiros'), Icone: Briefcase
    }] : []),
    ...(isGestor ? [{
      id: 'usuarios', label: 'Usuários', titulo: 'Gestão de Usuários',
      path: '/app/usuarios', ativo: currentPath.includes('/app/usuarios'), Icone: Users
    }] : [])
  ];
  const itens = isProjetos ? todosItens.filter(i => i.id === 'obras') : todosItens;

  return (
    <>
      <style>{`
        .bottom-nav { display: none; }
        .bottom-nav-fab { display: none; }
        @media (max-width: 1023px) {
          .bottom-nav { display: flex; }
          .bottom-nav-fab { display: flex; }
        }
        .bn-item {
          position: relative;
          flex: 1;
          height: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          border: none;
          background: transparent;
          color: var(--text-muted);
          cursor: pointer;
          padding: 0;
          -webkit-tap-highlight-color: transparent;
          transition: color 0.2s ease;
        }
        /* Linha de luz no topo da barra (só no menu aberto) */
        .bn-item::before {
          content: '';
          position: absolute;
          top: -1px;
          left: 50%;
          width: 0;
          height: 3px;
          border-radius: 0 0 3px 3px;
          background: var(--primary);
          box-shadow: 0 0 12px 1px rgba(240, 90, 34, 0.75);
          transform: translateX(-50%);
          transition: width 0.25s ease;
        }
        /* Brilho suave atrás do ícone */
        .bn-item::after {
          content: '';
          position: absolute;
          top: 0;
          left: 50%;
          width: 56px;
          height: 46px;
          transform: translateX(-50%);
          background: radial-gradient(ellipse at 50% 0%, rgba(240, 90, 34, 0.28), rgba(240, 90, 34, 0) 70%);
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.25s ease;
        }
        .bn-item svg { flex: none; transition: transform 0.25s ease; }
        .bn-label {
          height: 14px;
          margin-top: 3px;
          font-size: 10.5px;
          font-weight: 700;
          letter-spacing: 0.2px;
          white-space: nowrap;
          opacity: 0;
          transform: translateY(4px);
          transition: opacity 0.2s ease, transform 0.2s ease;
        }
        /* Passou o cursor: aparece o nome */
        .bn-item:hover, .bn-item:focus-visible { color: var(--text-main); outline: none; }
        .bn-item:hover .bn-label, .bn-item:focus-visible .bn-label { opacity: 0.85; transform: translateY(0); }
        /* Menu aberto: ícone sobe, fica laranja, com a linha de luz e o nome embaixo */
        .bn-item.ativo { color: var(--primary); }
        .bn-item.ativo::before { width: 28px; }
        .bn-item.ativo::after { opacity: 1; }
        .bn-item.ativo svg { transform: translateY(-1px) scale(1.15); filter: drop-shadow(0 2px 6px rgba(240, 90, 34, 0.5)); }
        .bn-item.ativo .bn-label { opacity: 1; transform: translateY(0); }
        .bottom-nav-fab:active { transform: scale(0.93); }
      `}</style>

      <nav
        className="bottom-nav"
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          height: 'var(--bottom-nav-height)',
          backgroundColor: 'var(--bg-sidebar)',
          borderTop: '1px solid var(--border-color)',
          justifyContent: 'space-around',
          alignItems: 'center',
          zIndex: 100,
          padding: '0 4px',
          boxShadow: '0 -4px 16px rgba(0,0,0,0.35)'
        }}
      >
        {itens.map(({ id, label, titulo, path, ativo, Icone }) => (
          <button
            key={id}
            className={`bn-item${ativo ? ' ativo' : ''}`}
            onClick={() => onNavigate(path)}
            title={titulo}
            aria-label={titulo}
            aria-current={ativo ? 'page' : undefined}
          >
            <Icone size={22} />
            <span className="bn-label">{label}</span>
          </button>
        ))}
      </nav>

      {/* BOTÃO FLUTUANTE: NOVO REGISTRO FOTOGRÁFICO (canto inferior direito, acima do menu). Projetos não registra. */}
      {!isProjetos && (
      <button
        className="bottom-nav-fab"
        onClick={() => {
          if (onQuickAddBarra) {
            onQuickAddBarra();
          } else if (isGestor && onOpenNovoServico) {
            onOpenNovoServico();
          }
        }}
        title="Novo Registro Fotográfico"
        aria-label="Novo Registro Fotográfico"
        style={{
          position: 'fixed',
          right: '16px',
          bottom: 'calc(var(--bottom-nav-height) + 16px)',
          width: '58px',
          height: '58px',
          borderRadius: '50%',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--primary)',
          color: '#FFFFFF',
          border: 'none',
          boxShadow: '0 8px 22px rgba(240, 90, 34, 0.45), 0 2px 6px rgba(0, 0, 0, 0.35)',
          cursor: 'pointer',
          padding: 0,
          zIndex: 99,
          transition: 'transform 0.15s ease'
        }}
      >
        <Camera size={26} strokeWidth={2.2} />
      </button>
      )}
    </>
  );
};
