// Prüfung des Quelltexts (npm run lint, läuft in der CI). Bewusst schmal begonnen (Prüfung 08.12.2026): Fehler sind nur
// Regeln, die echte Fehler finden (Hooks-Regeln, typische Fallen); Stilfragen bleiben Sache von TypeScript und Review.
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'web/dist/**', 'server/src/vendor/**', 'e2e/**', 'docs/**', 'scripts/**', 'backup/**'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.base],
    plugins: { 'react-hooks': reactHooks },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      // Hooks nur auf oberster Ebene, immer in derselben Reihenfolge
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // typische Fallen
      'no-debugger': 'error',
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-self-assign': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error',
      'no-cond-assign': ['error', 'except-parens'],
      'use-isnan': 'error',
      'valid-typeof': 'error',
      'no-compare-neg-zero': 'error',
      'no-sparse-arrays': 'error',
      'no-unsafe-negation': 'error',
      // in vorhandenen Ausnahme-Kommentaren genannt – geprüft, damit die Kommentare gültig bleiben
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { args: 'none', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
);
