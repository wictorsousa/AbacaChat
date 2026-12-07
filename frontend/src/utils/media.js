export const MAX_COMMUNITY_MEDIA_RAW_BYTES = 1400 * 1024; // ~1.4 MB bruto (~1.9 MB em Base64/JSON)
export const MAX_MESSAGE_FILE_RAW_BYTES = 1400 * 1024;

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo selecionado."));
    reader.readAsDataURL(file);
  });
}

export function detectImageMimeFromBase64(value) {
  if (!value || typeof value !== "string") return null;
  if (value.startsWith("data:image/")) {
    const end = value.indexOf(";");
    const mime = end > 5 ? value.slice(5, end).toLowerCase() : "image/png";
    return mime === "image/svg+xml" ? null : mime;
  }
  if (value.startsWith("/9j/")) return "image/jpeg";
  if (value.startsWith("iVBOR")) return "image/png";
  if (value.startsWith("R0lGO")) return "image/gif";
  if (value.startsWith("UklGR")) return "image/webp";
  return null;
}

export function isImageBase64(value) {
  return Boolean(detectImageMimeFromBase64(value));
}

export function isPdfBase64(value) {
  if (!value || typeof value !== "string") return false;
  return value.startsWith("JVBERi0") || value.startsWith("data:application/pdf");
}

export function base64ToImageSrc(value) {
  if (!value || typeof value !== "string") return "";
  if (value.startsWith("data:")) {
    return detectImageMimeFromBase64(value) ? value : "";
  }
  const mime = detectImageMimeFromBase64(value) || "image/png";
  return `data:${mime};base64,${value}`;
}

export function base64ToDownloadHref(value) {
  if (!value || typeof value !== "string") return "";
  if (value.startsWith("data:")) {
    if (value.toLowerCase().startsWith("data:image/svg+xml")) {
      return value.replace(/^data:image\/svg\+xml/i, "data:application/octet-stream");
    }
    return value;
  }
  if (isPdfBase64(value)) return `data:application/pdf;base64,${value}`;
  const imageMime = detectImageMimeFromBase64(value);
  if (imageMime) return `data:${imageMime};base64,${value}`;
  return `data:application/octet-stream;base64,${value}`;
}

export function base64ToBlobUrl(value) {
  if (!value || typeof value !== "string") return "";
  let mime = "application/octet-stream";
  let rawBase64 = value;

  if (value.startsWith("data:")) {
    const commaIdx = value.indexOf(",");
    if (commaIdx < 0) return "";
    const header = value.slice(5, commaIdx);
    const semiIdx = header.indexOf(";");
    const parsedMime = semiIdx >= 0 ? header.slice(0, semiIdx) : header;
    if (parsedMime && parsedMime.toLowerCase() !== "image/svg+xml") {
      mime = parsedMime;
    }
    rawBase64 = value.slice(commaIdx + 1);
  } else if (isPdfBase64(value)) {
    mime = "application/pdf";
  } else {
    const imageMime = detectImageMimeFromBase64(value);
    if (imageMime) mime = imageMime;
  }

  try {
    const binary = atob(rawBase64.replace(/\s+/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  } catch {
    return "";
  }
}

export function getDownloadFilename(value) {
  if (isPdfBase64(value)) return "documento.pdf";
  const imageMime = detectImageMimeFromBase64(value);
  if (imageMime === "image/jpeg") return "imagem.jpg";
  if (imageMime === "image/png") return "imagem.png";
  if (imageMime === "image/gif") return "imagem.gif";
  if (imageMime === "image/webp") return "imagem.webp";
  if (imageMime === "image/svg+xml") return "imagem.svg";
  return "anexo";
}
