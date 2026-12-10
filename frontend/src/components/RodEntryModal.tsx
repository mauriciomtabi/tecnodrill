import { ApiService } from '../services/api';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Barra, Servico, TipoRegistroBarra } from '../types';
import { useModalBackButton } from '../hooks/useModalBackButton';
import { InAppCamera } from './InAppCamera';
import { saveRodDraft, getRodDraft, clearRodDraft } from '../utils/draftStorage';
import { 
  applyTecnodrillWatermark, 
  reverseGeocode, 
  AddressDetails, 
  formatFullAddress
} from '../utils/watermark';
import { isHeicFile, convertHeicToJpeg } from '../utils/imageConverter';
import { checkIsDuplicatePhoto, deduplicatePhotoList } from '../utils/imageFingerprint';
import { 
  Camera, 
  Image as ImageIcon, 
  X, 
  ArrowLeft, 
  MapPin, 
  Check, 
  RefreshCw, 
  Plus, 
  Minus, 
  Loader2,
  CheckCircle2,
  Layers,
  Box,
  Wrench,
  Trash2,
  ArrowRight,
  Edit3,
  AlertCircle,
  AlertTriangle,
  Zap
} from 'lucide-react';
import { diametrosParaTecnico, encontrarItemTabela } from '../utils/diametroFaixas';
import { isServicoVistoria } from '../utils/vistoria';

interface RodEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  nextBarraNumber: number;
  servico?: Servico | null;
  onSubmit: (barraData: Partial<Barra>) => Promise<any>;
  loading?: boolean;
  source?: 'OBRA_DETALHES' | 'DIRECT';
}

const COMMON_DIAMETERS = ['100mm', '150mm', '200mm', '250mm', '300mm'];

export const RodEntryModal: React.FC<RodEntryModalProps> = ({
  isOpen,
  onClose,
  nextBarraNumber,
  servico = null,
  onSubmit,
  loading = false,
  source = 'DIRECT'
}: RodEntryModalProps) => {
  // Step 0: Escolha Tipo (Canalização vs Caixa)
  // Step 1: Captura de Fotos (mínimo obrigatório + adicionais)
  // Step 2: Dados Técnicos (Canalização: diâmetro, metros, caixa, OS se saneamento)
  // Step 3: Confirmação Geral
  // Step 4: Tela de Sucesso
  const [step, setStep] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [currentBarraNumber, setCurrentBarraNumber] = useState<number>(nextBarraNumber);
  const [tipoRegistro, setTipoRegistro] = useState<TipoRegistroBarra>('CANALIZACAO');
  const [tipoCabo, setTipoCabo] = useState<string>('');
  const [customTipoCabo, setCustomTipoCabo] = useState<string>('');

  // Fotos
  const [fotosList, setFotosList] = useState<string[]>([]);

  // Dados Técnicos
  const [diametro, setDiametro] = useState<string>(() => {
    const sugeridos = diametrosParaTecnico(servico?.tabela_diametros);
    if (sugeridos.length > 0) {
      return sugeridos[0];
    }
    if (servico?.diametro_furo_mm) return `${servico.diametro_furo_mm}mm`;
    return '150mm';
  });
  const [customDiametro, setCustomDiametro] = useState<string>('');
  const [numeroOs, setNumeroOs] = useState<string>('');
  const [metros, setMetros] = useState<number>(3);
  const [temCaixa, setTemCaixa] = useState<boolean>(false);
  const [observacao, setObservacao] = useState<string>('');
  const [mesReferencia, setMesReferencia] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  
  // GPS State
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [precisao, setPrecisao] = useState<number | null>(null);
  const [addressDetails, setAddressDetails] = useState<AddressDetails | null>(null);
  const [capturingGps, setCapturingGps] = useState<boolean>(false);
  const [processingWatermark, setProcessingWatermark] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const isProcessingPhotoRef = useRef<boolean>(false);
  const isSubmittingRef = useRef<boolean>(false);

  // In-App Live Camera State
  const [showInAppCamera, setShowInAppCamera] = useState<boolean>(false);
  const [draftRecovered, setDraftRecovered] = useState<boolean>(false);

  // Alerta de Foto Duplicada Rejeitada
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const duplicateWarningTimerRef = useRef<any>(null);

  const showDuplicateAlert = useCallback((msg: string) => {
    setDuplicateWarning(msg);
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try { navigator.vibrate([100, 60, 100]); } catch (_) {}
    }
    if (duplicateWarningTimerRef.current) clearTimeout(duplicateWarningTimerRef.current);
    duplicateWarningTimerRef.current = setTimeout(() => {
      setDuplicateWarning(null);
    }, 6500);
  }, []);

  // Ref para fotos brutas
  const rawPhotosListRef = useRef<string[]>([]);
  const [showAddressEditModal, setShowAddressEditModal] = useState<boolean>(false);
  const [editRua, setEditRua] = useState<string>('');
  const [editNumero, setEditNumero] = useState<string>('');
  const [editBairro, setEditBairro] = useState<string>('');
  const [editCidade, setEditCidade] = useState<string>('');
  const [editUf, setEditUf] = useState<string>('');

  // Saved result for Step 4 Success screen
  const [savedSuccessData, setSavedSuccessData] = useState<{
    numero_barra: number;
    tipo_registro: TipoRegistroBarra;
    metros: number;
    diametro?: string;
    tipo_cabo?: string;
    numero_os?: string;
    tem_caixa: boolean;
    endereco?: string;
    fotos: string[];
  } | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const locationPromiseRef = useRef<Promise<{ lat: number | null; lon: number | null; addr: AddressDetails | null }> | null>(null);

  // Trata botão nativo de voltar do celular de forma hierárquica e unificada
  const handleModalCloseOrBack = useCallback(() => {
    // Vistoria começa direto nas fotos (passo 1): voltar dali fecha o registro
    if (isServicoVistoria(servico) && step <= 1) {
      clearRodDraft();
      onClose();
      return;
    }
    if (step > 0 && step < 4) {
      setStep((prev) => (prev - 1) as any);
      return;
    }
    clearRodDraft();
    onClose();
  }, [step, onClose, servico]);

  useModalBackButton(isOpen, handleModalCloseOrBack, 'rodEntry');

  // Botão X: se o rascunho está vazio (sem fotos, OS ou observação), descarta para não reabrir sozinho
  const handleFecharX = useCallback(() => {
    if (fotosList.length === 0 && !numeroOs && !observacao) {
      clearRodDraft();
    }
    onClose();
  }, [fotosList.length, numeroOs, observacao, onClose]);

  const minFotos = servico?.min_fotos_registro ? Math.max(1, servico.min_fotos_registro) : 2;
  const isSaneamento = servico?.tipo_servico === 'SANEAMENTO';
  const isOsRequired = servico?.os_obrigatoria !== undefined ? servico.os_obrigatoria : isSaneamento;
  const isVistoria = isServicoVistoria(servico);
  // Gestor Operação não vê valores (R$/m nos botões de diâmetro); demais perfis seguem como antes
  const ocultarValores = (ApiService.getUsuarioAtual()?.perfil as string) === 'GESTOR_OPERACAO';

  // VISTORIA: sem escolha de tipo, sem metros/diâmetro. Vai direto para as fotos + observação.
  useEffect(() => {
    if (!isOpen || !isVistoria) return;
    if (tipoRegistro !== 'VISTORIA') setTipoRegistro('VISTORIA');
    if (step === 0 || step === 2 || step === 3) setStep(1);
  }, [isOpen, isVistoria, tipoRegistro, step]);

  const captureLocation = useCallback((): Promise<{ lat: number | null; lon: number | null; addr: AddressDetails | null }> => {
    if (!('geolocation' in navigator)) {
      return Promise.resolve({ lat: null, lon: null, addr: null });
    }

    setCapturingGps(true);

    const promise = new Promise<{ lat: number | null; lon: number | null; addr: AddressDetails | null }>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          const acc = Math.round(pos.coords.accuracy);

          setLatitude(lat);
          setLongitude(lon);
          setPrecisao(acc);

          const addr = await reverseGeocode(lat, lon);
          if (addr) {
            setAddressDetails(addr);
          }

          setCapturingGps(false);
          resolve({ lat, lon, addr });
        },
        () => {
          setCapturingGps(false);
          resolve({ lat: null, lon: null, addr: null });
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
    });

    locationPromiseRef.current = promise;
    return promise;
  }, []);

  // CARREGA RASCUNHO SALVO DO INDEXEDDB DE FORMA SEGURA AO ABRIR O MODAL
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;

    const restoreDraftOrInit = async () => {
      try {
        const draft = await getRodDraft(servico?.id);
        if (draft && isMounted && (draft.fotosList.length > 0 || draft.numeroOs || draft.observacao || draft.step > 0)) {
          let restoredFotosCount = 0;
          if (draft.fotosList && draft.fotosList.length > 0) {
            const cleanList = await deduplicatePhotoList(draft.fotosList);
            setFotosList(cleanList);
            rawPhotosListRef.current = cleanList;
            restoredFotosCount = cleanList.length;
            if (cleanList.length < draft.fotosList.length) {
              showDuplicateAlert('Fotos duplicadas foram removidas automaticamente do rascunho recuperado.');
            }
          }
          if (draft.tipoRegistro) setTipoRegistro(draft.tipoRegistro);
          if (draft.tipoCabo) setTipoCabo(draft.tipoCabo);
          if (draft.customTipoCabo) setCustomTipoCabo(draft.customTipoCabo);
          if (draft.diametro) setDiametro(draft.diametro);
          if (draft.customDiametro) setCustomDiametro(draft.customDiametro);
          if (draft.numeroOs) setNumeroOs(draft.numeroOs);
          if (draft.metros !== undefined) setMetros(draft.metros);
          if (draft.temCaixa !== undefined) setTemCaixa(draft.temCaixa);
          if (draft.observacao) setObservacao(draft.observacao);
          if (draft.mesReferencia) setMesReferencia(draft.mesReferencia);
          if (draft.latitude) setLatitude(draft.latitude);
          if (draft.longitude) setLongitude(draft.longitude);
          if (draft.precisao) setPrecisao(draft.precisao);
          if (draft.addressDetails) setAddressDetails(draft.addressDetails);
          if (draft.nextBarraNumber) setCurrentBarraNumber(draft.nextBarraNumber);
          if (draft.step !== undefined && draft.step < 4) {
            if (draft.step > 1 && restoredFotosCount < minFotos) {
              setStep(1);
            } else {
              setStep(draft.step);
            }
          }

          setDraftRecovered(true);
          return;
        }
      } catch (err) {
        console.warn('[Draft Restore Error]:', err);
      }

      // Se não há rascunho anterior pendente, inicializa apontamento limpo
      if (isMounted) {
        setStep(0);
        setCurrentBarraNumber(nextBarraNumber);
        setTipoRegistro('CANALIZACAO');
        setTipoCabo('');
        setCustomTipoCabo('');
        setFotosList([]);
        rawPhotosListRef.current = [];
        const sugeridosDiam = diametrosParaTecnico(servico?.tabela_diametros);
        const defaultDiam = sugeridosDiam.length > 0
          ? sugeridosDiam[0]
          : (servico?.diametro_furo_mm ? `${servico.diametro_furo_mm}mm` : '150mm');
        setDiametro(defaultDiam);
        setCustomDiametro('');
        setNumeroOs('');
        setMetros(3);
        setTemCaixa(false);
        setObservacao('');
        setAddressDetails(null);
        setStatusMessage('');
        setSubmitError(null);
        setSavedSuccessData(null);
        setShowAddressEditModal(false);
        setDraftRecovered(false);
        captureLocation();
      }
    };

    restoreDraftOrInit();

    return () => {
      isMounted = false;
    };
  }, [isOpen, servico?.id, nextBarraNumber, captureLocation]);

  // AUTO-SALVA RASCUNHO NO INDEXEDDB QUANDO DADOS OU FOTOS SÃO ALTERADOS
  useEffect(() => {
    if (!isOpen || step === 4) return;

    if (fotosList.length > 0 || observacao || numeroOs || step > 0) {
      saveRodDraft({
        isOpen: true,
        source,
        servicoId: servico?.id,
        furoId: (servico as any)?.furos?.[0]?.id,
        nextBarraNumber: currentBarraNumber,
        step,
        tipoRegistro,
        tipoCabo,
        customTipoCabo,
        diametro,
        customDiametro,
        numeroOs,
        metros,
        temCaixa,
        observacao,
        mesReferencia,
        latitude,
        longitude,
        precisao,
        addressDetails,
        fotosList
      });
    }
  }, [
    isOpen,
    source,
    servico?.id,
    currentBarraNumber,
    step,
    tipoRegistro,
    tipoCabo,
    customTipoCabo,
    diametro,
    customDiametro,
    numeroOs,
    metros,
    temCaixa,
    observacao,
    mesReferencia,
    latitude,
    longitude,
    precisao,
    addressDetails,
    fotosList
  ]);

  // LISTENER DE SUSPENSÃO / SEGUNDO PLANO (SALVA INSTANTANEAMENTE QUANDO OPERADOR SAI DO APP)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && isOpen && step < 4) {
        saveRodDraft({
          isOpen: true,
          source,
          servicoId: servico?.id,
          furoId: (servico as any)?.furos?.[0]?.id,
          nextBarraNumber: currentBarraNumber,
          step,
          tipoRegistro,
          tipoCabo,
          customTipoCabo,
          diametro,
          customDiametro,
          numeroOs,
          metros,
          temCaixa,
          observacao,
          mesReferencia,
          latitude,
          longitude,
          precisao,
          addressDetails,
          fotosList
        });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handleVisibilityChange);
    };
  }, [
    isOpen,
    source,
    servico?.id,
    currentBarraNumber,
    step,
    tipoRegistro,
    tipoCabo,
    customTipoCabo,
    diametro,
    customDiametro,
    numeroOs,
    metros,
    temCaixa,
    observacao,
    mesReferencia,
    latitude,
    longitude,
    precisao,
    addressDetails,
    fotosList
  ]);

  // Ação para descartar rascunho e recomeçar do zero caso o operador queira
  const handleDiscardDraft = async () => {
    await clearRodDraft();
    setDraftRecovered(false);
    setDuplicateWarning(null);
    if (duplicateWarningTimerRef.current) clearTimeout(duplicateWarningTimerRef.current);
    setFotosList([]);
    rawPhotosListRef.current = [];
    setNumeroOs('');
    setObservacao('');
    setMetros(3);
    setTemCaixa(false);
    setStep(0);
    captureLocation();
  };

  if (!isOpen) return null;

  const handleOpenAddressEdit = () => {
    setEditRua(addressDetails?.road || '');
    setEditNumero(addressDetails?.houseNumber || '');
    setEditBairro(addressDetails?.neighbourhood || '');
    setEditCidade(addressDetails?.city || servico?.cidade || 'Novo Hamburgo');
    setEditUf(addressDetails?.state || servico?.uf || 'RS');
    setShowAddressEditModal(true);
  };

  const handleSaveEditedAddress = async () => {
    const updated: AddressDetails = {
      road: editRua.trim(),
      houseNumber: editNumero.trim(),
      neighbourhood: editBairro.trim(),
      city: editCidade.trim() || 'Novo Hamburgo',
      state: editUf.trim().toUpperCase() || 'RS'
    };
    updated.formattedAddress = formatFullAddress(updated);
    setAddressDetails(updated);
    setShowAddressEditModal(false);

    if (rawPhotosListRef.current.length > 0) {
      setProcessingWatermark(true);
      setStatusMessage('Atualizando carimbo das fotos com o novo endereço...');
      try {
        const rewatermarked = await Promise.all(
          rawPhotosListRef.current.map(raw => applyTecnodrillWatermark(
            raw,
            latitude,
            longitude,
            updated,
            new Date(),
            servico?.logo_cliente || null,
            servico?.logo_escala || 1.0
          ))
        );
        setFotosList(rewatermarked);
      } catch (err) {
        console.error('[Watermark Update Error]:', err);
      } finally {
        setProcessingWatermark(false);
        setStatusMessage('');
      }
    }
  };



  const ensureLocationAndAddress = async (): Promise<{ lat: number | null; lon: number | null; addr: AddressDetails | null }> => {
    let curLat = latitude;
    let curLon = longitude;
    let curAddr = addressDetails;

    if (curLat === null || curLon === null) {
      setStatusMessage('Obtendo coordenadas GPS...');
      if (locationPromiseRef.current) {
        const locResult = await Promise.race([
          locationPromiseRef.current,
          new Promise<{ lat: null; lon: null; addr: null }>((resolve) => setTimeout(() => resolve({ lat: null, lon: null, addr: null }), 2500))
        ]);
        if (locResult.lat !== null) curLat = locResult.lat;
        if (locResult.lon !== null) curLon = locResult.lon;
        if (locResult.addr !== null) curAddr = locResult.addr;
      } else {
        const locResult = await Promise.race([
          captureLocation(),
          new Promise<{ lat: null; lon: null; addr: null }>((resolve) => setTimeout(() => resolve({ lat: null, lon: null, addr: null }), 2500))
        ]);
        if (locResult.lat !== null) curLat = locResult.lat;
        if (locResult.lon !== null) curLon = locResult.lon;
        if (locResult.addr !== null) curAddr = locResult.addr;
      }
    }

    if (curLat !== null && curLon !== null && !curAddr) {
      curAddr = await Promise.race([
        reverseGeocode(curLat, curLon),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000))
      ]);
      if (curAddr) {
        setAddressDetails(curAddr);
      }
    }

    return { lat: curLat, lon: curLon, addr: curAddr };
  };

  const processAndAddPhoto = async (
    rawBase64: string,
    locationInfo?: { lat: number | null; lon: number | null; addr: AddressDetails | null },
    statusPrefix: string = ''
  ): Promise<boolean> => {
    // 1. Verificação profunda de foto duplicada contra todas as fotos já capturadas no registro
    const existingPool = [...rawPhotosListRef.current, ...fotosList];
    const dupCheck = await checkIsDuplicatePhoto(rawBase64, existingPool, 0.82);
    if (dupCheck.isDuplicate) {
      console.warn(`[processAndAddPhoto] Foto duplicada rejeitada (similaridade ${(dupCheck.similarity * 100).toFixed(1)}%).`);
      showDuplicateAlert('Esta foto (ou ângulo idêntico) já foi adicionada neste registro. Capture um novo ângulo da obra.');
      return false;
    }

    let curLat = locationInfo ? locationInfo.lat : latitude;
    let curLon = locationInfo ? locationInfo.lon : longitude;
    let curAddr = locationInfo ? locationInfo.addr : addressDetails;

    if (curLat === null || curLon === null) {
      const resolved = await ensureLocationAndAddress();
      curLat = resolved.lat;
      curLon = resolved.lon;
      curAddr = resolved.addr;
    }

    setStatusMessage(`${statusPrefix}Estampando carimbo oficial...`);
    try {
      const watermarked = await applyTecnodrillWatermark(
        rawBase64,
        curLat,
        curLon,
        curAddr,
        new Date(),
        servico?.logo_cliente || null,
        servico?.logo_escala || 1.0
      );

      setFotosList((prev) => {
        if (prev.includes(watermarked)) return prev;
        return [...prev, watermarked];
      });
      rawPhotosListRef.current.push(rawBase64);
      return true;
    } catch (err) {
      console.error('[Watermark Error]:', err);
      setFotosList((prev) => {
        if (prev.includes(rawBase64)) return prev;
        return [...prev, rawBase64];
      });
      rawPhotosListRef.current.push(rawBase64);
      return true;
    }
  };



  const compressImageFile = async (file: File, maxDim: number = 1280): Promise<string> => {
    if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
      try {
        let bitmap: ImageBitmap;
        try {
          bitmap = await (createImageBitmap as any)(file, {
            resizeWidth: maxDim,
            resizeQuality: 'medium'
          });
        } catch {
          bitmap = await createImageBitmap(file);
        }

        let { width, height } = bitmap;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0, width, height);
          bitmap.close();
          const res = canvas.toDataURL('image/jpeg', 0.75);
          canvas.width = 1;
          canvas.height = 1;
          return res;
        }
        bitmap.close();
      } catch (err) {
        console.warn('[compressImageFile] fallback to object URL:', err);
      }
    }

    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const out = canvas.toDataURL('image/jpeg', 0.75);
          canvas.width = 1;
          canvas.height = 1;
          resolve(out);
        } else {
          const reader = new FileReader();
          reader.onload = (e) => resolve(e.target?.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Erro ao carregar imagem'));
      };
      img.src = objectUrl;
    });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = e.target.files ? Array.from(e.target.files) : [];
    if (rawFiles.length === 0) return;

    // Reset input so same photos can be reselected if needed
    e.target.value = '';

    // 1. Filtra arquivos duplicados dentro do próprio lote selecionado (mesmo nome, tamanho e data)
    const seenFileKeys = new Set<string>();
    const files = rawFiles.filter(f => {
      const key = `${f.name}_${f.size}_${f.lastModified}`;
      if (seenFileKeys.has(key)) return false;
      seenFileKeys.add(key);
      return true;
    });

    if (files.length < rawFiles.length) {
      showDuplicateAlert('Arquivos idênticos selecionados na galeria foram descartados.');
    }

    setProcessingWatermark(true);

    try {
      const total = files.length;
      // Garante que GPS e endereço sejam resolvidos uma única vez antes do loop do lote
      const locInfo = await ensureLocationAndAddress();

      let addedCount = 0;
      let dupCount = 0;

      for (let i = 0; i < total; i++) {
        let file = files[i];
        const countPrefix = total > 1 ? `Foto ${i + 1} de ${total}: ` : '';

        if (isHeicFile(file)) {
          try {
            setStatusMessage(`${countPrefix}Convertendo formato de imagem (HEIC para JPG)...`);
            const convertedBlob = await convertHeicToJpeg(file);
            file = new File([convertedBlob], file.name.replace(/\.heic$/i, '.jpg'), { type: 'image/jpeg' });
          } catch (heicErr) {
            console.warn('[HEIC convert error, fallback to standard compression]:', heicErr);
          }
        }

        setStatusMessage(`${countPrefix}Otimizando imagem na memória...`);

        let compressedBase64: string | null = null;
        try {
          compressedBase64 = await compressImageFile(file, 1280);
        } catch (err) {
          console.error('[Photo Compress Error]:', err);
          if (!isHeicFile(file)) {
            compressedBase64 = await new Promise<string | null>((resolve) => {
              const reader = new FileReader();
              reader.onload = (ev) => {
                const res = (ev.target?.result as string) || null;
                resolve(res && !res.startsWith('data:image/heic') ? res : null);
              };
              reader.onerror = () => resolve(null);
              reader.readAsDataURL(file);
            });
          }
        }

        if (compressedBase64) {
          const added = await processAndAddPhoto(compressedBase64, locInfo, countPrefix);
          if (added) {
            addedCount++;
          } else {
            dupCount++;
          }
        }
      }

      if (dupCount > 0 && addedCount > 0) {
        showDuplicateAlert(`${dupCount} foto(s) idêntica(s) já existiam no registro e foram ignoradas.`);
      }
    } catch (batchErr) {
      console.error('[Batch Photo Upload Error]:', batchErr);
    } finally {
      setProcessingWatermark(false);
      setStatusMessage('');
    }
  };

  const handleRemovePhoto = (index: number) => {
    setFotosList(prev => prev.filter((_, i) => i !== index));
    rawPhotosListRef.current = rawPhotosListRef.current.filter((_, i) => i !== index);
  };

  const getEffectiveDiametro = () => {
    if (diametro === 'OUTRO') return customDiametro.trim() || 'Customizado';
    return diametro;
  };

  const getEffectiveTipoCabo = () => {
    if (tipoCabo === 'OUTRO') return customTipoCabo.trim();
    return tipoCabo;
  };

  const getTipoRegistroLabel = (tipo: TipoRegistroBarra) => {
    switch (tipo) {
      case 'CAIXA': return 'Instalação de Caixa';
      case 'LANCAMENTO_CABO': return 'Lançamento de Cabo';
      case 'VALA_ABERTA': return 'Vala Aberta';
      case 'VISTORIA': return 'Registro de Vistoria';
      default: return 'Canalização';
    }
  };

  const handleSaveCaixaDireto = async () => {
    if (submitting || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    if (fotosList.length < minFotos) {
      setSubmitError(`São necessárias no mínimo ${minFotos} foto(s) para salvar a caixa. Faltam ${minFotos - fotosList.length} foto(s).`);
      isSubmittingRef.current = false;
      return;
    }
    if (isOsRequired && !numeroOs.trim()) {
      isSubmittingRef.current = false;
      return;
    }

    const formattedAddress = addressDetails ? formatFullAddress(addressDetails) : undefined;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const payload: Partial<Barra> = {
        numero_barra: currentBarraNumber,
        tipo_registro: 'CAIXA',
        metros: 0,
        tem_caixa: true,
        tipo_caixa: 'Caixa de Passagem',
        numero_os: numeroOs.trim() || undefined,
        observacao: observacao.trim() || undefined,
        foto_url: fotosList[0] || undefined,
        fotos: fotosList,
        latitude: latitude || undefined,
        longitude: longitude || undefined,
        endereco: formattedAddress,
        mes_referencia: mesReferencia
      };

      await onSubmit(payload);

      // Limpa rascunho salvo do IndexedDB após envio confirmado
      await clearRodDraft();
      setDraftRecovered(false);

      setSavedSuccessData({
        numero_barra: currentBarraNumber,
        tipo_registro: 'CAIXA',
        metros: 0,
        numero_os: numeroOs.trim() || undefined,
        tem_caixa: true,
        endereco: formattedAddress,
        fotos: fotosList
      });

      setStep(4);
    } catch (err: any) {
      console.error('Erro ao enviar instalação de caixa:', err);
      setSubmitError(err?.message || 'Erro ao transmitir registro para o servidor. Tente novamente.');
    } finally {
      setSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const handleSaveVistoria = async () => {
    if (submitting || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    if (fotosList.length < minFotos) {
      setSubmitError(`São necessárias no mínimo ${minFotos} foto(s) para salvar o registro. Faltam ${minFotos - fotosList.length} foto(s).`);
      isSubmittingRef.current = false;
      return;
    }

    const formattedAddress = addressDetails ? formatFullAddress(addressDetails) : undefined;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const payload: Partial<Barra> = {
        numero_barra: currentBarraNumber,
        tipo_registro: 'VISTORIA',
        metros: 0,
        tem_caixa: false,
        observacao: observacao.trim() || undefined,
        foto_url: fotosList[0] || undefined,
        fotos: fotosList,
        latitude: latitude || undefined,
        longitude: longitude || undefined,
        endereco: formattedAddress,
        mes_referencia: mesReferencia
      };

      await onSubmit(payload);

      await clearRodDraft();
      setDraftRecovered(false);

      setSavedSuccessData({
        numero_barra: currentBarraNumber,
        tipo_registro: 'VISTORIA',
        metros: 0,
        tem_caixa: false,
        endereco: formattedAddress,
        fotos: fotosList
      });

      setStep(4);
    } catch (err: any) {
      console.error('Erro ao enviar registro de vistoria:', err);
      setSubmitError(err?.message || 'Erro ao transmitir registro para o servidor. Tente novamente.');
    } finally {
      setSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const handleFinalSubmit = async () => {
    if (submitting || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    if (fotosList.length < minFotos) {
      setSubmitError(`São necessárias no mínimo ${minFotos} foto(s) para confirmar o registro. Faltam ${minFotos - fotosList.length} foto(s).`);
      setStep(1);
      isSubmittingRef.current = false;
      return;
    }
    if (isOsRequired && !numeroOs.trim()) {
      isSubmittingRef.current = false;
      return;
    }
    const formattedAddress = addressDetails ? formatFullAddress(addressDetails) : undefined;
    const isLancamentoCabo = tipoRegistro === 'LANCAMENTO_CABO';
    const finalDiametro = isLancamentoCabo ? undefined : getEffectiveDiametro();
    const finalTipoCabo = isLancamentoCabo ? getEffectiveTipoCabo() : undefined;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const payload: Partial<Barra> = {
        numero_barra: currentBarraNumber,
        tipo_registro: tipoRegistro,
        metros: Number(metros) || 3,
        diametro: finalDiametro,
        tipo_cabo: finalTipoCabo,
        numero_os: numeroOs.trim() || undefined,
        tem_caixa: temCaixa,
        tipo_caixa: temCaixa ? 'Caixa de Passagem' : undefined,
        observacao: observacao.trim() || undefined,
        foto_url: fotosList[0] || undefined,
        fotos: fotosList,
        latitude: latitude || undefined,
        longitude: longitude || undefined,
        endereco: formattedAddress,
        mes_referencia: mesReferencia
      };

      await onSubmit(payload);

      // Limpa rascunho salvo do IndexedDB após envio confirmado
      await clearRodDraft();
      setDraftRecovered(false);

      setSavedSuccessData({
        numero_barra: currentBarraNumber,
        tipo_registro: tipoRegistro,
        metros: Number(metros) || 3,
        diametro: finalDiametro,
        tipo_cabo: finalTipoCabo,
        numero_os: numeroOs.trim() || undefined,
        tem_caixa: temCaixa,
        endereco: formattedAddress,
        fotos: fotosList
      });

      setStep(4);
    } catch (err: any) {
      console.error('Erro ao enviar apontamento:', err);
      setSubmitError(err?.message || 'Erro ao transmitir registro para o servidor. Tente novamente.');
    } finally {
      setSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const handleStartNextRod = async () => {
    await clearRodDraft();
    setDraftRecovered(false);
    const nextNum = currentBarraNumber + 1;
    setCurrentBarraNumber(nextNum);
    setTipoRegistro('CANALIZACAO');
    setTipoCabo('');
    setCustomTipoCabo('');
    setFotosList([]);
    rawPhotosListRef.current = [];
    setSubmitError(null);
    setMetros(3);
    setTemCaixa(false);
    setObservacao('');
    setSavedSuccessData(null);
    setStep(0);
    captureLocation();
  };

  return createPortal(
    <div 
      style={{
        position: 'fixed',
        inset: 0,
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        backgroundColor: 'rgba(5, 12, 16, 0.92)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 999999,
        padding: '16px',
        boxSizing: 'border-box'
      }}
    >
      {/* CÂMERA AO VIVO INTEGRADA NO APP - SEM SOBRECARGA DE MEMÓRIA OU REINÍCIO */}
      <InAppCamera
        isOpen={showInAppCamera}
        onClose={() => setShowInAppCamera(false)}
        onCapture={async (base64Photo) => {
          if (isProcessingPhotoRef.current) return;
          isProcessingPhotoRef.current = true;
          setShowInAppCamera(false);
          setProcessingWatermark(true);
          try {
            const locInfo = await ensureLocationAndAddress();
            await processAndAddPhoto(base64Photo, locInfo);
          } catch (err) {
            console.error('[InAppCamera Capture Error]:', err);
          } finally {
            setProcessingWatermark(false);
            isProcessingPhotoRef.current = false;
          }
        }}
        onSelectFromGallery={() => {
          setShowInAppCamera(false);
          galleryInputRef.current?.click();
        }}
        onFallbackToNativeCamera={() => {
          setShowInAppCamera(false);
          setTimeout(() => {
            cameraInputRef.current?.click();
          }, 100);
        }}
      />

      {/* Input de Fallback da Câmera Nativa do Celular (100% à prova de falhas) */}
      <input
        type="file"
        ref={cameraInputRef}
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={handlePhotoUpload}
      />

      {/* Input para Galeria de Fotos (seleção única ou múltipla) */}
      <input
        type="file"
        ref={galleryInputRef}
        accept="image/jpeg,image/png,image/webp,image/*"
        multiple
        style={{ display: 'none' }}
        onChange={handlePhotoUpload}
      />

      {/* Main Container */}
      <div
        className="fade-in"
        style={{
          width: '100%',
          maxWidth: '460px',
          backgroundColor: '#0D1C24',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--border-color)',
          boxShadow: '0 25px 60px rgba(0,0,0,0.7)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '92vh',
          boxSizing: 'border-box'
        }}
      >
        {/* =========================================================================
            PASSO 0: ESCOLHA DO TIPO (CANALIZAÇÃO VS INSTALAÇÃO DE CAIXA)
           ========================================================================= */}
        {step === 0 && (
          <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--primary)', textTransform: 'uppercase' }}>
                  Registro #{currentBarraNumber}
                </span>
                <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: '2px 0 0 0' }}>
                  Selecione o Tipo de Atividade
                </h2>
              </div>
              <button
                onClick={handleFecharX}
                style={{ color: 'var(--danger)', padding: '6px', background: 'none', border: 'none', cursor: 'pointer' }}
                title="Fechar"
              >
                <X size={20} />
              </button>
            </div>

            <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: 0 }}>
              Escolha a estrutura que está sendo executada no campo antes de tirar as fotos:
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Opção 1: Canalização */}
              <div
                onClick={() => {
                  setTipoRegistro('CANALIZACAO');
                  setStep(1);
                }}
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '18px 16px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  transition: 'all 0.2s ease'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'var(--primary)';
                  e.currentTarget.style.backgroundColor = 'rgba(240, 90, 34, 0.08)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--border-color)';
                  e.currentTarget.style.backgroundColor = 'var(--bg-card)';
                }}
              >
                <div style={{ padding: '12px', borderRadius: '10px', backgroundColor: 'rgba(240, 90, 34, 0.15)', color: 'var(--primary)' }}>
                  <Wrench size={26} />
                </div>
                <div style={{ flex: 1 }}>
                  <strong style={{ fontSize: '15px', color: '#FFFFFF', display: 'block' }}>
                    Canalização
                  </strong>
                </div>
                <ArrowRight size={18} style={{ color: 'var(--primary-light)' }} />
              </div>

              {/* Opção 2: Vala Aberta */}
              <div
                onClick={() => {
                  setTipoRegistro('VALA_ABERTA');
                  setTemCaixa(false);
                  setStep(1);
                }}
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '18px 16px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  transition: 'all 0.2s ease'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = '#F39C12';
                  e.currentTarget.style.backgroundColor = 'rgba(243, 156, 18, 0.08)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--border-color)';
                  e.currentTarget.style.backgroundColor = 'var(--bg-card)';
                }}
              >
                <div style={{ padding: '12px', borderRadius: '10px', backgroundColor: 'rgba(243, 156, 18, 0.15)', color: '#F39C12' }}>
                  <Layers size={26} />
                </div>
                <div style={{ flex: 1 }}>
                  <strong style={{ fontSize: '15px', color: '#FFFFFF', display: 'block' }}>
                    Vala Aberta
                  </strong>
                </div>
                <ArrowRight size={18} style={{ color: '#F39C12' }} />
              </div>

              {/* Opção 3: Lançamento de Cabo */}
              <div
                style={{
                  backgroundColor: tipoRegistro === 'LANCAMENTO_CABO' ? 'rgba(52, 152, 219, 0.08)' : 'var(--bg-card)',
                  border: `1.5px solid ${tipoRegistro === 'LANCAMENTO_CABO' ? '#3498DB' : 'var(--border-color)'}`,
                  borderRadius: 'var(--radius-md)',
                  padding: '18px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  transition: 'all 0.2s ease'
                }}
              >
                <div
                  onClick={() => {
                    setTipoRegistro('LANCAMENTO_CABO');
                    setTemCaixa(false);
                  }}
                  style={{
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px'
                  }}
                >
                  <div style={{ padding: '12px', borderRadius: '10px', backgroundColor: 'rgba(52, 152, 219, 0.15)', color: '#3498DB' }}>
                    <Zap size={26} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <strong style={{ fontSize: '15px', color: '#FFFFFF', display: 'block' }}>
                      Lançamento de Cabo
                    </strong>
                  </div>
                  <ArrowRight size={18} style={{ color: '#3498DB' }} />
                </div>

                {tipoRegistro === 'LANCAMENTO_CABO' && (
                  <div style={{ borderTop: '1px solid rgba(52, 152, 219, 0.25)', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 800, color: '#3498DB', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                      Selecione o Tipo de Cabo *
                    </span>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                      {['72', '36', '12'].map((caboOp) => {
                        const selected = tipoCabo === caboOp;
                        return (
                          <button
                            key={caboOp}
                            type="button"
                            onClick={() => {
                              setTipoCabo(caboOp);
                              setCustomTipoCabo('');
                              setStep(1);
                            }}
                            style={{
                              padding: '10px 8px',
                              borderRadius: '8px',
                              fontSize: '14px',
                              fontWeight: 800,
                              border: `1.5px solid ${selected ? '#3498DB' : 'var(--border-color)'}`,
                              backgroundColor: selected ? '#3498DB' : 'var(--bg-app)',
                              color: '#FFFFFF',
                              cursor: 'pointer'
                            }}
                          >
                            {caboOp}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setTipoCabo('OUTRO')}
                        style={{
                          padding: '10px 8px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: 800,
                          border: `1.5px solid ${tipoCabo === 'OUTRO' ? '#3498DB' : 'var(--border-color)'}`,
                          backgroundColor: tipoCabo === 'OUTRO' ? '#3498DB' : 'var(--bg-app)',
                          color: '#FFFFFF',
                          cursor: 'pointer'
                        }}
                      >
                        Outro
                      </button>
                    </div>

                    {tipoCabo === 'OUTRO' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <input
                          type="text"
                          value={customTipoCabo}
                          onChange={(e) => setCustomTipoCabo(e.target.value)}
                          placeholder="Informe o tipo de cabo (ex: 144, 24, 48...)"
                          autoFocus
                          style={{
                            fontSize: '13px',
                            backgroundColor: 'var(--bg-app)',
                            border: '1px solid #3498DB',
                            borderRadius: '6px',
                            padding: '10px',
                            width: '100%',
                            color: '#FFFFFF',
                            boxSizing: 'border-box'
                          }}
                        />
                        <button
                          type="button"
                          disabled={!customTipoCabo.trim()}
                          onClick={() => setStep(1)}
                          style={{
                            width: '100%',
                            backgroundColor: customTipoCabo.trim() ? '#3498DB' : 'rgba(255, 255, 255, 0.1)',
                            color: '#FFFFFF',
                            fontWeight: 700,
                            fontSize: '13px',
                            padding: '11px',
                            borderRadius: '8px',
                            border: 'none',
                            cursor: customTipoCabo.trim() ? 'pointer' : 'not-allowed',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px'
                          }}
                        >
                          <span>Avançar para Fotos</span>
                          <ArrowRight size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Opção 4: Instalação de Caixa */}
              <div
                onClick={() => {
                  setTipoRegistro('CAIXA');
                  setTemCaixa(true);
                  setMetros(0);
                  setStep(1);
                }}
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '18px 16px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  transition: 'all 0.2s ease'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = 'var(--success)';
                  e.currentTarget.style.backgroundColor = 'rgba(39, 174, 96, 0.08)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--border-color)';
                  e.currentTarget.style.backgroundColor = 'var(--bg-card)';
                }}
              >
                <div style={{ padding: '12px', borderRadius: '10px', backgroundColor: 'rgba(39, 174, 96, 0.15)', color: 'var(--success)' }}>
                  <Box size={26} />
                </div>
                <div style={{ flex: 1 }}>
                  <strong style={{ fontSize: '15px', color: '#FFFFFF', display: 'block' }}>
                    Instalação de Caixa
                  </strong>
                </div>
                <ArrowRight size={18} style={{ color: 'var(--success)' }} />
              </div>
            </div>
          </div>
        )}

        {/* =========================================================================
            PASSO 1: CAPTURA DE FOTOS COM VALIDAÇÃO DE MÍNIMO
           ========================================================================= */}
        {step === 1 && (
          <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
            {/* Top Navigation */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              {isVistoria ? (
                <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--primary)', textTransform: 'uppercase' }}>
                  Registro #{currentBarraNumber}
                </span>
              ) : (
              <button
                type="button"
                onClick={() => setStep(0)}
                style={{ color: 'var(--text-muted)', background: 'none', border: 'none', padding: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}
              >
                <ArrowLeft size={16} />
                <span>Alterar Tipo</span>
              </button>
              )}

              <span style={{ 
                fontSize: '11px', 
                fontWeight: 800, 
                padding: '3px 8px', 
                borderRadius: '4px',
                backgroundColor: tipoRegistro === 'CAIXA'
                  ? 'rgba(39, 174, 96, 0.15)'
                  : tipoRegistro === 'LANCAMENTO_CABO'
                    ? 'rgba(52, 152, 219, 0.15)'
                    : tipoRegistro === 'VALA_ABERTA'
                      ? 'rgba(243, 156, 18, 0.15)'
                      : 'rgba(240, 90, 34, 0.15)',
                color: tipoRegistro === 'CAIXA'
                  ? 'var(--success)'
                  : tipoRegistro === 'LANCAMENTO_CABO'
                    ? '#3498DB'
                    : tipoRegistro === 'VALA_ABERTA'
                      ? '#F39C12'
                      : 'var(--primary)'
              }}>
                {tipoRegistro === 'VISTORIA'
                  ? '📋 VISTORIA'
                  : tipoRegistro === 'CAIXA'
                  ? '📦 INSTALAÇÃO DE CAIXA'
                  : tipoRegistro === 'LANCAMENTO_CABO'
                    ? `🔌 LANÇAMENTO DE CABO${getEffectiveTipoCabo() ? ` (${getEffectiveTipoCabo()})` : ''}`
                    : tipoRegistro === 'VALA_ABERTA'
                      ? '🚧 VALA ABERTA'
                      : '🛠️ CANALIZAÇÃO'}
              </span>

              <button
                onClick={handleFecharX}
                style={{ color: 'var(--danger)', padding: '4px', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Status Pill & Requirement Counter */}
            <div 
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-md)',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#FFFFFF' }}>
                  Fotos Obrigatórias do Registro:
                </span>
                <span style={{ 
                  fontSize: '12px', 
                  fontWeight: 800, 
                  color: fotosList.length >= minFotos ? 'var(--success)' : '#F1C40F' 
                }}>
                  {fotosList.length} de {minFotos} {fotosList.length >= minFotos ? '✓ Mínimo atingido' : 'mínimas'}
                </span>
              </div>

              {/* Progress bar of photos */}
              <div style={{ width: '100%', height: '6px', backgroundColor: 'var(--bg-app)', borderRadius: '3px', overflow: 'hidden' }}>
                <div 
                  style={{
                    width: `${Math.min(100, (fotosList.length / minFotos) * 100)}%`,
                    height: '100%',
                    backgroundColor: fotosList.length >= minFotos ? 'var(--success)' : '#F1C40F',
                    transition: 'width 0.3s ease'
                  }}
                />
              </div>

              {/* GPS Status & Endereço */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: latitude ? 'var(--success)' : '#2A8ACC' }}>
                    {capturingGps ? (
                      <>
                        <RefreshCw size={12} className="animate-spin" />
                        <span>Obtendo localização GPS...</span>
                      </>
                    ) : latitude && addressDetails ? (
                      <>
                        <Check size={12} />
                        <span>GPS e Endereço prontos para o carimbo</span>
                      </>
                    ) : (
                      <>
                        <MapPin size={12} />
                        <span>GPS ativo</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenAddressEdit}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      backgroundColor: 'rgba(255, 255, 255, 0.08)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--primary-light)',
                      borderRadius: '4px',
                      padding: '2px 8px',
                      fontSize: '10px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Edit3 size={10} />
                    <span>Ajustar Endereço</span>
                  </button>
                </div>
                {addressDetails && (
                  <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', lineHeight: '1.2' }}>
                    📍 {formatFullAddress(addressDetails)}
                  </span>
                )}
              </div>
            </div>

            {/* Banner de Foto Duplicada Rejeitada */}
            {duplicateWarning && (
              <div
                style={{
                  backgroundColor: 'rgba(231, 76, 60, 0.15)',
                  border: '1px solid #E74C3C',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  fontSize: '12px',
                  color: '#FF6B6B',
                  fontWeight: 600
                }}
              >
                <AlertTriangle size={18} style={{ flexShrink: 0, color: '#E74C3C' }} />
                <span style={{ flex: 1 }}>{duplicateWarning}</span>
                <button
                  type="button"
                  onClick={() => setDuplicateWarning(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#FF6B6B',
                    cursor: 'pointer',
                    padding: '2px 4px',
                    fontSize: '16px',
                    fontWeight: 'bold',
                    lineHeight: 1
                  }}
                  title="Fechar aviso"
                >
                  ×
                </button>
              </div>
            )}

            {/* Banner de Rascunho Recuperado Automaticamente */}
            {draftRecovered && (
              <div
                style={{
                  backgroundColor: 'rgba(39, 174, 96, 0.12)',
                  border: '1px solid rgba(39, 174, 96, 0.4)',
                  borderRadius: '8px',
                  padding: '9px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  fontSize: '11.5px',
                  color: '#27AE60'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
                  <span>Rascunho recuperado: continue de onde parou.</span>
                </div>
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#FF7675',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    padding: '2px 4px'
                  }}
                  title="Descartar rascunho e recomeçar do zero"
                >
                  Descartar
                </button>
              </div>
            )}

            {/* Thumbnails of Captured Photos */}
            {fotosList.length > 0 && (
              <div>
                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'block', marginBottom: '8px' }}>
                  Fotos Capturadas ({fotosList.length}):
                </span>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(80px, 1fr))', gap: '8px' }}>
                  {fotosList.map((photo, idx) => (
                    <div 
                      key={idx}
                      style={{
                        position: 'relative',
                        height: '75px',
                        borderRadius: '6px',
                        overflow: 'hidden',
                        border: '1px solid var(--border-color)',
                        backgroundColor: '#000'
                      }}
                    >
                      <img src={photo} alt={`Foto ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      <span style={{ position: 'absolute', top: 3, left: 3, backgroundColor: 'rgba(0,0,0,0.7)', color: '#fff', fontSize: '9px', fontWeight: 800, padding: '1px 4px', borderRadius: '3px' }}>
                        #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(idx)}
                        style={{
                          position: 'absolute',
                          top: 3,
                          right: 3,
                          backgroundColor: 'rgba(231, 76, 60, 0.85)',
                          color: '#fff',
                          border: 'none',
                          borderRadius: '3px',
                          padding: '3px',
                          cursor: 'pointer'
                        }}
                        title="Remover foto"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Photo Capture Buttons */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                disabled={processingWatermark}
                onClick={() => setShowInAppCamera(true)}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: '13.5px',
                  padding: '12px 18px',
                  borderRadius: '8px',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: processingWatermark ? 'wait' : 'pointer',
                  boxShadow: '0 4px 14px rgba(240, 90, 34, 0.35)'
                }}
              >
                {processingWatermark ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>{statusMessage || 'Processando e carimbando foto...'}</span>
                  </>
                ) : (
                  <>
                    <Camera size={18} />
                    <span>{fotosList.length === 0 ? 'Tirar Foto com a Câmera' : '+ Tirar Outra Foto'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={processingWatermark}
                onClick={() => galleryInputRef.current?.click()}
                style={{
                  backgroundColor: 'rgba(42, 138, 204, 0.15)',
                  color: '#2A8ACC',
                  fontWeight: 700,
                  fontSize: '12.5px',
                  padding: '10px 18px',
                  borderRadius: '8px',
                  border: '1px solid rgba(42, 138, 204, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  cursor: processingWatermark ? 'wait' : 'pointer'
                }}
              >
                <ImageIcon size={16} />
                <span>Escolher da Galeria (uma ou várias fotos)</span>
              </button>

              <button
                type="button"
                disabled={processingWatermark}
                onClick={() => cameraInputRef.current?.click()}
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  color: 'var(--text-muted)',
                  fontWeight: 600,
                  fontSize: '11.5px',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: '1px dashed var(--border-color)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: processingWatermark ? 'wait' : 'pointer'
                }}
                title="Abre o aplicativo de câmera nativo do celular diretamente pelo sistema"
              >
                <Camera size={14} style={{ color: 'var(--primary)' }} />
                <span>A câmera ao vivo falhou? Usar Câmera Nativa do Celular</span>
              </button>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', color: '#27AE60', textAlign: 'center', lineHeight: 1.35, padding: '0 4px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}>
                  <CheckCircle2 size={12} /> Câmera integrada do sistema: fotos instantâneas e sem sobrecarregar a memória do celular.
                </span>
                <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', textAlign: 'center' }}>
                  💡 Você pode selecionar e carregar várias fotos de uma só vez da galeria.
                </span>
              </div>
            </div>

            {/* Fluxo de VISTORIA: só fotos + observação, sem metros nem valores */}
            {tipoRegistro === 'VISTORIA' && (
              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>
                    OBSERVAÇÃO DA VISTORIA (OPCIONAL)
                  </label>
                  <textarea
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value)}
                    placeholder="ex: Travessia sob a rodovia, solo argiloso, interferência de rede elétrica"
                    rows={3}
                    style={{ fontSize: '12.5px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '8px', width: '100%', boxSizing: 'border-box', color: '#FFFFFF', resize: 'vertical', fontFamily: 'inherit' }}
                  />
                </div>

                {submitError && (
                  <div style={{ backgroundColor: 'rgba(231, 76, 60, 0.15)', border: '1px solid var(--danger)', borderRadius: '8px', padding: '10px 14px', color: '#FF7675', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <AlertCircle size={16} style={{ flexShrink: 0 }} />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={fotosList.length < minFotos || submitting || processingWatermark}
                  onClick={handleSaveVistoria}
                  style={{
                    backgroundColor: (fotosList.length >= minFotos && !processingWatermark) ? 'var(--primary)' : 'rgba(255, 255, 255, 0.1)',
                    color: '#FFFFFF',
                    fontWeight: 800,
                    fontSize: '13.5px',
                    padding: '13px',
                    borderRadius: '8px',
                    border: 'none',
                    cursor: fotosList.length >= minFotos ? 'pointer' : 'not-allowed',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: fotosList.length >= minFotos ? '0 4px 14px rgba(240, 90, 34, 0.4)' : 'none'
                  }}
                >
                  {submitting ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                  <span>
                    {fotosList.length < minFotos
                      ? `Faltam ${minFotos - fotosList.length} foto(s) para salvar`
                      : 'Salvar Registro de Vistoria'}
                  </span>
                </button>
              </div>
            )}

            {/* Fluxo Especial para INSTALAÇÃO DE CAIXA: só tira fotos e salva */}
            {tipoRegistro === 'CAIXA' && (
              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: isOsRequired ? '#FF7675' : 'var(--text-main)', marginBottom: '4px' }}>
                    NÚMERO DA OS {isOsRequired ? '* (OBRIGATÓRIO)' : '(OPCIONAL)'}
                  </label>
                  <input
                    type="text"
                    value={numeroOs}
                    onChange={(e) => setNumeroOs(e.target.value)}
                    placeholder="ex: OS-2026-9821"
                    required={isOsRequired}
                    style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: `1px solid ${isOsRequired && !numeroOs.trim() ? '#E74C3C' : 'var(--border-color)'}`, borderRadius: '6px', padding: '9px', width: '100%', boxSizing: 'border-box' }}
                  />
                  {isOsRequired && !numeroOs.trim() && (
                    <span style={{ display: 'block', fontSize: '10.5px', color: '#E74C3C', marginTop: '3px' }}>
                      Nº da OS é obrigatório para este serviço.
                    </span>
                  )}
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>
                    OBSERVAÇÃO DA CAIXA (OPCIONAL)
                  </label>
                  <input
                    type="text"
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value)}
                    placeholder="ex: Caixa de concreto 60x60 na calçada"
                    style={{ fontSize: '12.5px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '8px', width: '100%', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--primary)', marginBottom: '4px' }}>
                    MÊS DE REFERÊNCIA (COMPETÊNCIA)
                  </label>
                  <input
                    type="month"
                    value={mesReferencia}
                    onChange={(e) => setMesReferencia(e.target.value)}
                    style={{ fontSize: '12.5px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '8px', width: '100%', color: '#FFFFFF', boxSizing: 'border-box' }}
                  />
                </div>

                {submitError && (
                  <div style={{ backgroundColor: 'rgba(231, 76, 60, 0.15)', border: '1px solid var(--danger)', borderRadius: '8px', padding: '10px 14px', color: '#FF7675', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <AlertCircle size={16} style={{ flexShrink: 0 }} />
                    <span>{submitError}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={fotosList.length < minFotos || (isOsRequired && !numeroOs.trim()) || submitting || processingWatermark}
                  onClick={handleSaveCaixaDireto}
                  style={{
                    backgroundColor: (fotosList.length >= minFotos && (!isOsRequired || numeroOs.trim()) && !processingWatermark) ? 'var(--success)' : 'rgba(255, 255, 255, 0.1)',
                    color: '#FFFFFF',
                    fontWeight: 800,
                    fontSize: '13.5px',
                    padding: '13px',
                    borderRadius: '8px',
                    border: 'none',
                    cursor: (fotosList.length >= minFotos && (!isOsRequired || numeroOs.trim())) ? 'pointer' : 'not-allowed',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: fotosList.length >= minFotos && (!isOsRequired || numeroOs.trim()) ? '0 4px 14px rgba(39, 174, 96, 0.4)' : 'none'
                  }}
                >
                  {submitting ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                  <span>
                    {fotosList.length < minFotos 
                      ? `Faltam ${minFotos - fotosList.length} foto(s) para salvar`
                      : (isOsRequired && !numeroOs.trim())
                        ? 'Informe o número da OS para salvar'
                        : 'Salvar Instalação de Caixa'}
                  </span>
                </button>
              </div>
            )}

            {/* Fluxo Normal para CANALIZAÇÃO / LANÇAMENTO DE CABO / VALA ABERTA: avança para dados técnicos */}
            {tipoRegistro !== 'CAIXA' && tipoRegistro !== 'VISTORIA' && (
              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '14px' }}>
                <button
                  type="button"
                  disabled={fotosList.length < minFotos || processingWatermark}
                  onClick={() => setStep(2)}
                  style={{
                    width: '100%',
                    backgroundColor: (fotosList.length >= minFotos && !processingWatermark) ? 'var(--primary)' : 'rgba(255, 255, 255, 0.1)',
                    color: '#FFFFFF',
                    fontWeight: 700,
                    fontSize: '13.5px',
                    padding: '13px',
                    borderRadius: '8px',
                    border: 'none',
                    cursor: fotosList.length >= minFotos ? 'pointer' : 'not-allowed',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: fotosList.length >= minFotos ? '0 4px 14px rgba(240, 90, 34, 0.4)' : 'none'
                  }}
                >
                  <span>
                    {fotosList.length < minFotos 
                      ? `Tire mais ${minFotos - fotosList.length} foto(s) para avançar` 
                      : 'Avançar para Dados Técnicos'}
                  </span>
                  <ArrowRight size={16} />
                </button>
              </div>
            )}

          </div>
        )}

        {/* =========================================================================
            PASSO 2: DADOS TÉCNICOS DA CANALIZAÇÃO (DIÂMETRO, OS, METROS, CAIXA)
           ========================================================================= */}
        {step === 2 && (
          <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
            {/* Top Navigation */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setStep(1)}
                style={{ color: 'var(--text-muted)', background: 'none', border: 'none', padding: '4px', cursor: 'pointer' }}
              >
                <ArrowLeft size={18} />
              </button>
              <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                {tipoRegistro === 'LANCAMENTO_CABO'
                  ? 'DADOS TÉCNICOS — LANÇAMENTO DE CABO'
                  : tipoRegistro === 'VALA_ABERTA'
                    ? 'DADOS TÉCNICOS — VALA ABERTA'
                    : 'DADOS TÉCNICOS DA CANALIZAÇÃO'}
              </span>
            </div>

            {/* CAMPO TIPO DE CABO (QUANDO LANÇAMENTO DE CABO) */}
            {tipoRegistro === 'LANCAMENTO_CABO' ? (
              <div style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '14px' }}>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#3498DB', textTransform: 'uppercase', marginBottom: '8px' }}>
                  Tipo de Cabo *
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: tipoCabo === 'OUTRO' ? '10px' : '0' }}>
                  {['72', '36', '12'].map(c => {
                    const isSelected = tipoCabo === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          setTipoCabo(c);
                          setCustomTipoCabo('');
                        }}
                        style={{
                          padding: '7px 14px',
                          borderRadius: '6px',
                          fontSize: '13px',
                          fontWeight: 700,
                          border: `1px solid ${isSelected ? '#3498DB' : 'var(--border-color)'}`,
                          backgroundColor: isSelected ? '#3498DB' : 'var(--bg-app)',
                          color: isSelected ? '#FFFFFF' : 'var(--text-main)',
                          cursor: 'pointer'
                        }}
                      >
                        {c}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setTipoCabo('OUTRO')}
                    style={{
                      padding: '7px 14px',
                      borderRadius: '6px',
                      fontSize: '13px',
                      fontWeight: 700,
                      border: `1px solid ${tipoCabo === 'OUTRO' ? '#3498DB' : 'var(--border-color)'}`,
                      backgroundColor: tipoCabo === 'OUTRO' ? '#3498DB' : 'var(--bg-app)',
                      color: tipoCabo === 'OUTRO' ? '#FFFFFF' : 'var(--text-main)',
                      cursor: 'pointer'
                    }}
                  >
                    Outro
                  </button>
                </div>

                {tipoCabo === 'OUTRO' && (
                  <input
                    type="text"
                    value={customTipoCabo}
                    onChange={(e) => setCustomTipoCabo(e.target.value)}
                    placeholder="Informe o tipo de cabo (ex: 144, 24, 48...)"
                    required
                    style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid #3498DB', borderRadius: '6px', padding: '9px', width: '100%', boxSizing: 'border-box' }}
                  />
                )}
              </div>
            ) : (
            /* CAMPO DIÂMETRO (OBRIGATÓRIO PARA CANALIZAÇÃO E VALA ABERTA) */
            <div style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '14px' }}>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', marginBottom: '8px' }}>
                Diâmetro da Tubulação *
              </label>

              {/* Quick Chips */}
              {(() => {
                const sugeridosTabela = diametrosParaTecnico(servico?.tabela_diametros);
                const listaDiametrosBotoes = sugeridosTabela.length > 0
                  ? sugeridosTabela
                  : COMMON_DIAMETERS;

                return (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                    {listaDiametrosBotoes.map(d => {
                      const itemTab = servico?.tabela_diametros?.find(t => t.diametro === d) || encontrarItemTabela(servico?.tabela_diametros, d);
                      const isSelected = diametro === d;
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            setDiametro(d);
                            setCustomDiametro('');
                          }}
                          style={{
                            padding: '6px 12px',
                            borderRadius: '6px',
                            fontSize: '12px',
                            fontWeight: 700,
                            border: `1px solid ${isSelected ? 'var(--primary)' : 'var(--border-color)'}`,
                            backgroundColor: isSelected ? 'var(--primary)' : 'var(--bg-app)',
                            color: isSelected ? '#FFFFFF' : 'var(--text-main)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px'
                          }}
                        >
                          {d}
                          {itemTab?.valor_metro && !ocultarValores ? (
                            <span style={{ fontSize: '10.5px', opacity: isSelected ? 0.9 : 0.7, fontWeight: 600 }}>
                              (R$ {itemTab.valor_metro}/m)
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setDiametro('OUTRO')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 700,
                        border: `1px solid ${diametro === 'OUTRO' ? 'var(--primary)' : 'var(--border-color)'}`,
                        backgroundColor: diametro === 'OUTRO' ? 'var(--primary)' : 'var(--bg-app)',
                        color: diametro === 'OUTRO' ? '#FFFFFF' : 'var(--text-main)',
                        cursor: 'pointer'
                      }}
                    >
                      Outro
                    </button>
                  </div>
                );
              })()}

              {diametro === 'OUTRO' && (
                <input
                  type="text"
                  value={customDiametro}
                  onChange={(e) => setCustomDiametro(e.target.value)}
                  placeholder="Digite o diâmetro (ex: 400mm, 500mm, etc.)"
                  required
                  style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '9px', width: '100%', boxSizing: 'border-box' }}
                />
              )}
            </div>
            )}

            {/* CAMPO NÚMERO DA OS */}
            <div style={{ backgroundColor: 'var(--bg-card)', border: `1px solid ${isOsRequired && !numeroOs.trim() ? '#E74C3C' : isOsRequired ? 'rgba(240, 90, 34, 0.4)' : 'var(--border-color)'}`, borderRadius: 'var(--radius-md)', padding: '14px' }}>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: isOsRequired ? 'var(--primary)' : 'var(--text-main)', textTransform: 'uppercase', marginBottom: '6px' }}>
                Número da OS {isOsRequired ? '* (Obrigatório)' : '(Opcional)'}
              </label>
              <input
                type="text"
                value={numeroOs}
                onChange={(e) => setNumeroOs(e.target.value)}
                placeholder="ex: OS-2026-9821"
                required={isOsRequired}
                style={{ fontSize: '13px', backgroundColor: 'var(--bg-app)', border: `1px solid ${isOsRequired && !numeroOs.trim() ? '#E74C3C' : 'var(--border-color)'}`, borderRadius: '6px', padding: '9px', width: '100%', boxSizing: 'border-box' }}
              />
              {isOsRequired && !numeroOs.trim() && (
                <span style={{ display: 'block', fontSize: '11px', color: '#E74C3C', marginTop: '4px' }}>
                  Este serviço exige o preenchimento do número da OS para avançar.
                </span>
              )}
            </div>

            {/* Metragem Apontada */}
            <div 
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-md)',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '10px'
              }}
            >
              <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Metragem Apontada (Metros)
              </span>

              <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
                <button
                  type="button"
                  onClick={() => setMetros(prev => Math.max(0.1, Number((prev - 1).toFixed(2))))}
                  style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                >
                  <Minus size={18} />
                </button>

                <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', backgroundColor: 'var(--bg-app)', padding: '2px 10px', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.1"
                    value={metros === 0 ? '' : metros}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setMetros(isNaN(val) ? 0 : val);
                    }}
                    style={{
                      fontSize: '30px',
                      fontWeight: 900,
                      color: 'var(--primary)',
                      backgroundColor: 'transparent',
                      border: 'none',
                      textAlign: 'center',
                      width: '75px',
                      outline: 'none',
                      fontFamily: 'inherit',
                      padding: 0
                    }}
                  />
                  <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-muted)' }}>
                    m
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setMetros(prev => Number((prev + 1).toFixed(2)))}
                  style={{ width: '40px', height: '40px', borderRadius: '50%', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                >
                  <Plus size={18} />
                </button>
              </div>

              {/* Botões Rápidos */}
              <div style={{ display: 'flex', gap: '8px' }}>
                {[1, 3, 6, 9].map(mVal => (
                  <button
                    key={mVal}
                    type="button"
                    onClick={() => setMetros(mVal)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 700,
                      backgroundColor: metros === mVal ? 'var(--primary)' : 'var(--bg-app)',
                      color: metros === mVal ? '#FFFFFF' : 'var(--text-muted)',
                      border: '1px solid var(--border-color)',
                      cursor: 'pointer'
                    }}
                  >
                    +{mVal}m
                  </button>
                ))}
              </div>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                Digite o valor ou utilize os botões +/-
              </span>
            </div>

            {/* Mês de Referência (Retroativo) */}
            <div style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '14px' }}>
              <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: 'var(--primary)', textTransform: 'uppercase', marginBottom: '6px' }}>
                Mês de Referência (Competência / Produtividade)
              </label>
              <input
                type="month"
                value={mesReferencia}
                onChange={(e) => setMesReferencia(e.target.value)}
                style={{ fontSize: '12.5px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '9px', width: '100%', color: '#FFFFFF', boxSizing: 'border-box' }}
              />
              <span style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Indique a competência para histórico mensal de produtividade, receita e custo.
              </span>
            </div>

            {/* Observação */}
            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>
                OBSERVAÇÃO TÉCNICA (OPCIONAL)
              </label>
              <input
                type="text"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                placeholder="ex: Travessia sob calçada, solo arenoso..."
                style={{ fontSize: '12.5px', backgroundColor: 'var(--bg-app)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '9px', width: '100%', boxSizing: 'border-box' }}
              />
            </div>

            {/* Avançar para Confirmação */}
            <button
              type="button"
              disabled={(isOsRequired && !numeroOs.trim()) || fotosList.length < minFotos || (tipoRegistro === 'LANCAMENTO_CABO' && !getEffectiveTipoCabo().trim())}
              onClick={() => {
                if (fotosList.length < minFotos) {
                  setSubmitError(`Fotos insuficientes: tire no mínimo ${minFotos} foto(s) para continuar.`);
                  setStep(1);
                  return;
                }
                setStep(3);
              }}
              style={{
                backgroundColor: ((isOsRequired && !numeroOs.trim()) || fotosList.length < minFotos || (tipoRegistro === 'LANCAMENTO_CABO' && !getEffectiveTipoCabo().trim())) ? 'rgba(255, 255, 255, 0.1)' : 'var(--primary)',
                color: '#FFFFFF',
                fontWeight: 700,
                fontSize: '13.5px',
                padding: '13px',
                borderRadius: '8px',
                border: 'none',
                cursor: ((isOsRequired && !numeroOs.trim()) || fotosList.length < minFotos || (tipoRegistro === 'LANCAMENTO_CABO' && !getEffectiveTipoCabo().trim())) ? 'not-allowed' : 'pointer',
                boxShadow: ((isOsRequired && !numeroOs.trim()) || fotosList.length < minFotos || (tipoRegistro === 'LANCAMENTO_CABO' && !getEffectiveTipoCabo().trim())) ? 'none' : '0 4px 16px rgba(240, 90, 34, 0.45)'
              }}
            >
              {fotosList.length < minFotos
                ? `Faltam ${minFotos - fotosList.length} foto(s) para avançar`
                : (tipoRegistro === 'LANCAMENTO_CABO' && !getEffectiveTipoCabo().trim())
                  ? 'Informe o Tipo de Cabo para Avançar'
                  : (isOsRequired && !numeroOs.trim())
                    ? 'Preencha o Nº da OS para Avançar'
                    : 'Avançar para Confirmação'}
            </button>
          </div>
        )}

        {/* =========================================================================
            PASSO 3: CONFIRMAÇÃO E ENVIO
           ========================================================================= */}
        {step === 3 && (
          <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
            {/* Top Navigation */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setStep(2)}
                style={{ color: 'var(--text-muted)', background: 'none', border: 'none', padding: '4px', cursor: 'pointer' }}
              >
                <ArrowLeft size={18} />
              </button>
              <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                CONFIRMAÇÃO DO REGISTRO
              </span>
            </div>

            {/* Photo Preview Carousel/Thumbnails */}
            {fotosList.length > 0 && (
              <div style={{ position: 'relative', width: '100%', height: '170px', borderRadius: 'var(--radius-md)', overflow: 'hidden', backgroundColor: '#000', border: '1px solid var(--border-color)' }}>
                <img src={fotosList[0]} alt="Principal" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                <div style={{ position: 'absolute', bottom: 8, left: 8, backgroundColor: 'rgba(0,0,0,0.7)', padding: '3px 8px', borderRadius: '4px', fontSize: '10.5px', color: '#fff', fontWeight: 700 }}>
                  {fotosList.length} foto(s) carimbada(s)
                </div>
              </div>
            )}

            {/* Summary Details */}
            <div style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Atividade:</span>
                <strong style={{ color: '#FFFFFF' }}>{getTipoRegistroLabel(tipoRegistro)}</strong>
              </div>

              {tipoRegistro === 'LANCAMENTO_CABO' && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Tipo de Cabo:</span>
                    <strong style={{ color: '#3498DB' }}>{getEffectiveTipoCabo()}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Metros Apontados:</span>
                    <strong style={{ color: '#FFFFFF' }}>+{metros} metros</strong>
                  </div>
                </>
              )}

              {(tipoRegistro === 'CANALIZACAO' || tipoRegistro === 'VALA_ABERTA') && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Diâmetro:</span>
                    <strong style={{ color: 'var(--primary)' }}>{getEffectiveDiametro()}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Metros Apontados:</span>
                    <strong style={{ color: '#FFFFFF' }}>+{metros} metros</strong>
                  </div>
                </>
              )}

              {isSaneamento && numeroOs && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Ordem de Serviço (OS):</span>
                  <strong style={{ color: '#2A8ACC' }}>{numeroOs}</strong>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px', paddingTop: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                  <MapPin size={14} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: '2px' }} />
                  <span style={{ color: 'var(--text-muted)', fontSize: '11px', lineHeight: '1.3' }}>
                    {addressDetails ? formatFullAddress(addressDetails) : 'Endereço não disponível / Sem GPS'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleOpenAddressEdit}
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.08)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--primary-light)',
                    borderRadius: '4px',
                    padding: '2px 8px',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                >
                  Ajustar
                </button>
              </div>
            </div>

            {fotosList.length < minFotos && (
              <div style={{ backgroundColor: 'rgba(231, 76, 60, 0.15)', border: '1px solid var(--danger)', borderRadius: '8px', padding: '10px 14px', color: '#FF7675', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>Fotos insuficientes: você possui {fotosList.length} de {minFotos} foto(s) obrigatória(s). Volte ao Passo 1 para tirar as fotos restantes.</span>
              </div>
            )}

            {submitError && (
              <div style={{ backgroundColor: 'rgba(231, 76, 60, 0.15)', border: '1px solid var(--danger)', borderRadius: '8px', padding: '10px 14px', color: '#FF7675', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{submitError}</span>
              </div>
            )}

            {/* Confirm and Submit Button */}
            <button
              type="button"
              disabled={submitting || fotosList.length < minFotos}
              onClick={handleFinalSubmit}
              style={{
                backgroundColor: (submitting || fotosList.length < minFotos) ? 'rgba(255, 255, 255, 0.1)' : 'var(--primary)',
                color: '#FFFFFF',
                fontWeight: 800,
                fontSize: '14px',
                padding: '14px',
                borderRadius: '8px',
                border: 'none',
                cursor: (submitting || fotosList.length < minFotos) ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: (submitting || fotosList.length < minFotos) ? 'none' : '0 4px 16px rgba(240, 90, 34, 0.45)'
              }}
            >
              {submitting ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Transmitindo Registro...</span>
                </>
              ) : fotosList.length < minFotos ? (
                <>
                  <AlertCircle size={18} />
                  <span>Faltam {minFotos - fotosList.length} foto(s) para transmitir</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={18} />
                  <span>Confirmar e Transmitir Registro</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* =========================================================================
            PASSO 4: TELA DE SUCESSO
           ========================================================================= */}
        {step === 4 && savedSuccessData && (
          <div style={{ padding: '28px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '20px' }}>
            <div style={{ width: '64px', height: '64px', borderRadius: '50%', backgroundColor: 'rgba(39, 174, 96, 0.15)', border: '2px solid var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--success)' }}>
              <CheckCircle2 size={36} />
            </div>

            <div>
              <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--success)', textTransform: 'uppercase', display: 'inline-block', padding: '3px 8px', backgroundColor: 'rgba(39, 174, 96, 0.15)', borderRadius: '12px', marginBottom: '8px' }}>
                APONTAMENTO SALVO COM SUCESSO
              </span>
              <h2 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 6px 0' }}>
                Registro #{savedSuccessData.numero_barra} Concluído!
              </h2>
              <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: 0, lineHeight: '1.4' }}>
                Fotos oficiais carimbadas e geolocalização salvas com sucesso.
              </p>
            </div>

            <div style={{ width: '100%', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px', textAlign: 'left', boxSizing: 'border-box' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Tipo:</span>
                <strong style={{ color: '#FFFFFF' }}>{getTipoRegistroLabel(savedSuccessData.tipo_registro)}</strong>
              </div>

              {savedSuccessData.tipo_cabo && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Tipo de Cabo:</span>
                  <strong style={{ color: '#3498DB' }}>{savedSuccessData.tipo_cabo}</strong>
                </div>
              )}

              {savedSuccessData.diametro && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Diâmetro:</span>
                  <strong style={{ color: 'var(--primary)' }}>{savedSuccessData.diametro}</strong>
                </div>
              )}

              {savedSuccessData.numero_os && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Ordem de Serviço (OS):</span>
                  <strong style={{ color: '#2A8ACC' }}>{savedSuccessData.numero_os}</strong>
                </div>
              )}

              {savedSuccessData.tipo_registro !== 'CAIXA' && savedSuccessData.tipo_registro !== 'VISTORIA' && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Metros:</span>
                  <strong style={{ color: '#FFFFFF' }}>+{savedSuccessData.metros}m</strong>
                </div>
              )}

              {savedSuccessData.endereco && (
                <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '6px', display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
                  <MapPin size={12} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: '2px' }} />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{savedSuccessData.endereco}</span>
                </div>
              )}
            </div>

            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                onClick={handleStartNextRod}
                style={{
                  backgroundColor: 'var(--primary)',
                  color: '#FFFFFF',
                  fontWeight: 800,
                  fontSize: '13.5px',
                  padding: '13px',
                  borderRadius: '8px',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 16px rgba(240, 90, 34, 0.45)'
                }}
              >
                <Plus size={16} />
                <span>Apontar Próximo Registro (#{currentBarraNumber + 1})</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                style={{
                  backgroundColor: 'transparent',
                  color: 'var(--text-main)',
                  fontWeight: 700,
                  fontSize: '13px',
                  padding: '11px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  cursor: 'pointer'
                }}
              >
                Concluir e Voltar ao Serviço
              </button>
            </div>
          </div>
        )}

        {/* MODAL / OVERLAY PARA AJUSTAR ENDEREÇO MANUALMENTE */}
        {showAddressEditModal && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.75)',
              backdropFilter: 'blur(4px)',
              zIndex: 9999999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px'
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '380px',
                backgroundColor: 'var(--bg-card)',
                borderRadius: '12px',
                border: '1px solid var(--border-color)',
                padding: '20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                boxShadow: '0 20px 40px rgba(0,0,0,0.8)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '14px', color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <MapPin size={16} style={{ color: 'var(--primary)' }} />
                  Ajustar Endereço do Carimbo
                </strong>
                <button
                  type="button"
                  onClick={() => setShowAddressEditModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                >
                  <X size={18} />
                </button>
              </div>
              <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
                Corrija o endereço para que a marca d'água oficial seja carimbada com a localidade correta.
              </p>

              <div>
                <label style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)', marginBottom: '3px' }}>
                  Rua / Logradouro
                </label>
                <input
                  type="text"
                  value={editRua}
                  onChange={(e) => setEditRua(e.target.value)}
                  placeholder="ex: Rua Bento Gonçalves"
                  style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', color: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)', marginBottom: '3px' }}>
                    Número
                  </label>
                  <input
                    type="text"
                    value={editNumero}
                    onChange={(e) => setEditNumero(e.target.value)}
                    placeholder="ex: 1500 ou S/N"
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', color: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)', marginBottom: '3px' }}>
                    Bairro
                  </label>
                  <input
                    type="text"
                    value={editBairro}
                    onChange={(e) => setEditBairro(e.target.value)}
                    placeholder="ex: Centro / Ideal"
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', color: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)', marginBottom: '3px' }}>
                    Cidade
                  </label>
                  <input
                    type="text"
                    value={editCidade}
                    onChange={(e) => setEditCidade(e.target.value)}
                    placeholder="ex: Novo Hamburgo"
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', color: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '10.5px', color: 'var(--text-muted)', marginBottom: '3px' }}>
                    UF
                  </label>
                  <input
                    type="text"
                    maxLength={2}
                    value={editUf}
                    onChange={(e) => setEditUf(e.target.value.toUpperCase())}
                    placeholder="RS"
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', color: '#FFFFFF', fontSize: '12px', boxSizing: 'border-box', textAlign: 'center' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setShowAddressEditModal(false)}
                  style={{
                    flex: 1,
                    padding: '8px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'transparent',
                    color: 'var(--text-muted)',
                    fontSize: '12px',
                    cursor: 'pointer'
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveEditedAddress}
                  style={{
                    flex: 2,
                    padding: '8px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'var(--primary)',
                    color: '#FFFFFF',
                    fontWeight: 700,
                    fontSize: '12px',
                    cursor: 'pointer'
                  }}
                >
                  Salvar Endereço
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
