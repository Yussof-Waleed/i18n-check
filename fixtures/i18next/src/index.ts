declare function t(key: string, params?: Record<string, unknown>): string
declare const i18next: { t: typeof t }
declare function $t(key: string, params?: Record<string, unknown>): string

export function render(): void {
	t('save', { name: 'Ada' })
	t('title')
	t('item_one', { count: 1 })
	t('item_other', { count: 2 })
	t('bold')
	i18next.t('title')
	$t('title')
}

export function Title() {
	return { i18nKey: 'title' }
}
