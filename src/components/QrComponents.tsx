import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Camera, Check, Copy, Download, ImageUp, X, QrCode } from 'lucide-react';
import type { VMType } from '../types';

export interface ParsedQrPayload {
  address: string;
  amount?: string;
  chainId?: number;
  token?: string;
  raw: string;
}

export function buildPaymentQrUri(opts: {
  address: string;
  chainId?: number;
  amount?: string;
  tokenSymbol?: string;
}): string {
  const amt = opts.amount ? Number(opts.amount) : 0;
  if (amt > 0) {
    const params = new URLSearchParams();
    if (opts.chainId) params.set('chain', String(opts.chainId));
    params.set('to', opts.address);
    params.set('amount', String(amt));
    if (opts.tokenSymbol) params.set('token', opts.tokenSymbol);
    return `arzrail:pay?${params.toString()}`;
  }
  return opts.address;
}

export function parsePaymentQrPayload(rawText: string): ParsedQrPayload {
  const trimmed = rawText.trim();
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('arzrail:pay?') || lower.startsWith('chainrail:pay?')) {
    const prefixLen = lower.startsWith('arzrail:pay?') ? 'arzrail:pay?'.length : 'chainrail:pay?'.length;
    const qs = trimmed.slice(prefixLen);
    const params = new URLSearchParams(qs);
    const to = (params.get('to') || '').trim();
    const amount = params.get('amount') || undefined;
    const chainStr = params.get('chain');
    const token = params.get('token') || undefined;
    return {
      address: to,
      amount,
      chainId: chainStr ? Number(chainStr) : undefined,
      token,
      raw: trimmed,
    };
  }

  if (trimmed.toLowerCase().startsWith('ethereum:') || trimmed.toLowerCase().startsWith('tron:')) {
    const [, rest] = trimmed.split(':');
    const [addrPart, queryPart] = (rest || '').split('?');
    const cleanAddr = addrPart.split('@')[0].trim();
    const params = queryPart ? new URLSearchParams(queryPart) : null;
    return {
      address: cleanAddr,
      amount: params?.get('amount') || undefined,
      raw: trimmed,
    };
  }

  return {
    address: trimmed,
    raw: trimmed,
  };
}

interface QrCodeDisplayProps {
  value: string;
  size?: number;
  label?: string;
  fileName?: string;
  showActions?: boolean;
}

export const QrCodeDisplay: React.FC<QrCodeDisplayProps> = ({
  value,
  size = 180,
  label,
  fileName = 'arzrail-qr.png',
  showActions = true,
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl('');
      return;
    }
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  const handleCopy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="p-3 bg-white border border-slate-200 rounded-xl shadow-xs inline-flex items-center justify-center">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={label || 'QR Code'}
            style={{ width: size, height: size }}
            className="block rounded"
          />
        ) : (
          <div
            style={{ width: size, height: size }}
            className="flex items-center justify-center bg-slate-50 text-slate-400"
          >
            <QrCode className="w-8 h-8" />
          </div>
        )}
      </div>

      {label && (
        <div className="text-xs text-slate-500 text-center font-mono break-all max-w-xs">{label}</div>
      )}

      {showActions && dataUrl && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy URI'}
          </button>
          <a
            href={dataUrl}
            download={fileName}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" /> Save PNG
          </a>
        </div>
      )}
    </div>
  );
};

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (parsed: ParsedQrPayload) => void;
  expectedVmType?: VMType;
  accentColor?: string;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  onScan,
  expectedVmType = 'EVM',
  accentColor = '#1D4ED8',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualUri, setManualUri] = useState('');

  useEffect(() => {
    if (!isOpen) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    let rafId = 0;

    const releaseStream = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      setCameraActive(false);
    };

    const scanFrame = () => {
      if (stopped || document.hidden) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (w > 0 && h > 0) {
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const imgData = ctx.getImageData(0, 0, w, h);
            const code = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
            if (code && code.data) {
              const parsed = parsePaymentQrPayload(code.data);
              if (parsed.address) {
                stopped = true;
                releaseStream();
                onScan(parsed);
                onClose();
                return;
              }
            }
          }
        }
      }
      rafId = requestAnimationFrame(scanFrame);
    };

    const startCamera = async () => {
      if (stopped || document.hidden) return;
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Live camera unavailable in this browser context. Upload a QR image or paste below.');
        return;
      }
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped || document.hidden) {
          nextStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = nextStream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraActive(true);
          rafId = requestAnimationFrame(scanFrame);
        }
      } catch {
        setCameraError(
          'Camera permission blocked or no camera detected. Upload a QR image screenshot or paste a payment URI below.'
        );
        setCameraActive(false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        releaseStream();
      } else if (!stopped && !stream) {
        void startCamera();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    void startCamera();

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseStream();
    };
  }, [isOpen, onClose, onScan]);

  if (!isOpen) return null;

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, img.width, img.height);
        const decoded = jsQR(imgData.data, img.width, img.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (decoded && decoded.data) {
          onScan(parsePaymentQrPayload(decoded.data));
          onClose();
        } else {
          setCameraError('Could not detect a valid QR code in that image.');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUri.trim()) return;
    onScan(parsePaymentQrPayload(manualUri));
    setManualUri('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-slate-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Scan {expectedVmType === 'TRON' ? 'TRON (T...)' : 'EVM (0x...)'} Payment QR
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-square max-h-64 w-full flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />
            <canvas ref={canvasRef} className="hidden" />
            {cameraActive && (
              <div className="pointer-events-none absolute inset-8 border-2 border-white/70 rounded-xl" />
            )}
            {!cameraActive && (
              <div className="p-5 text-center text-xs text-slate-300 space-y-2">
                <Camera className="w-8 h-8 mx-auto text-slate-500" />
                <p>{cameraError || 'Starting rear camera...'}</p>
              </div>
            )}
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded-xl hover:bg-slate-100 cursor-pointer"
            >
              <ImageUp className="w-4 h-4" /> Decode QR from Image / Screenshot
            </button>
          </div>

          <form onSubmit={handleManualSubmit} className="pt-3 border-t border-slate-200 space-y-2">
            <label className="block text-xs font-medium text-slate-600">
              Or paste scanned address / ArzRail payment URI
            </label>
            <div className="flex gap-2">
              <input
                value={manualUri}
                onChange={(e) => setManualUri(e.target.value)}
                placeholder={expectedVmType === 'TRON' ? 'arzrail:pay?to=T...' : 'arzrail:pay?to=0x...'}
                className="flex-1 min-h-[44px] px-3 py-2 text-base sm:text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 transition-colors"
              />
              <button
                type="submit"
                className="px-4 min-h-[44px] text-xs font-semibold text-white rounded-lg cursor-pointer shrink-0"
                style={{ backgroundColor: accentColor }}
              >
                Apply
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
