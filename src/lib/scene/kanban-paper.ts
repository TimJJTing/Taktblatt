import type { BoardColumn } from '#lib/domain/derive.ts';
import type { DiagramSegment, PrintModelInput } from '#lib/domain/print-model.ts';
import {
	KANBAN_COLUMNS,
	kanbanSwimlanes,
	type KanbanCard,
	type KanbanEmptyKind,
	type KanbanLane,
	type KanbanSwimlanes
} from './kanban-board.ts';
export interface KanbanPaperSceneData {
	columns: { id: BoardColumn; count: number }[];
	lanes: Pick<KanbanLane, 'stageId' | 'stageNumber' | 'stageTitle' | 'color' | 'count'>[];
	emptyKind: KanbanEmptyKind;
}
export function kanbanPaperSegments(input: PrintModelInput): DiagramSegment[] {
	const board = kanbanSwimlanes(input.plan, input.index);
	const scene = kanbanPaperItems(board, input.showSubtasks);
	const data: KanbanPaperSceneData = {
		columns: scene.repeat.columns.map(({ id, count }) => ({
			id,
			count
		})),
		lanes: board.lanes.map(({ stageId, stageNumber, stageTitle, color, count }) => ({
			stageId,
			stageNumber,
			stageTitle,
			color,
			count
		})),
		emptyKind: scene.repeat.emptyKind
	};
	return [
		{
			kind: 'scene',
			id: 'kanban-scene',
			diagram: 'kanban',
			items: scene.items,
			data,
			keep: 1,
			gap: 16,
			breakBefore: false
		},
		{ kind: 'legend', id: 'legend-stages', which: 'stages', keep: 1, gap: 6, breakBefore: false }
	];
}

export type KanbanPaperItem =
	| { kind: 'lane-start'; laneId: string; cards: (KanbanCard | null)[] }
	| { kind: 'card-row'; laneId: string; cards: (KanbanCard | null)[] }
	| {
			kind: 'band-row';
			laneId: string;
			parentId: string;
			parentTitle: string;
			row: number;
			cards: (KanbanCard | null)[];
	  }
	| { kind: 'lane-empty'; laneId: string };
export interface KanbanPaperScene {
	items: KanbanPaperItem[];
	repeat: { columns: { id: BoardColumn; count: number }[]; emptyKind: KanbanEmptyKind };
}

/** Put each selected band's whole rows directly after its parent card row. */
export function kanbanPaperItems(
	board: KanbanSwimlanes,
	showSubtasks: (taskId: string) => boolean
): KanbanPaperScene {
	const items: KanbanPaperItem[] = [];
	for (const lane of board.lanes) {
		if (lane.rows.length === 0) {
			items.push({ kind: 'lane-empty', laneId: lane.stageId });
			continue;
		}
		const bands = new Map(lane.bands.map((band) => [band.parentId, band]));
		for (const [i, row] of lane.rows.entries()) {
			items.push({
				kind: i === 0 ? 'lane-start' : 'card-row',
				laneId: lane.stageId,
				cards: KANBAN_COLUMNS.map((id) => row[id])
			});
			for (const column of KANBAN_COLUMNS) {
				const parent = row[column];
				if (!parent || !showSubtasks(parent.id)) continue;
				const band = bands.get(parent.id);
				if (!band) continue;
				for (const [row, cards] of band.rows.entries()) {
					items.push({
						kind: 'band-row',
						laneId: lane.stageId,
						parentId: parent.id,
						parentTitle: band.title,
						row,
						cards: KANBAN_COLUMNS.map((column) => cards[column])
					});
				}
			}
		}
	}
	return {
		items,
		repeat: {
			columns: board.columns.map(({ id, count }) => ({ id, count })),
			emptyKind: board.emptyKind
		}
	};
}
