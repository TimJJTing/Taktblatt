<script lang="ts">
	import type { Action } from 'svelte/action';
	import { KANBAN_COLUMNS, type KanbanCardRow } from '#lib/scene/kanban-board.ts';
	import KanbanCard from './KanbanCard.svelte';

	let {
		row,
		rowId,
		band = false,
		dimmed,
		target,
		onNavigate,
		openParentId = null,
		bandId,
		onToggle
	}: {
		row: KanbanCardRow;
		rowId: string;
		band?: boolean;
		dimmed: Set<string>;
		target: Action<HTMLElement, string>;
		onNavigate: (event: KeyboardEvent, id: string) => void;
		openParentId?: string | null;
		bandId?: (id: string) => string;
		onToggle?: (id: string) => void;
	} = $props();
</script>

<ul
	class="grid grid-cols-4"
	data-testid={band ? 'kanban-band-row' : 'kanban-card-row'}
	data-row={rowId}
>
	{#each KANBAN_COLUMNS as column, columnIndex (column)}
		{@const card = row[column]}
		<div
			role="presentation"
			class="min-w-0 py-1 ps-2 pe-1"
			style:grid-column={columnIndex + 1}
			data-testid="kanban-row-cell"
			data-column={column}
		>
			{#if card}
				{#key card.id}
					<li class="min-w-0">
						<KanbanCard
							{card}
							dimmed={dimmed.has(card.id)}
							{target}
							{onNavigate}
							expanded={openParentId === card.id}
							controls={bandId?.(card.id)}
							onToggle={() => onToggle?.(card.id)}
						/>
					</li>
				{/key}
			{/if}
		</div>
	{/each}
</ul>
