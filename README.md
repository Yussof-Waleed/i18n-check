# i18n-check

Repo-agnostic checker for JSON translation catalogs. It finds locale files, scans JS/TS calls, and reports missing keys, locale drift, placeholder mistakes, and unused copy.

The npm package is [`@yussofwaleed/i18n-check`](https://www.npmjs.com/package/@yussofwaleed/i18n-check). The unscoped name `i18n-check` is already taken. The command is still `i18n-check`.

## Use it

No config is required for the usual layouts:

- `locales/en.json` next to `locales/ar.json`
- `locales/en/**/*.json` (i18next, filename is the namespace)
- `messages/en.json` (next-intl)

```bash
npx @yussofwaleed/i18n-check
```

From a checkout of this repo:

```bash
npm install
npm run build
node dist/cli.js
```

Default calls are `t()`, `i18n.t()`, `i18next.t()`, and `$t()`. A directory of JSON files per locale uses the filename as the namespace: `common.json` key `save` matches `t('common:save')` and, when that key exists in only one namespace, `t('save')`.

```bash
npx @yussofwaleed/i18n-check --fix
npx @yussofwaleed/i18n-check --watch
npx @yussofwaleed/i18n-check --format json
npx @yussofwaleed/i18n-check --format github
```

Exit code `0` means there are no error-severity issues. Warnings do not fail the process. `--fix` removes unused keys and rewrites JSON indentation, and it does not prompt. In a terminal, a plain run asks before applying those fixes. `CI` or a non-TTY skips the prompt.

## Config

Create `i18n-check.config.ts`, `.mjs`, or `.json`. Later layers win: built-in default, then the preset, then this file, then CLI flags.

```ts
export default {
  preset: 'default',
  locales: ['en', 'ar'],
  sourceLocale: 'en',
  localeGlobs: ['src/**/locales/{locale}.json'],
  sourceGlobs: ['src/**/*.{ts,tsx}'],
  functions: ['i18n.t', 't'],
  namespace: 'auto',
  placeholderSyntax: 'auto',
  rules: {
    unused: 'error',
    indentation: 'off',
  },
}
```

`{locale}` in a glob is the locale code (`en`, `ar`, `en-US`).

Rule names: `missing`, `parity`, `placeholderMismatch`, `placeholderSyntax`, `missingParams`, `unused`, `keyConvention`, `indentation`, `wrongLanguage`. Each is `off`, `warning`, or `error`.

Default severities:

- error: missing keys, locale parity, placeholder names that differ across locales, missing or extra interpolation args
- warning: placeholder style that does not match the dominant style (`{name}`, `{{name}}`, or `${name}`), unused keys
- off: PascalCase key prefixes, indentation, script/language checks

## Denamo preset

```bash
npx @yussofwaleed/i18n-check --preset denamo
```

This matches the Denamo Gear checker:

- catalogs at `src/features/*/locales/{locale}.json` and `src/locales/{locale}/*.json`
- calls: `i18n.t`, `localize`, `localizeValue`, `generateEnumOptions`, `getMessage`, `buildMessage`
- PascalCase key prefixes, with `enums` and `errors` allowed in lowercase
- `{name}` placeholders
- Latin text in `en`, Arabic text in `ar`
- 4-space JSON indentation
- every rule is an error, including unused keys

Catalog JSON is the source of truth. The preset does not boot an i18n runtime.

## Library

```ts
import { check } from '@yussofwaleed/i18n-check'

const result = await check({ cwd: process.cwd(), preset: 'default' })
if (result.hasErrors) process.exit(1)
```

## CI

GitHub Actions, after the package and this repo are published:

```yaml
- uses: actions/checkout@v4
- uses: Yussof-Waleed/i18n-check@v1
```

`GITHUB_ACTIONS` selects the GitHub annotation reporter (`::error file=...`). Any other CI can run the command directly:

```yaml
script:
  - npx --yes @yussofwaleed/i18n-check --format json
```

## Release

The git identity for this folder comes from `~/.gitconfig-yussof` (Yussof Waleed, GitHub `Yussof-Waleed`). npm publishes as `yussofwaleed`.

```bash
npm run build
npm publish --access public
git tag v1.0.0
git push origin v1.0.0
git tag -f v1
git push --force origin v1
```

Move the `v1` tag when you publish a later 1.x version so `uses: Yussof-Waleed/i18n-check@v1` stays on the 1.x line. `prepublishOnly` builds `dist/` before publish.
