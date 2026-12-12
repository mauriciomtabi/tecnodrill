import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

declare const __APP_BUILD__: string;

const INTERVALO_MS = 2 * 60 * 1000;

/**
 * Avisa quando uma versão nova do app foi publicada.
 * No iPhone (app instalado na tela inicial) não existe "puxar para atualizar",
 * então o app confere sozinho e mostra o botão "Atualizar".
 */
export const AvisoAtualizacao: React.FC = () => {
  const [temNova, setTemNova] = useState(false);
  const [atualizando, setAtualizando] = useState(false);

  useEffect(() => {
    // Só no app publicado (no localhost não existe /version.json)
    if (typeof __APP_BUILD__ === 'undefined' || ['localhost', '127.0.0.1'].includes(window.location.hostname)) return;
    let ativo = true;

    const conferir = async () => {
      if (!ativo || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const { build } = await res.json();
        if (ativo && build && String(build) !== __APP_BUILD__) setTemNova(true);
      } catch {
        // sem rede: confere de novo depois
      }
    };

    const aoVoltar = () => {
      if (document.visibilityState === 'visible') conferir();
    };

    conferir();
    const timer = window.setInterval(conferir, INTERVALO_MS);
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', conferir);
    return () => {
      ativo = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('focus', conferir);
    };
  }, []);

  const atualizar = async () => {
    setAtualizando(true);
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
      await reg?.update();
    } catch {
      // segue para o recarregamento
    }
    window.location.reload();
  };

  if (!temNova) return null;

  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 99990,
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        width: 'max-content',
        maxWidth: 'calc(100vw - 24px)',
        padding: '10px 10px 10px 16px',
        borderRadius: '14px',
        backgroundColor: 'var(--bg-card)',
        border: '1px solid rgba(240, 90, 34, 0.45)',
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
        color: 'var(--text-main)',
        fontSize: '13px',
        fontWeight: 600
      }}
    >
      <span>Nova versão do app disponível</span>
      <button
        onClick={atualizar}
        disabled={atualizando}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '8px 14px',
          borderRadius: '10px',
          border: 'none',
          backgroundColor: 'var(--primary)',
          color: '#FFFFFF',
          fontSize: '13px',
          fontWeight: 800,
          cursor: 'pointer',
          whiteSpace: 'nowrap'
        }}
      >
        <RefreshCw size={15} style={atualizando ? { animation: 'spin 1s linear infinite' } : undefined} />
        {atualizando ? 'Atualizando…' : 'Atualizar'}
      </button>
    </div>
  );
};
