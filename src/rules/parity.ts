import type { Catalog, Issue } from '../types.js'

export function parityIssues(catalog: Catalog): Issue[] {
	const issues: Issue[] = []
	if (catalog.locales.length < 2) return issues

	for (const [id, byLocale] of catalog.byId) {
		const present = catalog.locales.filter((locale) => byLocale.has(locale))
		if (present.length === catalog.locales.length) continue
		const missing = catalog.locales.filter((locale) => !byLocale.has(locale))
		const source = byLocale.get(catalog.sourceLocale) ?? [...byLocale.values()][0]
		issues.push({
			rule: 'parity',
			severity: 'error',
			message: `Key '${id}' is missing in ${missing.join(', ')}`,
			file: source?.relativePath,
			key: id,
		})
	}
	return issues
}
