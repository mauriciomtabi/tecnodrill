export type PerfilUsuario = 'ADMIN' | 'GESTOR' | 'GESTOR_OPERACAO' | 'PROJETOS' | 'NAVEGADOR' | 'OPERADOR' | 'AUXILIAR';

export interface Usuario {
  id: string;
  nome: string;
  perfil: PerfilUsuario;
  email: string;
  username: string;
  ativo: boolean;
  trocar_senha_primeiro_acesso?: boolean;
  /** Excluído da lista de usuários (o histórico continua guardado) */
  excluido_em?: string | null;
}

export type CenarioFinanceiro = 'VALOR_METRO' | 'FATOR_DIAMETRO_METRO' | 'VALOR_FECHADO';
export type TipoMeta = 'DIARIA' | 'SEMANAL';
export type StatusServico = 'EM_ANDAMENTO' | 'CONCLUIDO' | 'PAUSADO';
export type TipoServico = 'SANEAMENTO' | 'RODOVIA' | 'TELECOM';
export type TipoRegistroBarra = 'CANALIZACAO' | 'CAIXA' | 'LANCAMENTO_CABO' | 'VALA_ABERTA' | 'VISTORIA';
/** OBRA (padrão) ou VISTORIA (só registros fotográficos, sem valores; pode virar obra depois) */
export type CategoriaServico = 'OBRA' | 'VISTORIA';

export interface TabelaDiametroItem {
  id?: string;
  diametro: string;
  diametro_mm: number;
  metragem_prevista: number;
  valor_metro: number;
  /** 'EXATO' (padrão) = um diâmetro; 'FAIXA' = vale de diametro_min_mm até diametro_max_mm */
  tipo?: 'EXATO' | 'FAIXA';
  diametro_min_mm?: number;
  diametro_max_mm?: number;
}

export interface Servico {
  id: string;
  nome: string;
  descricao?: string;
  cliente: string;
  projeto?: string;
  obra?: string;
  centro_custo?: string;
  local: string;
  cidade?: string;
  uf?: string;
  gestor_id?: string | null;
  /** Gestor responsável (vistoria) */
  gestor_nome?: string;
  navegador_id?: string | null;
  navegador_nome?: string | null;
  navegadores?: Array<{ id: string; nome: string }>;
  /** Usuários do perfil Projetos com acesso (somente visualização) a esta obra */
  projetos?: Array<{ id: string; nome: string }>;
  /** Auxiliares alocados na obra (não acessam o app; só para o gestor acompanhar) */
  auxiliares?: Array<{ id: string; nome: string }>;
  operador_id?: string | null;
  operador_nome?: string | null;
  operadores?: Array<{ id: string; nome: string }>;
  status: StatusServico;
  tipo_servico?: TipoServico;
  /** OBRA (padrão, quando ausente) ou VISTORIA */
  categoria?: CategoriaServico;
  min_fotos_registro?: number;
  os_obrigatoria?: boolean;
  cenario_financeiro: CenarioFinanceiro;
  valor_metro: number;
  tabela_diametros?: TabelaDiametroItem[];
  fator_financeiro: number;
  diametro_furo_mm: number;
  valor_total_fechado: number;
  metragem_prevista_total: number;
  tipo_meta: TipoMeta;
  meta_metros: number;
  logo_cliente?: string;
  logo_escala?: number;
  // Projeção de custos
  custo_metro?: number;
  custo_equipe_diario?: number;
  custo_combustivel_diario?: number;
  custo_equipamento_diario?: number;
  custo_outros_diario?: number;
  criado_em?: string;
  metricas?: ResumoFinanceiroServico;
}

export interface Furo {
  id: string;
  servico_id: string;
  data_furo: string;
  navegador_id?: string;
  operador_id?: string;
  navegador_nome?: string;
  operador_nome?: string;
  tubo_aplicado?: string;
  diametro_furo?: string;
  comprimento_furo: number;
  tipo_perfuracao: string[];
  utilizacao_tubo: string[];
  hora_inicio_furo?: string;
  hora_fim_furo?: string;
  horimetro_inicio_furo?: string;
  horimetro_fim_furo?: string;
  hora_inicio_pux?: string;
  hora_fim_pux?: string;
  horimetro_inicio_pux?: string;
  horimetro_fim_pux?: string;
  status: 'EM_EXECUCAO' | 'FINALIZADO';
  observacoes?: string;
  assinatura_navegador?: string;
  assinatura_fiscal?: string;
  servico?: Servico;
  barras?: Barra[];
}

export interface Barra {
  id: string;
  furo_id: string;
  numero_barra: number;
  tipo_registro?: TipoRegistroBarra;
  metros?: number;
  metros_acumulados: number;
  diametro?: string;
  tipo_cabo?: string;
  numero_os?: string;
  tem_caixa?: boolean;
  tipo_caixa?: string;
  observacao?: string;
  angulo_pitch?: string;
  profundidade_cm?: number;
  distancia_pista_cm?: number;
  foto_url?: string;
  fotos?: string[];
  latitude?: number;
  longitude?: number;
  endereco?: string;
  horario_registro?: string;
  registrado_por?: string;
  registrado_por_nome?: string;
  mes_referencia?: string;
  data_referencia?: string;
  created_at?: string;
  data_registro?: string;
  atualizado_em?: string;
  atualizado_por_nome?: string;
  atualizado_por_id?: string;
  /** Foto ainda sendo enviada ao Storage em segundo plano (upload falhou no campo) */
  foto_pendente?: boolean;
}

export interface ResumoFinanceiroServico {
  servicoId: string;
  nome: string;
  cliente: string;
  cenarioFinanceiro: CenarioFinanceiro;
  metrosExecutados: number;
  metragemPrevistaTotal: number;
  percentualConcluido: number;
  retornoFinanceiroCalculado: number;
  /** Quantidade de registros fotográficos do serviço (usado na vistoria) */
  totalRegistros?: number;
  detalhesCalculo: {
    formula: string;
    parametros: Record<string, any>;
  };
  meta: {
    tipo: TipoMeta;
    valorMetaMetros: number;
    metrosPeriodoAtual: number;
    percentualMetaPeriodo: number;
    metaAtingida: boolean;
  };
}

export interface DashboardGestorMetrics {
  totalMetrosPerfurados: number;
  totalRetornoFinanceiro: number;
  totalServicosAtivos: number;
  totalFurosFinalizados: number;
  taxaAtingimentoMetas: number;
  servicos: ResumoFinanceiroServico[];
  evolucaoDiaria: Array<{ data: string; metros: number; retorno: number }>;
}

export interface TerceiroLancamento {
  id: string;
  data: string; // YYYY-MM-DD
  mes_referencia: string; // YYYY-MM
  terceiro_nome: string;
  descricao: string;
  categoria: string;
  tipo_transacao: string;
  valor: number;
  metros_executados?: number;
  obra_relacionada?: string;
  status: 'PAGO' | 'PENDENTE' | 'A_COMPENSAR';
  observacoes?: string;
  criado_em?: string;
}


export type TipoVeiculo = 'PERFURATRIZ' | 'CAMINHAO';
export type UnidadeMedidaVeiculo = 'HORAS' | 'KM';
export type StatusPreventiva = 'EM_DIA' | 'PROXIMO' | 'VENCIDO';

export interface DocumentoVeiculo {
  id: string;
  nome: string;
  tipo: string;
  url: string;
  validade?: string;
  criado_em: string;
}

export interface EspecificacoesVeiculo {
  oleo_motor?: string;
  oleo_hidraulico?: string;
  filtro_oleo?: string;
  filtro_ar?: string;
  filtro_combustivel?: string;
  filtro_hidraulico?: string;
  combustivel?: string;
  capacidade?: string;
  observacoes_tecnicas?: string;
}

export interface Veiculo {
  id: string;
  nome: string;
  codigo_interno?: string;
  tipo: TipoVeiculo;
  marca?: string;
  modelo?: string;
  ano?: number | null;
  placa?: string;
  numero_serie?: string;
  unidade_medida: UnidadeMedidaVeiculo;
  leitura_atual: number;
  servico_id?: string | null;
  servico_nome?: string | null;
  foto_principal_url?: string;
  fotos: string[];
  documentos: DocumentoVeiculo[];
  especificacoes: EspecificacoesVeiculo;
  observacoes?: string;
  ativo: boolean;
  criado_em?: string;
  atualizado_em?: string;
  preventivas?: VeiculoPreventiva[];
}

export interface ItemPlanoPreventiva {
  nome: string;
  categoria?: string;
  intervalo: number;
  alerta_antecedencia: number;
  descricao?: string;
}

export interface PlanoPreventiva {
  id: string;
  nome: string;
  tipo_veiculo: TipoVeiculo;
  descricao?: string;
  itens: ItemPlanoPreventiva[];
  ativo: boolean;
  criado_em?: string;
}

export interface VeiculoPreventiva {
  id: string;
  veiculo_id: string;
  nome: string;
  categoria?: string;
  descricao?: string;
  intervalo: number;
  alerta_antecedencia: number;
  ultima_leitura_realizada: number;
  data_ultima_realizacao?: string | null;
  proxima_leitura: number;
  ativo: boolean;
  criado_em?: string;
}

export interface ManutencaoHistorico {
  id: string;
  veiculo_id: string;
  preventiva_id?: string | null;
  servico_id?: string | null;
  titulo: string;
  leitura_realizada: number;
  data_realizacao: string;
  executado_por_nome?: string;
  registrado_por?: string;
  registrado_por_nome?: string;
  observacoes?: string;
  fotos: string[];
  criado_em?: string;
}

export interface VeiculoLeitura {
  id: string;
  veiculo_id: string;
  servico_id?: string | null;
  usuario_id?: string | null;
  usuario_nome?: string;
  data_referencia: string;
  leitura_anterior: number;
  leitura_informada: number;
  unidade_medida: UnidadeMedidaVeiculo;
  origem: 'PRIMEIRO_REGISTRO_DIA' | 'MANUAL' | 'PREVENTIVA';
  observacao?: string;
  criado_em?: string;
}
