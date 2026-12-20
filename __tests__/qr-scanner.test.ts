/**
 * QR code scanner tests to verify generated QR codes are readable
 */
import { generateQR } from "../src/popup/qr-generator.js";
import jsQR from "jsqr";

/**
 * Parse SVG and extract QR code matrix as image data for jsQR scanning.
 * @param svgString - The SVG string to parse.
 * @returns Image data object or null if parsing fails.
 */
function svgToImageData(
  svgString: string,
): { data: Uint8ClampedArray; width: number; height: number } | null {
  const widthMatch = svgString.match(/width="(\d+)"/);
  const heightMatch = svgString.match(/height="(\d+)"/);
  if (!widthMatch || !heightMatch) return null;

  const width = parseInt(widthMatch[1], 10);
  const height = parseInt(heightMatch[1], 10);

  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);

  /** Rasterize filled modules and rounded marker outlines at pixel centers. */
  for (const [rect] of svgString.matchAll(/<rect x="[^>]+>/g)) {
    const attributes = Object.fromEntries(
      Array.from(rect.matchAll(/([a-z-]+)="(\d+)"/g), ([, key, value]) => [
        key,
        Number(value),
      ]),
    );
    const half = attributes.width / 2;
    const radius = attributes.rx ?? 0;
    const stroke = (attributes["stroke-width"] ?? 0) / 2;
    const cx = attributes.x + half;
    const cy = attributes.y + half;
    const extent = half + stroke;
    for (let y = -extent; y < extent; y++) {
      for (let x = -extent; x < extent; x++) {
        const dx = Math.abs(x + 0.5) - half + radius;
        const dy = Math.abs(y + 0.5) - half + radius;
        const distance =
          Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) +
          Math.min(Math.max(dx, dy), 0) -
          radius;
        if (stroke ? Math.abs(distance) <= stroke : distance <= 0) {
          const index = ((cy + y) * width + cx + x) * 4;
          pixels.fill(0, index, index + 3);
        }
      }
    }
  }

  const circles = /<circle cx="(\d+)" cy="(\d+)" r="(\d+)" fill="#000"\/>/g;
  for (const match of svgString.matchAll(circles)) {
    const [, cx, cy, radius] = match.map(Number);
    for (let y = cy - radius; y < cy + radius; y++) {
      for (let x = cx - radius; x < cx + radius; x++) {
        if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= radius) {
          const index = (y * width + x) * 4;
          pixels.fill(0, index, index + 3);
        }
      }
    }
  }

  return { data: pixels, width, height };
}

describe("QR Code Scanner", () => {
  it("should render circles by default and still scan explicit squares", () => {
    const url = "https://example.com";
    expect(generateQR(url)).toBe(generateQR(url, { shape: "circle" }));
    const svg = generateQR(url);
    expect(svg).toContain("<circle ");
    expect(svg.match(/rx="12" fill="none"/g)).toHaveLength(3);
    expect(svg.match(/rx="8" fill="#000"/g)).toHaveLength(3);
    const image = svgToImageData(svg)!;
    expect(jsQR(image.data, image.width, image.height)?.data).toBe(url);
    const squares = svgToImageData(generateQR(url, { shape: "square" }))!;
    expect(jsQR(squares.data, squares.width, squares.height)?.data).toBe(url);
    expect(generateQR(url, { shape: "circle", dark: true })).toContain(
      'r="4" fill="#fff"/>',
    );
  });

  // Test URLs from bug reports
  const bugReportUrls = [
    "https://storage.googleapis.com/istories/stories/2024/07/17/kopii-amerikanskikh-bespilotnikov-dlya-rossii/index.html",
    "https://www.barnimerland.de/de/bewegbar/wasser/anbieter/artikel-stand-up-paddle-verleih-werbellinkanal.html",
    "https://meduza.io/news/2026/02/27/v-metro-berlina-poyavilis-plakaty-na-russkom-ey-imey-hot-kaplyu-uvazheniya-mudak-sdelay-telefon-potishe-nikto-ne-znaet-kto-eto-sdelal",
    "https://zmiytngcxwzrxqwo.x3w8z5k9.live/feature/2026/11/24/hellou-darknes-may-old-frend-u-meduzy-poyavilas-temnaya-tema?utm_source=meduza&utm_medium=top_banner&utm_campaign=Nov26&utm_id=darkthemeall",
  ];

  bugReportUrls.forEach((url) => {
    it(`should generate scannable QR code for: ${url.substring(0, 50)}...`, () => {
      const svg = generateQR(url);
      const imageData = svgToImageData(svg);

      expect(imageData).not.toBeNull();
      if (!imageData) return;

      const result = jsQR(imageData.data, imageData.width, imageData.height);

      expect(result).not.toBeNull();
      expect(result?.data).toBe(url);
    });
  });

  it.each([
    [192, 8],
    [193, 9],
    [230, 9],
    [231, 10],
    [271, 10],
    [272, 11],
    [1841, 32],
    [2953, 40],
  ])("should scan a %i-byte payload using version %i", (byteCount, version) => {
    const text = "https://example.com/?q=".padEnd(byteCount, "abc123");
    const imageData = svgToImageData(generateQR(text));

    expect(imageData).not.toBeNull();
    if (!imageData) return;
    expect(imageData.width / 8 - 8).toBe(version * 4 + 17);
    expect(jsQR(imageData.data, imageData.width, imageData.height)?.data).toBe(
      text,
    );
  });

  it("should reject payloads exceeding the capacity of version 40", () => {
    expect(() => generateQR("a".repeat(2954))).toThrow(
      "Data too long for QR code",
    );
  });

  it("should scan a simple URL", () => {
    const url = "https://example.com";
    const svg = generateQR(url);
    const imageData = svgToImageData(svg);

    expect(imageData).not.toBeNull();
    if (!imageData) return;

    const result = jsQR(imageData.data, imageData.width, imageData.height);
    expect(result).not.toBeNull();
    expect(result?.data).toBe(url);
  });

  it("should scan QR codes of various sizes", () => {
    const testCases = [
      "A", // Shortest possible
      "Hello World", // Simple text
      "https://example.com/path?query=value&foo=bar", // URL with params
      "The quick brown fox jumps over the lazy dog. 1234567890", // Longer text
    ];

    for (const text of testCases) {
      const svg = generateQR(text);
      const imageData = svgToImageData(svg);

      expect(imageData).not.toBeNull();
      if (!imageData) continue;

      const result = jsQR(imageData.data, imageData.width, imageData.height);
      expect(result).not.toBeNull();
      expect(result?.data).toBe(text);
    }
  });
});
