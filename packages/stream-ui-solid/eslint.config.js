import js from '@eslint/js'
import solid from 'eslint-plugin-solid/configs/typescript'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022 },
    // TypeScript already reports unknown names, and knows about Node and DOM globals.
    rules: { 'no-undef': 'off' },
  },
  { files: ['src/**/*.tsx'], ...solid },
)
