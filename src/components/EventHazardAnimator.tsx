import { useEffect, useRef } from 'react';

export type HazardAnimationMode =
  | 'earthquake'
  | 'tsunami'
  | 'cyclone'
  | 'volcano'
  | 'rogue_wave';

interface EventHazardAnimatorProps {
  mode: HazardAnimationMode;
  intensity?: number; // e.g., earthquake magnitude 4..9, Hs meters, wind kt
  secondaryMetric?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Lightweight 60fps Canvas micro-visualiser for geophysical & oceanographic hazards:
 *  - earthquake : expanding concentric P-wave & S-wave propagation + live scrolling seismogram
 *  - tsunami    : deep-ocean wave train shoaling over a continental shelf into a coastal crest
 *  - cyclone    : rotating spiral eyewall wind bands + pressure core
 *  - volcano    : glowing magma conduit + pulsing rising ash/pyroclastic plume
 *  - rogue_wave : opposing ocean current + cross-swell superposition forming an episodic Hmax >= 2*Hs crest
 *
 * Automatically respects `prefers-reduced-motion` and pauses when tab is hidden.
 */
export function EventHazardAnimator({
  mode,
  intensity = 5.5,
  secondaryMetric,
  compact = false,
  className = '',
}: EventHazardAnimatorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let startTime = performance.now();

    const drawFrame = (elapsedSec: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width || 360));
      const h = Math.max(92, Math.floor(rect.height || (compact ? 104 : 132)));

      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep telemetry backdrop
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, '#040a18');
      bgGrad.addColorStop(1, '#081428');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Subtle telemetry grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 24; gx < w; gx += 32) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 20; gy < h; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      if (mode === 'earthquake') {
        const mag = Math.max(3.5, Math.min(9.2, intensity));
        const ampScale = Math.min(1, (mag - 3.0) / 5.5);
        const cx = w * 0.24;
        const cy = h * 0.54;
        const maxR = Math.min(w * 0.21, h * 0.44);

        // Concentric P-waves (fast amber) & S-waves (intense rose)
        for (let i = 0; i < 3; i++) {
          const p = (elapsedSec * 0.55 + i / 3) % 1;
          const rP = 5 + p * maxR;
          ctx.beginPath();
          ctx.arc(cx, cy, rP, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(251, 191, 36, ${(1 - p) * 0.72})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();

          const s = (elapsedSec * 0.34 + i / 3) % 1;
          const rS = 4 + s * (maxR * 0.78);
          ctx.beginPath();
          ctx.arc(cx, cy, rS, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(244, 63, 94, ${(1 - s) * 0.88})`;
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }

        // Epicenter glowing core
        ctx.beginPath();
        ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fb7185';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Live scrolling seismogram on the right side
        const traceLeft = w * 0.45;
        const traceRight = w - 12;
        const traceMidY = h * 0.54;
        const traceW = traceRight - traceLeft;

        // Baseline
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.beginPath();
        ctx.moveTo(traceLeft, traceMidY);
        ctx.lineTo(traceRight, traceMidY);
        ctx.stroke();

        ctx.beginPath();
        for (let px = 0; px <= traceW; px += 2) {
          const u = px / traceW;
          const tWave = u * 18 - elapsedSec * 5.2;
          // Burst packet envelope simulating P-wave arrival followed by larger S-wave packet
          const cycle = (u - (elapsedSec * 0.28) % 1 + 1) % 1;
          const pEnv = Math.exp(-Math.pow((cycle - 0.25) / 0.08, 2)) * 0.45;
          const sEnv = Math.exp(-Math.pow((cycle - 0.58) / 0.14, 2)) * (0.65 + 0.35 * ampScale);
          const env = 0.08 + pEnv + sEnv;
          const yOff =
            (Math.sin(tWave * 2.9) * 0.65 + Math.sin(tWave * 7.1) * 0.35) *
            env *
            (h * 0.34);
          const x = traceLeft + px;
          const y = traceMidY + yOff;
          if (px === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 1.75;
        ctx.stroke();

        // Labels
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(251, 191, 36, 0.92)';
        ctx.fillText('ONDES P / S', 10, 15);
        ctx.fillStyle = 'rgba(251, 113, 133, 0.95)';
        ctx.fillText(`SISMOG. M${mag.toFixed(1)}`, traceLeft, 15);
      } else if (mode === 'tsunami') {
        const seaBaseY = h * 0.56;
        // Sloping continental shelf bathymetry rising towards the right coast
        ctx.beginPath();
        ctx.moveTo(0, h);
        ctx.lineTo(0, h * 0.88);
        ctx.bezierCurveTo(w * 0.45, h * 0.86, w * 0.66, h * 0.72, w * 0.88, h * 0.5);
        ctx.lineTo(w, h * 0.44);
        ctx.lineTo(w, h);
        ctx.closePath();
        const shelfGrad = ctx.createLinearGradient(0, h * 0.44, 0, h);
        shelfGrad.addColorStop(0, '#1e293b');
        shelfGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = shelfGrad;
        ctx.fill();

        // Propagating shoaling tsunami wave train (amplitude increases as depth decreases)
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 2) {
          const u = x / w;
          const shoalingGain = 1 + Math.pow(Math.max(0, u - 0.35), 1.7) * 3.8;
          // Wave compresses (shorter wavelength) and rises as it nears shore
          const phase = u * (11 + u * 6.5) - elapsedSec * 2.8;
          const wave1 = Math.sin(phase) * (5.5 * shoalingGain);
          const wave2 = Math.sin(phase * 1.9 + 1.1) * (1.8 * shoalingGain);
          const y = Math.min(h * 0.82, seaBaseY - wave1 - wave2);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        const oceanGrad = ctx.createLinearGradient(0, h * 0.2, 0, h);
        oceanGrad.addColorStop(0, 'rgba(34, 211, 238, 0.65)');
        oceanGrad.addColorStop(0.55, 'rgba(2, 132, 199, 0.38)');
        oceanGrad.addColorStop(1, 'rgba(12, 74, 110, 0.2)');
        ctx.fillStyle = oceanGrad;
        ctx.fill();

        // Bright crest highlight stroke
        ctx.beginPath();
        for (let x = 0; x <= w; x += 2) {
          const u = x / w;
          const shoalingGain = 1 + Math.pow(Math.max(0, u - 0.35), 1.7) * 3.8;
          const phase = u * (11 + u * 6.5) - elapsedSec * 2.8;
          const wave1 = Math.sin(phase) * (5.5 * shoalingGain);
          const wave2 = Math.sin(phase * 1.9 + 1.1) * (1.8 * shoalingGain);
          const y = Math.min(h * 0.82, seaBaseY - wave1 - wave2);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Animated direction chevrons showing 700-800 km/h deep-ocean propagation
        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#67e8f9';
        ctx.fillText('PROPAGATION TSUNAMI · ~750 km/h', 10, 15);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
        ctx.fillText('AMPLIFICATION CÔTIÈRE', w - 134, 15);
      } else if (mode === 'rogue_wave') {
        const hs = Math.max(1.2, Math.min(12, intensity));
        const seaMidY = h * 0.6;
        // Rogue crest builds & peaks cyclically in the center via constructive interference
        const envelope = 0.55 + 0.45 * Math.sin(elapsedSec * 1.35);

        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 2) {
          const u = x / w;
          const swell = Math.sin(u * 14 - elapsedSec * 2.6) * 7.5;
          const windSea = Math.sin(u * 29 - elapsedSec * 4.2 + 0.7) * 3.2;
          // Focused solitary Benjamin-Feir rogue crest centered near u = 0.56
          const distFromPeak = (u - 0.56) / 0.085;
          const roguePacket =
            Math.exp(-distFromPeak * distFromPeak) * (24 + Math.min(14, hs * 1.6)) * envelope;
          const trough =
            (Math.exp(-Math.pow((u - 0.41) / 0.06, 2)) +
              Math.exp(-Math.pow((u - 0.71) / 0.06, 2))) *
            10 *
            envelope;
          const y = seaMidY - swell - windSea - roguePacket + trough;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        const rwGrad = ctx.createLinearGradient(0, h * 0.14, 0, h);
        rwGrad.addColorStop(0, 'rgba(56, 189, 248, 0.78)');
        rwGrad.addColorStop(0.5, 'rgba(3, 105, 161, 0.45)');
        rwGrad.addColorStop(1, 'rgba(15, 23, 42, 0.85)');
        ctx.fillStyle = rwGrad;
        ctx.fill();

        // Crest foam line
        ctx.beginPath();
        for (let x = 0; x <= w; x += 2) {
          const u = x / w;
          const swell = Math.sin(u * 14 - elapsedSec * 2.6) * 7.5;
          const windSea = Math.sin(u * 29 - elapsedSec * 4.2 + 0.7) * 3.2;
          const distFromPeak = (u - 0.56) / 0.085;
          const roguePacket =
            Math.exp(-distFromPeak * distFromPeak) * (24 + Math.min(14, hs * 1.6)) * envelope;
          const trough =
            (Math.exp(-Math.pow((u - 0.41) / 0.06, 2)) +
              Math.exp(-Math.pow((u - 0.71) / 0.06, 2))) *
            10 *
            envelope;
          const y = seaMidY - swell - windSea - roguePacket + trough;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineWidth = 2.1;
        ctx.stroke();

        // Opposing ocean current vector arrow below the surface
        const arrowShift = ((elapsedSec * 46) % 64);
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.85)';
        ctx.lineWidth = 1.6;
        for (let ax = w - 20 - arrowShift; ax > 24; ax -= 64) {
          ctx.beginPath();
          ctx.moveTo(ax, h - 14);
          ctx.lineTo(ax - 22, h - 14);
          ctx.lineTo(ax - 16, h - 18);
          ctx.moveTo(ax - 22, h - 14);
          ctx.lineTo(ax - 16, h - 10);
          ctx.stroke();
        }

        // Reference dashed 2xHs threshold line
        const threshY = seaMidY - 22;
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(8, threshY);
        ctx.lineTo(w - 8, threshY);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#fda4af';
        ctx.fillText(`SEUIL SCÉLÉRATE (2×Hs ≈ ${(hs * 2).toFixed(1)}m)`, 10, 15);
        ctx.fillStyle = '#7dd3fc';
        ctx.fillText('← COURANT OPPOSÉ', w - 118, h - 6);
      } else if (mode === 'cyclone') {
        const cx = w * 0.5;
        const cy = h * 0.53;
        const baseR = Math.min(w, h) * 0.38;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-elapsedSec * 1.25);

        for (let arm = 0; arm < 4; arm++) {
          ctx.beginPath();
          const armAngle = (arm * Math.PI) / 2;
          for (let step = 0; step <= 42; step++) {
            const t = step / 42;
            const r = 7 + t * baseR;
            const theta = armAngle + t * 2.9;
            const x = Math.cos(theta) * r;
            const y = Math.sin(theta) * r * 0.78;
            if (step === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = arm % 2 === 0 ? 'rgba(192, 132, 252, 0.85)' : 'rgba(56, 189, 248, 0.72)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
        ctx.restore();

        // Calm eye center
        ctx.beginPath();
        ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = '#040a18';
        ctx.fill();
        ctx.strokeStyle = '#e879f9';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#e879f9';
        ctx.fillText('VORTEX CYCLONIQUE · MUR DE L’ŒIL', 10, 15);
      } else {
        // Volcano thermal & ash plume pulse
        const cx = w * 0.5;
        const baseY = h - 4;
        const peakY = h * 0.56;

        // Rising pulsing ash & magma particles
        for (let i = 0; i < 16; i++) {
          const p = (elapsedSec * 0.48 + i / 16) % 1;
          const py = peakY - p * (peakY - 14);
          const spread = Math.sin(i * 2.1 + elapsedSec * 1.4) * (6 + p * 34);
          const r = 4 + p * 11;
          ctx.beginPath();
          ctx.arc(cx + spread, py, r, 0, Math.PI * 2);
          ctx.fillStyle =
            p < 0.35
              ? `rgba(249, 115, 22, ${(1 - p) * 0.85})`
              : `rgba(148, 163, 184, ${(1 - p) * 0.55})`;
          ctx.fill();
        }

        // Volcanic cone silhouette
        ctx.beginPath();
        ctx.moveTo(cx - 56, baseY);
        ctx.lineTo(cx - 10, peakY);
        ctx.lineTo(cx + 10, peakY);
        ctx.lineTo(cx + 56, baseY);
        ctx.closePath();
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Magma crater glow
        ctx.beginPath();
        ctx.ellipse(cx, peakY + 1, 9, 3.2, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#fb923c';
        ctx.fill();

        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = '#fb923c';
        ctx.fillText('PANACHE VOLCANIQUE · ACTIVITÉ THERMIQUE', 10, 15);
      }

      if (secondaryMetric) {
        ctx.font = '500 9px "JetBrains Mono", monospace';
        ctx.fillStyle = 'rgba(203, 213, 225, 0.85)';
        ctx.fillText(secondaryMetric, 10, h - 6);
      }

      ctx.restore();
    };

    if (reducedMotion) {
      drawFrame(1.4);
      return;
    }

    const tick = (now: number) => {
      if (document.visibilityState === 'visible') {
        drawFrame((now - startTime) / 1000);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [mode, intensity, secondaryMetric, compact]);

  return (
    <div
      data-testid={`hazard-animator-${mode}`}
      className={`rounded-xl overflow-hidden border border-white/10 bg-[#040a18] ${className}`}
    >
      <canvas
        ref={canvasRef}
        className={`w-full block ${compact ? 'h-[104px]' : 'h-[128px]'}`}
        aria-label={`Animation physique en temps réel : ${mode}`}
      />
    </div>
  );
}
