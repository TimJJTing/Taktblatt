import { describe, expect, it } from 'vitest';
import { indexTasks } from '#lib/domain/derive.ts';
import { effectiveDependencyGraph, lineKey, routeFocusModel } from '#lib/domain/route.ts';
import type { Plan } from '#lib/domain/schema.ts';
import { makePlan } from '#lib/domain/test-helpers.ts';
import { KANBAN_COLUMNS, kanbanSwimlanes } from './kanban-board.ts';
import { isolatedParent, kanbanTask, unrelatedCycle } from './kanban-fixtures.test-helper.ts';
import {
	kanbanNodeEdges,
	kanbanRectsIntersect,
	kanbanScene,
	kanbanCurveIntersectsRect,
	type KanbanCardGeometry,
	type KanbanCurve,
	type KanbanPoint,
	type KanbanRect
} from './kanban-scene.ts';

const viewport: KanbanRect = { x: 0, y: 40, w: 600, h: 600 };

function scene(
	plan: Plan,
	focusId: string | null,
	geometry?: Map<string, KanbanCardGeometry>,
	clip = viewport
) {
	const index = indexTasks(plan.tasks);
	const board = kanbanSwimlanes(plan, index);
	const cardIds = board.lanes.flatMap((lane) =>
		KANBAN_COLUMNS.flatMap((column) => lane.cells[column].map((card) => card.id))
	);
	const edges = kanbanNodeEdges(
		index,
		new Set(cardIds),
		(id) => index.byId.get(id)?.parentId ?? null
	);
	const route = routeFocusModel(
		effectiveDependencyGraph(index),
		index,
		cardIds.map((id) => ({
			id,
			isParent: (index.children.get(id)?.length ?? 0) > 0,
			expanded: false
		})),
		edges,
		focusId
	);
	const cards =
		geometry ??
		new Map(
			cardIds.map((id, i) => [
				id,
				{
					box: { x: 40 + (i % 2) * 260, y: 70 + Math.floor(i / 2) * 160, w: 180, h: 100 },
					station: { x: 40 + (i % 2) * 260, y: 90 + Math.floor(i / 2) * 160 }
				}
			])
		);
	return { route, result: kanbanScene({ edges, route, cards, viewport: clip }) };
}

/** Sample the actual SVG route, including each rounded corner. */
function pathSamples(d: string): KanbanPoint[] {
	const tokens = d.match(/[MLCQ]|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!;
	let at = 0;
	let current: KanbanPoint = { x: 0, y: 0 };
	const point = () => ({ x: Number(tokens[at++]), y: Number(tokens[at++]) });
	const samples: KanbanPoint[] = [];
	while (at < tokens.length) {
		const command = tokens[at++];
		if (command === 'M') {
			current = point();
			samples.push(current);
			continue;
		}
		const start = current;
		const a = point();
		const b = command === 'L' ? a : point();
		const end = command === 'C' ? point() : b;
		if (!['L', 'C', 'Q'].includes(command)) throw new Error(`Unsupported route: ${d}`);
		for (let i = 1; i <= 100; i++) {
			const t = i / 100;
			const u = 1 - t;
			const coordinate = (axis: 'x' | 'y') =>
				command === 'C'
					? u ** 3 * start[axis] +
						3 * u ** 2 * t * a[axis] +
						3 * u * t ** 2 * b[axis] +
						t ** 3 * end[axis]
					: command === 'Q'
						? u ** 2 * start[axis] + 2 * u * t * a[axis] + t ** 2 * end[axis]
						: u * start[axis] + t * end[axis];
			samples.push({ x: coordinate('x'), y: coordinate('y') });
		}
		current = end;
	}
	return samples;
}

describe('Kanban route visibility', () => {
	it('hides every edge at rest and hides unrelated cycle warnings during the A route', () => {
		const plan = unrelatedCycle();
		const resting = scene(plan, null);
		expect(resting.result.paths).toEqual([]);
		expect(resting.route.active).toBe(false);
		const active = scene(plan, 'A');
		expect(active.result.paths.map((path) => path.key)).toEqual([lineKey('A', 'B')]);
		expect(active.result.paths[0].cycle).toBe(false);
		expect([...active.route.onRouteRowIds].sort()).toEqual(['A', 'B']);
		expect(active.route.active).toBe(true);
		for (const id of ['X', 'Y']) expect(active.route.onRouteRowIds.has(id)).toBe(false);
		const cycle = scene(plan, 'X');
		expect(cycle.result.paths.map((path) => path.key).sort()).toEqual([
			lineKey('X', 'Y'),
			lineKey('Y', 'X')
		]);
		expect(cycle.result.paths.every((path) => path.cycle)).toBe(true);
		expect([...cycle.route.onRouteRowIds].sort()).toEqual(['X', 'Y']);
	});

	it('excludes a shortcut joining opposite sides of a focused route', () => {
		const plan = makePlan([
			kanbanTask('up'),
			kanbanTask('focus', { dependsOn: ['up'] }),
			kanbanTask('down', { dependsOn: ['focus', 'up'] })
		]);
		expect(
			scene(plan, 'focus')
				.result.paths.map((path) => path.key)
				.sort()
		).toEqual([lineKey('focus', 'down'), lineKey('up', 'focus')]);
	});
});

describe('Kanban connector geometry', () => {
	it.each([
		{ x: 300, y: 250 },
		{ x: 40, y: 250 }
	])('keeps stable endpoints clear of station glyphs for a curve to %o', (destination) => {
		const plan = makePlan([kanbanTask('A'), kanbanTask('B', { dependsOn: ['A'] })]);
		const cards = new Map<string, KanbanCardGeometry>([
			['A', { box: { x: 40, y: 70, w: 180, h: 100 }, station: { x: 48, y: 90 } }],
			[
				'B',
				{
					box: { ...destination, w: 180, h: 100 },
					station: { x: destination.x + 8, y: destination.y + 20 }
				}
			]
		]);
		const path = scene(plan, 'A', cards).result.paths[0];
		expect(path).toMatchObject({ key: lineKey('A', 'B'), from: 'A', to: 'B' });
		for (const [point, station] of [
			[path.points[0], cards.get('A')!.station],
			[path.points.at(-1)!, cards.get('B')!.station]
		]) {
			const gap = Math.hypot(point.x - station.x, point.y - station.y);
			expect(gap).toBeGreaterThanOrEqual(9);
			expect(gap).toBeLessThanOrEqual(10);
		}
		expect(scene(plan, 'A', cards).result.paths[0].key).toBe(path.key);
	});

	it.each([false, true])(
		'routes same-column dependencies through the inline-start gutter (reverse: %s)',
		(reverse) => {
			const plan = makePlan([
				kanbanTask('A', { status: 'in_progress' }),
				kanbanTask('U', { status: 'in_progress' }),
				kanbanTask('B', { status: 'in_progress', dependsOn: ['A'] })
			]);
			const cards = new Map<string, KanbanCardGeometry>([
				[
					'A',
					{
						box: { x: 40, y: reverse ? 430 : 70, w: 180, h: 100 },
						station: { x: 61, y: reverse ? 450 : 90 },
						stationRadius: 8
					}
				],
				['U', { box: { x: 40, y: 250, w: 180, h: 100 }, station: { x: 61, y: 270 } }],
				[
					'B',
					{
						box: { x: 40, y: reverse ? 70 : 430, w: 180, h: 100 },
						station: { x: 61, y: reverse ? 90 : 450 },
						stationRadius: 12
					}
				]
			]);
			const path = scene(plan, 'A', cards).result.paths[0];
			const samples = pathSamples(path.d);
			const a = cards.get('A')!;
			const b = cards.get('B')!;
			for (const [point, card] of [
				[samples[0], a],
				[samples.at(-1)!, b]
			] as const) {
				expect(point.x).toBeLessThan(card.station.x);
				expect(point.y).toBeCloseTo(card.station.y);
				const gap = Math.hypot(point.x - card.station.x, point.y - card.station.y);
				expect(gap).toBeGreaterThanOrEqual(card.stationRadius! + 1);
				expect(gap).toBeLessThanOrEqual(card.stationRadius! + 2);
			}
			const between = samples.filter(({ y }) => y > 90.01 && y < 449.99);
			expect(between.length).toBeGreaterThan(10);
			for (const point of between) {
				expect(point.x, `route enters a card at ${JSON.stringify(point)}`).toBeLessThan(
					Math.min(a.box.x, b.box.x)
				);
			}
			expect(path.points[1].x).toBeLessThanOrEqual(path.points[0].x);
			expect(path.points.at(-2)!.x).toBeLessThanOrEqual(path.points.at(-1)!.x);
			expect(path.d).toMatch(/C/);
			expect(path.d).not.toMatch(/[LQ]/);
		}
	);

	it.each([
		{ x: 40, y: -120, w: 180, h: 100 },
		{ x: 40, y: 650, w: 180, h: 100 },
		{ x: -200, y: 70, w: 180, h: 100 },
		{ x: 610, y: 70, w: 180, h: 100 }
	])('suppresses an edge when an endpoint is wholly outside the viewport: %o', (box) => {
		const plan = makePlan([kanbanTask('A'), kanbanTask('B', { dependsOn: ['A'] })]);
		const cards = new Map<string, KanbanCardGeometry>([
			['A', { box, station: { x: box.x, y: box.y + 20 } }],
			['B', { box: { x: 300, y: 70, w: 180, h: 100 }, station: { x: 300, y: 90 } }]
		]);
		const { result, route } = scene(plan, 'A', cards);
		expect(result.paths).toEqual([]);
		expect([...route.onRouteRowIds].sort()).toEqual(['A', 'B']);
	});

	it('keeps a partially visible endpoint eligible instead of treating it as wholly offscreen', () => {
		const plan = makePlan([kanbanTask('A'), kanbanTask('B', { dependsOn: ['A'] })]);
		const cards = new Map<string, KanbanCardGeometry>([
			['A', { box: { x: -20, y: 70, w: 180, h: 100 }, station: { x: -20, y: 90 } }],
			['B', { box: { x: 300, y: 70, w: 180, h: 100 }, station: { x: 300, y: 90 } }]
		]);
		expect(scene(plan, 'A', cards).result.paths.map((path) => path.key)).toEqual([
			lineKey('A', 'B')
		]);
	});

	it('recomputes paths from scrolled geometry, retaining edge identity when it returns', () => {
		const plan = makePlan([kanbanTask('A'), kanbanTask('B', { dependsOn: ['A'] })]);
		const initial = scene(plan, 'A').result.paths[0];
		const clipped = scene(plan, 'A', undefined, { x: 0, y: 300, w: 600, h: 200 });
		expect(clipped.result.paths).toEqual([]);
		const returned = scene(plan, 'A').result.paths[0];
		expect(returned.key).toBe(initial.key);
		expect(returned.points).toEqual(initial.points);
	});
});

describe('Kanban casing surface intersections', () => {
	it('finds a crossed surface when both endpoints are outside it', () => {
		const curve: KanbanCurve = {
			points: [
				{ x: 0, y: 0 },
				{ x: 33, y: 0 },
				{ x: 67, y: 0 },
				{ x: 100, y: 0 }
			],
			d: 'M0,0 C33,0 67,0 100,0'
		};
		expect(kanbanCurveIntersectsRect(curve, { x: 40, y: -2, w: 20, h: 4 })).toBe(true);
		expect(kanbanCurveIntersectsRect(curve, { x: 40, y: 1.25, w: 20, h: 1 })).toBe(false);
		expect(kanbanCurveIntersectsRect(curve, { x: 40, y: 1.25, w: 20, h: 1 }, 3.5)).toBe(true);
	});

	it('omits a surface inside the control hull that the actual curve does not cross', () => {
		const curve: KanbanCurve = {
			points: [
				{ x: 0, y: 0 },
				{ x: 0, y: 100 },
				{ x: 100, y: 100 },
				{ x: 100, y: 0 }
			],
			d: 'M0,0 C0,100 100,100 100,0'
		};
		expect(kanbanCurveIntersectsRect(curve, { x: 40, y: 70, w: 20, h: 10 })).toBe(true);
		expect(kanbanCurveIntersectsRect(curve, { x: 40, y: 90, w: 20, h: 5 })).toBe(false);
	});

	it('checks each cubic segment of a gutter route instead of its endpoint chord', () => {
		const curve: KanbanCurve = {
			points: [
				{ x: 10, y: 10 },
				{ x: 7, y: 10 },
				{ x: 3, y: 10 },
				{ x: 0, y: 10 },
				{ x: 0, y: 40 },
				{ x: 0, y: 80 },
				{ x: 0, y: 110 },
				{ x: 3, y: 110 },
				{ x: 7, y: 110 },
				{ x: 10, y: 110 }
			],
			d: 'M10,10 C7,10 3,10 0,10 C0,40 0,80 0,110 C3,110 7,110 10,110'
		};
		expect(kanbanCurveIntersectsRect(curve, { x: -1, y: 50, w: 2, h: 10 })).toBe(true);
		expect(kanbanCurveIntersectsRect(curve, { x: 5, y: 50, w: 3, h: 10 })).toBe(false);
	});
});

describe('Kanban node edges (AC-21)', () => {
	it('retains inherited edges and omits endpoints without a visible proxy', () => {
		const plan = makePlan([
			kanbanTask('A'),
			kanbanTask('P', { dependsOn: ['A'] }),
			kanbanTask('C', { parentId: 'P' }),
			kanbanTask('D', { dependsOn: ['P'] }),
			kanbanTask('Z', { status: 'canceled', dependsOn: ['C'] }),
			kanbanTask('E', { dependsOn: ['Z'] })
		]);
		const index = indexTasks(plan.tasks);
		const proxy = (id: string) => index.byId.get(id)?.parentId ?? null;
		const edge = (from: string, to: string) => ({ from, to, key: lineKey(from, to), cycle: false });
		const expanded = kanbanNodeEdges(index, new Set(['A', 'P', 'C', 'D', 'E']), proxy);
		expect(expanded).toEqual(
			expect.arrayContaining([edge('A', 'C'), edge('A', 'P'), edge('P', 'D')])
		);
		expect(expanded.some(({ from, to }) => from === 'Z' || to === 'Z' || to === 'E')).toBe(false);
		const collapsed = kanbanNodeEdges(index, new Set(['A', 'P', 'D', 'E']), proxy);
		expect(collapsed).toEqual(expect.arrayContaining([edge('A', 'P'), edge('P', 'D')]));
		expect(
			collapsed.some(({ from, to }) => from === 'C' || to === 'C' || from === 'Z' || to === 'E')
		).toBe(false);
		const omitted = kanbanNodeEdges(index, new Set(['A', 'C', 'D', 'E']), proxy);
		expect(omitted).toEqual([edge('A', 'C')]);
	});

	it('preserves inherited cycle flags for open and closed bands', () => {
		const plan = makePlan([
			kanbanTask('P', { dependsOn: ['X'] }),
			kanbanTask('C', { parentId: 'P' }),
			kanbanTask('X', { dependsOn: ['C'] })
		]);
		const index = indexTasks(plan.tasks);
		const proxy = (id: string) => index.byId.get(id)?.parentId ?? null;
		const edge = (from: string, to: string) => ({ from, to, key: lineKey(from, to), cycle: true });
		expect(kanbanNodeEdges(index, new Set(['P', 'C', 'X']), proxy)).toEqual(
			expect.arrayContaining([edge('X', 'C'), edge('C', 'X')])
		);
		expect(kanbanNodeEdges(index, new Set(['P', 'X']), proxy)).toEqual(
			expect.arrayContaining([edge('X', 'P'), edge('P', 'X')])
		);
	});

	it('maps hidden endpoints to visible parents, drops missing endpoints and self-pairs', () => {
		const plan = makePlan([
			kanbanTask('P'),
			kanbanTask('C1', { parentId: 'P' }),
			kanbanTask('C2', { parentId: 'P', dependsOn: ['C1'] }),
			kanbanTask('A'),
			kanbanTask('B', { dependsOn: ['C2', 'A'] })
		]);
		const index = indexTasks(plan.tasks);
		const proxy = (id: string) => index.byId.get(id)?.parentId ?? null;
		expect(kanbanNodeEdges(index, new Set(['P', 'B']), proxy)).toEqual([
			{ from: 'P', to: 'B', key: lineKey('P', 'B'), cycle: false }
		]);
	});

	it('merges equal projected line keys and ORs cycle flags', () => {
		const plan = makePlan([
			kanbanTask('P'),
			kanbanTask('C1', { parentId: 'P', dependsOn: ['X'] }),
			kanbanTask('C2', { parentId: 'P', dependsOn: ['X'] }),
			kanbanTask('X', { dependsOn: ['C2'] })
		]);
		const reversed = makePlan([
			kanbanTask('P'),
			kanbanTask('C1', { parentId: 'P', dependsOn: ['X'] }),
			kanbanTask('C2', { parentId: 'P', dependsOn: ['X'] }),
			kanbanTask('X', { dependsOn: ['C1'] })
		]);
		const reversedIndex = indexTasks(reversed.tasks);
		expect(
			kanbanNodeEdges(
				reversedIndex,
				new Set(['P', 'X']),
				(id) => reversedIndex.byId.get(id)?.parentId ?? null
			)
		).toEqual([
			{ from: 'X', to: 'P', key: lineKey('X', 'P'), cycle: true },
			{ from: 'P', to: 'X', key: lineKey('P', 'X'), cycle: true }
		]);
		const index = indexTasks(plan.tasks);
		expect(
			kanbanNodeEdges(index, new Set(['P', 'X']), (id) => index.byId.get(id)?.parentId ?? null)
		).toEqual([
			{ from: 'X', to: 'P', key: lineKey('X', 'P'), cycle: true },
			{ from: 'P', to: 'X', key: lineKey('P', 'X'), cycle: true }
		]);
	});

	function projectedScene(plan: Plan, focusId: string | null, expanded: boolean) {
		const index = indexTasks(plan.tasks);
		const rows = plan.tasks
			.filter((task) => !task.parentId || expanded)
			.map((task) => ({
				id: task.id,
				isParent: (index.children.get(task.id)?.length ?? 0) > 0,
				expanded
			}));
		const edges = kanbanNodeEdges(
			index,
			new Set(rows.map((row) => row.id)),
			(id) => index.byId.get(id)?.parentId ?? null
		);
		const route = routeFocusModel(effectiveDependencyGraph(index), index, rows, edges, focusId);
		const cards = new Map(
			rows.map(({ id }, i) => [
				id,
				{
					box: { x: 40 + (i % 2) * 260, y: 70 + Math.floor(i / 2) * 160, w: 180, h: 100 },
					station: { x: 40 + (i % 2) * 260, y: 90 + Math.floor(i / 2) * 160 }
				}
			])
		);
		return { route, result: kanbanScene({ edges, route, cards, viewport }) };
	}

	it('separates parent and child input routes when visible and projects hidden input to the parent', () => {
		const plan = makePlan([
			kanbanTask('A'),
			kanbanTask('P', { dependsOn: ['A'] }),
			kanbanTask('C', { parentId: 'P' }),
			kanbanTask('D', { dependsOn: ['C'] }),
			kanbanTask('U')
		]);
		const closedParent = projectedScene(plan, 'P', false);
		expect([...closedParent.route.onRouteRowIds].sort()).toEqual(['A', 'D', 'P']);
		expect(closedParent.result.paths.map((path) => path.key).sort()).toEqual([
			lineKey('A', 'P'),
			lineKey('P', 'D')
		]);
		const closedChild = projectedScene(plan, 'C', false);
		expect([...closedChild.route.onRouteRowIds].sort()).toEqual(['A', 'D', 'P']);
		const openParent = projectedScene(plan, 'P', true);
		expect([...openParent.route.onRouteRowIds].sort()).toEqual(['A', 'P']);
		expect(openParent.result.paths.map((path) => path.key)).toEqual([lineKey('A', 'P')]);
		const openChild = projectedScene(plan, 'C', true);
		expect([...openChild.route.onRouteRowIds].sort()).toEqual(['A', 'C', 'D']);
		expect(openChild.result.paths.map((path) => path.key).sort()).toEqual([
			lineKey('A', 'C'),
			lineKey('C', 'D')
		]);
	});

	it('projects parent input when collapsed and the exact child route when expanded', () => {
		const plan = isolatedParent(true);
		const collapsed = projectedScene(plan, 'P', false);
		expect([...collapsed.route.onRouteRowIds]).toEqual(['P']);
		expect(collapsed.route.active).toBe(true);
		expect(collapsed.route.onRouteRowIds.has('U')).toBe(false);
		expect(collapsed.result.paths).toEqual([]);
		const expanded = projectedScene(plan, 'C2', true);
		expect([...expanded.route.onRouteRowIds].sort()).toEqual(['C1', 'C2']);
		expect(expanded.route.active).toBe(true);
		for (const id of ['P', 'U']) expect(expanded.route.onRouteRowIds.has(id)).toBe(false);
		expect(expanded.result.paths.map((path) => path.key)).toEqual([lineKey('C1', 'C2')]);
	});
});

describe('Kanban rectangle intersection', () => {
	it('keeps touching candidates inclusive but painted endpoint visibility strict', () => {
		const a = { x: 0, y: 0, w: 20, h: 20 };
		const b = { x: 20, y: 10, w: 20, h: 20 };
		expect(kanbanRectsIntersect(a, b, 'inclusive')).toBe(true);
		expect(kanbanRectsIntersect(a, b, 'strict')).toBe(false);
		expect(kanbanRectsIntersect(a, { ...b, x: 19 }, 'strict')).toBe(true);
		expect(kanbanRectsIntersect(a, { ...b, x: 21 }, 'inclusive')).toBe(false);
	});
});
