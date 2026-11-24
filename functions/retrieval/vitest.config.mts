import { defineConfig } from 'vitest/config';

// The copied specs use describe/it/expect as globals, as they do under the app's ng test.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
});
