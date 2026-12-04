import { tick } from 'svelte';

/** Restore focus after layout only if another control did not receive it. */
export function restoreKanbanFocus(
	from: Element | null,
	resolve: () => HTMLElement | null | undefined,
	options: {
		taskId?: string;
		onRestore?: (control: HTMLElement) => void;
	} = {}
): void {
	void tick().then(() => {
		const current = document.activeElement;
		// The stage can restore the main action before this view restores its control.
		const stageFallback =
			!from?.isConnected &&
			current instanceof HTMLElement &&
			options.taskId !== undefined &&
			current.dataset.diagramLabel === options.taskId;
		if (current !== from && current !== document.body && !stageFallback) return;
		const control = resolve();
		if (!control) return;
		control.focus({ preventScroll: true });
		options.onRestore?.(control);
	});
}
