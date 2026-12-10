import { isPerfilGestao, podeVerValores } from '../utils/perfis';
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Barra, Servico } from '../types';
import { parseBarraObservacao, ApiService, calcularValorMetroBarra } from '../services/api';
import { isRegistroVistoria } from '../utils/vistoria';
import { useModalBackButton } from '../hooks/useModalBackButton';
import { decToDMSForWatermark, reverseGeocode, formatFullAddress, AddressDetails } from '../utils/watermark';
import { 
  X, 
  ArrowLeft, 
  ZoomIn, 
  ZoomOut, 
  RotateCw, 
  Download, 
  Maximize2, 
  User, 
  Clock, 
  Navigation, 
  MapPin, 
  Camera, 
  Trash2,
  Minimize2,
  Building2,
  ChevronLeft,
  ChevronRight,
  Hash,
  Layers,
  Calendar,
  DollarSign,
  Save,
  Check,
  AlertTriangle,
  Loader2,
  AlertCircle,
  RefreshCw,
  Edit3,
  CheckCircle2,
  Ruler
} from 'lucide-react';
import { isHeicDataUrl, convertHeicBase64ToJpeg } from '../utils/imageConverter';
import { useAuth } from '../context/AuthContext';

const COMMON_DIAMETERS = ['100mm', '150mm', '200mm', '250mm', '300mm'];

interface RegistroDetalhesModalProps {
  isOpen: boolean;
  onClose: () => void;
  barra: Barra | null;
  servico?: Servico | null;
  isGestor?: boolean;
  onDelete?: (barraId: string) => Promise<void> | void;
  onBarraUpdated?: (updatedBarra: Barra) => void;
}

export const RegistroDetalhesModal: React.FC<RegistroDetalhesModalProps> = ({
  isOpen,
  onClose,
  barra,
  servico,
  isGestor = false,
  onDelete,
  onBarraUpdated
}) => {
  const { user, showToast } = useAuth();
  const isEffectiveGestor = isGestor || isPerfilGestao(user?.perfil);

  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [isPhotoFullscreen, setIsPhotoFullscreen] = useState(false);
  const [dynamicAddress, setDynamicAddress] = useState<string | null>(null);
  const [loadingAddress, setLoadingAddress] = useState<boolean>(false);
  const [mesRef, setMesRef] = useState<string>('');
  const [savingMesRef, setSavingMesRef] = useState(false);
  const [mesRefSaved, setMesRefSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Edição pelo técnico / gestor
  const [isEditing, setIsEditing] = useState(false);
  const [editDiametro, setEditDiametro] = useState<string>('');
  const [editCustomDiametro, setEditCustomDiametro] = useState<string>('');
  const [editMetros, setEditMetros] = useState<string>('');
  const [editNumeroOs, setEditNumeroOs] = useState<string>('');
  const [editObservacao, setEditObservacao] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState<boolean>(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSavedSuccess, setEditSavedSuccess] = useState<boolean>(false);

  // Trata botão nativo de voltar do celular (se tela cheia, fecha fullscreen; senão fecha modal)
  useModalBackButton(
    isOpen, 
    isPhotoFullscreen ? () => setIsPhotoFullscreen(false) : onClose, 
    'registroDetalhes'
  );

  const { observacao: cleanObservacao, meta: barraMeta } = parseBarraObservacao(barra?.observacao);
  const effectiveDiametro = barra?.diametro || barraMeta.diametro;
  const effectiveTipoCabo = barra?.tipo_cabo || barraMeta.tipo_cabo;
  const effectiveNumeroOs = barra?.numero_os || barraMeta.numero_os;
  const effectiveTipoRegistro = barra?.tipo_registro || barraMeta.tipo_registro || (barra?.tem_caixa ? 'CAIXA' : 'CANALIZACAO');
  const effectiveAtualizadoEm = barra?.atualizado_em || barraMeta.atualizado_em;
  const effectiveAtualizadoPorNome = barra?.atualizado_por_nome || barraMeta.atualizado_por_nome;

  // Regra de permissão de edição:
  // - Gestor/Admin: sem prazo limite
  // - Técnico autor: até 72 horas após o lançamento
  const isAuthor = Boolean(
    user?.id && (
      barra?.registrado_por === user.id ||
      barraMeta.registrado_por_id === user.id ||
      (!barra?.registrado_por && !barraMeta.registrado_por_id && (
        servico?.navegador_id === user.id ||
        servico?.operador_id === user.id
      ))
    )
  );
  const recordDateRaw = barra?.created_at || barra?.horario_registro || barra?.data_registro;
  const recordTime = recordDateRaw ? new Date(recordDateRaw).getTime() : 0;
  const hoursElapsed = recordTime > 0 ? (Date.now() - recordTime) / (1000 * 60 * 60) : 0;
  const isWithin72h = hoursElapsed <= 72;
  const canEdit = isEffectiveGestor || (isAuthor && isWithin72h);

  const allPhotos: string[] = (barra?.fotos && barra.fotos.length > 0)
    ? barra.fotos
    : (barraMeta.fotos && barraMeta.fotos.length > 0)
      ? barraMeta.fotos
      : (barra?.foto_url ? [barra.foto_url] : []);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [photoError, setPhotoError] = useState(false);
  const [convertedPhotoUrl, setConvertedPhotoUrl] = useState<string | null>(null);
  const [convertingPhoto, setConvertingPhoto] = useState(false);

  const currentPhoto = allPhotos[activePhotoIndex] || barra?.foto_url;

  useEffect(() => {
    setActivePhotoIndex(0);
    setZoom(1);
    setRotation(0);
    setMesRef(barra?.mes_referencia || barraMeta.mes_referencia || '');
    setMesRefSaved(false);
    setConfirmDelete(false);
    setDeleting(false);
    setPhotoError(false);
    setConvertedPhotoUrl(null);

    // Inicializa campos de edição
    setIsEditing(false);
    setEditError(null);
    setEditSavedSuccess(false);
    const initialDiam = barra?.diametro || barraMeta.diametro || '';
    if (COMMON_DIAMETERS.includes(initialDiam)) {
      setEditDiametro(initialDiam);
      setEditCustomDiametro('');
    } else if (initialDiam) {
      setEditDiametro('OUTRO');
      setEditCustomDiametro(initialDiam);
    } else {
      setEditDiametro('');
      setEditCustomDiametro('');
    }
    const initialMetros = barra?.metros !== undefined && barra.metros !== null
      ? String(barra.metros)
      : (effectiveTipoRegistro === 'CAIXA' ? '0' : '3');
    setEditMetros(initialMetros);
    setEditNumeroOs(barra?.numero_os || barraMeta.numero_os || '');
    setEditObservacao(cleanObservacao || '');
  }, [barra?.id, isOpen]);

  useEffect(() => {
    setPhotoError(false);
    setConvertedPhotoUrl(null);
    if (!currentPhoto) return;

    if (isHeicDataUrl(currentPhoto)) {
      setConvertingPhoto(true);
      convertHeicBase64ToJpeg(currentPhoto)
        .then(jpegUrl => setConvertedPhotoUrl(jpegUrl))
        .catch(err => {
          console.warn('[HEIC conversion failed in viewer]:', err);
          setPhotoError(true);
        })
        .finally(() => setConvertingPhoto(false));
    }
  }, [currentPhoto]);

  const handleConfirmDelete = async () => {
    if (!barra || !onDelete) return;
    try {
      setDeleting(true);
      await onDelete(barra.id);
      setConfirmDelete(false);
      onClose();
    } catch (err) {
      console.error('[Delete Record Error]:', err);
    } finally {
      setDeleting(false);
    }
  };

  // Dynamic reverse geocoding for existing records that don't have endereco pre-saved
  useEffect(() => {
    if (!isOpen || !barra) {
      setDynamicAddress(null);
      setLoadingAddress(false);
      return;
    }

    if (barra.endereco) {
      setDynamicAddress(barra.endereco);
      setLoadingAddress(false);
      return;
    }

    if (barra.latitude && barra.longitude) {
      setLoadingAddress(true);
      reverseGeocode(barra.latitude, barra.longitude)
        .then((addr: AddressDetails | null) => {
          if (addr) {
            setDynamicAddress(formatFullAddress(addr));
          } else {
            setDynamicAddress(null);
          }
        })
        .catch(() => {
          setDynamicAddress(null);
        })
        .finally(() => {
          setLoadingAddress(false);
        });
    } else {
      setDynamicAddress(null);
      setLoadingAddress(false);
    }
  }, [isOpen, barra]);

  if (!isOpen || !barra) return null;

  const displayPhoto = convertedPhotoUrl || currentPhoto;

  const handleZoomIn = () => setZoom(prev => Math.min(3, prev + 0.25));
  const handleZoomOut = () => setZoom(prev => Math.max(0.5, prev - 0.25));
  const handleResetZoom = () => {
    setZoom(1);
    setRotation(0);
  };
  const handleRotate = () => setRotation(prev => (prev + 90) % 360);

  const handlePrevPhoto = () => {
    if (allPhotos.length <= 1) return;
    setActivePhotoIndex(prev => (prev > 0 ? prev - 1 : allPhotos.length - 1));
    setZoom(1);
    setRotation(0);
  };

  const handleNextPhoto = () => {
    if (allPhotos.length <= 1) return;
    setActivePhotoIndex(prev => (prev < allPhotos.length - 1 ? prev + 1 : 0));
    setZoom(1);
    setRotation(0);
  };

  const handleDownload = () => {
    if (!displayPhoto) return;
    const a = document.createElement('a');
    a.href = displayPhoto;
    a.download = `TecnoDrill_Registro_${barra.numero_barra}_foto_${activePhotoIndex + 1}.jpg`;
    a.click();
  };

  const handleSaveMesReferencia = async () => {
    if (!barra) return;
    setSavingMesRef(true);
    try {
      const updated = await ApiService.updateBarra(barra.id, {
        mes_referencia: mesRef || undefined
      });
      setMesRefSaved(true);
      setTimeout(() => setMesRefSaved(false), 2500);
      if (onBarraUpdated) {
        onBarraUpdated(updated);
      }
    } catch (err) {
      console.error('Erro ao atualizar mês de referência:', err);
    } finally {
      setSavingMesRef(false);
    }
  };

  const handleStartEditing = () => {
    const currentDiam = barra?.diametro || barraMeta.diametro || '';
    if (COMMON_DIAMETERS.includes(currentDiam)) {
      setEditDiametro(currentDiam);
      setEditCustomDiametro('');
    } else if (currentDiam) {
      setEditDiametro('OUTRO');
      setEditCustomDiametro(currentDiam);
    } else {
      setEditDiametro('');
      setEditCustomDiametro('');
    }
    const currentMetros = barra?.metros !== undefined && barra.metros !== null
      ? String(barra.metros)
      : (isBox ? '0' : '3');
    setEditMetros(currentMetros);
    setEditNumeroOs(barra?.numero_os || barraMeta.numero_os || '');
    setEditObservacao(cleanObservacao || '');
    setEditError(null);
    setIsEditing(true);
  };

  const handleCancelEditing = () => {
    setIsEditing(false);
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!barra) return;
    const finalDiam = editDiametro === 'OUTRO' ? editCustomDiametro.trim() : editDiametro.trim();

    if (servico?.os_obrigatoria && !editNumeroOs.trim()) {
      setEditError('O número da OS é obrigatório para este serviço.');
      return;
    }

    const numMetros = parseFloat(String(editMetros).replace(',', '.'));
    if (isNaN(numMetros) || numMetros < 0) {
      setEditError('Por favor, informe uma metragem válida (número maior ou igual a zero).');
      return;
    }
    if (!isBox && numMetros <= 0) {
      setEditError('Para registros de canalização, a metragem deve ser maior que zero.');
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      const updated = await ApiService.updateBarra(barra.id, {
        metros: numMetros,
        diametro: finalDiam || undefined,
        numero_os: editNumeroOs.trim() || undefined,
        observacao: editObservacao.trim(),
        atualizado_em: new Date().toISOString(),
        atualizado_por_nome: user?.nome || (isEffectiveGestor ? 'Gestor' : 'Técnico'),
        atualizado_por_id: user?.id
      });

      setEditSavedSuccess(true);
      setTimeout(() => setEditSavedSuccess(false), 2000);
      setIsEditing(false);
      if (onBarraUpdated) {
        onBarraUpdated({ ...updated, metros: numMetros });
      }
      if (showToast) {
        showToast('Registro atualizado com sucesso!', 'success');
      }
    } catch (err: any) {
      console.error('[Update Record Error]:', err);
      setEditError(err.message || 'Erro ao atualizar dados do registro.');
    } finally {
      setSavingEdit(false);
    }
  };

  const isBox = effectiveTipoRegistro === 'CAIXA' || (Boolean(barra.tem_caixa) && !effectiveDiametro);
  const m = isBox ? 0 : (barra.metros !== undefined && barra.metros !== null ? Number(barra.metros) : 3);

  let valorBarra = 0;
  let custoBarra = 0;
  if (servico) {
    if (servico.cenario_financeiro === 'VALOR_METRO') {
      valorBarra = m * calcularValorMetroBarra(servico, effectiveDiametro);
    } else if (servico.cenario_financeiro === 'FATOR_DIAMETRO_METRO') {
      const diamDefault = Number(servico.diametro_furo_mm) || 150;
      const fator = Number(servico.fator_financeiro) || 0.8;
      const numDiam = parseFloat(String(effectiveDiametro || '').replace(/[^\d.]/g, '')) || diamDefault;
      valorBarra = m * fator * numDiam;
    } else if (servico.cenario_financeiro === 'VALOR_FECHADO') {
      const prev = Number(servico.metragem_prevista_total) || 1000;
      valorBarra = prev > 0 ? (m / prev) * (Number(servico.valor_total_fechado) || 0) : 0;
    }
    // Regra Oficial de Custo: Multiplicado sempre por 2 (50% Navegador / 50% Operador)
    const custoMetro = Number(servico.custo_metro) || 0;
    custoBarra = m * custoMetro * 2;
  }

  const dataFormatada = barra.created_at || barra.data_registro || barra.horario_registro
    ? new Date(barra.created_at || barra.data_registro || barra.horario_registro!).toLocaleString('pt-BR')
    : new Date().toLocaleString('pt-BR');

  const modalContent = (
    <div 
      style={{
        position: 'fixed',
        inset: 0,
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        backgroundColor: 'rgba(5, 12, 16, 0.94)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999999,
        padding: '12px',
        boxSizing: 'border-box'
      }}
    >
      <div 
        className="fade-in"
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: isPhotoFullscreen ? '98vw' : '480px',
          maxHeight: '94vh',
          backgroundColor: '#0D1C24',
          borderRadius: '16px',
          border: '1px solid var(--border-color)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        {/* Top Floating Control Bar */}
        <div 
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            backgroundColor: 'rgba(13, 28, 36, 0.95)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            zIndex: 10
          }}
        >
          <button
            onClick={onClose}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#FFFFFF',
              borderRadius: '8px',
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            <ArrowLeft size={16} />
            <span>Voltar</span>
          </button>

          {/* Photo Counter Pill if multiple photos */}
          {allPhotos.length > 1 && (
            <div 
              style={{
                backgroundColor: 'rgba(240, 90, 34, 0.2)',
                border: '1px solid var(--primary)',
                color: '#FFFFFF',
                borderRadius: '20px',
                padding: '4px 12px',
                fontSize: '11px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <span>Foto {activePhotoIndex + 1} de {allPhotos.length}</span>
            </div>
          )}

          <button
            onClick={onClose}
            style={{
              backgroundColor: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '4px'
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div 
          style={{
            flex: 1,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            position: 'relative'
          }}
        >
          {/* Main Photo View Area */}
          <div 
            style={{
              position: 'relative',
              width: '100%',
              minHeight: isPhotoFullscreen ? '65vh' : '320px',
              backgroundColor: '#000000',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden'
            }}
          >
            {displayPhoto && !photoError ? (
              <img 
                src={displayPhoto} 
                alt={`Registro ${barra.numero_barra}`}
                onError={() => setPhotoError(true)}
                style={{
                  maxWidth: '100%',
                  maxHeight: isPhotoFullscreen ? '75vh' : '380px',
                  objectFit: 'contain',
                  transform: `scale(${zoom}) rotate(${rotation}deg)`,
                  transition: 'transform 0.2s ease-out'
                }}
              />
            ) : convertingPhoto ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', color: 'var(--text-muted)', gap: '10px' }}>
                <RefreshCw size={30} className="spin" style={{ color: 'var(--primary)' }} />
                <span style={{ fontSize: '13px', fontWeight: 600 }}>Convertendo imagem...</span>
              </div>
            ) : photoError ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', color: 'var(--text-muted)', gap: '12px', padding: '24px', textAlign: 'center' }}>
                <AlertCircle size={38} style={{ color: '#F05A22' }} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>Erro ao carregar foto</span>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>A imagem pode estar temporariamente inacessível</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPhotoError(false);
                    if (currentPhoto && currentPhoto.startsWith('http')) {
                      const separator = currentPhoto.includes('?') ? '&' : '?';
                      setConvertedPhotoUrl(`${currentPhoto}${separator}t=${Date.now()}`);
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    backgroundColor: 'rgba(255, 255, 255, 0.08)',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <RefreshCw size={14} />
                  <span>Tentar novamente</span>
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', color: 'var(--text-muted)', gap: '8px' }}>
                <Camera size={36} opacity={0.4} />
                <span style={{ fontSize: '12px' }}>Nenhuma foto capturada</span>
              </div>
            )}

            {/* Carousel Navigation Arrows if Multiple Photos */}
            {allPhotos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handlePrevPhoto}
                  disabled={activePhotoIndex === 0}
                  style={{
                    position: 'absolute',
                    left: '8px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    backgroundColor: activePhotoIndex === 0 ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.7)',
                    color: activePhotoIndex === 0 ? 'rgba(255,255,255,0.3)' : '#FFFFFF',
                    border: '1px solid rgba(255,255,255,0.15)',
                    borderRadius: '50%',
                    width: '36px',
                    height: '36px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: activePhotoIndex === 0 ? 'default' : 'pointer',
                    zIndex: 5
                  }}
                >
                  <ChevronLeft size={20} />
                </button>
                <button
                  type="button"
                  onClick={handleNextPhoto}
                  disabled={activePhotoIndex === allPhotos.length - 1}
                  style={{
                    position: 'absolute',
                    right: '8px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    backgroundColor: activePhotoIndex === allPhotos.length - 1 ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.7)',
                    color: activePhotoIndex === allPhotos.length - 1 ? 'rgba(255,255,255,0.3)' : '#FFFFFF',
                    border: '1px solid rgba(255,255,255,0.15)',
                    borderRadius: '50%',
                    width: '36px',
                    height: '36px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: activePhotoIndex === allPhotos.length - 1 ? 'default' : 'pointer',
                    zIndex: 5
                  }}
                >
                  <ChevronRight size={20} />
                </button>
              </>
            )}

            {/* Thumbnail Carousel strip if multiple photos */}
            {allPhotos.length > 1 && (
              <div 
                style={{
                  position: 'absolute',
                  bottom: '10px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  display: 'flex',
                  gap: '6px',
                  padding: '4px 8px',
                  backgroundColor: 'rgba(0,0,0,0.75)',
                  borderRadius: '20px',
                  backdropFilter: 'blur(4px)',
                  zIndex: 6
                }}
              >
                {allPhotos.map((photo, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActivePhotoIndex(idx)}
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '4px',
                      overflow: 'hidden',
                      border: activePhotoIndex === idx ? '2px solid var(--primary)' : '1px solid rgba(255,255,255,0.2)',
                      padding: 0,
                      cursor: 'pointer',
                      backgroundColor: '#000'
                    }}
                  >
                    <img src={photo} alt={`Miniatura ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Photo Inspection Toolbar */}
          <div 
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '16px',
              padding: '8px 16px',
              backgroundColor: '#071319',
              borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
            }}
          >
            <button 
              onClick={handleZoomOut} 
              title="Reduzir Zoom" 
              style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <ZoomOut size={16} />
            </button>
            <button 
              onClick={handleResetZoom} 
              title="Resetar Zoom"
              style={{ background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 700, fontSize: '11px', cursor: 'pointer' }}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button 
              onClick={handleZoomIn} 
              title="Aumentar Zoom" 
              style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <ZoomIn size={16} />
            </button>
            <div style={{ width: '1px', height: '14px', backgroundColor: 'rgba(255, 255, 255, 0.15)' }} />
            <button 
              onClick={handleRotate} 
              title="Girar Imagem" 
              style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <RotateCw size={16} />
            </button>
            <button 
              onClick={handleDownload} 
              title="Baixar Foto Original" 
              style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <Download size={16} />
            </button>
            <button 
              onClick={() => setIsPhotoFullscreen(!isPhotoFullscreen)} 
              title={isPhotoFullscreen ? "Reduzir Foto" : "Expandir Foto"} 
              style={{ background: 'none', border: 'none', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              {isPhotoFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>

          {/* Technical Data Details Card */}
          <div 
            style={{
              padding: '18px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              backgroundColor: '#0D1C24'
            }}
          >
            {/* Header: Badges & Title */}
            <div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                <span 
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '4px',
                    fontSize: '10px',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    backgroundColor: isBox ? 'rgba(39, 174, 96, 0.18)' : 'rgba(240, 90, 34, 0.18)',
                    color: isBox ? 'var(--success)' : 'var(--primary)',
                  }}
                >
                  <Camera size={11} />
                  <span>
                    {isBox
                      ? 'INSTALAÇÃO DE CAIXA'
                      : effectiveTipoRegistro === 'LANCAMENTO_CABO'
                        ? `LANÇAMENTO DE CABO${effectiveTipoCabo ? ` (${effectiveTipoCabo})` : ''}`
                        : effectiveTipoRegistro === 'VALA_ABERTA'
                          ? 'VALA ABERTA'
                          : 'CANALIZAÇÃO'}
                  </span>
                </span>

                {effectiveTipoCabo && effectiveTipoRegistro === 'LANCAMENTO_CABO' && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '10px',
                      fontWeight: 800,
                      backgroundColor: 'rgba(52, 152, 219, 0.18)',
                      color: '#3498DB',
                      border: '1px solid rgba(52, 152, 219, 0.35)'
                    }}
                  >
                    Cabo: {effectiveTipoCabo}
                  </span>
                )}

                {effectiveDiametro && (
                  <span 
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '10px',
                      fontWeight: 800,
                      backgroundColor: 'rgba(255, 255, 255, 0.08)',
                      color: 'var(--text-main)',
                    }}
                  >
                    <Layers size={11} />
                    <span>Ø {effectiveDiametro}</span>
                  </span>
                )}

                {effectiveNumeroOs && (
                  <span 
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '10px',
                      fontWeight: 800,
                      backgroundColor: 'rgba(0, 188, 212, 0.15)',
                      color: '#00bcd4',
                    }}
                  >
                    <Hash size={11} />
                    <span>OS: {effectiveNumeroOs}</span>
                  </span>
                )}

                {effectiveAtualizadoEm && (
                  <span 
                    title={`Última alteração em ${new Date(effectiveAtualizadoEm).toLocaleString('pt-BR')}${effectiveAtualizadoPorNome ? ` por ${effectiveAtualizadoPorNome}` : ''}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      borderRadius: '4px',
                      fontSize: '10px',
                      fontWeight: 800,
                      backgroundColor: 'rgba(243, 156, 18, 0.18)',
                      color: '#F39C12',
                      border: '1px solid rgba(243, 156, 18, 0.35)'
                    }}
                  >
                    <Edit3 size={11} />
                    <span>EDITADO{effectiveAtualizadoPorNome ? ` (${effectiveAtualizadoPorNome.split(' ')[0]})` : ''}</span>
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                  REGISTRO {barra.numero_barra}
                </h3>
                <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--primary)', fontFamily: 'var(--font-mono)' }}>
                  {isRegistroVistoria(barra) ? 'Registro de Vistoria' : isBox ? 'Ponto de Caixa' : `+${barra.metros || 3}m (Acum: ${barra.metros_acumulados}m)`}
                </span>
              </div>

              {/* Botão para Iniciar Edição (Técnico autorizado em até 72h ou Gestor) */}
              {canEdit && !isEditing && (
                <div style={{ marginTop: '10px' }}>
                  <button
                    type="button"
                    onClick={handleStartEditing}
                    style={{
                      width: '100%',
                      backgroundColor: 'rgba(240, 90, 34, 0.12)',
                      border: '1px solid var(--primary)',
                      color: 'var(--primary)',
                      padding: '9px 14px',
                      borderRadius: '8px',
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
                    <Edit3 size={14} />
                    <span>Editar Registro (Diâmetro / OS / Obs)</span>
                  </button>
                </div>
              )}

              {!canEdit && isAuthor && !isWithin72h && !isEffectiveGestor && (
                <div style={{ marginTop: '8px', padding: '6px 10px', borderRadius: '6px', backgroundColor: 'rgba(255, 255, 255, 0.04)', border: '1px solid rgba(255, 255, 255, 0.08)', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
                  <Clock size={12} style={{ color: 'var(--primary)' }} />
                  <span>Prazo de 72h para edição pelo técnico expirado. Contate o gestor caso necessite ajustes.</span>
                </div>
              )}
            </div>

            {/* MODO DE EDIÇÃO ATIVO */}
            {isEditing && (
              <div 
                className="fade-in"
                style={{
                  backgroundColor: 'rgba(5, 15, 20, 0.88)',
                  border: '1.5px solid var(--primary)',
                  borderRadius: '10px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                  boxShadow: '0 4px 20px rgba(0, 0, 0, 0.5)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', paddingBottom: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Edit3 size={15} style={{ color: 'var(--primary)' }} />
                    <span style={{ fontSize: '12.5px', fontWeight: 800, color: '#FFFFFF', textTransform: 'uppercase' }}>
                      Ajustar Dados do Registro #{barra.numero_barra}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelEditing}
                    disabled={savingEdit}
                    style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px' }}
                    title="Cancelar Edição"
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* Diâmetro da Tubulação */}
                {!isBox && (
                  <div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: 'var(--primary)', textTransform: 'uppercase', marginBottom: '8px' }}>
                      <Layers size={13} />
                      <span>Diâmetro da Tubulação</span>
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                      {COMMON_DIAMETERS.map(d => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setEditDiametro(d);
                            setEditCustomDiametro('');
                          }}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '6px',
                            fontSize: '12px',
                            fontWeight: 700,
                            border: `1px solid ${editDiametro === d ? 'var(--primary)' : 'rgba(255, 255, 255, 0.15)'}`,
                            backgroundColor: editDiametro === d ? 'var(--primary)' : 'var(--bg-app)',
                            color: editDiametro === d ? '#FFFFFF' : 'var(--text-main)',
                            cursor: 'pointer'
                          }}
                        >
                          {d}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setEditDiametro('OUTRO')}
                        style={{
                          padding: '6px 12px',
                          borderRadius: '6px',
                          fontSize: '12px',
                          fontWeight: 700,
                          border: `1px solid ${editDiametro === 'OUTRO' ? 'var(--primary)' : 'rgba(255, 255, 255, 0.15)'}`,
                          backgroundColor: editDiametro === 'OUTRO' ? 'var(--primary)' : 'var(--bg-app)',
                          color: editDiametro === 'OUTRO' ? '#FFFFFF' : 'var(--text-main)',
                          cursor: 'pointer'
                        }}
                      >
                        Outro
                      </button>
                    </div>

                    {editDiametro === 'OUTRO' && (
                      <input
                        type="text"
                        value={editCustomDiametro}
                        onChange={(e) => setEditCustomDiametro(e.target.value)}
                        placeholder="Digite o diâmetro (ex: 75mm, 400mm)"
                        style={{
                          width: '100%',
                          fontSize: '12.5px',
                          backgroundColor: 'var(--bg-app)',
                          border: '1px solid var(--border-color)',
                          borderRadius: '6px',
                          padding: '8px 10px',
                          color: '#FFFFFF',
                          boxSizing: 'border-box'
                        }}
                      />
                    )}
                  </div>
                )}

                {/* Metragem do Registro */}
                <div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: '#F39C12', textTransform: 'uppercase', marginBottom: '6px' }}>
                    <Ruler size={13} />
                    <span>Metragem do Registro (Metros){!isBox ? ' *' : ''}</span>
                  </label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={isBox ? '0' : '0.1'}
                      value={editMetros}
                      onChange={(e) => setEditMetros(e.target.value)}
                      placeholder="ex: 3, 15, 437"
                      style={{
                        width: '100%',
                        fontSize: '13px',
                        fontWeight: 700,
                        backgroundColor: 'var(--bg-app)',
                        border: `1px solid ${!isBox && (!editMetros || Number(editMetros) <= 0) ? '#E74C3C' : 'var(--border-color)'}`,
                        borderRadius: '6px',
                        padding: '8px 50px 8px 10px',
                        color: '#FFFFFF',
                        boxSizing: 'border-box'
                      }}
                    />
                    <span style={{ position: 'absolute', right: '12px', fontSize: '12px', fontWeight: 800, color: 'var(--text-muted)', pointerEvents: 'none' }}>
                      metros
                    </span>
                  </div>
                  {!isBox && (!editMetros || Number(editMetros) <= 0) && (
                    <span style={{ display: 'block', fontSize: '10.5px', color: '#E74C3C', marginTop: '3px' }}>
                      A metragem deve ser maior que zero para canalização.
                    </span>
                  )}
                </div>

                {/* Número da OS */}
                <div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: '#00bcd4', textTransform: 'uppercase', marginBottom: '6px' }}>
                    <Hash size={13} />
                    <span>Ordem de Serviço (OS){servico?.os_obrigatoria ? ' *' : ''}</span>
                  </label>
                  <input
                    type="text"
                    value={editNumeroOs}
                    onChange={(e) => setEditNumeroOs(e.target.value)}
                    placeholder="ex: OS-2026-9821"
                    style={{
                      width: '100%',
                      fontSize: '12.5px',
                      backgroundColor: 'var(--bg-app)',
                      border: `1px solid ${servico?.os_obrigatoria && !editNumeroOs.trim() ? '#E74C3C' : 'var(--border-color)'}`,
                      borderRadius: '6px',
                      padding: '8px 10px',
                      color: '#FFFFFF',
                      boxSizing: 'border-box'
                    }}
                  />
                  {servico?.os_obrigatoria && !editNumeroOs.trim() && (
                    <span style={{ display: 'block', fontSize: '10.5px', color: '#E74C3C', marginTop: '3px' }}>
                      Nº da OS é obrigatório para este serviço.
                    </span>
                  )}
                </div>

                {/* Observação Técnica */}
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '6px' }}>
                    Observação Técnica
                  </label>
                  <textarea
                    value={editObservacao}
                    onChange={(e) => setEditObservacao(e.target.value)}
                    placeholder="Observações ou correções técnicas do registro..."
                    rows={2}
                    style={{
                      width: '100%',
                      fontSize: '12px',
                      backgroundColor: 'var(--bg-app)',
                      border: '1px solid var(--border-color)',
                      borderRadius: '6px',
                      padding: '8px 10px',
                      color: '#FFFFFF',
                      boxSizing: 'border-box',
                      resize: 'vertical'
                    }}
                  />
                </div>

                {editError && (
                  <div style={{ backgroundColor: 'rgba(231, 76, 60, 0.15)', border: '1px solid var(--danger)', borderRadius: '6px', padding: '8px 12px', color: '#FF7675', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <AlertCircle size={15} style={{ flexShrink: 0 }} />
                    <span>{editError}</span>
                  </div>
                )}

                {/* Botões de Ação */}
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '4px' }}>
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={handleCancelEditing}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '6px',
                      border: '1px solid var(--border-color)',
                      backgroundColor: 'transparent',
                      color: 'var(--text-muted)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: savingEdit ? 'not-allowed' : 'pointer'
                    }}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={savingEdit || (servico?.os_obrigatoria && !editNumeroOs.trim())}
                    onClick={handleSaveEdit}
                    style={{
                      padding: '8px 18px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: editSavedSuccess ? 'var(--success)' : 'var(--primary)',
                      color: '#FFFFFF',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      cursor: savingEdit ? 'wait' : 'pointer',
                      boxShadow: '0 2px 10px rgba(240, 90, 34, 0.3)'
                    }}
                  >
                    {savingEdit ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>Salvando...</span>
                      </>
                    ) : editSavedSuccess ? (
                      <>
                        <Check size={14} />
                        <span>Salvo com sucesso!</span>
                      </>
                    ) : (
                      <>
                        <Save size={14} />
                        <span>Salvar Alterações</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* List Details Stack */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '12.5px' }}>
              
              {/* Metragem do Registro */}
              {!isBox && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)' }}>
                  <Ruler size={16} style={{ color: '#F39C12', flexShrink: 0 }} />
                  <div>
                    <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase' }}>METRAGEM DO REGISTRO</span>
                    <span style={{ color: '#FFFFFF', fontWeight: 700 }}>
                      {barra.metros !== undefined && barra.metros !== null ? `${barra.metros}m` : '3m'}
                    </span>
                  </div>
                </div>
              )}

              {/* Diâmetro do Tubo */}
              {!isBox && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)' }}>
                  <Layers size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                  <div>
                    <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase' }}>DIÂMETRO DA TUBULAÇÃO</span>
                    <span style={{ color: effectiveDiametro ? '#FFFFFF' : '#F39C12', fontWeight: 700 }}>
                      {effectiveDiametro || 'Não informado'}
                    </span>
                  </div>
                </div>
              )}

              {/* Número da OS se houver */}
              {effectiveNumeroOs && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)' }}>
                  <Hash size={16} style={{ color: '#00bcd4', flexShrink: 0 }} />
                  <div>
                    <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase' }}>ORDEM DE SERVIÇO (OS)</span>
                    <span style={{ color: '#00bcd4', fontWeight: 700 }}>{effectiveNumeroOs}</span>
                  </div>
                </div>
              )}
              
              {/* Cadastrado Por */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)' }}>
                <User size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <div>
                  <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase' }}>CADASTRADO POR</span>
                  <span style={{ color: '#FFFFFF', fontWeight: 600 }}>
                    {barra.registrado_por_nome || barraMeta.registrado_por_nome || servico?.navegador_nome || servico?.operador_nome || 'Equipe TecnoDrill'}
                  </span>
                </div>
              </div>

              {/* Data e Hora */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)' }}>
                <Clock size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <div>
                  <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase' }}>DATA E HORA DO APONTAMENTO</span>
                  <span style={{ color: '#FFFFFF', fontWeight: 600 }}>{dataFormatada}</span>
                </div>
              </div>

              {/* Última Alteração (Auditoria) */}
              {effectiveAtualizadoEm && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '10px' }}>
                  <Edit3 size={16} style={{ color: '#F39C12', flexShrink: 0 }} />
                  <div>
                    <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase', color: '#F39C12' }}>ÚLTIMA ALTERAÇÃO</span>
                    <span style={{ color: '#FFFFFF', fontWeight: 600 }}>
                      {new Date(effectiveAtualizadoEm).toLocaleString('pt-BR')} {effectiveAtualizadoPorNome ? `por ${effectiveAtualizadoPorNome}` : ''}
                    </span>
                  </div>
                </div>
              )}

              {/* Mês de Referência (Competência Retroativa) */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', color: 'var(--text-muted)', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Calendar size={16} style={{ color: '#9B59B6', flexShrink: 0 }} />
                  <div>
                    <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase' }}>MÊS DE REFERÊNCIA (COMPETÊNCIA)</span>
                    <span style={{ color: '#FFFFFF', fontWeight: 600 }}>
                      {mesRef ? mesRef : (barra.created_at ? barra.created_at.slice(0, 7) : 'Não definido')}
                    </span>
                  </div>
                </div>

                {isEffectiveGestor && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="month"
                      value={mesRef}
                      onChange={(e) => setMesRef(e.target.value)}
                      style={{
                        fontSize: '11.5px',
                        backgroundColor: 'var(--bg-app)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '6px',
                        padding: '4px 8px',
                        color: '#FFFFFF'
                      }}
                    />
                    <button
                      type="button"
                      disabled={savingMesRef}
                      onClick={handleSaveMesReferencia}
                      title="Salvar alteração retroativa de mês"
                      style={{
                        padding: '5px 10px',
                        borderRadius: '6px',
                        backgroundColor: mesRefSaved ? 'var(--success)' : 'var(--primary)',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: savingMesRef ? 'wait' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      {mesRefSaved ? <Check size={12} /> : <Save size={12} />}
                      <span>{mesRefSaved ? 'Salvo!' : savingMesRef ? 'Salvando...' : 'Alterar'}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Informações Financeiras (Apenas quem vê valores - Confidencial) */}
              {isEffectiveGestor && podeVerValores(user?.perfil) && valorBarra > 0 && (
                <div style={{
                  backgroundColor: 'rgba(46, 204, 113, 0.08)',
                  border: '1px solid rgba(46, 204, 113, 0.25)',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  marginTop: '2px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Retorno Financeiro deste Registro
                    </span>
                    <span style={{ fontSize: '14px', fontWeight: 800, color: '#2ECC71', fontFamily: 'var(--font-mono)' }}>
                      R$ {valorBarra.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px dashed rgba(255,255,255,0.1)', paddingTop: '6px' }}>
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      Custo Operacional Equipe (2x)
                    </span>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#E74C3C', fontFamily: 'var(--font-mono)' }}>
                      R$ {custoBarra.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (50% Nav / 50% Op)
                    </span>
                  </div>
                </div>
              )}

              {/* Localização GPS (Coordenadas DMS) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)' }}>
                <Navigation size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <div>
                  <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase' }}>LOCALIZAÇÃO GPS</span>
                  <span style={{ color: '#FFFFFF', fontWeight: 600, fontFamily: 'var(--font-mono)', fontSize: '11.5px' }}>
                    {barra.latitude && barra.longitude 
                      ? `${decToDMSForWatermark(barra.latitude, true)} ${decToDMSForWatermark(barra.longitude, false)}`
                      : 'Não disponível'}
                  </span>
                </div>
              </div>

              {/* Endereço Completo do Ponto de Registro */}
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', color: 'var(--text-muted)', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '10px' }}>
                <MapPin size={16} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: '2px' }} />
                <div style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--primary)' }}>
                    ENDEREÇO COMPLETO
                  </span>
                  <span style={{ color: '#FFFFFF', fontWeight: 600, fontSize: '12px', lineHeight: '1.4', display: 'block' }}>
                    {dynamicAddress ? (
                      dynamicAddress
                    ) : loadingAddress ? (
                      <span style={{ color: 'var(--primary)', fontStyle: 'italic', fontSize: '11px' }}>
                        Identificando endereço do registro...
                      </span>
                    ) : (
                      'Endereço não disponível'
                    )}
                  </span>
                </div>
              </div>

              {/* Cidade / Localidade da Obra */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-muted)', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '10px' }}>
                <Building2 size={16} style={{ color: 'var(--primary)', flexShrink: 0 }} />
                <div>
                  <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, textTransform: 'uppercase' }}>CIDADE / LOCALIDADE DA OBRA</span>
                  <span style={{ color: '#FFFFFF', fontWeight: 600 }}>
                    {servico?.local || servico?.cidade || servico?.nome || 'Localidade da Obra'}
                  </span>
                </div>
              </div>

              {/* Observação Técnica se houver texto limpo digitado pelo usuário */}
              {cleanObservacao && cleanObservacao.trim().length > 0 && (
                <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '10px' }}>
                  <span style={{ display: 'block', fontSize: '9.5px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '2px' }}>
                    OBSERVAÇÃO TÉCNICA
                  </span>
                  <p style={{ color: '#FFFFFF', fontSize: '12px', fontStyle: 'italic', margin: 0, lineHeight: '1.4' }}>
                    {cleanObservacao}
                  </p>
                </div>
              )}

              {/* Botão / Confirmação de Exclusão de Registro para Gestores */}
              {isEffectiveGestor && onDelete && (
                <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '12px', marginTop: '4px' }}>
                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      style={{
                        width: '100%',
                        backgroundColor: 'rgba(231, 76, 60, 0.1)',
                        border: '1px solid var(--danger)',
                        color: 'var(--danger)',
                        padding: '12px',
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      <Trash2 size={16} />
                      <span>Excluir este Registro</span>
                    </button>
                  ) : (
                    <div
                      className="fade-in"
                      style={{
                        backgroundColor: 'rgba(231, 76, 60, 0.12)',
                        border: '1.5px solid var(--danger)',
                        borderRadius: '8px',
                        padding: '14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#FF7675' }}>
                        <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                        <strong style={{ fontSize: '13.5px' }}>
                          Excluir Registro #{barra.numero_barra}?
                        </strong>
                      </div>
                      <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                        Tem certeza? Esta ação removerá este apontamento fotográfico permanentemente e recalculará a metragem total da obra.
                      </p>
                      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '2px' }}>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => setConfirmDelete(false)}
                          style={{
                            padding: '8px 16px',
                            borderRadius: '6px',
                            border: '1px solid var(--border-color)',
                            backgroundColor: 'transparent',
                            color: 'var(--text-muted)',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: deleting ? 'not-allowed' : 'pointer'
                          }}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={handleConfirmDelete}
                          style={{
                            padding: '8px 18px',
                            borderRadius: '6px',
                            border: 'none',
                            backgroundColor: 'var(--danger)',
                            color: '#FFFFFF',
                            fontSize: '12.5px',
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            cursor: deleting ? 'wait' : 'pointer',
                            boxShadow: '0 3px 12px rgba(231, 76, 60, 0.45)'
                          }}
                        >
                          {deleting ? (
                            <>
                              <Loader2 size={15} className="animate-spin" />
                              <span>Excluindo...</span>
                            </>
                          ) : (
                            <>
                              <Trash2 size={15} />
                              <span>Sim, Excluir</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

            </div>
          </div>

        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
