export function releaseUrl(value: string) {
  if (typeof value !== "string" || value.length > 2048 || !/^https:\/\/file\.openx\.huawei\.com(?::443)?\/[^?#\\\s]+$/.test(value))
    throw Error("Invalid OpenX attachment URL");
  const url = new URL(value);
  if (url.origin !== "https://file.openx.huawei.com" || url.username || url.password || url.pathname === "/")
    throw Error("Invalid OpenX attachment origin");
  return url;
}
