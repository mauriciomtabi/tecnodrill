import { isPerfilGestao, podeVerValores, isPerfilProjetos, veTodosRegistros } from '../utils/perfis';
import { semConexao } from '../services/conexao';
import { baixarKmzObra } from '../utils/kmzExporter';
import { canReadRegistro } from '../services/registroAccess';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Servico, Furo, Barra, Veiculo } from '../types';
import { ApiService, sanitizeLocalidade, parseBarraObservacao, calcularValorMetroBarra } from '../services/api';
import { encontrarItemTabela, chaveItemTabela, isFaixa, labelFaixa } from '../utils/diametroFaixas';
import { isRegistroVistoria } from '../utils/vistoria';
import { ManutencaoService, AlertaVeiculo } from '../services/manutencaoService';
import { useAuth } from '../context/AuthContext';
import { RodEntryModal } from '../components/RodEntryModal';
import { LeituraDiariaModal } from '../components/LeituraDiariaModal';
import { getRodDraft } from '../utils/draftStorage';
import { MetaCelebration } from '../components/MetaCelebration';
import { MapView } from '../components/MapView';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { NovoServicoModal } from '../components/NovoServicoModal';
import { RegistroDetalhesModal } from '../components/RegistroDetalhesModal';
import { 
  ArrowLeft, 
  Trash2, 
  Camera, 
  CheckCircle2, 
  AlertTriangle, 
  ArrowUpDown, 
  Clock,
  Map as MapIcon,
  Image as ImageIcon,
  Edit,
  UserPlus,
  Users,
  DollarSign,
  X,
  FileSpreadsheet,
  Loader2,
  Calendar,
  ArrowRightCircle,
  MoreHorizontal,
  ChevronDown
} from 'lucide-react';
import { exportarRelatorioFotograficoExcel } from '../utils/relatorioFotograficoExcel';

const getBarraMesRef = (b: Barra): string => {
  const { meta } = parseBarraObservacao(b.observacao);
  const raw =
    b.mes_referencia ||
    meta.mes_referencia ||
    b.data_referencia?.slice(0, 7) ||
    meta.data_referencia?.slice(0, 7) ||
    (b.horario_registro
      ? new Date(b.horario_registro).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7)
      : '');
  return raw || '';
};

const sumMetrosBarras = (list: Barra[]): number =>
  list.reduce((acc, b) => {
    if (b.tipo_registro === 'CAIXA' || (b.tem_caixa && !b.diametro)) return acc;
    return acc + (b.metros !== undefined && b.metros !== null ? Number(b.metros) : 3);
  }, 0);

const formatMesLabel = (mesRef: string): string => {
  if (!mesRef || !/^\d{4}-\d{2}$/.test(mesRef)) return mesRef;
  const [year, month] = mesRef.split('-');
  const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const idx = Number(month) - 1;
  return `${meses[idx] || month}/${year}`;
};

const getEquipeList = (
  list?: Array<{ id: string; nome: string }>,
  singleName?: string | null,
  singleId?: string | null
): Array<{ id: string; nome: string }> => {
  if (list && list.length > 0) {
    return list.map(item => ({ id: item.id || `member_${item.nome}`, nome: item.nome.trim() })).filter(item => Boolean(item.nome));
  }
  if (!singleName || !singleName.trim()) return [];
  const parts = singleName.split(/\s*\/\s*/).map(p => p.trim()).filter(Boolean);
  return parts.map((nome, idx) => ({
    id: idx === 0 && singleId ? singleId : `member_${nome.replace(/\s+/g, '_')}`,
    nome
  }));
};

interface ObraDetalhesProps {
  setHeaderInfo: (title: string, subtitle: string) => void;
  servicoId: string;
  onBack: () => void;
  onVerFichaOficial?: () => void;
}

export const ObraDetalhes: React.FC<ObraDetalhesProps> = ({
  setHeaderInfo,
  servicoId,
  onBack
}) => {
  const { user, showToast } = useAuth();
  const [servico, setServico] = useState<Servico | null>(null);
  const [furo, setFuro] = useState<Furo | null>(null);
  const [barras, setBarras] = useState<Barra[]>([]);
  const [loading, setLoading] = useState(true);

  // Tabs & Filters (Identical to JLE: Fotos | Mapa)
  const [activeTab, setActiveTab] = useState<'fotos' | 'mapa'>(() => {
    return (localStorage.getItem(`tecnodrill_tab_${servicoId}`) as 'fotos' | 'mapa') || 'fotos';
  });
  const currentMesRef = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  const [filterType, setFilterType] = useState<'TODOS' | 'COM_CAIXA' | 'SEM_CAIXA'>('TODOS');
  const [mesFilter, setMesFilter] = useState<string>('ALL');
  const [sortOrder, setSortOrder] = useState<'DESC' | 'ASC'>('DESC');
  // Celular: equipe e indicadores ficam recolhidos; botões de Excel não aparecem
  const [isMobile, setIsMobile] = useState<boolean>(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [equipeAberta, setEquipeAberta] = useState(false);
  const [indicadoresAbertos, setIndicadoresAbertos] = useState(false);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [savingBarra, setSavingBarra] = useState(false);
  const [selectedBarraDetails, setSelectedBarraDetails] = useState<Barra | null>(null);
  const [gerandoRelatorioFoto, setGerandoRelatorioFoto] = useState(false);

  const handleExportarRelatorioFotografico = async () => {
    if (!servico || gerandoRelatorioFoto) return;
    setGerandoRelatorioFoto(true);
    showToast(`Gerando Relatório Fotográfico de "${servico.nome}"...`, 'info');

    try {
      await exportarRelatorioFotograficoExcel(servico, barras);
      showToast('Relatório Fotográfico em Excel gerado com sucesso!', 'success');
    } catch (err: any) {
      console.error('Erro ao exportar relatório fotográfico:', err);
      showToast('Falha ao gerar relatório fotográfico. Tente novamente.', 'error');
    } finally {
      setGerandoRelatorioFoto(false);
    }
  };

  useEffect(() => {
    localStorage.setItem(`tecnodrill_tab_${servicoId}`, activeTab);
  }, [activeTab, servicoId]);

  // Recupera rascunho de apontamento em andamento se o operador saiu do app
  useEffect(() => {
    if (loading || !servico) return;

    let isMounted = true;
    const checkObraDraft = async () => {
      try {
        const draft = await getRodDraft(servicoId);
        if (draft && isMounted && draft.source === 'OBRA_DETALHES' && (draft.isOpen || draft.fotosList.length > 0)) {
          setShowAddModal(true);
        }
      } catch (_) {}
    };

    checkObraDraft();

    return () => {
      isMounted = false;
    };
  }, [loading, servico, servicoId]);

  // Modal Editar Serviço
  const [showEditModal, setShowEditModal] = useState(false);
  const [savingEditServico, setSavingEditServico] = useState(false);

  // Controle de leitura diária e alertas de frota da obra
  const [showLeituraDiariaModal, setShowLeituraDiariaModal] = useState(false);
  const [veiculosPendentesHoje, setVeiculosPendentesHoje] = useState<Veiculo[]>([]);
  const [alertasFrotaObra, setAlertasFrotaObra] = useState<AlertaVeiculo[]>([]);

  useEffect(() => {
    if (!servicoId) return;
    ManutencaoService.getVeiculosDaObra(servicoId)
      .then((vs) => {
        const avaliados = ManutencaoService.avaliarAlertasVeiculos(vs).filter(
          (a) => a.vencidas.length > 0 || a.proximas.length > 0
        );
        setAlertasFrotaObra(avaliados);
      })
      .catch(() => {});
  }, [servicoId]);

  const handleOpenNovoRegistroComLeitura = async () => {
    try {
      // Sem sinal: abre o registro direto (a leitura de frota pode esperar)
      if (semConexao()) { setShowAddModal(true); return; }
      const pendentes = await Promise.race([
        ManutencaoService.getVeiculosPendentesLeituraHoje(servicoId),
        new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 5000))
      ]);
      if (pendentes.length > 0) {
        setVeiculosPendentesHoje(pendentes);
        setShowLeituraDiariaModal(true);
        return;
      }
    } catch (_) {}
    setShowAddModal(true);
  };

  // Modal Adicionar Membro à Equipe
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [membroTipo, setMembroTipo] = useState<'NAVEGADOR' | 'OPERADOR' | 'PROJETOS' | 'AUXILIAR'>('OPERADOR');
  const [membroUserId, setMembroUserId] = useState('');
  const [membroCustomNome, setMembroCustomNome] = useState('');
  const [todosUsuarios, setTodosUsuarios] = useState<Array<{ id: string; nome: string; perfil: string }>>([]);
  const [salvandoMembro, setSalvandoMembro] = useState(false);

  // Confirm Dialogs
  const [confirmDeleteServicoOpen, setConfirmDeleteServicoOpen] = useState(false);
  const [confirmDeleteBarraId, setConfirmDeleteBarraId] = useState<string | null>(null);
  const [memberToRemove, setMemberToRemove] = useState<{ id?: string; nome: string; perfil: 'NAVEGADOR' | 'OPERADOR' | 'PROJETOS' | 'AUXILIAR' } | null>(null);
  const [removingMember, setRemovingMember] = useState(false);

  // Meta Celebration
  const [celebrationOpen, setCelebrationOpen] = useState(false);
  const [celebrationData, setCelebrationData] = useState<{
    metaMetros: number;
    metrosAtingidos: number;
    tipoMeta: 'DIARIA' | 'SEMANAL';
  }>({ metaMetros: 54, metrosAtingidos: 54, tipoMeta: 'DIARIA' });

  const isGestor = isPerfilGestao(user?.perfil);
  // Projetos: só visualiza as obras liberadas para ele, vê todos os registros, sem valores e sem registrar
  const isProjetos = isPerfilProjetos(user?.perfil);
  const visaoCompleta = veTodosRegistros(user?.perfil);
  const [gerandoKmz, setGerandoKmz] = useState(false);
  // Menu "Mais" com as ações secundárias do serviço (igual ao app da JLE)
  const [menuAcoesAberto, setMenuAcoesAberto] = useState(false);
  const menuAcoesRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menuAcoesAberto) return;
    const fechar = (e: MouseEvent | TouchEvent) => {
      if (menuAcoesRef.current && !menuAcoesRef.current.contains(e.target as Node)) setMenuAcoesAberto(false);
    };
    document.addEventListener('mousedown', fechar);
    document.addEventListener('touchstart', fechar);
    return () => { document.removeEventListener('mousedown', fechar); document.removeEventListener('touchstart', fechar); };
  }, [menuAcoesAberto]);
  // Gestor Operação: acesso de gestão, mas sem valores (R$)
  const verValores = podeVerValores(user?.perfil);
  const [showConverterModal, setShowConverterModal] = useState(false);

  const currentNavegadores = getEquipeList(servico?.navegadores, servico?.navegador_nome || furo?.navegador_nome, furo?.navegador_id);
  const currentOperadores = getEquipeList(servico?.operadores, servico?.operador_nome || furo?.operador_nome, furo?.operador_id);
  const currentProjetos = (servico?.projetos || []).filter(p => p && p.id && p.nome);
  const currentAuxiliares = (servico?.auxiliares || []).filter(a => a && a.nome);
  const totalEquipe = currentNavegadores.length + currentOperadores.length + currentProjetos.length + currentAuxiliares.length;
  const nomeFuncao = (perfil?: string) => perfil === 'NAVEGADOR' ? 'Navegador' : perfil === 'PROJETOS' ? 'Acesso de Projetos' : perfil === 'AUXILIAR' ? 'Auxiliar' : 'Operador';

  const handleConfirmRemoveMember = async () => {
    if (!memberToRemove || !servico) return;
    setRemovingMember(true);
    try {
      const updated = memberToRemove.perfil === 'PROJETOS'
        ? await ApiService.setAcessoProjetos(servico.id, { id: memberToRemove.id || '', nome: memberToRemove.nome }, false)
        : memberToRemove.perfil === 'AUXILIAR'
        ? await ApiService.setAuxiliarObra(servico.id, { id: memberToRemove.id, nome: memberToRemove.nome }, false)
        : await ApiService.removeEquipeMembro(servico.id, memberToRemove as { id?: string; nome: string; perfil: 'NAVEGADOR' | 'OPERADOR' });
      setServico(updated);
      showToast(memberToRemove.perfil === 'PROJETOS'
        ? `Acesso de "${memberToRemove.nome}" a esta obra foi retirado.`
        : `${nomeFuncao(memberToRemove.perfil)} "${memberToRemove.nome}" removido da equipe com sucesso!`, 'info');
      setMemberToRemove(null);
      await fetchDados();
    } catch (err: any) {
      showToast(err.message || 'Erro ao remover membro da equipe.', 'error');
    } finally {
      setRemovingMember(false);
    }
  };

  // Quando o reparo em segundo plano termina de enviar fotos pendentes, recarrega a lista sem piscar a tela
  useEffect(() => {
    const onFotosReparadas = (e: Event) => {
      const furoId = (e as CustomEvent).detail?.furoId;
      if (!furo || furoId !== furo.id) return;
      ApiService.getBarras(furo.id).then(setBarras).catch(() => {});
    };
    window.addEventListener('tecnodrill:fotos-reparadas', onFotosReparadas);
    return () => window.removeEventListener('tecnodrill:fotos-reparadas', onFotosReparadas);
  }, [furo]);

  const fetchDados = async () => {
    setLoading(true);
    try {
      const s = await ApiService.getServico(servicoId);
      setServico(s);
      setHeaderInfo(s.nome, `OS: ${s.id} · ${s.cliente} (${sanitizeLocalidade(s.local, s.cidade, s.uf)})`);

      const furos = (s.furos && s.furos.length > 0) ? s.furos : await ApiService.getFuros(servicoId);
      if (furos.length > 0) {
        setFuro(furos[0]);
        const b = await ApiService.getBarras(furos[0].id);
        setBarras(b);
      } else if (isProjetos) {
        setFuro(null);
        setBarras([]);
      } else {
        const novoFuro = await ApiService.createFuro({
          servico_id: servicoId,
          navegador_nome: user?.nome || 'Navegador',
          operador_nome: 'Operador',
          status: 'EM_EXECUCAO'
        });
        setFuro(novoFuro);
        setBarras([]);
      }
    } catch (err) {
      console.error('Erro ao carregar obra:', err);
    } finally {
      setLoading(false);
    }
  };

  const carregarUsuarios = async () => {
    try {
      const users = await ApiService.getUsuarios();
      // Só usuários ativos podem ser alocados (inativos e excluídos ficam só no histórico)
      setTodosUsuarios(users.filter(u => u.ativo !== false && !u.excluido_em));
    } catch (_) {}
  };

  const handleAddMember = async () => {
    if (!servico) return;
    let nomeFinal = membroCustomNome.trim();
    let idFinal = membroUserId;
    if (membroUserId) {
      const u = todosUsuarios.find(user => user.id === membroUserId);
      if (u) {
        nomeFinal = u.nome;
      }
    }
    if (membroTipo === 'PROJETOS' && !idFinal) {
      showToast('Selecione o usuário de Projetos que vai ter acesso a esta obra.', 'error');
      return;
    }
    if (!nomeFinal) {
      showToast('Por favor, informe ou selecione o técnico.', 'error');
      return;
    }
    setSalvandoMembro(true);
    try {
      if (membroTipo === 'PROJETOS') {
        await ApiService.setAcessoProjetos(servico.id, { id: idFinal, nome: nomeFinal }, true);
        showToast(`Acesso liberado: ${nomeFinal} já pode ver esta obra.`, 'success');
      } else if (membroTipo === 'AUXILIAR') {
        await ApiService.setAuxiliarObra(servico.id, { id: idFinal || undefined, nome: nomeFinal }, true);
        showToast(`Auxiliar ${nomeFinal} alocado nesta obra.`, 'success');
      } else {
        await ApiService.addEquipeMembro(servico.id, {
          id: idFinal || undefined,
          nome: nomeFinal,
          perfil: membroTipo,
          cargo: membroTipo
        });
        showToast(`${membroTipo === 'NAVEGADOR' ? 'Navegador' : 'Operador'} adicionado à equipe com sucesso!`, 'success');
      }
      setShowAddMemberModal(false);
      setMembroCustomNome('');
      setMembroUserId('');
      await fetchDados();
    } catch (err: any) {
      showToast(err.message || 'Erro ao adicionar membro à equipe.', 'error');
    } finally {
      setSalvandoMembro(false);
    }
  };

  useEffect(() => {
    fetchDados();
  }, [servicoId]);

  // Listener para atualização em tempo real se uma barra for adicionada ou excluída de qualquer lugar
  useEffect(() => {
    const handleRealtimeBarra = (e: any) => {
      const newBarra = e.detail?.barra;
      if (newBarra && (!furo || newBarra.furo_id === furo.id)) {
        setBarras(prev => {
          if (prev.some(b => b.id === newBarra.id)) return prev;
          return [...prev, newBarra].sort((a, b) => a.numero_barra - b.numero_barra);
        });
        setFuro(prev => prev ? ({
          ...prev,
          comprimento_furo: Math.max(prev.comprimento_furo || 0, newBarra.metros_acumulados)
        }) : null);
      }
    };

    const handleRealtimeBarraDeleted = (e: any) => {
      const { furoId: delFuroId, remainingBarras } = e.detail || {};
      if (furo && delFuroId === furo.id) {
        if (remainingBarras) {
          setBarras(remainingBarras);
          const novoTotal = remainingBarras.reduce((acc: number, b: Barra) => {
            if (b.tipo_registro === 'CAIXA' || (b.tem_caixa && !b.diametro)) return acc;
            return acc + (b.metros !== undefined && b.metros !== null ? Number(b.metros) : 3);
          }, 0);
          setFuro(prev => prev ? ({ ...prev, comprimento_furo: novoTotal }) : null);
        } else {
          fetchDados();
        }
      }
    };

    window.addEventListener('tecnodrill:barra_added', handleRealtimeBarra);
    window.addEventListener('tecnodrill:barra_deleted', handleRealtimeBarraDeleted);
    return () => {
      window.removeEventListener('tecnodrill:barra_added', handleRealtimeBarra);
      window.removeEventListener('tecnodrill:barra_deleted', handleRealtimeBarraDeleted);
    };
  }, [furo]);

  const handleAddBarra = async (barraData: Partial<Barra>) => {
    if (!furo) return;
    setSavingBarra(true);
    try {
      const res = await ApiService.salvarRegistroCampo(furo.id, barraData);
      if (res.offline) {
        showToast(res.mensagem, 'info');
        return res;
      }
      
      // Atualização imediata em memória
      setBarras(prev => {
        if (prev.some(b => b.id === res.barra.id)) return prev;
        return [...prev, res.barra].sort((a, b) => a.numero_barra - b.numero_barra);
      });
      setFuro(prev => prev ? ({ ...prev, comprimento_furo: res.barra.metros_acumulados }) : null);

      if (res.celebrarMeta) {
        const total = res.barra.metros_acumulados;
        const meta = servico?.meta_metros || 54;
        setCelebrationData({
          metaMetros: meta,
          metrosAtingidos: total,
          tipoMeta: servico?.tipo_meta || 'DIARIA'
        });
        setCelebrationOpen(true);
      }

      return res;
    } catch (err: any) {
      showToast(err.message || 'Erro ao registrar apontamento.', 'error');
      throw err;
    } finally {
      setSavingBarra(false);
    }
  };

  const handleDeleteBarraById = async (barraId: string) => {
    try {
      const res = await ApiService.deleteBarra(barraId);
      showToast('Registro de apontamento excluído e sequência recalculada.', 'info');
      setSelectedBarraDetails(null);
      setConfirmDeleteBarraId(null);
      if (res.remainingBarras) {
        setBarras(res.remainingBarras);
        const novoTotal = res.remainingBarras.reduce((acc, b) => {
          if (b.tipo_registro === 'CAIXA' || (b.tem_caixa && !b.diametro)) return acc;
          return acc + (b.metros !== undefined && b.metros !== null ? Number(b.metros) : 3);
        }, 0);
        setFuro(prev => prev ? ({ ...prev, comprimento_furo: novoTotal }) : null);
      } else {
        await fetchDados();
      }
    } catch (err: any) {
      showToast(err.message || 'Erro ao excluir registro.', 'error');
      throw err;
    }
  };

  const handleConfirmDeleteBarra = async () => {
    if (!confirmDeleteBarraId) return;
    await handleDeleteBarraById(confirmDeleteBarraId);
  };

  const handleConfirmDeleteServico = async () => {
    if (!servico) return;
    try {
      await ApiService.deleteServico(servico.id);
      showToast(`Serviço ${servico.nome} excluído com sucesso.`, 'info');
      onBack();
    } catch (err: any) {
      showToast(err.message || 'Erro ao excluir serviço.', 'error');
    }
  };

  const handleUpdateServico = async (dadosAtualizados: Partial<Servico>) => {
    if (!servico) return;
    setSavingEditServico(true);
    try {
      const res = await ApiService.updateServico(servico.id, dadosAtualizados);
      setServico(res);
      showToast(
        servico.categoria === 'VISTORIA' && dadosAtualizados.categoria === 'OBRA'
          ? 'Vistoria convertida em obra!'
          : 'Serviço atualizado com sucesso!',
        'success'
      );
      setShowEditModal(false);
      setShowConverterModal(false);
      await fetchDados();
    } catch (err: any) {
      showToast(err.message || 'Erro ao atualizar serviço.', 'error');
    } finally {
      setSavingEditServico(false);
    }
  };

  const handleConcluirServico = async () => {
    if (!servico) return;
    try {
      const res = await ApiService.updateServico(servico.id, { status: 'CONCLUIDO' });
      setServico(res);
      showToast('Serviço marcado como CONCLUÍDO com sucesso!', 'success');
    } catch (err: any) {
      showToast(err.message || 'Erro ao concluir serviço.', 'error');
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div className="skeleton" style={{ height: '40px', width: '200px' }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
          <div className="skeleton" style={{ height: '100px' }} />
          <div className="skeleton" style={{ height: '100px' }} />
          <div className="skeleton" style={{ height: '100px' }} />
        </div>
      </div>
    );
  }

  if (!servico) {
    return (
      <div style={{ padding: '40px', textAlign: 'center' }}>
        <p style={{ color: 'var(--text-muted)' }}>Serviço não encontrado.</p>
        <button onClick={onBack} className="btn-secondary" style={{ marginTop: '16px' }}>
          Voltar para lista
        </button>
      </div>
    );
  }

  // Isolamento estrito de dados para Técnicos:
  // 1. Somente o que registrou no seu nome
  // 2. Apenas a partir de Setembro de 2026 (meses anteriores ficam ocultos para técnicos)
  const barrasVisiveis = visaoCompleta
    ? barras
    : barras.filter(b => {
        const isMine = canReadRegistro(user, b);
        if (!isMine) return false;

        // Visualização permitida apenas a partir de Setembro de 2026
        const mesRef = getBarraMesRef(b);
        if (mesRef && mesRef < '2026-09') return false;

        return true;
      });

  const availableMonths = Array.from(
    new Set([currentMesRef, ...barrasVisiveis.map(getBarraMesRef).filter(Boolean)])
  ).sort((a, b) => b.localeCompare(a));

  const barrasMesAtual = barrasVisiveis.filter(b => getBarraMesRef(b) === currentMesRef);
  const metrosMesAtual = sumMetrosBarras(barrasMesAtual);
  const metrosTecnicoAcumulado = sumMetrosBarras(barrasVisiveis);

  const barrasPeriodo =
    mesFilter === 'ALL'
      ? barrasVisiveis
      : barrasVisiveis.filter(b => getBarraMesRef(b) === mesFilter);

  const metrosTecnico = sumMetrosBarras(barrasPeriodo);
  const totalComCaixaVisiveis = barrasPeriodo.filter(b => b.tem_caixa).length;
  const totalSemCaixaVisiveis = barrasPeriodo.length - totalComCaixaVisiveis;

  // Cálculos Oficiais do Serviço
  // Fonte da verdade: soma dos registros (barras). O campo furo.comprimento_furo
  // pode ficar desatualizado no banco e só é usado se ainda não houver registros carregados.
  const metrosSomaBarras = barras.reduce((acc, b) => {
    if (b.tipo_registro === 'CAIXA' || (b.tem_caixa && !b.diametro)) return acc;
    return acc + (b.metros !== undefined && b.metros !== null ? Number(b.metros) : 3);
  }, 0);
  const metrosExecutadosTotal = barras.length > 0 ? metrosSomaBarras : (furo?.comprimento_furo || 0);
  const metrosTotalPrevisto = servico.metragem_prevista_total || 54;
  const percentualConcluido = Math.min(100, Math.round((metrosExecutadosTotal / (metrosTotalPrevisto || 1)) * 100));
  const totalComCaixa = barras.filter(b => b.tem_caixa).length;
  const totalSemCaixa = barras.length - totalComCaixa;

  // Cálculo de Retorno Financeiro Real (somando diâmetros reais das barras)
  let retornoCalculado = 0;
  if (servico.cenario_financeiro === 'VALOR_METRO') {
    if (servico.tabela_diametros && servico.tabela_diametros.length > 0) {
      let soma = 0;
      for (const b of barras) {
        if (b.tipo_registro === 'CAIXA' || (b.tem_caixa && !b.diametro)) continue;
        const m = b.metros !== undefined ? Number(b.metros) : 3;
        soma += m * calcularValorMetroBarra(servico, b.diametro);
      }
      retornoCalculado = soma;
    } else {
      retornoCalculado = metrosExecutadosTotal * (Number(servico.valor_metro) || 180);
    }
  } else if (servico.cenario_financeiro === 'FATOR_DIAMETRO_METRO') {
    const diamDefault = Number(servico.diametro_furo_mm) || 150;
    const fator = Number(servico.fator_financeiro) || 0.8;
    let somaRetorno = 0;
    let count = 0;
    for (const b of barras) {
      if (b.tipo_registro === 'CAIXA' || (b.tem_caixa && !b.diametro)) continue;
      const m = Number(b.metros) ?? 3;
      const numDiam = parseFloat(String(b.diametro || '').replace(/[^\d.]/g, '')) || diamDefault;
      somaRetorno += m * fator * numDiam;
      count++;
    }
    retornoCalculado = count > 0 ? somaRetorno : (metrosExecutadosTotal * fator * diamDefault);
  } else if (servico.cenario_financeiro === 'VALOR_FECHADO') {
    retornoCalculado = (metrosExecutadosTotal / (metrosTotalPrevisto || 1)) * (Number(servico.valor_total_fechado) || 0);
  }

  // Progresso individual por diâmetro (quando a obra possui tabela_diametros no modelo VALOR_METRO)
  const progressoDiametros = (() => {
    if (servico?.cenario_financeiro !== 'VALOR_METRO' || !servico?.tabela_diametros || servico.tabela_diametros.length === 0) {
      return [];
    }

    const mapMetrosExecutados = new Map<string, number>();
    for (const b of barras) {
      if (b.tipo_registro === 'CAIXA' || (b.tem_caixa && !b.diametro)) continue;
      const m = b.metros !== undefined ? Number(b.metros) : 3;
      const dRaw = (b.diametro || '').trim();
      const numRaw = parseFloat(dRaw.replace(/[^\d.]/g, ''));

      let matchedKey = '';
      for (const item of servico.tabela_diametros) {
        if (isFaixa(item)) continue;
        if (item.diametro_mm && numRaw && item.diametro_mm === numRaw) {
          matchedKey = item.diametro;
          break;
        }
        if (item.diametro.toLowerCase() === dRaw.toLowerCase()) {
          matchedKey = item.diametro;
          break;
        }
      }
      // Faixas (LPU): se não casou com diâmetro exato, procura a faixa que contém o diâmetro
      if (!matchedKey) {
        const itemFaixa = encontrarItemTabela(servico.tabela_diametros.filter(isFaixa), dRaw);
        if (itemFaixa) matchedKey = chaveItemTabela(itemFaixa);
      }

      const chave = matchedKey || (dRaw || 'Outros');
      mapMetrosExecutados.set(chave, (mapMetrosExecutados.get(chave) || 0) + m);
    }

    return servico.tabela_diametros.map(item => {
      const exec = mapMetrosExecutados.get(chaveItemTabela(item)) || 0;
      const prev = Number(item.metragem_prevista) || 0;
      const pct = prev > 0 ? Math.min(100, Math.round((exec / prev) * 100)) : 0;
      const faturamento = exec * (Number(item.valor_metro) || 0);

      return {
        ...item,
        executado: exec,
        percentual: pct,
        faturamento
      };
    });
  })();

  // Regra Oficial de Custo: Multiplicado sempre por 2 (rateio 50% Navegador e 50% Operador)
  const custoMetro = Number(servico.custo_metro) || 0;
  const custoEquipeTotal = metrosExecutadosTotal * custoMetro * 2;

  // Filtragem de Barras Visíveis (respeitando o filtro de mês/período)
  const filteredBarras = barrasPeriodo
    .filter(b => {
      if (filterType === 'COM_CAIXA') return b.tem_caixa;
      if (filterType === 'SEM_CAIXA') return !b.tem_caixa;
      return true;
    })
    .sort((a, b) => {
      return sortOrder === 'DESC' 
        ? b.numero_barra - a.numero_barra
        : a.numero_barra - b.numero_barra;
    });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* 1. TOP HEADER ROW (BOTÃO VOLTAR + TÍTULO DA OBRA + AÇÕES) */}
      <div 
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          paddingBottom: '4px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <button 
            onClick={onBack}
            className="btn-secondary"
            style={{ padding: '8px 14px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <ArrowLeft size={16} />
            <span>Voltar</span>
          </button>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-main)', margin: 0, textTransform: 'uppercase' }}>
                {servico.nome}
              </h1>
              <span 
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '4px',
                  backgroundColor: 'rgba(240, 90, 34, 0.15)',
                  color: 'var(--primary)',
                  fontFamily: 'var(--font-mono)'
                }}
              >
                OS: {servico.id}
              </span>
              {servico.categoria === 'VISTORIA' && (
                <span style={{ fontSize: '10px', fontWeight: 800, padding: '2px 8px', borderRadius: '4px', backgroundColor: 'rgba(93, 173, 226, 0.15)', color: '#5DADE2', textTransform: 'uppercase' }}>
                  Vistoria
                </span>
              )}
              {isGestor && servico.categoria !== 'VISTORIA' && percentualConcluido >= 100 && servico.status !== 'CONCLUIDO' && (
                <button
                  type="button"
                  onClick={handleConcluirServico}
                  title={`Os ${metrosTotalPrevisto} m previstos foram executados. Revise os registros e toque para marcar como concluída.`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '10.5px', fontWeight: 800, padding: '3px 9px', borderRadius: 999, border: '1px solid rgba(46, 204, 113, 0.5)', backgroundColor: 'rgba(46, 204, 113, 0.12)', color: '#2ECC71', cursor: 'pointer' }}
                >
                  <CheckCircle2 size={12} />
                  100% executado · Concluir
                </button>
              )}
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '2px 0 6px 0' }}>
              {servico.cliente} • {sanitizeLocalidade(servico.local, servico.cidade, servico.uf)}
              {servico.categoria === 'VISTORIA' && servico.gestor_nome && <> • Gestor: <strong style={{ color: 'var(--text-main)', fontWeight: 600 }}>{servico.gestor_nome}</strong></>}
            </p>
            
            {/* Lista Completa da Equipe (no celular fica recolhida) */}
            {isMobile && (isGestor || totalEquipe > 0) && (
              <button
                type="button"
                onClick={() => setEquipeAberta(v => !v)}
                aria-expanded={equipeAberta}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 999, border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: equipeAberta ? 8 : 0 }}
              >
                <Users size={13} color="var(--primary)" />
                <span>Equipe ({totalEquipe})</span>
                <ChevronDown size={14} style={{ color: 'var(--text-muted)', transition: 'transform 0.2s ease', transform: equipeAberta ? 'rotate(180deg)' : 'none' }} />
              </button>
            )}
            {(!isMobile || equipeAberta) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {/* Navegadores */}
              {currentNavegadores.map((nav, idx) => (
                <span
                  key={`nav-${idx}`}
                  style={{
                    fontSize: '11px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(240, 90, 34, 0.12)',
                    color: 'var(--primary)',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <span>🧭 Navegador: <strong style={{ color: 'var(--text-main)' }}>{nav.nome}</strong></span>
                  {isGestor && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMemberToRemove({ id: nav.id, nome: nav.nome, perfil: 'NAVEGADOR' });
                      }}
                      title={`Remover navegador ${nav.nome} deste serviço`}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: '1px 3px',
                        marginLeft: '3px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'rgba(255, 255, 255, 0.45)',
                        borderRadius: '3px',
                        transition: 'color 0.15s, background-color 0.15s'
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.color = '#FF7675';
                        e.currentTarget.style.backgroundColor = 'rgba(231, 76, 60, 0.25)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.color = 'rgba(255, 255, 255, 0.45)';
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <X size={12} strokeWidth={2.5} />
                    </button>
                  )}
                </span>
              ))}

              {/* Operadores */}
              {currentOperadores.map((op, idx) => (
                <span
                  key={`op-${idx}`}
                  style={{
                    fontSize: '11px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(93, 173, 226, 0.12)',
                    color: '#5DADE2',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <span>👷 Operador: <strong style={{ color: 'var(--text-main)' }}>{op.nome}</strong></span>
                  {isGestor && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMemberToRemove({ id: op.id, nome: op.nome, perfil: 'OPERADOR' });
                      }}
                      title={`Remover operador ${op.nome} deste serviço`}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: '1px 3px',
                        marginLeft: '3px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'rgba(255, 255, 255, 0.45)',
                        borderRadius: '3px',
                        transition: 'color 0.15s, background-color 0.15s'
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.color = '#FF7675';
                        e.currentTarget.style.backgroundColor = 'rgba(231, 76, 60, 0.25)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.color = 'rgba(255, 255, 255, 0.45)';
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      <X size={12} strokeWidth={2.5} />
                    </button>
                  )}
                </span>
              ))}

              {/* Acesso de Projetos (somente visualização) */}
              {currentProjetos.map((pj) => (
                <span
                  key={`pj-${pj.id}`}
                  title="Perfil Projetos: só visualiza esta obra, sem valores"
                  style={{
                    fontSize: '11px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(155, 89, 182, 0.14)',
                    color: '#C39BD3',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <span>📐 Projetos: <strong style={{ color: 'var(--text-main)' }}>{pj.nome}</strong></span>
                  {isGestor && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMemberToRemove({ id: pj.id, nome: pj.nome, perfil: 'PROJETOS' });
                      }}
                      title={`Retirar o acesso de ${pj.nome} a esta obra`}
                      style={{ background: 'none', border: 'none', padding: '1px 3px', marginLeft: '3px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255, 255, 255, 0.45)', borderRadius: '3px' }}
                    >
                      <X size={12} strokeWidth={2.5} />
                    </button>
                  )}
                </span>
              ))}

              {/* Auxiliares (não acessam o app; só para o gestor acompanhar) */}
              {currentAuxiliares.map((ax) => (
                <span
                  key={`ax-${ax.id || ax.nome}`}
                  title="Auxiliar alocado nesta obra"
                  style={{
                    fontSize: '11px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(26, 188, 156, 0.14)',
                    color: '#48C9B0',
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <span>🧰 Auxiliar: <strong style={{ color: 'var(--text-main)' }}>{ax.nome}</strong></span>
                  {isGestor && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMemberToRemove({ id: ax.id, nome: ax.nome, perfil: 'AUXILIAR' });
                      }}
                      title={`Retirar o auxiliar ${ax.nome} desta obra`}
                      style={{ background: 'none', border: 'none', padding: '1px 3px', marginLeft: '3px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255, 255, 255, 0.45)', borderRadius: '3px' }}
                    >
                      <X size={12} strokeWidth={2.5} />
                    </button>
                  )}
                </span>
              ))}

              {/* Botão Gestor: Adicionar Técnico */}
              {isGestor && (
                <button
                  type="button"
                  onClick={() => {
                    carregarUsuarios();
                    setShowAddMemberModal(true);
                  }}
                  title="Gerenciar equipe ou acrescentar operador/navegador"
                  style={{
                    fontSize: '11px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    backgroundColor: 'rgba(255, 255, 255, 0.06)',
                    color: 'var(--text-main)',
                    border: '1px dashed var(--border-color)',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <UserPlus size={12} color="var(--primary)" />
                  <span>+ Adicionar Técnico</span>
                </button>
              )}
            </div>
            )}
          </div>
        </div>

        {/* Ações: Novo Registro à vista; o resto no menu "Mais" */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {(() => {
            const itens: Array<{ chave: string; icone: React.ReactNode; titulo: string; sub: string; acao: () => void; perigo?: boolean; carregando?: boolean }> = [];
            if (isGestor && servico.categoria === 'VISTORIA' && verValores) {
              itens.push({ chave: 'converter', icone: <ArrowRightCircle size={16} color="var(--primary)" />, titulo: 'Converter em Obra', sub: 'Definir metas e valores', acao: () => setShowConverterModal(true) });
            }
            if (isGestor && servico.categoria !== 'VISTORIA' && percentualConcluido >= 100 && servico.status !== 'CONCLUIDO') {
              itens.push({ chave: 'concluir', icone: <CheckCircle2 size={16} color="#2ECC71" />, titulo: 'Marcar como concluída', sub: `${metrosTotalPrevisto} m previstos executados`, acao: handleConcluirServico });
            }
            if (isGestor) {
              itens.push({ chave: 'editar', icone: <Edit size={16} color="var(--primary)" />, titulo: 'Editar serviço', sub: 'Dados, equipe e metas', acao: () => setShowEditModal(true) });
            }
            if (!isMobile) {
              itens.push({ chave: 'relatorio', icone: gerandoRelatorioFoto ? <Loader2 size={16} className="animate-spin" /> : <FileSpreadsheet size={16} color="#2ECC71" />, titulo: gerandoRelatorioFoto ? 'Gerando relatório...' : 'Relatório fotográfico', sub: 'Baixar planilha Excel com as fotos', acao: handleExportarRelatorioFotografico, carregando: gerandoRelatorioFoto });
            }
            if (isGestor) {
              itens.push({ chave: 'excluir', icone: <Trash2 size={16} color="#E74C3C" />, titulo: 'Excluir serviço', sub: 'Apaga o serviço e os registros', acao: () => setConfirmDeleteServicoOpen(true), perigo: true });
            }
            if (itens.length === 0) return null;
            return (
              <div ref={menuAcoesRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setMenuAcoesAberto(v => !v)}
                  aria-expanded={menuAcoesAberto}
                  title="Mais ações do serviço"
                  className="btn-secondary"
                  style={{ padding: '8px 13px', fontSize: '12.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px', backgroundColor: menuAcoesAberto ? 'rgba(255,255,255,0.1)' : undefined }}
                >
                  <MoreHorizontal size={16} />
                  <span>Mais</span>
                  <ChevronDown size={14} style={{ opacity: 0.7, transition: 'transform 0.15s ease', transform: menuAcoesAberto ? 'rotate(180deg)' : 'none' }} />
                </button>
                {menuAcoesAberto && (
                  <div
                    role="menu"
                    style={{ position: 'absolute', top: 'calc(100% + 6px)', right: 0, minWidth: 250, backgroundColor: '#1E293B', border: '1px solid #334155', borderRadius: 10, boxShadow: '0 12px 28px rgba(0,0,0,0.5)', padding: 6, zIndex: 300, display: 'flex', flexDirection: 'column', gap: 2 }}
                  >
                    {itens.map((it) => (
                      <React.Fragment key={it.chave}>
                        {it.perigo && <div style={{ height: 1, backgroundColor: '#334155', margin: '4px 6px' }} />}
                        <button
                          type="button"
                          role="menuitem"
                          disabled={it.carregando}
                          onClick={() => { setMenuAcoesAberto(false); it.acao(); }}
                          style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '9px 10px', borderRadius: 7, border: 'none', backgroundColor: 'transparent', color: it.perigo ? '#F87171' : '#F1F5F9', cursor: it.carregando ? 'wait' : 'pointer', textAlign: 'left' }}
                          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = it.perigo ? 'rgba(231, 76, 60, 0.12)' : 'rgba(255,255,255,0.08)'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                        >
                          <span style={{ flexShrink: 0, display: 'inline-flex' }}>{it.icone}</span>
                          <span style={{ display: 'flex', flexDirection: 'column' }}>
                            <span style={{ fontSize: 13, fontWeight: 700 }}>{it.titulo}</span>
                            <span style={{ fontSize: 11, color: '#94A3B8' }}>{it.sub}</span>
                          </span>
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Botão Novo Registro (Projetos só visualiza) */}
          {!isProjetos && (
          <button
            onClick={handleOpenNovoRegistroComLeitura}
            className="header-action-btn"
          >
            <Camera size={16} />
            <span>Novo Registro</span>
          </button>
          )}
        </div>
      </div>

      {/* ALERTA DE MANUTENÇÃO PREVENTIVA DA FROTA NA OBRA */}
      {alertasFrotaObra.length > 0 && (
        <div
          style={{
            backgroundColor: alertasFrotaObra.some((a) => a.statusGeral === 'VENCIDO')
              ? 'rgba(231, 76, 60, 0.12)'
              : 'rgba(243, 156, 18, 0.12)',
            border: `1px solid ${
              alertasFrotaObra.some((a) => a.statusGeral === 'VENCIDO') ? '#E74C3C' : '#F39C12'
            }`,
            borderRadius: '12px',
            padding: '12px 16px',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
            fontSize: '13px',
          }}
        >
          <AlertTriangle
            size={18}
            style={{
              color: alertasFrotaObra.some((a) => a.statusGeral === 'VENCIDO') ? '#F87171' : '#FBBF24',
              flexShrink: 0,
              marginTop: '2px',
            }}
          />
          <div style={{ flex: 1 }}>
            <strong style={{ color: 'var(--text-main)' }}>
              Atenção à Manutenção Preventiva da Frota nesta Obra:
            </strong>
            <div style={{ color: 'var(--text-muted)', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {alertasFrotaObra.map((a) => {
                const unit = a.veiculo.unidade_medida === 'HORAS' ? 'h' : 'km';
                const itens = [...a.vencidas, ...a.proximas]
                  .map((p) => `${p.nome} (${p.restante <= 0 ? `vencida ${Math.abs(p.restante)}${unit}` : `faltam ${p.restante}${unit}`})`)
                  .join(', ');
                return (
                  <span key={a.veiculo.id}>
                    • <strong style={{ color: 'var(--text-main)' }}>{a.veiculo.nome}</strong>: {itens}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 3. FILTRO DE PERÍODO (MÊS) + OVERVIEW CARDS ROW */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '10px 14px',
          boxShadow: 'var(--shadow-sm)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-muted)', fontSize: '11.5px', fontWeight: 700, textTransform: 'uppercase' }}>
          <Calendar size={14} style={{ color: 'var(--primary)' }} />
          <span>Período exibido:</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setMesFilter(currentMesRef)}
            style={{
              padding: '5px 12px',
              borderRadius: '20px',
              fontSize: '11px',
              fontWeight: 700,
              backgroundColor: mesFilter === currentMesRef ? 'var(--primary)' : 'var(--bg-app)',
              color: mesFilter === currentMesRef ? '#FFFFFF' : 'var(--text-muted)',
              border: `1px solid ${mesFilter === currentMesRef ? 'var(--primary)' : 'var(--border-color)'}`,
              cursor: 'pointer'
            }}
          >
            Mês Atual ({formatMesLabel(currentMesRef)})
          </button>

          <button
            type="button"
            onClick={() => setMesFilter('ALL')}
            style={{
              padding: '5px 12px',
              borderRadius: '20px',
              fontSize: '11px',
              fontWeight: 700,
              backgroundColor: mesFilter === 'ALL' ? 'var(--primary)' : 'var(--bg-app)',
              color: mesFilter === 'ALL' ? '#FFFFFF' : 'var(--text-muted)',
              border: `1px solid ${mesFilter === 'ALL' ? 'var(--primary)' : 'var(--border-color)'}`,
              cursor: 'pointer'
            }}
          >
            Todo o Histórico
          </button>

          {availableMonths.filter(m => m !== currentMesRef).length > 0 && (
            <select
              aria-label="Selecionar mês"
              value={mesFilter !== 'ALL' && mesFilter !== currentMesRef ? mesFilter : ''}
              onChange={(e) => {
                if (e.target.value) setMesFilter(e.target.value);
              }}
              style={{
                padding: '5px 10px',
                borderRadius: '20px',
                fontSize: '11px',
                fontWeight: 700,
                backgroundColor: mesFilter !== 'ALL' && mesFilter !== currentMesRef ? 'var(--primary)' : 'var(--bg-app)',
                color: mesFilter !== 'ALL' && mesFilter !== currentMesRef ? '#FFFFFF' : 'var(--text-muted)',
                border: `1px solid ${mesFilter !== 'ALL' && mesFilter !== currentMesRef ? 'var(--primary)' : 'var(--border-color)'}`,
                cursor: 'pointer',
                outline: 'none'
              }}
            >
              <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}>
                Outro mês...
              </option>
              {availableMonths
                .filter(m => m !== currentMesRef)
                .map(m => (
                  <option key={m} value={m} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)' }}>
                    {formatMesLabel(m)}
                  </option>
                ))}
            </select>
          )}
        </div>
      </div>

      {isMobile && servico.categoria !== 'VISTORIA' && (
        <button
          type="button"
          onClick={() => setIndicadoresAbertos(v => !v)}
          aria-expanded={indicadoresAbertos}
          style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid rgba(240, 90, 34, 0.45)', backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', cursor: 'pointer', textAlign: 'left' }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 10.5, fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase' }}>
              {visaoCompleta ? `Produção do mês (${formatMesLabel(currentMesRef)})` : `Meus metros no mês (${formatMesLabel(currentMesRef)})`}
            </span>
            <strong style={{ fontSize: 20, fontWeight: 800, color: 'var(--primary)' }}>{metrosMesAtual.toFixed(1)}m</strong>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)', marginLeft: 8 }}>{indicadoresAbertos ? 'Ocultar indicadores' : 'Ver indicadores'}</span>
          </div>
          <ChevronDown size={18} style={{ color: 'var(--text-muted)', flexShrink: 0, transition: 'transform 0.2s ease', transform: indicadoresAbertos ? 'rotate(180deg)' : 'none' }} />
        </button>
      )}

      {(!isMobile || indicadoresAbertos || servico.categoria === 'VISTORIA') && (<>
      {servico.categoria === 'VISTORIA' ? null : (
      <div 
        style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : isGestor ? 'repeat(auto-fit, minmax(180px, 1fr))' : 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '12px'
        }}
      >
        {/* Card Fixo: Produção do Mês Atual (no celular já aparece no botão de indicadores) */}
        {!isMobile && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid rgba(240, 90, 34, 0.45)',
            borderRadius: 'var(--radius-md)',
            padding: '14px 16px',
            boxShadow: 'var(--shadow-sm)'
          }}
        >
          <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', display: 'block' }}>
            {visaoCompleta ? `Produção do Mês (${formatMesLabel(currentMesRef)})` : `Meus Metros no Mês (${formatMesLabel(currentMesRef)})`}
          </span>
          <strong style={{ fontSize: '22px', fontWeight: 800, color: 'var(--primary)', display: 'block', margin: '4px 0' }}>
            {metrosMesAtual.toFixed(1)}m
          </strong>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {barrasMesAtual.length} apontamento{barrasMesAtual.length === 1 ? '' : 's'} neste mês
          </span>
        </div>
        )}

        {/* Card 1: Progresso / Meus Metros no Período */}
        <div 
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '14px 16px',
            boxShadow: 'var(--shadow-sm)'
          }}
        >
          <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block' }}>
            {visaoCompleta
              ? 'Progresso do Serviço'
              : mesFilter === 'ALL'
                ? 'Meus Metros (Acumulado)'
                : `Meus Metros (${formatMesLabel(mesFilter)})`}
          </span>
          {visaoCompleta ? (
            <>
              <strong style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text-main)', display: 'block', margin: '4px 0' }}>
                {percentualConcluido}%
              </strong>
              <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--bg-app)', borderRadius: '3px', overflow: 'hidden', marginTop: '6px' }}>
                <div 
                  style={{ 
                    width: `${percentualConcluido}%`, 
                    height: '100%', 
                    backgroundColor: 'var(--primary)', 
                    transition: 'width 0.4s ease' 
                  }} 
                />
              </div>
            </>
          ) : (
            <>
              <strong style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text-main)', display: 'block', margin: '4px 0' }}>
                {metrosTecnico.toFixed(1)}m
              </strong>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Acumulado total: {metrosTecnicoAcumulado.toFixed(1)}m ({barrasVisiveis.length} reg.)
              </span>
            </>
          )}
        </div>

        {/* Card 2: Metros Realizados / Meus Registros */}
        <div 
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '14px 16px',
            boxShadow: 'var(--shadow-sm)'
          }}
        >
          <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block' }}>
            {visaoCompleta
              ? 'Metros Realizados (Total)'
              : mesFilter === 'ALL'
                ? 'Meus Registros (Total)'
                : `Meus Registros (${formatMesLabel(mesFilter)})`}
          </span>
          {visaoCompleta ? (
            <>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', margin: '4px 0' }}>
                <strong style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text-main)' }}>
                  {metrosExecutadosTotal}m
                </strong>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  / {metrosTotalPrevisto}m
                </span>
              </div>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {barras.length} registros no total
              </span>
            </>
          ) : (
            <>
              <strong style={{ fontSize: '22px', fontWeight: 800, color: 'var(--text-main)', display: 'block', margin: '4px 0' }}>
                {barrasPeriodo.length}
              </strong>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {mesFilter === 'ALL' ? 'Apontamentos no seu nome' : `De ${barrasVisiveis.length} no acumulado`}
              </span>
            </>
          )}
        </div>

        {/* Card 3: Caixas */}
        <div 
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '14px 16px',
            boxShadow: 'var(--shadow-sm)'
          }}
        >
          <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block' }}>
            {visaoCompleta ? 'Possui Caixa' : 'Minhas Caixas'}
          </span>
          <strong style={{ fontSize: '22px', fontWeight: 800, color: 'var(--success)', display: 'block', margin: '4px 0' }}>
            {visaoCompleta ? totalComCaixa : totalComCaixaVisiveis}
          </strong>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {visaoCompleta ? `${totalSemCaixa} sem caixa` : `${totalSemCaixaVisiveis} canalizações`}
          </span>
        </div>

        {/* Card 4: Retorno Financeiro (Apenas quem vê valores - NUNCA para técnicos) */}
        {isGestor && verValores && (
          <div 
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-md)',
              padding: '14px 16px',
              boxShadow: 'var(--shadow-sm)'
            }}
          >
            <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block' }}>
              Retorno Financeiro
            </span>
            <strong style={{ fontSize: '18px', fontWeight: 800, color: 'var(--success)', display: 'block', margin: '4px 0' }}>
              R$ {retornoCalculado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </strong>
            <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
              {servico.cenario_financeiro === 'VALOR_METRO' && (
                servico.tabela_diametros && servico.tabela_diametros.length > 1
                  ? `${servico.tabela_diametros.length} Diâmetros Contratados`
                  : `R$ ${servico.valor_metro}/m`
              )}
              {servico.cenario_financeiro === 'FATOR_DIAMETRO_METRO' && `Fator ${servico.fator_financeiro || 0.8} (diâmetro real)`}
              {servico.cenario_financeiro === 'VALOR_FECHADO' && `Valor Fechado`}
            </span>
          </div>
        )}

        {/* Card 5: Custo Operacional 2x (Apenas quem vê valores) */}
        {isGestor && verValores && (
          <div 
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: 'var(--radius-md)',
              padding: '14px 16px',
              boxShadow: 'var(--shadow-sm)'
            }}
          >
            <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block' }}>
              Custo Operacional (2x)
            </span>
            <strong style={{ fontSize: '18px', fontWeight: 800, color: '#E74C3C', display: 'block', margin: '4px 0' }}>
              R$ {custoEquipeTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </strong>
            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              2x R$ {custoMetro.toFixed(2)}/m (50% Nav / 50% Op)
            </span>
          </div>
        )}
      </div>
      )}

      {/* Quadro: Progresso por Diâmetro Contratado (Apenas Gestores/Admin) */}
      {visaoCompleta && progressoDiametros.length > 0 && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '16px 20px',
            boxShadow: 'var(--shadow-sm)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Progresso por Diâmetro Contratado
              </span>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                ({progressoDiametros.length} diâmetros configurados)
              </span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
            {progressoDiametros.map(p => (
              <div
                key={chaveItemTabela(p)}
                style={{
                  backgroundColor: 'var(--bg-app)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{
                      backgroundColor: 'rgba(240, 90, 34, 0.12)',
                      color: 'var(--primary)',
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '12px',
                      fontWeight: 800
                    }}>
                      {isFaixa(p) ? `Ø ${labelFaixa(p.diametro_min_mm, p.diametro_max_mm)}` : p.diametro}
                    </span>
                    {verValores && (
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      R$ {Number(p.valor_metro || 0).toFixed(2)}/m
                    </span>
                    )}
                  </div>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: p.percentual >= 100 ? 'var(--success)' : 'var(--primary)'
                  }}>
                    {p.percentual}%
                  </span>
                </div>

                {/* Barra de Progresso */}
                <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--border-color)', borderRadius: '3px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${p.percentual}%`,
                      height: '100%',
                      backgroundColor: p.percentual >= 100 ? 'var(--success)' : 'var(--primary)',
                      transition: 'width 0.3s ease'
                    }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', marginTop: '2px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>
                    <strong>{p.executado.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}m</strong> de {p.metragem_prevista}m
                  </span>
                  {verValores && (
                  <strong style={{ color: 'var(--success)' }}>
                    R$ {p.faturamento.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </strong>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      </>)}

      {/* 4. SUBHEADER TABS: FOTOS | MAPA (PADRÃO JLE) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        
        {/* Navigation Tabs */}
        <div style={{ display: 'flex', gap: '24px', borderBottom: '1px solid var(--border-color)', paddingBottom: '2px' }}>
          <button
            onClick={() => setActiveTab('fotos')}
            style={{
              padding: '8px 4px',
              fontSize: '13.5px',
              fontWeight: 700,
              color: activeTab === 'fotos' ? 'var(--primary)' : 'var(--text-muted)',
              borderBottom: `2px solid ${activeTab === 'fotos' ? 'var(--primary)' : 'transparent'}`,
              backgroundColor: 'transparent',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <ImageIcon size={16} />
            <span>Fotos ({barrasVisiveis.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('mapa')}
            style={{
              padding: '8px 4px',
              fontSize: '13.5px',
              fontWeight: 700,
              color: activeTab === 'mapa' ? 'var(--primary)' : 'var(--text-muted)',
              borderBottom: `2px solid ${activeTab === 'mapa' ? 'var(--primary)' : 'transparent'}`,
              backgroundColor: 'transparent',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <MapIcon size={16} />
            <span>Mapa</span>
          </button>
        </div>

        {/* Visualização de Fotos */}
        {activeTab === 'fotos' && (
          <>
            {/* Filter Pills and Sort Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: isMobile ? 'nowrap' : 'wrap', gap: isMobile ? '6px' : '10px' }}>
              {/* Pills */}
              <div style={{ display: 'flex', gap: '6px', flexWrap: isMobile ? 'nowrap' : 'wrap', minWidth: 0 }}>
                <button
                  onClick={() => setFilterType('TODOS')}
                  style={{
                    padding: isMobile ? '7px 10px' : '6px 14px',
                    borderRadius: '20px',
                    fontSize: '11px',
                    whiteSpace: 'nowrap',
                    fontWeight: 700,
                    backgroundColor: filterType === 'TODOS' ? 'var(--primary)' : 'var(--bg-card)',
                    color: filterType === 'TODOS' ? '#FFFFFF' : 'var(--text-muted)',
                    border: `1px solid ${filterType === 'TODOS' ? 'var(--primary)' : 'var(--border-color)'}`,
                    cursor: 'pointer'
                  }}
                >
                  {isMobile ? 'Todos' : 'TODOS'} ({barrasPeriodo.length})
                </button>

                <button
                  onClick={() => setFilterType('COM_CAIXA')}
                  style={{
                    padding: isMobile ? '7px 10px' : '6px 14px',
                    borderRadius: '20px',
                    fontSize: '11px',
                    whiteSpace: 'nowrap',
                    fontWeight: 700,
                    backgroundColor: filterType === 'COM_CAIXA' ? 'var(--primary)' : 'var(--bg-card)',
                    color: filterType === 'COM_CAIXA' ? '#FFFFFF' : 'var(--text-muted)',
                    border: `1px solid ${filterType === 'COM_CAIXA' ? 'var(--primary)' : 'var(--border-color)'}`,
                    cursor: 'pointer'
                  }}
                >
                  {isMobile ? 'C/ caixa' : 'POSSUI CAIXA'} ({totalComCaixaVisiveis})
                </button>

                <button
                  onClick={() => setFilterType('SEM_CAIXA')}
                  style={{
                    padding: isMobile ? '7px 10px' : '6px 14px',
                    borderRadius: '20px',
                    fontSize: '11px',
                    whiteSpace: 'nowrap',
                    fontWeight: 700,
                    backgroundColor: filterType === 'SEM_CAIXA' ? 'var(--primary)' : 'var(--bg-card)',
                    color: filterType === 'SEM_CAIXA' ? '#FFFFFF' : 'var(--text-muted)',
                    border: `1px solid ${filterType === 'SEM_CAIXA' ? 'var(--primary)' : 'var(--border-color)'}`,
                    cursor: 'pointer'
                  }}
                >
                  {isMobile ? 'S/ caixa' : 'SEM CAIXA'} ({totalSemCaixaVisiveis})
                </button>
              </div>

              {/* Right: Count, Export Excel and Sort */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                {!isMobile && (
                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                  {filteredBarras.length} fotos
                </span>
                )}

                {!isMobile && (
                <button
                  type="button"
                  onClick={handleExportarRelatorioFotografico}
                  disabled={gerandoRelatorioFoto}
                  title="Exportar fotos deste serviço em planilha Excel (.xlsx)"
                  style={{
                    padding: '5px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: 'rgba(240, 90, 34, 0.12)',
                    border: '1px solid rgba(240, 90, 34, 0.35)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: gerandoRelatorioFoto ? 'wait' : 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => {
                    if (!gerandoRelatorioFoto) {
                      e.currentTarget.style.backgroundColor = 'var(--primary)';
                      e.currentTarget.style.color = '#FFFFFF';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!gerandoRelatorioFoto) {
                      e.currentTarget.style.backgroundColor = 'rgba(240, 90, 34, 0.12)';
                      e.currentTarget.style.color = 'var(--primary)';
                    }
                  }}
                >
                  {gerandoRelatorioFoto ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <FileSpreadsheet size={12} />
                  )}
                  <span>{gerandoRelatorioFoto ? 'Gerando...' : 'Fotos Excel'}</span>
                </button>
                )}

                <button
                  onClick={() => setSortOrder(prev => prev === 'DESC' ? 'ASC' : 'DESC')}
                  title={sortOrder === 'DESC' ? 'Mais recentes primeiro (toque para inverter)' : 'Mais antigos primeiro (toque para inverter)'}
                  aria-label={sortOrder === 'DESC' ? 'Ordenação: mais recentes primeiro' : 'Ordenação: mais antigos primeiro'}
                  style={{
                    padding: isMobile ? '6px 9px' : '5px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border-color)',
                    borderRadius: isMobile ? '20px' : 'var(--radius-sm)',
                    color: 'var(--text-muted)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer'
                  }}
                >
                  <ArrowUpDown size={isMobile ? 15 : 12} />
                  {!isMobile && <span>{sortOrder === 'DESC' ? 'MAIS RECENTES (NOVO → ANTIGO)' : 'MAIS ANTIGOS (ANTIGO → NOVO)'}</span>}
                </button>
              </div>
            </div>

            {/* Photo Cards Grid (Layout Compacto Padrão JLE) */}
            {filteredBarras.length === 0 ? (
              <div 
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-color)',
                  padding: '48px',
                  textAlign: 'center',
                  color: 'var(--text-muted)'
                }}
              >
                <Camera size={44} style={{ marginBottom: '12px', color: 'var(--border-color)' }} />
                <h3 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-main)' }}>Nenhum registro fotográfico encontrado</h3>
                <p style={{ fontSize: '12px', marginTop: '4px' }}>
                  {isGestor 
                    ? 'Clique no botão "+ Novo Registro" para apontar a metragem e capturar a foto do local.'
                    : 'Nenhum apontamento registrado em seu nome nesta obra.'}
                </p>
              </div>
            ) : (
              <div className="photo-grid">
                {filteredBarras.map((b) => {
                  const mBarra = (b.tipo_registro === 'CAIXA' || (b.tem_caixa && !b.diametro)) ? 0 : (b.metros ?? 3);
                  let valorCard = 0;
                  if (servico.cenario_financeiro === 'VALOR_METRO') {
                    valorCard = mBarra * calcularValorMetroBarra(servico, b.diametro);
                  } else if (servico.cenario_financeiro === 'FATOR_DIAMETRO_METRO') {
                    const diamDefault = Number(servico.diametro_furo_mm) || 150;
                    const fator = Number(servico.fator_financeiro) || 0.8;
                    const numDiam = parseFloat(String(b.diametro || '').replace(/[^\d.]/g, '')) || diamDefault;
                    valorCard = mBarra * fator * numDiam;
                  } else if (servico.cenario_financeiro === 'VALOR_FECHADO') {
                    const prev = Number(servico.metragem_prevista_total) || 1000;
                    valorCard = prev > 0 ? (mBarra / prev) * (Number(servico.valor_total_fechado) || 0) : 0;
                  }

                  const { meta: bMeta } = parseBarraObservacao(b.observacao);
                  const rawOs = (b.numero_os || bMeta.numero_os || '').trim();
                  const osDisplay = rawOs 
                    ? (rawOs.toUpperCase().startsWith('OS') ? rawOs : `OS: ${rawOs}`) 
                    : '';

                  return (
                    <div
                      key={b.id}
                      onClick={() => setSelectedBarraDetails(b)}
                      style={{
                        backgroundColor: 'var(--bg-card)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '10px',
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        boxShadow: 'var(--shadow-sm)',
                        cursor: 'pointer',
                        transition: 'transform 0.2s ease, border-color 0.2s ease'
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.borderColor = 'var(--primary)';
                        e.currentTarget.style.transform = 'translateY(-2px)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.borderColor = 'var(--border-color)';
                        e.currentTarget.style.transform = 'translateY(0)';
                      }}
                    >
                      {/* Photo Area 4:3 Aspect */}
                      <div 
                        style={{
                          width: '100%',
                          aspectRatio: '4 / 3',
                          backgroundColor: '#0D1C24',
                          position: 'relative',
                          overflow: 'hidden',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        {b.foto_url ? (
                          <img 
                            src={b.foto_url} 
                            alt={`Registro ${b.numero_barra}`} 
                            loading="lazy"
                            decoding="async"
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', color: 'var(--text-muted)', gap: '4px' }}>
                            <Camera size={20} />
                            <span style={{ fontSize: '10px' }}>Sem foto</span>
                          </div>
                        )}

                        {/* Diâmetro em Destaque no Topo Esquerdo da Foto */}
                        {b.diametro && (
                          <div 
                            style={{
                              position: 'absolute',
                              top: '6px',
                              left: '6px',
                              backgroundColor: 'rgba(0, 180, 216, 0.92)',
                              color: '#FFFFFF',
                              padding: '2px 7px',
                              borderRadius: '4px',
                              fontSize: '10.5px',
                              fontWeight: 800,
                              fontFamily: 'var(--font-mono)',
                              boxShadow: '0 2px 4px rgba(0,0,0,0.5)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '3px'
                            }}
                          >
                            <span>Ø {b.diametro.toUpperCase().includes('DN') ? b.diametro : `DN ${b.diametro}`}</span>
                          </div>
                        )}

                        {/* Tag Superior Direita: Número da OS no lugar da metragem */}
                        {osDisplay ? (
                          <div 
                            style={{
                              position: 'absolute',
                              top: '6px',
                              right: '6px',
                              backgroundColor: 'rgba(0, 0, 0, 0.82)',
                              border: '1px solid rgba(255, 255, 255, 0.25)',
                              color: '#FFFFFF',
                              padding: '2px 7px',
                              borderRadius: '4px',
                              fontSize: '10px',
                              fontWeight: 800,
                              fontFamily: 'var(--font-mono)',
                              boxShadow: '0 2px 4px rgba(0,0,0,0.5)',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '3px'
                            }}
                          >
                            <span>{(b.tem_caixa || b.tipo_registro === 'CAIXA') ? `📦 ${osDisplay}` : osDisplay}</span>
                          </div>
                        ) : (b.tem_caixa || b.tipo_registro === 'CAIXA') ? (
                          <div 
                            style={{
                              position: 'absolute',
                              top: '6px',
                              right: '6px',
                              backgroundColor: 'rgba(39, 174, 96, 0.9)',
                              color: '#FFFFFF',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '10px',
                              fontWeight: 800,
                              boxShadow: '0 2px 4px rgba(0,0,0,0.5)'
                            }}
                          >
                            📦 CAIXA
                          </div>
                        ) : null}
                      </div>

                      {/* Card Footer Info (Idêntico ao App JLE) */}
                      <div style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        
                        {/* Title: REGISTRO N */}
                        <strong style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF' }}>
                          REGISTRO {b.numero_barra}
                        </strong>

                        {/* Sub-label Tipo */}
                        <span 
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            color: (b.tem_caixa || b.tipo_registro === 'CAIXA') ? 'var(--success)' : '#2A8ACC',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px'
                          }}
                        >
                          <Camera size={10} />
                          <span>
                            {isRegistroVistoria(b)
                              ? 'VISTORIA'
                              : (b.tem_caixa || b.tipo_registro === 'CAIXA')
                              ? 'CAIXA'
                              : b.tipo_registro === 'LANCAMENTO_CABO'
                                ? `CABO${b.tipo_cabo ? ` (${b.tipo_cabo})` : ''}`
                                : b.tipo_registro === 'VALA_ABERTA'
                                  ? 'VALA ABERTA'
                                  : 'CANALIZAÇÃO'}
                          </span>
                        </span>

                        {/* Date Timestamp */}
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                          {b.created_at || b.data_registro || b.horario_registro
                            ? new Date(b.created_at || b.data_registro || b.horario_registro!).toLocaleString('pt-BR')
                            : new Date().toLocaleString('pt-BR')}
                        </span>

                        {/* Badges Row */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginTop: '2px', flexWrap: 'wrap' }}>
                          {(!b.tem_caixa && b.tipo_registro !== 'CAIXA' && !isRegistroVistoria(b)) && (
                            <span 
                              style={{
                                fontSize: '9px',
                                fontWeight: 800,
                                padding: '2px 6px',
                                borderRadius: '3px',
                                backgroundColor: 'rgba(240, 90, 34, 0.15)',
                                color: 'var(--primary)',
                                fontFamily: 'var(--font-mono)'
                              }}
                            >
                              {b.metros || 3}m
                            </span>
                          )}

                          {b.diametro && (
                            <span 
                              style={{
                                fontSize: '9px',
                                fontWeight: 800,
                                padding: '2px 5px',
                                borderRadius: '3px',
                                backgroundColor: 'rgba(0, 180, 216, 0.15)',
                                color: '#00B4D8'
                              }}
                            >
                              Ø {b.diametro.toUpperCase().includes('DN') ? b.diametro : `DN ${b.diametro}`}
                            </span>
                          )}

                          {!isRegistroVistoria(b) && (
                          <span 
                            style={{
                              fontSize: '9px',
                              fontWeight: 800,
                              padding: '2px 6px',
                              borderRadius: '3px',
                              backgroundColor: (b.tem_caixa || b.tipo_registro === 'CAIXA') ? 'rgba(39, 174, 96, 0.15)' : 'rgba(231, 76, 60, 0.15)',
                              color: (b.tem_caixa || b.tipo_registro === 'CAIXA') ? 'var(--success)' : 'var(--danger)',
                              textTransform: 'uppercase'
                            }}
                          >
                            {(b.tem_caixa || b.tipo_registro === 'CAIXA') ? '📦 CAIXA' : 'SEM CAIXA'}
                          </span>
                          )}
                        </div>

                        {/* Registrado por e Mês de Referência */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '9.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          <span>Por: <strong style={{ color: 'var(--text-main)' }}>{b.registrado_por_nome || 'Técnico'}</strong></span>
                          {b.mes_referencia && (
                            <span style={{ color: '#B37DDB', fontWeight: 700 }}>📅 {b.mes_referencia}</span>
                          )}
                        </div>

                        {/* Valor na cara do card (Apenas Gestores/Admin) */}
                        {isGestor && verValores && valorCard > 0 && (
                          <div style={{
                            marginTop: '4px',
                            padding: '4px 8px',
                            borderRadius: '6px',
                            backgroundColor: 'rgba(46, 204, 113, 0.12)',
                            border: '1px solid rgba(46, 204, 113, 0.28)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center'
                          }}>
                            <span style={{ fontSize: '9px', color: '#8BA6B5', fontWeight: 700, textTransform: 'uppercase' }}>Valor:</span>
                            <span style={{ fontSize: '12px', fontWeight: 900, color: '#2ECC71', fontFamily: 'var(--font-mono)' }}>
                              R$ {valorCard.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}

                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Visualização do Mapa */}
        {activeTab === 'mapa' && visaoCompleta && servico && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              disabled={gerandoKmz}
              onClick={() => {
                if (!servico) return;
                setGerandoKmz(true);
                try {
                  const r = baixarKmzObra(servico, furo ? [furo] : [], barrasVisiveis);
                  showToast(`KMZ gerado com ${r.pontos} registros. Abra no Google Earth ou Google Maps.`, 'success');
                } catch (err: any) {
                  showToast(err?.message || 'Não foi possível gerar o KMZ.', 'error');
                } finally {
                  setGerandoKmz(false);
                }
              }}
              title="Baixar o mapa desta obra em KMZ (Google Earth, Google Maps, QGIS, AutoCAD)"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: '1px solid rgba(240, 90, 34, 0.45)', backgroundColor: 'rgba(240, 90, 34, 0.12)', color: 'var(--primary)', fontSize: 12, fontWeight: 800, cursor: gerandoKmz ? 'wait' : 'pointer' }}
            >
              <MapIcon size={14} />
              {gerandoKmz ? 'Gerando...' : 'Exportar KMZ'}
            </button>
          </div>
        )}
        {activeTab === 'mapa' && (
          <MapView
            barras={barrasVisiveis}
            onSelectPhoto={(url) => {
              const matched = barras.find(b => b.foto_url === url);
              if (matched) setSelectedBarraDetails(matched);
            }}
          />
        )}

      </div>

      {/* MODAL DE LEITURA DIÁRIA OBRIGATÓRIA */}
      <LeituraDiariaModal
        isOpen={showLeituraDiariaModal}
        veiculos={veiculosPendentesHoje}
        servicoNome={servico?.nome}
        onClose={() => setShowLeituraDiariaModal(false)}
        onSuccess={() => {
          setShowLeituraDiariaModal(false);
          setVeiculosPendentesHoje([]);
          setShowAddModal(true);
        }}
      />

      {/* MODAL DE NOVO REGISTRO (PORTAL CENTRALIZADO) */}
      <RodEntryModal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        nextBarraNumber={barras.length + 1}
        servico={servico}
        onSubmit={handleAddBarra}
        loading={savingBarra}
        source="OBRA_DETALHES"
      />

      {/* MODAL DETALHES DO REGISTRO (PADRÃO JLE COM TOOLBAR DE ZOOM E INFORMAÇÕES) */}
      <RegistroDetalhesModal
        isOpen={Boolean(selectedBarraDetails)}
        onClose={() => setSelectedBarraDetails(null)}
        barra={selectedBarraDetails}
        servico={servico}
        isGestor={isGestor}
        onDelete={handleDeleteBarraById}
        onBarraUpdated={async (updated) => {
          setBarras(prev => {
            let running = 0;
            return prev.map(b => {
              const item = b.id === updated.id ? { ...b, ...updated } : b;
              const isCaixa = item.tipo_registro === 'CAIXA' || (Boolean(item.tem_caixa) && !item.diametro);
              const m = isCaixa ? 0 : (item.metros !== undefined && item.metros !== null ? Number(item.metros) : 3);
              running += m;
              return { ...item, metros_acumulados: running };
            });
          });
          setSelectedBarraDetails(updated);
          await fetchDados();
        }}
      />

      {/* MODAL GERENCIAR EQUIPE DA OBRA (APENAS GESTOR) */}
      {showAddMemberModal && createPortal(
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(5, 12, 16, 0.88)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 999999,
          padding: '16px'
        }}>
          <div style={{
            width: '100%',
            maxWidth: '440px',
            backgroundColor: '#0D1C24',
            borderRadius: '12px',
            border: '1px solid var(--border-color)',
            padding: '20px',
            boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            maxHeight: '90vh',
            overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ padding: '8px', borderRadius: '8px', backgroundColor: 'rgba(240, 90, 34, 0.15)', color: 'var(--primary)' }}>
                  <Users size={18} />
                </div>
                <div>
                  <h3 style={{ fontSize: '15px', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
                    Gerenciar Equipe da Obra
                  </h3>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Adicione ou remova operadores e navegadores deste serviço
                  </span>
                </div>
              </div>
              <button onClick={() => setShowAddMemberModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}>
                <X size={18} />
              </button>
            </div>

            {/* LISTA DE INTEGRANTES ATUAIS COM BOTÃO DE REMOÇÃO */}
            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '8px', textTransform: 'uppercase' }}>
                Integrantes Atualmente Vinculados ({currentNavegadores.length + currentOperadores.length + currentAuxiliares.length})
              </label>

              {currentNavegadores.length === 0 && currentOperadores.length === 0 && currentAuxiliares.length === 0 ? (
                <div style={{ padding: '12px', textAlign: 'center', backgroundColor: 'var(--bg-app)', borderRadius: '6px', border: '1px dashed var(--border-color)', color: 'var(--text-muted)', fontSize: '12px' }}>
                  Ninguém vinculado a este serviço ainda.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {currentNavegadores.map((nav, idx) => (
                    <div
                      key={`modal-nav-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(240, 90, 34, 0.08)',
                        border: '1px solid rgba(240, 90, 34, 0.25)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px' }}>
                        <span>🧭</span>
                        <span style={{ color: 'var(--primary)', fontWeight: 600 }}>Navegador:</span>
                        <strong style={{ color: 'var(--text-main)' }}>{nav.nome}</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMemberToRemove({ id: nav.id, nome: nav.nome, perfil: 'NAVEGADOR' });
                        }}
                        title={`Remover navegador ${nav.nome}`}
                        style={{
                          background: 'rgba(231, 76, 60, 0.15)',
                          border: '1px solid rgba(231, 76, 60, 0.35)',
                          color: '#FF7675',
                          borderRadius: '4px',
                          padding: '4px 8px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <Trash2 size={12} />
                        <span>Remover</span>
                      </button>
                    </div>
                  ))}

                  {currentOperadores.map((op, idx) => (
                    <div
                      key={`modal-op-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(93, 173, 226, 0.08)',
                        border: '1px solid rgba(93, 173, 226, 0.25)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px' }}>
                        <span>👷</span>
                        <span style={{ color: '#5DADE2', fontWeight: 600 }}>Operador:</span>
                        <strong style={{ color: 'var(--text-main)' }}>{op.nome}</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMemberToRemove({ id: op.id, nome: op.nome, perfil: 'OPERADOR' });
                        }}
                        title={`Remover operador ${op.nome}`}
                        style={{
                          background: 'rgba(231, 76, 60, 0.15)',
                          border: '1px solid rgba(231, 76, 60, 0.35)',
                          color: '#FF7675',
                          borderRadius: '4px',
                          padding: '4px 8px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <Trash2 size={12} />
                        <span>Remover</span>
                      </button>
                    </div>
                  ))}

                  {currentAuxiliares.map((ax) => (
                    <div
                      key={`modal-ax-${ax.id || ax.nome}`}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderRadius: '6px', backgroundColor: 'rgba(26, 188, 156, 0.08)', border: '1px solid rgba(26, 188, 156, 0.25)' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px' }}>
                        <span>🧰</span>
                        <span style={{ color: '#48C9B0', fontWeight: 600 }}>Auxiliar:</span>
                        <strong style={{ color: 'var(--text-main)' }}>{ax.nome}</strong>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMemberToRemove({ id: ax.id, nome: ax.nome, perfil: 'AUXILIAR' })}
                        title={`Retirar o auxiliar ${ax.nome}`}
                        style={{ background: 'rgba(231, 76, 60, 0.15)', border: '1px solid rgba(231, 76, 60, 0.35)', color: '#FF7675', borderRadius: '4px', padding: '4px 8px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                      >
                        <Trash2 size={12} />
                        <span>Remover</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '10px' }}>
              <span style={{ display: 'block', fontSize: '11.5px', fontWeight: 800, color: 'var(--primary)', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                + Adicionar Novo Integrante
              </span>

              {/* Seleção de Função */}
              <div style={{ marginBottom: '10px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px', textTransform: 'uppercase' }}>
                  Função
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setMembroTipo('OPERADOR')}
                    style={{
                      padding: '8px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 700,
                      border: `1px solid ${membroTipo === 'OPERADOR' ? 'var(--primary)' : 'var(--border-color)'}`,
                      backgroundColor: membroTipo === 'OPERADOR' ? 'var(--primary)' : 'var(--bg-app)',
                      color: membroTipo === 'OPERADOR' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    👷 Operador
                  </button>
                  <button
                    type="button"
                    onClick={() => setMembroTipo('NAVEGADOR')}
                    style={{
                      padding: '8px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 700,
                      border: `1px solid ${membroTipo === 'NAVEGADOR' ? 'var(--primary)' : 'var(--border-color)'}`,
                      backgroundColor: membroTipo === 'NAVEGADOR' ? 'var(--primary)' : 'var(--bg-app)',
                      color: membroTipo === 'NAVEGADOR' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    🧭 Navegador
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMembroTipo('PROJETOS'); setMembroCustomNome(''); setMembroUserId(''); }}
                    title="Somente visualização desta obra, sem valores"
                    style={{
                      padding: '8px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 700,
                      border: `1px solid ${membroTipo === 'PROJETOS' ? 'var(--primary)' : 'var(--border-color)'}`,
                      backgroundColor: membroTipo === 'PROJETOS' ? 'var(--primary)' : 'var(--bg-app)',
                      color: membroTipo === 'PROJETOS' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    📐 Projetos
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMembroTipo('AUXILIAR'); setMembroCustomNome(''); setMembroUserId(''); }}
                    title="Auxiliar não acessa o app; fica registrado para acompanhamento"
                    style={{
                      padding: '8px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 700,
                      border: `1px solid ${membroTipo === 'AUXILIAR' ? 'var(--primary)' : 'var(--border-color)'}`,
                      backgroundColor: membroTipo === 'AUXILIAR' ? 'var(--primary)' : 'var(--bg-app)',
                      color: membroTipo === 'AUXILIAR' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    🧰 Auxiliar
                  </button>
                </div>
                {membroTipo === 'AUXILIAR' && (
                  <p style={{ margin: '8px 0 0', fontSize: '11.5px', color: 'var(--text-muted)' }}>
                    O auxiliar não usa o app. Fica alocado aqui para você acompanhar onde ele está.
                  </p>
                )}
                {membroTipo === 'PROJETOS' && (
                  <p style={{ margin: '8px 0 0', fontSize: '11.5px', color: 'var(--text-muted)' }}>
                    Libera só a visualização desta obra (registros, fotos, mapa e KMZ), sem valores.
                  </p>
                )}
              </div>

              {/* Selecionar Usuário Cadastrado */}
              <div style={{ marginBottom: '10px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px', textTransform: 'uppercase' }}>
                  Selecionar Usuário do Sistema
                </label>
                <select
                  value={membroUserId}
                  onChange={(e) => {
                    setMembroUserId(e.target.value);
                    if (e.target.value) setMembroCustomNome('');
                  }}
                  style={{
                    width: '100%',
                    backgroundColor: 'var(--bg-app)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '6px',
                    padding: '9px 12px',
                    fontSize: '12.5px',
                    color: 'var(--text-main)'
                  }}
                >
                  <option value="">-- Escolha um usuário cadastrado --</option>
                  {todosUsuarios
                    .filter(u => membroTipo === 'PROJETOS'
                      ? u.perfil === 'PROJETOS' && !currentProjetos.some(p => p.id === u.id)
                      : membroTipo === 'AUXILIAR'
                      ? u.perfil === 'AUXILIAR' && !currentAuxiliares.some(a => a.id === u.id)
                      : (u.perfil === membroTipo || u.perfil === 'OPERADOR' || u.perfil === 'NAVEGADOR'))
                    .map(u => (
                      <option key={u.id} value={u.id}>
                        {u.nome} ({u.perfil})
                      </option>
                    ))}
                </select>
              </div>

              {/* Ou Nome Avulso (não vale para Projetos, que precisa de login) */}
              {membroTipo !== 'PROJETOS' && (
              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px', textTransform: 'uppercase' }}>
                  {membroTipo === 'AUXILIAR' ? 'Ou Digite o Nome do Auxiliar' : 'Ou Digite o Nome do Técnico'}
                </label>
                <input
                  type="text"
                  value={membroCustomNome}
                  onChange={(e) => {
                    setMembroCustomNome(e.target.value);
                    if (e.target.value) setMembroUserId('');
                  }}
                  placeholder="ex: João da Silva"
                  style={{
                    width: '100%',
                    backgroundColor: 'var(--bg-app)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '6px',
                    padding: '9px 12px',
                    fontSize: '12.5px',
                    color: 'var(--text-main)',
                    boxSizing: 'border-box'
                  }}
                />
              </div>
              )}

              {/* Botões de Ação */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setShowAddMemberModal(false)}
                  className="btn-secondary"
                  style={{ padding: '8px 14px', fontSize: '12px' }}
                >
                  Fechar
                </button>
                <button
                  type="button"
                  disabled={salvandoMembro || (!membroUserId && !membroCustomNome.trim())}
                  onClick={handleAddMember}
                  style={{
                    backgroundColor: (membroUserId || membroCustomNome.trim()) ? 'var(--primary)' : 'rgba(255,255,255,0.1)',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '8px 16px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: (membroUserId || membroCustomNome.trim()) ? 'pointer' : 'not-allowed',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  {salvandoMembro ? 'Adicionando...' : 'Adicionar à Obra'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL DE EDITAR SERVIÇO (PORTAL CENTRALIZADO) */}
      <NovoServicoModal
        isOpen={showEditModal}
        initialData={servico}
        onClose={() => setShowEditModal(false)}
        onSave={handleUpdateServico}
        loading={savingEditServico}
      />

      {/* Converter VISTORIA em OBRA: mesmo cadastro, agora com metas e valores */}
      <NovoServicoModal
        isOpen={showConverterModal}
        initialData={servico}
        converterEmObra
        onClose={() => setShowConverterModal(false)}
        onSave={handleUpdateServico}
        loading={savingEditServico}
      />

      {/* MODAL DE CELEBRAÇÃO (PORTAL CENTRALIZADO) */}
      <MetaCelebration
        isOpen={celebrationOpen}
        onClose={() => setCelebrationOpen(false)}
        metaMetros={celebrationData.metaMetros}
        metrosAtingidos={celebrationData.metrosAtingidos}
        tipoMeta={celebrationData.tipoMeta}
        nomeServico={servico.nome}
      />

      {/* CONFIRM DIALOG - EXCLUIR SERVIÇO */}
      <ConfirmDialog
        open={confirmDeleteServicoOpen}
        title="Excluir Serviço"
        message={`Deseja realmente excluir o serviço "${servico.nome}"? Esta ação removerá todos os registros associados.`}
        confirmLabel="Sim, Excluir"
        cancelLabel="Cancelar"
        danger={true}
        onConfirm={handleConfirmDeleteServico}
        onCancel={() => setConfirmDeleteServicoOpen(false)}
      />

      {/* CONFIRM DIALOG - EXCLUIR REGISTRO DE CAMPO */}
      <ConfirmDialog
        open={Boolean(confirmDeleteBarraId)}
        title="Excluir Registro de Campo"
        message="Deseja realmente remover este apontamento fotográfico e a metragem associada?"
        confirmLabel="Excluir Registro"
        cancelLabel="Cancelar"
        danger={true}
        onConfirm={handleConfirmDeleteBarra}
        onCancel={() => setConfirmDeleteBarraId(null)}
      />

      {/* CONFIRM DIALOG - REMOVER MEMBRO DA EQUIPE */}
      <ConfirmDialog
        open={Boolean(memberToRemove)}
        title={memberToRemove?.perfil === 'PROJETOS' ? 'Retirar acesso de Projetos' : `Remover ${memberToRemove?.perfil === 'NAVEGADOR' ? 'Navegador' : 'Operador'}`}
        message={memberToRemove?.perfil === 'PROJETOS'
          ? `Deseja retirar o acesso de "${memberToRemove?.nome}" a esta obra? Ele deixará de ver a obra no app.`
          : `Deseja realmente remover o ${memberToRemove?.perfil === 'NAVEGADOR' ? 'navegador' : 'operador'} "${memberToRemove?.nome}" da equipe deste serviço? Ele deixará de ter acesso à obra em seu painel.`}
        confirmLabel={removingMember ? "Removendo..." : "Sim, Remover"}
        cancelLabel="Cancelar"
        danger={true}
        onConfirm={handleConfirmRemoveMember}
        onCancel={() => setMemberToRemove(null)}
      />

    </div>
  );
};

export default ObraDetalhes;
