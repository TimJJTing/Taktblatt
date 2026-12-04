import { describe, expect, it } from 'vitest';
import { lineKey } from '#lib/domain/route.ts';
import {
	selectKanbanConnectors,
	kanbanConnectorSurfaces,
	kanbanMotionKey,
	kanbanRowKey
} from './kanban-geometry.ts';
import { type KanbanCardGeometry } from './kanban-scene.ts';

const card = (x: number, parentId?: string): KanbanCardGeometry => ({
	box: { x, y: 10, w: 20, h: 20 },
	station: { x: x + 10, y: 20 },
	parentId
});

describe('Kanban geometry selection', () => {
	it('selects lit swept endpoints, family members and possible crossing cards', () => {
		const cards = new Map([
			['P', card(10)],
			['C', card(80, 'P')],
			['U', card(45)],
			['X', card(300)]
		]);
		const key = lineKey('P', 'C');
		const edge = { from: 'P', to: 'C', key, cycle: false };
		const input = {
			edges: [edge, { from: 'P', to: 'X', key: lineKey('P', 'X'), cycle: false }],
			route: { active: true, litLineKeys: new Set([key]) },
			cards,
			viewport: { x: 0, y: 0, w: 70, h: 50 },
			motionReach: { x: 20, y: 20 },
			bandIds: ['P']
		};
		const selected = selectKanbanConnectors(input);
		expect(selected.edges).toEqual([edge]);
		expect([...selected.ids]).toEqual(['P', 'C']);
		expect(selected.surfaceIds).toEqual(['P', 'C', 'U']);
		expect(selected.bandIds).toEqual(['P']);
		const resting = selectKanbanConnectors({
			...input,
			route: { ...input.route, active: false }
		});
		expect(resting.edges).toEqual([]);
		expect([...resting.ids]).toEqual(['C', 'P']);
		const outside = selectKanbanConnectors({ ...input, motionReach: { x: 0, y: 0 } });
		expect(outside.edges).toEqual([]);
		expect([...outside.ids]).toEqual([]);
		expect(outside.bandIds).toEqual([]);
	});

	it('clips card casing to its band and drops fully clipped cards', () => {
		const bands = [{ id: 'P', box: { x: 15, y: 15, w: 30, h: 10 } }];
		const surfaces = kanbanConnectorSurfaces(
			bands,
			new Map([
				['C', card(10, 'P')],
				['X', card(100, 'P')],
				['U', card(60)]
			])
		);
		expect(surfaces.map(({ id }) => id)).toEqual(['band:P', 'card:C', 'card:U']);
		expect(surfaces[1].box).toEqual({ x: 15, y: 15, w: 15, h: 10 });
		expect(surfaces[2].box).toEqual(card(60).box);
	});

	it('keeps row identity across row reordering and namespaces motion identities', () => {
		const row = { todo: { id: 'P' }, done: { id: 'Q' } };
		expect(kanbanRowKey(row)).toBe('P');
		expect(kanbanRowKey({ done: row.done })).toBe('Q');
		expect(kanbanMotionKey({ diagramTask: 'P', parent: 'Q' })).toBe('task:P');
		expect(kanbanMotionKey({ parent: 'P' })).toBe('band:P');
		expect(kanbanMotionKey({ row: 'lane:S:P' })).toBe('row:lane:S:P');
		expect(kanbanMotionKey({ stage: 'S' })).toBe('lane:S');
	});
});
