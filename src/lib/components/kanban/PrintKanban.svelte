<script lang="ts">
	import type { DiagramPaperProps } from '#lib/components/diagram/view-contract.ts';
	import { familySummaryText } from '#lib/components/diagram/family-summary.ts';
	import StageBadge from '#lib/components/diagram/StageBadge.svelte';
	import StatusKey from '#lib/components/diagram/StatusKey.svelte';
	import ReadyDot from '#lib/components/edit/ReadyDot.svelte';
	import { stagePaperColor } from '#lib/components/plan/colors.ts';
	import TaskStatusIcon from '#lib/components/task/TaskStatusIcon.svelte';
	import { joinList } from '#lib/domain/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { KANBAN_COLUMNS, type KanbanCard } from '#lib/scene/kanban-board.ts';
	import type { KanbanPaperItem, KanbanPaperSceneData } from '#lib/scene/kanban-paper.ts';
	import { uiIntl } from '#lib/ui-language.ts';
	import {
		cardDates,
		cardOwners,
		cardReadinessText,
		kanbanColumnLabel,
		kanbanTaskContext
	} from './card-text.ts';

	let { segment, from, to }: DiagramPaperProps = $props();
	const fragmentId = $props.id();
	const data = $derived(segment.data as KanbanPaperSceneData);
	const items = $derived(segment.items as KanbanPaperItem[]);
	const lanes = $derived(new Map(data.lanes.map((lane) => [lane.stageId, lane])));
	const locale = getLocale();
	const intl = uiIntl();

	function cardDescription(
		card: KanbanCard,
		owners: string,
		dates: string,
		summary: string
	): string {
		const readiness = cardReadinessText(card.readiness);
		const context = kanbanTaskContext(card, card.status === 'canceled' ? null : card.column, intl);
		return joinList(
			[
				card.parentId
					? m.kanban_item_context({ parent: card.parentTitle || m.task_untitled(), context })
					: context,
				...(summary ? [summary] : []),
				m.kanban_card_description({ owners, dates, readiness })
			],
			intl
		);
	}
</script>

{#snippet cardRows(cards: (KanbanCard | null)[], itemIndex: number)}
	<ul class="card-row">
		{#each cards as card, column (column)}
			{#if card}
				{@const summary = card.summary ? familySummaryText(card.summary, locale) : ''}
				{@const owners = cardOwners(card.owners, intl)}
				{@const dates = cardDates(card, intl)}
				{@const description = cardDescription(card, owners, dates, summary)}
				{@const descriptionId = `${fragmentId}-${itemIndex}-${column}-description`}
				<li class="card-cell" style:grid-column={column + 1} data-column={KANBAN_COLUMNS[column]}>
					<div
						class="paper-card"
						data-testid="sheet-kanban-card"
						data-task-id={card.id}
						role="group"
						aria-label={card.title || m.task_untitled()}
						aria-describedby={descriptionId}
					>
						<div class="title-row">
							<span class="station">
								<TaskStatusIcon status={card.status} class="size-[12px] shrink-0" />
							</span>
							<span class="ready-slot"><ReadyDot readiness={card.readiness} reserve still /></span>
							<span
								class="paper-title"
								class:finished={card.status === 'done' || card.status === 'canceled'}
								data-testid="sheet-kanban-card-title">{card.title || m.task_untitled()}</span
							>
						</div>
						<div class="metadata">{owners}</div>
						<div class="metadata">{dates}</div>
						<span id={descriptionId} class="accessible-description">{description}</span>
					</div>
				</li>
			{/if}
		{/each}
	</ul>
{/snippet}

<div class="paper-kanban" data-testid="sheet-kanban">
	<div data-part="repeat" class="repeat">
		<h2>{m.diagram_view_kanban()}</h2>
		<div class="tracks headings">
			<div aria-hidden="true"></div>
			{#each data.columns as column (column.id)}
				<div class="column-heading" data-testid="sheet-kanban-heading" data-column={column.id}>
					<span>{kanbanColumnLabel(column.id)}</span><span data-testid="kanban-count"
						>{column.count}</span
					>
				</div>
			{/each}
		</div>
		<div class="status-key"><StatusKey still /></div>
		{#if data.emptyKind !== 'none'}
			<p class="empty-board" data-testid="sheet-kanban-empty">
				{data.emptyKind === 'no-tasks' ? m.kanban_empty_tasks() : m.kanban_empty_canceled()}
			</p>
		{/if}
	</div>
	{#each items.slice(from, to) as item, offset (from + offset)}
		{@const lane = lanes.get(item.laneId)!}
		{@const headingVisible =
			item.kind === 'lane-start' || item.kind === 'lane-empty' || offset === 0}
		<div
			class="tracks item"
			data-testid="sheet-kanban-item"
			data-item={from + offset}
			data-kind={item.kind}
			data-lane={item.laneId}
		>
			<!-- Hidden headings reserve the same wrapped height before and after a split. -->
			<div class="stage-column">
				<span
					class="stem"
					style:top={headingVisible ? '24px' : '0px'}
					style:background-color={stagePaperColor(lane.color)}
					data-testid="sheet-kanban-stem"
					aria-hidden="true"
				></span>
				<div
					class="stage-heading"
					data-testid="sheet-kanban-stage"
					data-visible={headingVisible ? 'true' : 'false'}
					aria-hidden={headingVisible ? undefined : 'true'}
					style:visibility={headingVisible ? undefined : 'hidden'}
				>
					<StageBadge color={lane.color} label={m.stage_badge({ n: lane.stageNumber })} still />
					<h3 data-testid="sheet-kanban-stage-title">{lane.stageTitle}</h3>
					<p>{m.kanban_stage_count({ count: lane.count })}</p>
				</div>
			</div>
			{#if item.kind === 'band-row'}
				{@const parentTitle = item.parentTitle || m.task_untitled()}
				{@const captionVisible = item.row === 0 || offset === 0}
				<div
					class="band"
					data-testid="sheet-kanban-band"
					data-parent-id={item.parentId}
					data-parent-title={parentTitle}
					role="group"
					aria-label={m.kanban_subtasks_group({ task: parentTitle })}
				>
					<!-- Every row reserves its caption, including wrapped text and the gap. -->
					<p
						class="band-caption"
						data-testid="sheet-kanban-band-caption"
						aria-hidden={captionVisible ? undefined : 'true'}
						style:visibility={captionVisible ? undefined : 'hidden'}
					>
						{m.kanban_subtasks_group({ task: parentTitle })}
					</p>
					{@render cardRows(item.cards, from + offset)}
				</div>
			{:else if item.kind === 'lane-start' || item.kind === 'card-row'}
				{@render cardRows(item.cards, from + offset)}
			{:else}
				<p class="empty-stage" data-testid="sheet-kanban-stage-empty">{m.kanban_stage_empty()}</p>
			{/if}
		</div>
	{/each}
</div>

<style>
	.paper-kanban {
		position: relative;
		font-size: 9px;
		line-height: 12.6px;
		--band-ground: #f3f3f3;
	}
	.tracks {
		display: grid;
		grid-template-columns: 96px repeat(4, minmax(0, 1fr));
		column-gap: 4px;
	}
	.repeat {
		padding-bottom: 4px;
	}
	h2 {
		font-size: 12px;
		line-height: 16px;
		font-weight: 600;
	}
	.column-heading {
		display: flex;
		min-width: 0;
		justify-content: space-between;
		gap: 4px;
		border-bottom: 1px solid var(--color-paper-rule);
		padding: 4px 0;
		font-weight: 600;
	}
	.status-key {
		padding: 4px 0;
	}
	.status-key :global(ul) {
		column-gap: 16px;
		row-gap: 4px;
	}
	.status-key :global(li) {
		gap: 4px;
	}
	.status-key :global(svg) {
		width: 12px;
		height: 12px;
	}
	.empty-board {
		font-size: 12px;
		line-height: 16px;
	}
	.item {
		align-items: start;
		padding-bottom: 4px;
	}
	.stage-column {
		position: relative;
		min-width: 0;
		align-self: stretch;
		grid-column: 1;
	}
	.stem {
		position: absolute;
		bottom: -4px;
		left: 4px;
		width: 4px;
	}
	.stage-heading {
		position: relative;
		padding: 4px;
		overflow-wrap: anywhere;
	}
	.stage-heading :global(.stage-badge) {
		position: relative;
		font-size: 10px;
		line-height: 14px;
		padding: 2px 6px;
		border-radius: 4px;
	}
	.stage-heading h3 {
		margin: 4px 0 0 8px;
		font-size: 10px;
		line-height: 12.5px;
		font-weight: 600;
	}
	.stage-heading p {
		margin-left: 8px;
		color: var(--color-paper-ink-2);
	}
	.card-row {
		display: grid;
		grid-column: 2 / 6;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		column-gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card-cell {
		min-width: 0;
	}
	.paper-card {
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 3px;
		height: 75px;
		padding: 6px;
		border: 1px solid var(--color-paper-rule);
		border-radius: 4px;
		background: var(--color-paper);
	}
	.title-row {
		display: flex;
		gap: 3px;
		height: 29.7px;
		flex: none;
		min-width: 0;
	}
	.station {
		width: 12px;
		height: 12px;
		flex: none;
		margin-top: 1.425px;
	}
	.ready-slot {
		width: 8px;
		height: 8px;
		flex: none;
		margin-top: 3.425px;
	}
	.ready-slot :global(span) {
		width: 8px;
		height: 8px;
	}
	.paper-title {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		min-width: 0;
		overflow: hidden;
		overflow-wrap: anywhere;
		font-size: 11px;
		line-height: 14.85px;
		font-weight: 600;
	}
	.finished {
		text-decoration: line-through;
		color: var(--color-paper-ink-2);
	}
	.metadata {
		flex: none;
		height: 12.6px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--color-paper-ink-2);
		font-size: 9px;
		line-height: 12.6px;
	}
	.band {
		grid-column: 2 / 6;
		min-width: 0;
		padding: 4px 0;
		background: var(--band-ground);
		-webkit-print-color-adjust: exact;
		print-color-adjust: exact;
	}
	.band-caption {
		margin: 0 4px 3px;
		/* Round the one-line reservation up to a whole paper pixel. */
		min-height: 13px;
		font-size: 9px;
		line-height: 12.6px;
		overflow-wrap: anywhere;
	}
	.empty-stage {
		grid-column: 2 / 6;
		padding: 4px;
		color: var(--color-paper-ink-2);
	}
	.accessible-description {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
