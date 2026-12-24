import { useEffect, useRef, useState } from 'react';
import { IconCheck, IconClose, IconDownload } from './Icons';
import { usePwaInstall } from '../utils/pwa';

export function PwaInstallButton({
  className = '',
  label = 'Download Aplikasi Kasir',
  installedLabel = 'POS Terpasang',
  showInstalledBadge = true,
  appName = 'Semampire POS',
  appSubtitle = 'Jalankan mesin kasir fullscreen layaknya aplikasi native.',
  appPath = '/kasir',
}) {
  const { canPrompt, isInstalled, promptInstall } = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (guideOpen && !dlg.open) dlg.showModal();
    else if (!guideOpen && dlg.open) dlg.close();
  }, [guideOpen]);

  if (isInstalled) {
    if (!showInstalledBadge) return null;
    return (
      <span className={`sm-pwa-badge ${className}`.trim()}>
        <IconCheck size={14} />
        <span>{installedLabel}</span>
      </span>
    );
  }

  const handleClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'manual') {
      setGuideOpen(true);
    }
  };

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={handleClick}
        title={canPrompt ? `Install ${appName} ke perangkat ini` : `Panduan install ${appName}`}
      >
        <IconDownload size={16} />
        <span>{label}</span>
      </button>

      <dialog
        ref={dialogRef}
        className="sm-pwa-dialog"
        aria-labelledby="pwa-install-title"
        onCancel={(e) => {
          e.preventDefault();
          setGuideOpen(false);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) setGuideOpen(false);
        }}
      >
        <div className="sm-pwa-dialog__head">
          <div className="sm-pwa-dialog__brand">
            <img src="/icons/icon-192.png" alt={appName} width="42" height="42" />
            <div>
              <h2 id="pwa-install-title">Install {appName}</h2>
              <p>{appSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className="sm-pwa-dialog__close"
            aria-label="Tutup panduan install"
            onClick={() => setGuideOpen(false)}
          >
            <IconClose size={18} />
          </button>
        </div>

        <div className="sm-pwa-dialog__body">
          <div className="sm-pwa-step">
            <strong>Chrome / Edge (Desktop &amp; Android)</strong>
            <p>
              Klik ikon <b>Install App</b> di ujung kanan address bar browser (atau menu titik tiga{' '}
              <b>⋮ → Install {appName}</b>).
            </p>
          </div>
          <div className="sm-pwa-step">
            <strong>Safari (iPhone / iPad)</strong>
            <p>
              Ketuk tombol <b>Share (Bagikan)</b> di bagian bawah layar, lalu pilih{' '}
              <b>Add to Home Screen (Tambahkan ke Layar Utama)</b>.
            </p>
          </div>
          <p className="sm-pwa-dialog__note">
            Setelah terpasang, ikon <b>{appName}</b> langsung membuka halaman <code>{appPath}</code>{' '}
            dalam mode fullscreen tanpa address bar browser.
          </p>
        </div>

        <div className="sm-pwa-dialog__foot">
          <button
            type="button"
            className="cw-btn"
            onClick={() => setGuideOpen(false)}
          >
            Mengerti
          </button>
        </div>
      </dialog>
    </>
  );
}
