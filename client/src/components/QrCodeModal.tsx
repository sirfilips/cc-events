import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import QRCode from 'qrcode';
import { formatLanUrl, LanHostOption } from '../lib/lanUrls';

export interface QrCodeModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  path: string;
  initialHost: string;
  hostOptions?: LanHostOption[];
  port: string;
  onClose: () => void;
}

export const QrCodeModal: React.FC<QrCodeModalProps> = ({
  open,
  title,
  subtitle,
  path,
  initialHost,
  hostOptions = [],
  port,
  onClose,
}) => {
  const [selectedHost, setSelectedHost] = useState(initialHost);
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedHost(initialHost);
      setCopied(false);
    }
  }, [open, initialHost]);

  const url = formatLanUrl(selectedHost, port, path);

  useEffect(() => {
    if (!open || !selectedHost) return;
    let active = true;
    QRCode.toDataURL(url, {
      width: 520,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((res) => {
        if (active) setDataUrl(res);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, url, selectedHost]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable on non-secure LAN HTTP
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-zinc-950 border border-zinc-700 rounded-2xl p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-white truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-zinc-400 mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
            aria-label="Chiudi"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {hostOptions.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {hostOptions.map((opt) => {
              const active = opt.host === selectedHost;
              return (
                <button
                  key={`${opt.label}-${opt.host}`}
                  type="button"
                  onClick={() => {
                    setSelectedHost(opt.host);
                    setCopied(false);
                  }}
                  className={`touch-btn px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    active
                      ? 'bg-amber-500 text-black'
                      : 'bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex justify-center">
          <div className="bg-white p-3 rounded-2xl shadow-inner">
            {dataUrl ? (
              <img
                src={dataUrl}
                alt={`QR Code per ${url}`}
                className="w-[260px] h-[260px] block"
              />
            ) : (
              <div className="w-[260px] h-[260px] flex items-center justify-center text-xs text-zinc-500">
                Generazione QR...
              </div>
            )}
          </div>
        </div>

        <div className="bg-black border border-zinc-800 rounded-xl p-3 flex items-center justify-between gap-2">
          <code className="text-xs sm:text-sm font-mono text-cyan-300 break-all">
            {url}
          </code>
          <button
            type="button"
            onClick={handleCopy}
            className="touch-btn px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold text-zinc-200 shrink-0"
          >
            {copied ? 'Copiato' : 'Copia Link'}
          </button>
        </div>
      </div>
    </div>
  );
};
