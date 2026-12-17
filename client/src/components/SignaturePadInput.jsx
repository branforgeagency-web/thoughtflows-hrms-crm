import React, { useEffect, useRef, useState } from 'react';
import { PenTool, Upload, Trash2, CheckCircle2, RotateCcw } from 'lucide-react';

const CANVAS_W = 480;
const CANVAS_H = 160;

/**
 * Student signature input supporting both:
 * 1) Drawing a digital signature directly on a canvas (mouse / touch / stylus)
 * 2) Uploading a signature image (normalized to a compact PNG data URL)
 */
export default function SignaturePadInput({ value = '', onChange, label = 'Student Signature', required = false }) {
  const [mode, setMode] = useState('draw'); // 'draw' | 'upload'
  const [hasDrawn, setHasDrawn] = useState(false);
  const [error, setError] = useState('');
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const fileInputRef = useRef(null);

  // If an existing signature is passed in (e.g. uploaded or pre-filled), draw it onto canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode !== 'draw') return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    if (!value) {
      setHasDrawn(false);
      return;
    }
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      const scale = Math.min(CANVAS_W / img.width, CANVAS_H / img.height, 1);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (CANVAS_W - w) / 2, (CANVAS_H - h) / 2, w, h);
      setHasDrawn(true);
    };
    img.src = value;
  }, [value, mode]);

  const pointOf = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_W,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_H
    };
  };

  const startDraw = (e) => {
    e.preventDefault();
    setError('');
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture?.(e.pointerId);
    const ctx = canvas.getContext('2d');
    const { x, y } = pointOf(e);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    drawingRef.current = true;
    setHasDrawn(true);
  };

  const moveDraw = (e) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { x, y } = pointOf(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endDraw = (e) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    onChange?.(canvas.toDataURL('image/png'));
  };

  const clearSignature = () => {
    setError('');
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    }
    setHasDrawn(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    onChange?.('');
  };

  const handleFileUpload = (e) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please upload a PNG, JPG, or WebP signature image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Signature image must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const off = document.createElement('canvas');
        off.width = CANVAS_W;
        off.height = CANVAS_H;
        const ctx = off.getContext('2d');
        const scale = Math.min(CANVAS_W / img.width, CANVAS_H / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (CANVAS_W - w) / 2, (CANVAS_H - h) / 2, w, h);
        onChange?.(off.toDataURL('image/png'));
      };
      img.onerror = () => setError('Could not read that image file.');
      img.src = reader.result;
    };
    reader.onerror = () => setError('Failed to load the selected file.');
    reader.readAsDataURL(file);
  };

  return (
    <div className="bg-slate-50/80 border border-slate-200 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-extrabold text-slate-800">
            {label}
            {required && <span className="text-rose-500 ml-0.5">*</span>}
          </span>
          {value ? (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
              <CheckCircle2 className="w-3 h-3" />
              Captured for PDF
            </span>
          ) : required ? (
            <span className="inline-flex items-center text-[10.5px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
              Required
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMode('draw')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer ${
              mode === 'draw'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <PenTool className="w-3 h-3" />
            Draw Signature
          </button>
          <button
            type="button"
            onClick={() => setMode('upload')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer ${
              mode === 'upload'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Upload className="w-3 h-3" />
            Upload Image
          </button>
          {(value || hasDrawn) && (
            <button
              type="button"
              onClick={clearSignature}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 flex items-center gap-1 cursor-pointer"
              title="Clear signature"
            >
              {mode === 'draw' ? <RotateCcw className="w-3 h-3" /> : <Trash2 className="w-3 h-3" />}
              Clear
            </button>
          )}
        </div>
      </div>

      {mode === 'draw' ? (
        <div className="space-y-1.5">
          <div className="relative bg-white border-2 border-dashed border-slate-300 rounded-xl overflow-hidden">
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              onPointerDown={startDraw}
              onPointerMove={moveDraw}
              onPointerUp={endDraw}
              onPointerCancel={endDraw}
              className="w-full h-32 sm:h-36 block cursor-crosshair touch-none"
            />
            {!hasDrawn && !value && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400 font-medium">
                Sign here using mouse, trackpad, or touch
              </div>
            )}
          </div>
          <p className="text-[10.5px] text-slate-500">
            Your digital signature will appear on both pages of the Registration Form PDF.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="flex flex-col items-center justify-center gap-2 bg-white border-2 border-dashed border-slate-300 hover:border-teal-500 rounded-xl p-4 cursor-pointer transition-colors">
            <Upload className="w-5 h-5 text-teal-600" />
            <span className="text-xs font-bold text-slate-700">
              {value ? 'Click to replace signature image' : 'Click to upload signature (PNG, JPG, WebP)'}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/jpg,image/webp"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
          {value && (
            <div className="bg-white border border-slate-200 rounded-xl p-2 flex items-center justify-center">
              <img src={value} alt="Student signature preview" className="max-h-24 w-auto object-contain" />
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="text-[11px] font-semibold text-rose-600">{error}</div>
      )}
    </div>
  );
}
