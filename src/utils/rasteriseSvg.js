import { CHART_COLOURS } from "./chartTheme";
/**
 * PNG downloads, rasterised from the same SVG the SVG download writes.
 */

// The largest canvas every browser draws: iOS Safari stops at 16,777,216
// pixels in all, and others at 16,384 on a side. Past it the file is blank
// or fails, so a very tall image (a long table) takes fewer pixels.
const MAX_CANVAS_AREA = 4096 * 4096;
const MAX_CANVAS_SIDE = 16384;

/** The device pixel ratio for a width x height image: `scale`, or what fits a canvas. */
export function pngScale(width, height, scale = 2) {
  return Math.min(scale, MAX_CANVAS_SIDE / Math.max(width, height), Math.sqrt(MAX_CANVAS_AREA / (width * height)));
}

/**
 * Draw an SVG string onto a canvas and return it as a PNG blob.
 *
 * @param {string} svg - A standalone SVG document (images embedded as data
 *   URLs, as the export builders produce)
 * @param {number} width - The SVG's width in CSS pixels
 * @param {number} height - The SVG's height in CSS pixels
 * @param {number} [scale=2] - Device pixel ratio of the PNG, at most what a
 *   canvas holds (pngScale)
 * @returns {Promise<Blob>}
 */
export function svgToPngBlob(svg, width, height, scale = 2) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(
      new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
    );
    const image = new Image();
    const draw = () => {
      const canvas = document.createElement("canvas");
      const ratio = pngScale(width, height, scale);
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      const context = canvas.getContext("2d");
      context.fillStyle = CHART_COLOURS.surface;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("PNG encoding failed"))),
        "image/png",
      );
    };
    // Drawn once decoded, its embedded font (Inter) with it
    image.onload = () => {
      const decoded = typeof image.decode === "function" ? image.decode().catch(() => {}) : Promise.resolve();
      decoded.then(draw);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The SVG could not be drawn"));
    };
    image.src = url;
  });
}

/** Trigger a download of a blob. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Rasterise a built export SVG ({svg, width, height}) and download it as
 * `${filename}.png` at 2x (less for a very tall one: pngScale).
 */
export async function downloadSvgAsPng(built, filename, scale = 2) {
  if (!built) return false;
  const blob = await svgToPngBlob(built.svg, built.width, built.height, scale);
  downloadBlob(blob, `${filename}.png`);
  return true;
}
