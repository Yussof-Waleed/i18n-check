import { matchPattern } from './glob.js'

const LAYOUTS: Array<{ pattern: string; directoryTree: boolean }> = [
	{ pattern: '**/locales/{locale}.json', directoryTree: false },
	{ pattern: '**/locales/{locale}/**/*.json', directoryTree: true },
	{ pattern: '**/messages/{locale}.json', directoryTree: false },
]

export type LocaleMatch = { locale: string; relativePath: string }

export function matchLocaleGlob(files: readonly string[], pattern: string): LocaleMatch[] {
	const matches: LocaleMatch[] = []
	for (const file of files) {
		if (!file.endsWith('.json')) continue
		const result = matchPattern(file, pattern)
		if (!result.matched || !result.locale) continue
		matches.push({ locale: result.locale, relativePath: file })
	}
	return matches
}

export function discoverLocaleFiles(files: readonly string[]): LocaleMatch[] {
	let best: LocaleMatch[] = []
	for (const layout of LAYOUTS) {
		const matches = matchLocaleGlob(files, layout.pattern)
		if (matches.length > best.length) best = matches
		const locales = new Set(matches.map((match) => match.locale))
		const accepted = layout.directoryTree ? matches.length > 0 : matches.length >= 2 || locales.size >= 2
		if (accepted) return matches
	}
	return best
}

export function localeFilesForConfig(files: readonly string[], localeGlobs: readonly string[]): LocaleMatch[] {
	if (localeGlobs.length === 0) return discoverLocaleFiles(files)
	const matches: LocaleMatch[] = []
	const seen = new Set<string>()
	for (const pattern of localeGlobs) {
		for (const match of matchLocaleGlob(files, pattern)) {
			if (seen.has(match.relativePath)) continue
			seen.add(match.relativePath)
			matches.push(match)
		}
	}
	return matches
}
