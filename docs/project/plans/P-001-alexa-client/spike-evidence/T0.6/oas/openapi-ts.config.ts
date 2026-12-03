import { defineConfig } from '@hey-api/openapi-ts';

export default defineConfig({
  input: 'openapi.yaml',
  output: { path: 'out-hey' },
  plugins: ['@hey-api/typescript', 'zod'],
});
