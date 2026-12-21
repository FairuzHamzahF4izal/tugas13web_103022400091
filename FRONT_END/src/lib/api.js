const API_URL = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, "")
  || (import.meta.env.DEV ? "http://localhost:3000" : "");
const KUNCI_TOKEN = "warung_token";

export const getToken = () => localStorage.getItem(KUNCI_TOKEN);
export const setToken = (token) => localStorage.setItem(KUNCI_TOKEN, token);
export const clearToken = () => localStorage.removeItem(KUNCI_TOKEN);

export class ApiError extends Error {
  constructor(message, status, kode) {
    super(message);
    this.status = status;
    this.kode = kode;
  }
}

export async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  const token = getToken();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      "Tidak dapat terhubung ke server. Pastikan backend sudah berjalan.",
      0,
    );
  }

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    let pesan = data?.message ?? `Terjadi kesalahan (HTTP ${res.status})`;
    if (Array.isArray(pesan)) pesan = pesan.join(", ");
    if (res.status === 401 && auth) clearToken();
    throw new ApiError(pesan, res.status, data?.kode);
  }
  return data;
}
