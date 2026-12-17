import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { applyFixes } from '../src/fix.js'
import {
	checkIndentation,
	containsArabic,
	extractPlaceholders,
	flattenKeys,
	getNestedValue,
	hasArabicText,
	hasEnglishText,
	isAllowedLowercasePrefix,
	isCoveredByDynamicPattern,
	removeKeyFromObject,
	removePlaceholders,
	serializeLocale,
	startsWithLowercase,
	stripBOM,
	swapLocale,
} from '../src/locale.js'
import type { LocaleData } from '../src/types.js'

describe('locale helpers', () => {
	it('strips a leading BOM so JSON.parse succeeds', () => {
		expect(stripBOM('\uFEFFhello')).toBe('hello')
		expect(stripBOM('hello')).toBe('hello')
		expect(JSON.parse(stripBOM('\uFEFF{"a":1}'))).toEqual({ a: 1 })
	})

	it('flattens nested objects and rejects cycles', () => {
		expect(flattenKeys({ Users: { title: 'T', fields: { name: 'N' } } })).toEqual([
			'Users.title',
			'Users.fields.name',
		])
		expect(flattenKeys({})).toEqual([])
		expect(flattenKeys({ items: ['a'] } as unknown as LocaleData)).toEqual(['items'])
		const cycle: LocaleData = {}
		cycle.self = cycle
		expect(() => flattenKeys(cycle)).toThrow(/Circular reference/)
	})

	it('reads nested strings only', () => {
		const data: LocaleData = { Users: { title: 'T', meta: { count: 1 as unknown as LocaleData } } }
		expect(getNestedValue(data, 'Users.title')).toBe('T')
		expect(getNestedValue(data, 'Users.missing')).toBeUndefined()
		expect(getNestedValue(data, 'Users.meta.count')).toBeUndefined()
		expect(getNestedValue(data, '')).toBeUndefined()
	})

	it('checks and preserves indentation, tabs, and newlines', () => {
		expect(checkIndentation('{\n    "key": "value"\n}\n', 4)).toBe(true)
		expect(checkIndentation('{\n  "key": "value"\n}\n', 4)).toBe(false)
		expect(checkIndentation('{\n\t"key": "value"\n}\n', 4)).toBe(true)
		expect(checkIndentation('{\r\n    "key": "value"\r\n}\r\n', 4)).toBe(true)
		expect(checkIndentation('{\r\n  "key": "value"\r\n}\r\n', 4)).toBe(false)
		expect(checkIndentation('{\r\n\t"key": "value"\r\n}\r\n', 4)).toBe(true)
		expect(checkIndentation('not json', 4)).toBe(false)
		expect(serializeLocale({ key: 'value', extra: 'x' }, '{\n\t"key": "value"\n}\n', 4)).toBe('{\n\t"key": "value",\n\t"extra": "x"\n}\n')
		expect(serializeLocale({ key: 'value' }, '{\r\n    "key": "value"\r\n}\r\n', 4)).toBe('{\r\n    "key": "value"\r\n}\r\n')
		expect(serializeLocale({ key: 'value' }, '{\n    "key": "value"\n}\n', 4)).toBe('{\n    "key": "value"\n}\n')
	})

	it('rewrites 2-space CRLF as 4-space CRLF and leaves valid files alone', async () => {
		const dir = await mkdtemp(join(tmpdir(), 'locale-'))
		try {
			const valid = join(dir, 'en.json')
			const broken = join(dir, 'ar.json')
			await writeFile(valid, '{\r\n    "key": "value"\r\n}\r\n')
			await writeFile(broken, '{\r\n  "key": "value"\r\n}\r\n')
			const issues = [
				{ rule: 'indentation' as const, severity: 'error' as const, message: 'indent', file: 'ar.json', fix: { type: 'indent' as const, files: ['ar.json', 'en.json'] } },
			]
			expect(await applyFixes(dir, issues, 4)).toBe(1)
			expect(await readFile(valid, 'utf8')).toBe('{\r\n    "key": "value"\r\n}\r\n')
			expect(await readFile(broken, 'utf8')).toBe('{\r\n    "key": "value"\r\n}\r\n')
		} finally {
			await rm(dir, { recursive: true, force: true })
		}
	})

	it('removes nested keys and empty parents', () => {
		const obj: LocaleData = { a: '1', b: { c: '2', d: '3' } }
		expect(removeKeyFromObject(obj, ['b', 'c'])).toBe(true)
		expect(obj).toEqual({ a: '1', b: { d: '3' } })
		expect(removeKeyFromObject(obj, ['b', 'd'])).toBe(true)
		expect(obj).toEqual({ a: '1' })
		expect(removeKeyFromObject(obj, ['missing'])).toBe(false)
		expect(removeKeyFromObject(obj, [])).toBe(false)
		expect(removeKeyFromObject(null, ['a'])).toBe(false)
	})

	it('extracts placeholders, including ICU, and ignores invalid names', () => {
		expect(extractPlaceholders('Hello {name}!')).toEqual(['name'])
		expect(extractPlaceholders('{a} {b} {a} {c}')).toEqual(['a', 'b', 'c'])
		expect(extractPlaceholders('{}')).toEqual([])
		expect(extractPlaceholders('{ spaced }')).toEqual([])
		expect(extractPlaceholders('{invalid-name}')).toEqual([])
		expect(extractPlaceholders('{count, plural, one {# item} other {# items}}')).toContain('count')
		expect(extractPlaceholders('{count, plural, one {{name} has # item} other {{name} has # items}}')).toEqual(expect.arrayContaining(['count', 'name']))
		expect(extractPlaceholders('Hello {{name}}', 'double-brace')).toEqual(['name'])
		expect(extractPlaceholders('Hello ${name}', 'dollar')).toEqual(['name'])
		expect(removePlaceholders('Hello {name}!')).toBe('Hello !')
		expect(removePlaceholders('Hello { name }!')).toBe('Hello { name }!')
	})

	it('detects Arabic and English text around placeholders', () => {
		expect(containsArabic('مرحبا')).toBe(true)
		expect(containsArabic('Hello')).toBe(false)
		expect(containsArabic('')).toBe(false)
		expect(hasArabicText('{arabicParam}')).toBe(false)
		expect(hasArabicText('مرحبا {name}')).toBe(true)
		expect(hasEnglishText('مرحبا Hello')).toBe(true)
		expect(hasEnglishText('مرحبا')).toBe(false)
		expect(hasEnglishText('12345')).toBe(false)
		expect(hasEnglishText('{name}')).toBe(false)
	})

	it('applies lowercase prefix exceptions and dynamic coverage', () => {
		expect(isAllowedLowercasePrefix('enums', ['enums', 'errors'])).toBe(true)
		expect(isAllowedLowercasePrefix('users', ['enums', 'errors'])).toBe(false)
		expect(startsWithLowercase('users')).toBe(true)
		expect(startsWithLowercase('Users')).toBe(false)
		expect(startsWithLowercase('')).toBe(false)
		expect(isCoveredByDynamicPattern('Users.title', new Set(['Users']))).toBe(true)
		expect(isCoveredByDynamicPattern('Users', new Set(['Users']))).toBe(true)
		expect(isCoveredByDynamicPattern('Other.title', new Set(['Users']))).toBe(false)
		expect(isCoveredByDynamicPattern('common:save', new Set(['common']))).toBe(true)
		expect(isCoveredByDynamicPattern('anything', new Set(['']))).toBe(false)
	})

	it('maps a locale file onto its sibling', () => {
		expect(swapLocale('src/features/users/locales/en.json', 'en', 'ar')).toBe('src/features/users/locales/ar.json')
		expect(swapLocale('src/locales/en/common.json', 'en', 'ar')).toBe('src/locales/ar/common.json')
		expect(swapLocale('src\\features\\users\\locales\\en.json'.replace(/\\/g, '/'), 'en', 'ar')).toBe('src/features/users/locales/ar.json')
	})
})
