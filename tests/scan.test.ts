import { describe, expect, it } from 'vitest'

import { defaultPreset } from '../src/presets/default.js'
import { extractCalls, parseFunctionSpecs } from '../src/scan.js'

const featureCalls = parseFunctionSpecs([
	'i18n.t',
	'localize',
	'localizeValue',
	'generateEnumOptions',
	'getMessage',
	'buildMessage',
])
const defaults = parseFunctionSpecs(defaultPreset.functions)

function keys(code: string, specs = featureCalls) {
	return extractCalls(code, 'src/features/users/service.ts', specs)
}

describe('call extraction', () => {
	it('extracts static i18n.t calls and ignores comments, strings, and other names', () => {
		const { calls } = keys(`
			i18n.t('Users.title')
			i18n.t("Users.name")
			i18n.t(\`Users.saved\`)
			// i18n.t('Commented.key')
			const sample = "i18n.t('InString.key')"
			other.t('Other.key')
			t('Bare.key')
		`)
		expect(calls.map((call) => call.key)).toEqual(['Users.title', 'Users.name', 'Users.saved'])
	})

	it('extracts prefixed i18n.t calls, params, and template prefixes', () => {
		const { calls, dynamicPatterns } = keys(`
			this.i18n.t('Users.title')
			context.i18n.t('Users.error', { min: 5, max: 10 })
			i18n.t(\`Users.fields.\${field}.label\`)
			i18n.t(dynamicKey)
			i18n.t('Users.' + field)
		`)
		expect(calls.map((call) => call.key)).toEqual(['Users.title', 'Users.error', 'Users.fields'])
		expect(calls[1]?.passedParams).toEqual(['min', 'max'])
		expect([...dynamicPatterns]).toEqual(['Users.fields'])
	})

	it('extracts localize, enum, and message helpers', () => {
		const { calls, dynamicPatterns } = keys(`
			generateEnumOptions(Status, 'enums.status')
			localize('Users', 'messages.success')
			i18n.localizeValue('enums.Status', 'active')
			i18n.localizeValue('enums.Status', status)
			i18n.localizeValue('enums.Status', \`Status.\${status}\`)
			const keys = { title: 'Users.title' }
			getMessage(keys.title, { name })
			buildMessage(keys.title, 'fallback', { name })
		`)
		expect(calls.map((call) => ({ key: call.key, kind: call.kind }))).toEqual([
			{ key: 'enums.status', kind: 'enum' },
			{ key: 'Users', kind: 'localize' },
			{ key: 'enums.Status.active', kind: 'static' },
			{ key: 'enums.Status', kind: 'localize-dynamic' },
			{ key: 'enums.Status.Status', kind: 'localize-dynamic' },
			{ key: 'Users.title', kind: 'static' },
			{ key: 'Users.title', kind: 'static' },
		])
		expect(calls[5]?.passedParams).toEqual(['name'])
		expect(calls[6]?.passedParams).toEqual(['name'])
		expect(dynamicPatterns.has('enums.status')).toBe(true)
		expect(dynamicPatterns.has('Users')).toBe(true)
		expect(dynamicPatterns.has('enums.Status')).toBe(true)
	})

	it('extracts default t, i18next.t, and $t calls', () => {
		const { calls } = extractCalls(`
			t('save', { name: 'Ada' })
			i18next.t('title')
			$t('title')
			this.$t('nested')
		`, 'src/index.ts', defaults)
		expect(calls.map((call) => call.key)).toEqual(['save', 'title', 'title', 'nested'])
		expect(calls[0]?.passedParams).toEqual(['name'])
	})

	it('keeps calls inside objects, arrays, ternaries, and arguments', () => {
		const { calls } = keys(`
			const obj = { label: i18n.t('Key.label') }
			const arr = [i18n.t('Key.first'), i18n.t('Key.second')]
			const msg = condition ? i18n.t('Key.yes') : i18n.t('Key.no')
			doSomething(i18n.t('Key.message'))
		`)
		expect(calls.map((call) => call.key)).toEqual([
			'Key.label',
			'Key.first',
			'Key.second',
			'Key.yes',
			'Key.no',
			'Key.message',
		])
	})

	it('reads JSX i18nKey and next-intl useTranslations bindings', () => {
		const { calls } = extractCalls(`
			export function Page() {
				const t = useTranslations('Home')
				return <Trans i18nKey="save">{t('title')}</Trans>
			}
		`, 'src/page.tsx', defaults)
		expect(calls.map((call) => call.key)).toEqual(['save', 'Home.title'])
	})

	it('applies useTranslations namespaces to t.has and t.rich', () => {
		const specs = parseFunctionSpecs(['t', 't.has', 't.rich'])
		const { calls } = extractCalls(`
			export function Consent() {
				const t = useTranslations('Legal')
				t('agreeTerms')
				t.has('agreeTerms')
				t.rich('agreeTerms', { terms: (chunks) => chunks })
			}
		`, 'src/Consent.tsx', specs)
		expect(calls.map((call) => call.key)).toEqual(['Legal.agreeTerms', 'Legal.agreeTerms', 'Legal.agreeTerms'])
	})

	it('keeps already-qualified t.has keys and un-namespaced useTranslations keys', () => {
		const specs = parseFunctionSpecs(['t', 't.has', 't.rich'])
		const qualified = extractCalls(`
			export function Consent() {
				const t = useTranslations('Legal')
				t.has('Legal.agreeTerms')
			}
		`, 'src/Consent.tsx', specs)
		expect(qualified.calls.map((call) => call.key)).toEqual(['Legal.agreeTerms'])

		const unnamespaced = extractCalls(`
			export function Consent() {
				const t = useTranslations()
				t.has('Legal.agreeTerms')
				t.rich('Legal.agreeTerms', { terms: (chunks) => chunks })
			}
		`, 'src/Consent.tsx', specs)
		expect(unnamespaced.calls.map((call) => call.key)).toEqual(['Legal.agreeTerms', 'Legal.agreeTerms'])
	})

	it('applies useTranslations namespaces when only t.has is configured', () => {
		const { calls } = extractCalls(`
			export function Consent() {
				const t = useTranslations('Legal')
				t.has('agreeTerms')
			}
		`, 'src/Consent.tsx', parseFunctionSpecs(['t.has']))
		expect(calls.map((call) => call.key)).toEqual(['Legal.agreeTerms'])
	})

	it('extracts default t.has, t.rich, and t.markup calls', () => {
		const { calls } = extractCalls(`
			t.has('AuthLogin.noAccountRich')
			t.rich('AuthLogin.noAccountRich', { signUp: (chunks) => chunks })
			t.markup('Legal.agreementTerms', { terms: (chunks) => chunks, privacy: (chunks) => chunks })
		`, 'src/page.tsx', defaults)
		expect(calls.map((call) => call.key)).toEqual([
			'AuthLogin.noAccountRich',
			'AuthLogin.noAccountRich',
			'Legal.agreementTerms',
		])
		expect(calls[0]?.exists).toBe(true)
		expect(calls[1]?.rich).toBe(true)
		expect(calls[1]?.passedParams).toEqual(['signUp'])
		expect(calls[2]?.rich).toBe(true)
		expect(calls[2]?.passedParams).toEqual(['terms', 'privacy'])
	})

	it('records t.has as an existence lookup', () => {
		const { calls } = extractCalls(`
			t.has('AuthLogin.noAccountRich')
			t.raw('AuthLogin.noAccountRich')
		`, 'src/page.tsx', parseFunctionSpecs(['t.has', 't.raw']))
		expect(calls.map((call) => ({ key: call.key, exists: call.exists }))).toEqual([
			{ key: 'AuthLogin.noAccountRich', exists: true },
			{ key: 'AuthLogin.noAccountRich', exists: true },
		])
	})

	it('binds getTranslations namespaces, including await and object arguments', () => {
		const awaited = extractCalls(`
			export async function Page() {
				const t = await getTranslations('Legal')
				t('agreeTerms')
				t.has('agreeTerms')
				t.rich('agreementTerms', { terms: (chunks) => chunks })
			}
		`, 'src/page.tsx', defaults)
		expect(awaited.calls.map((call) => call.key)).toEqual([
			'Legal.agreeTerms',
			'Legal.agreeTerms',
			'Legal.agreementTerms',
		])

		const fromObject = extractCalls(`
			export async function Page() {
				const t = await getTranslations({ locale, namespace: 'Legal' })
				t('agreeTerms')
			}
		`, 'src/page.tsx', defaults)
		expect(fromObject.calls.map((call) => call.key)).toEqual(['Legal.agreeTerms'])

		const unnamespaced = extractCalls(`
			export async function Page() {
				const t = await getTranslations()
				t('Legal.agreeTerms')
			}
		`, 'src/page.tsx', defaults)
		expect(unnamespaced.calls.map((call) => call.key)).toEqual(['Legal.agreeTerms'])
	})

	it('scans bound translator helpers even when functions lists only t', () => {
		const { calls } = extractCalls(`
			export function Consent() {
				const t = useTranslations('Legal')
				t.has('agreeTerms')
				t.rich('agreementTerms', { terms: (chunks) => chunks })
			}
		`, 'src/Consent.tsx', parseFunctionSpecs(['t']))
		expect(calls.map((call) => call.key)).toEqual(['Legal.agreeTerms', 'Legal.agreementTerms'])
		expect(calls[0]?.exists).toBe(true)
		expect(calls[1]?.rich).toBe(true)
	})

	it('reads useTranslation namespaces and a string context option', () => {
		const { calls } = extractCalls(`
			export function Page() {
				const { t } = useTranslation('common')
				const { t: tAdmin } = useTranslation(['admin', 'shared'])
				t('save')
				tAdmin('title')
				t('item', { context: 'male', count: 2 })
			}
		`, 'src/page.tsx', defaults)
		expect(calls.map((call) => call.key)).toEqual(['common:save', 'admin:title', 'common:item'])
		expect(calls[2]?.context).toBe('male')
	})

	it('binds aliased next-intl and i18next translators', () => {
		const nextIntl = extractCalls(`
			import { useTranslations as useT } from 'next-intl'
			import { getTranslations as getT } from 'next-intl/server'
			export function Page() {
				const t = useT('Legal')
				t('agreeTerms')
			}
			export async function ServerPage() {
				const t = await getT({ locale: 'en', namespace: 'Legal' })
				t.has('agreeTerms')
			}
		`, 'src/page.tsx', defaults)
		expect(nextIntl.calls.map((call) => call.key)).toEqual(['Legal.agreeTerms', 'Legal.agreeTerms'])
		expect(nextIntl.calls[0]?.nextIntl).toBe(true)

		const i18next = extractCalls(`
			import { useTranslation as useT } from 'react-i18next'
			export function Page() {
				const { t } = useT('common')
				t('save')
			}
		`, 'src/page.tsx', defaults)
		expect(i18next.calls.map((call) => call.key)).toEqual(['common:save'])
	})

	it('reads same-file tag objects, spreads, and string keys', () => {
		const { calls } = extractCalls(`
			const tags = { signUp: (chunks) => chunks, 'privacy': (chunks) => chunks }
			t.rich('AuthLogin.noAccountRich', tags)
			t.rich('Legal.agreementTerms', { ...tags, extra: (chunks) => chunks })
			t.rich('AuthLogin.noAccountRich', { "signUp": (chunks) => chunks })
		`, 'src/page.tsx', defaults)
		expect(calls[0]?.passedParams).toEqual(['signUp', 'privacy'])
		expect(calls[0]?.paramsComplete).toBe(true)
		expect(calls[1]?.passedParams).toEqual(['signUp', 'privacy', 'extra'])
		expect(calls[1]?.paramsComplete).toBe(true)
		expect(calls[2]?.passedParams).toEqual(['signUp'])
		expect(calls[2]?.paramsComplete).toBe(true)
	})

	it('marks render-prop tag maps as incomplete', () => {
		const { calls } = extractCalls(`
			export function Page({ tags }) {
				const t = useTranslations()
				t.rich('AuthLogin.noAccountRich', tags)
			}
		`, 'src/page.tsx', defaults)
		expect(calls[0]?.passedParams).toEqual([])
		expect(calls[0]?.paramsComplete).toBe(false)
	})

	it('reads Vue script calls and template $t calls', () => {
		const { calls } = extractCalls(`<script setup>
t('scriptKey')
</script>
<template>
  <p>{{ $t('templateKey') }}</p>
</template>
`, 'src/App.vue', defaults)
		expect(calls.map((call) => call.key)).toEqual(['scriptKey', 'templateKey'])
		expect(calls.find((call) => call.key === 'templateKey')?.line).toBe(5)
	})
})
