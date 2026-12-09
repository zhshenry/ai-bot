export const feedbackImageLimit = 5;
export const feedbackImageBytes = 5 * 1024 * 1024;

export function feedbackImageType(data) {
  if (!(data instanceof Uint8Array)) return undefined;
  if (data.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => data[index] === value)) return "image/png";
  if (data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255) return "image/jpeg";
  if (data.length >= 6 && (String.fromCharCode(...data.slice(0, 6)) === "GIF89a" || String.fromCharCode(...data.slice(0, 6)) === "GIF87a")) return "image/gif";
  if (data.length >= 12 && String.fromCharCode(...data.slice(0, 4)) === "RIFF" && String.fromCharCode(...data.slice(8, 12)) === "WEBP") return "image/webp";
  return undefined;
}

export function feedbackImageProblem(data, count = 0) {
  if (count >= feedbackImageLimit) return "count";
  if (!(data instanceof Uint8Array) || !data.length) return "empty";
  if (data.length > feedbackImageBytes) return "size";
  if (!feedbackImageType(data)) return "type";
  return undefined;
}

export function feedbackImageName(index, type) {
  const extension = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" }[type];
  if (!Number.isInteger(index) || index < 0 || index >= feedbackImageLimit || !extension) throw new Error("feedback.imageInvalid");
  return `${String(index + 1).padStart(2, "0")}.${extension}`;
}
