import '../../../routes/layout.css';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { render } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';
import StageTest from '#lib/components/diagram/DiagramStage.test.svelte';
import TaskStatusIcon from '#lib/components/task/TaskStatusIcon.svelte';
import { createViewRegistry } from '#lib/components/diagram/view-registry.ts';
import { view as gantt } from '#lib/components/timeline/diagram-view.ts';
import { makePlan } from '#lib/domain/test-helpers.ts';
import { familySummary } from '#lib/domain/derive.ts';
import { familySummaryText } from '#lib/components/diagram/family-summary.ts';
import { GEOMETRY_MOTION_MS } from '#lib/motion.ts';
import type { Plan } from '#lib/domain/schema.ts';
import { getLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';
import {
	canceledSubtasks,
	garden,
	isolatedParent,
	kanbanTask,
	longStageTitle,
	unrelatedCycle,
	singleOpenBoard
} from '#lib/scene/kanban-fixtures.test-helper.ts';
import { removeTasks, updateTask } from '#lib/state/commands.ts';
import { EditingState } from '#lib/state/editing.svelte.ts';
import { MemoryStorage } from '#lib/state/memory-storage.ts';
import { ViewerState } from '#lib/state/viewer.svelte.ts';
import { Workspace } from '#lib/state/workspace.svelte.ts';
import { view as kanban } from './diagram-view.ts';

const toggle = (board: HTMLElement, id: string) =>
	board.querySelector<HTMLButtonElement>(
		`[data-diagram-task="${id}"] [data-testid="kanban-subtasks-toggle"]`
	)!;
const openBand = async (board: HTMLElement, id: string) => {
	await userEvent.click(toggle(board, id));
};
const originalLocale = getLocale;
let originalViewport: { width: number; height: number };
const motion = vi.hoisted(() => ({ reduced: false, durations: [] as number[] }));
vi.mock('#lib/motion.ts', async (original) => ({
	...(await original<typeof import('#lib/motion.ts')>()),
	motionDuration: (ms: number) => {
		motion.durations.push(ms);
		return motion.reduced ? 0 : ms;
	}
}));
beforeEach(async () => {
	originalViewport = { width: window.innerWidth, height: window.innerHeight };
	await page.viewport(1200, 900);
	motion.reduced = false;
	motion.durations.length = 0;
	overwriteGetLocale(() => 'en');
});
afterEach(async () => {
	overwriteGetLocale(originalLocale);
	vi.restoreAllMocks();
	await page.viewport(originalViewport.width, originalViewport.height);
});

async function mount(plan: Plan, withDialog = false) {
	const workspace = new Workspace(new MemoryStorage());
	workspace.commit((draft) => Object.assign(draft, plan, { id: draft.id }));
	workspace.history.clear();
	const registry = createViewRegistry([gantt, kanban]);
	const viewer = new ViewerState(new MemoryStorage(), registry.ids);
	viewer.setDiagramView('kanban');
	const editing = new EditingState();
	const openDetails = vi.spyOn(editing, 'openDetails');
	const screen = await render(StageTest, { workspace, viewer, registry, editing, withDialog });
	const board = screen.container.querySelector<HTMLElement>('[data-testid="kanban"]')!;
	const card = (id: string) => board.querySelector<HTMLElement>(`[data-diagram-task="${id}"]`)!;
	const action = (id: string) =>
		board.querySelector<HTMLButtonElement>(`[data-diagram-label="${id}"]`)!;
	const station = (id: string) =>
		card(id).querySelector<HTMLButtonElement>('button[aria-label^="Show dependency route for"]')!;
	return { screen, board, card, action, station, workspace, viewer, editing, openDetails };
}

function touch(button: HTMLElement) {
	button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
	button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
	button.click();
	flushSync();
}

/** Focuses a control after a key press, so the route owner gets keyboard input. */
async function keyboardFocus(element: HTMLElement) {
	await userEvent.keyboard('{Shift}');
	element.focus();
	expect(element.matches(':focus-visible')).toBe(true);
}

describe('Kanban swimlanes', () => {
	it('keeps column counts when a parent band opens', async () => {
		const { board } = await mount(garden());
		const counts = () =>
			[...board.querySelectorAll('[data-testid="kanban-count"]')].map((node) =>
				node.textContent?.trim()
			);
		const before = counts();
		expect(before).toEqual(['2', '3', '1', '1']);
		const parent = board.querySelector<HTMLButtonElement>(
			'button[aria-label^="Show subtasks of Neighbourhood stall"]'
		)!;
		await userEvent.click(parent);
		expect(counts()).toEqual(before);
	});

	it('aligns stage headings and status tracks, including a long title and empty stage', async () => {
		const { board, workspace } = await mount(longStageTitle());
		const lanes = [...board.querySelectorAll<HTMLElement>('[data-testid="kanban-swimlane"]')];
		expect(lanes.map((lane) => lane.dataset.stage)).toEqual(
			workspace.plan.stages.map((stage) => stage.id)
		);
		const headings = [...board.querySelectorAll<HTMLElement>('[data-testid="kanban-heading"]')];
		expect(headings).toHaveLength(4);
		for (const [laneIndex, lane] of lanes.entries()) {
			const heading = lane.querySelector<HTMLElement>('[data-testid="kanban-stage-heading"]');
			const stem = lane.querySelector<HTMLElement>('[data-testid="kanban-stem"]');
			const title = lane.querySelector<HTMLElement>('[data-testid="kanban-stage-title"]');
			const badge = heading?.querySelector<HTMLElement>('.stage-badge');
			expect(heading && stem && title && badge).toBeTruthy();
			const cells = [
				...lane.querySelectorAll<HTMLElement>('[data-testid="kanban-row-cell"]')
			].slice(0, 4);
			if (laneIndex === 0) expect(cells).toHaveLength(4);
			expect(
				Math.abs(badge!.getBoundingClientRect().left - stem!.getBoundingClientRect().left)
			).toBeLessThanOrEqual(0.5);
			expect(stem!.getBoundingClientRect().width).toBeCloseTo(4, 1);
			expect(title!.getBoundingClientRect().left).toBeGreaterThanOrEqual(
				stem!.getBoundingClientRect().right
			);
			expect(title!.getBoundingClientRect().right).toBeLessThanOrEqual(
				headings[0].getBoundingClientRect().left + 1
			);
			for (let i = 0; i < cells.length; i++) {
				expect(
					Math.abs(cells[i].getBoundingClientRect().left - headings[i].getBoundingClientRect().left)
				).toBeLessThanOrEqual(1);
				expect(
					Math.abs(
						cells[i].getBoundingClientRect().width - headings[i].getBoundingClientRect().width
					)
				).toBeLessThanOrEqual(1);
			}
		}
		const title = lanes[0].querySelector<HTMLElement>('[data-testid="kanban-stage-title"]')!;
		expect(lanes[0].querySelector('[data-testid="kanban-stage-count"]')?.textContent?.trim()).toBe(
			'Tasks: 1'
		);
		expect(lanes[1].querySelector('[data-testid="kanban-stage-count"]')?.textContent?.trim()).toBe(
			'Tasks: 0'
		);
		expect(title.getBoundingClientRect().height).toBeGreaterThan(
			parseFloat(getComputedStyle(title).lineHeight) * 1.5
		);
		expect(lanes[1].querySelector('[data-testid="kanban-stage-empty"]')?.textContent).toContain(
			'No tasks in this stage'
		);
		expect(
			lanes[0]
				.querySelector<HTMLElement>('[data-testid="kanban-row-cell"][data-column="done"]')
				?.textContent?.trim()
		).toBe('');
	});

	it('names blocked and canceled items with stage and status context even during route focus', async () => {
		const plan = isolatedParent(true);
		plan.stages[0].title = 'Design';
		plan.tasks.push(kanbanTask('X', { parentId: 'P', status: 'canceled' }));
		const { board, action } = await mount(plan);
		await openBand(board, 'P');
		const blocked = 'Open task details for C2. Subtask of P. S1 and Design. Todo and Blocked';
		const canceled =
			'Open task details for X. Subtask of P. S1 and Design. Canceled, in the Done column';
		await expect.element(action('C2')).toHaveAccessibleName(blocked);
		await expect.element(action('X')).toHaveAccessibleName(canceled);
		await keyboardFocus(action('C2'));
		await expect
			.poll(() => board.querySelectorAll('[data-testid="kanban-dependency"]').length)
			.toBe(1);
		await expect.element(action('C2')).toHaveAccessibleName(blocked);
		await expect.element(action('X')).toHaveAccessibleName(canceled);
	});

	it('renders the effective parent status glyph and updates it after a child status change', async () => {
		motion.reduced = true;
		const plan = canceledSubtasks();
		plan.tasks.find((task) => task.id === 'A')!.status = 'in_progress';
		const { board, workspace } = await mount(plan);
		const card = () =>
			board.querySelector<HTMLElement>('[data-testid="kanban-card"][data-diagram-task="P"]')!;
		expect(card()).not.toBeNull();
		expect(card().closest<HTMLElement>('[data-testid="kanban-row-cell"]')?.dataset.column).toBe(
			'in_progress'
		);
		const glyph = () => card().querySelector<SVGElement>('[data-diagram-station="P"] svg')!;
		expect(glyph()).not.toBeNull();
		expect(glyph().getBoundingClientRect().width).toBeCloseTo(16, 1);
		expect(glyph().getBoundingClientRect().height).toBeCloseTo(16, 1);
		const inProgressReference = await render(TaskStatusIcon, { status: 'in_progress' });
		const geometry = (svg: SVGElement) =>
			[...svg.children].map((node) => ({
				tag: node.tagName,
				path: node.getAttribute('d'),
				cx: node.getAttribute('cx'),
				cy: node.getAttribute('cy'),
				r: node.getAttribute('r')
			}));
		expect(geometry(glyph())).toEqual(
			geometry(inProgressReference.container.querySelector('svg')!)
		);
		const filled = glyph().querySelector<SVGPathElement>('path');
		expect(filled).not.toBeNull();
		expect(getComputedStyle(filled!).fill).toBe(getComputedStyle(glyph()).color);
		expect(glyph().querySelector('circle')).not.toBeNull();
		const contrastPath = filled!.getAttribute('d');
		flushSync(() => updateTask(workspace, 'A', { status: 'done' }));
		expect(card().closest<HTMLElement>('[data-testid="kanban-row-cell"]')?.dataset.column).toBe(
			'done'
		);
		const donePath = glyph().querySelector('path');
		const doneReference = await render(TaskStatusIcon, { status: 'done' });
		expect(geometry(glyph())).toEqual(geometry(doneReference.container.querySelector('svg')!));
		expect(glyph().querySelector('circle')).not.toBeNull();
		expect(donePath).not.toBeNull();
		expect(donePath!.getAttribute('d')).not.toBe(contrastPath);
		expect(getComputedStyle(donePath!).fill).toBe('none');
	});

	it('reserves equal card slots for titles and metadata', async () => {
		const full = {
			owners: ['Alexandria Montgomery', 'Benjamin Fitzgerald'],
			start: '2027-01-03',
			end: '2027-02-14'
		};
		const plan = makePlan([
			kanbanTask('short', { title: 'Short', ...full }),
			kanbanTask('long', {
				title: 'A long title with enough words to wrap across two lines in this status track'
			}),
			kanbanTask('unbroken', { title: 'W'.repeat(512), ...full }),
			kanbanTask('empty', { title: '' })
		]);
		const { card, action } = await mount(plan);
		for (const task of plan.tasks) {
			const bounds = card(task.id).getBoundingClientRect();
			const cell = card(task.id)
				.closest<HTMLElement>('[data-testid="kanban-row-cell"]')!
				.getBoundingClientRect();
			expect(bounds.height).toBeCloseTo(126, 0);
			expect(bounds.left).toBeGreaterThanOrEqual(cell.left - 1);
			expect(bounds.right).toBeLessThanOrEqual(cell.right + 1);
			if (task.title) {
				const title = [...action(task.id).querySelectorAll<HTMLElement>('*')].find(
					(node) => node.textContent === task.title
				)!;
				expect(title.getBoundingClientRect().height).toBeLessThanOrEqual(
					parseFloat(getComputedStyle(title).lineHeight) * 2 + 1
				);
				if (task.id === 'long') {
					expect(title.getBoundingClientRect().height).toBeGreaterThan(
						parseFloat(getComputedStyle(title).lineHeight) * 1.5
					);
				}
				await expect.element(action(task.id)).toHaveAccessibleName(new RegExp(task.title));
			}
		}
		await expect
			.element(action('short'))
			.toHaveAccessibleDescription(/Alexandria Montgomery.*Benjamin Fitzgerald.*Jan 3.*Feb 14/);
	});

	it('exposes the counted toggle and canceled subtask cards in a named band', async () => {
		motion.reduced = true;
		const plan = canceledSubtasks();
		const { board, workspace, viewer, action, card } = await mount(plan);
		const summary = familySummaryText(familySummary(workspace.index, 'P'), getLocale());
		await expect.element(action('P')).toHaveAccessibleDescription(new RegExp(summary));
		const button = toggle(board, 'P');
		await expect.element(button).toHaveAccessibleName('Show subtasks of P (3)');
		expect(button.textContent).toContain('3');
		expect(button.getAttribute('aria-expanded')).toBe('false');
		const id = button.getAttribute('aria-controls')!;
		const container = document.getElementById(id)!;
		expect(container).not.toBeNull();
		expect(container.children).toHaveLength(0);
		expect(container.getBoundingClientRect().height).toBe(0);
		const width = button.getBoundingClientRect().width;
		expect(width).toBeCloseTo(44, 0);
		const originalPlan = JSON.stringify(workspace.plan);
		await openBand(board, 'P');
		await expect.element(button).toHaveAccessibleName('Hide subtasks of P');
		expect(button.getAttribute('aria-controls')).toBe(id);
		expect(button.getAttribute('aria-expanded')).toBe('true');
		expect(button.getBoundingClientRect().width).toBeCloseTo(width, 1);
		await expect
			.element(container.querySelector<HTMLElement>('[role="group"]')!)
			.toHaveAccessibleName('Subtasks of P');
		expect(card('X').closest<HTMLElement>('[data-column]')?.dataset.column).toBe('done');
		expect(card('X').querySelector('[data-diagram-station="X"] svg line')).not.toBeNull();
		expect(
			getComputedStyle(action('X').querySelector<HTMLElement>('[data-testid="kanban-card-title"]')!)
				.textDecorationLine
		).toContain('line-through');
		await expect.element(action('X')).toHaveAccessibleName(/Subtask of P.*Canceled/);
		expect(viewer.isExpanded(workspace.plan.id, 'P')).toBe(false);
		expect(workspace.history.canUndo).toBe(false);
		expect(JSON.stringify(workspace.plan)).toBe(originalPlan);
	});

	it('distinguishes no tasks from all canceled and keeps empty lanes', async () => {
		const empty = await mount(makePlan([]));
		const text = empty.board.querySelector('[data-testid="kanban-empty"]')?.textContent;
		expect(text).toMatch(/no tasks/i);
		expect(empty.board.querySelector('[data-testid="kanban-stage-empty"]')?.textContent).toMatch(
			/no tasks in this stage/i
		);
		empty.screen.unmount();
		const canceled = await mount(makePlan([kanbanTask('Z', { status: 'canceled' })]));
		expect(canceled.board.querySelector('[data-testid="kanban-empty"]')?.textContent).toMatch(
			/canceled/i
		);
		expect(canceled.board.querySelectorAll('[data-testid="kanban-card"]')).toHaveLength(0);
	});

	it('marks card signs and scrollers and exposes the shared status key', async () => {
		const { board, action, station } = await mount(isolatedParent());
		const card = board.querySelector<HTMLElement>(
			'[data-testid="kanban-card"][data-diagram-task="P"]'
		);
		expect(card).not.toBeNull();
		for (const id of ['kanban-scroll', 'kanban-strip']) {
			const region = board.querySelector<HTMLElement>(`[data-testid="${id}"]`);
			expect(region?.hasAttribute('data-diagram-scroller')).toBe(true);
			await expect.element(region!).toHaveAccessibleName(/.+/);
		}
		expect(action('P').tagName).toBe('BUTTON');
		expect(action('P').dataset.routeFocus).toBe('keyboard');
		const mark = card!.querySelector<HTMLElement>('[data-diagram-station="P"]');
		expect(mark?.getBoundingClientRect().width).toBeCloseTo(16, 1);
		expect(mark?.getBoundingClientRect().height).toBeCloseTo(16, 1);
		expect(station('P').hasAttribute('data-diagram-station')).toBe(false);
		await expect.element(station('P')).toHaveAccessibleName('Show dependency route for P');
		expect(board.querySelector('details')).toBeNull();
		expect(board.textContent).not.toContain('›');
		const key = board.querySelector<HTMLElement>('[aria-label="Status"]');
		expect(key).not.toBeNull();
		expect([...key!.querySelectorAll('li')].map((li) => li.textContent?.trim())).toEqual([
			'Todo',
			'In progress',
			'Done',
			'Canceled'
		]);
		expect(board.textContent).toMatch(/ready/i);
	});

	it('names and describes cards with stage, status and missing metadata', async () => {
		const plan = makePlan([kanbanTask('A')]);
		plan.stages[0].title = 'Design';
		const { board, action } = await mount(plan);
		expect(board.querySelector('[data-testid="kanban-card"]')).not.toBeNull();
		for (const text of [/Open task details for A/, /S1/, /Design/, /Todo/])
			await expect.element(action('A')).toHaveAccessibleName(text);
		for (const text of [/No owners/, /No dates/, /Ready/])
			await expect.element(action('A')).toHaveAccessibleDescription(text);
		expect(board.textContent).toContain('No owners');
		expect(board.textContent).toContain('No dates');
	});

	it('keeps local expansion independent of shared viewer expansion', async () => {
		const { board, viewer, workspace } = await mount(isolatedParent());
		flushSync(() => viewer.setExpanded(workspace.plan.id, 'P', true));
		expect(toggle(board, 'P').getAttribute('aria-expanded')).toBe('false');
		await openBand(board, 'P');
		flushSync(() => viewer.setExpanded(workspace.plan.id, 'P', false));
		expect(toggle(board, 'P').getAttribute('aria-expanded')).toBe('true');
		await openBand(board, 'P');
		expect(viewer.isExpanded(workspace.plan.id, 'P')).toBe(false);
	});
});

describe('swimlane keyboard navigation', () => {
	it('navigates the visible column and stays in the same row horizontally', async () => {
		const { board, action } = await mount(singleOpenBoard());
		await openBand(board, 'P');
		action('P').focus();
		for (const [key, id] of [
			['ArrowDown', 'P1'],
			['ArrowDown', 'P2'],
			['ArrowRight', 'P2'],
			['Home', 'P'],
			['End', 'S'],
			['ArrowUp', 'R']
		]) {
			await userEvent.keyboard(`{${key}}`);
			expect(document.activeElement).toBe(action(id));
		}
		action('P').focus();
		await userEvent.keyboard('{ArrowRight}');
		expect(document.activeElement).toBe(action('Q'));
	});
});

describe('subtask band focus recovery', () => {
	it('returns to the parent after deleting an item in its dialog', async () => {
		const { board, action } = await mount(isolatedParent(), true);
		await openBand(board, 'P');
		await userEvent.click(action('C1'));
		await expect.element(page.getByTestId('task-dialog')).toBeVisible();
		await userEvent.click(page.getByRole('button', { name: 'Delete…' }));
		await userEvent.click(page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }));
		await expect.poll(() => document.activeElement).toBe(action('P'));
	});

	it('returns to the parent when creation of a focused item is undone', async () => {
		const { board, action, workspace } = await mount(isolatedParent());
		await openBand(board, 'P');
		workspace.commit((plan) => plan.tasks.push(kanbanTask('new-child', { parentId: 'P' })));
		flushSync();
		action('new-child').focus();
		workspace.undo();
		flushSync();
		await expect.poll(() => document.activeElement).toBe(action('P'));
	});

	it('clamps a long title while retaining its accessible name', async () => {
		const title = 'W'.repeat(512);
		const { board, action } = await mount(makePlan([kanbanTask('long', { title })]));
		const card = board.querySelector<HTMLElement>('[data-testid="kanban-card"]');
		expect(card).not.toBeNull();
		await expect.element(action('long')).toHaveAccessibleName(new RegExp(title));
		const label = [...action('long').querySelectorAll<HTMLElement>('*')].find(
			(node) => node.textContent === title
		);
		expect(label).toBeDefined();
		const style = getComputedStyle(label!);
		expect(style.webkitLineClamp).toBe('2');
		expect(label!.getBoundingClientRect().height).toBeLessThanOrEqual(
			parseFloat(style.lineHeight) * 2 + 1
		);
	});
});

describe('swimlane signs and order', () => {
	it('tabs through the band at its visual position', async () => {
		const { board, action, station } = await mount(singleOpenBoard());
		await openBand(board, 'P');
		const order = [
			station('P'),
			toggle(board, 'P'),
			action('P'),
			station('Q'),
			toggle(board, 'Q'),
			action('Q'),
			station('P1'),
			action('P1'),
			station('PX'),
			action('PX'),
			station('P2'),
			action('P2'),
			station('R')
		];
		order[0].focus();
		for (const next of order.slice(1)) {
			await userEvent.keyboard('{Tab}');
			expect(document.activeElement).toBe(next);
		}
	});

	it('shows ready lights, full descriptions and the readiness key', async () => {
		const plan = makePlan([
			kanbanTask('A', { owners: ['Ada', 'Lin'], start: '2027-01-03', end: '2027-01-04' }),
			kanbanTask('B', { dependsOn: ['A'] })
		]);
		const { board, action } = await mount(plan);
		expect(board.querySelectorAll('[data-testid="kanban-card"]')).toHaveLength(2);
		const a = board.querySelector<HTMLElement>(
			'[data-testid="kanban-card"][data-diagram-task="A"]'
		)!;
		const b = board.querySelector<HTMLElement>(
			'[data-testid="kanban-card"][data-diagram-task="B"]'
		)!;
		expect(a.querySelector('[data-testid="ready-dot"]')).not.toBeNull();
		expect(b.querySelector('[data-testid="ready-dot"]')).toBeNull();
		await expect.element(action('A')).toHaveAccessibleDescription(/Ada.*Lin/);
		await expect.element(action('A')).toHaveAccessibleDescription(/Jan.*3.*4.*2027/);
		await expect.element(action('A')).toHaveAccessibleDescription(/Ready/);
		const key = board.querySelector<HTMLElement>('ul[aria-label="Status"]');
		expect(key).not.toBeNull();
		expect(key!.nextElementSibling?.textContent).toBe(
			'Ready: all dependencies are finished. Blocked: a dependency is not finished.'
		);
	});

	it('inserts a four-column band before later rows and stages', async () => {
		motion.reduced = true;
		const { board, card } = await mount(singleOpenBoard());
		const lanes = [...board.querySelectorAll<HTMLElement>('[data-testid="kanban-swimlane"]')];
		const later = card('R').getBoundingClientRect().top;
		const nextLane = lanes[1].getBoundingClientRect().top;
		const parentTop = card('P').getBoundingClientRect().top;
		expect(card('Q').getBoundingClientRect().top).toBeCloseTo(parentTop, 0);
		await openBand(board, 'P');
		const band = document.getElementById(toggle(board, 'P').getAttribute('aria-controls')!)!;
		const parentRow = card('P').closest<HTMLElement>('[data-testid="kanban-card-row"]')!;
		expect(parentRow.tagName).toBe('UL');
		const slots = [...parentRow.querySelectorAll<HTMLElement>('[data-testid="kanban-row-cell"]')];
		expect(slots.map((slot) => slot.dataset.column)).toEqual([
			'blocked',
			'todo',
			'in_progress',
			'done'
		]);
		const listItems = page.elementLocator(parentRow).getByRole('listitem').elements();
		expect(slots.map((slot) => listItems.includes(slot))).toEqual([false, true, false, true]);
		const bandRows = [...band.querySelectorAll<HTMLElement>('[data-testid="kanban-band-row"]')];
		expect(bandRows).toHaveLength(2);
		for (const row of bandRows) {
			expect(row.tagName).toBe('UL');
			expect(row.querySelectorAll('[data-testid="kanban-row-cell"]')).toHaveLength(4);
		}
		expect(parentRow.nextElementSibling).toBe(band);
		const headings = [...board.querySelectorAll<HTMLElement>('[data-testid="kanban-heading"]')];
		const rect = band.getBoundingClientRect();
		expect(rect.left).toBeCloseTo(headings[0].getBoundingClientRect().left, 0);
		expect(rect.right).toBeCloseTo(headings[3].getBoundingClientRect().right, 0);
		const sample = document.createElement('div');
		sample.style.backgroundColor = 'var(--muted)';
		board.append(sample);
		expect(getComputedStyle(band).backgroundColor).toBe(getComputedStyle(sample).backgroundColor);
		sample.remove();
		expect(card('P2').getBoundingClientRect().top).toBeGreaterThan(
			card('P1').getBoundingClientRect().top
		);
		expect(card('R').getBoundingClientRect().top).toBeGreaterThan(later);
		expect(lanes[1].getBoundingClientRect().top).toBeGreaterThan(nextLane);
	});
});

describe('swimlane route projection', () => {
	const paint = (board: HTMLElement, id: string) => {
		const node = board.querySelector<HTMLElement>(`[data-diagram-task="${id}"]`)!;
		const icon = node.querySelector<SVGElement>(`[data-diagram-station="${id}"] svg`)!;
		return { border: getComputedStyle(node).borderLeftColor, icon: getComputedStyle(icon).color };
	};
	const edges = (board: HTMLElement) =>
		[...board.querySelectorAll<HTMLElement>('[data-testid="kanban-dependency"]')]
			.map((edge) => `${edge.dataset.from}->${edge.dataset.to}`)
			.sort();

	it('projects parent input collapsed and a child route expanded', async () => {
		motion.reduced = true;
		const { board, action } = await mount(isolatedParent(true));
		expect(edges(board)).toEqual([]);
		const p = paint(board, 'P');
		const u = paint(board, 'U');
		await keyboardFocus(action('P'));
		await expect.poll(() => paint(board, 'U')).not.toEqual(u);
		expect(paint(board, 'P')).toEqual(p);
		expect(paint(board, 'U').border).not.toBe(u.border);
		expect(paint(board, 'U').icon).not.toBe(u.icon);
		expect(edges(board)).toEqual([]);
		await keyboardFocus(toggle(board, 'P'));
		await expect.poll(() => paint(board, 'U')).toEqual(u);
		await openBand(board, 'P');
		const baseline = Object.fromEntries(['P', 'U', 'C1', 'C2'].map((id) => [id, paint(board, id)]));
		await keyboardFocus(action('C2'));
		await expect.poll(() => edges(board)).toEqual(['C1->C2']);
		for (const id of ['C1', 'C2']) expect(paint(board, id)).toEqual(baseline[id]);
		for (const id of ['P', 'U']) {
			expect(paint(board, id).border).not.toBe(baseline[id].border);
			expect(paint(board, id).icon).not.toBe(baseline[id].icon);
		}
	});

	it('keeps family curves attached and independent of parent, child and unrelated routes', async () => {
		motion.reduced = true;
		const plan = isolatedParent(true);
		plan.tasks.push(kanbanTask('X', { parentId: 'P', status: 'canceled' }));
		const { board, action, card, screen } = await mount(plan);
		const family = () => [
			...board.querySelectorAll<SVGPathElement>('[data-testid="kanban-family-line"]')
		];
		expect(family()).toHaveLength(0);
		await openBand(board, 'P');
		await expect.poll(() => family().length).toBe(3);
		const pairs = () =>
			family()
				.map((line) => `${line.dataset.parent}->${line.dataset.child}`)
				.sort();
		expect(pairs()).toEqual(['P->C1', 'P->C2', 'P->X']);
		expect(edges(board)).toEqual([]);
		const strokes = family().map((line) => getComputedStyle(line).stroke);
		for (const line of family()) {
			const child = line.dataset.child!;
			const matrix = line.getScreenCTM()!;
			const start = new DOMPoint(
				line.getPointAtLength(0).x,
				line.getPointAtLength(0).y
			).matrixTransform(matrix);
			const endPoint = line.getPointAtLength(line.getTotalLength());
			const end = new DOMPoint(endPoint.x, endPoint.y).matrixTransform(matrix);
			const parentBox = card('P').getBoundingClientRect();
			const childBox = card(child).getBoundingClientRect();
			const stationX = (id: string) => {
				const rect = card(id)
					.querySelector<HTMLElement>(`[data-diagram-station="${id}"]`)!
					.getBoundingClientRect();
				return rect.left + rect.width / 2;
			};
			expect(start.x).toBeCloseTo(stationX('P'), 0);
			expect(start.y).toBeCloseTo(parentBox.bottom, 0);
			expect(end.x).toBeCloseTo(stationX(child), 0);
			expect(end.y).toBeCloseTo(childBox.top, 0);
			expect(getComputedStyle(line).strokeWidth).toBe('1.5px');
			expect(line.getAttribute('d')).toMatch(/[Cc]/);
			const casing = line.parentElement!.querySelector<SVGPathElement>('path[data-casing]')!;
			expect(getComputedStyle(casing).strokeWidth).toBe('3.5px');
		}
		for (const id of ['P', 'C2', 'U']) {
			await keyboardFocus(action(id));
			await expect.poll(() => pairs()).toEqual(['P->C1', 'P->C2', 'P->X']);
			expect(family().map((line) => getComputedStyle(line).stroke)).toEqual(strokes);
		}
		(screen.container.querySelector('[data-testid="outside"]') as HTMLElement).focus();
		await expect.poll(() => edges(board)).toEqual([]);
	});

	it('mixes all off-route card content without changing opacity', async () => {
		motion.reduced = true;
		const { board, card, action } = await mount(isolatedParent(true));
		const sample = () => {
			const node = card('P');
			const title = node.querySelector<HTMLElement>('[data-testid="kanban-card-title"]')!;
			const toggleButton = toggle(board, 'P');
			const ready = node.querySelector<HTMLElement>('[data-testid="ready-dot"]')!;
			const metadata = [...node.children].filter((item) => item.matches('div.h-4'));
			return {
				border: getComputedStyle(node).borderLeftColor,
				icon: getComputedStyle(node.querySelector<SVGElement>('[data-diagram-station] svg')!).color,
				title: getComputedStyle(title).color,
				toggle: getComputedStyle(toggleButton).color,
				ready: getComputedStyle(ready).backgroundColor,
				metadata: metadata.map((item) => getComputedStyle(item).color),
				opacities: [node, title, toggleButton, ready, ...metadata].map(
					(item) => getComputedStyle(item).opacity
				)
			};
		};
		await openBand(board, 'P');
		const baseline = sample();
		expect(baseline.metadata).toHaveLength(2);
		const reference = document.createElement('span');
		reference.style.color = `color-mix(in oklab, ${baseline.title} 30%, ${getComputedStyle(card('P')).backgroundColor})`;
		board.append(reference);
		const expectedTitle = getComputedStyle(reference).color;
		reference.remove();
		await keyboardFocus(action('C2'));
		await expect.poll(() => sample().border).not.toBe(baseline.border);
		const dimmed = sample();
		// Compare color channels, because the browser can round the same mix differently.
		const channels = (color: string) => color.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
		expect(dimmed.title.split('(')[0]).toBe(expectedTitle.split('(')[0]);
		channels(dimmed.title).forEach((value, index) =>
			expect(value).toBeCloseTo(channels(expectedTitle)[index], 4)
		);
		for (const part of ['icon', 'title', 'toggle', 'ready'] as const)
			expect(dimmed[part]).not.toBe(baseline[part]);
		expect(dimmed.metadata.every((color, index) => color !== baseline.metadata[index])).toBe(true);
		expect(dimmed.opacities).toEqual(baseline.opacities);
		expect(getComputedStyle(action('C2')).outlineStyle).not.toBe('none');
	});

	it('limits unrelated routes and paints cycle connectors as warnings', async () => {
		motion.reduced = true;
		const { board, action, screen } = await mount(unrelatedCycle());
		expect(board.querySelectorAll('[data-testid="kanban-card"]')).toHaveLength(4);
		expect(edges(board)).toEqual([]);
		const baseline = Object.fromEntries(['A', 'B', 'X', 'Y'].map((id) => [id, paint(board, id)]));
		await keyboardFocus(action('A'));
		await expect.poll(() => edges(board)).toEqual(['A->B']);
		for (const id of ['A', 'B']) expect(paint(board, id)).toEqual(baseline[id]);
		for (const id of ['X', 'Y']) {
			expect(paint(board, id).border).not.toBe(baseline[id].border);
			expect(paint(board, id).icon).not.toBe(baseline[id].icon);
		}
		await keyboardFocus(action('X'));
		await expect.poll(() => edges(board)).toEqual(['X->Y', 'Y->X']);
		for (const line of board.querySelectorAll<SVGElement>('[data-testid="kanban-dependency"]')) {
			expect(line.getAttribute('data-cycle')).toBe('true');
			expect(getComputedStyle(line).strokeDasharray).toBe('1px, 4px');
			expect(getComputedStyle(line).strokeLinecap).toBe('round');
		}
		(screen.container.querySelector('[data-testid="outside"]') as HTMLElement).focus();
		await expect.poll(() => edges(board)).toEqual([]);
	});
});

describe('swimlane motion', () => {
	const finishAnimations = () => {
		for (const animation of document.getAnimations()) {
			if (
				animation.playState !== 'finished' &&
				animation.effect?.getComputedTiming().endTime !== Infinity
			)
				animation.finish();
		}
	};
	const animationsFor = (element: Element) =>
		document.getAnimations().filter((animation) => {
			const target = (animation.effect as KeyframeEffect | null)?.target;
			return target instanceof Element && (target === element || element.contains(target));
		});
	it('moves later rows immediately when reduced motion is enabled', async () => {
		motion.reduced = true;
		const { board, card } = await mount(singleOpenBoard());
		finishAnimations();
		const lane = board.querySelectorAll<HTMLElement>('[data-testid="kanban-swimlane"]')[1]!;
		const position = () => [
			card('R').getBoundingClientRect().top,
			lane.getBoundingClientRect().top
		];
		const before = position();
		flushSync(() => toggle(board, 'P').click());
		const opened = position();
		for (const axis of [0, 1]) expect(opened[axis]!).toBeGreaterThan(before[axis]!);
		await new Promise(requestAnimationFrame);
		expect(position()).toEqual(opened);
		expect(animationsFor(board)).toHaveLength(0);
		flushSync(() => toggle(board, 'Q').click());
		const replaced = position();
		for (const axis of [0, 1]) expect(replaced[axis]!).toBeLessThan(opened[axis]!);
		await new Promise(requestAnimationFrame);
		expect(position()).toEqual(replaced);
		flushSync(() => toggle(board, 'Q').click());
		for (const axis of [0, 1]) expect(position()[axis]!).toBeCloseTo(before[axis]!, 0);
	});
	it('requests the shared geometry duration for band changes', async () => {
		const { board } = await mount(singleOpenBoard());
		motion.durations.length = 0;
		await openBand(board, 'P');
		await openBand(board, 'Q');
		await openBand(board, 'Q');
		expect(motion.durations).toContain(GEOMETRY_MOTION_MS);
	});
});

describe('local band lifecycle', () => {
	it('replaces a band in the same row, a later row and a later stage', async () => {
		motion.reduced = true;
		const { board } = await mount(singleOpenBoard());
		for (const id of ['P', 'Q', 'R', 'S']) {
			await openBand(board, id);
			expect(
				[...board.querySelectorAll('[role="group"][aria-label^="Subtasks of "]')].map((node) =>
					node.getAttribute('aria-label')
				)
			).toEqual([`Subtasks of ${id}`]);
			expect(document.activeElement).toBe(toggle(board, id));
		}
	});
	it('clears on away-and-back activation', async () => {
		const { board, workspace } = await mount(singleOpenBoard());
		const id = workspace.plan.id;
		await openBand(board, 'P');
		flushSync(() => workspace.createPlan());
		flushSync(() => workspace.switchTo(id));
		expect(toggle(board, 'P').getAttribute('aria-expanded')).toBe('false');
	});
	it('keeps the band attached when its parent moves to another column', async () => {
		motion.reduced = true;
		const { board, card, workspace } = await mount(singleOpenBoard());
		await openBand(board, 'P');
		flushSync(() => updateTask(workspace, 'P1', { status: 'in_progress' }));
		expect(card('P').closest<HTMLElement>('[data-column]')?.dataset.column).toBe('in_progress');
		expect(toggle(board, 'P').getAttribute('aria-expanded')).toBe('true');
		await expect
			.element(board.querySelector<HTMLElement>('[role="group"][aria-label="Subtasks of P"]')!)
			.toBeVisible();
	});
	it.each(['delete parent', 'remove children', 'ineligible parent'])(
		'clears after %s and does not reopen on undo',
		async (change) => {
			motion.reduced = true;
			const { board, workspace } = await mount(singleOpenBoard());
			await openBand(board, 'P');
			if (change === 'delete parent') flushSync(() => removeTasks(workspace, ['P']));
			else if (change === 'remove children')
				flushSync(() => removeTasks(workspace, ['P1', 'P2', 'PX']));
			else
				flushSync(() => {
					updateTask(workspace, 'P1', { status: 'canceled' });
					updateTask(workspace, 'P2', { status: 'canceled' });
				});
			expect(board.querySelector('[role="group"][aria-label="Subtasks of P"]')).toBeNull();
			flushSync(() => workspace.undo());
			expect(board.querySelector('[role="group"][aria-label="Subtasks of P"]')).toBeNull();
		}
	);
	it('returns focus to the subtask after closing its details dialog', async () => {
		const { board, action } = await mount(isolatedParent(), true);
		await openBand(board, 'P');
		await userEvent.click(action('C1'));
		await expect.element(page.getByTestId('task-dialog')).toBeVisible();
		await userEvent.keyboard('{Escape}');
		await expect.poll(() => document.activeElement).toBe(action('C1'));
	});
	it('returns focus to the parent when a focused band closes', async () => {
		const { board, action } = await mount(isolatedParent());
		await openBand(board, 'P');
		action('C1').focus();
		toggle(board, 'P').click();
		await expect.poll(() => document.activeElement).toBe(action('P'));
	});
});

describe('Kanban read-only actions', () => {
	it.each(['click', 'Enter', 'Space'])(
		'opens details once through EditingState for %s',
		async (activation) => {
			const { action, editing, openDetails, workspace } = await mount(makePlan([kanbanTask('A')]));
			const main = action('A');
			if (activation === 'click') await userEvent.click(main);
			else {
				main.focus();
				await userEvent.keyboard(activation === 'Enter' ? '{Enter}' : ' ');
			}
			expect(openDetails).toHaveBeenCalledTimes(1);
			expect(openDetails.mock.calls[0][0]).toBe('A');
			expect(editing.detailsReturnFocus).toBe(main);
			expect(editing.detailsTaskId).toBe('A');
			expect(workspace.history.canUndo).toBe(false);
		}
	);

	it('station keyboard activation lights a route without opening details or navigating the list', async () => {
		const { station, editing, openDetails, workspace } = await mount(
			makePlan([kanbanTask('A'), kanbanTask('B')])
		);
		station('A').focus();
		await userEvent.keyboard('{ArrowDown}{Enter} ');
		expect(document.activeElement).toBe(station('A'));
		expect(editing.routeId).toBe('A');
		expect(openDetails).not.toHaveBeenCalled();
		expect(workspace.history.canUndo).toBe(false);
	});

	it('keeps station touch toggles separate from the main action touch opener', async () => {
		const { action, station, editing, openDetails } = await mount(makePlan([kanbanTask('A')]));
		touch(station('A'));
		expect(editing.routeId).toBe('A');
		expect(openDetails).not.toHaveBeenCalled();
		touch(station('A'));
		expect(editing.routeId).toBeNull();
		touch(action('A'));
		expect(openDetails).toHaveBeenCalledTimes(1);
		expect(editing.detailsTaskId).toBe('A');
		editing.detailsTaskId = null;
		flushSync();
		expect(editing.routeId).toBeNull();
	});
});

describe('Kanban main action keyboard navigation', () => {
	it('moves within columns and skips empty slots without wrapping', async () => {
		const { action, workspace } = await mount(
			makePlan([
				kanbanTask('T1'),
				kanbanTask('T2'),
				kanbanTask('T3'),
				kanbanTask('D1', { status: 'done' }),
				kanbanTask('D2', { status: 'done' })
			])
		);
		action('T1').focus();
		for (const [key, id] of [
			['ArrowUp', 'T1'],
			['ArrowLeft', 'T1'],
			['ArrowDown', 'T2'],
			['End', 'T3'],
			['ArrowDown', 'T3'],
			['ArrowRight', 'T3'],
			['ArrowRight', 'T3'],
			['Home', 'T1'],
			['ArrowUp', 'T1'],
			['ArrowRight', 'D1'],
			['End', 'D2'],
			['Home', 'D1']
		]) {
			await userEvent.keyboard(`{${key}}`);
			expect(document.activeElement).toBe(action(id));
		}
		expect(workspace.history.canUndo).toBe(false);
	});

	it('retains task focus when an external status command moves the card', async () => {
		const { action, workspace, card } = await mount(makePlan([kanbanTask('A'), kanbanTask('B')]));
		action('A').focus();
		updateTask(workspace, 'A', { status: 'done' });
		flushSync();
		await expect
			.poll(() => card('A').closest<HTMLElement>('[data-column]')?.dataset.column)
			.toBe('done');
		expect(document.activeElement).toBe(action('A'));
	});

	it('moves focus to the selected diagram choice on removal', async () => {
		const { action, workspace, screen } = await mount(
			makePlan([kanbanTask('A'), kanbanTask('B'), kanbanTask('C')])
		);
		action('B').focus();
		removeTasks(workspace, ['B']);
		flushSync();
		await expect
			.poll(() => document.activeElement)
			.toBe(screen.container.querySelector('[data-testid="diagram-view-kanban"]'));
	});

	it('keeps actions and station targets in normal Tab order', async () => {
		const { card, action, station } = await mount(makePlan([kanbanTask('A'), kanbanTask('B')]));
		for (const id of ['A', 'B']) {
			expect(action(id).tabIndex).toBe(0);
			expect(station(id).tabIndex).toBe(0);
		}
		const controls = [...card('A').querySelectorAll<HTMLButtonElement>('button')];
		controls[0].focus();
		await userEvent.keyboard('{Tab}');
		expect(document.activeElement).toBe(controls[1]);
		await userEvent.keyboard('{Tab}');
		expect(card('B').contains(document.activeElement)).toBe(true);
	});
});
