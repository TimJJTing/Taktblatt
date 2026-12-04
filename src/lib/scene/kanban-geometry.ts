import type { BoardColumn } from '#lib/domain/derive.ts';
import type { routeFocusModel } from '#lib/domain/route.ts';
import { KANBAN_COLUMNS } from './kanban-board.ts';
import {
	kanbanCurveBounds,
	kanbanRectsIntersect,
	kanbanScene,
	type KanbanCardGeometry,
	type KanbanPoint,
	type KanbanRect
} from './kanban-scene.ts';
import type { EdgeRef } from './types.ts';

export interface KanbanSurface {
	id: string;
	kind: 'band' | 'card';
	box: KanbanRect;
	ground: string;
}

export function selectKanbanConnectors(input: {
	edges: readonly EdgeRef[];
	route: Pick<ReturnType<typeof routeFocusModel>, 'active' | 'litLineKeys'>;
	cards: ReadonlyMap<string, KanbanCardGeometry>;
	viewport: KanbanRect;
	motionReach: KanbanPoint;
	bandIds: string[];
}) {
	const { cards, route, viewport, motionReach: reach } = input;
	const swept = (box: KanbanRect): KanbanRect => ({
		x: box.x - reach.x,
		y: box.y - reach.y,
		w: box.w + reach.x * 2,
		h: box.h + reach.y * 2
	});
	const ids = new Set<string>();
	const eligible = (id: string) => {
		const card = cards.get(id);
		return card && kanbanRectsIntersect(swept(card.box), viewport, 'inclusive');
	};
	const edges = input.edges.filter((edge) => {
		if (
			!route.active ||
			!route.litLineKeys.has(edge.key) ||
			!eligible(edge.from) ||
			!eligible(edge.to)
		)
			return false;
		ids.add(edge.from);
		ids.add(edge.to);
		return true;
	});
	for (const [id, card] of cards) {
		if (card.parentId && eligible(id) && eligible(card.parentId)) {
			ids.add(id);
			ids.add(card.parentId);
		}
	}
	const preview = kanbanScene({
		edges,
		route,
		cards: new Map([...ids].map((id) => [id, cards.get(id)!])),
		viewport: swept(viewport)
	});
	const bounds = [...preview.paths, ...preview.familyPaths].map((path) =>
		swept(kanbanCurveBounds(path, 2))
	);
	return {
		edges,
		ids,
		surfaceIds: bounds.length
			? [...cards]
					.filter(([, card]) =>
						bounds.some((bound) => kanbanRectsIntersect(swept(card.box), bound, 'inclusive'))
					)
					.map(([id]) => id)
			: [],
		bandIds: bounds.length ? input.bandIds : []
	};
}

export function kanbanConnectorSurfaces(
	bands: { id: string; box: KanbanRect }[],
	cards: ReadonlyMap<string, KanbanCardGeometry>
): KanbanSurface[] {
	const surfaces: KanbanSurface[] = bands.map(({ id, box }) => ({
		id: `band:${id}`,
		kind: 'band',
		box,
		ground: 'var(--muted)'
	}));
	for (const [id, card] of cards) {
		const band = bands.find(({ id }) => id === card.parentId);
		const box = { ...card.box };
		if (band) {
			const right = Math.min(box.x + box.w, band.box.x + band.box.w);
			const bottom = Math.min(box.y + box.h, band.box.y + band.box.h);
			box.x = Math.max(box.x, band.box.x);
			box.y = Math.max(box.y, band.box.y);
			box.w = Math.max(0, right - box.x);
			box.h = Math.max(0, bottom - box.y);
		}
		if (box.w && box.h)
			surfaces.push({ id: `card:${id}`, kind: 'card', box, ground: 'var(--background)' });
	}
	return surfaces;
}

export function kanbanMotionKey(identity: {
	diagramTask?: string;
	parent?: string;
	row?: string;
	stage?: string;
}): string {
	if (identity.diagramTask) return `task:${identity.diagramTask}`;
	if (identity.parent) return `band:${identity.parent}`;
	if (identity.row) return `row:${identity.row}`;
	return `lane:${identity.stage}`;
}

export function kanbanRowKey(row: Partial<Record<BoardColumn, { id: string } | null>>): string {
	return KANBAN_COLUMNS.flatMap((column) => (row[column] ? [row[column]!.id] : []))[0];
}

/** These caches have no reactive readers. Rendered geometry uses separate state. */
export class KanbanGeometryCache<CardNode, BandNode, Animation> {
	cardNodes = new Map<string, CardNode>();
	bandNodes = new Map<string, BandNode>();
	cards = new Map<string, KanbanCardGeometry>();
	bands = new Map<string, KanbanRect>();
	animations = new Map<string, Animation>();
}

export function kanbanMotionSnapshot() {
	return { before: new Map<string, KanbanPoint>(), heights: new Map<string, number>() };
}
