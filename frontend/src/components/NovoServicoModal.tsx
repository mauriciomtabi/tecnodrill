import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Servico, CenarioFinanceiro, Usuario, TipoServico, TabelaDiametroItem } from '../types';
import { ApiService, sanitizeLocalidade } from '../services/api';
import { generateWatermarkPreview } from '../utils/watermark';
import { isFaixa, labelFaixa, limitesFaixa, validarFaixas } from '../utils/diametroFaixas';
import { podeVerValores, isPerfilGestao } from '../utils/perfis';
import { useModalBackButton } from '../hooks/useModalBackButton';
import { X, Check, Search, ChevronDown, Calendar, TrendingUp, Clock, Edit, UserCheck, HardHat, Upload, Eye, Image as ImageIcon, Minus, Plus, Trash2 } from 'lucide-react';

interface NovoServicoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (servicoData: Partial<Servico>) => Promise<void>;
  initialData?: Servico | null;
  loading?: boolean;
  /** Abrir uma VISTORIA para convertê-la em obra (passa pelos 2 passos e salva como OBRA) */
  converterEmObra?: boolean;
}

export const ESTADOS_BRASIL = [
  { sigla: 'AC', nome: 'Acre' },
  { sigla: 'AL', nome: 'Alagoas' },
  { sigla: 'AP', nome: 'Amapá' },
  { sigla: 'AM', nome: 'Amazonas' },
  { sigla: 'BA', nome: 'Bahia' },
  { sigla: 'CE', nome: 'Ceará' },
  { sigla: 'DF', nome: 'Distrito Federal' },
  { sigla: 'ES', nome: 'Espírito Santo' },
  { sigla: 'GO', nome: 'Goiás' },
  { sigla: 'MA', nome: 'Maranhão' },
  { sigla: 'MT', nome: 'Mato Grosso' },
  { sigla: 'MS', nome: 'Mato Grosso do Sul' },
  { sigla: 'MG', nome: 'Minas Gerais' },
  { sigla: 'PA', nome: 'Pará' },
  { sigla: 'PB', nome: 'Paraíba' },
  { sigla: 'PR', nome: 'Paraná' },
  { sigla: 'PE', nome: 'Pernambuco' },
  { sigla: 'PI', nome: 'Piauí' },
  { sigla: 'RJ', nome: 'Rio de Janeiro' },
  { sigla: 'RN', nome: 'Rio Grande do Norte' },
  { sigla: 'RS', nome: 'Rio Grande do Sul' },
  { sigla: 'RO', nome: 'Rondônia' },
  { sigla: 'RR', nome: 'Roraima' },
  { sigla: 'SC', nome: 'Santa Catarina' },
  { sigla: 'SP', nome: 'São Paulo' },
  { sigla: 'SE', nome: 'Sergipe' },
  { sigla: 'TO', nome: 'Tocantins' }
];

export const UFS_LIST = ESTADOS_BRASIL.map(e => e.sigla);


export const NovoServicoModal: React.FC<NovoServicoModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialData = null,
  loading = false,
  converterEmObra = false
}) => {
  const [currentStep, setCurrentStep] = useState(1);
  // OBRA (padrão) ou VISTORIA (só registros fotográficos, sem valores)
  const [categoria, setCategoria] = useState<'OBRA' | 'VISTORIA'>('OBRA');
  const isVistoria = categoria === 'VISTORIA';
  // Gestor Operação: não vê nem altera valores (R$); só metas de metragem
  const verValores = podeVerValores(ApiService.getUsuarioAtual()?.perfil);
  const [formError, setFormError] = useState<string | null>(null);

  // Lista de Usuários do Sistema
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [navegadorId, setNavegadorId] = useState<string>('');
  const [operadorId, setOperadorId] = useState<string>('');
  // Vistoria: gestor responsável (fica na coluna gestor_id do serviço)
  const [gestorId, setGestorId] = useState<string>('');

  // Step 1: Informações Gerais
  const [nome, setNome] = useState('');
  const [cliente, setCliente] = useState('');
  const [logoCliente, setLogoCliente] = useState<string | null>(null);
  const [logoEscala, setLogoEscala] = useState<number>(1.0);
  const [showWatermarkPreviewModal, setShowWatermarkPreviewModal] = useState<boolean>(false);
  const [previewWatermarkUrl, setPreviewWatermarkUrl] = useState<string>('');
  const [loadingPreview, setLoadingPreview] = useState<boolean>(false);

  // Trata botão nativo de voltar do celular
  useModalBackButton(
    isOpen, 
    showWatermarkPreviewModal ? () => setShowWatermarkPreviewModal(false) : onClose, 
    'novoServico'
  );
  
  // UF State
  const [uf, setUf] = useState('SP');
  const [ufSearch, setUfSearch] = useState('SP');


  // Cidade Searchable State
  const [cidade, setCidade] = useState('');
  const [cidadeSearch, setCidadeSearch] = useState('');
  const [cidadesList, setCidadesList] = useState<string[]>([]);
  const [loadingCidades, setLoadingCidades] = useState(false);
  const [cidadeDropdownOpen, setCidadeDropdownOpen] = useState(false);
  const cidadeContainerRef = useRef<HTMLDivElement>(null);

  const [localizacao, setLocalizacao] = useState('');
  const [descricao, setDescricao] = useState('');

  // Step 2: Metragem (1000 inicial), Meta Diária (100 inicial) e Modelo de Retorno Financeiro
  const [metragemPrevista, setMetragemPrevista] = useState('1000');
  const [metaDiaria, setMetaDiaria] = useState('100');
  const [cenario, setCenario] = useState<CenarioFinanceiro>('VALOR_METRO');
  // Metragem prevista vem da tabela de diâmetros (só quem vê valores edita a tabela)
  const metragemPelaTabela = verValores
    ? cenario === 'VALOR_METRO'
    : !!(initialData && initialData.cenario_financeiro === 'VALOR_METRO' && (initialData.tabela_diametros || []).length > 0);
  const [tipoServico, setTipoServico] = useState<TipoServico>('TELECOM');
  const [minFotosRegistro, setMinFotosRegistro] = useState('2');
  const [osObrigatoria, setOsObrigatoria] = useState(false);

  // Projeção de Custo por Metro
  const [custoMetro, setCustoMetro] = useState('0');

  // Valores de cada modelo
  const [valorMetro, setValorMetro] = useState('180');
  const [fator, setFator] = useState('2.85');
  const [diametroMm, setDiametroMm] = useState('150');
  const [valorFechado, setValorFechado] = useState('50000');

  // Tabela Dinâmica de Diâmetros para o Cenário VALOR_METRO
  const DIAMETROS_OPCOES = ['63mm', '90mm', '110mm', '125mm', '150mm', '160mm', '200mm', '250mm', '315mm', '400mm', 'PERSONALIZADO'];
  const [tabelaDiametros, setTabelaDiametros] = useState<TabelaDiametroItem[]>([
    {
      id: 'diam_1',
      diametro: '110mm',
      diametro_mm: 110,
      metragem_prevista: 1000,
      valor_metro: 180
    }
  ]);

  // Carregar usuários para seleção de equipe
  useEffect(() => {
    if (isOpen) {
      ApiService.getUsuarios()
        .then(data => {
          setUsuarios(data);
          // Gestor responsável (vistoria): o salvo na ficha ou, em nova, quem está cadastrando (se for gestor)
          const atual = ApiService.getUsuarioAtual();
          setGestorId(initialData?.gestor_id || (!initialData && atual && isPerfilGestao(atual.perfil) ? atual.id : ''));
          if (initialData) {
            const nav = data.find(u => u.id === initialData.navegador_id || (initialData.navegador_nome && u.nome.toLowerCase() === initialData.navegador_nome.toLowerCase()));
            if (nav) setNavegadorId(nav.id);
            else if (initialData.navegador_id) setNavegadorId(initialData.navegador_id);

            const op = data.find(u => u.id === initialData.operador_id || (initialData.operador_nome && u.nome.toLowerCase() === initialData.operador_nome.toLowerCase()));
            if (op) setOperadorId(op.id);
            else if (initialData.operador_id) setOperadorId(initialData.operador_id);
          } else {
            const nav = data.find(u => u.perfil === 'NAVEGADOR');
            if (nav) setNavegadorId(nav.id);
            const op = data.find(u => u.perfil === 'OPERADOR');
            if (op) setOperadorId(op.id);
          }
        })
        .catch(err => console.error('Erro ao carregar usuários:', err));
    }
  }, [isOpen, initialData]);

  // Carregar dados iniciais ao abrir para edição ou resetar para novo cadastro
  useEffect(() => {
    if (isOpen) {
      if (initialData) {
        setNome(initialData.nome || '');
        setCliente(initialData.cliente || '');
        setLogoCliente(initialData.logo_cliente || null);
        setLogoEscala(initialData.logo_escala ? Number(initialData.logo_escala) : 1.0);
        
        let defaultTipo: TipoServico = 'TELECOM';
        if (initialData.nome && initialData.nome.toUpperCase().includes('SANEAMENTO')) {
          defaultTipo = 'SANEAMENTO';
        } else if (initialData.nome && initialData.nome.toUpperCase().includes('RODOVIA')) {
          defaultTipo = 'RODOVIA';
        }
        setTipoServico(initialData.tipo_servico || defaultTipo);

        setMinFotosRegistro(String(initialData.min_fotos_registro || 2));
        setOsObrigatoria(initialData.os_obrigatoria ?? (initialData.tipo_servico === 'SANEAMENTO'));
        setCustoMetro(String(initialData.custo_metro || 0));
        setDescricao(initialData.descricao || '');

        // Recuperar UF e Cidade do initialData ou analisar o campo local ("Cidade - UF • Detalhes")
        let initUf = (initialData.uf || '').trim().toUpperCase();
        let initCidade = (initialData.cidade || '').trim();
        let initLocal = sanitizeLocalidade(initialData.local, initCidade, initUf);

        if (!initUf || !initCidade) {
          // Extrair todas as ocorrências de "Cidade - UF" no texto local
          const matches = Array.from(initLocal.matchAll(/([^-•\n]+?)\s*-\s*([A-Za-z]{2})/g));
          if (matches.length > 0) {
            // Se houver mais de uma, pega a última ocorrência legítima
            const last = matches[matches.length - 1];
            if (!initCidade) initCidade = last[1].trim();
            if (!initUf) initUf = last[2].trim().toUpperCase();
          }
        }

        const finalUf = initUf || 'SP';
        const finalCidade = initCidade || '';

        setUf(finalUf);
        setUfSearch(finalUf);
        setCidade(finalCidade);
        setCidadeSearch(finalCidade);

        // Remove repetições de "Cidade - UF" da localizacao interna para não acumular
        let cleanDetail = initLocal;
        if (finalCidade && finalUf) {
          const pattern = new RegExp(`${finalCidade}\\s*-\\s*${finalUf}`, 'gi');
          cleanDetail = cleanDetail.replace(pattern, '');
        }
        cleanDetail = cleanDetail
          .split('•')
          .map(p => p.trim())
          .filter(Boolean)
          .join(' • ');

        setLocalizacao(cleanDetail);

        setNavegadorId(initialData.navegador_id || '');
        setOperadorId(initialData.operador_id || '');
        setMetragemPrevista(String(initialData.metragem_prevista_total || 1000));
        setMetaDiaria(String(initialData.meta_metros || 100));
        setCenario(initialData.cenario_financeiro || 'VALOR_METRO');
        setValorMetro(String(initialData.valor_metro || 180));
        setFator(String(initialData.fator_financeiro || 2.85));
        setDiametroMm(String(initialData.diametro_furo_mm || 150));
        setValorFechado(String(initialData.valor_total_fechado || 50000));

        if (initialData.tabela_diametros && Array.isArray(initialData.tabela_diametros) && initialData.tabela_diametros.length > 0) {
          setTabelaDiametros(initialData.tabela_diametros);
        } else {
          const initDiam = initialData.diametro_furo_mm ? `${initialData.diametro_furo_mm}mm` : '150mm';
          const initDiamNum = Number(initialData.diametro_furo_mm) || 150;
          setTabelaDiametros([
            {
              id: 'diam_1',
              diametro: initDiam,
              diametro_mm: initDiamNum,
              metragem_prevista: Number(initialData.metragem_prevista_total) || 1000,
              valor_metro: Number(initialData.valor_metro) || 180
            }
          ]);
        }
      } else {
        setNome('');
        setCliente('');
        setLogoCliente(null);
        setLogoEscala(1.0);
        setTipoServico('TELECOM');
        setMinFotosRegistro('2');
        setOsObrigatoria(false);
        setCustoMetro('0');
        setUf('SP');
        setUfSearch('SP');
        setCidade('');
        setCidadeSearch('');
        setLocalizacao('');
        setDescricao('');
        setMetragemPrevista('1000');
        setMetaDiaria('100');
        setCenario('VALOR_METRO');
        setValorMetro('180');
        setFator('2.85');
        setDiametroMm('150');
        setValorFechado('50000');
        setTabelaDiametros([
          {
            id: 'diam_1',
            diametro: '110mm',
            diametro_mm: 110,
            metragem_prevista: 1000,
            valor_metro: 180
          }
        ]);
      }
      setCategoria(initialData && !converterEmObra && initialData.categoria === 'VISTORIA' ? 'VISTORIA' : 'OBRA');
      setCurrentStep(1);
      setFormError(null);
      setShowWatermarkPreviewModal(false);
    }
  }, [isOpen, initialData, converterEmObra]);

  // Carregar cidades do IBGE sempre que a UF mudar
  useEffect(() => {
    if (!uf) return;
    setLoadingCidades(true);
    let isMounted = true;
    fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`)
      .then(res => res.json())
      .then(data => {
        if (!isMounted) return;
        if (Array.isArray(data)) {
          const names = data.map((c: any) => c.nome).sort((a: string, b: string) => a.localeCompare(b));
          setCidadesList(names);
          // Jamais sobrescrever a cidade existente se ela já tiver sido informada
          setCidade(current => (current && current.trim() !== '' ? current : ''));
          setCidadeSearch(current => (current && current.trim() !== '' ? current : ''));
        }
      })
      .catch(() => {
        if (isMounted) setCidadesList(['São Paulo', 'Santos', 'Campinas', 'Guarulhos', 'São Bernardo do Campo']);
      })
      .finally(() => {
        if (isMounted) setLoadingCidades(false);
      });

    return () => { isMounted = false; };
  }, [uf]);

  // Fechar dropdown de cidades ao clicar fora
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (cidadeContainerRef.current && !cidadeContainerRef.current.contains(event.target as Node)) {
        setCidadeDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Mantém a Metragem Prevista (M) sincronizada com a soma dos diâmetros no cenário VALOR_METRO
  useEffect(() => {
    if (cenario === 'VALOR_METRO' && tabelaDiametros.length > 0) {
      const soma = tabelaDiametros.reduce((acc, it) => acc + (Number(it.metragem_prevista) || 0), 0);
      setMetragemPrevista(String(soma));
    }
  }, [tabelaDiametros, cenario]);

  if (!isOpen) return null;

  const handleSelectCidade = (selectedCidade: string) => {
    setCidade(selectedCidade);
    setCidadeSearch(selectedCidade);
    setCidadeDropdownOpen(false);
  };


  const filteredCidades = cidadesList.filter(c => 
    c.toLowerCase().includes(cidadeSearch.toLowerCase())
  );

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target?.result as string;
      if (base64) {
        setLogoCliente(base64);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePreviewWatermark = async (overrideScale?: number) => {
    const scaleToUse = overrideScale !== undefined ? overrideScale : logoEscala;
    setLoadingPreview(true);
    setShowWatermarkPreviewModal(true);
    try {
      const preview = await generateWatermarkPreview(
        logoCliente || null,
        (cidade || cidadeSearch).trim() || 'Novo Hamburgo',
        (uf || 'RS').trim().toUpperCase(),
        scaleToUse
      );
      setPreviewWatermarkUrl(preview);
    } catch (err) {
      console.error('Erro ao gerar preview da marca d água:', err);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleUpdateLogoEscala = async (newScale: number) => {
    const clamped = Math.max(0.4, Math.min(3.0, Number(newScale.toFixed(2))));
    setLogoEscala(clamped);
    if (showWatermarkPreviewModal) {
      try {
        const preview = await generateWatermarkPreview(
          logoCliente || null,
          (cidade || cidadeSearch).trim() || 'Novo Hamburgo',
          (uf || 'RS').trim().toUpperCase(),
          clamped
        );
        setPreviewWatermarkUrl(preview);
      } catch (err) {
        console.error('Erro ao atualizar preview com nova escala:', err);
      }
    }
  };

  const handleAddDiametro = () => {
    const nextId = `diam_${Date.now()}`;
    const used = new Set(tabelaDiametros.map(t => t.diametro));
    const nextDiam = DIAMETROS_OPCOES.find(d => d !== 'PERSONALIZADO' && !used.has(d)) || '160mm';
    const nextNum = parseFloat(nextDiam.replace(/[^\d.]/g, '')) || 160;

    setTabelaDiametros(prev => [
      ...prev,
      {
        id: nextId,
        diametro: nextDiam,
        diametro_mm: nextNum,
        metragem_prevista: 500,
        valor_metro: Number(valorMetro) || 180
      }
    ]);
  };

  const handleAddFaixa = () => {
    const nextId = `faixa_${Date.now()}`;
    const maxAtual = tabelaDiametros
      .filter(isFaixa)
      .reduce((acc, it) => Math.max(acc, limitesFaixa(it).max), 0);
    const min = maxAtual > 0 ? maxAtual + 1 : 100;
    const max = min + 80;
    setTabelaDiametros(prev => [
      ...prev,
      {
        id: nextId,
        tipo: 'FAIXA',
        diametro_min_mm: min,
        diametro_max_mm: max,
        diametro: labelFaixa(min, max),
        diametro_mm: min,
        metragem_prevista: 500,
        valor_metro: Number(valorMetro) || 180
      }
    ]);
  };

  const handleToggleTipoLinha = (index: number) => {
    setTabelaDiametros(prev => prev.map((item, i) => {
      if (i !== index) return item;
      if (isFaixa(item)) {
        const base = Number(item.diametro_min_mm) || Number(item.diametro_mm) || 150;
        const diam = `${base}mm`;
        return { ...item, tipo: 'EXATO', diametro: diam, diametro_mm: base, diametro_min_mm: undefined, diametro_max_mm: undefined };
      }
      const base = Number(item.diametro_mm) || parseFloat(String(item.diametro).replace(/[^\d.]/g, '')) || 100;
      return { ...item, tipo: 'FAIXA', diametro_min_mm: base, diametro_max_mm: base + 80, diametro: labelFaixa(base, base + 80), diametro_mm: base };
    }));
  };

  const handleRemoveDiametro = (index: number) => {
    if (tabelaDiametros.length <= 1) return;
    setTabelaDiametros(prev => prev.filter((_, i) => i !== index));
  };

  const handleUpdateDiametro = (index: number, updates: Partial<TabelaDiametroItem>) => {
    setTabelaDiametros(prev => prev.map((item, i) => {
      if (i !== index) return item;
      const updated = { ...item, ...updates };
      if (isFaixa(updated)) {
        updated.diametro = labelFaixa(updated.diametro_min_mm, updated.diametro_max_mm);
        updated.diametro_mm = Number(updated.diametro_min_mm) || 0;
        return updated;
      }
      if (updates.diametro && updates.diametro !== 'PERSONALIZADO') {
        const num = parseFloat(updates.diametro.replace(/[^\d.]/g, ''));
        if (!isNaN(num)) updated.diametro_mm = num;
      }
      return updated;
    }));
  };

  const handleNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim() || !cliente.trim()) {
      setFormError('Preencha os campos obrigatórios: Nome do Serviço e Cliente.');
      return;
    }
    setFormError(null);
    if (isVistoria && !gestorId) {
      setFormError('Selecione o Gestor Responsável pela vistoria.');
      return;
    }
    if (isVistoria) {
      // Vistoria não tem passo de metas/valores: salva direto
      handleFinalSubmit(e);
      return;
    }
    setCurrentStep(2);
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!isVistoria && verValores && cenario === 'VALOR_METRO') {
      const erroFaixa = validarFaixas(tabelaDiametros);
      if (erroFaixa) {
        setFormError(erroFaixa);
        return;
      }
    }

    const mTotal = Number(metragemPrevista) || 1000;
    const mDia = Number(metaDiaria) || 100;

    const navObj = usuarios.find(u => u.id === navegadorId || (navegadorId && u.nome.toLowerCase() === navegadorId.toLowerCase()));
    const opObj = usuarios.find(u => u.id === operadorId || (operadorId && u.nome.toLowerCase() === operadorId.toLowerCase()));

    // Vistoria é feita pelo gestor: não vincula navegador/operador
    const navIdFinal = isVistoria ? undefined : (navObj?.id || navegadorId || undefined);
    const navNomeFinal = isVistoria ? undefined : (navObj?.nome || (navegadorId && !navObj ? navegadorId : undefined));
    const opIdFinal = isVistoria ? undefined : (opObj?.id || operadorId || undefined);
    const opNomeFinal = isVistoria ? undefined : (opObj?.nome || (operadorId && !opObj ? operadorId : undefined));

    try {
      const finalUf = (uf || 'SP').trim().toUpperCase();
      const finalCidade = (cidade || cidadeSearch).trim();

      // Remove repetições de cidade - uf do detalhe complementar
      let cleanDetail = (localizacao || '');
      if (finalCidade && finalUf) {
        cleanDetail = cleanDetail.replace(new RegExp(`${finalCidade}\\s*-\\s*${finalUf}`, 'gi'), '');
      }
      cleanDetail = cleanDetail
        .split('•')
        .map(p => p.trim())
        .filter(Boolean)
        .join(' • ');

      const rawLocal = finalCidade 
        ? `${finalCidade} - ${finalUf}${cleanDetail ? ` • ${cleanDetail}` : ''}`
        : cleanDetail || 'Brasil';

      const localCompleto = sanitizeLocalidade(rawLocal, finalCidade, finalUf);

      // VISTORIA: sem valores (metas e retorno zerados até virar obra)
      const financeiro: Partial<Servico> = isVistoria
        ? {
            cenario_financeiro: 'VALOR_METRO',
            valor_metro: 0,
            tabela_diametros: [],
            fator_financeiro: 0,
            diametro_furo_mm: 0,
            valor_total_fechado: 0,
            metragem_prevista_total: 1000,
            tipo_meta: 'DIARIA',
            meta_metros: 0,
            custo_metro: 0
          }
        : !verValores
          ? (initialData
              // Gestor Operação editando: não mexe em nenhum valor; metragem só se não vier da tabela
              ? {
                  cenario_financeiro: undefined,
                  valor_metro: undefined,
                  tabela_diametros: undefined,
                  fator_financeiro: undefined,
                  diametro_furo_mm: undefined,
                  valor_total_fechado: undefined,
                  custo_metro: undefined,
                  metragem_prevista_total: metragemPelaTabela ? undefined : mTotal
                }
              // Gestor Operação criando obra: valores zerados para a gestão preencher depois
              : {
                  cenario_financeiro: 'VALOR_METRO',
                  valor_metro: 0,
                  tabela_diametros: [],
                  fator_financeiro: 0,
                  diametro_furo_mm: 0,
                  valor_total_fechado: 0,
                  metragem_prevista_total: mTotal,
                  custo_metro: 0
                })
          : {};

      await onSave({
        categoria,
        nome: nome.toUpperCase().trim(),
        cliente: cliente.trim(),
        logo_cliente: logoCliente || undefined,
        logo_escala: logoEscala,
        local: localCompleto,
        cidade: finalCidade || undefined,
        uf: finalUf,
        descricao: descricao.trim() || undefined,
        tipo_servico: tipoServico,
        min_fotos_registro: Math.max(1, Number(minFotosRegistro) || 2),
        os_obrigatoria: osObrigatoria,
        navegador_id: navIdFinal,
        navegador_nome: navNomeFinal,
        operador_id: opIdFinal,
        operador_nome: opNomeFinal,
        ...(isVistoria ? { gestor_id: gestorId || null, gestor_nome: usuarios.find(u => u.id === gestorId)?.nome || undefined } : {}),
        cenario_financeiro: cenario,
        valor_metro: cenario === 'VALOR_METRO' && tabelaDiametros.length > 0 ? (Number(tabelaDiametros[0].valor_metro) || 0) : (Number(valorMetro) || 0),
        tabela_diametros: cenario === 'VALOR_METRO' ? tabelaDiametros : undefined,
        fator_financeiro: Number(fator) || 0,
        diametro_furo_mm: cenario === 'VALOR_METRO' && tabelaDiametros.length > 0 ? (tabelaDiametros[0].diametro_mm || 150) : 0,
        valor_total_fechado: Number(valorFechado) || 0,
        metragem_prevista_total: cenario === 'VALOR_METRO' && tabelaDiametros.length > 0 ? tabelaDiametros.reduce((acc, it) => acc + (Number(it.metragem_prevista) || 0), 0) : mTotal,
        tipo_meta: 'DIARIA',
        meta_metros: mDia,
        custo_metro: Number(custoMetro) || 0,
        ...financeiro
      });
      onClose();
      setCurrentStep(1);
    } catch (err: any) {
      setFormError(err.message || 'Erro ao salvar serviço.');
    }
  };

  const valorUnitarioEstimado = () => {
    if (cenario === 'VALOR_METRO') {
      if (tabelaDiametros && tabelaDiametros.length > 0) {
        const totalM = tabelaDiametros.reduce((acc, it) => acc + (Number(it.metragem_prevista) || 0), 0);
        const totalR = tabelaDiametros.reduce((acc, it) => acc + ((Number(it.metragem_prevista) || 0) * (Number(it.valor_metro) || 0)), 0);
        return totalM > 0 ? totalR / totalM : (Number(valorMetro) || 0);
      }
      return Number(valorMetro) || 0;
    }
    if (cenario === 'FATOR_DIAMETRO_METRO') {
      return (Number(fator) || 0) * (Number(diametroMm) || 0);
    }
    if (cenario === 'VALOR_FECHADO') {
      const m = Number(metragemPrevista) || 1;
      return (Number(valorFechado) || 0) / m;
    }
    return 0;
  };

  const retornoPrevistoTotal = () => {
    const m = Number(metragemPrevista) || 0;
    if (cenario === 'VALOR_METRO') {
      if (tabelaDiametros && tabelaDiametros.length > 0) {
        return tabelaDiametros.reduce((acc, item) => acc + ((Number(item.metragem_prevista) || 0) * (Number(item.valor_metro) || 0)), 0);
      }
      return m * (Number(valorMetro) || 0);
    }
    if (cenario === 'VALOR_FECHADO') return Number(valorFechado) || 0;
    return m * valorUnitarioEstimado();
  };

  const custoTotalProjetado = () => {
    const m = Number(metragemPrevista) || 0;
    return m * (Number(custoMetro) || 0);
  };

  const margemEstimada = () => {
    return retornoPrevistoTotal() - custoTotalProjetado();
  };

  const margemPercentual = () => {
    const ret = retornoPrevistoTotal();
    if (ret <= 0) return 0;
    return (margemEstimada() / ret) * 100;
  };

  const gestoresList = usuarios.filter(u => isPerfilGestao(u.perfil) && u.ativo !== false);
  const navegadoresList = usuarios.filter(u => u.perfil === 'NAVEGADOR' || u.perfil === 'ADMIN' || u.perfil === 'GESTOR' || u.perfil === 'GESTOR_OPERACAO');
  const operadoresList = usuarios.filter(u => u.perfil === 'OPERADOR' || u.perfil === 'ADMIN' || u.perfil === 'GESTOR' || u.perfil === 'GESTOR_OPERACAO');

  return createPortal(
    <div 
      style={{
        position: 'fixed',
        inset: 0,
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        backgroundColor: 'rgba(5, 12, 16, 0.85)',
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
          maxWidth: '560px',
          backgroundColor: '#0D1C24',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--border-color)',
          boxShadow: '0 25px 60px rgba(0,0,0,0.6)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '90vh',
          boxSizing: 'border-box'
        }}
      >
        {/* Modal Header */}
        <div 
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div>
            <h2 style={{ fontSize: '17px', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
              {initialData
                ? (converterEmObra ? `Converter em Obra (${initialData.id})` : isVistoria ? `Editar Vistoria (${initialData.id})` : `Editar Serviço (${initialData.id})`)
                : (isVistoria ? 'Nova Vistoria' : 'Novo Serviço')}
            </h2>
            <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
              {isVistoria
                ? 'Informações, Equipe e Localização (sem valores)'
                : currentStep === 1 
                ? 'Passo 1 de 2: Informações, Equipe e Localização' 
                : 'Passo 2 de 2: Metas de Perfuração & Retorno Financeiro'}
            </span>
          </div>

          <button
            onClick={onClose}
            style={{ color: 'var(--text-muted)', padding: '6px', background: 'none', border: 'none', cursor: 'pointer' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: '24px', overflowY: 'auto', flex: 1 }}>
          
          {formError && (
            <div 
              style={{
                backgroundColor: 'rgba(231, 76, 60, 0.15)',
                border: '1px solid var(--danger)',
                color: '#FADBD8',
                padding: '10px 14px',
                borderRadius: '6px',
                fontSize: '12px',
                marginBottom: '16px'
              }}
            >
              {formError}
            </div>
          )}

          {/* PASSO 1: INFORMAÇÕES GERAIS, EQUIPE E LOCALIZAÇÃO */}
          {currentStep === 1 && (
            <form id="step1-form" onSubmit={handleNext} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

              {/* Tipo de cadastro: Obra ou Vistoria (só ao criar) */}
              {!initialData && (
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '6px', whiteSpace: 'nowrap' }}>
                    Tipo de Cadastro
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    {([
                      { valor: 'OBRA', titulo: 'Obra', texto: 'Com metas e valores' },
                      { valor: 'VISTORIA', titulo: 'Vistoria', texto: 'Só registros fotográficos' }
                    ] as const).map(op => {
                      const ativo = categoria === op.valor;
                      return (
                        <button
                          key={op.valor}
                          type="button"
                          onClick={() => setCategoria(op.valor)}
                          style={{
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: '8px',
                            border: `1.5px solid ${ativo ? 'var(--primary)' : 'var(--border-color)'}`,
                            backgroundColor: ativo ? 'rgba(240, 90, 34, 0.08)' : 'var(--bg-app)',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '2px'
                          }}
                        >
                          <span style={{ fontSize: '13px', fontWeight: 800, color: ativo ? 'var(--primary)' : 'var(--text-main)', whiteSpace: 'nowrap' }}>{op.titulo}</span>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{op.texto}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              
              {/* Nome do Serviço */}
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Nome do Serviço *
                </label>
                <input
                  type="text"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="ex: Travessia Rodovia BR-101 KM 48"
                  required
                  style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px' }}
                />
              </div>

              {/* Cliente */}
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Cliente / Contratante *
                </label>
                <input
                  type="text"
                  value={cliente}
                  onChange={(e) => setCliente(e.target.value)}
                  placeholder="ex: Sabesp, Enel, Comgás..."
                  required
                  style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px' }}
                />
              </div>

              {/* LOGO DO CLIENTE (OPCIONAL) PARA MARCA D'ÁGUA */}
              <div style={{ 
                backgroundColor: 'rgba(255, 255, 255, 0.03)', 
                border: '1px dashed var(--border-color)', 
                borderRadius: '8px', 
                padding: '12px 14px' 
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                  <label style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <ImageIcon size={14} color="var(--primary)" />
                    Logo do Cliente na Marca d'Água (Opcional)
                  </label>
                  {logoCliente && (
                    <button
                      type="button"
                      onClick={() => setLogoCliente(null)}
                      style={{ background: 'none', border: 'none', color: 'var(--danger)', fontSize: '11px', cursor: 'pointer', textDecoration: 'underline' }}
                    >
                      Remover Logo
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                  {logoCliente ? (
                    <div style={{ 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '10px', 
                      backgroundColor: '#fff', 
                      padding: '6px 10px', 
                      borderRadius: '6px' 
                    }}>
                      <img 
                        src={logoCliente} 
                        alt="Logo Cliente" 
                        style={{ maxHeight: '36px', maxWidth: '120px', objectFit: 'contain' }} 
                      />
                    </div>
                  ) : (
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      Padrão: Logo TecnoDrill será utilizado nas fotos de campo.
                    </span>
                  )}

                  <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto', flexWrap: 'wrap' }}>
                    <label 
                      className="btn-secondary" 
                      style={{ 
                        display: 'inline-flex', 
                        alignItems: 'center', 
                        gap: '6px', 
                        cursor: 'pointer', 
                        fontSize: '11.5px', 
                        padding: '6px 12px',
                        margin: 0
                      }}
                    >
                      <Upload size={13} />
                      <span>{logoCliente ? 'Alterar Logo' : 'Enviar Logo (.png, .jpg)'}</span>
                      <input 
                        type="file" 
                        accept="image/*" 
                        onChange={handleLogoUpload} 
                        style={{ display: 'none' }} 
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => handlePreviewWatermark()}
                      disabled={loadingPreview}
                      className="btn-secondary"
                      style={{ 
                        display: 'inline-flex', 
                        alignItems: 'center', 
                        gap: '6px', 
                        fontSize: '11.5px', 
                        padding: '6px 12px',
                        borderColor: 'var(--primary)',
                        color: 'var(--primary)'
                      }}
                    >
                      <Eye size={13} />
                      <span>{loadingPreview ? 'Gerando...' : 'Visualizar Marca d\'Água'}</span>
                    </button>
                  </div>
                </div>

                {/* Controles de Escala / Tamanho do Logo no Passo 1 */}
                {logoCliente && (
                  <div style={{
                    marginTop: '12px',
                    paddingTop: '10px',
                    borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase' }}>
                        Tamanho da Logo na Imagem:
                      </span>
                      <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--primary)' }}>
                        {Math.round(logoEscala * 100)}%
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => handleUpdateLogoEscala(logoEscala - 0.1)}
                        className="btn-secondary"
                        style={{ padding: '3px 8px', fontSize: '12px', lineHeight: 1 }}
                        title="Diminuir"
                      >
                        <Minus size={13} />
                      </button>

                      <input
                        type="range"
                        min="0.5"
                        max="2.5"
                        step="0.05"
                        value={logoEscala}
                        onChange={(e) => handleUpdateLogoEscala(parseFloat(e.target.value))}
                        style={{ flex: 1, accentColor: 'var(--primary)', cursor: 'pointer' }}
                      />

                      <button
                        type="button"
                        onClick={() => handleUpdateLogoEscala(logoEscala + 0.1)}
                        className="btn-secondary"
                        style={{ padding: '3px 8px', fontSize: '12px', lineHeight: 1 }}
                        title="Aumentar"
                      >
                        <Plus size={13} />
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginTop: '2px' }}>
                      {[
                        { label: 'Pequeno (70%)', val: 0.7 },
                        { label: 'Normal (100%)', val: 1.0 },
                        { label: 'Médio (140%)', val: 1.4 },
                        { label: 'Grande (180%)', val: 1.8 },
                        { label: 'Extra Grande (220%)', val: 2.2 }
                      ].map(preset => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => handleUpdateLogoEscala(preset.val)}
                          style={{
                            fontSize: '10px',
                            fontWeight: 600,
                            padding: '3px 7px',
                            borderRadius: '4px',
                            border: Math.abs(logoEscala - preset.val) < 0.05 ? '1px solid var(--primary)' : '1px solid var(--border-color)',
                            backgroundColor: Math.abs(logoEscala - preset.val) < 0.05 ? 'rgba(240, 90, 34, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                            color: Math.abs(logoEscala - preset.val) < 0.05 ? 'var(--primary)' : 'var(--text-muted)',
                            cursor: 'pointer'
                          }}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* TIPO DE SERVIÇO E MÍNIMO DE FOTOS */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Tipo de Serviço *
                  </label>
                  <select
                    value={tipoServico}
                    onChange={(e) => setTipoServico(e.target.value as TipoServico)}
                    style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '10px' }}
                    required
                  >
                    <option value="SANEAMENTO">💧 Saneamento</option>
                    <option value="RODOVIA">🛣️ Rodovia</option>
                    <option value="TELECOM">📡 Telecom</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Mínimo Fotos / Registro *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={minFotosRegistro}
                    onChange={(e) => setMinFotosRegistro(e.target.value)}
                    placeholder="2"
                    required
                    style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '10px' }}
                  />
                </div>
              </div>

              {/* OBRIGATORIEDADE DE NÚMERO DE OS */}
              <div style={{
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid var(--border-color)',
                borderRadius: '8px',
                padding: '12px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap'
              }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '2px' }}>
                    Nº da OS no Formulário de Campo
                  </label>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    {osObrigatoria ? '⚠️ Obrigatório: técnicos devem informar a OS para cada registro.' : 'Opcional: técnicos podem registrar sem preencher a OS.'}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setOsObrigatoria(false)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      border: !osObrigatoria ? '1.5px solid var(--primary)' : '1px solid var(--border-color)',
                      backgroundColor: !osObrigatoria ? 'rgba(240, 90, 34, 0.15)' : 'transparent',
                      color: !osObrigatoria ? 'var(--primary)' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    Opcional
                  </button>
                  <button
                    type="button"
                    onClick={() => setOsObrigatoria(true)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      border: osObrigatoria ? '1.5px solid var(--danger)' : '1px solid var(--border-color)',
                      backgroundColor: osObrigatoria ? 'rgba(231, 76, 60, 0.15)' : 'transparent',
                      color: osObrigatoria ? '#FF7675' : 'var(--text-muted)',
                      cursor: 'pointer'
                    }}
                  >
                    Obrigatório *
                  </button>
                </div>
              </div>

              {/* VISTORIA: gestor responsável */}
              {isVistoria && (
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Gestor Responsável *
                  </label>
                  <select
                    value={gestorId}
                    onChange={(e) => setGestorId(e.target.value)}
                    style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '10px', width: '100%' }}
                  >
                    <option value="">Selecione o Gestor</option>
                    {gestoresList.map(u => (
                      <option key={u.id} value={u.id}>{u.nome}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* SELEÇÃO DE EQUIPE (NAVEGADOR E OPERADOR) — vistoria é feita pelo gestor, sem equipe */}
              {!isVistoria && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Navegador *
                  </label>
                  <select
                    value={navegadorId}
                    onChange={(e) => setNavegadorId(e.target.value)}
                    style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '10px' }}
                  >
                    <option value="">Selecione o Navegador</option>
                    {navegadoresList.map(u => (
                      <option key={u.id} value={u.id}>{u.nome} ({u.perfil})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Operador *
                  </label>
                  <select
                    value={operadorId}
                    onChange={(e) => setOperadorId(e.target.value)}
                    style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '10px' }}
                  >
                    <option value="">Selecione o Operador</option>
                    {operadoresList.map(u => (
                      <option key={u.id} value={u.id}>{u.nome} ({u.perfil})</option>
                    ))}
                  </select>
                </div>
              </div>
              )}

              {/* UF e Cidade do IBGE */}
              <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: '12px' }}>
                
                {/* Campo UF */}
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    UF *
                  </label>
                  <select
                    value={uf}
                    onChange={(e) => {
                      const selectedUf = e.target.value;
                      setUf(selectedUf);
                      setUfSearch(selectedUf);
                      if (selectedUf !== uf) {
                        setCidade('');
                        setCidadeSearch('');
                      }
                    }}
                    style={{
                      width: '100%',
                      fontSize: '13px',
                      fontWeight: 700,
                      backgroundColor: 'var(--bg-app)',
                      border: '1px solid var(--border-color)',
                      borderRadius: '6px',
                      padding: '10px 8px',
                      color: 'var(--text-main)',
                      cursor: 'pointer'
                    }}
                    required
                  >
                    {ESTADOS_BRASIL.map(item => (
                      <option 
                        key={item.sigla} 
                        value={item.sigla}
                        style={{ backgroundColor: '#0D1C24', color: 'var(--text-main)' }}
                      >
                        {item.sigla} - {item.nome}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Campo Cidade */}
                <div ref={cidadeContainerRef} style={{ position: 'relative' }}>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    CIDADE *
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type="text"
                      value={cidadeSearch}
                      onChange={(e) => {
                        setCidade(e.target.value);
                        setCidadeSearch(e.target.value);
                        setCidadeDropdownOpen(true);
                      }}
                      onFocus={() => setCidadeDropdownOpen(true)}
                      placeholder={loadingCidades ? 'Carregando cidades...' : 'Digite para pesquisar a cidade...'}
                      disabled={loadingCidades}
                      style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', paddingRight: '30px' }}
                    />
                    <Search size={14} style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                  </div>

                  {cidadeDropdownOpen && !loadingCidades && (
                    <div 
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        maxHeight: '200px',
                        overflowY: 'auto',
                        backgroundColor: 'var(--bg-card)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '6px',
                        zIndex: 99999,
                        marginTop: '4px',
                        boxShadow: 'var(--shadow-lg)'
                      }}
                    >
                      {filteredCidades.length === 0 ? (
                        <div style={{ padding: '10px 12px', fontSize: '12px', color: 'var(--text-muted)' }}>
                          Nenhuma cidade encontrada
                        </div>
                      ) : (
                        filteredCidades.slice(0, 50).map((item) => (
                          <div
                            key={item}
                            onClick={() => handleSelectCidade(item)}
                            style={{
                              padding: '8px 12px',
                              fontSize: '12.5px',
                              fontWeight: cidade === item ? 700 : 400,
                              color: cidade === item ? 'var(--primary)' : 'var(--text-main)',
                              backgroundColor: cidade === item ? 'rgba(240, 90, 34, 0.1)' : 'transparent',
                              cursor: 'pointer',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center'
                            }}
                          >
                            <span>{item}</span>
                            {cidade === item && <Check size={12} />}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

              </div>

              {/* Observações / Descrição */}
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Observações Gerais do Serviço (Opcional)
                </label>
                <textarea
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Detalhes adicionais, licenças ambientais, interferências previstas..."
                  rows={2}
                  style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', resize: 'none' }}
                />
              </div>

            </form>
          )}

          {/* PASSO 2: METAS E RETORNO FINANCEIRO */}
          {currentStep === 2 && (
            <form id="step2-form" onSubmit={handleFinalSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              
              {/* Row 1: Metragem Total (Inicial: 1000) e Meta Diária (Inicial: 100) */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                
                {/* Metragem Prevista */}
                <div style={{ backgroundColor: 'var(--bg-app)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Metragem Prevista (m) *
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="number"
                      value={metragemPrevista}
                      onChange={(e) => setMetragemPrevista(e.target.value)}
                      min="1"
                      readOnly={metragemPelaTabela}
                      required
                      style={{ fontSize: '18px', fontWeight: 800, color: 'var(--primary)', fontFamily: 'var(--font-mono)' }}
                    />
                    <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-muted)' }}>m</span>
                  </div>
                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                    {metragemPelaTabela ? '⚡ Soma automática da tabela de diâmetros' : 'Total planejado para a obra'}
                  </span>
                </div>

                {/* Meta Diária */}
                <div style={{ backgroundColor: 'var(--bg-app)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Meta Diária (m) *
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="number"
                      value={metaDiaria}
                      onChange={(e) => setMetaDiaria(e.target.value)}
                      min="1"
                      required
                      style={{ fontSize: '18px', fontWeight: 800, color: 'var(--success)', fontFamily: 'var(--font-mono)' }}
                    />
                    <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-muted)' }}>m/dia</span>
                  </div>
                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                    Dispara celebração em campo
                  </span>
                </div>

              </div>

              {verValores && (<>
              {/* Row 2: Seleção do Modelo de Retorno Financeiro */}
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', marginBottom: '8px' }}>
                  Modelo de Retorno Financeiro *
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                  
                  {/* Opção 1: Valor Fixo por Metro */}
                  <div
                    onClick={() => setCenario('VALOR_METRO')}
                    style={{
                      padding: '12px 10px',
                      borderRadius: '8px',
                      border: `1.5px solid ${cenario === 'VALOR_METRO' ? 'var(--primary)' : 'var(--border-color)'}`,
                      backgroundColor: cenario === 'VALOR_METRO' ? 'rgba(240, 90, 34, 0.08)' : 'var(--bg-app)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      transition: 'var(--transition)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: '11.5px', color: cenario === 'VALOR_METRO' ? 'var(--primary)' : 'var(--text-main)' }}>
                        R$ / Metro
                      </strong>
                      <div 
                        style={{ 
                          width: '14px', 
                          height: '14px', 
                          borderRadius: '50%', 
                          border: `2px solid ${cenario === 'VALOR_METRO' ? 'var(--primary)' : 'var(--text-muted)'}`,
                          backgroundColor: cenario === 'VALOR_METRO' ? 'var(--primary)' : 'transparent'
                        }} 
                      />
                    </div>
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      Preço fixo por metro perfurado
                    </span>
                  </div>

                  {/* Opção 2: Fator × Diâmetro × Metro */}
                  <div
                    onClick={() => setCenario('FATOR_DIAMETRO_METRO')}
                    style={{
                      padding: '12px 10px',
                      borderRadius: '8px',
                      border: `1.5px solid ${cenario === 'FATOR_DIAMETRO_METRO' ? 'var(--primary)' : 'var(--border-color)'}`,
                      backgroundColor: cenario === 'FATOR_DIAMETRO_METRO' ? 'rgba(240, 90, 34, 0.08)' : 'var(--bg-app)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      transition: 'var(--transition)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: '11.5px', color: cenario === 'FATOR_DIAMETRO_METRO' ? 'var(--primary)' : 'var(--text-main)' }}>
                        Fator × Diâmetro
                      </strong>
                      <div 
                        style={{ 
                          width: '14px', 
                          height: '14px', 
                          borderRadius: '50%', 
                          border: `2px solid ${cenario === 'FATOR_DIAMETRO_METRO' ? 'var(--primary)' : 'var(--text-muted)'}`,
                          backgroundColor: cenario === 'FATOR_DIAMETRO_METRO' ? 'var(--primary)' : 'transparent'
                        }} 
                      />
                    </div>
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      Fator × Diâm(mm) × Metros
                    </span>
                  </div>

                  {/* Opção 3: Valor Fechado da Obra */}
                  <div
                    onClick={() => setCenario('VALOR_FECHADO')}
                    style={{
                      padding: '12px 10px',
                      borderRadius: '8px',
                      border: `1.5px solid ${cenario === 'VALOR_FECHADO' ? 'var(--primary)' : 'var(--border-color)'}`,
                      backgroundColor: cenario === 'VALOR_FECHADO' ? 'rgba(240, 90, 34, 0.08)' : 'var(--bg-app)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      transition: 'var(--transition)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: '11.5px', color: cenario === 'VALOR_FECHADO' ? 'var(--primary)' : 'var(--text-main)' }}>
                        Valor Fechado
                      </strong>
                      <div 
                        style={{ 
                          width: '14px', 
                          height: '14px', 
                          borderRadius: '50%', 
                          border: `2px solid ${cenario === 'VALOR_FECHADO' ? 'var(--primary)' : 'var(--text-muted)'}`,
                          backgroundColor: cenario === 'VALOR_FECHADO' ? 'var(--primary)' : 'transparent'
                        }} 
                      />
                    </div>
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      Contrato por preço global
                    </span>
                  </div>

                </div>
              </div>

              {/* Row 3: Inputs específicos do modelo selecionado */}
              <div style={{ backgroundColor: 'var(--bg-app)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                
                                {cenario === 'VALOR_METRO' && (
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
                          Tabela de Diâmetros, Metragens & Preços *
                        </label>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={handleAddFaixa}
                        title="Adicionar uma faixa de diâmetros com o mesmo valor (LPU)"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '6px 10px',
                          backgroundColor: 'transparent',
                          border: '1px solid var(--border-color)',
                          borderRadius: '6px',
                          color: 'var(--text-main)',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        <Plus size={14} />
                        Adicionar Faixa
                      </button>
                      <button
                        type="button"
                        onClick={handleAddDiametro}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '6px 10px',
                          backgroundColor: 'rgba(240, 90, 34, 0.1)',
                          border: '1px solid var(--primary)',
                          borderRadius: '6px',
                          color: 'var(--primary)',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        <Plus size={14} />
                        Adicionar Diâmetro
                      </button>
                      </div>
                    </div>

                    {/* Lista Dinâmica de Diâmetros */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '10px' }}>
                      {tabelaDiametros.map((item, index) => {
                        const subtotal = (Number(item.metragem_prevista) || 0) * (Number(item.valor_metro) || 0);
                        const linhaFaixa = isFaixa(item);
                        const isCustom = !linhaFaixa && !DIAMETROS_OPCOES.slice(0, -1).includes(item.diametro);

                        return (
                          <div
                            key={item.id || `item_${index}`}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: linhaFaixa ? '1.75fr 1fr 1fr 1fr 28px' : '1.2fr 1fr 1fr 1.1fr 36px',
                              gap: '8px',
                              alignItems: 'center',
                              backgroundColor: 'var(--bg-card)',
                              padding: '10px 12px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-color)'
                            }}
                          >
                            {/* Coluna 1: Diâmetro (único) ou Faixa de diâmetros */}
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', marginBottom: '4px' }}>
                                <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
                                  {linhaFaixa ? 'Faixa mm' : 'Diâmetro'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleTipoLinha(index)}
                                  title={linhaFaixa ? 'Trocar para um diâmetro único' : 'Trocar para uma faixa de diâmetros'}
                                  style={{
                                    border: 'none',
                                    background: 'none',
                                    padding: 0,
                                    fontSize: '9.5px',
                                    fontWeight: 700,
                                    color: 'var(--primary)',
                                    cursor: 'pointer',
                                    textTransform: 'uppercase',
                                    whiteSpace: 'nowrap'
                                  }}
                                >
                                  {linhaFaixa ? 'Usar único' : 'Usar faixa'}
                                </button>
                              </div>
                              {linhaFaixa ? (
                                <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                  <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={item.diametro_min_mm || ''}
                                    onChange={(e) => handleUpdateDiametro(index, { diametro_min_mm: Number(e.target.value) || 0 })}
                                    placeholder="De"
                                    required
                                    style={{
                                      width: '100%',
                                      minWidth: '52px',
                                      padding: '6px 4px',
                                      fontSize: '12.5px',
                                      textAlign: 'center',
                                      fontWeight: 700,
                                      borderRadius: '6px',
                                      border: '1px solid var(--border-color)',
                                      backgroundColor: 'var(--bg-app)',
                                      color: 'var(--text-main)',
                                      fontFamily: 'var(--font-mono)'
                                    }}
                                  />
                                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', fontWeight: 700 }}>a</span>
                                  <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    value={item.diametro_max_mm || ''}
                                    onChange={(e) => handleUpdateDiametro(index, { diametro_max_mm: Number(e.target.value) || 0 })}
                                    placeholder="Até"
                                    required
                                    style={{
                                      width: '100%',
                                      minWidth: '52px',
                                      padding: '6px 4px',
                                      fontSize: '12.5px',
                                      textAlign: 'center',
                                      fontWeight: 700,
                                      borderRadius: '6px',
                                      border: '1px solid var(--border-color)',
                                      backgroundColor: 'var(--bg-app)',
                                      color: 'var(--text-main)',
                                      fontFamily: 'var(--font-mono)'
                                    }}
                                  />
                                </div>
                              ) : !isCustom ? (
                                <select
                                  value={item.diametro}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === 'PERSONALIZADO') {
                                      handleUpdateDiametro(index, { diametro: 'PERSONALIZADO' });
                                    } else {
                                      handleUpdateDiametro(index, { diametro: val });
                                    }
                                  }}
                                  style={{
                                    width: '100%',
                                    padding: '7px 8px',
                                    fontSize: '12.5px',
                                    fontWeight: 700,
                                    borderRadius: '6px',
                                    border: '1px solid var(--border-color)',
                                    backgroundColor: 'var(--bg-app)',
                                    color: 'var(--text-main)'
                                  }}
                                >
                                  {DIAMETROS_OPCOES.map(d => (
                                    <option key={d} value={d}>
                                      {d === 'PERSONALIZADO' ? '✏️ Outro (Personalizado)' : d}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                  <input
                                    type="text"
                                    value={item.diametro === 'PERSONALIZADO' ? '' : item.diametro}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      const num = parseFloat(val.replace(/[^\d.]/g, '')) || 0;
                                      handleUpdateDiametro(index, { diametro: val, diametro_mm: num });
                                    }}
                                    placeholder="Ex: 500mm"
                                    required
                                    style={{
                                      width: '100%',
                                      padding: '6px 8px',
                                      fontSize: '12px',
                                      fontWeight: 700,
                                      borderRadius: '6px',
                                      border: '1px solid var(--primary)',
                                      backgroundColor: 'var(--bg-app)',
                                      color: 'var(--text-main)'
                                    }}
                                  />
                                  <button
                                    type="button"
                                    title="Voltar ao catálogo padrão"
                                    onClick={() => handleUpdateDiametro(index, { diametro: '110mm' })}
                                    style={{
                                      border: 'none',
                                      background: 'none',
                                      cursor: 'pointer',
                                      color: 'var(--text-muted)',
                                      fontSize: '11px',
                                      padding: '2px'
                                    }}
                                  >
                                    ✕
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Coluna 2: Metragem Prevista (m) */}
                            <div>
                              <span style={{ display: 'block', fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                Metragem (m)
                              </span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={item.metragem_prevista || ''}
                                  onChange={(e) => handleUpdateDiametro(index, { metragem_prevista: Number(e.target.value) || 0 })}
                                  placeholder="Metros"
                                  required
                                  style={{
                                    width: '100%',
                                    padding: '6px 8px',
                                    fontSize: '13px',
                                    fontWeight: 700,
                                    borderRadius: '6px',
                                    border: '1px solid var(--border-color)',
                                    backgroundColor: 'var(--bg-app)',
                                    color: 'var(--primary)',
                                    fontFamily: 'var(--font-mono)'
                                  }}
                                />
                                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>m</span>
                              </div>
                            </div>

                            {/* Coluna 3: Valor por Metro (R$) */}
                            <div>
                              <span style={{ display: 'block', fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                Valor (R$/m)
                              </span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)' }}>R$</span>
                                <input
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  value={item.valor_metro || ''}
                                  onChange={(e) => handleUpdateDiametro(index, { valor_metro: parseFloat(e.target.value) || 0 })}
                                  placeholder="Preço"
                                  required
                                  style={{
                                    width: '100%',
                                    padding: '6px 8px',
                                    fontSize: '13px',
                                    fontWeight: 700,
                                    borderRadius: '6px',
                                    border: '1px solid var(--border-color)',
                                    backgroundColor: 'var(--bg-app)',
                                    color: 'var(--text-main)',
                                    fontFamily: 'var(--font-mono)'
                                  }}
                                />
                              </div>
                            </div>

                            {/* Coluna 4: Subtotal */}
                            <div>
                              <span style={{ display: 'block', fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                Subtotal
                              </span>
                              <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--success)', whiteSpace: 'nowrap', paddingTop: '6px' }}>
                                R$ {subtotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </div>
                            </div>

                            {/* Coluna 5: Ação Excluir */}
                            <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '16px' }}>
                              <button
                                type="button"
                                disabled={tabelaDiametros.length <= 1}
                                onClick={() => handleRemoveDiametro(index)}
                                title={tabelaDiametros.length <= 1 ? 'Mínimo de 1 diâmetro obrigatório' : 'Remover este diâmetro'}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: tabelaDiametros.length <= 1 ? 'var(--border-color)' : '#EF4444',
                                  cursor: tabelaDiametros.length <= 1 ? 'not-allowed' : 'pointer',
                                  padding: '4px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  borderRadius: '4px'
                                }}
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {(() => {
                      const erroFaixa = validarFaixas(tabelaDiametros);
                      return erroFaixa ? (
                        <div style={{ fontSize: '11.5px', color: '#F5B7B1', backgroundColor: 'rgba(231, 76, 60, 0.12)', border: '1px solid var(--danger)', borderRadius: '6px', padding: '8px 10px', marginBottom: '10px' }}>
                          {erroFaixa}
                        </div>
                      ) : null;
                    })()}
                  </div>
                )}

                {cenario === 'FATOR_DIAMETRO_METRO' && (
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '6px' }}>
                      FATOR FINANCEIRO *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={fator}
                      onChange={(e) => setFator(e.target.value)}
                      placeholder="2.85"
                      required
                      style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-main)' }}
                    />
                    <span style={{ display: 'block', marginTop: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
                      💡 O diâmetro do furo/tubulação será informado pelo técnico em cada registro de campo.
                    </span>
                  </div>
                )}

                {cenario === 'VALOR_FECHADO' && (
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '6px' }}>
                      VALOR GLOBAL DO CONTRATO (R$) *
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-muted)' }}>R$</span>
                      <input
                        type="number"
                        step="0.01"
                        value={valorFechado}
                        onChange={(e) => setValorFechado(e.target.value)}
                        placeholder="50000.00"
                        required
                        style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-main)' }}
                      />
                    </div>
                  </div>
                )}

                {/* Resumo do Cálculo em Tempo Real */}
                <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px dashed var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                    Faturamento Previsto Total:
                  </span>
                  <strong style={{ fontSize: '15px', color: 'var(--success)', fontWeight: 800 }}>
                    R$ {retornoPrevistoTotal().toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </div>

              </div>

              {/* SESSÃO: PROJEÇÃO DE CUSTO */}
              <div style={{ 
                marginTop: '14px',
                backgroundColor: 'var(--bg-app)', 
                padding: '16px', 
                borderRadius: '8px', 
                border: '1px solid var(--border-color)' 
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 800, color: '#E67E22', textTransform: 'uppercase' }}>
                    <span>📉</span> Projeção de Custo
                  </label>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px', textTransform: 'uppercase' }}>
                    Valor de Custo por Metro (R$) *
                  </label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <span style={{ position: 'absolute', left: '12px', fontWeight: 700, color: 'var(--text-muted)', fontSize: '13px' }}>R$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={custoMetro}
                      onChange={(e) => setCustoMetro(e.target.value)}
                      placeholder="0.00"
                      style={{ 
                        fontSize: '14px', 
                        fontWeight: 700, 
                        color: 'var(--text-main)', 
                        padding: '10px 12px 10px 38px',
                        backgroundColor: 'var(--bg-card)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '6px',
                        width: '100%'
                      }}
                    />
                  </div>
                </div>

                {/* Resumo Financeiro Consolidado: Custo Total e Margem */}
                <div style={{ 
                  marginTop: '14px', 
                  paddingTop: '12px', 
                  borderTop: '1px dashed var(--border-color)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Custo Previsto Total ({metragemPrevista || 0} m):</span>
                    <strong style={{ color: '#E74C3C', fontSize: '14px' }}>
                      R$ {custoTotalProjetado().toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </div>

                  <div style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center', 
                    fontSize: '13px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    backgroundColor: margemEstimada() >= 0 ? 'rgba(39, 174, 96, 0.1)' : 'rgba(231, 76, 60, 0.1)',
                    border: `1px solid ${margemEstimada() >= 0 ? 'rgba(39, 174, 96, 0.3)' : 'rgba(231, 76, 60, 0.3)'}`
                  }}>
                    <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                      Margem Estimada ({margemPercentual().toFixed(1)}%):
                    </span>
                    <strong style={{ 
                      fontSize: '15px', 
                      fontWeight: 900, 
                      color: margemEstimada() >= 0 ? 'var(--success)' : 'var(--danger)' 
                    }}>
                      R$ {margemEstimada().toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </div>
                </div>
              </div>
              </>)}

            </form>
          )}

        </div>

        {/* Modal Footer Controls */}
        <div 
          style={{
            padding: '16px 24px',
            borderTop: '1px solid var(--border-color)',
            backgroundColor: 'var(--bg-app)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          {currentStep === 1 ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary"
                style={{ padding: '8px 16px', fontSize: '13px' }}
              >
                Cancelar
              </button>

              <button
                type="submit"
                form="step1-form"
                className="header-action-btn"
                style={{ padding: '9px 20px', fontSize: '13px' }}
              >
                {isVistoria ? (
                  <span>{loading ? 'Salvando...' : initialData ? 'Salvar Vistoria' : 'Criar Vistoria'}</span>
                ) : (
                  <>
                    <span>Avançar para Metas</span>
                    <span>→</span>
                  </>
                )}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className="btn-secondary"
                style={{ padding: '8px 16px', fontSize: '13px' }}
              >
                ← Voltar
              </button>

              <button
                type="submit"
                form="step2-form"
                disabled={loading}
                className="header-action-btn"
                style={{ padding: '9px 22px', fontSize: '13px' }}
              >
                {loading ? 'Salvando...' : converterEmObra ? 'Converter em Obra' : initialData ? 'Salvar Alterações' : 'Criar Serviço'}
              </button>
            </>
          )}
        </div>

        {/* MODAL DE PREVIEW DA MARCA D'ÁGUA */}
        {showWatermarkPreviewModal && (
          <div
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.85)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10000,
              padding: '16px'
            }}
          >
            <div
              style={{
                backgroundColor: 'var(--bg-card)',
                borderRadius: '12px',
                border: '1px solid var(--border-color)',
                width: '100%',
                maxWidth: '620px',
                maxHeight: '90vh',
                display: 'flex',
                flexDirection: 'column',
                boxShadow: '0 20px 40px rgba(0, 0, 0, 0.7)',
                overflow: 'hidden'
              }}
            >
              <div
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid var(--border-color)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between'
                }}
              >
                <div>
                  <h3 style={{ fontSize: '15px', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>
                    Pré-visualização da Marca d'Água
                  </h3>
                  <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                    {logoCliente ? 'Exibindo com Logo Personalizado do Cliente' : 'Exibindo com Logo Padrão da TecnoDrill'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWatermarkPreviewModal(false)}
                  style={{ color: 'var(--text-muted)', background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}
                >
                  <X size={20} />
                </button>
              </div>

              <div style={{ padding: '20px', textAlign: 'center', overflowY: 'auto' }}>
                {previewWatermarkUrl ? (
                  <div style={{ borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-color)', display: 'inline-block', maxWidth: '100%' }}>
                    <img 
                      src={previewWatermarkUrl} 
                      alt="Pré-visualização da Marca d'Água" 
                      style={{ width: '100%', height: 'auto', display: 'block', maxHeight: '50vh', objectFit: 'contain' }} 
                    />
                  </div>
                ) : (
                  <div style={{ padding: '30px', color: 'var(--text-muted)' }}>
                    Carregando pré-visualização...
                  </div>
                )}
              </div>

              {/* Controles Interativos para Aumentar / Diminuir tamanho do Logo */}
              <div
                style={{
                  margin: '0 20px 16px 20px',
                  padding: '12px 16px',
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--text-main)', textTransform: 'uppercase' }}>
                      Ajustar Tamanho da Logo:
                    </span>
                    <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--primary)', minWidth: '46px' }}>
                      {Math.round(logoEscala * 100)}%
                    </span>
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Visualização em tempo real
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => handleUpdateLogoEscala(logoEscala - 0.1)}
                    className="btn-secondary"
                    style={{ padding: '5px 12px', fontSize: '13px', lineHeight: 1 }}
                    title="Diminuir"
                  >
                    <Minus size={14} />
                  </button>

                  <input
                    type="range"
                    min="0.5"
                    max="2.5"
                    step="0.05"
                    value={logoEscala}
                    onChange={(e) => handleUpdateLogoEscala(parseFloat(e.target.value))}
                    style={{ flex: 1, accentColor: 'var(--primary)', cursor: 'pointer' }}
                  />

                  <button
                    type="button"
                    onClick={() => handleUpdateLogoEscala(logoEscala + 0.1)}
                    className="btn-secondary"
                    style={{ padding: '5px 12px', fontSize: '13px', lineHeight: 1 }}
                    title="Aumentar"
                  >
                    <Plus size={14} />
                  </button>
                </div>

                {/* Atalhos rápidos */}
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {[
                    { label: 'Pequeno (70%)', val: 0.7 },
                    { label: 'Normal (100%)', val: 1.0 },
                    { label: 'Médio (140%)', val: 1.4 },
                    { label: 'Grande (180%)', val: 1.8 },
                    { label: 'Extra Grande (220%)', val: 2.2 }
                  ].map(preset => (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() => handleUpdateLogoEscala(preset.val)}
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        padding: '4px 10px',
                        borderRadius: '4px',
                        border: Math.abs(logoEscala - preset.val) < 0.05 ? '1px solid var(--primary)' : '1px solid var(--border-color)',
                        backgroundColor: Math.abs(logoEscala - preset.val) < 0.05 ? 'rgba(240, 90, 34, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                        color: Math.abs(logoEscala - preset.val) < 0.05 ? 'var(--primary)' : 'var(--text-main)',
                        cursor: 'pointer'
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div
                style={{
                  padding: '12px 20px',
                  borderTop: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-app)',
                  display: 'flex',
                  justifyContent: 'flex-end'
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowWatermarkPreviewModal(false)}
                  className="btn-secondary"
                  style={{ padding: '8px 18px', fontSize: '12px' }}
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>,
    document.body
  );
};
