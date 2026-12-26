import { extractPlaceholders, stylesInValue } from '../locale.js'
import { resolveSourceMessage } from '../loadCatalogs.js'
import type { Catalog, ExtractedCall, Issue, PlaceholderStyle } from '../types.js'
import { icuParsedTagNames, icuTagNames, icuVariableNames } from './icu.js'

const INVALID_DOUBLE = /\{\{+(\w+)\}+\}/g
const INVALID_SPACED = /\{\s+(\w+)\s*\}|\{\s*(\w+)\s+\}/g
const INVALID_BODY = /\{([^{}]+)\}/g

export function placeholderMismatchIssues(catalog: Catalog, style: PlaceholderStyle): Issue[] {
	const issues: Issue[] = []
	for (const [id, byLocale] of catalog.byId) {
		const source = byLocale.get(catalog.sourceLocale)
		if (!source) continue
		const sourceTags = icuParsedTagNames(source.value)
		const sourceNames = parityNames(source.value, style, sourceTags !== null).sort()
		const mismatches: string[] = []
		for (const [locale, message] of byLocale) {
			if (locale === catalog.sourceLocale) continue
			const names = parityNames(message.value, style, sourceTags !== null).sort()
			if (names.join('\0') === sourceNames.join('\0')) continue
			mismatches.push(`${locale} has {${names.join('}, {') || 'none'}}`)
		}
		if (mismatches.length === 0) continue
		issues.push({
			rule: 'placeholderMismatch',
			severity: 'error',
			message: `Placeholder mismatch for '${id}': source has {${sourceNames.join('}, {') || 'none'}}; ${mismatches.join('; ')}`,
			file: source.relativePath,
			key: id,
		})
	}
	return issues
}

export function placeholderSyntaxIssues(catalog: Catalog, style: PlaceholderStyle, strictSingleBrace: boolean): Issue[] {
	if (!strictSingleBrace) return inconsistentStyleIssues(catalog, style)
	const issues: Issue[] = []
	for (const byLocale of catalog.byId.values()) {
		for (const message of byLocale.values()) {
			const invalid = invalidSingleBracePlaceholders(message.value)
			if (invalid.length === 0) continue
			issues.push({
				rule: 'placeholderSyntax',
				severity: 'error',
				message: `${message.locale} locale has invalid placeholder syntax: ${invalid.join('; ')}`,
				file: message.relativePath,
				key: message.id,
			})
		}
	}
	return issues
}

export function missingParamIssues(catalog: Catalog, calls: ExtractedCall[], style: PlaceholderStyle): Issue[] {
	const issues: Issue[] = []
	for (const call of calls) {
		if (call.exists || call.dynamic || call.kind !== 'static' || call.key.includes('${')) continue
		const message = resolveSourceMessage(catalog, call.key)
		if (!message) continue
		if (call.nextIntl && !call.rich) {
			const tags = icuParsedTagNames(message.value) ?? []
			if (tags.length > 0) {
				issues.push({
					rule: 'missingParams',
					severity: 'error',
					message: `Translation uses rich tags {${tags.join('}, {')}}; call t.rich or t.markup`,
					file: call.file,
					line: call.line,
					column: call.column,
					key: call.key,
				})
			}
		}
		const required = requiredNames(message.value, style, call.rich)
		const passed = call.passedParams ?? []
		const complete = !call.rich || call.paramsComplete !== false
		const missing = complete ? required.filter((name) => !passed.includes(name)) : []
		const extra = passed.filter((name) => !required.includes(name))
		if (missing.length > 0) {
			issues.push({
				rule: 'missingParams',
				severity: 'error',
				message: `Translation expects {${required.join('}, {')}} but call is missing {${missing.join('}, {')}}`,
				file: call.file,
				line: call.line,
				column: call.column,
				key: call.key,
			})
		}
		if (extra.length > 0) {
			issues.push({
				rule: 'missingParams',
				severity: 'error',
				message: required.length === 0
					? `Call passes {${extra.join('}, {')}} but translation has no placeholders`
					: `Call passes extra params {${extra.join('}, {')}} not used in translation`,
				file: call.file,
				line: call.line,
				column: call.column,
				key: call.key,
			})
		}
	}
	return issues
}

function namesFor(value: string, style: PlaceholderStyle): string[] {
	return icuVariableNames(value) ?? extractPlaceholders(value, style)
}

function requiredNames(value: string, style: PlaceholderStyle, rich: boolean | undefined): string[] {
	const names = namesFor(value, style)
	if (!rich) return names
	return [...new Set([...names, ...icuTagNames(value)])]
}

function parityNames(value: string, style: PlaceholderStyle, includeTags: boolean): string[] {
	const names = namesFor(value, style)
	if (!includeTags) return names
	return [...new Set([...names, ...(icuParsedTagNames(value) ?? [])])]
}

function inconsistentStyleIssues(catalog: Catalog, dominant: PlaceholderStyle): Issue[] {
	const issues: Issue[] = []
	for (const byLocale of catalog.byId.values()) {
		for (const message of byLocale.values()) {
			const styles = stylesInValue(message.value)
			if (styles.size === 0) continue
			const others = [...styles].filter((style) => style !== dominant)
			if (others.length === 0) continue
			issues.push({
				rule: 'placeholderSyntax',
				severity: 'warning',
				message: `Placeholder style ${others.join(', ')} does not match the project style ${dominant}`,
				file: message.relativePath,
				key: message.id,
			})
		}
	}
	return issues
}

function invalidSingleBracePlaceholders(value: string): string[] {
	const invalid: string[] = []
	const reported: Array<{ start: number; end: number }> = []
	for (const pattern of [INVALID_DOUBLE, INVALID_SPACED]) {
		pattern.lastIndex = 0
		let match: RegExpExecArray | null
		while ((match = pattern.exec(value)) !== null) {
			const start = match.index
			const end = start + match[0].length
			if (reported.some((range) => start < range.end && end > range.start)) continue
			const name = match[1] || match[2]
			invalid.push(`${match[0]} → should be {${name}}`)
			reported.push({ start, end })
		}
	}
	INVALID_BODY.lastIndex = 0
	let match: RegExpExecArray | null
	while ((match = INVALID_BODY.exec(value)) !== null) {
		const start = match.index
		const end = start + match[0].length
		if (reported.some((range) => start < range.end && end > range.start)) continue
		const name = match[1]?.trim() ?? ''
		if (/[\u0600-\u06FF]/.test(name)) {
			invalid.push(`{${name}} → placeholder name must be in English`)
		} else if (!/^\w+$/.test(name)) {
			invalid.push(`{${name}} → invalid characters (use only letters, numbers, underscores)`)
		}
	}
	return invalid
}
