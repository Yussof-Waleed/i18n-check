# Changelog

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
