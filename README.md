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

Default callees: `t`, `t.has`, `t.rich`, `t.markup`, `i18n.t`, `i18next.t`, `$t`.

A config `functions` list replaces that default list. Include every callee the project uses, including `t.has` and `t.rich` when those calls should count. A translator bound with `useTranslations` or `getTranslations` still records `t`, `t.has`, `t.rich`, `t.markup`, and `t.raw` on that same name.

`t('common:save')` matches key `save` in `common.json`. `t('save')` matches that key when it exists in only one namespace.

Unused detection treats `t('item')` as a use of `item_zero`, `item_one`, `item_two`, `item_few`, `item_many`, and `item_other`. `t('item', { context: 'male' })` marks `item_male` and `item_male_other` as used. `missing` still looks up the called key, so `t('item')` is missing unless `item` itself exists.

Unused detection needs a static string key. `` t(`nav.${slug}`) `` is a dynamic prefix: it marks children of `nav` as used.

`<Trans i18nKey="save" />` is a use of `save`. `const t = useTranslations('Home')` makes `t('title')`, `t.has('title')`, and `t.rich('title')` resolve to `Home.title`. `const t = await getTranslations('Legal')` and `const t = await getTranslations({ locale, namespace: 'Legal' })` bind the same way. Same-file import aliases such as `getTranslations as getT` and `useTranslations as useT` bind too. `const { t } = useTranslation('common')` makes `t('save')` resolve to `common:save`. The first string in `useTranslation(['common', 'shared'])` is the namespace.

`t.has(key)` and `t.raw(key)` count as uses of `key` for `unused` and `missing`. `t.rich` and `t.markup` require interpolation values and rich tag handlers. `"Don't have an account? <signUp>Sign up</signUp>"` expects `{ signUp }` on the call. `{name}` inside or outside a tag remains a normal placeholder. A bound next-intl `t()` call on tagged copy reports that the key needs `t.rich` or `t.markup`. Other `t()` calls check interpolation values only.

`missingParams` reads object literals, string keys, same-file `const` tag objects, spreads of those objects, and relative imports of exported tag objects. A render-prop map such as `(tags) => t.rich('description', tags)` leaves the key set incomplete, so missing-name errors are skipped for that call.

In a `.vue` file, calls in `<script>` are parsed as TypeScript. `$t('...')` and `t('...')` in `<template>` are read from the template text.

Placeholder style is taken from the catalogs: `{name}`, `{{name}}`, or `${name}`. A message that uses ICU `plural`, `select`, or `selectordinal` is checked as ICU, and its placeholder names come from that message.

### next-intl

```ts
const t = useTranslations('Legal')
t('agreeTerms')
t.has('agreeTerms')
t.rich('agreementTerms', { terms: handler, privacy: handler })
t.rich('agreementTerms', tags)
t.rich('agreementTerms', { ...tags, extra: handler })

const tServer = await getTranslations('Legal')
tServer('agreeTerms')
```

`useTranslations()` and `getTranslations()` with no namespace leave keys unchanged, so `t('Legal.agreeTerms')` still matches `Legal.agreeTerms`.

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
  functions: ['t', 't.has', 't.rich', 'i18n.t'],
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

`functions` replaces the default callee list.

`ignoreKeys` entries are key prefixes. `draft` and `draft.*` skip `missing`, `parity`, and `unused` for that key and its children. `missingParams` still checks ignored keys.

`sourceLocale` defaults to `en` when that locale exists, otherwise the first discovered locale.

Each rule is `off`, `warning`, or `error`.

- `missing` (error). A key used in source is absent from the catalog.
- `parity` (error). A key is missing from a locale.
- `placeholderMismatch` (error). Placeholder names differ across locales. Parsed rich tags such as `<signUp>` are compared too.
- `missingParams` (error). Call arguments do not match placeholders. `t.rich` and `t.markup` also require matching rich tag handlers.
- `placeholderSyntax` (warning). A value does not use the dominant placeholder style.
- `unused` (warning). A key is not referenced by a static string key or a dynamic prefix.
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
