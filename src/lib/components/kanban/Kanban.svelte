<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { overlayScrollbar } from '#lib/components/app/overlay-scrollbar.ts';
	import { workspaceLayout } from '#lib/components/app/app-layout.svelte.ts';
	import { diagramRouteTargets } from '#lib/components/diagram/diagram-layer.ts';
	import { revealTarget, taskFocusTarget } from '#lib/components/diagram/diagram-focus.ts';
	import StatusKey from '#lib/components/diagram/StatusKey.svelte';
	import type { DiagramViewProps } from '#lib/components/diagram/view-contract.ts';
	import { effectiveDependencyGraph, routeFocusModel } from '#lib/domain/route.ts';
	import { GEOMETRY_MOTION_EASING, GEOMETRY_MOTION_MS, motionDuration } from '#lib/motion.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { KANBAN_COLUMNS, kanbanSwimlanes } from '#lib/scene/kanban-board.ts';
	import {
		kanbanCurveIntersectsRect,
		kanbanNodeEdges,
		kanbanScene,
		type KanbanCardGeometry,
		type KanbanRect
	} from '#lib/scene/kanban-scene.ts';
	import {
		KanbanGeometryCache,
		kanbanConnectorSurfaces,
		kanbanMotionKey,
		kanbanMotionSnapshot,
		selectKanbanConnectors,
		type KanbanSurface
	} from '#lib/scene/kanban-geometry.ts';
	import { getEditing } from '#lib/state/editing.svelte.ts';
	import { getWorkspace } from '#lib/state/workspace.svelte.ts';
	import { GANTT_HEIGHT } from '#lib/state/viewer.svelte.ts';
	import { kanbanColumnLabel } from './card-text.ts';
	import { restoreKanbanFocus } from './kanban-focus.ts';
	import KanbanSwimlane from './KanbanSwimlane.svelte';
	let { class: className, onReveal }: DiagramViewProps = $props();
	const clipId = $props.id();
	const ws = getWorkspace();
	const editing = getEditing();
	const board = $derived(kanbanSwimlanes(ws.plan, ws.index));
	let openParentId = $state<string | null>(null);
	let openPlanId = untrack(() => ws.plan.id);
	$effect.pre(() => {
		const nextPlanId = ws.plan.id;
		if (
			nextPlanId !== openPlanId ||
			(openParentId !== null &&
				!board.lanes.some((lane) => lane.bands.some((band) => band.parentId === openParentId)))
		) {
			openPlanId = nextPlanId;
			openParentId = null;
		}
	});
	const visualRows = $derived(
		board.lanes.flatMap((lane) =>
			lane.rows.flatMap((row) => [
				row,
				...KANBAN_COLUMNS.flatMap((column) =>
					row[column]?.id === openParentId
						? (lane.bands.find((band) => band.parentId === openParentId)?.rows ?? [])
						: []
				)
			])
		)
	);
	const rows = $derived(
		visualRows.flatMap((row) =>
			KANBAN_COLUMNS.flatMap((column) => {
				const card = row[column];
				return card
					? [{ id: card.id, isParent: card.isParent, expanded: card.id === openParentId }]
					: [];
			})
		)
	);
	function toggleBand(id: string) {
		openParentId = openParentId === id ? null : id;
	}

	const ids = $derived(rows.map((row) => row.id));
	const targets = diagramRouteTargets(() => ids);
	const graph = $derived(effectiveDependencyGraph(ws.index));
	const edges = $derived(
		kanbanNodeEdges(ws.index, new Set(ids), (id) => ws.index.byId.get(id)?.parentId ?? null, graph)
	);
	const route = $derived(routeFocusModel(graph, ws.index, rows, edges, editing.routeId));
	const dimmed = $derived(
		new Set(
			ws.plan.tasks
				.filter((task) => route.active && !route.onRouteRowIds.has(task.id))
				.map((task) => task.id)
		)
	);
	let root = $state<HTMLElement>(undefined!);
	let vertical: HTMLDivElement;
	let strip: HTMLDivElement;
	let content: HTMLDivElement;
	let bands = $state.raw<{ id: string; box: KanbanRect }[]>([]);
	let surfaces = $state.raw<KanbanSurface[]>([]);
	let geometry = $state.raw(new Map<string, KanbanCardGeometry>());
	let viewport = $state.raw<KanbanRect>({ x: 0, y: 0, w: 0, h: 0 });
	let connectorEdges = $state.raw<typeof edges>([]);
	const scene = $derived(kanbanScene({ edges: connectorEdges, route, cards: geometry, viewport }));
	const familyPaths = $derived(
		scene.familyPaths.map((path) => ({
			...path,
			crossings: surfaces.filter((surface) => kanbanCurveIntersectsRect(path, surface.box, 3.5))
		}))
	);
	const dependencyPaths = $derived(
		scene.paths.map((path) => ({
			...path,
			crossings: surfaces.filter((surface) => kanbanCurveIntersectsRect(path, surface.box, 4))
		}))
	);
	const crossedSurfaces = $derived([
		...new Map(
			[...familyPaths, ...dependencyPaths].flatMap((path) =>
				path.crossings.map((surface) => [surface.id, surface] as const)
			)
		).values()
	]);
	const surfaceClipId = (id: string) => `${clipId}-surface-${encodeURIComponent(id)}`;
	type CardNode = { node: HTMLElement; dot: HTMLElement; parentId?: string };
	const cache = new KanbanGeometryCache<CardNode, HTMLElement, Animation>();
	let connectorIds = new Set<string>();
	let surfaceIds: string[] = [];
	let bandIds: string[] = [];
	let motionReach = { x: 0, y: 0 };
	let frame = 0;
	let motionFrame = 0;
	function sampleMotion() {
		measureConnectors();
		if (cache.animations.size) motionFrame = requestAnimationFrame(sampleMotion);
	}
	let scrollTop = $state(0);
	/** Scrolling moves the clip window through the cached content geometry. */
	function updateViewport() {
		if (!content?.isConnected || !vertical || !strip) return;
		scrollTop = vertical.scrollTop;
		const base = content.getBoundingClientRect();
		const v = vertical.getBoundingClientRect();
		const h = strip.getBoundingClientRect();
		const heading = content.querySelector<HTMLElement>('[data-kanban-heading]');
		const left =
			Math.max(v.left, h.left) + parseFloat(getComputedStyle(strip).scrollPaddingInlineStart);
		const top = Math.max(v.top, h.top) + (heading?.offsetHeight ?? 0);
		viewport = {
			x: left - base.left,
			y: top - base.top,
			w: Math.max(0, Math.min(v.right, h.right) - left),
			h: Math.max(0, Math.min(v.bottom, h.bottom) - top)
		};
	}
	function scrollViewport() {
		updateViewport();
		selectConnectors();
		geometry = new Map([...connectorIds].map((id) => [id, cache.cards.get(id)!]));
		const nextBands = bandIds.flatMap((id) => {
			const box = cache.bands.get(id);
			return box ? [{ id, box }] : [];
		});
		bands = nextBands;
		surfaces = connectorSurfaces(nextBands);
	}
	function contentRect(box: DOMRect, base: DOMRect): KanbanRect {
		return {
			x: box.left - base.left,
			y: box.top - base.top,
			w: box.width,
			h: box.height
		};
	}
	function readCard(card: CardNode, base: DOMRect): KanbanCardGeometry {
		const dot = card.dot.getBoundingClientRect();
		return {
			box: contentRect(card.node.getBoundingClientRect(), base),
			station: { x: dot.left + dot.width / 2 - base.left, y: dot.top + dot.height / 2 - base.top },
			stationRadius: dot.width / 2,
			parentId: card.parentId
		};
	}
	/** Select swept candidates on layout, route or clip changes, outside the motion sampler. */
	function selectConnectors() {
		const selected = selectKanbanConnectors({
			edges,
			route,
			cards: cache.cards,
			bandIds: [...cache.bandNodes.keys()],
			viewport,
			motionReach
		});
		connectorEdges = selected.edges;
		connectorIds = selected.ids;
		surfaceIds = selected.surfaceIds;
		bandIds = selected.bandIds;
	}
	/** Sample only connector endpoints and possible crossing surfaces during motion. */
	function measureConnectors() {
		if (!content?.isConnected) return;
		updateViewport();
		if (!connectorIds.size) {
			if (geometry.size) geometry = new Map();
			if (surfaces.length) surfaces = [];
			if (bands.length) bands = [];
			return;
		}
		const base = content.getBoundingClientRect();
		const next = new Map(
			[...connectorIds].flatMap((id) => {
				const card = cache.cardNodes.get(id);
				if (!card?.node.isConnected) return [];
				const measured = readCard(card, base);
				cache.cards.set(id, measured);
				return [[id, measured] as const];
			})
		);
		const nextBands = bandIds.flatMap((id) => {
			const node = cache.bandNodes.get(id);
			if (!node?.isConnected || !node.firstElementChild) return [];
			const box = contentRect(node.getBoundingClientRect(), base);
			cache.bands.set(id, box);
			return [{ id, box }];
		});
		for (const id of surfaceIds) {
			const card = cache.cardNodes.get(id);
			const cached = cache.cards.get(id);
			if (!card?.node.isConnected || !cached || next.has(id)) continue;
			cache.cards.set(id, {
				...cached,
				box: contentRect(card.node.getBoundingClientRect(), base)
			});
		}
		bands = nextBands;
		surfaces = connectorSurfaces(nextBands);
		geometry = next;
	}
	function connectorSurfaces(nextBands: { id: string; box: KanbanRect }[]): KanbanSurface[] {
		return kanbanConnectorSurfaces(
			nextBands,
			new Map(
				surfaceIds.flatMap((id) => {
					const card = cache.cardNodes.get(id);
					const measured = cache.cards.get(id);
					return card?.node.isConnected && measured ? [[id, measured] as const] : [];
				})
			)
		);
	}
	function measureNow() {
		if (!content?.isConnected) return;
		updateViewport();
		const base = content.getBoundingClientRect();
		cache.cardNodes.clear();
		cache.cards.clear();
		for (const node of content.querySelectorAll<HTMLElement>('[data-diagram-task]')) {
			const dot = node.querySelector<HTMLElement>('[data-diagram-station]');
			if (!dot) continue;
			const card = { node, dot, parentId: node.dataset.diagramParent };
			cache.cardNodes.set(node.dataset.diagramTask!, card);
			cache.cards.set(node.dataset.diagramTask!, readCard(card, base));
		}
		cache.bandNodes = new Map(
			[...content.querySelectorAll<HTMLElement>('[data-kanban-band]')]
				.filter((node) => node.firstElementChild)
				.map((node) => [node.dataset.parent!, node])
		);
		cache.bands = new Map(
			[...cache.bandNodes].map(([id, node]) => [
				id,
				contentRect(node.getBoundingClientRect(), base)
			])
		);
		selectConnectors();
		measureConnectors();
	}
	function measure() {
		// The motion sampler already owns the necessary reads until all moves settle.
		if (cache.animations.size) return;
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			if (cache.animations.size) measureConnectors();
			else {
				motionReach = { x: 0, y: 0 };
				measureNow();
			}
		});
	}
	$effect(() => {
		void ids;
		void board;
		tick().then(measure);
	});
	$effect(() => {
		void route;
		void edges;
		tick().then(() => {
			selectConnectors();
			measureConnectors();
		});
	});
	onMount(() => {
		const observer = new ResizeObserver(measure);
		observer.observe(root);
		observer.observe(vertical);
		observer.observe(strip);
		observer.observe(content);
		// A leaving band can remove its last card after its height animation ends.
		const mutations = new MutationObserver((records) => {
			if (
				records.some(({ target }) => target instanceof HTMLElement && target.matches(bandSelector))
			)
				measure();
		});
		mutations.observe(content, { childList: true, subtree: true });
		measure();
		return () => {
			motionRevision++;
			observer.disconnect();
			mutations.disconnect();
			cancelAnimationFrame(frame);
			cancelAnimationFrame(motionFrame);
			for (const animation of cache.animations.values()) animation.cancel();
			cache.animations.clear();
		};
	});
	function revealCard(control: HTMLElement) {
		const box = control.closest<HTMLElement>('[data-diagram-task]');
		if (!box) return;
		const bounds = box.getBoundingClientRect();
		const verticalStyle = getComputedStyle(vertical);
		const stripStyle = getComputedStyle(strip);
		const padding = (value: string) => Number.parseFloat(value) || 0;
		const height =
			vertical.clientHeight -
			padding(verticalStyle.scrollPaddingTop) -
			padding(verticalStyle.scrollPaddingBottom);
		const width =
			strip.clientWidth -
			padding(stripStyle.scrollPaddingLeft) -
			padding(stripStyle.scrollPaddingRight);
		const fits = bounds.height <= height && bounds.width <= width;
		revealTarget(fits ? box : control, root, onReveal);
	}
	function reveal(id: string) {
		const action = taskFocusTarget(root, id);
		if (action) revealCard(action);
	}

	function revealFocused(event: FocusEvent) {
		const target = event.target;
		if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
		revealCard(target);
	}
	function navigate(event: KeyboardEvent, id: string) {
		const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
		if (!keys.includes(event.key)) return;
		event.preventDefault();
		const row = visualRows.find((row) => KANBAN_COLUMNS.some((column) => row[column]?.id === id));
		if (!row) return;
		const col = KANBAN_COLUMNS.findIndex((column) => row[column]?.id === id);
		const column = KANBAN_COLUMNS[col];
		let next = id;
		if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			const step = event.key === 'ArrowRight' ? 1 : -1;
			for (
				let neighbor = col + step;
				neighbor >= 0 && neighbor < KANBAN_COLUMNS.length;
				neighbor += step
			) {
				const card = row[KANBAN_COLUMNS[neighbor]];
				if (card) {
					next = card.id;
					break;
				}
			}
		} else {
			const cards = visualRows.flatMap((row) => (row[column] ? [row[column]!] : []));
			let ordinal = cards.findIndex((card) => card.id === id);
			if (event.key === 'Home') ordinal = 0;
			else if (event.key === 'End') ordinal = cards.length - 1;
			else if (event.key === 'ArrowUp') ordinal = Math.max(0, ordinal - 1);
			else ordinal = Math.min(cards.length - 1, ordinal + 1);
			next = cards[ordinal].id;
		}
		if (next) {
			taskFocusTarget(root, next)?.focus({ preventScroll: true });
			reveal(next);
		}
	}
	const columnIds = () =>
		KANBAN_COLUMNS.map((column) =>
			visualRows.flatMap((row) => (row[column] ? [row[column]!.id] : []))
		);
	let previous = untrack(columnIds);
	let planId = untrack(() => ws.plan.id);
	let motionRevision = 0;
	const bandSelector = '[data-kanban-band]';
	const movingSelector = `[data-kanban-lane], ${bandSelector}, [data-row], [data-diagram-task]`;
	const motionKey = (node: HTMLElement) => kanbanMotionKey(node.dataset);
	/** Read content coordinates so reveal scrolling does not become a card move. */
	function motionPosition(node: HTMLElement, origin: DOMRect): { x: number; y: number } {
		const box = node.getBoundingClientRect();
		return {
			x: box.left - origin.left + strip.scrollLeft,
			y: box.top - origin.top + strip.scrollTop
		};
	}
	$effect.pre(() => {
		void board;
		void rows;
		if (!root || !strip) return;
		const revision = ++motionRevision;
		const duration = motionDuration(GEOMETRY_MOTION_MS);
		const origin = strip.getBoundingClientRect();
		const { before, heights } = kanbanMotionSnapshot();
		for (const node of root.querySelectorAll<HTMLElement>(movingSelector)) {
			if (node.matches(bandSelector)) {
				const box = node.getBoundingClientRect();
				heights.set(motionKey(node), box.height);
				// An empty hidden container has no position from which to move.
				if (!box.width) continue;
			}
			before.set(motionKey(node), motionPosition(node, origin));
		}
		untrack(() => {
			// Hold the current heights through the DOM update, including interrupted changes.
			for (const node of root.querySelectorAll<HTMLElement>(bandSelector)) {
				if (duration) node.style.height = `${heights.get(motionKey(node)) ?? 0}px`;
				else node.style.removeProperty('height');
			}
			for (const animation of cache.animations.values()) animation.cancel();
			cache.animations.clear();
		});
		tick().then(() => {
			if (!root?.isConnected || !strip || revision !== motionRevision) return;
			if (!duration) {
				measure();
				return;
			}
			// Animate band height first. Flow then carries the displaced rows and lanes.
			// Measure their remaining moves from these starting heights to avoid a second move.
			let bandTravel = 0;
			for (const node of root.querySelectorAll<HTMLElement>(bandSelector)) {
				const key = `height:${motionKey(node)}`;
				const from = heights.get(motionKey(node)) ?? 0;
				const to =
					node.dataset.expanded === 'true'
						? (node.firstElementChild?.getBoundingClientRect().height ?? 0) +
							parseFloat(getComputedStyle(node).borderTopWidth) +
							parseFloat(getComputedStyle(node).borderBottomWidth)
						: 0;
				bandTravel += Math.abs(to - from);
				if (from === to) {
					node.style.removeProperty('height');
					continue;
				}
				const animation = node.animate([{ height: `${from}px` }, { height: `${to}px` }], {
					duration,
					easing: GEOMETRY_MOTION_EASING,
					fill: 'both'
				});
				cache.animations.set(key, animation);
				animation.onfinish = () => {
					if (cache.animations.get(key) !== animation) return;
					cache.animations.delete(key);
					node.style.removeProperty('height');
					animation.cancel();
					measure();
					const active = document.activeElement;
					if (active instanceof HTMLElement && root?.contains(active)) revealCard(active);
				};
				animation.oncancel = () => {
					if (cache.animations.get(key) === animation) cache.animations.delete(key);
				};
			}
			const nodes = [...root.querySelectorAll<HTMLElement>(movingSelector)];
			const origin = strip.getBoundingClientRect();
			const deltas = new Map<HTMLElement, { x: number; y: number }>(
				nodes.map((node) => {
					const old = before.get(motionKey(node));
					const next = motionPosition(node, origin);
					return [node, { x: old ? old.x - next.x : 0, y: old ? old.y - next.y : 0 }];
				})
			);
			motionReach = {
				x: Math.max(0, ...[...deltas.values()].map(({ x }) => Math.abs(x))),
				y: bandTravel + Math.max(0, ...[...deltas.values()].map(({ y }) => Math.abs(y)))
			};
			for (const node of nodes) {
				const key = motionKey(node);
				if (!before.has(key)) continue;
				// A child receives only the part of the move that its ancestor does not carry.
				const parent = node.parentElement?.closest<HTMLElement>(movingSelector);
				const ancestor = parent ? deltas.get(parent) : undefined;
				const delta = deltas.get(node)!;
				const x = delta.x - (ancestor?.x ?? 0),
					y = delta.y - (ancestor?.y ?? 0);
				if (!x && !y) continue;
				const animation = node.animate(
					// Positional offsets preserve the shared overlay and sticky stacking order.
					[
						{ left: `${x}px`, top: `${y}px` },
						{ left: '0px', top: '0px' }
					],
					{ duration, easing: GEOMETRY_MOTION_EASING }
				);
				cache.animations.set(key, animation);
				const finish = () => {
					if (cache.animations.get(key) !== animation) return;
					cache.animations.delete(key);
					measure();
					const active = document.activeElement;
					if (active instanceof HTMLElement && root?.contains(active)) {
						const id = active.closest<HTMLElement>('[data-diagram-task]')?.dataset.diagramTask;
						if (id) reveal(id);
					}
				};
				animation.onfinish = finish;
				animation.oncancel = () => {
					if (cache.animations.get(key) === animation) cache.animations.delete(key);
					measure();
				};
			}
			cancelAnimationFrame(motionFrame);
			measureNow();
			sampleMotion();
		});
	});
	$effect.pre(() => {
		const current = columnIds();
		const nextPlan = ws.plan.id;
		const active = document.activeElement as HTMLElement | null;
		const card = active?.closest<HTMLElement>('[data-diagram-task]');
		const id = card?.dataset.diagramTask;
		const station = !!active?.hasAttribute('data-route-touch');
		const toggle = active?.hasAttribute('data-kanban-toggle');
		const old = previous;
		previous = current;
		if (planId !== nextPlan) {
			planId = nextPlan;
			if (vertical) vertical.scrollTop = 0;
			if (strip) strip.scrollLeft = 0;
			return;
		}
		if (!id || !root?.contains(active)) return;
		const priorColumn = old.findIndex((c) => c.includes(id));
		if (priorColumn < 0) return;
		const nextIds = current.flat();
		if (nextIds.includes(id)) {
			restoreKanbanFocus(
				active,
				() =>
					root.querySelector<HTMLElement>(
						`[data-diagram-task="${CSS.escape(id)}"] ${station ? '[data-route-touch]' : toggle ? '[data-kanban-toggle]' : '[data-diagram-label]'}`
					),
				{ taskId: id, onRestore: revealCard }
			);
		}
	});
</script>

<div
	bind:this={root}
	role="group"
	aria-label={m.diagram_view_kanban()}
	class="relative flex min-h-21 min-w-0 flex-1 flex-col rounded-md border bg-background {className ??
		''}"
	data-testid="kanban"
	data-kanban
	style:max-height="{(workspaceLayout.split ? GANTT_HEIGHT.max : GANTT_HEIGHT.narrowMax) * 100}dvh"
	onfocusin={revealFocused}
>
	<div
		bind:this={vertical}
		use:overlayScrollbar={{ axis: 'y' }}
		onscroll={scrollViewport}
		role="region"
		aria-label={m.kanban_scroll()}
		class="min-h-0 flex-1 scroll-pt-10 overflow-y-auto"
		data-testid="kanban-scroll"
		data-diagram-scroller
	>
		<div
			bind:this={strip}
			use:overlayScrollbar={{ axis: 'x', host: root }}
			onscroll={scrollViewport}
			role="region"
			aria-label={m.kanban_strip()}
			class="relative z-[1] min-w-0 overflow-x-auto"
			style:container-type="inline-size"
			style:scroll-padding-inline-start="6rem"
			style:--kanban-scroll-top="{scrollTop}px"
			data-testid="kanban-strip"
			data-diagram-scroller
		>
			<div
				bind:this={content}
				class="kanban-content relative min-w-[36rem]"
				style="--kanban-tracks: 6rem repeat(4, minmax(7.5rem, 1fr));"
			>
				<div
					class="relative z-30 grid border-b bg-background"
					style:grid-template-columns="var(--kanban-tracks)"
					style:transform="translateY(var(--kanban-scroll-top, 0px))"
				>
					<div class="sticky start-0 z-10 bg-background" aria-hidden="true"></div>
					{#each board.columns as column (column.id)}
						<h3
							class="flex h-10 min-w-0 items-center justify-between gap-1 px-2 text-sm font-semibold"
							data-testid="kanban-heading"
							data-kanban-heading
							data-column={column.id}
						>
							{kanbanColumnLabel(column.id)} <span data-testid="kanban-count">{column.count}</span>
						</h3>
					{/each}
				</div>
				{#each board.lanes as lane (lane.stageId)}
					<KanbanSwimlane
						{lane}
						{dimmed}
						target={targets.target}
						onNavigate={navigate}
						{openParentId}
						onToggle={toggleBand}
					/>
				{/each}
				<svg
					class="connectors pointer-events-none absolute inset-0 z-10 size-full overflow-hidden"
					aria-hidden="true"
				>
					<defs>
						<clipPath id={clipId}>
							<rect x={viewport.x} y={viewport.y} width={viewport.w} height={viewport.h} />
						</clipPath>
						{#each crossedSurfaces as surface (surface.id)}
							<clipPath id={surfaceClipId(surface.id)} clipPathUnits="userSpaceOnUse">
								<rect
									x={surface.box.x}
									y={surface.box.y}
									width={surface.box.w}
									height={surface.box.h}
								/>
							</clipPath>
						{/each}
						{#each bands as band (band.id)}
							{@const parent = geometry.get(band.id)}
							{@const top = parent ? parent.box.y + parent.box.h : band.box.y}
							<clipPath id={`${clipId}-family-${encodeURIComponent(band.id)}`}>
								<rect
									x={band.box.x}
									y={top}
									width={band.box.w}
									height={Math.max(0, band.box.y + band.box.h - top)}
								/>
							</clipPath>
						{/each}
					</defs>
					<g clip-path={`url(#${clipId})`} fill="none">
						{#each familyPaths as path (path.key)}
							<g clip-path={`url(#${clipId}-family-${encodeURIComponent(path.parent)})`}>
								<path
									d={path.d}
									class="casing"
									data-casing
									data-ground="background"
									stroke="var(--background)"
									stroke-width="3.5"
								/>
								{#each path.crossings as surface (surface.id)}
									<path
										d={path.d}
										class="casing"
										data-casing
										data-ground={surface.kind}
										data-surface={surface.id}
										clip-path={`url(#${surfaceClipId(surface.id)})`}
										stroke={surface.ground}
										stroke-width="3.5"
									/>
								{/each}
								<path
									d={path.d}
									class="connector-ink"
									stroke="var(--foreground)"
									stroke-width="1.5"
									data-testid="kanban-family-line"
									data-parent={path.parent}
									data-child={path.child}
								/>
							</g>
						{/each}
						{#each dependencyPaths as path (path.key)}
							<g>
								<path
									d={path.d}
									class="casing"
									data-casing
									data-ground="background"
									stroke="var(--background)"
									stroke-width="4"
								/>
								{#each path.crossings as surface (surface.id)}
									<path
										d={path.d}
										class="casing"
										data-casing
										data-ground={surface.kind}
										data-surface={surface.id}
										clip-path={`url(#${surfaceClipId(surface.id)})`}
										stroke={surface.ground}
										stroke-width="4"
									/>
								{/each}
								<path
									d={path.d}
									class="connector-ink"
									class:text-destructive={path.cycle}
									stroke="currentColor"
									stroke-width="2"
									stroke-dasharray={path.cycle ? '1 4' : undefined}
									stroke-linecap={path.cycle ? 'round' : undefined}
									data-testid="kanban-dependency"
									data-from={path.from}
									data-to={path.to}
									data-cycle={path.cycle ? 'true' : undefined}
								/>
							</g>
						{/each}
					</g>
				</svg>
			</div>
		</div>
		{#if board.emptyKind !== 'none'}<p class="p-3 text-sm" data-testid="kanban-empty">
				{board.emptyKind === 'no-tasks' ? m.kanban_empty_tasks() : m.kanban_empty_canceled()}
			</p>{/if}
		<div class="space-y-1 border-t px-3 py-2 text-xs text-muted-foreground"><StatusKey /></div>
	</div>
</div>

<style>
	:global([data-kanban] > [data-overlay-scrollbar]:has([data-overlay-thumb='x'])) {
		top: 0 !important;
		height: 100% !important;
	}

	.kanban-content :global([data-row]) {
		position: relative;
	}
	/* A focused entering band must not trap its card below the overlay. */
	.kanban-content :global(.band-content:has(:focus-visible)) {
		opacity: 1 !important;
	}
	@media (forced-colors: active) {
		.connector-ink {
			forced-color-adjust: none;
			stroke: CanvasText;
		}
		.casing {
			forced-color-adjust: none;
			stroke: Canvas;
		}
	}
</style>
