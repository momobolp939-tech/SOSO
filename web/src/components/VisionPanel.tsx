import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Eye, Loader2, RefreshCw, RotateCcw, Scan, Sparkles, Upload } from 'lucide-react';
import { api, imageUrl } from '@/lib/api';
import { useSosoStore } from '@/lib/store';
import type { VisionResult } from '@/types';

const CAPTURE_MAX_WIDTH = 768;

const IS_MOBILE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

/**
 * Chrome reports a dead camera as "timeout starting the video source" when
 * another app already owns the device. These are the real reasons, and each
 * one needs a different thing from the operator.
 */
function cameraError(err: unknown): { message: string; hint: string } {
  const name = err instanceof DOMException ? err.name : '';
  const raw = err instanceof Error ? err.message : String(err);

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return {
      message: 'Camera permission was denied.',
      hint: 'Click the camera icon in the address bar, allow it, then try again. On a phone you may need HTTPS — or use Upload a photo instead.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      message: 'No camera was found on this machine.',
      hint: 'Plug one in, or send him a photo from your phone instead — the upload button works without a camera.',
    };
  }
  if (name === 'NotReadableError' || name === 'AbortError' || /timeout|video source|starting/i.test(raw)) {
    return {
      message: 'The camera would not start — it is probably already in use.',
      hint: 'Close Zoom, Teams, OBS or any other tab using the camera, then press Start again. You can also upload a photo below.',
    };
  }
  if (name === 'OverconstrainedError') {
    return {
      message: 'This camera cannot use the resolution Soso asked for.',
      hint: 'Press Start again — Soso will fall back to a lower resolution.',
    };
  }
  return {
    message: raw || 'The camera would not start.',
    hint: 'Another app may be using it. You can upload a photo instead.',
  };
}

export function VisionPanel() {
  const [cameraOn, setCameraOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [autoScan, setAutoScan] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [result, setResult] = useState<VisionResult | null>(null);
  const [shot, setShot] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const busyRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const setPose = useSosoStore((s) => s.setPose);
  const refreshMemory = useSosoStore((s) => s.refreshMemory);
  const pushNotification = useSosoStore((s) => s.pushNotification);

  const stopCamera = useCallback((resetFacing?: boolean | MouseEvent) => {
    const shouldReset = typeof resetFacing === 'boolean' ? resetFacing : true;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
    setAutoScan(false);
    if (shouldReset) setFacingMode('user');
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCamera = async (attempt = 0, overrideFacingMode?: 'user' | 'environment') => {
    setError(null);
    setHint(null);
    setStarting(true);

    // Always let go of the old stream first — that alone fixes most
    // "video source" failures.
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    const facing = overrideFacingMode ?? facingMode;
    const attempts = [
      { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: facing },
      { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: facing },
      { facingMode: facing },
    ];

    try {
      const constraints = attempts[Math.min(attempt, attempts.length - 1)];
      const stream = await navigator.mediaDevices.getUserMedia({
        video: constraints,
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
      setStarting(false);
      setPose('scan');
    } catch (err) {
      const { message, hint: advice } = cameraError(err);

      // Retry once with a lower resolution before giving up.
      const isBusyDevice =
        err instanceof DOMException &&
        ['NotReadableError', 'AbortError', 'OverconstrainedError'].includes(err.name);

      if (isBusyDevice && attempt < attempts.length - 1) {
        setStarting(true);
        await new Promise((r) => setTimeout(r, 700));
        return startCamera(attempt + 1);
      }

      setStarting(false);
      setError(message);
      setHint(advice);
    }
  };

  const capture = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || busyRef.current) return;

    busyRef.current = true;
    setBusy(true);
    setPose('scan');

    try {
      const scale = Math.min(1, CAPTURE_MAX_WIDTH / video.videoWidth);
      const canvas = canvasRef.current ?? document.createElement('canvas');
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is not available');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      setShot(dataUrl);
      await identify(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyse the frame');
    } finally {
      busyRef.current = false;
      setBusy(false);
      setPose('idle');
    }
  }, [setPose]);

  /** Send an image to Soso — used by both the camera and a file upload. */
  const identify = useCallback(
    async (dataUrl: string) => {
      const observation = await api.vision(
        dataUrl,
        'What am I looking at? Identify the objects, brands, text and anything that could be turned into an opportunity.',
      );
      setResult(observation);
      refreshMemory();
      pushNotification({
        kind: 'observation',
        title: `Soso identified: ${observation.title}`,
        body: observation.content?.slice(0, 180) || 'New observation filed.',
      });
      return observation;
    },
    [pushNotification, refreshMemory],
  );

  /** Upload a photo when the camera will not start. */
  const uploadFile = async (file: File) => {
    setError(null);
    setHint(null);
    setBusy(true);
    setPose('scan');

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read that file'));
        reader.readAsDataURL(file);
      });

      // Downscale so it goes over the wire quickly.
      const scaled = await new Promise<string>((resolve) => {
        const image = new Image();
        image.onload = () => {
          const ratio = Math.min(1, CAPTURE_MAX_WIDTH / image.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(image.width * ratio);
          canvas.height = Math.round(image.height * ratio);
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(dataUrl);
          ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        image.onerror = () => resolve(dataUrl);
        image.src = dataUrl;
      });

      setShot(scaled);
      await identify(scaled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that image');
    } finally {
      setBusy(false);
      setPose('idle');
    }
  };

  useEffect(() => {
    if (!autoScan || !cameraOn) return;
    const timer = setInterval(() => {
      if (!busyRef.current) capture();
    }, 3000);
    return () => clearInterval(timer);
  }, [autoScan, cameraOn, capture]);

  return (
    <div className="flex flex-col h-full min-h-0 scroll-area">
      <div className="p-4 space-y-3">
        <div className="relative rounded-2xl overflow-hidden border hairline bg-black/40">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full aspect-[4/3] object-cover ${cameraOn ? '' : 'opacity-20'}`}
          />
          {!cameraOn && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[color:var(--text-faint)]">
              <CameraOff size={28} strokeWidth={1.5} />
              <span className="text-[11px] font-mono">camera is off</span>
            </div>
          )}
          {cameraOn && (
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between px-3 py-2 bg-gradient-to-t from-black/80 to-transparent">
              <span className="flex items-center gap-1.5 text-[10px] font-mono text-neon-400">
                <span className="w-1.5 h-1.5 rounded-full bg-blush animate-pulse" />
                LIVE
              </span>
              <button className="btn !py-1 !px-2.5 text-[11px]" onClick={capture} disabled={busy}>
                {busy ? <Loader2 size={12} className="animate-spin" /> : <Scan size={12} />}
                Identify
              </button>
            </div>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        <div className="flex flex-wrap gap-2">
          {!cameraOn ? (
            <>
              <button className="btn btn-primary" onClick={() => startCamera()} disabled={starting}>
                {starting ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
                {starting ? 'Starting…' : 'Turn on camera'}
              </button>
              <button
                className="btn"
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                title="Send him a photo instead of using the camera"
              >
                <Upload size={14} />
                Upload a photo
              </button>
              <input
                ref={fileRef}
                type="file"
                id="vision-file-upload"
                name="vision-file-upload"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadFile(file);
                  e.target.value = '';
                }}
              />
            </>
          ) : (
            <>
              <button className="btn" onClick={capture} disabled={busy}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />}
                Identify now
              </button>
              <button className="btn" onClick={() => stopCamera(true)}>
                <CameraOff size={14} />
                Stop
              </button>
              <button
                className="btn"
                onClick={() => {
                  const nextMode = facingMode === 'user' ? 'environment' : 'user';
                  setFacingMode(nextMode);
                  if (cameraOn) {
                    stopCamera(false);  // Don't reset facing mode
                    startCamera(0, nextMode);  // Pass new mode directly
                  }
                }}
                title={facingMode === 'user' ? 'Switch to back camera' : 'Switch to front camera'}
              >
                <RotateCcw size={14} />
                {facingMode === 'user' ? 'Back' : 'Front'}
              </button>
              <button
                className={`btn ${autoScan ? 'btn-active' : ''}`}
                onClick={() => setAutoScan((v) => !v)}
                title="Let Soso look every few seconds"
              >
                <RefreshCw size={14} className={autoScan ? 'animate-spin' : ''} />
                Auto-look
              </button>
              <button
                className="btn"
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                title="Send him a photo instead"
              >
                <Upload size={14} />
              </button>
            </>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-blush/25 bg-blush/10 px-3 py-2.5">
            <p className="text-[12px] text-blush/95">{error}</p>
            {hint && <p className="text-[11px] text-[color:var(--text-dim)] mt-1">{hint}</p>}
            <button className="btn !py-1 !px-2.5 text-[11px] mt-2" onClick={() => startCamera()}>
              Try again
            </button>
          </div>
        )}
      </div>

      {result && (
        <div className="px-4 pb-5 space-y-3">
          <div className="neon-panel-strong p-4 space-y-2">
            <div className="flex items-start gap-2">
              <Sparkles size={14} className="text-neon-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[color:var(--text)]">{result.title || 'Identified'}</p>
                <p className="text-[12px] leading-relaxed text-[color:var(--text-dim)] mt-1">
                  {result.content || ''}
                </p>
              </div>
            </div>

            {result.objects?.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {result.objects.map((object) => (
                  <span key={object} className="chip">
                    {object}
                  </span>
                ))}
              </div>
            )}

            {result.text && result.text.length > 0 && (
              <div className="pt-1">
                <p className="label mb-1">text found</p>
                {result.text.map((line) => (
                  <p key={line} className="text-[11px] font-mono text-neon-400/90">
                    “{line}”
                  </p>
                ))}
              </div>
            )}

            {result.questions && result.questions.length > 0 && (
              <div className="pt-1 border-t hairline">
                <p className="label mb-1.5">Soso is wondering about</p>
                <ul className="space-y-1">
                  {result.questions.map((question) => (
                    <li key={question} className="text-[11px] text-[color:var(--text-dim)] flex gap-1.5">
                      <span className="text-neon-400">›</span>
                      {question}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <span className="chip chip-muted">confidence {(result.confidence * 100).toFixed(0)}%</span>
              {result.id && (
                <a
                  className="chip chip-muted hover:text-neon-400"
                  href={imageUrl(result.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  saved frame
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {!result && !cameraOn && (
        <div className="px-6 pb-6 text-center">
          {IS_MOBILE && (
            <div className="rounded-xl border border-neon-500/30 bg-neon-500/10 px-4 py-3 mb-4">
              <p className="text-[11px] font-mono text-neon-400 mb-1">
                Phone camera needs HTTPS
              </p>
              <p className="text-[11px] text-[color:var(--text-dim)] leading-relaxed">
                Browsers block the camera on phones unless the page is served over HTTPS.
                Use <strong>Upload a photo</strong> below instead — it works everywhere.
              </p>
            </div>
          )}
          <p className="text-[11px] text-[color:var(--text-faint)] leading-relaxed">
            Point Soso at anything — a product, a shop, a plant, a machine, a bill. He names it, files it
            in memory, then goes off to the internet to work out how it could make you money.
          </p>
        </div>
      )}
    </div>
  );
}
