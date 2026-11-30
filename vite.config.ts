import { defineConfig } from "vitest/config"
import { viteSingleFile } from "vite-plugin-singlefile"

export default defineConfig({
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    modulePreload: false,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
  },
})
