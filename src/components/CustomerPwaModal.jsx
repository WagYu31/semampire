import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCms } from '../context/CmsContext';
import { usePwaInstall } from '../utils/pwa';
import { IconCheck, IconClose, IconDownload, IconQrCode } from './Icons';

export function CustomerPwaModal({ open, onClose, targetPath = '/order', inOrderPage = false }) {
  const { canPrompt, isInstalled, promptInstall } = usePwaInstall();
  const { features } = useCms();
  const loyaltyPointsEnabled = features?.loyaltyPointsEnabled !== false;
  const navigate = useNavigate();
  const dialogRef = useRef(null);
  const [showManualSteps, setShowManualSteps] = useState(false);
  const [installDone, setInstallDone] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setShowManualSteps(false);
      setInstallDone(false);
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const handleInstallClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      setInstallDone(true);
      window.setTimeout(() => {
        onClose();
        if (!inOrderPage) navigate(targetPath);
      }, 900);
    } else if (outcome === 'manual') {
      setShowManualSteps(true);
    }
  };

  const handleContinueWeb = () => {
    onClose();
    if (!inOrderPage) navigate(targetPath);
  };

  return (
    <dialog
      ref={dialogRef}
      className="sm-cust-pwa-modal"
      aria-labelledby="sm-cust-pwa-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="sm-cust-pwa-modal__card">
        <button
          type="button"
          className="sm-cust-pwa-modal__close"
          aria-label="Tutup"
          onClick={onClose}
        >
          <IconClose size={18} />
        </button>

        <div className="sm-cust-pwa-modal__brand">
          <img
            src="/icons/icon-192.png"
            alt="Semampire Order App"
            width="56"
            height="56"
            className="sm-cust-pwa-modal__icon"
          />
          <div>
            <span className="sm-cust-pwa-modal__pill">APLIKASI RESMI · RINGAN</span>
            <h2 id="sm-cust-pwa-title" className="sm-cust-pwa-modal__title">
              Download Aplikasi Semampire
            </h2>
          </div>
        </div>

        <p className="sm-cust-pwa-modal__desc">
          Pasang aplikasi <strong>Semampire Order</strong> di layar utama HP Anda sebelum memesan —
          lebih cepat, tanpa buka browser, dan riwayat pesanan tersimpan otomatis.
        </p>

        <ul className="sm-cust-pwa-modal__perks" role="list">
          <li>
            <IconCheck size={14} />
            <span>Pesan kopi &amp; pastry langsung dari meja + bayar QRIS</span>
          </li>
          <li>
            <IconCheck size={14} />
            <span>Pantau racikan barista live &amp; 1 klik Pesan Lagi</span>
          </li>
          <li>
            <IconCheck size={14} />
            <span>
              {loyaltyPointsEnabled
                ? 'Login Member & kumpulkan poin Semampire Club'
                : 'Login Member & simpan riwayat pesanan otomatis'}
            </span>
          </li>
        </ul>

        {installDone || isInstalled ? (
          <div className="sm-cust-pwa-modal__success" role="status">
            <IconCheck size={16} />
            <span>Aplikasi Semampire siap dipakai! Membuka halaman order...</span>
          </div>
        ) : (
          <>
            <button
              type="button"
              className="sm-cust-pwa-modal__primary"
              onClick={handleInstallClick}
            >
              <IconDownload size={18} />
              <span>
                {canPrompt ? 'Download & Install Aplikasi Sekarang' : 'Install Aplikasi ke HP Anda'}
              </span>
            </button>

            {showManualSteps && (
              <div className="sm-cust-pwa-modal__guide" role="region" aria-label="Cara Install Aplikasi">
                <p className="sm-cust-pwa-modal__guide-title">
                  Cara pasang dalam 2 ketukan:
                </p>
                <div className="sm-cust-pwa-modal__step">
                  <strong>Android (Chrome / Edge):</strong>
                  <span>
                    Ketuk ikon <b>⋮</b> di pojok kanan atas browser → pilih{' '}
                    <b>Install app / Tambahkan ke layar utama</b>.
                  </span>
                </div>
                <div className="sm-cust-pwa-modal__step">
                  <strong>iPhone / iPad (Safari):</strong>
                  <span>
                    Ketuk tombol <b>Share (Bagikan)</b> di bawah layar → pilih{' '}
                    <b>Add to Home Screen</b>.
                  </span>
                </div>
                <small className="sm-cust-pwa-modal__tip">
                  Membuka dari Instagram/WhatsApp? Pilih <b>Buka di Chrome / Safari</b> agar tombol
                  Install muncul.
                </small>
              </div>
            )}
          </>
        )}

        <button
          type="button"
          className="sm-cust-pwa-modal__skip"
          onClick={handleContinueWeb}
        >
          <IconQrCode size={15} />
          <span>{inOrderPage ? 'Lanjut Pesan di Browser' : 'Lewati, langsung pesan di web →'}</span>
        </button>
      </div>
    </dialog>
  );
}
