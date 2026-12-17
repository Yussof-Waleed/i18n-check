import type { CheckResult } from '../types.js'

export function renderJson(result: CheckResult): string {
	return JSON.stringify(result, null, 2)
}
