/**
 * UPI settle-up helpers.
 * Strictly handles UPI ID (VPA) formatting, `upi://pay` URI generation,
 * optional UTR reference validation, and PNG download of a rendered QR SVG.
 * Never accepts or stores UPI PINs, bank account numbers, IFSCs, or card details.
 */

export const UPI_ID_REGEX = /^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,32}$/;
export const UPI_REF_REGEX = /^[a-zA-Z0-9._-]{4,36}$/;

export function normalizeUpiId(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidUpiId(raw: string): boolean {
  return UPI_ID_REGEX.test(normalizeUpiId(raw));
}

export function isValidUpiRef(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned) return true; // optional
  return UPI_REF_REGEX.test(cleaned);
}

/** Converts integer paise minor units to an exact decimal string ("1250.50"). */
export function minorToExactDecimal(amountMinor: number): string {
  const abs = Math.max(0, Math.round(amountMinor));
  const rupees = Math.floor(abs / 100);
  const paise = String(abs % 100).padStart(2, "0");
  return `${rupees}.${paise}`;
}

/** Builds a standard NPCI `upi://pay` deep link for QR encoding. */
export function buildUpiPayUri(opts: {
  pa: string;
  pn: string;
  amMinor: number;
  tn?: string;
}): string {
  const pa = normalizeUpiId(opts.pa);
  const pn = opts.pn.trim().slice(0, 60) || "Traveller";
  const am = minorToExactDecimal(opts.amMinor);
  const tn = (opts.tn ?? "Quorum trip settle-up").trim().slice(0, 50);

  const params = new URLSearchParams();
  params.set("pa", pa);
  params.set("pn", pn);
  params.set("am", am);
  params.set("cu", "INR");
  params.set("tn", tn);
  return `upi://pay?${params.toString()}`;
}

/** Renders a QR `<svg>` into a crisp white-padded PNG Blob (for Save or Share to UPI apps). */
export function qrSvgToPngBlob(svg: SVGSVGElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      const serializer = new XMLSerializer();
      const source = serializer.serializeToString(svg);
      const svgBlob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(svgBlob);

      const img = new Image();
      img.onload = () => {
        try {
          const size = 640;
          const pad = 48;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Canvas unavailable.");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, pad, pad, size - pad * 2, size - pad * 2);
          URL.revokeObjectURL(url);

          canvas.toBlob((blob) => {
            if (!blob) {
              reject(new Error("Couldn’t create the QR image."));
              return;
            }
            resolve(blob);
          }, "image/png");
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Couldn’t render the QR image."));
      };
      img.src = url;
    } catch (err) {
      reject(err);
    }
  });
}

/** Exports a rendered QR `<svg>` as a crisp white-padded PNG file download. */
export async function downloadQrSvgAsPng(svg: SVGSVGElement, filename: string): Promise<void> {
  const blob = await qrSvgToPngBlob(svg);
  const pngUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = pngUrl;
  link.download = filename.endsWith(".png") ? filename : `${filename}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
}
