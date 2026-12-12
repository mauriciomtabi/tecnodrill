import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Identificador desta versão (muda a cada publicação). O app compara com /version.json
// para avisar o usuário quando há versão nova (principalmente no iPhone, que não recarrega sozinho).
const APP_BUILD = String(Date.now());

const versionJson = (): Plugin => ({
  name: 'tecnodrill-version-json',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: APP_BUILD }) });
  }
});

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), versionJson()],
  define: {
    __APP_BUILD__: JSON.stringify(APP_BUILD)
  },
  server: {
    port: 3005,
    proxy: {
      '/api': {
        target: 'http://localhost:3002',
        changeOrigin: true
      }
    }
  }
});
