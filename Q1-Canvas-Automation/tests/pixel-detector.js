/**
 * Reusable HTML5 Canvas Pixel-Detection Engine.
 *
 * Uses requestAnimationFrame + CanvasRenderingContext2D.getImageData()
 * to detect:
 *  1. Initial gray loading state
 *  2. Transition to active non-gray rendered state
 *  3. Moving target centroid strictly from emerald/amber/purple pixel clusters
 *
 * Zero waitForTimeout() calls. Zero DOM visibility checks for canvas state.
 */

export const DEFAULT_PIXEL_CONFIG = {
  graySaturationThreshold: 12,
  grayMinLuma: 120,
  grayMaxLuma: 185,
  activeBackgroundBlueMin: 35,
  activeBackgroundRedMax: 35,
  targetMinGreen: 150,
  targetMaxRed: 70,
  timeoutMs: 12000,
  maxPollingDurationMs: 12000,
  sampleStride: 6
};

/**
 * Samples the canvas once and classifies whether it is in the gray LOADING state
 * or the ACTIVE rendered state, plus returns average RGB telemetry.
 */
export async function inspectCanvasPixels(page, selector = '#telemetry-canvas', config = {}) {
  const cfg = { ...DEFAULT_PIXEL_CONFIG, ...config };
  return page.evaluate(({ sel, c }) => {
    const canvas = document.querySelector(sel);
    if (!canvas) {
      return { found: false, state: 'MISSING', sampleCount: 0 };
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;

    let grayPixels = 0;
    let activeBgPixels = 0;
    let targetPixels = 0;
    let sumX = 0;
    let sumY = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;

    const stride = c.sampleStride;
    for (let y = 0; y < height; y += stride) {
      for (let x = 0; x < width; x += stride) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        sumR += r;
        sumG += g;
        sumB += b;
        count += 1;

        const maxCh = Math.max(r, g, b);
        const minCh = Math.min(r, g, b);
        const saturation = maxCh - minCh;
        const luma = (r + g + b) / 3;

        if (saturation <= c.graySaturationThreshold && luma >= c.grayMinLuma && luma <= c.grayMaxLuma) {
          grayPixels += 1;
        }
        if (b >= c.activeBackgroundBlueMin && r <= c.activeBackgroundRedMax) {
          activeBgPixels += 1;
        }
        // Emerald active target (16, 185, 129) or hover amber (245, 158, 11)
        const isEmerald = g >= c.targetMinGreen && r <= c.targetMaxRed && b >= 100;
        const isAmber = r >= 220 && g >= 135 && b <= 45;
        if (isEmerald || isAmber) {
          targetPixels += 1;
          sumX += x;
          sumY += y;
        }
      }
    }

    const grayRatio = count > 0 ? grayPixels / count : 0;
    const activeBgRatio = count > 0 ? activeBgPixels / count : 0;
    let state = 'UNKNOWN';
    if (grayRatio >= 0.75) {
      state = 'LOADING_GRAY';
    } else if (activeBgRatio >= 0.45 && targetPixels >= 2) {
      state = 'ACTIVE';
    }

    const target = targetPixels > 0
      ? { x: Math.round(sumX / targetPixels), y: Math.round(sumY / targetPixels), pixels: targetPixels }
      : null;

    return {
      found: true,
      state,
      grayRatio: Number(grayRatio.toFixed(3)),
      activeBgRatio: Number(activeBgRatio.toFixed(3)),
      avgRgb: count > 0 ? [Math.round(sumR / count), Math.round(sumG / count), Math.round(sumB / count)] : [0, 0, 0],
      target,
      sampleCount: count
    };
  }, { sel: selector, c: cfg });
}

/**
 * Uses an embedded requestAnimationFrame loop inside the browser to wait until
 * the Canvas transitions from the gray loading threshold to the ACTIVE state
 * with a detectable graphical target centroid.
 */
export async function waitForCanvasActiveState(page, selector = '#telemetry-canvas', config = {}) {
  const cfg = { ...DEFAULT_PIXEL_CONFIG, ...config };
  const effectiveTimeout = Math.min(cfg.timeoutMs, cfg.maxPollingDurationMs);

  return page.evaluate(({ sel, c, timeoutMs }) => {
    return new Promise((resolve, reject) => {
      const startTime = performance.now();
      let framesChecked = 0;

      function pollFrame() {
        framesChecked += 1;
        const elapsed = performance.now() - startTime;
        const canvas = document.querySelector(sel);

        if (canvas) {
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          const { width, height } = canvas;
          const data = ctx.getImageData(0, 0, width, height).data;

          let activeBgPixels = 0;
          let targetPixels = 0;
          let sumX = 0;
          let sumY = 0;
          let count = 0;

          const stride = c.sampleStride;
          for (let y = 0; y < height; y += stride) {
            for (let x = 0; x < width; x += stride) {
              const idx = (y * width + x) * 4;
              const r = data[idx];
              const g = data[idx + 1];
              const b = data[idx + 2];
              count += 1;

              if (b >= c.activeBackgroundBlueMin && r <= c.activeBackgroundRedMax) {
                activeBgPixels += 1;
              }
              const isEmerald = g >= c.targetMinGreen && r <= c.targetMaxRed && b >= 100;
              const isAmber = r >= 220 && g >= 135 && b <= 45;
              if (isEmerald || isAmber) {
                targetPixels += 1;
                sumX += x;
                sumY += y;
              }
            }
          }

          const activeBgRatio = count > 0 ? activeBgPixels / count : 0;
          if (activeBgRatio >= 0.45 && targetPixels >= 2) {
            const rect = canvas.getBoundingClientRect();
            const scaleX = rect.width / width;
            const scaleY = rect.height / height;
            const cx = sumX / targetPixels;
            const cy = sumY / targetPixels;
            resolve({
              state: 'ACTIVE',
              framesChecked,
              elapsedMs: Number(elapsed.toFixed(2)),
              activeBgRatio: Number(activeBgRatio.toFixed(3)),
              targetCanvas: { x: Math.round(cx), y: Math.round(cy), pixels: targetPixels },
              targetViewport: {
                x: Math.round(rect.left + cx * scaleX),
                y: Math.round(rect.top + cy * scaleY)
              }
            });
            return;
          }
        }

        if (elapsed >= timeoutMs) {
          reject(new Error(`Pixel detector timed out after ${elapsed.toFixed(1)}ms (${framesChecked} rAF frames) waiting for ACTIVE state`));
          return;
        }
        requestAnimationFrame(pollFrame);
      }

      requestAnimationFrame(pollFrame);
    });
  }, { sel: selector, c: cfg, timeoutMs: effectiveTimeout });
}
