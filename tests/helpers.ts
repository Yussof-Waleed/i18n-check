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

export const denamoLocale = (value: Record<string, unknown>): string => `${JSON.stringify(value, null, 4)}\n`
