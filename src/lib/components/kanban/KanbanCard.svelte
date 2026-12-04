<script lang="ts">
	import { mergeProps } from 'bits-ui';
	import type { Action } from 'svelte/action';
	import Hint from '#lib/components/app/Hint.svelte';
	import { familySummaryText } from '#lib/components/diagram/family-summary.ts';
	import TaskStatusIcon from '#lib/components/task/TaskStatusIcon.svelte';
	import { getDiagramLayer } from '#lib/components/diagram/diagram-layer.ts';
	import ReadyDot from '#lib/components/edit/ReadyDot.svelte';
	import { markColorLevel } from '#lib/components/plan/colors.ts';
	import { motionDuration } from '#lib/motion.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { KanbanCard } from '#lib/scene/kanban-board.ts';
	import { getEditing } from '#lib/state/editing.svelte.ts';
	import { uiIntl } from '#lib/ui-language.ts';
	import { cardDates, cardOwners, cardReadinessText, kanbanTaskContext } from './card-text.ts';
	interface Props {
		card: KanbanCard;
		dimmed: boolean;
		target: Action<HTMLElement, string>;
		onNavigate: (event: KeyboardEvent, id: string) => void;
		expanded?: boolean;
		controls?: string;
		onToggle?: () => void;
	}
	let { card, dimmed, target, onNavigate, expanded = false, controls, onToggle }: Props = $props();
	const editing = getEditing();
	const layer = getDiagramLayer();
	function openDetails(from: HTMLElement) {
		editing.openDetails(card.id, from, layer.returnFocus?.(card.id, from));
	}
	const intl = uiIntl();
	const cardId = $props.id();
	const descId = `${cardId}-description`;
	const summaryId = `${cardId}-summary`;
	const summary = $derived(card.summary ? familySummaryText(card.summary, getLocale()) : '');
	const title = $derived(card.title || m.task_untitled());
	const owners = $derived(cardOwners(card.owners, intl));
	const dates = $derived(cardDates(card, intl));
	const readiness = $derived(cardReadinessText(card.readiness));
	const count = $derived(new Intl.NumberFormat(intl).format(card.summary?.total ?? 0));
	const toggleLabel = $derived(
		expanded
			? m.kanban_subtasks_hide({ task: title })
			: m.kanban_subtasks_show({ task: title, count })
	);
	const context = $derived(
		kanbanTaskContext(card, card.status === 'canceled' ? null : card.column, intl)
	);
	const label = $derived(
		m.kanban_card_action({
			task: title,
			context: card.parentId
				? m.kanban_item_context({ parent: card.parentTitle || m.task_untitled(), context })
				: context
		})
	);
	const level = $derived(markColorLevel('todo', 'line', dimmed));
	function stationClick(event: MouseEvent) {
		if (editing.routeFocus.lastPointerType === 'touch')
			editing.routeFocus.toggleTouch(
				card.id,
				editing.routeFocus.tokenFor(event.currentTarget as Element)
			);
	}
</script>

<div
	role="group"
	class="card relative grid min-w-0 gap-1 rounded-md border bg-background p-2 text-sm"
	style:--kanban-mix="{level}%"
	style:--kanban-paint-duration="{motionDuration(150)}ms"
	data-dimmed={dimmed}
	style:transition-duration="{motionDuration(150)}ms"
	data-diagram-task={card.id}
	data-diagram-parent={card.parentId}
	data-testid="kanban-card"
	data-route-focus="keyboard"
	use:target={card.id}
	onpointerenter={(event) =>
		editing.routeFocus.hoverEnter(
			card.id,
			editing.routeFocus.tokenFor(event.currentTarget),
			event.pointerType
		)}
	onpointerleave={(event) =>
		editing.routeFocus.hoverLeave(
			editing.routeFocus.tokenFor(event.currentTarget),
			event.pointerType
		)}
>
	<div class="flex min-w-0 items-center justify-between">
		<button
			type="button"
			class="flex size-6 shrink-0 items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:size-11"
			aria-label={m.kanban_route_action({ task: title })}
			data-route-touch
			data-route-target={card.id}
			data-route-focus="keyboard"
			use:target={card.id}
			onclick={stationClick}
			><span
				class="status-icon flex size-4 shrink-0"
				data-diagram-station={card.id}
				aria-hidden="true"><TaskStatusIcon status={card.status} /></span
			></button
		>
		{#if card.isParent}
			<Hint text={toggleLabel} keepOpenOnClick>
				{#snippet child({ props })}
					<button
						{...mergeProps(props, { onclick: onToggle })}
						type="button"
						class="flex h-6 w-11 shrink-0 items-center justify-center gap-0.5 rounded-sm text-xs tabular-nums hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:h-11"
						aria-label={toggleLabel}
						aria-expanded={expanded}
						aria-controls={controls}
						data-testid="kanban-subtasks-toggle"
					>
						<svg
							class="toggle-icon size-3 shrink-0"
							viewBox="0 0 12 12"
							fill="none"
							stroke="currentColor"
							stroke-width="1.5"
							aria-hidden="true"
						>
							<path d="M2 6h8" />
							<path
								d="M6 2v8"
								class="toggle-stem"
								style:transform={expanded ? 'scaleY(0)' : 'scaleY(1)'}
								style:transition-duration="{motionDuration(150)}ms"
							/>
						</svg>
						<span class="min-w-0 truncate" class:invisible={expanded} aria-hidden="true"
							>{count}</span
						>
					</button>
				{/snippet}
			</Hint>
		{:else}
			<span class="h-full w-11 shrink-0" aria-hidden="true"></span>
		{/if}
	</div>
	<Hint text={title}
		>{#snippet child({ props })}<button
				{...mergeProps(props, {
					onclick: (event: MouseEvent) => openDetails(event.currentTarget as HTMLElement),
					onkeydown: (event: KeyboardEvent) => onNavigate(event, card.id)
				})}
				type="button"
				class="flex h-full min-h-0 min-w-0 items-start gap-1 rounded-sm text-left text-sm leading-5 focus-visible:outline-2 focus-visible:outline-ring"
				aria-label={label}
				aria-describedby={[
					descId,
					summary ? summaryId : '',
					typeof props['aria-describedby'] === 'string' ? props['aria-describedby'] : ''
				]
					.filter(Boolean)
					.join(' ')}
				data-diagram-label={card.id}
				data-route-target={card.id}
				data-route-focus="keyboard"
				use:target={card.id}
			>
				<span class="mt-1.5" aria-hidden="true"
					><ReadyDot readiness={card.readiness} reserve color="var(--kanban-ready)" /></span
				><span
					class:line-through={card.status === 'done' || card.status === 'canceled'}
					class:secondary={card.status === 'done' || card.status === 'canceled'}
					data-testid="kanban-card-title"
					class="title min-w-0 font-medium wrap-anywhere">{title}</span
				>
			</button>{/snippet}</Hint
	>
	{#if summary}<p id={summaryId} class="sr-only" data-testid="kanban-card-summary">
			{summary}
		</p>{/if}
	<Hint text={owners} focusable={false}
		>{#snippet child({ props })}<div
				{...props}
				class="secondary h-4 min-w-0 truncate text-xs leading-4"
			>
				{owners}
			</div>{/snippet}</Hint
	>
	<Hint text={dates} focusable={false}
		>{#snippet child({ props })}<div
				{...props}
				class="secondary h-4 min-w-0 truncate text-xs leading-4"
			>
				{dates}
			</div>{/snippet}</Hint
	>
	<span id={descId} class="sr-only">{m.kanban_card_description({ owners, dates, readiness })}</span>
</div>

<style>
	.toggle-stem {
		transform-origin: center;
		transition-property: transform;
	}
	.title {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		line-height: 1.25rem;
	}
	.card {
		--control-row-height: 1.5rem;
		--kanban-ink: var(--foreground);
		--kanban-secondary: var(--muted-foreground);
		--kanban-ready: var(--ready);
		color: var(--kanban-ink);
		border-color: var(--kanban-secondary);
		box-sizing: border-box;
		/* Reserve all four slots, three gaps, padding and borders on every card. */
		height: calc(6.25rem + var(--control-row-height) + 2px);
		grid-template-rows: var(--control-row-height) 2.5rem 1rem 1rem;
		transition-property: border-color, color;
	}
	.card[data-dimmed='true'] {
		--kanban-ink: color-mix(in oklab, var(--foreground) var(--kanban-mix), var(--background));
		--kanban-secondary: color-mix(
			in oklab,
			var(--muted-foreground) var(--kanban-mix),
			var(--background)
		);
		--kanban-ready: color-mix(in oklab, var(--ready) var(--kanban-mix), var(--background));
	}
	.card:has(:focus-visible) {
		z-index: 15;
	}
	.secondary {
		color: var(--kanban-secondary);
		transition: color var(--kanban-paint-duration);
	}
	@media (pointer: coarse) {
		.card {
			--control-row-height: 2.75rem;
		}
	}
	.card :global(.ready-dot) {
		transition: background-color var(--kanban-paint-duration);
	}
	/* The global reduced-motion rule keeps a 0.01 ms transition. Remove it here. */
	@media (prefers-reduced-motion: reduce) {
		.card,
		.card :global(*) {
			animation: none !important;
			transition: none !important;
		}
	}
	@media (forced-colors: active) {
		.card,
		.card[data-dimmed='true'] {
			--kanban-ink: CanvasText;
			--kanban-secondary: CanvasText;
			--kanban-ready: CanvasText;
			border-color: CanvasText !important;
		}
		.status-icon {
			color: CanvasText !important;
		}
		.toggle-icon {
			forced-color-adjust: none;
			stroke: CanvasText;
		}
	}
</style>
