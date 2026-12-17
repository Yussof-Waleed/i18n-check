declare function t(key: string, params?: Record<string, unknown>): string
declare const i18next: { t: typeof t }
declare function $t(key: string, params?: Record<string, unknown>): string

export function render(): void {
	t('save', { name: 'Ada' })
	t('title')
	i18next.t('title')
	$t('title')
}
