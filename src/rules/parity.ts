import { getNestedRaw, isIgnoredKey } from '../locale.js'
import type { Catalog, Issue } from '../types.js'

export function parityIssues(catalog: Catalog, ignoreKeys: readonly string[] = []): Issue[] {
	const issues: Issue[] = []
	if (catalog.locales.length < 2) return issues

	for (const [id, byLocale] of catalog.byId) {
		if (isIgnoredKey(id, ignoreKeys)) continue
		const source = byLocale.get(catalog.sourceLocale) ?? [...byLocale.values()][0]
		if (!source) continue
		const missing: string[] = []
		for (const locale of catalog.locales) {
			const message = byLocale.get(locale)
			if (message && message.value !== '') continue
			if (locale === catalog.sourceLocale && message?.value === '') continue
			const raw = rawAt(catalog, source.groupKey, locale, source.localKey)
			if (raw === '') {
				issues.push({
					rule: 'parity',
					severity: 'error',
					message: `Key '${id}' is empty in ${locale}`,
					file: fileFor(catalog, source.groupKey, locale) ?? source.relativePath,
					key: id,
				})
				continue
			}
			if (raw && typeof raw === 'object') {
				const kind = Array.isArray(raw) ? 'an array' : 'an object'
				issues.push({
					rule: 'parity',
					severity: 'error',
					message: `Key '${id}' is a string in ${source.locale} and ${kind} in ${locale}`,
					file: source.relativePath,
					key: id,
				})
				continue
			}
			if (!message) missing.push(locale)
		}
		if (missing.length === 0) continue
		issues.push({
			rule: 'parity',
			severity: 'error',
			message: `Key '${id}' is missing in ${missing.join(', ')}`,
			file: source.relativePath,
			key: id,
		})
	}
	return issues
}

function rawAt(catalog: Catalog, groupKey: string, locale: string, localKey: string): unknown {
	const file = catalog.files.find((candidate) => candidate.groupKey === groupKey && candidate.locale === locale)
	if (!file) return undefined
	return getNestedRaw(file.data, localKey)
}

function fileFor(catalog: Catalog, groupKey: string, locale: string): string | undefined {
	return catalog.files.find((candidate) => candidate.groupKey === groupKey && candidate.locale === locale)?.relativePath
}
