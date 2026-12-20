/** Reading colours from a picture in the browser, for the design import. */

/** What the AI reads well, and small enough to send quickly. */
const LONGEST_SIDE = 1568;

export const readImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That picture could not be opened"));
    img.src = src;
  });

function draw(img: HTMLImageElement, width: number, height: number, options?: CanvasRenderingContext2DSettings) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d", options);
  if (!g) throw new Error("This browser cannot read pictures");
  // See-through parts turn white, as they look on a page.
  g.fillStyle = "#fff";
  g.fillRect(0, 0, width, height);
  g.drawImage(img, 0, 0, width, height);
  return { canvas, g };
}

/** The picture as a JPEG data link, shrunk if it is large. */
export function shrink(img: HTMLImageElement) {
  const scale = Math.min(1, LONGEST_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  return draw(img, Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale)).canvas.toDataURL("image/jpeg", 0.85);
}

/** The main colours, most common first, leaving out near copies. */
export function paletteOf(img: HTMLImageElement, most = 8): string[] {
  const size = 72;
  const height = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * size) || size);
  const { data } = draw(img, size, height, { willReadFrequently: true }).g.getImageData(0, 0, size, height);
  const count = new Map<string, number>();
  for (let i = 0; i < data.length; i += 4) {
    // Round each channel to 32 steps, so shades of the same colour count together.
    const key = [data[i], data[i + 1], data[i + 2]].map((v) => (v & 0xf8) | 4).join(",");
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const picked: number[][] = [];
  for (const [key] of [...count].sort((a, b) => b[1] - a[1])) {
    const rgb = key.split(",").map(Number);
    if (picked.every((p) => p.reduce((n, v, i) => n + Math.abs(v - rgb[i]), 0) > 60)) picked.push(rgb);
    if (picked.length === most) break;
  }
  return picked.map((rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`);
}
