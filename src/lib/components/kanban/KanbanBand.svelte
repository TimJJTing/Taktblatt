<script lang="ts">
	import { tick } from 'svelte';
	import type { Action } from 'svelte/action';
	import { fade } from 'svelte/transition';
	import { getDiagramLayer } from '#lib/components/diagram/diagram-layer.ts';
	import { GEOMETRY_MOTION_MS, motionDuration } from '#lib/motion.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { KanbanBand } from '#lib/scene/kanban-board.ts';
	import KanbanRow from './KanbanRow.svelte';

	let {
		band,
		id,
		expanded,
		dimmed,
		target,
		onNavigate
	}: {
		band: KanbanBand;
		id: string;
		expanded: boolean;
		dimmed: Set<string>;
		target: Action<HTMLElement, string>;
		onNavigate: (event: KeyboardEvent, id: string) => void;
	} = $props();
	const layer = getDiagramLayer();
	let content = $state<HTMLDivElement>();
	const label = $derived(m.kanban_subtasks_group({ task: band.title || m.task_untitled() }));
	$effect.pre(() => {
		if (!content) return;
		if (!expanded) {
			const active = document.activeElement;
			const taskId =
				active instanceof HTMLElement && content.contains(active)
					? active.closest<HTMLElement>('[data-diagram-task]')?.dataset.diagramTask
					: undefined;
			// Capture the shared resolver before the outgoing band loses focus.
			const resolve = taskId ? layer.returnFocus?.(taskId, null) : undefined;
			if (resolve)
				void tick().then(() => {
					if (document.activeElement === active || document.activeElement === document.body)
						resolve()?.focus({ preventScroll: true });
				});
			content.inert = true;
			content.setAttribute('aria-hidden', 'true');
			content.removeAttribute('role');
			content.removeAttribute('aria-label');
		} else {
			content.inert = false;
			content.removeAttribute('aria-hidden');
			content.setAttribute('role', 'group');
			content.setAttribute('aria-label', label);
		}
	});
</script>

<div
	{id}
	class="band relative min-w-0 overflow-hidden bg-muted"
	data-testid="kanban-band"
	data-parent={band.parentId}
	data-expanded={expanded}
	aria-hidden={expanded ? undefined : 'true'}
>
	{#if expanded}
		<div
			bind:this={content}
			role="group"
			aria-label={label}
			class="band-content"
			transition:fade={{ duration: motionDuration(GEOMETRY_MOTION_MS) }}
		>
			{#each band.rows as row, ordinal (ordinal)}
				<KanbanRow
					{row}
					rowId={`band:${band.parentId}:${ordinal}`}
					band
					{dimmed}
					{target}
					{onNavigate}
				/>
			{/each}
		</div>
	{/if}
</div>

<style>
	.band-content {
		/* Include the band border and the first row's card padding in the 2rem gap. */
		padding-block-start: calc(1.75rem - 1px);
	}
	.band:empty {
		display: none;
	}
	.band:not(:empty) {
		border-block: 1px solid var(--border);
		/* Keep the borders from adding space at the zero-height animation frame. */
		margin-block-end: -2px;
	}
	/* The geometry owner shrinks the container while the leaving cards fade. */
	.band[data-expanded='false'] > .band-content {
		position: absolute;
		inset-inline: 0;
		top: 0;
		pointer-events: none;
	}
	@media (forced-colors: active) {
		.band:not(:empty) {
			border-color: CanvasText;
		}
	}
</style>
