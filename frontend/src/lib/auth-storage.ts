const LEGACY_ACCESS_KEY = "securechat_access_token";
const LEGACY_REFRESH_KEY = "securechat_refresh_token";

let inMemoryAccessToken: string | null = null;

function clearLegacyLocalStorage(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(LEGACY_ACCESS_KEY);
  window.localStorage.removeItem(LEGACY_REFRESH_KEY);
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
  clearLegacyLocalStorage();
}

export function clearAccessToken(): void {
  inMemoryAccessToken = null;
  clearLegacyLocalStorage();
}
