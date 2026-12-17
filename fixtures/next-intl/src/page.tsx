declare function t(key: string, params?: Record<string, unknown>): string

export function Page(): string {
	return t('Home.title', { name: 'Ada' })
}
