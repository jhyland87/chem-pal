import reactSWC from '@vitejs/plugin-react-swc';
import path from 'node:path';
import graphqlLoader from 'vite-plugin-graphql-loader';
import { defineConfig } from 'vitest/config';
import pkg from '../package.json' with { type: 'json' };
import { buildDefines } from '../tools/buildDefines.js';

export default defineConfig({
  // graphqlLoader mirrors vite.config.ts so `.gql` imports (e.g. the Wix query) transform in tests too.
  plugins: [reactSWC(), graphqlLoader()],
  // Mirror vite.config.ts's build-time constants so `__APP_*__` globals resolve under test.
  define: buildDefines(pkg),
  test: {
    root: path.resolve(__dirname, '..'),
    //reporters: ["html", "text","c"],
    pool: 'vmThreads',
    maxWorkers: 4,
    environment: 'jsdom',
    globals: true,
    // The setup file replaces console methods with shared vi.fn()s; clear their
    // call history between tests so one test's logging can't leak into the next.
    clearMocks: true,
    // MUI-heavy render tests can exceed the 5s default on slow CI runners (cold imports, 4 workers).
    testTimeout: 20000,
    // Run test files in parallel across the vmThreads pool. Each worker gets its
    // own isolated globals (fetch guard, chrome, fake-IndexedDB) via setupFiles, so
    // files don't share state — this roughly halves the suite's wall-clock.
    fileParallelism: true,
    setupFiles: [path.resolve(__dirname, 'vitest.setup.ts')],
    include: ['src/**/__tests__/**/*.{test,spec}.{js,ts,jsx,tsx}'],
    exclude: [
      '**/node_modules/**',
      //"**/src/components/**",
      'src/helpers/__tests__/productBuilder.test.ts',
      '**/dist/**',
      '**/.{idea,git,cache,output,temp}/**',
      'src/suppliers/__fixtures__/**',
      // Parked/disabled suppliers aren't wired into the barrel; don't run or count them.
      'src/suppliers/disabled/**',
      'src/suppliers/__tests__/supplierMacklin.test.ts',
      //"src/suppliers/__tests__/supplierLaboratoriumDiscounter.test.ts",
      // disabling all component testing for now
      //"src/components/**",
      'src/__tests__/**',
    ],
    deps: {
      web: {
        transformCss: true,
      },
    },
    coverage: {
      enabled: false,
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.d.ts',
        '**/__mocks__/**',
        '**/__tests__/**',
        '**/__fixtures__/**',
        '**/node_modules/**',
        '**/*.test.{js,ts,jsx,tsx}',
        '**/*.spec.{js,ts,jsx,tsx}',
        // Parked/disabled suppliers aren't shipped; keep them out of coverage.
        'src/suppliers/disabled/**',
        // Bootstrap entry points — pure ReactDOM mount, no logic to cover.
        'src/main.tsx',
        'src/options.tsx',
        'src/utils/typeGuards/index.ts',
        'src/components/index.ts',
        'src/components/SearchPanel/index.ts',
        'src/components/SearchPanel/hooks/index.ts',
        'src/icons/index.ts',
        'src/components/SearchPanel/Inputs/index.ts',
        // Type-only modules (interfaces/aliases compile away) and the utils barrel — no runtime code.
        'src/hotkeys/types.ts',
        'src/utils/search-query/types.ts',
        'src/types/labchem.ts',
        'src/migrations/types.ts',
        'src/utils/index.ts',
      ],
      // Ratchet: floor of the measured totals. Raise when coverage improves; never lower to pass.
      // Re-measured for vitest 4, whose v8 remapping reports lower totals for the same tests.
      // Statements and functions drift ~0.5 between runs, so they sit a point under the floor.
      thresholds: {
        statements: 81,
        branches: 73,
        functions: 84,
        lines: 82,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '..', 'src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: {
    //include: ["@mui/x-data-grid"],
  },
});
