import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import {
  Camera,
  CameraOff,
  Flashlight,
  ImageUp,
  RefreshCw,
  X,
} from 'lucide-react';

interface CameraBarcodeScannerProps {
  onDetected: (barcodeValue: string) => void;
  onClose: () => void;
  continuous?: boolean;
  lastScanMessage?: string | null;
  title?: string;
}

interface NativeDetectedBarcode {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<NativeDetectedBarcode[]>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
}

function getNativeBarcodeDetector(): NativeBarcodeDetector | null {
  if (typeof window === 'undefined') return null;
  const DetectorCtor = (
    window as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor }
  ).BarcodeDetector;
  if (!DetectorCtor) return null;
  try {
    return new DetectorCtor({
      formats: ['code_128', 'code_39', 'ean_13', 'qr_code', 'codabar', 'itf'],
    });
  } catch {
    try {
      return new DetectorCtor();
    } catch {
      return null;
    }
  }
}

function buildDecodeHints() {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.EAN_13,
    BarcodeFormat.QR_CODE,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return hints;
}

function playScanBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // Ignore audio errors on restricted devices
  }
}

export function CameraBarcodeScanner({
  onDetected,
  onClose,
  continuous = false,
  lastScanMessage = null,
  title = 'كاميرا مسح كود بار دفتر المراسلة',
}: CameraBarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastScannedRef = useRef<{ value: string; time: number }>({ value: '', time: 0 });
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [imageScanError, setImageScanError] = useState<string | null>(null);
  const [scanningImage, setScanningImage] = useState(false);
  const [starting, setStarting] = useState(true);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const emitDetection = (rawValue: string, bypassCooldown = false) => {
    const text = rawValue.trim();
    if (!text) return;

    const now = Date.now();
    if (
      !bypassCooldown &&
      lastScannedRef.current.value === text &&
      now - lastScannedRef.current.time < 2500
    ) {
      return;
    }
    lastScannedRef.current = { value: text, time: now };

    playScanBeep();
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(100);
    }
    onDetectedRef.current(text);
  };

  useEffect(() => {
    let active = true;
    let nativeTimer: number | null = null;
    let nativeBusy = false;

    const reader = new BrowserMultiFormatReader(buildDecodeHints(), {
      delayBetweenScanAttempts: 120,
    });
    const nativeDetector = getNativeBarcodeDetector();

    async function startCamera() {
      setStarting(true);
      setCameraError(null);
      setImageScanError(null);
      setTorchOn(false);
      setTorchSupported(false);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'متصفح هذا الجهاز لا يدعم تشغيل الكاميرا المباشرة هنا. يمكنك التقاط صورة للكود بار أو استخدام الإدخال اليدوي.',
        );
        setStarting(false);
        return;
      }

      try {
        const videoEl = videoRef.current;
        if (!videoEl) return;

        const constraints: MediaStreamConstraints = selectedDeviceId
          ? {
              video: {
                deviceId: { exact: selectedDeviceId },
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              },
              audio: false,
            }
          : {
              video: {
                facingMode: { ideal: 'environment' },
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              },
              audio: false,
            };

        const controls = await reader.decodeFromConstraints(
          constraints,
          videoEl,
          (result) => {
            if (!active || !result) return;
            emitDetection(result.getText());
          },
        );

        if (!active) {
          controls.stop();
          return;
        }

        controlsRef.current = controls;
        setStarting(false);

        // Hybrid native BarcodeDetector loop for faster CODE_128 recognition on mobile
        if (nativeDetector) {
          nativeTimer = window.setInterval(async () => {
            if (!active || nativeBusy) return;
            if (!videoEl || videoEl.readyState < 2) return;
            nativeBusy = true;
            try {
              const detected = await nativeDetector.detect(videoEl);
              if (active && detected.length > 0 && detected[0].rawValue) {
                emitDetection(detected[0].rawValue);
              }
            } catch {
              // Ignore transient frame detection errors
            } finally {
              nativeBusy = false;
            }
          }, 180);
        }

        // Enable continuous autofocus if supported and detect torch + multiple cameras
        const stream = videoEl.srcObject as MediaStream | null;
        const track = stream?.getVideoTracks()?.[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as MediaTrackCapabilities & {
            torch?: boolean;
            focusMode?: string[];
          };
          if (caps.torch) {
            setTorchSupported(true);
          }
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            try {
              await track.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as unknown as MediaTrackConstraintSet],
              });
            } catch {
              // Continuous focus optional
            }
          }
        }

        try {
          const allDevices = await BrowserMultiFormatReader.listVideoInputDevices();
          if (active && allDevices.length > 0) {
            setDevices(allDevices);
          }
        } catch {
          // Device enumeration optional
        }
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('Permission') || msg.includes('NotAllowedError')) {
          setCameraError(
            'تم رفض إذن الكاميرا المباشرة. يرجى السماح بالوصول إلى الكاميرا أو استخدام خيار «مسح من صورة».',
          );
        } else if (msg.includes('NotFoundError') || msg.includes('Requested device not found')) {
          setCameraError(
            'لم يتم العثور على كاميرا متصلة. يمكنك رفع صورة كود بار دفتر المراسلة أو الإدخال اليدوي.',
          );
        } else {
          setCameraError(`تعذر تشغيل الكاميرا المباشرة: ${msg}`);
        }
        setStarting(false);
      }
    }

    void startCamera();

    return () => {
      active = false;
      if (nativeTimer !== null) {
        window.clearInterval(nativeTimer);
      }
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [selectedDeviceId]);

  const handleToggleTorch = async () => {
    const videoEl = videoRef.current;
    const stream = videoEl?.srcObject as MediaStream | null;
    const track = stream?.getVideoTracks()?.[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleCycleCamera = () => {
    if (devices.length < 2) return;
    const currentIdx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
    const nextIdx = (currentIdx + 1) % devices.length;
    setSelectedDeviceId(devices[nextIdx].deviceId);
  };

  const handleImageFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImageScanError(null);
    setScanningImage(true);
    const objectUrl = URL.createObjectURL(file);

    try {
      let decodedText = '';

      const nativeDetector = getNativeBarcodeDetector();
      if (nativeDetector) {
        try {
          const bitmap = await createImageBitmap(file);
          const found = await nativeDetector.detect(bitmap);
          bitmap.close();
          if (found.length > 0 && found[0].rawValue) {
            decodedText = found[0].rawValue.trim();
          }
        } catch {
          // Fallback to ZXing image decode below
        }
      }

      if (!decodedText) {
        const reader = new BrowserMultiFormatReader(buildDecodeHints());
        const res = await reader.decodeFromImageUrl(objectUrl);
        decodedText = res.getText().trim();
      }

      if (decodedText) {
        emitDetection(decodedText, true);
      } else {
        setImageScanError('لم يتم العثور على كود بار واضح في الصورة. يرجى تقريب الكاميرا وإعادة المحاولة.');
      }
    } catch {
      setImageScanError(
        'تعذر قراءة الكود بار من الصورة المحددة. تأكد من وضوح خطوط الكود بار وإضاءة الورقة.',
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
      setScanningImage(false);
    }
  };

  return (
    <div className="bg-slate-950 text-white rounded-xl overflow-hidden border border-slate-800">
      {/* Header Controls */}
      <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Camera className="w-4 h-4 text-blue-400 shrink-0" />
          <span>{title}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs font-medium transition-colors min-h-[36px] cursor-pointer whitespace-nowrap shrink-0">
            <ImageUp className="w-3.5 h-3.5 text-blue-300" />
            <span>{scanningImage ? 'جاري القراءة...' : 'مسح من صورة'}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={scanningImage}
              onChange={(e) => void handleImageFileScan(e)}
              className="hidden"
            />
          </label>

          {torchSupported && (
            <button
              type="button"
              onClick={handleToggleTorch}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors min-h-[36px] whitespace-nowrap shrink-0 ${
                torchOn
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
              aria-label="تشغيل الفلاش"
            >
              <Flashlight className="w-3.5 h-3.5" />
              <span>{torchOn ? 'إطفاء الفلاش' : 'فلاش'}</span>
            </button>
          )}

          {devices.length > 1 && (
            <button
              type="button"
              onClick={handleCycleCamera}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs font-medium min-h-[36px] whitespace-nowrap shrink-0"
              aria-label="تبديل الكاميرا"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تبديل الكاميرا</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-red-700 hover:text-white text-xs font-medium transition-colors min-h-[36px] whitespace-nowrap shrink-0"
            aria-label="إغلاق الكاميرا"
          >
            <X className="w-4 h-4" />
            <span>إغلاق</span>
          </button>
        </div>
      </div>

      {/* Camera Viewport */}
      <div className="relative aspect-[4/3] sm:aspect-video bg-black flex items-center justify-center overflow-hidden">
        {cameraError ? (
          <div className="p-6 text-center max-w-md space-y-3">
            <CameraOff className="w-9 h-9 text-red-400 mx-auto" />
            <p className="text-xs text-slate-200 leading-relaxed">{cameraError}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-600 cursor-pointer">
                <ImageUp className="w-4 h-4" />
                <span>{scanningImage ? 'جاري قراءة الصورة...' : 'التقاط أو اختيار صورة كود بار'}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={scanningImage}
                  onChange={(e) => void handleImageFileScan(e)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-slate-800 text-white text-xs font-medium hover:bg-slate-700"
              >
                الإدخال اليدوي
              </button>
            </div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
            />

            {/* Viewfinder Frame tailored for both Code-128 barcodes and QR codes */}
            <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6">
              <div className="w-full max-w-sm h-44 border-2 border-blue-400/90 rounded-xl relative bg-blue-500/5 shadow-[0_0_0_9999px_rgba(2,6,23,0.48)]">
                <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-red-500/80" />
              </div>
              <p className="mt-4 text-xs font-medium text-white bg-slate-950/85 px-3 py-1.5 rounded-md">
                {starting
                  ? 'جاري تشغيل كاميرا الهاتف...'
                  : continuous
                    ? 'وجّه الكاميرا نحو الكود بار أو رمز QR — تسجيل حضور تلقائي'
                    : 'ضع الكود بار أو رمز QR داخل الإطار'}
              </p>
            </div>
          </>
        )}
      </div>

      {imageScanError && (
        <div className="px-4 py-2.5 bg-red-950 border-t border-red-800 text-xs text-red-200 font-medium">
          {imageScanError}
        </div>
      )}

      {lastScanMessage && (
        <div className="px-4 py-2.5 bg-emerald-950 border-t border-emerald-800 text-xs text-emerald-200 font-medium">
          {lastScanMessage}
        </div>
      )}
    </div>
  );
}
