# Changelog

## Unreleased

### Fixed

- Report missing static keys even when a dynamic translation call covers the same prefix.

## 1.3.1 - 2026-12-26

### Added

- Bind `useTranslations`, `getTranslations`, and `useTranslation` through same-file import aliases.
- Read `t.rich` / `t.markup` values from same-file tag objects, spreads, string keys, and relative imported tag objects.
- Compare parsed rich tag names across locales in `placeholderMismatch`.
- Flag bound next-intl `t()` calls whose catalog message contains rich tags.

### Fixed

- Skip missing-name `missingParams` errors when a rich values object cannot be fully resolved, such as a render-prop tag map. Plain `t()` calls still fail closed when interpolation values cannot be read.

## 1.3.0 - 2026-12-26

### Added

- Scan `t.has`, `t.rich`, and `t.markup` by default.
- Bind `getTranslations` namespaces, including `await getTranslations("Legal")` and `await getTranslations({ locale, namespace: "Legal" })`.
- Treat next-intl rich tags such as `<signUp>…</signUp>` as required `t.rich` / `t.markup` arguments.

### Fixed

- Skip `missingParams` for `t.has` and `t.raw`. Those calls still count as uses of the key.

## 1.2.2 - 2026-12-26

### Fixed

- Apply `useTranslations` namespaces to `t.has` and `t.rich`, not only `t()`. A bound translator now records `t.has('agreeTerms')` and `t.rich('agreeTerms')` as `Legal.agreeTerms` when `const t = useTranslations('Legal')`. Already-qualified keys stay unchanged.

## 1.2.1 - 2026-12-17

### Fixed

- Clean `dist` before building so the published package no longer includes the removed preset file left over from 1.2.0.

## 1.2.0 - 2026-12-17

### Changed

- Remove the product-specific preset. `default` is the only preset.

## 1.1.0 - 2026-12-17

### Added

- Validate ICU `plural`, `select`, and `selectordinal` messages.

## 1.0.1 - 2026-12-17

### Changed

- Rewrite the public package reference.

## 1.0.0 - 2026-12-17

- First public release.
