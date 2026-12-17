import { describe, expect, it } from 'vitest'

import { parseArgs } from '../src/cli.js'

describe('cli args', () => {
	it('parses flags', () => {
		expect(parseArgs(['--fix', '--watch', '--preset', 'default', '--format', 'json', '--config', 'cfg.json'])).toEqual({
			help: false,
			fix: true,
			watch: true,
			preset: 'default',
			format: 'json',
			configPath: 'cfg.json',
		})
	})

	it('rejects unknown flags and missing values', () => {
		expect(() => parseArgs(['--nope'])).toThrow(/Unknown argument/)
		expect(() => parseArgs(['--preset'])).toThrow(/requires a value/)
		expect(() => parseArgs(['--preset', 'other'])).toThrow("Unknown preset 'other'. Use default.")
		expect(() => parseArgs(['--format', 'html'])).toThrow(/Unknown format/)
	})
})
