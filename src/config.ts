import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'

import ts from 'typescript'

import { defaultPreset } from './presets/default.js'
import type { PresetName, ResolvedConfig, UserConfig } from './types.js'

const CONFIG_FILES = [
	'i18n-check.config.ts',
	'i18n-check.config.mjs',
	'i18n-check.config.js',
	'i18n-check.config.json',
]

export function assertPreset(name: string | undefined): PresetName {
	if (name === undefined || name === 'default') return 'default'
	throw new Error(`Unknown preset '${name}'. Use default.`)
}

export function presetByName(name: PresetName): ResolvedConfig {
	assertPreset(name)
	return structuredClone(defaultPreset)
}

export function applyUserConfig(base: ResolvedConfig, user: UserConfig): ResolvedConfig {
	const next: ResolvedConfig = { ...base }
	if (user.locales) next.locales = user.locales
	if (user.sourceLocale) next.sourceLocale = user.sourceLocale
	if (user.localeGlobs) next.localeGlobs = user.localeGlobs
	if (user.sourceGlobs) next.sourceGlobs = user.sourceGlobs
	if (user.ignoreGlobs) next.ignoreGlobs = user.ignoreGlobs
	if (user.functions) next.functions = user.functions
	if (user.namespace) next.namespace = user.namespace
	if (user.placeholderSyntax) next.placeholderSyntax = user.placeholderSyntax
	if (user.allowedLowercasePrefixes) next.allowedLowercasePrefixes = user.allowedLowercasePrefixes
	if (user.expectedIndentation !== undefined) next.expectedIndentation = user.expectedIndentation
	if (user.scriptByLocale) next.scriptByLocale = { ...base.scriptByLocale, ...user.scriptByLocale }
	if (user.ignoreKeys) next.ignoreKeys = user.ignoreKeys
	if (user.rules) next.rules = { ...base.rules, ...user.rules }
	return next
}

async function importConfigModule(file: string): Promise<UserConfig> {
	if (file.endsWith('.json')) {
		const raw = await readFile(file, 'utf8')
		return JSON.parse(raw) as UserConfig
	}

	let modulePath = file
	if (file.endsWith('.ts')) {
		const source = await readFile(file, 'utf8')
		const compiled = ts.transpileModule(source, {
			compilerOptions: {
				module: ts.ModuleKind.ESNext,
				target: ts.ScriptTarget.ES2022,
			},
		}).outputText
		const dir = await mkdtemp(join(tmpdir(), 'i18n-check-config-'))
		modulePath = join(dir, 'config.mjs')
		await writeFile(modulePath, compiled, 'utf8')
	}

	const loaded = await import(pathToFileURL(modulePath).href) as { default?: UserConfig }
	return loaded.default ?? (loaded as UserConfig)
}

export async function loadUserConfig(cwd: string, configPath?: string): Promise<UserConfig | undefined> {
	if (configPath) {
		const absolute = isAbsolute(configPath) ? configPath : join(cwd, configPath)
		return importConfigModule(absolute)
	}

	for (const name of CONFIG_FILES) {
		try {
			return await importConfigModule(join(cwd, name))
		} catch (error) {
			if (isMissingFile(error)) continue
			throw error
		}
	}
	return undefined
}

function isMissingFile(error: unknown): boolean {
	if (!(error instanceof Error) || !('code' in error)) return false
	const code = (error as NodeJS.ErrnoException).code
	return code === 'ENOENT' || code === 'ERR_MODULE_NOT_FOUND'
}

export async function resolveConfig(cwd: string, options: { preset?: PresetName; configPath?: string } = {}): Promise<ResolvedConfig> {
	const file = await loadUserConfig(cwd, options.configPath)
	const presetName = assertPreset(options.preset ?? file?.preset)
	const base = presetByName(presetName)
	if (!file) return base
	const { preset: _preset, ...rest } = file
	return applyUserConfig(base, rest)
}
