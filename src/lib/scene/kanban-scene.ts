import type { TaskIndex } from '#lib/domain/derive.ts';
import { reaches } from '#lib/domain/dependencies.ts';
import { effectiveDependencyGraph, lineKey, type routeFocusModel } from '#lib/domain/route.ts';
import type { EdgeRef } from './types.ts';
export interface KanbanRect {
	x: number;
	y: number;
	w: number;
	h: number;
}
export interface KanbanPoint {
	x: number;
	y: number;
}
export interface KanbanCardGeometry {
	box: KanbanRect;
	station: KanbanPoint;
	stationRadius?: number;
	parentId?: string;
}
export interface KanbanCurve {
	points: KanbanPoint[];
	d: string;
}
export interface KanbanPath extends EdgeRef, KanbanCurve {}
export interface KanbanFamilyPath extends KanbanCurve {
	key: string;
	parent: string;
	child: string;
}
export function kanbanRectsIntersect(
	a: KanbanRect,
	b: KanbanRect,
	edges: 'inclusive' | 'strict'
): boolean {
	return edges === 'inclusive'
		? a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y
		: a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
/** Control points for one or more continuous cubic segments. */
function cubic(points: KanbanPoint[]): KanbanCurve {
	return {
		points,
		d: `M${points[0].x},${points[0].y}${Array.from(
			{ length: (points.length - 1) / 3 },
			(_, i) =>
				` C${points
					.slice(i * 3 + 1, i * 3 + 4)
					.map(({ x, y }) => `${x},${y}`)
					.join(' ')}`
		).join('')}`
	};
}

/** Both turns stay in the gutter; only horizontal segments enter the control row. */
function sideCurve(a: KanbanCardGeometry, b: KanbanCardGeometry): KanbanCurve {
	const first = { x: a.station.x - (a.stationRadius ?? 8) - 1.5, y: a.station.y };
	const last = { x: b.station.x - (b.stationRadius ?? 8) - 1.5, y: b.station.y };
	const direction = Math.sign(last.y - first.y) || 1;
	const radius = Math.min(4, Math.abs(last.y - first.y) / 2);
	const gutter = Math.min(a.box.x, b.box.x, first.x, last.x) - 4;
	const turnX = gutter + radius;
	const k = 0.5522847498307936;
	const points = [first];
	const straight = (end: KanbanPoint) => {
		const start = points.at(-1)!;
		points.push(
			{ x: start.x + (end.x - start.x) / 3, y: start.y + (end.y - start.y) / 3 },
			{ x: start.x + ((end.x - start.x) * 2) / 3, y: start.y + ((end.y - start.y) * 2) / 3 },
			end
		);
	};
	straight({ x: turnX, y: first.y });
	points.push(
		{ x: turnX - k * radius, y: first.y },
		{ x: gutter, y: first.y + direction * radius * (1 - k) },
		{ x: gutter, y: first.y + direction * radius }
	);
	straight({ x: gutter, y: last.y - direction * radius });
	points.push(
		{ x: gutter, y: last.y - direction * radius * (1 - k) },
		{ x: turnX - k * radius, y: last.y },
		{ x: turnX, y: last.y }
	);
	straight(last);
	return cubic(points);
}

/** Keep the endpoint tangents horizontal, or vertical for family curves. */
function curve(
	start: KanbanPoint,
	end: KanbanPoint,
	{ family = false, startRadius = 8, endRadius = 8 } = {}
): KanbanCurve {
	const dx = end.x - start.x;
	const dy = end.y - start.y;
	let a: KanbanPoint;
	let b: KanbanPoint;
	if (family) {
		a = { x: start.x, y: start.y + dy / 2 };
		b = { x: end.x, y: end.y - dy / 2 };
	} else {
		a = { x: start.x + dx / 2, y: start.y };
		b = { x: end.x - dx / 2, y: end.y };
	}
	const inset = (point: KanbanPoint, control: KanbanPoint, radius: number) => {
		const gap = radius + 1.5;
		const length = Math.hypot(control.x - point.x, control.y - point.y);
		return length
			? {
					x: point.x + ((control.x - point.x) * gap) / length,
					y: point.y + ((control.y - point.y) * gap) / length
				}
			: point;
	};
	const first = family ? start : inset(start, a, startRadius);
	const last = family ? end : inset(end, b, endRadius);
	return cubic([first, a, b, last]);
}

export function kanbanCurveBounds(path: KanbanCurve, padding = 0): KanbanRect {
	const xs = path.points.map(({ x }) => x);
	const ys = path.points.map(({ y }) => y);
	const x = Math.min(...xs) - padding;
	const y = Math.min(...ys) - padding;
	return { x, y, w: Math.max(...xs) + padding - x, h: Math.max(...ys) + padding - y };
}

/** Test the painted curve, rather than its larger control-point hull. */
export function kanbanCurveIntersectsRect(
	path: KanbanCurve,
	box: KanbanRect,
	strokeWidth = 0
): boolean {
	const inset = strokeWidth / 2;
	const left = box.x - inset,
		right = box.x + box.w + inset;
	const top = box.y - inset,
		bottom = box.y + box.h + inset;
	const segmentHits = (a: KanbanPoint, b: KanbanPoint) => {
		let from = 0,
			to = 1;
		for (const [start, delta, min, max] of [
			[a.x, b.x - a.x, left, right],
			[a.y, b.y - a.y, top, bottom]
		]) {
			if (!delta) {
				if (start < min || start > max) return false;
			} else {
				const first = (min - start) / delta,
					last = (max - start) / delta;
				from = Math.max(from, Math.min(first, last));
				to = Math.min(to, Math.max(first, last));
				if (from > to) return false;
			}
		}
		return true;
	};
	const midpoint = (a: KanbanPoint, b: KanbanPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
	const hits = (
		a: KanbanPoint,
		b: KanbanPoint,
		c: KanbanPoint,
		d: KanbanPoint,
		depth = 0
	): boolean => {
		if (
			Math.max(a.x, b.x, c.x, d.x) < left ||
			Math.min(a.x, b.x, c.x, d.x) > right ||
			Math.max(a.y, b.y, c.y, d.y) < top ||
			Math.min(a.y, b.y, c.y, d.y) > bottom
		)
			return false;
		const length = Math.hypot(d.x - a.x, d.y - a.y);
		const distance = (p: KanbanPoint) =>
			length
				? Math.abs((d.x - a.x) * (a.y - p.y) - (a.x - p.x) * (d.y - a.y)) / length
				: Math.hypot(p.x - a.x, p.y - a.y);
		if (depth === 12 || Math.max(distance(b), distance(c)) <= 0.125) return segmentHits(a, d);
		const ab = midpoint(a, b),
			bc = midpoint(b, c),
			cd = midpoint(c, d);
		const abc = midpoint(ab, bc),
			bcd = midpoint(bc, cd),
			center = midpoint(abc, bcd);
		return hits(a, ab, abc, center, depth + 1) || hits(center, bcd, cd, d, depth + 1);
	};
	for (let i = 0; i + 3 < path.points.length; i += 3)
		if (hits(path.points[i], path.points[i + 1], path.points[i + 2], path.points[i + 3]))
			return true;
	return false;
}
export function kanbanScene(input: {
	edges: readonly EdgeRef[];
	route: Pick<ReturnType<typeof routeFocusModel>, 'active' | 'litLineKeys'>;
	cards: ReadonlyMap<string, KanbanCardGeometry>;
	viewport: KanbanRect;
}): {
	paths: KanbanPath[];
	familyPaths: KanbanFamilyPath[];
} {
	const paths: KanbanPath[] = [];
	if (input.route.active)
		for (const edge of input.edges) {
			if (!input.route.litLineKeys.has(edge.key)) continue;
			const a = input.cards.get(edge.from),
				b = input.cards.get(edge.to);
			if (
				!a ||
				!b ||
				!kanbanRectsIntersect(a.box, input.viewport, 'strict') ||
				!kanbanRectsIntersect(b.box, input.viewport, 'strict')
			)
				continue;
			paths.push({
				...edge,
				...(Math.abs(a.box.x - b.box.x) < 1
					? sideCurve(a, b)
					: curve(a.station, b.station, {
							startRadius: a.stationRadius,
							endRadius: b.stationRadius
						}))
			});
		}
	// Leaving cards remain in measured geometry until their band exit ends.
	const familyPaths: KanbanFamilyPath[] = [];
	for (const [child, card] of input.cards) {
		if (!card.parentId) continue;
		const parent = input.cards.get(card.parentId);
		if (
			!parent ||
			!kanbanRectsIntersect(parent.box, input.viewport, 'strict') ||
			!kanbanRectsIntersect(card.box, input.viewport, 'strict')
		)
			continue;
		familyPaths.push({
			key: lineKey(card.parentId, child),
			parent: card.parentId,
			child,
			...curve(
				{ x: parent.station.x, y: parent.box.y + parent.box.h },
				{ x: card.station.x, y: card.box.y },
				{ family: true }
			)
		});
	}
	return { paths, familyPaths };
}

/** Map effective dependency pairs to visible nodes and merge equal edges. */
export function kanbanNodeEdges(
	index: TaskIndex,
	visibleIds: ReadonlySet<string>,
	proxy: (taskId: string) => string | null,
	graph = effectiveDependencyGraph(index)
): EdgeRef[] {
	const visibleId = (id: string): string | null => {
		if (visibleIds.has(id)) return id;
		const parent = proxy(id);
		return parent !== null && visibleIds.has(parent) ? parent : null;
	};
	const edges = new Map<string, EdgeRef>();
	for (const [from, to] of graph.pairs) {
		const fromNode = visibleId(from);
		const toNode = visibleId(to);
		if (fromNode === null || toNode === null || fromNode === toNode) continue;
		const key = lineKey(fromNode, toNode);
		const cycle = reaches(index, from, to);
		const edge = edges.get(key);
		if (edge) edge.cycle ||= cycle;
		else edges.set(key, { from: fromNode, to: toNode, key, cycle });
	}
	return [...edges.values()];
}
