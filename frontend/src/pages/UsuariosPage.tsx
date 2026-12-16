import { labelPerfil, isPerfilGestao, podeVerValores } from '../utils/perfis';
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Usuario, PerfilUsuario, Servico, Barra } from '../types';
import { ApiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { 
  Users, 
  UserPlus, 
  Edit, 
  Trash2, 
  CheckCircle2, 
  XCircle, 
  HardHat, 
  Radio, 
  User, 
  Key, 
  X,
  Search,
  Eye,
  EyeOff,
  ShieldCheck,
  Check,
  Copy,
  Share2,
  Smartphone,
  Send,
  ExternalLink,
  Wrench,
  History
} from 'lucide-react';

const toTitleCase = (str: string): string =>
  str
    .toLowerCase()
    .split(' ')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

interface UsuariosPageProps {
  setHeaderInfo: (title: string, subtitle: string) => void;
}

export const UsuariosPage: React.FC<UsuariosPageProps> = ({ setHeaderInfo }) => {
  const { user, showToast } = useAuth();
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [perfilFilter, setPerfilFilter] = useState<string>('TODOS');

  // Modal Novo/Editar Usuário
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Usuario | null>(null);
  const [formNome, setFormNome] = useState('');
  const [formPerfil, setFormPerfil] = useState<PerfilUsuario>('OPERADOR');
  const [formUsername, setFormUsername] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formSenha, setFormSenha] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formAtivo, setFormAtivo] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modal Redefinir Senha
  const [passwordModalUser, setPasswordModalUser] = useState<Usuario | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Modal Compartilhar Credenciais (Padrão JLE)
  const [shareCredentials, setShareCredentials] = useState<{
    nome: string;
    perfil: PerfilUsuario;
    username: string;
    senha: string;
    email?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // Confirm delete state
  const [deleteUserTarget, setDeleteUserTarget] = useState<{ id: string; nome: string } | null>(null);

  // Histórico de obras: equipes atuais, registros feitos e entradas/saídas das equipes
  type Movimento = Awaited<ReturnType<typeof ApiService.getMovimentosEquipe>>[number];
  const [historico, setHistorico] = useState<{
    servicos: Servico[];
    barras: Barra[];
    furoServico: Record<string, string>;
    movimentos: Movimento[];
  } | null>(null);
  const [historicoUser, setHistoricoUser] = useState<Usuario | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ATIVOS' | 'INATIVOS'>('ATIVOS');
  const [statusTarget, setStatusTarget] = useState<Usuario | null>(null);

  const carregarHistorico = async () => {
    try {
      const [servicos, analitico, movimentos] = await Promise.all([
        ApiService.getServicos(),
        ApiService.getFurosEBarrasAnalitico(),
        ApiService.getMovimentosEquipe().catch(() => [] as Movimento[])
      ]);
      const furoServico: Record<string, string> = {};
      (analitico?.furos || []).forEach(f => { furoServico[f.id] = f.servico_id; });
      setHistorico({ servicos, barras: analitico?.barras || [], furoServico, movimentos });
    } catch (err) {
      console.warn('[usuarios] histórico de obras indisponível:', err);
    }
  };

  const fmtData = (iso?: string | null) => {
    if (!iso) return '';
    const d = iso.slice(0, 10).split('-');
    return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : iso;
  };

  /** Obras em que o usuário atua agora, onde já registrou e as movimentações dele nas equipes. */
  const resumoObras = (u: Usuario) => {
    const vazio = { atuando: [] as Array<{ id: string; nome: string; funcao: string }>, participacao: [] as Array<{ id: string; nome: string; registros: number; primeiro: string; ultimo: string }>, movimentos: [] as Movimento[], ultima: null as null | { nome: string; data: string } };
    if (!historico) return vazio;
    const nomeNorm = u.nome.trim().toLowerCase();
    const ehEle = (m?: { id?: string | null; nome?: string } | null) =>
      !!m && ((!!m.id && m.id === u.id) || (m.nome || '').trim().toLowerCase() === nomeNorm);

    const atuando: typeof vazio.atuando = [];
    historico.servicos.filter(s => s.status !== 'CONCLUIDO').forEach(s => {
      const funcoes: string[] = [];
      if ((s.navegadores || []).some(ehEle)) funcoes.push('Navegador');
      if ((s.operadores || []).some(ehEle)) funcoes.push('Operador');
      if ((s.auxiliares || []).some(ehEle)) funcoes.push('Auxiliar');
      if ((s.projetos || []).some(ehEle)) funcoes.push('Projetos');
      if (s.gestor_id === u.id) funcoes.push('Gestor');
      if (funcoes.length) atuando.push({ id: s.id, nome: s.nome, funcao: funcoes.join(' / ') });
    });

    const porObra: Record<string, { id: string; nome: string; registros: number; primeiro: string; ultimo: string }> = {};
    historico.barras.forEach(b => {
      if (b.registrado_por !== u.id || !b.furo_id) return;
      const sid = historico.furoServico[b.furo_id];
      if (!sid) return;
      const data = (b.data_referencia || b.data_registro || b.horario_registro || '').slice(0, 10);
      const nome = historico.servicos.find(s => s.id === sid)?.nome || 'Obra';
      const item = porObra[sid] || (porObra[sid] = { id: sid, nome, registros: 0, primeiro: data, ultimo: data });
      item.registros++;
      if (data && (!item.primeiro || data < item.primeiro)) item.primeiro = data;
      if (data && data > item.ultimo) item.ultimo = data;
    });
    const participacao = Object.values(porObra).sort((x, y) => y.ultimo.localeCompare(x.ultimo));
    const movimentos = historico.movimentos.filter(m => ehEle({ id: m.membro_id, nome: m.membro_nome }));

    const candidatos = [
      ...participacao.map(p => ({ nome: p.nome, data: p.ultimo })),
      ...movimentos.map(m => ({ nome: m.servico_nome, data: (m.data || '').slice(0, 10) }))
    ].filter(c => c.data).sort((x, y) => y.data.localeCompare(x.data));
    return { atuando, participacao, movimentos, ultima: candidatos[0] || null };
  };

  const fetchUsuarios = async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const data = await ApiService.getUsuarios();
      setUsuarios(data);
      carregarHistorico();
    } catch (err: any) {
      console.error('Erro ao buscar usuários:', err);
      setFetchError(err.message || 'Erro ao conectar ao banco de dados.');
      showToast('Erro ao carregar lista de usuários. Toque em Tentar Novamente.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setHeaderInfo('Gestão de Usuários', 'Controle de acessos de Gestores, Navegadores e Operadores');
    fetchUsuarios();
  }, [setHeaderInfo]);

  const handleOpenCreateModal = () => {
    setEditingUser(null);
    setFormNome('');
    setFormPerfil('OPERADOR');
    setFormUsername('');
    setFormEmail('');
    setFormSenha('Tecno@123');
    setShowPassword(false);
    setFormAtivo(true);
    setFormError(null);
    setModalOpen(true);
  };

  const handleOpenEditModal = (u: Usuario) => {
    setEditingUser(u);
    setFormNome(u.nome);
    setFormPerfil(u.perfil);
    setFormUsername(u.username || '');
    setFormEmail(u.email || '');
    setFormSenha(''); // Vazio significa não alterar
    setShowPassword(false);
    setFormAtivo(u.ativo);
    setFormError(null);
    setModalOpen(true);
  };

  // Auto-gerar sugestão de username ao digitar nome
  const handleNomeChange = (val: string) => {
    setFormNome(val);
    if (!editingUser) {
      const suggested = val.toLowerCase().trim().replace(/\s+/g, '.');
      setFormUsername(suggested);
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formNome.trim() || !formPerfil) {
      setFormError('Nome e Perfil são obrigatórios.');
      return;
    }

    setSaving(true);
    try {
      const nomeFormatado = toTitleCase(formNome.trim());
      const usernameFormatado = formUsername.trim().toLowerCase() || nomeFormatado.toLowerCase().replace(/\s+/g, '.');

      if (formPerfil === 'AUXILIAR') {
        // Auxiliar não acessa o app: só nome, perfil e status
        if (editingUser) {
          await ApiService.updateUsuario(editingUser.id, { nome: nomeFormatado, perfil: 'AUXILIAR', ativo: formAtivo });
          showToast(`Auxiliar ${nomeFormatado} atualizado com sucesso!`, 'success');
        } else {
          await ApiService.createUsuario({ nome: nomeFormatado, perfil: 'AUXILIAR', ativo: formAtivo });
          showToast(`Auxiliar ${nomeFormatado} cadastrado. Agora é só alocar nas obras.`, 'success');
        }
        setModalOpen(false);
      } else if (editingUser) {
        // Atualizar
        const payload: any = {
          nome: nomeFormatado,
          perfil: formPerfil,
          username: usernameFormatado,
          email: formEmail.trim().toLowerCase() || undefined,
          ativo: formAtivo
        };
        if (formSenha && formSenha.trim()) {
          payload.senha = formSenha.trim();
        }
        await ApiService.updateUsuario(editingUser.id, payload);
        showToast(`Usuário ${nomeFormatado} atualizado com sucesso!`, 'success');
        setModalOpen(false);
      } else {
        // Criar
        const senhaCriada = formSenha || 'Tecno@123';
        await ApiService.createUsuario({
          nome: nomeFormatado,
          perfil: formPerfil,
          username: usernameFormatado,
          email: formEmail.trim().toLowerCase() || undefined,
          senha: senhaCriada,
          ativo: formAtivo
        });
        showToast(`Novo usuário ${nomeFormatado} cadastrado com sucesso!`, 'success');
        setModalOpen(false);
        setCopied(false);
        setShareCredentials({
          nome: nomeFormatado,
          perfil: formPerfil,
          username: usernameFormatado,
          senha: senhaCriada,
          email: formEmail.trim().toLowerCase() || undefined
        });
      }
      fetchUsuarios();
    } catch (err: any) {
      setFormError(err.message || 'Erro ao salvar usuário.');
    } finally {
      setSaving(false);
    }
  };

  const getAppUrl = () => {
    return window.location.origin;
  };

  const getShareText = (creds: { nome: string; perfil: PerfilUsuario; username: string; senha: string }) => {
    const appUrl = getAppUrl();
    return `🚨 *ACESSO TECNODRILL INFRA* 🚨\n\nOlá, *${creds.nome}*! Seu acesso ao sistema TecnoDrill foi configurado.\n\n🌐 *Link do App:* ${appUrl}\n👤 *Usuário:* ${creds.username}\n🔑 *Senha Inicial:* ${creds.senha}\n💼 *Perfil:* ${labelPerfil(creds.perfil)}\n\n⚠️ *Importante:* No primeiro acesso, você deverá cadastrar uma nova senha pessoal.\n\n💡 *Dica:* Abra o link pelo navegador do celular e clique em "Instalar App" para ter o aplicativo direto na tela inicial!`;
  };

  const handleCopyCredentials = () => {
    if (!shareCredentials) return;
    const text = getShareText(shareCredentials);
    navigator.clipboard.writeText(text);
    setCopied(true);
    showToast('Dados de acesso copiados para a área de transferência!', 'success');
    setTimeout(() => setCopied(false), 3000);
  };

  const handleWhatsAppShare = () => {
    if (!shareCredentials) return;
    const text = encodeURIComponent(getShareText(shareCredentials));
    window.open(`https://api.whatsapp.com/send?text=${text}`, '_blank');
  };

  const handleOpenShareForUser = (u: Usuario) => {
    setCopied(false);
    setShareCredentials({
      nome: u.nome,
      perfil: u.perfil,
      username: u.username,
      senha: 'Tecno@123', // Senha padrão ou senha redefinida
      email: u.email || undefined
    });
  };

  const handleSaveNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalUser || !newPassword.trim()) return;

    setSavingPassword(true);
    try {
      const senhaInformada = newPassword.trim();
      const targetUser = passwordModalUser;

      await ApiService.updateUsuario(targetUser.id, { 
        senha: senhaInformada,
        trocar_senha_primeiro_acesso: true 
      });
      
      showToast(`Senha de ${targetUser.nome} alterada! O usuário deverá trocá-la no próximo acesso.`, 'success');
      setPasswordModalUser(null);
      setNewPassword('');
      
      // Abre a tela de compartilhamento com a nova senha provisória
      setCopied(false);
      setShareCredentials({
        nome: targetUser.nome,
        perfil: targetUser.perfil,
        username: targetUser.username,
        senha: senhaInformada,
        email: targetUser.email || undefined
      });
      fetchUsuarios();
    } catch (err: any) {
      showToast(err.message || 'Erro ao redefinir senha.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleToggleStatus = async (u: Usuario) => {
    setStatusTarget(null);
    try {
      const novoStatus = !u.ativo;
      await ApiService.updateUsuario(u.id, { ativo: novoStatus });
      showToast(`Usuário ${u.nome} agora está ${novoStatus ? 'Ativo' : 'Inativo'}.`, 'info');
      fetchUsuarios();
    } catch (err) {
      showToast('Erro ao alterar status do usuário.', 'error');
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteUserTarget) return;
    try {
      await ApiService.deleteUsuario(deleteUserTarget.id);
      showToast(`Usuário ${deleteUserTarget.nome} excluído. O histórico dele continua guardado.`, 'info');
      setDeleteUserTarget(null);
      fetchUsuarios();
    } catch (err) {
      showToast('Erro ao excluir usuário.', 'error');
    }
  };

  // Excluídos não aparecem na lista (o histórico deles continua nas obras)
  const usuariosVisiveis = usuarios.filter(u => !u.excluido_em);
  const countAtivos = usuariosVisiveis.filter(u => u.ativo !== false).length;
  const countInativos = usuariosVisiveis.length - countAtivos;
  const usuariosDoStatus = usuariosVisiveis.filter(u => statusFilter === 'ATIVOS' ? u.ativo !== false : u.ativo === false);

  const filteredUsuarios = usuariosDoStatus.filter(u => {
    const matchesSearch = 
      u.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.username || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.email && u.email.toLowerCase().includes(searchTerm.toLowerCase()));
    
    const matchesPerfil = perfilFilter === 'TODOS' || u.perfil === perfilFilter;
    return matchesSearch && matchesPerfil;
  });

  const getPerfilBadge = (perfil: PerfilUsuario) => {
    if (perfil === 'AUXILIAR') {
      return (
        <span title="Não acessa o app. Serve para o gestor alocar nas obras e acompanhar" style={{ fontSize: '10.5px', fontWeight: 800, padding: '3px 8px', borderRadius: '4px', backgroundColor: 'rgba(26, 188, 156, 0.15)', color: '#48C9B0', display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}>
          <Wrench size={12} />
          AUXILIAR
        </span>
      );
    }
    if (perfil === 'PROJETOS') {
      return (
        <span title="Só visualiza as obras liberadas para ele, sem valores" style={{ fontSize: '10.5px', fontWeight: 800, padding: '3px 8px', borderRadius: '4px', backgroundColor: 'rgba(155, 89, 182, 0.15)', color: '#C39BD3', display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}>
          📐 PROJETOS
        </span>
      );
    }
    if (perfil === 'GESTOR_OPERACAO') {
      return (
        <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '3px 8px', borderRadius: '4px', backgroundColor: 'rgba(243, 156, 18, 0.15)', color: '#F39C12', display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}>
          <HardHat size={12} />
          GESTOR OPERAÇÃO
        </span>
      );
    }
    if (perfil === 'GESTOR' || perfil === 'ADMIN') {
      return (
        <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '3px 8px', borderRadius: '4px', backgroundColor: 'rgba(240, 90, 34, 0.15)', color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <HardHat size={12} />
          GESTOR
        </span>
      );
    }
    if (perfil === 'NAVEGADOR') {
      return (
        <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '3px 8px', borderRadius: '4px', backgroundColor: 'rgba(41, 128, 168, 0.15)', color: 'var(--primary-light)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <Radio size={12} />
          NAVEGADOR
        </span>
      );
    }
    return (
      <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '3px 8px', borderRadius: '4px', backgroundColor: 'rgba(39, 174, 96, 0.15)', color: 'var(--success)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
        <User size={12} />
        OPERADOR
      </span>
    );
  };

  const countGestores = usuariosDoStatus.filter(u => u.perfil === 'GESTOR' || u.perfil === 'ADMIN').length;
  const countGestoresOperacao = usuariosDoStatus.filter(u => u.perfil === 'GESTOR_OPERACAO').length;
  const countNavegadores = usuariosDoStatus.filter(u => u.perfil === 'NAVEGADOR').length;
  const countProjetos = usuariosDoStatus.filter(u => u.perfil === 'PROJETOS').length;
  const countOperadores = usuariosDoStatus.filter(u => u.perfil === 'OPERADOR').length;
  const countAuxiliares = usuariosDoStatus.filter(u => u.perfil === 'AUXILIAR').length;

  return (
    <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      
      {/* Upper Header Bar (Padrão JLE) */}
      <div className="upper-header">
        <div>
          <h1 className="header-title">Gestão de Usuários</h1>
          <p className="header-subtitle">Controle de acessos de Gestores, Navegadores e Operadores de campo</p>
        </div>

        <button
          onClick={handleOpenCreateModal}
          className="header-action-btn"
        >
          <UserPlus size={16} />
          <span>Novo Usuário</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div 
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}
      >
        {/* Ativos / Inativos */}
        <div style={{ display: 'inline-flex', border: '1px solid var(--border-color)', borderRadius: '20px', overflow: 'hidden', flexShrink: 0 }}>
          {([['ATIVOS', `Ativos (${countAtivos})`], ['INATIVOS', `Inativos (${countInativos})`]] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              style={{
                fontSize: '11.5px', fontWeight: 700, padding: '7px 14px', border: 'none', cursor: 'pointer',
                backgroundColor: statusFilter === id ? (id === 'ATIVOS' ? 'rgba(39, 174, 96, 0.18)' : 'rgba(231, 76, 60, 0.18)') : 'var(--bg-card)',
                color: statusFilter === id ? (id === 'ATIVOS' ? 'var(--success)' : 'var(--danger)') : 'var(--text-muted)'
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div style={{ position: 'relative', flex: 1, maxWidth: '380px', minWidth: '220px' }}>
          <Search size={14} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            type="text"
            placeholder="Buscar por nome, usuário ou e-mail..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ paddingLeft: '34px', fontSize: '12.5px', height: '38px' }}
          />
        </div>

        {/* Perfil Filter Pills with Counters */}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'TODOS', label: `Todos (${usuariosDoStatus.length})` },
            { id: 'GESTOR', label: `Gestores (${countGestores})` },
            { id: 'GESTOR_OPERACAO', label: `Gestores Operação (${countGestoresOperacao})` },
            ...(countProjetos > 0 ? [{ id: 'PROJETOS', label: `Projetos (${countProjetos})` }] : []),
            { id: 'NAVEGADOR', label: `Navegadores (${countNavegadores})` },
            { id: 'OPERADOR', label: `Operadores (${countOperadores})` },
            ...(countAuxiliares > 0 ? [{ id: 'AUXILIAR', label: `Auxiliares (${countAuxiliares})` }] : [])
          ].map((p) => (
            <button
              key={p.id}
              onClick={() => setPerfilFilter(p.id)}
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                padding: '6px 14px',
                borderRadius: '20px',
                backgroundColor: perfilFilter === p.id ? 'var(--primary)' : 'var(--bg-card)',
                color: perfilFilter === p.id ? '#FFFFFF' : 'var(--text-muted)',
                border: `1px solid ${perfilFilter === p.id ? 'var(--primary)' : 'var(--border-color)'}`,
                cursor: 'pointer'
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Users Table */}
      <div 
        style={{
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '16px',
          boxShadow: 'var(--shadow-sm)'
        }}
      >
        {loading ? (
          <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <div className="skeleton" style={{ width: '100%', height: '160px', borderRadius: '8px' }} />
            <p style={{ marginTop: '12px', fontSize: '12px' }}>Conectando ao banco de dados...</p>
          </div>
        ) : fetchError ? (
          <div style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
            <div style={{ fontSize: '32px', marginBottom: '12px' }}>⚠️</div>
            <p style={{ marginBottom: '8px', color: 'var(--warning)' }}>Falha na conexão com o banco de dados</p>
            <p style={{ fontSize: '11px', marginBottom: '16px' }}>{fetchError}</p>
            <button onClick={fetchUsuarios} className="btn-primary" style={{ padding: '10px 24px', borderRadius: '8px', fontSize: '13px' }}>
              🔄 Tentar Novamente
            </button>
          </div>
        ) : filteredUsuarios.length === 0 ? (
          <div style={{ padding: '36px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
            Nenhum usuário encontrado com os filtros selecionados.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px 12px' }}>Usuário</th>
                  <th style={{ padding: '10px 12px' }}>Perfil</th>
                  <th style={{ padding: '10px 12px' }}>Obras</th>
                  <th style={{ padding: '10px 12px' }}>Login (Username)</th>
                  <th style={{ padding: '10px 12px' }}>E-mail</th>
                  <th style={{ padding: '10px 12px' }}>Status</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsuarios.map((u) => (
                  <tr key={u.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                    <td style={{ padding: '12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div 
                          style={{
                            width: '34px',
                            height: '34px',
                            borderRadius: '8px',
                            backgroundColor: isPerfilGestao(u.perfil) 
                              ? 'rgba(240, 90, 34, 0.15)' 
                              : u.perfil === 'NAVEGADOR' 
                              ? 'rgba(41, 128, 168, 0.15)' 
                              : 'rgba(39, 174, 96, 0.15)',
                            color: isPerfilGestao(u.perfil) 
                              ? 'var(--primary)' 
                              : u.perfil === 'NAVEGADOR' 
                              ? 'var(--primary-light)' 
                              : 'var(--success)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 800,
                            fontSize: '13px'
                          }}
                        >
                          {u.nome.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <strong style={{ color: 'var(--text-main)', fontSize: '13px', display: 'block' }}>
                            {u.nome}
                          </strong>
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: '12px' }}>
                      {getPerfilBadge(u.perfil)}
                    </td>
                    <td style={{ padding: '12px', maxWidth: '260px' }}>
                      {(() => {
                        if (!historico) return <span style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>carregando...</span>;
                        const r = resumoObras(u);
                        const texto = r.atuando.length
                          ? { rotulo: 'Atuando', obras: r.atuando.map(a => a.nome), cor: 'var(--success)', data: '' }
                          : r.ultima
                          ? { rotulo: 'Última', obras: [r.ultima.nome], cor: 'var(--text-muted)', data: fmtData(r.ultima.data) }
                          : null;
                        if (!texto) return <span style={{ color: 'var(--text-muted)', fontSize: '11.5px' }}>Sem obras</span>;
                        return (
                          <button
                            type="button"
                            onClick={() => setHistoricoUser(u)}
                            title="Ver histórico de obras"
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', fontSize: '11.5px', lineHeight: 1.35, color: 'var(--text-main)' }}
                          >
                            <span style={{ color: texto.cor, fontWeight: 700 }}>{texto.rotulo}: </span>
                            <span>{texto.obras.slice(0, 2).join(', ')}{texto.obras.length > 2 ? ` +${texto.obras.length - 2}` : ''}</span>
                            {texto.data && <span style={{ color: 'var(--text-muted)' }}> · {texto.data}</span>}
                          </button>
                        );
                      })()}
                    </td>
                    <td style={{ padding: '12px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', fontSize: '12px' }}>
                      {u.perfil === 'AUXILIAR' ? <span style={{ fontFamily: 'inherit', fontStyle: 'italic' }}>sem acesso ao app</span> : u.username}
                    </td>
                    <td style={{ padding: '12px', color: 'var(--text-muted)' }}>
                      {u.email || '-'}
                    </td>
                    <td style={{ padding: '12px' }}>
                      <button
                        onClick={() => setStatusTarget(u)}
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: '4px',
                          backgroundColor: u.ativo ? 'rgba(39, 174, 96, 0.12)' : 'rgba(231, 76, 60, 0.12)',
                          color: u.ativo ? 'var(--success)' : 'var(--danger)',
                          border: `1px solid ${u.ativo ? 'rgba(39, 174, 96, 0.3)' : 'rgba(231, 76, 60, 0.3)'}`,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                        title={u.ativo ? 'Inativar usuário (o histórico é mantido)' : 'Reativar usuário'}
                      >
                        {u.ativo ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        <span>{u.ativo ? 'Ativo' : 'Inativo'}</span>
                      </button>
                    </td>
                    <td style={{ padding: '12px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                        
                        {/* Compartilhar Acesso (auxiliar não acessa o app) */}
                        {u.perfil !== 'AUXILIAR' && (<>
                        <button
                          onClick={() => handleOpenShareForUser(u)}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '4px',
                            backgroundColor: 'var(--bg-app)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--primary)',
                            fontSize: '11px',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer'
                          }}
                          title="Compartilhar Dados de Acesso"
                        >
                          <Share2 size={12} />
                          <span>Acesso</span>
                        </button>

                        {/* Redefinir Senha */}
                        <button
                          onClick={() => {
                            setPasswordModalUser(u);
                            setNewPassword('');
                            setShowNewPassword(false);
                          }}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '4px',
                            backgroundColor: 'var(--bg-app)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--text-muted)',
                            fontSize: '11px',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer'
                          }}
                          title="Alterar Senha de Acesso"
                        >
                          <Key size={12} />
                          <span>Senha</span>
                        </button>
                        </>)}

                        {/* Histórico de obras */}
                        <button
                          onClick={() => setHistoricoUser(u)}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '4px',
                            backgroundColor: 'var(--bg-app)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--text-main)',
                            fontSize: '11px',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer'
                          }}
                          title="Histórico de obras e movimentações"
                        >
                          <History size={12} />
                          <span>Histórico</span>
                        </button>

                        {/* Editar */}
                        <button
                          onClick={() => handleOpenEditModal(u)}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '4px',
                            backgroundColor: 'var(--bg-app)',
                            border: '1px solid var(--border-color)',
                            color: 'var(--text-main)',
                            fontSize: '11px',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer'
                          }}
                          title="Editar Usuário"
                        >
                          <Edit size={12} />
                          <span>Editar</span>
                        </button>

                        {/* Excluir */}
                        <button
                          onClick={() => setDeleteUserTarget({ id: u.id, nome: u.nome })}
                          style={{
                            padding: '5px 7px',
                            borderRadius: '4px',
                            color: 'var(--danger)',
                            fontSize: '11.5px',
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer'
                          }}
                          className="hover:bg-rose-500/10"
                          title="Excluir Usuário"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL DE CRIAÇÃO / EDIÇÃO DE USUÁRIO (PADRÃO JLE) */}
      {modalOpen && createPortal(
        <div 
          style={{ 
            position: 'fixed', 
            inset: 0,
            top: 0, 
            left: 0, 
            width: '100vw',
            height: '100vh',
            backgroundColor: 'rgba(0,0,0,0.8)', 
            backdropFilter: 'blur(4px)',
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center', 
            zIndex: 999999, 
            padding: '16px',
            boxSizing: 'border-box'
          }}
        >
          <div 
            className="fade-in" 
            style={{ 
              width: '100%', 
              maxWidth: '520px', 
              backgroundColor: 'var(--bg-card)', 
              borderRadius: 'var(--radius-md)', 
              border: '1px solid var(--border-color)', 
              padding: '24px', 
              maxHeight: '90vh', 
              overflowY: 'auto',
              boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
              margin: 'auto'
            }}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--text-main)' }}>
                  {editingUser ? 'Editar Usuário' : 'Cadastrar Novo Usuário'}
                </h3>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {editingUser ? `Atualize as informações de ${editingUser.nome}` : 'Defina os dados de acesso e perfil do colaborador'}
                </span>
              </div>

              <button 
                type="button" 
                onClick={() => setModalOpen(false)}
                style={{ color: 'var(--text-muted)', padding: '4px', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {formError && (
              <div style={{ backgroundColor: 'rgba(231,76,60,0.15)', color: '#FADBD8', border: '1px solid var(--danger)', padding: '10px', borderRadius: '4px', fontSize: '12px', marginBottom: '14px' }}>
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveUser} style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '13px' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: 700, fontSize: '11.5px', color: 'var(--text-main)' }}>
                  NOME COMPLETO *
                </label>
                <input 
                  type="text" 
                  value={formNome} 
                  onChange={e => handleNomeChange(e.target.value)} 
                  placeholder="ex: Eduardo Silva" 
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: 700, fontSize: '11.5px', color: 'var(--text-main)' }}>
                    PERFIL DE ACESSO *
                  </label>
                  <select 
                    value={formPerfil} 
                    onChange={e => setFormPerfil(e.target.value as PerfilUsuario)}
                    required
                  >
                    {podeVerValores(user?.perfil) && <option value="GESTOR">Gestor</option>}
                    <option value="GESTOR_OPERACAO">Gestor Operação</option>
                    <option value="PROJETOS">Projetos</option>
                    <option value="NAVEGADOR">Navegador</option>
                    <option value="OPERADOR">Operador</option>
                    <option value="AUXILIAR">Auxiliar</option>
                  </select>
                </div>

                {formPerfil === 'AUXILIAR' ? (
                  <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.4, alignSelf: 'end', paddingBottom: '4px' }}>
                    Auxiliar não acessa o app. Não precisa de login nem senha: é só para alocar nas obras.
                  </div>
                ) : (
                <div>
                  <label style={{ display: 'block', marginBottom: '5px', fontWeight: 700, fontSize: '11.5px', color: 'var(--text-main)' }}>
                    USUÁRIO (LOGIN) *
                  </label>
                  <input 
                    type="text" 
                    value={formUsername} 
                    onChange={e => setFormUsername(e.target.value.toLowerCase().trim())} 
                    placeholder="ex: eduardo.silva" 
                    required
                  />
                </div>
                )}
              </div>

              {formPerfil !== 'AUXILIAR' && (<>
              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: 600, fontSize: '11px', color: 'var(--text-muted)' }}>
                  E-MAIL CORPORATIVO (OPCIONAL)
                </label>
                <input 
                  type="email" 
                  value={formEmail} 
                  onChange={e => setFormEmail(e.target.value)} 
                  placeholder="ex: eduardo@tecnodrill.com.br" 
                />
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '5px', fontWeight: 700, fontSize: '11.5px', color: 'var(--text-main)' }}>
                  {editingUser ? 'NOVA SENHA (DEIXE EM BRANCO PARA MANTER)' : 'SENHA INICIAL *'}
                </label>
                <div style={{ position: 'relative' }}>
                  <input 
                    type={showPassword ? 'text' : 'password'} 
                    value={formSenha} 
                    onChange={e => setFormSenha(e.target.value)} 
                    placeholder={editingUser ? '••••••••' : 'Senha de acesso (padrão: Tecno@123)'} 
                    required={!editingUser}
                    style={{ paddingRight: '38px' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer'
                    }}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
              </>)}

              <div style={{ padding: '10px 14px', backgroundColor: 'var(--bg-app)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 600, fontSize: '12.5px', color: 'var(--text-main)', margin: 0 }}>
                  <input 
                    type="checkbox" 
                    checked={formAtivo} 
                    onChange={e => setFormAtivo(e.target.checked)}
                    style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                  />
                  <span>Usuário Ativo no Sistema</span>
                </label>
              </div>

              <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '12px' }}>
                <button 
                  type="button" 
                  onClick={() => setModalOpen(false)}
                  style={{ color: 'var(--text-muted)', fontSize: '12.5px', padding: '8px 14px', background: 'none', border: 'none', cursor: 'pointer' }}
                >
                  Cancelar
                </button>

                <button 
                  type="submit" 
                  disabled={saving}
                  className="btn-primary"
                  style={{ padding: '9px 22px', fontSize: '13px', fontWeight: 700 }}
                >
                  {saving ? 'Salvando...' : editingUser ? 'Salvar Alterações' : 'Cadastrar Usuário'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL DE COMPARTILHAMENTO DE CREDENCIAIS (PADRÃO JLE) */}
      {shareCredentials && createPortal(
        <div 
          style={{ 
            position: 'fixed', 
            inset: 0,
            top: 0, 
            left: 0, 
            width: '100vw',
            height: '100vh',
            backgroundColor: 'rgba(0,0,0,0.85)', 
            backdropFilter: 'blur(6px)',
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center', 
            zIndex: 999999, 
            padding: '16px',
            boxSizing: 'border-box'
          }}
        >
          <div 
            className="fade-in" 
            style={{ 
              width: '100%', 
              maxWidth: '480px', 
              backgroundColor: 'var(--bg-card)', 
              borderRadius: 'var(--radius-md)', 
              border: '1px solid rgba(240, 90, 34, 0.4)', 
              padding: '24px', 
              boxShadow: '0 25px 60px rgba(0,0,0,0.7)',
              margin: 'auto'
            }}
          >
            {/* Header com Ícone e Destaque */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '18px' }}>
              <div 
                style={{ 
                  width: '44px', 
                  height: '44px', 
                  borderRadius: '12px', 
                  backgroundColor: 'rgba(240, 90, 34, 0.18)', 
                  color: 'var(--primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <ShieldCheck size={24} />
              </div>
              <div style={{ flex: 1 }}>
                <h3 style={{ fontSize: '16px', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
                  Acesso Configurado!
                </h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Copie e envie as credenciais para o novo colaborador
                </span>
              </div>
              <button 
                type="button" 
                onClick={() => setShareCredentials(null)}
                style={{ color: 'var(--text-muted)', padding: '4px', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Card de Detalhes Visuais */}
            <div 
              style={{ 
                backgroundColor: 'var(--bg-app)', 
                border: '1px solid var(--border-color)', 
                borderRadius: '8px', 
                padding: '14px 16px', 
                marginBottom: '16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px' }}>
                <div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', textTransform: 'uppercase', fontWeight: 700 }}>Nome</span>
                  <strong style={{ fontSize: '14px', color: 'var(--text-main)' }}>{shareCredentials.nome}</strong>
                </div>
                {getPerfilBadge(shareCredentials.perfil)}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', display: 'block', textTransform: 'uppercase', fontWeight: 700 }}>Login (Usuário)</span>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '12.5px', fontWeight: 700, color: 'var(--primary-light)', marginTop: '2px' }}>
                    {shareCredentials.username}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', display: 'block', textTransform: 'uppercase', fontWeight: 700 }}>Senha Inicial</span>
                  <div style={{ fontFamily: 'var(--font-mono)', fontSize: '12.5px', fontWeight: 700, color: '#F1C40F', marginTop: '2px' }}>
                    {shareCredentials.senha}
                  </div>
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '8px' }}>
                <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', display: 'block', textTransform: 'uppercase', fontWeight: 700 }}>Link de Acesso</span>
                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', wordBreak: 'break-all', fontFamily: 'var(--font-mono)' }}>
                  {getAppUrl()}
                </span>
              </div>
            </div>

            {/* Caixa de Texto Formatada para Copiar / WhatsApp */}
            <div style={{ marginBottom: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  Mensagem Pronta para Envio
                </span>
                <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                  Padrão WhatsApp / E-mail
                </span>
              </div>

              <pre 
                style={{ 
                  backgroundColor: 'var(--bg-app)', 
                  border: '1px dashed var(--border-color)', 
                  borderRadius: '6px', 
                  padding: '12px', 
                  fontSize: '11px', 
                  color: 'var(--text-main)', 
                  whiteSpace: 'pre-wrap', 
                  wordBreak: 'break-word',
                  fontFamily: 'var(--font-mono)',
                  margin: 0,
                  maxHeight: '120px',
                  overflowY: 'auto'
                }}
              >
                {getShareText(shareCredentials)}
              </pre>
            </div>

            {/* Ações de Compartilhamento */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                
                {/* Botão Copiar Dados */}
                <button 
                  type="button" 
                  onClick={handleCopyCredentials}
                  style={{ 
                    padding: '10px 14px', 
                    borderRadius: '6px', 
                    backgroundColor: copied ? '#27AE60' : 'var(--primary)', 
                    color: '#FFFFFF', 
                    border: 'none', 
                    fontSize: '12.5px', 
                    fontWeight: 700, 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'center', 
                    gap: '8px', 
                    cursor: 'pointer',
                    transition: 'all 0.2s ease'
                  }}
                >
                  {copied ? <Check size={16} /> : <Copy size={16} />}
                  <span>{copied ? 'Copiado!' : 'Copiar Dados'}</span>
                </button>

                {/* Botão WhatsApp */}
                <button 
                  type="button" 
                  onClick={handleWhatsAppShare}
                  style={{ 
                    padding: '10px 14px', 
                    borderRadius: '6px', 
                    backgroundColor: '#25D366', 
                    color: '#FFFFFF', 
                    border: 'none', 
                    fontSize: '12.5px', 
                    fontWeight: 700, 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'center', 
                    gap: '8px', 
                    cursor: 'pointer'
                  }}
                >
                  <Send size={15} />
                  <span>Enviar WhatsApp</span>
                </button>
              </div>

              <button 
                type="button" 
                onClick={() => setShareCredentials(null)}
                style={{ 
                  padding: '9px', 
                  borderRadius: '6px', 
                  backgroundColor: 'transparent', 
                  border: '1px solid var(--border-color)', 
                  color: 'var(--text-muted)', 
                  fontSize: '12px', 
                  fontWeight: 600, 
                  cursor: 'pointer' 
                }}
              >
                Concluir
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL RÁPIDO DE REDEFINIÇÃO DE SENHA */}
      {passwordModalUser && createPortal(
        <div 
          style={{ 
            position: 'fixed', 
            inset: 0,
            top: 0, 
            left: 0, 
            width: '100vw',
            height: '100vh',
            backgroundColor: 'rgba(0,0,0,0.8)', 
            backdropFilter: 'blur(4px)',
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center', 
            zIndex: 999999, 
            padding: '16px',
            boxSizing: 'border-box'
          }}
        >
          <div 
            className="fade-in" 
            style={{ 
              width: '100%', 
              maxWidth: '420px', 
              backgroundColor: 'var(--bg-card)', 
              borderRadius: 'var(--radius-md)', 
              border: '1px solid var(--border-color)', 
              padding: '24px', 
              boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
              margin: 'auto'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div>
                <h3 style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--text-main)' }}>
                  Redefinir Senha
                </h3>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Usuário: <strong>{passwordModalUser.nome}</strong> ({passwordModalUser.username})
                </span>
              </div>

              <button 
                type="button" 
                onClick={() => setPasswordModalUser(null)}
                style={{ color: 'var(--text-muted)', padding: '4px', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveNewPassword} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontWeight: 700, fontSize: '11.5px', color: 'var(--text-main)' }}>
                  NOVA SENHA *
                </label>
                <div style={{ position: 'relative' }}>
                  <input 
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e: any) => setNewPassword(e.target.value)}
                    placeholder="Digite a nova senha..."
                    required
                    style={{ paddingRight: '38px', fontSize: '13px' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer'
                    }}
                  >
                    {showNewPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '6px' }}>
                <button 
                  type="button" 
                  onClick={() => setPasswordModalUser(null)}
                  style={{ color: 'var(--text-muted)', fontSize: '12px', padding: '8px 12px', background: 'none', border: 'none', cursor: 'pointer' }}
                >
                  Cancelar
                </button>

                <button 
                  type="submit" 
                  disabled={savingPassword}
                  className="btn-primary"
                  style={{ padding: '8px 18px', fontSize: '12.5px', fontWeight: 700 }}
                >
                  {savingPassword ? 'Salvando...' : 'Salvar Nova Senha'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* CONFIRM DIALOG - EXCLUIR USUÁRIO */}
      <ConfirmDialog
        open={Boolean(deleteUserTarget)}
        title="Excluir Usuário"
        message={`Excluir "${deleteUserTarget?.nome}"? Ele sai da lista de usuários e perde o acesso ao app. Os registros, fotos e o histórico de obras dele continuam guardados.`}
        confirmLabel="Sim, Excluir"
        cancelLabel="Cancelar"
        danger={true}
        onConfirm={handleConfirmDeleteUser}
        onCancel={() => setDeleteUserTarget(null)}
      />

      {/* CONFIRM DIALOG - INATIVAR / REATIVAR */}
      <ConfirmDialog
        open={Boolean(statusTarget)}
        title={statusTarget?.ativo ? 'Inativar Usuário' : 'Reativar Usuário'}
        message={statusTarget?.ativo
          ? `Inativar "${statusTarget?.nome}"? Ele perde o acesso ao app e não aparece mais para ser alocado em obras. O histórico de obras dele continua guardado e você pode reativar quando quiser.`
          : `Reativar "${statusTarget?.nome}"? Ele volta a ter acesso ao app e pode ser alocado em obras de novo.`}
        confirmLabel={statusTarget?.ativo ? 'Sim, Inativar' : 'Sim, Reativar'}
        cancelLabel="Cancelar"
        danger={Boolean(statusTarget?.ativo)}
        onConfirm={() => statusTarget && handleToggleStatus(statusTarget)}
        onCancel={() => setStatusTarget(null)}
      />

      {/* MODAL HISTÓRICO DE OBRAS DO USUÁRIO */}
      {historicoUser && createPortal(
        <div
          onClick={() => setHistoricoUser(null)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999999, padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '12px', width: '100%', maxWidth: '560px', maxHeight: '85vh', overflowY: 'auto', padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            {(() => {
              const r = resumoObras(historicoUser);
              const secao = (titulo: string) => (
                <span style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '8px' }}>{titulo}</span>
              );
              const vazio = (t: string) => <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '10px', border: '1px dashed var(--border-color)', borderRadius: '6px', textAlign: 'center' }}>{t}</div>;
              const linha: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '8px 10px', borderRadius: '6px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', fontSize: '12.5px' };
              return (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                    <div>
                      <h3 style={{ fontSize: '16px', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>{historicoUser.nome}</h3>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '6px', flexWrap: 'wrap' }}>
                        {getPerfilBadge(historicoUser.perfil)}
                        {historicoUser.ativo === false && <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--danger)' }}>Inativo</span>}
                      </div>
                    </div>
                    <button onClick={() => setHistoricoUser(null)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}>
                      <X size={18} />
                    </button>
                  </div>

                  {!historico ? vazio('Carregando histórico...') : (
                    <>
                      <div>
                        {secao(`Atuando agora (${r.atuando.length})`)}
                        {r.atuando.length === 0 ? vazio('Não está em nenhuma obra em andamento.') : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {r.atuando.map(a => (
                              <div key={a.id} style={linha}>
                                <strong style={{ color: 'var(--text-main)' }}>{a.nome}</strong>
                                <span style={{ fontSize: '11.5px', color: 'var(--success)', fontWeight: 700, whiteSpace: 'nowrap' }}>{a.funcao}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        {secao('Registros feitos por obra')}
                        {r.participacao.length === 0 ? vazio('Nenhum registro feito no app.') : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {r.participacao.map(pa => (
                              <div key={pa.id} style={linha}>
                                <div>
                                  <strong style={{ color: 'var(--text-main)', display: 'block' }}>{pa.nome}</strong>
                                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                    {pa.primeiro === pa.ultimo ? fmtData(pa.ultimo) : `${fmtData(pa.primeiro)} a ${fmtData(pa.ultimo)}`}
                                  </span>
                                </div>
                                <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--primary)', whiteSpace: 'nowrap' }}>{pa.registros} {pa.registros === 1 ? 'registro' : 'registros'}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        {secao('Entradas e saídas das equipes')}
                        {r.movimentos.length === 0 ? vazio('Sem movimentações registradas. A partir de agora, toda entrada e saída de equipe fica guardada aqui.') : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            {r.movimentos.map((m, i) => (
                              <div key={i} style={linha}>
                                <div>
                                  <strong style={{ color: 'var(--text-main)', display: 'block' }}>{m.servico_nome}</strong>
                                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                    {fmtData(m.data)}{m.funcao ? ` · ${labelPerfil(m.funcao).toLowerCase()}` : ''}{m.feito_por ? ` · por ${m.feito_por}` : ''}
                                  </span>
                                </div>
                                <span style={{ fontSize: '11.5px', fontWeight: 700, whiteSpace: 'nowrap', color: m.tipo === 'ENTRADA' ? 'var(--success)' : 'var(--danger)' }}>
                                  {m.tipo === 'ENTRADA' ? 'Entrou' : 'Saiu'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </>
              );
            })()}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
