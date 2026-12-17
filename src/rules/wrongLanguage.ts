import { hasArabicText, hasEnglishText, textWithoutPlaceholders } from '../locale.js'
import type { Catalog, Issue, ResolvedConfig } from '../types.js'

export function wrongLanguageIssues(catalog: Catalog, config: ResolvedConfig): Issue[] {
	const issues: Issue[] = []
	for (const byLocale of catalog.byId.values()) {
		for (const message of byLocale.values()) {
			const script = config.scriptByLocale[message.locale]
			if (!script) continue
			const plain = textWithoutPlaceholders(message.value).trim()
			if (plain.length < 2) continue
			if (script === 'latin' && hasArabicText(message.value)) {
				issues.push(issue(message.relativePath, message.id, `${message.locale} locale contains Arabic text`, message.value))
			}
			if (script === 'arabic' && hasEnglishText(message.value) && !hasArabicText(message.value)) {
				issues.push(issue(message.relativePath, message.id, `${message.locale} locale contains only English text`, message.value))
			}
		}
	}
	return issues
}

function issue(file: string, key: string, message: string, value: string): Issue {
	const preview = value.length > 80 ? `${value.slice(0, 80)}...` : value
	return {
		rule: 'wrongLanguage',
		severity: 'error',
		message: `${message}: ${preview}`,
		file,
		key,
	}
}
