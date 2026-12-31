import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'target'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.ts', '**/*.mjs'],
    languageOptions: { ecmaVersion: 2022 },
    // TypeScript already reports unknown names, and knows about Node and DOM globals.
    rules: { 'no-undef': 'off' },
  },
)
