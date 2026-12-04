import { describe, expect, it } from 'vitest';
import { boardColumn, familySummary, indexTasks } from '#lib/domain/derive.ts';
import { makePlan } from '#lib/domain/test-helpers.ts';
import { KANBAN_COLUMNS, kanbanSwimlanes } from './kanban-board.ts';
import {
	canceledSubtasks,
	done300,
	emptyStage,
	garden,
	kanbanTask,
	longStageTitle,
	mixedBoard
} from './kanban-fixtures.test-helper.ts';

describe('Kanban swimlanes', () => {
	it('projects eligible top-level cards and their effective parent state (AC-12, AC-13)', () => {
		const plan = mixedBoard();
		const index = indexTasks(plan.tasks);
		const board = kanbanSwimlanes(plan, index);
		const cards = board.lanes.flatMap((lane) => KANBAN_COLUMNS.flatMap((id) => lane.cells[id]));
		expect(cards.map((card) => card.id).sort()).toEqual(
			['P', 'after-derived', 'derived', 'finished', 'open', 'ready', 'stage-two', 'working'].sort()
		);
		expect(board.lanes.flatMap((lane) => lane.bands.map((band) => band.parentId)).sort()).toEqual([
			'P',
			'derived'
		]);
		const parent = cards.find((card) => card.id === 'derived');
		expect(parent).toMatchObject({
			isParent: true,
			status: index.state.get('derived')!.eff.status,
			column: boardColumn(index.state.get('derived')!),
			summary: familySummary(index, 'derived')
		});
		expect(parent?.status).toBe('done');
	});

	it('counts garden cards across all lanes in column order (AC-14)', () => {
		const plan = garden();
		const board = kanbanSwimlanes(plan, indexTasks(plan.tasks));
		expect(board.columns.map((column) => column.id)).toEqual([...KANBAN_COLUMNS]);
		expect(board.columns.map((column) => column.count)).toEqual([2, 3, 1, 1]);
		expect(board.total).toBe(7);
		expect(board.columns.reduce((sum, column) => sum + column.count, 0)).toBe(board.total);
		expect(
			board.columns.map((column) =>
				board.lanes.reduce((sum, lane) => sum + lane.cells[column.id].length, 0)
			)
		).toEqual([2, 3, 1, 1]);
	});

	it('retains stage order and empty lanes with their metadata (AC-15)', () => {
		const plan = longStageTitle();
		plan.stages[1].color = 'amber';
		const board = kanbanSwimlanes(plan, indexTasks(plan.tasks));
		expect(
			board.lanes.map(({ stageId, stageNumber, stageTitle, color, count }) => ({
				stageId,
				stageNumber,
				stageTitle,
				color,
				count
			}))
		).toEqual([
			{ stageId: 's1', stageNumber: 1, stageTitle: 'W'.repeat(60), color: 'blue', count: 1 },
			{ stageId: 's2', stageNumber: 2, stageTitle: 's2', color: 'amber', count: 0 }
		]);
		expect(board.lanes[1].cells).toEqual({ blocked: [], todo: [], in_progress: [], done: [] });
		expect(board.lanes[1].bands).toEqual([]);
	});

	it('keeps shared task order inside each stage and cell', () => {
		const plan = makePlan(
			[
				kanbanTask('missing-late', { createdAt: '2027-02-01T00:00:00.000Z' }),
				kanbanTask('tie-z', { start: '2027-01-10' }),
				kanbanTask('tie-a', { start: '2027-01-10' }),
				kanbanTask('earlier-created', {
					start: '2027-01-10',
					createdAt: '2026-01-01T00:00:00.000Z'
				}),
				kanbanTask('first', { start: '2027-01-01' }),
				kanbanTask('missing-early'),
				kanbanTask('second-stage', { stageId: 's2', start: '2026-01-01' }),
				kanbanTask('done', { status: 'done' })
			],
			['s1', 's2']
		);
		const board = kanbanSwimlanes(plan, indexTasks(plan.tasks));
		expect(board.lanes.map((lane) => lane.cells.todo.map((card) => card.id))).toEqual([
			['first', 'earlier-created', 'tie-z', 'tie-a', 'missing-early', 'missing-late'],
			['second-stage']
		]);
		expect(board.lanes[0].cells.done.map((card) => card.id)).toEqual(['done']);
	});

	it('puts canceled subtasks in the Done column of the band without counting them', () => {
		const plan = canceledSubtasks();
		const board = kanbanSwimlanes(plan, indexTasks(plan.tasks));
		expect(board.lanes).toHaveLength(1);
		expect(board.lanes[0].cells.in_progress.map((card) => card.id)).toEqual(['P']);
		expect(board.total).toBe(1);
		expect(board.lanes[0].bands).toHaveLength(1);
		const [band] = board.lanes[0].bands;
		expect(band.parentId).toBe('P');
		expect(
			band.rows.map((row) => ({
				todo: row.todo?.id ?? null,
				done: row.done?.id ?? null,
				status: row.done?.status ?? null
			}))
		).toEqual([
			{ todo: 'A', done: 'B', status: 'done' },
			{ todo: null, done: 'X', status: 'canceled' }
		]);
		expect(
			board.lanes.flatMap((lane) =>
				KANBAN_COLUMNS.flatMap((id) => lane.cells[id].map((card) => card.id))
			)
		).not.toContain('T');
	});

	it('retains all 300 Done cards in order', () => {
		const plan = done300();
		const board = kanbanSwimlanes(plan, indexTasks(plan.tasks));
		expect(board.lanes).toHaveLength(1);
		expect(board.columns.map((column) => column.count)).toEqual([0, 0, 0, 300]);
		expect(board.total).toBe(300);
		expect(board.lanes[0].cells.done.map((card) => card.id)).toEqual(
			plan.tasks.map((task) => task.id)
		);
	});

	it('distinguishes empty kinds and does not mutate plans', () => {
		const empty = emptyStage();
		empty.tasks = [];
		const canceled = makePlan([
			kanbanTask('P'),
			kanbanTask('C', { parentId: 'P', status: 'canceled' })
		]);
		const before = structuredClone(canceled);
		const emptyBoard = kanbanSwimlanes(empty, indexTasks(empty.tasks));
		const board = kanbanSwimlanes(canceled, indexTasks(canceled.tasks));
		expect(emptyBoard.lanes).toHaveLength(2);
		expect(emptyBoard.emptyKind).toBe('no-tasks');
		expect(board.emptyKind).toBe('all-canceled');
		expect(board.lanes[0].bands).toEqual([]);
		expect(canceled).toEqual(before);
	});
});
