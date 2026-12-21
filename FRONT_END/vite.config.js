import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig(({ command, mode }) => {
  if (command === "build" && mode === "production") {
    const url = loadEnv(mode, ".", "VITE_").VITE_API_URL?.trim();
    if (!url || !/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(url)) {
      throw new Error("Isi VITE_API_URL dengan origin HTTPS backend production");
    }
  }
  return { plugins: [tailwindcss()] };
});
