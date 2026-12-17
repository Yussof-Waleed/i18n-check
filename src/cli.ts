#!/usr/bin/env node

import { realpathSync, watch } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { pathToFileURL } from 'node:url'

import { check } from './check.js'
import { renderReport } from './reporters/index.js'
import type { CheckResult, PresetName, ReportFormat } from './types.js'

type CliArgs = {
	help: boolean
	fix: boolean
	watch: boolean
	preset?: PresetName
	configPath?: string
	format?: ReportFormat
}

export function parseArgs(argv: string[]): CliArgs {
	const args: CliArgs = { help: false, fix: false, watch: false }
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index]
		if (arg === '--help' || arg === '-h') args.help = true
		else if (arg === '--fix' || arg === '-f') args.fix = true
		else if (arg === '--watch' || arg === '-w') args.watch = true
		else if (arg === '--preset') args.preset = readValue(argv, ++index, '--preset') as PresetName
		else if (arg === '--config') args.configPath = readValue(argv, ++index, '--config')
		else if (arg === '--format') args.format = readValue(argv, ++index, '--format') as ReportFormat
		else throw new Error(`Unknown argument: ${arg ?? ''}`)
	}
	if (args.preset && args.preset !== 'default' && args.preset !== 'denamo') {
		throw new Error(`Unknown preset '${args.preset}'. Use default or denamo.`)
	}
	if (args.format && args.format !== 'pretty' && args.format !== 'github' && args.format !== 'json') {
		throw new Error(`Unknown format '${args.format}'. Use pretty, github, or json.`)
	}
	return args
}

function readValue(argv: string[], index: number, flag: string): string {
	const value = argv[index]
	if (!value || value.startsWith('-')) throw new Error(`${flag} requires a value`)
	return value
}

function printHelp(): void {
	console.log(`i18n-check — validate JSON locale catalogs against translation calls

Usage:
  i18n-check [options]

Options:
  -h, --help            Show this help
  -f, --fix             Remove unused keys and rewrite indentation
  -w, --watch           Re-run when files change
      --preset <name>   default or denamo
      --config <path>   Config file (.json, .mjs, or .ts)
      --format <name>   pretty, github, or json

Exit codes:
  0  No error-severity issues
  1  Error-severity issues, or a fatal error
`)
}

function defaultFormat(explicit?: ReportFormat): ReportFormat {
	if (explicit) return explicit
	if (process.env.GITHUB_ACTIONS) return 'github'
	return 'pretty'
}

async function askToFix(result: CheckResult): Promise<boolean> {
	if (!stdout.isTTY || process.env.CI) return false
	const fixable = result.issues.some((issue) => issue.fix)
	if (!fixable) return false
	const rl = createInterface({ input: stdin, output: stdout })
	const answer = (await rl.question('Apply safe fixes for unused keys and indentation? [y/N] ')).trim().toLowerCase()
	rl.close()
	return answer === 'y' || answer === 'yes'
}

async function runOnce(args: CliArgs, fix: boolean): Promise<CheckResult> {
	const result = await check({
		cwd: process.cwd(),
		preset: args.preset,
		configPath: args.configPath,
		fix,
	})
	const format = defaultFormat(args.format)
	const report = renderReport(result, format)
	if (report) console.log(report)
	return result
}

async function main(): Promise<void> {
	const args = parseArgs(process.argv.slice(2))
	if (args.help) {
		printHelp()
		return
	}

	let result = await runOnce(args, args.fix)
	const format = defaultFormat(args.format)
	if (!args.fix && !args.watch && format === 'pretty' && await askToFix(result)) {
		result = await runOnce(args, true)
	}
	if (!args.watch) {
		process.exitCode = result.hasErrors ? 1 : 0
		return
	}

	console.error('\nWatching for changes. Press Ctrl+C to exit.\n')
	let timer: ReturnType<typeof setTimeout> | undefined
	const onWatch = (_event: string, filename: string | null) => {
		if (!filename || filename.includes('node_modules') || filename.includes('.git')) return
		if (timer) clearTimeout(timer)
		timer = setTimeout(() => {
			console.error(`\nChange detected in ${filename}`)
			void runOnce(args, args.fix).then((next) => {
				process.exitCode = next.hasErrors ? 1 : 0
			}).catch((error: unknown) => {
				console.error(error instanceof Error ? error.message : error)
				process.exitCode = 1
			})
		}, 300)
	}

	let watcher
	try {
		watcher = watch(process.cwd(), { recursive: true }, onWatch)
	} catch (error) {
		console.error(error instanceof Error ? error.message : error)
		process.exitCode = result.hasErrors ? 1 : 0
		return
	}

	const stop = () => {
		watcher.close()
		process.exit(0)
	}
	process.on('SIGINT', stop)
	process.on('SIGTERM', stop)
}

function isDirectRun(): boolean {
	const entry = process.argv[1]
	if (!entry) return false
	try {
		return import.meta.url === pathToFileURL(realpathSync(entry)).href
	} catch {
		return import.meta.url === pathToFileURL(entry).href
	}
}

if (isDirectRun()) {
	main().catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : error)
		process.exitCode = 1
	})
}
