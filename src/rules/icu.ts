import {
	isArgumentElement,
	isDateElement,
	isNumberElement,
	isPluralElement,
	isSelectElement,
	isTagElement,
	isTimeElement,
	parse,
	type MessageFormatElement,
} from '@formatjs/icu-messageformat-parser'

import type { Catalog, Issue } from '../types.js'

const ICU_MESSAGE = /\{[^{}]+,\s*(?:plural|selectordinal|select)\b/

export function icuVariableNames(value: string): string[] | null {
	if (!ICU_MESSAGE.test(value)) return null
	try {
		const names = new Set<string>()
		collectNames(parse(value), names)
		return [...names]
	} catch {
		return null
	}
}

export function icuTagNames(value: string): string[] {
	const parsed = icuParsedTagNames(value)
	return parsed ?? fallbackTagNames(value)
}

export function icuParsedTagNames(value: string): string[] | null {
	try {
		const names = new Set<string>()
		collectTags(parse(value, { ignoreTag: false }), names)
		return [...names]
	} catch {
		return null
	}
}

export function icuIssues(catalog: Catalog): Issue[] {
	const issues: Issue[] = []
	for (const byLocale of catalog.byId.values()) {
		for (const message of byLocale.values()) {
			if (!ICU_MESSAGE.test(message.value)) continue
			try {
				parse(message.value)
			} catch (error) {
				const detail = error instanceof Error ? error.message : String(error)
				issues.push({
					rule: 'icu',
					severity: 'warning',
					message: `Invalid ICU message for '${message.id}': ${detail}`,
					file: message.relativePath,
					key: message.id,
				})
			}
		}
	}
	return issues
}

function collectNames(elements: readonly MessageFormatElement[], names: Set<string>): void {
	for (const element of elements) {
		if (isArgumentElement(element) || isDateElement(element) || isNumberElement(element) || isPluralElement(element) || isSelectElement(element) || isTimeElement(element)) {
			names.add(element.value)
		}
		if (isTagElement(element)) collectNames(element.children, names)
		if (isSelectElement(element) || isPluralElement(element)) {
			for (const option of Object.values(element.options)) collectNames(option.value, names)
		}
	}
}

function collectTags(elements: readonly MessageFormatElement[], names: Set<string>): void {
	for (const element of elements) {
		if (isTagElement(element)) {
			names.add(element.value)
			collectTags(element.children, names)
		}
		if (isSelectElement(element) || isPluralElement(element)) {
			for (const option of Object.values(element.options)) collectTags(option.value, names)
		}
	}
}

function fallbackTagNames(value: string): string[] {
	const names = new Set<string>()
	const pattern = /<([A-Za-z][\w.-]*)\b[^>]*>/g
	let match: RegExpExecArray | null
	while ((match = pattern.exec(value)) !== null) {
		if (match[1]) names.add(match[1])
	}
	return [...names]
}
