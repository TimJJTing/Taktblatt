<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { overlayScrollbar } from '#lib/components/app/overlay-scrollbar.ts';
	import { workspaceLayout } from '#lib/components/app/app-layout.svelte.ts';
	import { diagramRouteTargets } from '#lib/components/diagram/diagram-layer.ts';
	import { revealTarget, taskFocusTarget } from '#lib/components/diagram/diagram-focus.ts';
	import StatusKey from '#lib/components/diagram/StatusKey.svelte';
	import type { DiagramViewProps } from '#lib/components/diagram/view-contract.ts';
	import { effectiveDependencyGraph, routeFocusModel } from '#lib/domain/route.ts';
	import { GEOMETRY_MOTION_MS, motionDuration } from '#lib/motion.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { KANBAN_COLUMNS, kanbanSwimlanes } from '#lib/scene/kanban-board.ts';
	import {
		kanbanCurveBounds,
		kanbanCurveIntersectsRect,
		kanbanNodeEdges,
		kanbanScene,
		type KanbanCardGeometry,
		type KanbanRect
	} from '#lib/scene/kanban-scene.ts';
	import { getEditing } from '#lib/state/editing.svelte.ts';
	import { getWorkspace } from '#lib/state/workspace.svelte.ts';
	import { GANTT_HEIGHT } from '#lib/state/viewer.svelte.ts';
	import { kanbanColumnLabel } from './card-text.ts';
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
	const edges = $derived(
		kanbanNodeEdges(ws.index, new Set(ids), (id) => ws.index.byId.get(id)?.parentId ?? null)
	);
	const graph = $derived(effectiveDependencyGraph(ws.index));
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
	type Surface = { id: string; kind: 'band' | 'card'; box: KanbanRect; ground: string };
	let surfaces = $state.raw<Surface[]>([]);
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
	let cardNodes = new SvelteMap<string, CardNode>();
	let bandNodes = new Map<string, HTMLElement>();
	let cachedGeometry = new SvelteMap<string, KanbanCardGeometry>();
	let cachedBands = new SvelteMap<string, KanbanRect>();
	let connectorIds = new Set<string>();
	let surfaceIds: string[] = [];
	let bandIds: string[] = [];
	let motionReach = { x: 0, y: 0 };
	const overlap = (a: KanbanRect, b: KanbanRect) =>
		a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
	const swept = (box: KanbanRect): KanbanRect => ({
		x: box.x - motionReach.x,
		y: box.y - motionReach.y,
		w: box.w + motionReach.x * 2,
		h: box.h + motionReach.y * 2
	});
	let frame = 0;
	let motionFrame = 0;
	const animations = new SvelteMap<string, Animation>();
	function sampleMotion() {
		measureConnectors();
		if (animations.size) motionFrame = requestAnimationFrame(sampleMotion);
	}
	let scrollTop = $state(0);
	/** Scrolling moves the clip window through the cached content geometry. */
	function updateViewport() {
		if (!content?.isConnected || !vertical || !strip) return;
		scrollTop = vertical.scrollTop;
		const base = content.getBoundingClientRect();
		const v = vertical.getBoundingClientRect();
		const h = strip.getBoundingClientRect();
		const heading = content.querySelector<HTMLElement>('[data-testid="kanban-heading"]');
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
		geometry = new Map([...connectorIds].map((id) => [id, cachedGeometry.get(id)!]));
		const nextBands = bandIds.flatMap((id) => {
			const box = cachedBands.get(id);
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
		const nextIds = new SvelteSet<string>();
		const eligible = (id: string) => {
			const card = cachedGeometry.get(id);
			return card && overlap(swept(card.box), viewport);
		};
		connectorEdges = edges.filter((edge) => {
			if (
				!route.active ||
				!route.litLineKeys.has(edge.key) ||
				!eligible(edge.from) ||
				!eligible(edge.to)
			)
				return false;
			nextIds.add(edge.from);
			nextIds.add(edge.to);
			return true;
		});
		for (const [id, card] of cachedGeometry) {
			if (card.parentId && eligible(id) && eligible(card.parentId)) {
				nextIds.add(id);
				nextIds.add(card.parentId);
			}
		}
		connectorIds = nextIds;
		const preview = kanbanScene({
			edges: connectorEdges,
			route,
			cards: new Map([...nextIds].map((id) => [id, cachedGeometry.get(id)!])),
			viewport: swept(viewport)
		});
		const bounds = [...preview.paths, ...preview.familyPaths].map((path) =>
			swept(kanbanCurveBounds(path, 2))
		);
		surfaceIds = bounds.length
			? [...cachedGeometry]
					.filter(([, card]) => bounds.some((bound) => overlap(swept(card.box), bound)))
					.map(([id]) => id)
			: [];
		bandIds = bounds.length ? [...bandNodes.keys()] : [];
	}
	/** Sample only connector endpoints and possible crossing surfaces during motion. */
	function measureConnectors() {
		if (!content?.isConnected) return;
		updateViewport();
		const next = new SvelteMap<string, KanbanCardGeometry>();
		if (!connectorIds.size) {
			if (geometry.size) geometry = next;
			if (surfaces.length) surfaces = [];
			if (bands.length) bands = [];
			return;
		}
		const base = content.getBoundingClientRect();
		for (const id of connectorIds) {
			const card = cardNodes.get(id);
			if (card?.node.isConnected) {
				const measured = readCard(card, base);
				next.set(id, measured);
				cachedGeometry.set(id, measured);
			}
		}
		const nextBands = bandIds.flatMap((id) => {
			const node = bandNodes.get(id);
			if (!node?.isConnected || !node.firstElementChild) return [];
			const box = contentRect(node.getBoundingClientRect(), base);
			cachedBands.set(id, box);
			return [{ id, box }];
		});
		for (const id of surfaceIds) {
			const card = cardNodes.get(id);
			const cached = cachedGeometry.get(id);
			if (!card?.node.isConnected || !cached || next.has(id)) continue;
			cachedGeometry.set(id, {
				...cached,
				box: contentRect(card.node.getBoundingClientRect(), base)
			});
		}
		bands = nextBands;
		surfaces = connectorSurfaces(nextBands);
		geometry = next;
	}
	function connectorSurfaces(nextBands: { id: string; box: KanbanRect }[]): Surface[] {
		const nextSurfaces: Surface[] = nextBands.map(({ id, box }) => ({
			id: `band:${id}`,
			kind: 'band',
			box,
			ground: 'var(--muted)'
		}));
		for (const id of surfaceIds) {
			const card = cardNodes.get(id);
			const measured = cachedGeometry.get(id);
			if (!card?.node.isConnected || !measured) continue;
			const band = nextBands.find(({ id }) => id === card.parentId);
			const box = { ...measured.box };
			if (band) {
				const right = Math.min(box.x + box.w, band.box.x + band.box.w);
				const bottom = Math.min(box.y + box.h, band.box.y + band.box.h);
				box.x = Math.max(box.x, band.box.x);
				box.y = Math.max(box.y, band.box.y);
				box.w = Math.max(0, right - box.x);
				box.h = Math.max(0, bottom - box.y);
			}
			if (box.w && box.h)
				nextSurfaces.push({ id: `card:${id}`, kind: 'card', box, ground: 'var(--background)' });
		}
		return nextSurfaces;
	}
	function measureNow() {
		if (!content?.isConnected) return;
		updateViewport();
		const base = content.getBoundingClientRect();
		cardNodes = new SvelteMap();
		cachedGeometry = new SvelteMap();
		for (const node of content.querySelectorAll<HTMLElement>('[data-diagram-task]')) {
			const dot = node.querySelector<HTMLElement>('[data-diagram-station]');
			if (!dot) continue;
			const card = { node, dot, parentId: node.dataset.diagramParent };
			cardNodes.set(node.dataset.diagramTask!, card);
			cachedGeometry.set(node.dataset.diagramTask!, readCard(card, base));
		}
		bandNodes = new Map(
			[...content.querySelectorAll<HTMLElement>('[data-testid="kanban-band"]')]
				.filter((node) => node.firstElementChild)
				.map((node) => [node.dataset.parent!, node])
		);
		cachedBands = new SvelteMap(
			[...bandNodes].map(([id, node]) => [id, contentRect(node.getBoundingClientRect(), base)])
		);
		selectConnectors();
		measureConnectors();
	}
	function measure() {
		// The motion sampler already owns the necessary reads until all moves settle.
		if (animations.size) return;
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			if (animations.size) measureConnectors();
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
		window.addEventListener('resize', measure);
		measure();
		return () => {
			motionRevision++;
			observer.disconnect();
			mutations.disconnect();
			window.removeEventListener('resize', measure);
			cancelAnimationFrame(frame);
			cancelAnimationFrame(motionFrame);
			for (const animation of animations.values()) animation.cancel();
			animations.clear();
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
	const bandSelector = '[data-testid="kanban-band"]';
	const movingSelector = `[data-testid="kanban-swimlane"], ${bandSelector}, [data-row], [data-diagram-task]`;
	function motionKey(node: HTMLElement): string {
		if (node.dataset.diagramTask) return `task:${node.dataset.diagramTask}`;
		if (node.dataset.parent) return `band:${node.dataset.parent}`;
		if (node.dataset.row) return `row:${node.dataset.row}`;
		return `lane:${node.dataset.stage}`;
	}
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
		const before = new SvelteMap<string, { x: number; y: number }>();
		const heights = new SvelteMap<string, number>();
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
			for (const animation of animations.values()) animation.cancel();
			animations.clear();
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
					easing: 'ease-out',
					fill: 'both'
				});
				animations.set(key, animation);
				animation.onfinish = () => {
					if (animations.get(key) !== animation) return;
					animations.delete(key);
					node.style.removeProperty('height');
					animation.cancel();
					measure();
					const active = document.activeElement;
					if (active instanceof HTMLElement && root?.contains(active)) revealCard(active);
				};
				animation.oncancel = () => {
					if (animations.get(key) === animation) animations.delete(key);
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
					{ duration, easing: 'ease-out' }
				);
				animations.set(key, animation);
				const finish = () => {
					if (animations.get(key) !== animation) return;
					animations.delete(key);
					measure();
					const active = document.activeElement;
					if (active instanceof HTMLElement && root?.contains(active)) {
						const id = active.closest<HTMLElement>('[data-diagram-task]')?.dataset.diagramTask;
						if (id) reveal(id);
					}
				};
				animation.onfinish = finish;
				animation.oncancel = () => {
					if (animations.get(key) === animation) animations.delete(key);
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
		const toggle = active?.dataset.testid === 'kanban-subtasks-toggle';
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
			tick().then(() => {
				const currentFocus = document.activeElement;
				// The stage can restore the main action before this view restores the station or toggle.
				const stageFallback =
					!active?.isConnected &&
					currentFocus instanceof HTMLElement &&
					currentFocus.dataset.diagramLabel === id;
				if (currentFocus !== active && currentFocus !== document.body && !stageFallback) return;
				const control = root.querySelector<HTMLElement>(
					`[data-diagram-task="${CSS.escape(id)}"] ${station ? '[data-route-touch]' : toggle ? '[data-testid="kanban-subtasks-toggle"]' : '[data-diagram-label]'}`
				);
				if (!control) return;
				control.focus({ preventScroll: true });
				// Reveal the restored control, which can be the station of a card taller than the region.
				revealCard(control);
			});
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
	:global([data-testid='kanban'] > [data-overlay-scrollbar]:has([data-overlay-thumb='x'])) {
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
