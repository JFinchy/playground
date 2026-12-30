import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['_build', 'deps', 'test-results'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.ts', '**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 2022 },
    // TypeScript already reports unknown names, and knows about Node and DOM globals.
    rules: { 'no-undef': 'off' },
  },
)
