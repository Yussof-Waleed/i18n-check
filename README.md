# i18n-check

Validates JSON i18n catalogs against translation calls in JavaScript and TypeScript.

Reports missing keys, keys missing from a locale, placeholder mismatches, missing interpolation arguments, unused strings, and invalid ICU messages. Reads catalog files and source. Does not start an i18n runtime.

Works with i18next, next-intl, vue-i18n, and plain `t()` calls. A project does not need a locale path or an ESLint config. An empty string is not a translation.

## Install

```bash
npm install --save-dev @yussofwaleed/i18n-check
```

```bash
npx @yussofwaleed/i18n-check
```

Node 18 or newer.

## Catalogs

With no config, the first matching layout is used:

- `**/locales/{locale}.json` — one file per locale
- `**/locales/{locale}/**/*.json` — one directory per locale; the filename is the namespace
- `**/messages/{locale}.json`

`{locale}` is the locale code (`en`, `ar`, `en-US`).

Source files are `**/*.{ts,tsx,js,jsx,vue}`. Skipped paths: `**/*.d.ts`, `node_modules`, `dist`, `build`, `.git`, `coverage`.

## Calls

Default callees: `t`, `i18n.t`, `i18next.t`, `$t`.

`t('common:save')` matches key `save` in `common.json`. `t('save')` matches that key when it exists in only one namespace.

`t('item')` also uses `item_zero`, `item_one`, `item_two`, `item_few`, `item_many`, and `item_other`. `t('item', { context: 'male' })` also uses `item_male` and `item_male_other`.

`<Trans i18nKey="save" />` is a use of `save`. `const t = useTranslations('Home')` makes `t('title')`, `t.has('title')`, and `t.rich('title')` resolve to `Home.title`. `const { t } = useTranslation('common')` makes `t('save')` resolve to `common:save`. The first string in `useTranslation(['common', 'shared'])` is the namespace.

In a `.vue` file, calls in `<script>` are parsed as TypeScript. `$t('...')` and `t('...')` in `<template>` are read from the template text.

Placeholder style is taken from the catalogs: `{name}`, `{{name}}`, or `${name}`. A message that uses ICU `plural`, `select`, or `selectordinal` is checked as ICU, and its placeholder names come from that message.

## CLI

```bash
i18n-check
i18n-check --fix
i18n-check --watch
i18n-check --config i18n-check.config.ts
i18n-check --format pretty|github|json
i18n-check --preset default
```

Exit `0` when there are no error-severity issues. Warnings do not fail the process. Exit `1` when there is an error, or the run failed.

`--fix` removes unused keys and rewrites JSON indentation. It does not prompt. A terminal run without `--fix` asks before applying those fixes. `CI` or a non-TTY skips the prompt.

`GITHUB_ACTIONS` selects GitHub annotations. Otherwise the reporter is `pretty`.

## Configuration

First file found:

- `i18n-check.config.ts`
- `i18n-check.config.mjs`
- `i18n-check.config.js`
- `i18n-check.config.json`

`--config` selects a different path.

Merge order: built-in defaults, then the preset, then the config file. `--preset` overrides the preset named in the file.

```ts
export default {
  locales: ['en', 'ar'],
  sourceLocale: 'en',
  localeGlobs: ['src/**/locales/{locale}.json'],
  sourceGlobs: ['src/**/*.{ts,tsx}'],
  ignoreGlobs: ['**/*.d.ts'],
  functions: ['t', 'i18n.t'],
  namespace: 'auto',
  placeholderSyntax: 'auto',
  expectedIndentation: 2,
  scriptByLocale: {
    en: 'latin',
    ar: 'arabic',
  },
  ignoreKeys: ['draft', 'draft.*'],
  allowedLowercasePrefixes: [],
  rules: {
    unused: 'error',
    indentation: 'off',
  },
}
```

`namespace` is `auto`, `none`, or `filename`.

`placeholderSyntax` is `auto`, `single-brace`, `double-brace`, or `dollar`.

`scriptByLocale` values are `latin` or `arabic`.

`ignoreKeys` entries are key prefixes. `draft` and `draft.*` skip `missing`, `parity`, and `unused` for that key and its children.

`sourceLocale` defaults to `en` when that locale exists, otherwise the first discovered locale.

Each rule is `off`, `warning`, or `error`.

- `missing` (error). A key used in source is absent from the catalog.
- `parity` (error). A key is missing from a locale.
- `placeholderMismatch` (error). Placeholder names differ across locales.
- `missingParams` (error). Call arguments do not match placeholders.
- `placeholderSyntax` (warning). A value does not use the dominant placeholder style.
- `unused` (warning). A key is not referenced.
- `keyConvention` (off). A key prefix is not PascalCase. Prefixes in `allowedLowercasePrefixes` are exempt.
- `indentation` (off). JSON indentation is not `expectedIndentation`.
- `wrongLanguage` (off). Text does not match `scriptByLocale`.
- `icu` (warning). An ICU `plural`, `select`, or `selectordinal` message does not parse. Other messages are left alone.

## Library

```ts
import { check } from '@yussofwaleed/i18n-check'

const result = await check()
if (result.hasErrors) process.exit(1)
```

`check` accepts `cwd`, `preset`, `configPath`, `fix`, and `config`.

## CI

```yaml
- uses: actions/checkout@v4
- uses: Yussof-Waleed/i18n-check@v1
```

Inputs: `working-directory` (default `.`), `config`, `fix` (`true` or `false`).

```yaml
- run: npx --yes @yussofwaleed/i18n-check@1
```

## License

MIT
