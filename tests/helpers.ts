import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export async function withProject(files: Record<string, string>, run: (dir: string) => Promise<void>): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), 'i18n-check-'))
	try {
		for (const [path, content] of Object.entries(files)) {
			const full = join(dir, path)
			await mkdir(dirname(full), { recursive: true })
			await writeFile(full, content)
		}
		await run(dir)
	} finally {
		await rm(dir, { recursive: true, force: true })
	}
}

export const featureConfig = {
	localeGlobs: [
		'src/features/*/locales/{locale}.json',
		'src/locales/{locale}/*.json',
	],
	sourceGlobs: ['src/**/*.ts'],
	functions: ['i18n.t', 'localize', 'localizeValue', 'generateEnumOptions', 'getMessage', 'buildMessage'],
	namespace: 'none' as const,
	placeholderSyntax: 'single-brace' as const,
	allowedLowercasePrefixes: ['enums', 'errors'],
	expectedIndentation: 4,
	scriptByLocale: { en: 'latin' as const, ar: 'arabic' as const },
	rules: {
		missing: 'error' as const,
		parity: 'error' as const,
		placeholderMismatch: 'error' as const,
		placeholderSyntax: 'error' as const,
		unused: 'error' as const,
		keyConvention: 'error' as const,
		indentation: 'error' as const,
		wrongLanguage: 'error' as const,
		missingParams: 'error' as const,
		icu: 'off' as const,
	},
}

export const indentedLocale = (value: Record<string, unknown>): string => `${JSON.stringify(value, null, 4)}\n`
