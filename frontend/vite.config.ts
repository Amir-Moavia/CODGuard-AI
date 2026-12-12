import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';

function validateProductionApiUrl(configuredUrl: string | undefined): void {
  const value = configuredUrl?.trim();
  if (!value) return;

  let url: URL;
  try {
    url = new URL(value, 'https://codguard.invalid');
  } catch {
    throw new Error('VITE_API_BASE_URL must be an HTTPS URL or same-origin path for production builds.');
  }

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('VITE_API_BASE_URL must be an HTTPS URL or same-origin path for production builds.');
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (mode === 'production') {
    validateProductionApiUrl(env.VITE_API_BASE_URL);
  }

  return {
    plugins: [react(), tailwindcss()],
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
      restoreMocks: true,
      clearMocks: true,
    },
  };
});
