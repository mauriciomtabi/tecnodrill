import { isPerfilGestao } from './utils/perfis';
import { semConexao } from './services/conexao';
import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from './context/AuthContext';
import { Sidebar } from './components/Sidebar';
import { BottomNav } from './components/BottomNav';
import { Login } from './pages/Login';
import { ObrasList } from './pages/ObrasList';
import { ObraDetalhes } from './pages/ObraDetalhes';
import { UsuariosPage } from './pages/UsuariosPage';
import { PerformancePage } from './pages/PerformancePage';
import { ProdutividadePage } from './pages/ProdutividadePage';
import { TerceirosPage } from './pages/TerceirosPage';
import { ManutencaoPage } from './pages/ManutencaoPage';
import { NovoServicoModal } from './components/NovoServicoModal';
import { RodEntryModal } from './components/RodEntryModal';
import { LeituraDiariaModal } from './components/LeituraDiariaModal';
import { MetaCelebration } from './components/MetaCelebration';
import { PwaInstall } from './components/PwaInstall';
import { PrimeiroAcessoModal } from './components/PrimeiroAcessoModal';
import { ApiService } from './services/api';
import { ManutencaoService } from './services/manutencaoService';
import { Servico, Furo, Barra, Veiculo } from './types';
import { getRodDraft } from './utils/draftStorage';
import { LogOut } from 'lucide-react';

const parseHashRoute = (): { path: string; obraId: string | null } | null => {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash;
  if (!hash || hash === '#' || hash === '#/') return null;
  const clean = hash.replace(/^#\/?/, '/');
  if (clean.startsWith('/obra/')) {
    const id = clean.replace('/obra/', '');
    return { path: '/app/obras/detalhe', obraId: id };
  }
  if (clean.startsWith('/app/obras/') || clean.startsWith('/tecnico/obras/')) {
    const parts = clean.split('/');
    const id = parts[parts.length - 1];
    return { path: '/app/obras/detalhe', obraId: id };
  }
  return { path: clean, obraId: null };
};

export const App: React.FC = () => {
  const { user, token, isLoading, showToast, logout } = useAuth();
  
  const [currentPath, setCurrentPath] = useState('');
  const [selectedObraId, setSelectedObraId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    return localStorage.getItem('tecnodrill_sidebar_collapsed') === 'true';
  });
  const [pageTitle, setPageTitle] = useState('TecnoDrill INFRA');
  const [pageSubtitle, setPageSubtitle] = useState('');

  // Modal Novo Serviço (Gestor)
  const [showNovoServicoModal, setShowNovoServicoModal] = useState(false);
  const [creatingServico, setCreatingServico] = useState(false);

  // Modal Novo Registro Direto (Câmera / Botão Central)
  const [showDirectRodModal, setShowDirectRodModal] = useState(false);
  const [activeFuro, setActiveFuro] = useState<Furo | null>(null);
  const [activeServico, setActiveServico] = useState<Servico | null>(null);
  const [activeBarraCount, setActiveBarraCount] = useState<number>(1);
  const [savingDirectRod, setSavingDirectRod] = useState(false);
  const [showLeituraDiariaModal, setShowLeituraDiariaModal] = useState(false);
  const [veiculosPendentesHoje, setVeiculosPendentesHoje] = useState<Veiculo[]>([]);

  // Celebração de Meta
  const [celebrationOpen, setCelebrationOpen] = useState(false);
  const [celebrationData, setCelebrationData] = useState<{
    metaMetros: number;
    metrosAtingidos: number;
    tipoMeta: 'DIARIA' | 'SEMANAL';
    nomeServico: string;
  }>({ metaMetros: 54, metrosAtingidos: 54, tipoMeta: 'DIARIA', nomeServico: '' });

  useEffect(() => {
    localStorage.setItem('tecnodrill_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const setHeaderInfo = useCallback((title: string, subtitle: string) => {
    setPageTitle(title);
    setPageSubtitle(subtitle);
  }, []);

  // Sincronizar rotas persistentes baseadas no perfil do usuário e URL hash
  useEffect(() => {
    if (isLoading) return;

    if (user) {
      const hashRoute = parseHashRoute();
      const savedPath = hashRoute?.path || localStorage.getItem('tecnodrill_current_path');
      const savedObraId = hashRoute?.obraId || localStorage.getItem('tecnodrill_selected_obra_id');

      const defaultRoute = (user.perfil === 'OPERADOR' || user.perfil === 'NAVEGADOR')
        ? '/tecnico/obras'
        : '/app/obras';

      const initialPath = savedPath && savedPath !== '/app/campo' && savedPath !== '/tecnico/campo'
        ? savedPath 
        : defaultRoute;

      setCurrentPath(initialPath);
      setSelectedObraId(savedObraId || null);

      if (initialPath === '/app/obras/detalhe' && savedObraId) {
        window.location.hash = `#/obra/${savedObraId}`;
      } else if (!window.location.hash) {
        window.location.hash = `#${initialPath}`;
      }
    } else {
      localStorage.removeItem('tecnodrill_current_path');
      localStorage.removeItem('tecnodrill_selected_obra_id');
      setCurrentPath('/login');
      setSelectedObraId(null);
    }
  }, [user, isLoading]);

  // Persistir última rota no localStorage e no hash
  useEffect(() => {
    if (user && currentPath) {
      localStorage.setItem('tecnodrill_current_path', currentPath);
      if (selectedObraId) {
        localStorage.setItem('tecnodrill_selected_obra_id', selectedObraId);
      } else {
        localStorage.removeItem('tecnodrill_selected_obra_id');
      }
    }
  }, [currentPath, selectedObraId, user]);

  // Recuperação de Rascunho se o operador saiu do app ou o navegador suspendeu
  useEffect(() => {
    if (isLoading || !user) return;

    let isMounted = true;
    const resumeDraftIfActive = async () => {
      try {
        const draft = await getRodDraft();
        if (draft && isMounted && (draft.isOpen || draft.fotosList.length > 0)) {
          if (draft.source === 'OBRA_DETALHES' && draft.servicoId) {
            setSelectedObraId(draft.servicoId);
            setCurrentPath('/app/obras/detalhe');
            window.location.hash = `#/obra/${draft.servicoId}`;
          } else if (draft.source === 'DIRECT' || !draft.servicoId) {
            const servicos = await ApiService.getServicos();
            if (servicos.length > 0 && isMounted) {
              const targetServicoId = draft.servicoId || selectedObraId || servicos[0].id;
              const targetServico = servicos.find(s => s.id === targetServicoId) || servicos[0];
              setActiveServico(targetServico);
              const furos = await ApiService.getFuros(targetServicoId);
              if (furos.length > 0) {
                setActiveFuro(furos[0]);
                const barras = await ApiService.getBarras(furos[0].id);
                setActiveBarraCount(draft.nextBarraNumber || barras.length + 1);
              }
              setShowDirectRodModal(true);
            }
          }
        }
      } catch (err) {
        console.warn('[Resume Draft App Error]:', err);
      }
    };

    resumeDraftIfActive();

    // Também verifica quando o app volta para o primeiro plano
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        resumeDraftIfActive();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', handleVisibility);
    };
    // Só ao abrir o app / logar e ao voltar para o app: trocar de tela não reabre o rascunho
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, user]);

  const handleNavigate = (path: string, pushHistory = true) => {
    let targetPath = path;
    let targetObraId: string | null = null;
    let targetHash = `#${path}`;

    if (path.startsWith('/app/obras/') || path.startsWith('/tecnico/obras/')) {
      const parts = path.split('/');
      targetObraId = parts[parts.length - 1];
      targetPath = '/app/obras/detalhe';
      targetHash = `#/obra/${targetObraId}`;
      setSelectedObraId(targetObraId);
      setCurrentPath('/app/obras/detalhe');
    } else {
      targetPath = path;
      setCurrentPath(path);
      if (path !== '/app/obras/detalhe') {
        setSelectedObraId(null);
      }
    }

    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }

    if (pushHistory) {
      window.history.replaceState(
        { screen: targetPath, selectedObraId: targetObraId },
        '',
        targetHash
      );
    }
  };

  // Intercepta o botão nativo de voltar no celular para não fechar o app
  useEffect(() => {
    const currentHash = window.location.hash || `#${currentPath}`;
    if (!window.history.state?.screen && currentPath) {
      window.history.replaceState(
        { screen: currentPath, selectedObraId },
        '',
        currentHash
      );
    }

    const handlePopState = (e: PopStateEvent) => {
      // Se o popstate veio de um modal (fechado por useModalBackButton), não alterar a rota da tela
      if (e.state?.isModal) return;

      const defaultHome = (user?.perfil === 'OPERADOR' || user?.perfil === 'NAVEGADOR')
        ? '/tecnico/obras'
        : '/app/obras';

      if (e.state?.screen) {
        setCurrentPath(e.state.screen);
        setSelectedObraId(e.state.selectedObraId || null);
      } else {
        const route = parseHashRoute();
        if (route) {
          setCurrentPath(route.path);
          setSelectedObraId(route.obraId);
        } else {
          setCurrentPath(defaultHome);
          setSelectedObraId(null);
        }
      }
    };

    const handleHashChange = () => {
      const route = parseHashRoute();
      if (route && (route.path !== currentPath || route.obraId !== selectedObraId)) {
        setCurrentPath(route.path);
        setSelectedObraId(route.obraId);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [currentPath, selectedObraId, user]);

  // Acionamento direto do formulário de novo registro pelo botão central da Câmera
  const handleOpenDirectRodModal = async () => {
    try {
      const servicos = await ApiService.getServicos();
      if (servicos.length === 0) {
        showToast('Nenhum serviço ativo encontrado para realizar apontamentos.', 'info');
        return;
      }

      // Escolher o serviço atualmente selecionado ou o primeiro disponível
      const targetServicoId = selectedObraId || servicos[0].id;
      const targetServico = servicos.find(s => s.id === targetServicoId) || servicos[0];
      setActiveServico(targetServico);
      const furos = await ApiService.getFuros(targetServicoId);

      let furoToUse: Furo;
      if (furos.length > 0) {
        furoToUse = furos[0];
      } else {
        furoToUse = await ApiService.createFuro({
          servico_id: targetServicoId,
          navegador_nome: user?.nome || 'Navegador',
          operador_nome: 'Operador',
          status: 'EM_EXECUCAO'
        });
      }

      const barras = await ApiService.getBarras(furoToUse.id);
      setActiveFuro(furoToUse);
      setActiveBarraCount(barras.length + 1);

      // Sem sinal: abre o registro direto (a leitura de frota pode esperar)
      const pendentes = semConexao() ? [] : await Promise.race([
        ManutencaoService.getVeiculosPendentesLeituraHoje(targetServicoId).catch(() => []),
        new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 5000))
      ]);
      if (pendentes.length > 0) {
        setVeiculosPendentesHoje(pendentes);
        setShowLeituraDiariaModal(true);
      } else {
        setShowDirectRodModal(true);
      }
    } catch (err: any) {
      showToast('Erro ao preparar formulário de registro.', 'error');
    }
  };

  const handleSubmitDirectRod = async (barraData: Partial<Barra>) => {
    if (!activeFuro) return;
    setSavingDirectRod(true);
    try {
      const res = await ApiService.salvarRegistroCampo(activeFuro.id, barraData);
      if (res.offline) {
        showToast(res.mensagem, 'info');
        return res;
      }

      const servico = await ApiService.getServico(activeFuro.servico_id);
      const metaTotal = servico.meta_metros || 100;
      const totalMetros = res.barra.metros_acumulados;

      if (res.celebrarMeta) {
        setCelebrationData({
          metaMetros: metaTotal,
          metrosAtingidos: totalMetros,
          tipoMeta: servico.tipo_meta || 'DIARIA',
          nomeServico: servico.nome
        });
        setCelebrationOpen(true);
      }

      // Redireciona para o detalhe da obra caso não esteja
      if (selectedObraId !== activeFuro.servico_id) {
        setSelectedObraId(activeFuro.servico_id);
        setCurrentPath('/app/obras/detalhe');
      }

      return res;
    } catch (err: any) {
      showToast(err.message || 'Erro ao registrar apontamento.', 'error');
      throw err;
    } finally {
      setSavingDirectRod(false);
    }
  };

  const handleCreateServico = async (servicoData: Partial<Servico>) => {
    setCreatingServico(true);
    try {
      const novo = await ApiService.createServico(servicoData);
      showToast(novo.categoria === 'VISTORIA' ? `Vistoria ${novo.nome} criada com sucesso!` : `Serviço ${novo.nome} criado com sucesso!`, 'success');
      setShowNovoServicoModal(false);
      handleNavigate(`/app/obras/${novo.id}`);
    } catch (err: any) {
      showToast(err.message || 'Erro ao criar serviço.', 'error');
    } finally {
      setCreatingServico(false);
    }
  };

  if (isLoading) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-app)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="skeleton" style={{ width: '60px', height: '60px', borderRadius: '50%' }} />
      </div>
    );
  }

  if (!user || !token) {
    return <Login />;
  }

  if (user.trocar_senha_primeiro_acesso) {
    return <PrimeiroAcessoModal isOpen={true} />;
  }

  const renderActivePage = () => {
    // Perfil Projetos só acessa a lista de serviços e o detalhe das obras liberadas
    const rotaPermitida = user.perfil !== 'PROJETOS' || currentPath === '/app/obras' || currentPath === '/tecnico/obras' || currentPath === '/app/obras/detalhe';
    switch (rotaPermitida ? currentPath : '/app/obras') {
      case '/app/obras':
      case '/tecnico/obras':
        return (
          <ObrasList
            setHeaderInfo={setHeaderInfo}
            onSelectServico={(id) => handleNavigate(`/app/obras/${id}`)}
            onOpenNovoServicoModal={() => setShowNovoServicoModal(true)}
          />
        );

      case '/app/obras/detalhe':
        return (
          <ObraDetalhes
            setHeaderInfo={setHeaderInfo}
            servicoId={selectedObraId || 'TD-01'}
            onBack={() => handleNavigate(user.perfil === 'OPERADOR' || user.perfil === 'NAVEGADOR' ? '/tecnico/obras' : '/app/obras')}
            onVerFichaOficial={() => {}}
          />
        );

      case '/app/usuarios':
        return (
          <UsuariosPage
            setHeaderInfo={setHeaderInfo}
          />
        );

      case '/app/performance':
        return (
          <PerformancePage
            setHeaderInfo={setHeaderInfo}
          />
        );

      case '/app/produtividade':
        return (
          <ProdutividadePage
            setHeaderInfo={setHeaderInfo}
            onSelectServico={(id) => handleNavigate(`/app/obras/${id}`)}
          />
        );

      case '/app/terceiros':
        return (
          <TerceirosPage
            setHeaderInfo={setHeaderInfo}
            user={user}
          />
        );

      case '/app/manutencao':
        return (
          <ManutencaoPage
            setHeaderInfo={setHeaderInfo}
          />
        );

      default:
        return (
          <ObrasList
            setHeaderInfo={setHeaderInfo}
            onSelectServico={(id) => handleNavigate(`/app/obras/${id}`)}
            onOpenNovoServicoModal={() => setShowNovoServicoModal(true)}
          />
        );
    }
  };

  return (
    <div className="app-container" key={user.id}>
      {/* 1. DESKTOP SIDEBAR (Layout Idêntico ao App JLE) */}
      <Sidebar
        currentPath={currentPath}
        onNavigate={handleNavigate}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(c => !c)}
      />

      {/* 2. RESPONSIVE MAIN CONTENT */}
      <main className={`main-content${sidebarCollapsed ? ' collapsed' : ''}`}>
        {/* MOBILE TOP HEADER COM BOTÃO DE SAIR NO CANTO SUPERIOR DIREITO */}
        <header className="mobile-top-header">
          <div 
            className="mobile-top-brand"
            onClick={() => handleNavigate(isPerfilGestao(user?.perfil) ? '/app/obras' : '/tecnico/obras')}
          >
            <img src="/logo.png" alt="TecnoDrill" style={{ height: '26px', width: 'auto', objectFit: 'contain' }} />
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--text-main)', lineHeight: 1.1 }}>
                Tecno<span style={{ color: 'var(--primary)' }}>Drill</span>
              </span>
              <span style={{ fontSize: '9px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                {user?.perfil} • {user?.nome?.split(' ')[0]}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={logout}
            className="mobile-logout-btn"
            title="Sair do sistema"
          >
            <LogOut size={14} />
            <span>Sair</span>
          </button>
        </header>

        {renderActivePage()}
      </main>

      {/* 3. MOBILE BOTTOM NAVIGATION (Abre direto o formulário de foto/novo registro) */}
      <BottomNav
        currentPath={currentPath}
        onNavigate={handleNavigate}
        onQuickAddBarra={handleOpenDirectRodModal}
        onOpenNovoServico={() => setShowNovoServicoModal(true)}
      />

      {/* 4. MODAL NOVO SERVIÇO (Gestor) */}
      <NovoServicoModal
        isOpen={showNovoServicoModal}
        onClose={() => setShowNovoServicoModal(false)}
        onSave={handleCreateServico}
        loading={creatingServico}
      />

      {/* 5. MODAL NOVO REGISTRO DIRETO (3 PASSOS JLE) */}
      <LeituraDiariaModal
        isOpen={showLeituraDiariaModal}
        veiculos={veiculosPendentesHoje}
        servicoNome={activeServico?.nome}
        onClose={() => setShowLeituraDiariaModal(false)}
        onSuccess={() => {
          setShowLeituraDiariaModal(false);
          setVeiculosPendentesHoje([]);
          setShowDirectRodModal(true);
        }}
      />

      <RodEntryModal
        isOpen={showDirectRodModal}
        onClose={() => setShowDirectRodModal(false)}
        servico={activeServico || undefined}
        nextBarraNumber={activeBarraCount}
        onSubmit={handleSubmitDirectRod}
        loading={savingDirectRod}
        source="DIRECT"
      />

      {/* 6. MODAL CELEBRAÇÃO DE META */}
      <MetaCelebration
        isOpen={celebrationOpen}
        onClose={() => setCelebrationOpen(false)}
        metaMetros={celebrationData.metaMetros}
        metrosAtingidos={celebrationData.metrosAtingidos}
        tipoMeta={celebrationData.tipoMeta}
        nomeServico={celebrationData.nomeServico}
      />

      {/* 7. DETECÇÃO & INSTALAÇÃO DO PWA */}
      <PwaInstall />
    </div>
  );
};

export default App;
