<script lang="ts">
	import type { Action } from 'svelte/action';
	import StageBadge from '#lib/components/diagram/StageBadge.svelte';
	import { stageColorVar } from '#lib/components/plan/colors.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { KANBAN_COLUMNS, type KanbanLane } from '#lib/scene/kanban-board.ts';
	import { kanbanRowKey } from '#lib/scene/kanban-geometry.ts';
	import KanbanBand from './KanbanBand.svelte';
	import KanbanRow from './KanbanRow.svelte';

	let {
		lane,
		dimmed,
		target,
		onNavigate,
		openParentId,
		onToggle
	}: {
		lane: KanbanLane;
		dimmed: Set<string>;
		target: Action<HTMLElement, string>;
		onNavigate: (event: KeyboardEvent, id: string) => void;
		openParentId: string | null;
		onToggle: (id: string) => void;
	} = $props();
	const prefix = $props.id();
	const bandId = (id: string) => `${prefix}-band-${encodeURIComponent(id)}`;
	const badge = $derived(m.stage_badge({ n: lane.stageNumber }));
</script>

<section
	class="relative grid border-b last:border-b-0"
	style:grid-template-columns="var(--kanban-tracks)"
	style:grid-template-rows="auto"
	role="group"
	aria-label={m.kanban_stage_group({ badge, stage: lane.stageTitle })}
	data-testid="kanban-swimlane"
	data-kanban-lane
	data-stage={lane.stageId}
>
	<div
		class="stage-heading sticky start-0 z-20 min-w-0 bg-background p-2"
		data-testid="kanban-stage-heading"
	>
		<div class="relative z-10 w-fit"><StageBadge color={lane.color} label={badge} /></div>
		<span
			class="stem absolute bottom-0 left-2 w-[4px]"
			style:background-color={stageColorVar(lane.color)}
			aria-hidden="true"
			data-testid="kanban-stem"
		></span>
		<h4
			class="relative mt-1 ml-2 text-sm leading-5 font-semibold wrap-anywhere"
			data-testid="kanban-stage-title"
		>
			{lane.stageTitle}
		</h4>
		<p class="relative ml-2 text-xs text-muted-foreground" data-testid="kanban-stage-count">
			{m.kanban_stage_count({ count: lane.count })}
		</p>
	</div>
	<div class="col-start-2 col-end-6 min-w-0">
		{#each lane.rows as row (kanbanRowKey(row))}
			<KanbanRow
				{row}
				rowId={`lane:${lane.stageId}:${kanbanRowKey(row)}`}
				{dimmed}
				{target}
				{onNavigate}
				{openParentId}
				{bandId}
				{onToggle}
			/>
			{#each KANBAN_COLUMNS as column (column)}
				{@const card = row[column]}
				{@const band = card?.isParent
					? lane.bands.find((band) => band.parentId === card.id)
					: undefined}
				{#if band}
					<KanbanBand
						{band}
						id={bandId(band.parentId)}
						expanded={openParentId === band.parentId}
						{dimmed}
						{target}
						{onNavigate}
					/>
				{/if}
			{/each}
		{/each}
		{#if !lane.count}
			<p class="px-2 pb-3 text-sm text-muted-foreground" data-testid="kanban-stage-empty">
				{m.kanban_stage_empty()}
			</p>
		{/if}
	</div>
</section>

<style>
	.stage-heading {
		grid-column: 1;
		grid-row: 1 / -1;
	}
	.stem {
		top: 1.5rem;
	}
	@media (forced-colors: active) {
		.stem {
			forced-color-adjust: none;
			background-color: CanvasText !important;
		}
	}
</style>
