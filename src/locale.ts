import type { LocaleData, PlaceholderStyle } from './types.js'

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

export function isNodeError(error: unknown): error is NodeJS.ErrnoException {
	return error instanceof Error && 'code' in error
}

export function stripBOM(content: string): string {
	return content.replace(/^\uFEFF/, '')
}

export function flattenKeys(obj: LocaleData, prefix = '', visited: WeakSet<object> = new WeakSet()): string[] {
	const keys: string[] = []

	if (obj && typeof obj === 'object') {
		if (visited.has(obj)) {
			throw new Error(`Circular reference detected at key path: ${prefix || '(root)'}`)
		}
		visited.add(obj)
	}

	for (const [key, value] of Object.entries(obj)) {
		const fullKey = prefix ? `${prefix}.${key}` : key
		if (value && typeof value === 'object' && !Array.isArray(value)) {
			keys.push(...flattenKeys(value, fullKey, visited))
		} else {
			keys.push(fullKey)
		}
	}

	return keys
}

export function getNestedValue(obj: LocaleData, keyPath: string): string | undefined {
	if (!keyPath) return undefined
	const parts = keyPath.split('.')
	let current: string | LocaleData | null = obj

	for (const part of parts) {
		if (current && typeof current === 'object' && part in current) {
			current = current[part]
		} else {
			return undefined
		}
	}

	return typeof current === 'string' ? current : undefined
}

export function getNestedRaw(obj: LocaleData, keyPath: string): unknown {
	if (!keyPath) return undefined
	let current: unknown = obj
	for (const part of keyPath.split('.')) {
		if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined
		const record = current as Record<string, unknown>
		if (!Object.prototype.hasOwnProperty.call(record, part)) return undefined
		current = record[part]
	}
	return current
}

export function isIgnoredKey(key: string, patterns: readonly string[]): boolean {
	if (!key || patterns.length === 0) return false
	const local = key.includes(':') ? key.slice(key.indexOf(':') + 1) : key
	for (const pattern of patterns) {
		const prefix = pattern.endsWith('.*') ? pattern.slice(0, -2) : pattern
		if (!prefix) continue
		if (matchesPrefix(key, prefix) || matchesPrefix(local, prefix)) return true
	}
	return false
}

function matchesPrefix(key: string, prefix: string): boolean {
	return key === prefix || key.startsWith(`${prefix}.`) || key.startsWith(`${prefix}:`)
}

export function removeKeyFromObject(obj: LocaleData | null, keyPath: string[]): boolean {
	if (!obj || typeof obj !== 'object' || keyPath.length === 0) {
		return false
	}

	if (keyPath.length === 1) {
		const leaf = keyPath[0]
		if (leaf !== undefined && leaf in obj) {
			delete obj[leaf]
			return true
		}
		return false
	}

	const [first, ...rest] = keyPath
	if (first === undefined || !(first in obj)) return false
	const nested = obj[first]
	if (typeof nested !== 'object' || nested === null) return false
	const removed = removeKeyFromObject(nested, rest)
	if (removed && Object.keys(nested).length === 0) {
		delete obj[first]
	}
	return removed
}

export function extractPlaceholders(str: string, style: PlaceholderStyle = 'single-brace'): string[] {
	if (!str) return []
	const pattern = style === 'double-brace'
		? /\{\{(\w+)\}\}/g
		: style === 'dollar'
			? /\$\{(\w+)\}/g
			: /\{(\w+)[,}]/g
	const placeholders: string[] = []
	let match: RegExpExecArray | null
	while ((match = pattern.exec(str)) !== null) {
		if (match[1]) placeholders.push(match[1])
	}
	return [...new Set(placeholders)]
}

export function removePlaceholders(str: string): string {
	return str.replace(/\{\w+\}/g, '')
}

export function containsArabic(str: string): boolean {
	return ARABIC.test(str)
}

export function hasArabicText(str: string): boolean {
	return containsArabic(removePlaceholders(str))
}

export function hasEnglishText(str: string): boolean {
	return /[A-Za-z]/.test(removePlaceholders(str))
}

export function textWithoutPlaceholders(str: string): string {
	return str.replace(/\{\{[\s\w,]*\}\}|\{[^{}]*\}|\$\{[^}]*\}/g, '')
}

export function startsWithLowercase(str: string): boolean {
	return /^[a-z]/.test(str)
}

export function isAllowedLowercasePrefix(prefix: string, allowed: readonly string[]): boolean {
	return allowed.includes(prefix)
}

export function isCoveredByDynamicPattern(key: string, patterns: Set<string>): boolean {
	for (const pattern of patterns) {
		const normalized = pattern.replace(/[.:]+$/, '')
		if (!normalized) continue
		if (key === normalized || key.startsWith(`${normalized}.`) || key.startsWith(`${normalized}:`)) {
			return true
		}
	}
	return false
}

const TAB_WIDTH = 4

export function checkIndentation(content: string, expectedIndentation: number): boolean {
	try {
		const json: unknown = JSON.parse(content)
		const expectedContent = `${JSON.stringify(json, null, expectedIndentation)}\n`
		const normalizedContent = content.replace(/\r/g, '').replace(/\t/g, ' '.repeat(TAB_WIDTH))
		return normalizedContent === expectedContent
	} catch {
		return false
	}
}

export function localeIndent(content: string, expectedIndentation: number): string | number {
	const line = content.split('\n').find((row) => row.startsWith('\t') || row.startsWith(' '))
	return line?.startsWith('\t') ? '\t' : expectedIndentation
}

export function serializeLocale(value: unknown, source: string, expectedIndentation: number): string {
	const serialized = `${JSON.stringify(value, null, localeIndent(source, expectedIndentation))}\n`
	return source.includes('\r\n') ? serialized.replace(/\n/g, '\r\n') : serialized
}

export function dominantPlaceholderStyle(values: string[]): PlaceholderStyle {
	const counts: Record<PlaceholderStyle, number> = {
		'single-brace': 0,
		'double-brace': 0,
		dollar: 0,
	}
	for (const value of values) {
		counts['double-brace'] += value.match(/\{\{(\w+)\}\}/g)?.length ?? 0
		counts.dollar += value.match(/\$\{(\w+)\}/g)?.length ?? 0
		const withoutDouble = value.replace(/\{\{[\s\w]*\}\}/g, '')
		counts['single-brace'] += withoutDouble.match(/\{(\w+)[,}]/g)?.length ?? 0
	}
	const ranked = (Object.entries(counts) as Array<[PlaceholderStyle, number]>)
		.sort((a, b) => b[1] - a[1])
	const top = ranked[0]
	const second = ranked[1]
	if (!top || top[1] === 0) return 'single-brace'
	if (second && second[1] === top[1]) return 'single-brace'
	return top[0]
}

export function stylesInValue(value: string): Set<PlaceholderStyle> {
	const found = new Set<PlaceholderStyle>()
	if (/\{\{\s*\w+\s*\}\}/.test(value)) found.add('double-brace')
	if (/\$\{\w+\}/.test(value)) found.add('dollar')
	const withoutDouble = value.replace(/\{\{[\s\w]*\}\}/g, '')
	if (/\{(\w+)[,}]/.test(withoutDouble)) found.add('single-brace')
	return found
}

export function featureFromCatalogPath(relativePath: string): string | undefined {
	const norm = relativePath.replace(/\\/g, '/')
	const feature = norm.match(/(?:^|\/)features\/([^/]+)\/locales\//)
	if (feature?.[1]) return feature[1]
	const common = norm.match(/(?:^|\/)locales\/[^/]+\/([^/]+)\.json$/)
	if (common?.[1]) return common[1]
	return undefined
}

export function featureFromSourcePath(file: string): string | undefined {
	const norm = file.replace(/\\/g, '/')
	return norm.match(/(?:^|\/)features\/([^/]+)\//)?.[1]
}

export function swapLocale(relativePath: string, from: string, to: string): string {
	const parts = relativePath.split('/')
	const file = parts.at(-1) ?? ''
	if (file === `${from}.json`) {
		parts[parts.length - 1] = `${to}.json`
		return parts.join('/')
	}
	const parent = parts.at(-2)
	if (parent === from) {
		parts[parts.length - 2] = to
		return parts.join('/')
	}
	return relativePath
}
