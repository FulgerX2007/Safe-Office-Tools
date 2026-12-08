import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'dist-e2e', 'node_modules', 'coverage', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: 'User data must never be persisted.' },
        { name: 'sessionStorage', message: 'User data must never be persisted.' },
        { name: 'indexedDB', message: 'User data must never be persisted.' },
      ],
    },
  },
);
