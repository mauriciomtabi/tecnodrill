import { isPerfilGestao, podeVerValores } from '../utils/perfis';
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

  // Itens do menu (texto curto para caber no celular)
  const itens: Array<{ id: string; label: string; titulo: string; path: string; ativo: boolean; Icone: React.ElementType }> = [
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
    ...(isGestor && podeVerValores(user.perfil) ? [{
      id: 'terceiros', label: 'Terceiros', titulo: 'Gestão de Terceiros',
      path: '/app/terceiros', ativo: currentPath.includes('/app/terceiros'), Icone: Briefcase
    }] : []),
    ...(isGestor ? [{
      id: 'usuarios', label: 'Usuários', titulo: 'Gestão de Usuários',
      path: '/app/usuarios', ativo: currentPath.includes('/app/usuarios'), Icone: Users
    }] : [])
  ];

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
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0;
          height: 44px;
          min-width: 44px;
          padding: 0 10px;
          border-radius: 22px;
          border: none;
          background: transparent;
          color: var(--text-muted);
          cursor: pointer;
          transition: background-color 0.2s ease, color 0.2s ease, padding 0.2s ease;
          -webkit-tap-highlight-color: transparent;
        }
        .bn-item svg { flex: none; transition: transform 0.2s ease; }
        .bn-label {
          max-width: 0;
          opacity: 0;
          overflow: hidden;
          white-space: nowrap;
          font-size: 12.5px;
          font-weight: 700;
          letter-spacing: 0.1px;
          transition: max-width 0.25s ease, opacity 0.2s ease, margin-left 0.2s ease;
        }
        /* Passou o cursor (ou segurou o dedo): aparece o nome do menu */
        .bn-item:hover, .bn-item:focus-visible { color: var(--text-main); background: rgba(255, 255, 255, 0.06); outline: none; }
        .bn-item:hover .bn-label, .bn-item:focus-visible .bn-label { max-width: 90px; opacity: 1; margin-left: 7px; }
        /* Menu aberto: maior e destacado, com o nome sempre visível */
        .bn-item.ativo { color: var(--primary); background: rgba(240, 90, 34, 0.16); padding: 0 14px; }
        .bn-item.ativo svg { transform: scale(1.12); }
        .bn-item.ativo .bn-label { max-width: 90px; opacity: 1; margin-left: 8px; }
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
          padding: '0 6px',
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

      {/* BOTÃO FLUTUANTE: NOVO REGISTRO FOTOGRÁFICO (canto inferior direito, acima do menu) */}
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
    </>
  );
};
