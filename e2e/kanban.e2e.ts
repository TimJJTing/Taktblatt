import { expect, test, type Locator, type Page } from '@playwright/test';
import { SCHEMA_VERSION, type Plan } from '#lib/domain/schema.ts';
import { STAGE_COLORS } from '#lib/domain/palette.ts';
import { makePlan } from '#lib/domain/test-helpers.ts';
import {
	done300,
	garden,
	isolatedParent,
	kanbanTask,
	singleOpenBoard,
	unrelatedCycle
} from '#lib/scene/kanban-fixtures.test-helper.ts';
import {
	chooseView,
	diagramStage,
	expectKanbanFocusContained,
	expectView,
	holdViewChange,
	focusPreviousControl,
	ganttRow,
	importJson,
	openApp,
	openPreview,
	row,
	resizePlanPane,
	setTaskStatus,
	storedViewer,
	startTimelineIslandMonitor,
	timelineHandle,
	waitForAnimations,
	waitForFrames,
	waitForOfflineReady,
	workspaceContent,
	workspaceTabs,
	workspaceTabSize,
	visibleKanbanSummaries
} from './helpers.ts';

const board = (page: Page) => page.getByTestId('kanban');
const vertical = (page: Page) => board(page).getByTestId('kanban-scroll');
const strip = (page: Page) => board(page).getByTestId('kanban-strip');
const column = (page: Page, id: string) =>
	board(page).locator(`[data-testid="kanban-row-cell"][data-column="${id}"]`);
const action = (page: Page, id: string) => board(page).locator(`[data-diagram-label="${id}"]`);
const card = (page: Page, id: string) => board(page).locator(`[data-diagram-task="${id}"]`);
const station = (page: Page, id: string) =>
	card(page, id).getByRole('button', { name: /^Show dependency route for / });

async function load(page: Page, plan: Plan) {
	plan.heading = 'Kanban regression';
	await openApp(page);
	await importJson(page, { schemaVersion: SCHEMA_VERSION, kind: 'plan', plan });
	await expect(page.getByTestId('plan-heading')).toContainText('Kanban regression');
	await chooseView(page, 'kanban');
}

async function expectCounts(page: Page, counts: number[]) {
	const columns = board(page).getByTestId('kanban-heading');
	await expect(columns).toHaveCount(4);
	for (const [i, id] of ['blocked', 'todo', 'in_progress', 'done'].entries()) {
		await expect(columns.nth(i)).toHaveAttribute('data-column', id);
		await expect(columns.nth(i).getByTestId('kanban-count')).toHaveText(String(counts[i]));
	}
}

async function expectNoPaperLines(fragments: Locator) {
	await expect
		.poll(() =>
			fragments
				.getByTestId('sheet-kanban-item')
				.locator('svg')
				.evaluateAll(
					(images) =>
						images.filter((image) => !image.closest('[data-testid="sheet-kanban-card"]')).length
				)
		)
		.toBe(0);
}

async function keyboardFocus(page: Page, target: ReturnType<typeof action>) {
	await focusPreviousControl(target);
	await page.keyboard.press('Tab');
	await expect(target).toBeFocused();
}

async function routePaint(page: Page, id: string) {
	return card(page, id).evaluate((node, taskId) => {
		const icon = node.querySelector<SVGElement>(`[data-diagram-station="${taskId}"] svg`)!;
		return { border: getComputedStyle(node).borderLeftColor, icon: getComputedStyle(icon).color };
	}, id);
}

async function routeEdges(page: Page) {
	return board(page)
		.getByTestId('kanban-dependency')
		.evaluateAll((lines) =>
			lines
				.map((line) => `${line.getAttribute('data-from')}->${line.getAttribute('data-to')}`)
				.sort()
		);
}

test('selects Kanban in the existing Timeline and keeps Gantt available', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await load(page, garden());
	await expectView(page, 'kanban');
	await expectCounts(page, [2, 3, 1, 1]);
	await expect(board(page).getByTestId('kanban-card')).toHaveCount(7);
	await expect(page.getByTestId('diagram-view-gantt')).toBeVisible();
	await chooseView(page, 'gantt');
	await expect(page.getByTestId('gantt')).toBeVisible();
	await chooseView(page, 'kanban');
	await expectCounts(page, [2, 3, 1, 1]);
});

test('retains done-300 with an unbroken title, sticky headings and keyboard endpoints', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await load(page, done300(true));
	await expectCounts(page, [0, 0, 0, 300]);
	await expect(board(page).locator('[data-diagram-task]')).toHaveCount(300);
	await expect(board(page).getByTestId('kanban-empty')).toHaveCount(0);
	await waitForAnimations(board(page));
	await expect
		.poll(() =>
			board(page).evaluate((root) => {
				const done = root.querySelector<HTMLElement>(
					'[data-testid="kanban-row-cell"][data-column="done"]'
				)!;
				const long = root.querySelector<HTMLElement>('[data-diagram-task="D150"]')!;
				const title = [...long.querySelectorAll<HTMLElement>('*')].find(
					(node) =>
						node.textContent === 'W'.repeat(512) &&
						![...node.children].some((child) => child.textContent === node.textContent)
				);
				if (!title) return false;
				const style = getComputedStyle(title);
				const cellStyle = getComputedStyle(done);
				const contentWidth =
					done.clientWidth - parseFloat(cellStyle.paddingLeft) - parseFloat(cellStyle.paddingRight);
				return (
					long.getBoundingClientRect().width <= contentWidth + 1 &&
					Math.abs(long.getBoundingClientRect().height - 126) <= 1 &&
					title.getBoundingClientRect().height <= 2 * parseFloat(style.lineHeight) + 1 &&
					long.scrollWidth <= long.clientWidth + 1 &&
					done.scrollWidth <= done.clientWidth + 1
				);
			})
		)
		.toBe(true);
	await expect(action(page, 'D150')).toHaveAccessibleName(
		new RegExp(`^Open task details for ${'W'.repeat(512)}`)
	);
	await action(page, 'D150').hover();
	// While a locator assertion retries on this 300-card board, headless Chromium renders few
	// frames, so the tooltip can take longer than the assertion timeout to mount. Client polling
	// leaves the frames free.
	await expect.poll(() => page.getByRole('tooltip').allTextContents()).toEqual(['W'.repeat(512)]);

	await vertical(page).hover();
	await page.mouse.wheel(0, 100000);
	await expect
		.poll(() => vertical(page).evaluate((element) => element.scrollTop))
		.toBeGreaterThan(0);
	await expect
		.poll(() =>
			vertical(page).evaluate((element) => {
				const viewport = element.getBoundingClientRect();
				const headings = [...element.querySelectorAll('[data-testid="kanban-heading"]')];
				return (
					headings.length === 4 &&
					headings.every((heading) => {
						const rect = heading.getBoundingClientRect();
						return rect.top >= viewport.top - 1 && rect.bottom <= viewport.bottom;
					})
				);
			})
		)
		.toBe(true);
	await expect(action(page, 'D300')).toBeInViewport();
	await keyboardFocus(page, action(page, 'D300'));
	await page.keyboard.press('Home');
	await expect(action(page, 'D001')).toBeFocused();
	await expect(action(page, 'D001')).toBeInViewport();
	await page.keyboard.press('End');
	await expect(action(page, 'D300')).toBeFocused();
	await expect(action(page, 'D300')).toBeInViewport();
});

for (const coarse of [false, true]) {
	test.describe(`${coarse ? 'Coarse' : 'Fine'} pointer card slots`, () => {
		test.use({ hasTouch: coarse });
		for (const rootSize of [16, 32]) {
			test(`contain titles and metadata at ${(rootSize / 16) * 100}% text size`, async ({
				page
			}) => {
				await page.setViewportSize({ width: 390, height: 844 });
				const full = {
					owners: ['Alexandria Montgomery', 'Benjamin Fitzgerald'],
					start: '2027-01-03',
					end: '2027-02-14'
				};
				const tasks = [
					kanbanTask('short', { title: 'Short', ...full }),
					kanbanTask('long', {
						title: 'A title with enough words to occupy more than two lines in a narrow column'
					}),
					kanbanTask('unbroken', { title: 'W'.repeat(512), ...full }),
					kanbanTask('empty', { title: '' }),
					kanbanTask('cjk', { title: '這是一個很長的工作項目標題需要在窄欄位中換行並保持完整' })
				];
				await load(page, makePlan(tasks));
				await page.addStyleTag({ content: `html { font-size: ${rootSize}px !important; }` });
				await page.emulateMedia({ reducedMotion: 'reduce' });
				// Use the default Timeline height. At 200% text size the minimum Timeline height leaves no
				// visible body; a separate Timeline fix handles that case.
				await expect(board(page).getByTestId('kanban-card')).toHaveCount(tasks.length);
				await expect
					.poll(() => card(page, 'short').evaluate((node) => node.getBoundingClientRect().height))
					.toBeCloseTo((coarse ? 9 : 7.75) * rootSize + 2, 0);
				// Wait until the column tracks also use the new root size.
				await expect
					.poll(() =>
						card(page, 'short').evaluate(
							(node) =>
								node
									.closest<HTMLElement>('[data-testid="kanban-row-cell"]')!
									.getBoundingClientRect().width
						)
					)
					.toBeCloseTo(7.5 * rootSize, 0);
				for (const task of tasks) {
					const metrics = await card(page, task.id).evaluate((node, titleText) => {
						const bounds = node.getBoundingClientRect();
						const cell = node.closest<HTMLElement>('[data-testid="kanban-row-cell"]')!;
						const column = cell.getBoundingClientRect();
						const title = [...node.querySelectorAll<HTMLElement>('[data-diagram-label] *')].find(
							(item) => item.textContent === titleText
						);
						return {
							height: bounds.height,
							columnWidth: column.width,
							contained:
								bounds.left >= column.left - 1 &&
								bounds.right <= column.right + 1 &&
								node.scrollWidth <= node.clientWidth + 1 &&
								cell.scrollWidth <= cell.clientWidth + 1,
							titleFits:
								!titleText ||
								(!!title &&
									title.getBoundingClientRect().height <=
										2 * parseFloat(getComputedStyle(title).lineHeight) + 1)
						};
					}, task.title);
					expect(metrics.height).toBeCloseTo((coarse ? 9 : 7.75) * rootSize + 2, 0);
					expect(metrics.columnWidth).toBeCloseTo(7.5 * rootSize, 0);
					expect(metrics.contained).toBe(true);
					expect(metrics.titleFits).toBe(true);
					if (task.title)
						await expect(action(page, task.id)).toHaveAccessibleName(new RegExp(task.title));
				}
				await expect(action(page, 'empty')).toHaveAccessibleName(/Untitled/);
				await expect(action(page, 'short')).toHaveAccessibleDescription(
					/Alexandria Montgomery.*Benjamin Fitzgerald.*Jan 3.*Feb 14/
				);
				await expect(action(page, 'empty')).toHaveAccessibleDescription(/No owners.*No dates/);
				await keyboardFocus(page, action(page, 'cjk'));
				await expect(action(page, 'cjk')).toBeInViewport();
				await expect
					.poll(() => vertical(page).evaluate((node) => node.scrollTop))
					.toBeGreaterThan(0);
				// The focused control clears the sticky column headings and the sticky stage column.
				await expect
					.poll(() =>
						board(page).evaluate((root) => {
							const control = root
								.querySelector('[data-diagram-label="cjk"]')!
								.getBoundingClientRect();
							const heading = root
								.querySelector('[data-testid="kanban-heading"]')!
								.getBoundingClientRect();
							const stage = root
								.querySelector('[data-testid="kanban-stage-heading"]')
								?.getBoundingClientRect();
							return (
								control.top >= heading.bottom - 1 && (!stage || control.left >= stage.right - 1)
							);
						})
					)
					.toBe(true);
			});
		}
	});
}

test('keeps a horizontal board strip inside a narrow page', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await load(page, done300(true));
	await page.getByTestId('timeline-keep-open').click();
	await waitForAnimations(page.locator('#timeline'));
	await expect
		.poll(() =>
			page.evaluate(
				() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
			)
		)
		.toBe(true);
	await expect
		.poll(() => strip(page).evaluate((element) => element.scrollWidth > element.clientWidth))
		.toBe(true);
	await strip(page).hover();
	await page.mouse.wheel(100, 0);
	await expect.poll(() => strip(page).evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
	const thumb = board(page).locator('[data-overlay-thumb="x"]');
	const thumbAtBottom = () =>
		board(page).evaluate((element) => {
			const thumb = element.querySelector<HTMLElement>('[data-overlay-thumb="x"]')!;
			const bounds = element.getBoundingClientRect();
			const bar = thumb.getBoundingClientRect();
			return bar.bottom <= bounds.bottom && bar.bottom >= bounds.bottom - 12;
		});
	await expect.poll(thumbAtBottom).toBe(true);
	const beforeDrag = await strip(page).evaluate((element) => element.scrollLeft);
	const bounds = (await thumb.boundingBox())!;
	await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
	await page.mouse.down();
	await page.mouse.move(bounds.x + bounds.width / 2 + 50, bounds.y + bounds.height / 2);
	await page.mouse.up();
	await expect
		.poll(() => strip(page).evaluate((element) => element.scrollLeft))
		.toBeGreaterThan(beforeDrag);
	await vertical(page).evaluate((element) => (element.scrollTop = 1000));
	await expect.poll(thumbAtBottom).toBe(true);
	await keyboardFocus(page, action(page, 'D001'));
	await expect(action(page, 'D001')).toBeInViewport();
	await page.keyboard.press('End');
	await expect(action(page, 'D300')).toBeFocused();
	await expect(action(page, 'D300')).toBeInViewport();
	await expect
		.poll(() =>
			page.evaluate(
				() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
			)
		)
		.toBe(true);
});

test('fits four aligned columns at 640px and scrolls one sticky strip at 480px', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await load(page, garden());
	await resizePlanPane(page, 640);
	await expect(board(page).getByTestId('kanban-swimlane')).toHaveCount(3);
	await expect
		.poll(() => strip(page).evaluate((element) => element.scrollWidth <= element.clientWidth + 1))
		.toBe(true);
	await expect
		.poll(() =>
			strip(page).evaluate((element) => {
				const bounds = element.getBoundingClientRect();
				const headings = [
					...element.querySelectorAll<HTMLElement>('[data-testid="kanban-heading"]')
				];
				return (
					headings.length === 4 &&
					headings.every((heading) => {
						const rect = heading.getBoundingClientRect();
						return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
					})
				);
			})
		)
		.toBe(true);
	await page.setViewportSize({ width: 480, height: 844 });
	await expect(workspaceContent(page)).toHaveAttribute('data-layout', 'tabs');
	await expect
		.poll(() => strip(page).evaluate((element) => element.scrollWidth > element.clientWidth))
		.toBe(true);
	await expect
		.poll(() =>
			board(page)
				.getByTestId('kanban-heading')
				.evaluateAll((headings) => {
					const top = headings[0]?.getBoundingClientRect().top;
					return (
						headings.length === 4 &&
						headings.every((heading) => Math.abs(heading.getBoundingClientRect().top - top) <= 1)
					);
				})
		)
		.toBe(true);
	await strip(page).evaluate((element) => (element.scrollLeft = element.scrollWidth));
	await expect.poll(() => strip(page).evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
	await expect
		.poll(() =>
			board(page).evaluate((root) => {
				const strip = root.querySelector<HTMLElement>('[data-testid="kanban-strip"]')!;
				const heading = root.querySelector<HTMLElement>('[data-testid="kanban-stage-heading"]')!;
				return (
					Math.abs(heading.getBoundingClientRect().left - strip.getBoundingClientRect().left) <= 1
				);
			})
		)
		.toBe(true);
	await expect
		.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
		.toBe(true);
});

test('keeps counts and moves later swimlanes when a band opens', async ({ page }) => {
	const plan = garden();
	const parent = plan.tasks.find((task) => task.title === 'Soil preparation')!;
	await load(page, plan);
	const lanes = board(page).getByTestId('kanban-swimlane');
	const top = (await lanes.nth(1).boundingBox())!.y;
	const toggle = card(page, parent.id).getByRole('button', {
		name: 'Show subtasks of Soil preparation (2)'
	});
	await toggle.hover();
	await expect(page.getByRole('tooltip')).toHaveText('Show subtasks of Soil preparation (2)');
	await toggle.click();
	await expect(
		board(page).getByRole('group', { name: 'Subtasks of Soil preparation' })
	).toBeVisible();
	await waitForAnimations(board(page));
	expect((await lanes.nth(1).boundingBox())!.y).toBeGreaterThan(top);
	await expectCounts(page, [2, 3, 1, 1]);
	await card(page, parent.id)
		.getByRole('button', { name: 'Hide subtasks of Soil preparation' })
		.hover();
	await expect(page.getByRole('tooltip')).toHaveText('Hide subtasks of Soil preparation');
});

test('keeps Kanban expansion local and starts closed after reload', async ({ page }) => {
	const plan = garden();
	const parent = plan.tasks.find((task) => task.title === 'Neighbourhood stall')!;
	await load(page, plan);
	const beforeViewer = await storedViewer(page);
	const toggle = card(page, parent.id).getByRole('button', { name: /^Show subtasks of / });
	await toggle.click();
	await expect.poll(() => storedViewer(page)).toEqual(beforeViewer);
	await expect(row(page, 'Neighbourhood stall').getByTestId('task-toggle')).toHaveAttribute(
		'aria-expanded',
		'false'
	);
	await page.reload();
	await expectView(page, 'kanban');
	await expect(
		card(page, parent.id).getByRole('button', { name: /^Show subtasks of / })
	).toHaveAttribute('aria-expanded', 'false');
});

test('falls back to the parent when a Gantt child is hidden in Kanban', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 480, height: 800 });
	const plan = garden();
	const child = plan.tasks.find((task) => task.title === 'Book a table')!;
	const parent = plan.tasks.find((task) => task.title === 'Neighbourhood stall')!;
	await load(page, plan);
	await chooseView(page, 'gantt');
	await ganttRow(page, 'Neighbourhood stall').getByTestId('gantt-toggle').click();
	const target = page.locator(`[data-diagram-view="gantt"] [data-diagram-task="${child.id}"]`);
	await target.focus();
	await expect(target).toBeFocused();
	await page
		.getByTestId('diagram-view-kanban')
		.evaluate((choice) => (choice as HTMLElement).click());
	await expectView(page, 'kanban');
	await expect(action(page, parent.id)).toBeFocused();
	await expectKanbanFocusContained(action(page, parent.id));
	await expect(card(page, child.id)).toHaveCount(0);
});

test('keeps a focused band child when switching to an expanded Gantt', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const plan = garden();
	const child = plan.tasks.find((task) => task.title === 'Book a table')!;
	const parent = plan.tasks.find((task) => task.title === 'Neighbourhood stall')!;
	await load(page, plan);
	await chooseView(page, 'gantt');
	await ganttRow(page, parent.title).getByTestId('gantt-toggle').click();
	await chooseView(page, 'kanban');
	await card(page, parent.id).getByTestId('kanban-subtasks-toggle').click();
	await expect(card(page, child.id)).toHaveAttribute('data-diagram-parent', parent.id);
	await action(page, child.id).focus();
	await expect(action(page, child.id)).toBeFocused();
	await page
		.getByTestId('diagram-view-gantt')
		.evaluate((choice) => (choice as HTMLElement).click());
	await expectView(page, 'gantt');
	await expect
		.poll(() =>
			page.evaluate(() =>
				document.activeElement?.closest('[data-route-target]')?.getAttribute('data-route-target')
			)
		)
		.toBe(child.id);
});

test('animates later rows and swimlanes through band changes and retargets without a jump', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await load(page, singleOpenBoard());
	await waitForAnimations(board(page));
	const result = await board(page).evaluate(async (root) => {
		const button = (id: string) =>
			root.querySelector<HTMLButtonElement>(
				`[data-diagram-task="${id}"] [data-testid="kanban-subtasks-toggle"]`
			)!;
		const row = root
			.querySelector<HTMLElement>('[data-diagram-task="R"]')!
			.closest<HTMLElement>('[data-testid="kanban-card-row"]')!;
		const lane = root.querySelectorAll<HTMLElement>('[data-testid="kanban-swimlane"]')[1]!;
		const position = () => [row.getBoundingClientRect().top, lane.getBoundingClientRect().top];
		const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
		const originalAnimate = Element.prototype.animate;
		let captured: Animation[] = [];
		let heightCreated: (() => void) | undefined;
		// Pause each move at creation so frame speed cannot finish it before sampling.
		Element.prototype.animate = function (keyframes, options) {
			const animation = originalAnimate.call(this, keyframes, options);
			const end = animation.effect!.getComputedTiming().endTime;
			if (root.contains(this) && typeof end === 'number' && end > 0 && Number.isFinite(end)) {
				animation.pause();
				animation.currentTime = 0;
				captured.push(animation);
				if (
					this.matches('[data-testid="kanban-band"]') &&
					(animation.effect as KeyframeEffect).getKeyframes().some((frame) => 'height' in frame)
				)
					heightCreated?.();
			}
			return animation;
		};
		const begin = async (id: string) => {
			captured = [];
			const ready = new Promise<void>((resolve) => (heightCreated = resolve));
			button(id).click();
			await ready;
			await frame();
			await frame();
			return captured;
		};
		const step = async (animations: Animation[], fraction: number) => {
			for (const animation of animations) {
				if (animation.playState === 'idle') continue;
				const end = animation.effect!.getComputedTiming().endTime;
				if (typeof end === 'number' && Number.isFinite(end)) animation.currentTime = end * fraction;
			}
			await frame();
			await frame();
			return position();
		};
		const samplePhase = async (animations: Animation[]) => {
			const values = [];
			for (const fraction of [0, 0.25, 0.5, 0.75, 1]) values.push(await step(animations, fraction));
			for (const animation of animations) if (animation.playState !== 'idle') animation.finish();
			await frame();
			await frame();
			values.push(position());
			return values;
		};
		try {
			const opening = await samplePhase(await begin('P'));
			const replacement = await samplePhase(await begin('Q'));
			const closing = await samplePhase(await begin('Q'));
			const start = position();
			const reopening = await begin('P');
			const before = await step(reopening, 0.5);
			const interrupted = await begin('Q');
			const after = position();
			const retargeted = await samplePhase(interrupted);
			return { opening, replacement, closing, start, before, after, retargeted };
		} finally {
			Element.prototype.animate = originalAnimate;
			for (const animation of captured) if (animation.playState !== 'idle') animation.finish();
		}
	});
	for (const samples of [result.opening, result.replacement, result.closing, result.retargeted]) {
		for (const axis of [0, 1]) {
			const start = samples[0]![axis]!;
			const end = samples.at(-1)![axis]!;
			expect(Math.abs(end - start)).toBeGreaterThan(1);
			expect(
				samples.some(
					(point) =>
						point[axis]! > Math.min(start, end) + 0.1 && point[axis]! < Math.max(start, end) - 0.1
				)
			).toBe(true);
		}
	}
	expect(result.before[0]!).toBeGreaterThan(result.start[0]! + 1);
	expect(result.before[0]!).toBeLessThan(result.opening.at(-1)![0]! - 1);
	for (const axis of [0, 1])
		expect(Math.abs(result.after[axis]! - result.before[axis]!)).toBeLessThan(1);
});

test('aligns the stage stems and every status track across the garden', async ({ page }) => {
	await load(page, garden());
	const lanes = board(page).getByTestId('kanban-swimlane');
	await expect(lanes).toHaveCount(3);
	await expect
		.poll(() =>
			board(page).evaluate((root) => {
				const headings = [...root.querySelectorAll<HTMLElement>('[data-testid="kanban-heading"]')];
				if (headings.length !== 4) return false;
				return [...root.querySelectorAll<HTMLElement>('[data-testid="kanban-swimlane"]')].every(
					(lane) => {
						const stem = lane.querySelector<HTMLElement>('[data-testid="kanban-stem"]');
						const badge = lane.querySelector<HTMLElement>(
							'[data-testid="kanban-stage-heading"] .stage-badge'
						);
						const title = lane.querySelector<HTMLElement>('[data-testid="kanban-stage-title"]');
						const cells = [
							...lane.querySelectorAll<HTMLElement>('[data-testid="kanban-row-cell"]')
						].slice(0, 4);
						if (!stem || !badge || !title || cells.length !== 4) return false;
						const stemBox = stem.getBoundingClientRect();
						const titleBox = title.getBoundingClientRect();
						return (
							Math.abs(stemBox.left - badge.getBoundingClientRect().left) <= 0.5 &&
							Math.abs(stemBox.width - 4) <= 0.5 &&
							titleBox.left >= stemBox.right &&
							titleBox.right <= cells[0].getBoundingClientRect().left + 1 &&
							cells.every((cell, i) => {
								const box = cell.getBoundingClientRect();
								const heading = headings[i].getBoundingClientRect();
								return (
									Math.abs(box.left - heading.left) <= 1 && Math.abs(box.width - heading.width) <= 1
								);
							})
						);
					}
				);
			})
		)
		.toBe(true);
});

test('keeps stems, card borders and the status key legible in dark and forced colors', async ({
	page
}) => {
	await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
	const plan = garden();
	await load(page, plan);
	const lanes = board(page).getByTestId('kanban-swimlane');
	await expect(lanes).toHaveCount(3);
	await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
	for (const [i, stage] of plan.stages.entries()) {
		const stem = lanes.nth(i).getByTestId('kanban-stem');
		await expect(stem).toHaveCSS(
			'background-color',
			`rgb(${STAGE_COLORS[stage.color].dark
				.match(/\w\w/g)!
				.slice(0)
				.map((part) => parseInt(part, 16))
				.join(', ')})`
		);
	}
	const dark = await board(page).evaluate((root) => {
		const ground = 'rgb(255, 255, 255)';
		const stems = [...root.querySelectorAll<HTMLElement>('[data-testid="kanban-stem"]')];
		const cards = [...root.querySelectorAll<HTMLElement>('[data-testid="kanban-card"]')];
		const key = root.querySelector<HTMLElement>('ul[aria-label="Status"]');
		return (
			stems.length > 0 &&
			cards.length > 0 &&
			!!key &&
			stems.every((node) => getComputedStyle(node).backgroundColor !== ground) &&
			cards.every((node) => getComputedStyle(node).borderLeftColor !== ground) &&
			[...key.querySelectorAll('li')].every((node) => getComputedStyle(node).color !== ground)
		);
	});
	expect(dark).toBe(true);
	await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
	await expect
		.poll(() =>
			board(page).evaluate((root) => {
				const probe = document.createElement('span');
				root.append(probe);
				const system = (color: string) => {
					probe.style.color = color;
					return getComputedStyle(probe).color;
				};
				const canvas = system('Canvas');
				const ink = ['CanvasText', 'ButtonText', 'LinkText', 'Highlight', 'HighlightText'].map(
					system
				);
				const stems = [...root.querySelectorAll<HTMLElement>('[data-testid="kanban-stem"]')];
				const cards = [...root.querySelectorAll<HTMLElement>('[data-testid="kanban-card"]')];
				const icons = [...root.querySelectorAll<SVGElement>('[data-diagram-station] svg')];
				const entries = [...root.querySelectorAll<HTMLElement>('ul[aria-label="Status"] li')];
				const visible = (element: Element) =>
					getComputedStyle(element).visibility === 'visible' &&
					Number(getComputedStyle(element).opacity) > 0;
				const result =
					stems.length > 0 &&
					cards.length > 0 &&
					icons.length > 0 &&
					entries.length === 4 &&
					stems.every(
						(node) =>
							visible(node) &&
							ink.includes(getComputedStyle(node).backgroundColor) &&
							getComputedStyle(node).backgroundColor !== canvas
					) &&
					cards.every(
						(node) =>
							visible(node) &&
							parseFloat(getComputedStyle(node).borderLeftWidth) > 0 &&
							ink.includes(getComputedStyle(node).borderLeftColor)
					) &&
					icons.every((node) => visible(node) && ink.includes(getComputedStyle(node).color)) &&
					entries.every(
						(node) =>
							visible(node) &&
							ink.includes(getComputedStyle(node).color) &&
							getComputedStyle(node).color !== canvas
					);
				probe.remove();
				return result;
			})
		)
		.toBe(true);
});

async function kanbanPreview(page: Page) {
	const preview = await openPreview(page);
	const kanban = preview.getByTestId('print-diagram-kanban');
	const gantt = preview.getByTestId('print-diagram-gantt');
	if ((await kanban.getAttribute('aria-checked')) !== 'true') await kanban.click();
	await expect(kanban).toHaveAttribute('aria-checked', 'true');
	if ((await gantt.getAttribute('aria-checked')) === 'true') await gantt.click();
	await expect(gantt).toHaveAttribute('aria-checked', 'false');
	return preview;
}

async function expectPaperGeometry(page: Page) {
	const fragments = page.locator('[data-testid="sheet"] [data-fragment="kanban-scene"]');
	await expect
		.poll(() =>
			fragments.evaluateAll((parts) => {
				const measure = document.querySelector(
					'[data-sheet-measurer] [data-testid="sheet-kanban"] [data-part="repeat"]'
				);
				if (!measure || parts.length === 0) return false;
				const height = measure.getBoundingClientRect().height;
				return parts.every((part) => {
					const repeat = part.querySelector('[data-part="repeat"]');
					const body = part.closest('[data-testid="sheet"]')?.querySelector('.sheet-content');
					if (!repeat || !body || Math.abs(repeat.getBoundingClientRect().height - height) > 1)
						return false;
					const bounds = body.getBoundingClientRect();
					return [...part.querySelectorAll('[data-item]')].every((item) => {
						const rect = item.getBoundingClientRect();
						return (
							rect.top >= bounds.top - 1 &&
							rect.bottom <= bounds.bottom + 1 &&
							[...item.querySelectorAll('[data-testid="sheet-kanban-card"]')].every((child) => {
								const box = child.getBoundingClientRect();
								return box.top >= rect.top - 1 && box.bottom <= rect.bottom + 1;
							})
						);
					});
				});
			})
		)
		.toBe(true);
}

test('paper stems span every swimlane item, including hidden headings (Q1)', async ({ page }) => {
	const plan = garden();
	await load(page, plan);
	const preview = await kanbanPreview(page);
	const detail = preview.getByTestId('print-subtasks');
	if ((await detail.getAttribute('aria-checked')) !== 'true') await detail.click();
	await expect(detail).toHaveAttribute('aria-checked', 'true');
	const fragments = preview.locator('[data-fragment="kanban-scene"]');
	const items = fragments.getByTestId('sheet-kanban-item');
	await expect(fragments.getByTestId('sheet-kanban-band')).not.toHaveCount(0);
	await expect(
		items.locator('[data-testid="sheet-kanban-stage"][data-visible="false"]')
	).not.toHaveCount(0);
	await expect
		.poll(() => fragments.getByTestId('sheet-kanban-stem').count())
		.toBe(await items.count());
	const colors = Object.fromEntries(
		plan.stages.map((stage) => {
			const hex = STAGE_COLORS[stage.color].light;
			return [
				stage.id,
				`rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`
			];
		})
	);
	await expect
		.poll(() =>
			fragments.evaluateAll(
				(parts, expectedColors) =>
					parts.every((part) => {
						const items = [
							...part.querySelectorAll<HTMLElement>('[data-testid="sheet-kanban-item"]')
						];
						return items.every((item, index) => {
							const lane = item.dataset.lane;
							const heading = item.querySelector<HTMLElement>('[data-testid="sheet-kanban-stage"]');
							const stem = item.querySelector<HTMLElement>('[data-testid="sheet-kanban-stem"]');
							if (!lane || !heading || !stem) return false;
							const box = stem.getBoundingClientRect();
							const headingBox = heading.getBoundingClientRect();
							if (
								box.width <= 0 ||
								box.height <= 0 ||
								getComputedStyle(stem).visibility !== 'visible' ||
								getComputedStyle(stem).backgroundColor !== expectedColors[lane] ||
								box.left < headingBox.left - 1 ||
								box.right > headingBox.right + 1
							)
								return false;
							const previous = items[index - 1];
							if (previous?.dataset.lane === lane) {
								const previousStem = previous.querySelector('[data-testid="sheet-kanban-stem"]');
								return !!previousStem && box.top - previousStem.getBoundingClientRect().bottom <= 1;
							}
							const badge = heading.querySelector('.stage-badge');
							return !!badge && box.top >= badge.getBoundingClientRect().bottom - 1;
						});
					}),
				colors
			)
		)
		.toBe(true);
});

test('paper keeps the ready light before the title and reserves its slot', async ({ page }) => {
	await load(
		page,
		makePlan([
			kanbanTask('ready', { title: 'Ready task' }),
			kanbanTask('finished', { title: 'Finished task', status: 'done' })
		])
	);
	const preview = await kanbanPreview(page);
	const fragments = preview.locator('[data-fragment="kanban-scene"]');
	const ready = fragments.locator('[data-testid="sheet-kanban-card"][data-task-id="ready"]');
	const finished = fragments.locator('[data-testid="sheet-kanban-card"][data-task-id="finished"]');
	const light = ready.getByRole('img');
	await expect(light).toHaveCount(1);
	await expect(finished.getByRole('img')).toHaveCount(0);
	await expect
		.poll(() =>
			ready.evaluate((card) => {
				const light = card.querySelector('[role="img"]');
				const title = card.querySelector('[data-testid="sheet-kanban-card-title"]');
				if (!light || !title || !title.firstChild) return false;
				const range = document.createRange();
				range.selectNodeContents(title.firstChild);
				const firstLine = range.getClientRects()[0];
				if (!firstLine) return false;
				const dot = light.getBoundingClientRect();
				return (
					dot.left < firstLine.left && dot.top < firstLine.bottom && dot.bottom > firstLine.top
				);
			})
		)
		.toBe(true);
	const titleOffset = (card: typeof ready) =>
		card.evaluate((element) => {
			const title = element.querySelector('[data-testid="sheet-kanban-card-title"]')!;
			return title.getBoundingClientRect().left - element.getBoundingClientRect().left;
		});
	await expect
		.poll(async () => Math.abs((await titleOffset(ready)) - (await titleOffset(finished))))
		.toBeLessThanOrEqual(1);
});

test('Preview paginates each Done id once with repeated counts on landscape A4 and Letter', async ({
	page
}) => {
	test.setTimeout(120000);
	await page.setViewportSize({ width: 1440, height: 1000 });
	const plan = done300(true);
	await load(page, plan);
	const preview = await kanbanPreview(page);
	for (const size of ['a4', 'letter']) {
		await preview.getByTestId(`paper-${size}`).click();
		await expect(preview.getByTestId('sheets')).toHaveAttribute('data-paper', size);
		const fragments = preview.locator('[data-fragment="kanban-scene"]');
		await expect
			.poll(() =>
				fragments
					.getByTestId('sheet-kanban-card')
					.evaluateAll((cards) => cards.map((card) => card.getAttribute('data-task-id')))
			)
			.toEqual(plan.tasks.map((task) => task.id));
		expect(await fragments.count()).toBeGreaterThan(1);
		await expect
			.poll(() =>
				fragments.evaluateAll((parts) =>
					parts.every((part) => {
						const repeat = part.querySelector('[data-part="repeat"]');
						const labels = [
							...(repeat?.querySelectorAll('[data-testid="sheet-kanban-heading"]') ?? [])
						];
						return (
							part.closest('[data-testid="sheet"]')?.getAttribute('data-orientation') ===
								'landscape' &&
							!!repeat?.textContent?.includes('Kanban') &&
							labels.map((label) => label.getAttribute('data-column')).join('/') ===
								'blocked/todo/in_progress/done' &&
							labels
								.map((label) =>
									label.querySelector('[data-testid="kanban-count"]')?.textContent?.trim()
								)
								.join('/') === '0/0/0/300' &&
							['Blocked', 'Todo', 'In progress', 'Done'].every((label) =>
								repeat.textContent?.includes(label)
							) &&
							!!repeat.querySelector('ul[aria-label="Status"]')
						);
					})
				)
			)
			.toBe(true);
		await expectPaperGeometry(page);
		await expect(
			fragments.locator('button, svg.station-dot, [data-testid="kanban-dependency"]')
		).toHaveCount(0);
		const longCard = fragments.locator('[data-testid="sheet-kanban-card"][data-task-id="D150"]');
		await expect(longCard).toHaveAttribute('aria-label', /W{512}/);
		const title = longCard.getByTestId('sheet-kanban-card-title');
		await expect
			.poll(() =>
				title.evaluate((node) => {
					const style = getComputedStyle(node);
					const box = node.getBoundingClientRect();
					return (
						style.webkitLineClamp === '2' &&
						box.height <= parseFloat(style.lineHeight) * 2 + 1 &&
						box.right <= node.parentElement!.getBoundingClientRect().right + 1
					);
				})
			)
			.toBe(true);
	}
});

test('continued swimlane repeats a wrapped stage heading without overflow (AC-23)', async ({
	page
}) => {
	const plan = done300();
	plan.tasks = plan.tasks.slice(0, 35);
	plan.stages[0].title =
		'Long stage title that wraps across at least three lines for continued pages';
	await load(page, plan);
	const preview = await kanbanPreview(page);
	const fragments = preview.locator('[data-fragment="kanban-scene"]');
	await expect.poll(() => fragments.count()).toBeGreaterThan(1);
	await expect
		.poll(() =>
			fragments.nth(1).getByTestId('sheet-kanban-stage').first().getAttribute('data-visible')
		)
		.toBe('true');
	const heading = fragments.nth(1).getByTestId('sheet-kanban-stage').first();
	await expect(heading.getByTestId('sheet-kanban-stage-title')).toHaveText(plan.stages[0].title);
	await expect(heading).toContainText('S1');
	await expect
		.poll(() =>
			heading
				.getByTestId('sheet-kanban-stage-title')
				.evaluate(
					(node) =>
						node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight)
				)
		)
		.toBeGreaterThan(2);
	await expect
		.poll(() =>
			fragments
				.nth(1)
				.locator('[data-item]')
				.first()
				.evaluate((item) => {
					const index = item.getAttribute('data-item');
					const measured = document.querySelector(
						`[data-sheet-measurer] [data-testid="sheet-kanban-item"][data-item="${index}"]`
					);
					const hidden = measured?.querySelector('[data-testid="sheet-kanban-stage"]');
					return (
						!!measured &&
						!!hidden &&
						hidden.getAttribute('data-visible') === 'false' &&
						hidden.getAttribute('aria-hidden') === 'true' &&
						getComputedStyle(hidden).visibility === 'hidden' &&
						Math.abs(
							item.getBoundingClientRect().height - measured.getBoundingClientRect().height
						) <= 1
					);
				})
		)
		.toBe(true);
	await expectPaperGeometry(page);
});

test('prints empty lanes and a single explanation for an empty board (AC-65)', async ({ page }) => {
	await load(page, makePlan([kanbanTask('A')], ['s1', 's2']));
	let preview = await kanbanPreview(page);
	const empty = preview.locator('[data-fragment="kanban-scene"] [data-kind="lane-empty"]');
	await expect(empty).toHaveCount(1);
	await expect(empty.getByTestId('sheet-kanban-stage')).toContainText('S2');
	await expect(empty.getByTestId('sheet-kanban-stage-empty')).toHaveText('No tasks in this stage');
	await page.keyboard.press('Escape');
	await load(page, makePlan([], ['s1', 's2']));
	preview = await kanbanPreview(page);
	const fragments = preview.locator('[data-fragment="kanban-scene"]');
	await expect(fragments).toHaveCount(1);
	await expect(fragments.getByTestId('sheet-kanban-empty')).toHaveText('No tasks yet.');
	await expect(fragments.locator('[data-kind="lane-empty"]')).toHaveCount(2);
});

test('paper items retain stage heading height and accessible visibility (AC-65)', async ({
	page
}) => {
	const plan = makePlan(
		[
			kanbanTask('P', { title: 'Parent' }),
			kanbanTask('C1', { parentId: 'P' }),
			kanbanTask('C2', { parentId: 'P', status: 'done' }),
			kanbanTask('A'),
			kanbanTask('B')
		],
		['s1', 's2']
	);
	plan.stages[0].title = 'Long stage title that wraps across at least three lines for every item';
	await load(page, plan);
	const preview = await kanbanPreview(page);
	await preview.getByTestId('print-subtasks').click();
	const fragment = preview.locator('[data-fragment="kanban-scene"]');
	await expect
		.poll(() =>
			fragment
				.locator('[data-item]')
				.evaluateAll((items) =>
					[...new Set(items.map((item) => item.getAttribute('data-kind')))].sort()
				)
		)
		.toEqual(['band-row', 'card-row', 'lane-empty', 'lane-start']);
	await expect
		.poll(() =>
			fragment.locator('[data-item][data-lane="s1"]').evaluateAll((items) =>
				items.every((item) => {
					const heading = item.querySelector('[data-testid="sheet-kanban-stage"]');
					if (!heading) return false;
					const visible = heading.getAttribute('data-visible') === 'true';
					return (
						item.getBoundingClientRect().height + 1 >= heading.getBoundingClientRect().height &&
						(visible ||
							(getComputedStyle(heading).visibility === 'hidden' &&
								heading.getAttribute('aria-hidden') === 'true'))
					);
				})
			)
		)
		.toBe(true);
	await expect(
		fragment.locator('[data-testid="sheet-kanban-stage"][data-visible="false"]')
	).not.toHaveCount(0);
	await expectPaperGeometry(page);
});

test('paper uses 12 px status icons and finished card treatment (AC-2, AC-8)', async ({ page }) => {
	const plan = makePlan([
		kanbanTask('P', { title: 'Parent' }),
		kanbanTask('C', { parentId: 'P', status: 'done' }),
		kanbanTask('D', { status: 'done', title: 'Finished' })
	]);
	await load(page, plan);
	const preview = await kanbanPreview(page);
	await preview.getByTestId('print-subtasks').click();
	const fragments = preview.locator('[data-fragment="kanban-scene"]');
	await expect(
		fragments.locator('[data-testid="sheet-kanban-card"][data-task-id="C"]')
	).toHaveCount(1);
	await expect
		.poll(() =>
			fragments.evaluateAll((parts) =>
				parts.every((part) => {
					const key = part.querySelector('[data-part="repeat"] ul[aria-label="Status"]');
					const icons = [
						...part.querySelectorAll(
							'[data-testid="sheet-kanban-card"] svg, ul[aria-label="Status"] svg'
						)
					].filter((svg) => svg.getAttribute('viewBox') === '0 0 24 24');
					return (
						!!key &&
						icons.length >= 6 &&
						icons.every((icon) => {
							const box = icon.getBoundingClientRect();
							return Math.abs(box.width - 12) < 0.5 && Math.abs(box.height - 12) < 0.5;
						})
					);
				})
			)
		)
		.toBe(true);
	const done = fragments.locator('[data-testid="sheet-kanban-card"][data-task-id="D"]');
	await expect(done.locator('svg[viewBox="0 0 24 24"]')).toHaveCount(1);
	await expect
		.poll(() =>
			done
				.getByTestId('sheet-kanban-card-title')
				.evaluate((node) => getComputedStyle(node).textDecorationLine)
		)
		.toContain('line-through');
});

test('opens Task details and returns focus to the same main action on Escape', async ({ page }) => {
	await load(page, makePlan([kanbanTask('A', { title: 'Review' })]));
	await action(page, 'A').click();
	const dialog = page.getByTestId('task-dialog');
	await expect(dialog).toBeVisible();
	await expect(dialog.getByTestId('dialog-title')).toContainText('Review');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(action(page, 'A')).toBeFocused();
});

test('applies reduced-motion route paint and expansion in the update task without animation', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1440, height: 1000 });
	const plan = garden();
	const parent = plan.tasks.find((task) => task.title === 'Soil preparation')!;
	const other = plan.tasks.find((task) => task.title === 'Order seeds')!;
	await load(page, plan);
	await expect(board(page).getByTestId('kanban-swimlane')).toHaveCount(3);
	await waitForAnimations(board(page));
	await page.mouse.move(0, 0);
	await page.keyboard.press('Tab');
	await page.getByTestId('diagram-view-kanban').focus();
	const sample = await board(page).evaluate(
		async (root, ids) => {
			const lanes = [...root.querySelectorAll<HTMLElement>('[data-testid="kanban-swimlane"]')];
			const parentAction = root.querySelector<HTMLButtonElement>(
				`[data-diagram-label="${ids.parent}"]`
			)!;
			const otherMark = root.querySelector<HTMLElement>(`[data-diagram-station="${ids.other}"]`)!;
			const toggle = root.querySelector<HTMLButtonElement>(
				`[data-diagram-task="${ids.parent}"] [data-testid="kanban-subtasks-toggle"]`
			)!;
			const created: string[] = [];
			const original = Element.prototype.animate;
			Element.prototype.animate = function (keyframes, options) {
				const animation = original.call(this, keyframes, options);
				if (this.closest('[data-testid="kanban-card"]')) created.push(this.tagName);
				return animation;
			};
			const scopedRunning = () =>
				[...root.querySelectorAll<HTMLElement>('[data-testid="kanban-card"]')].flatMap((node) =>
					node
						.getAnimations({ subtree: true })
						.filter(
							(animation) =>
								animation.playState === 'running' &&
								!(
									animation instanceof CSSTransition &&
									animation.transitionProperty.startsWith('outline')
								)
						)
				);
			const colorsMatch = () =>
				[...root.querySelectorAll<HTMLElement>('[data-diagram-station]')].every((wrapper) => {
					const color = getComputedStyle(wrapper).color;
					return [...wrapper.querySelectorAll<SVGElement>('svg, svg *')].every(
						(node) => getComputedStyle(node).color === color
					);
				});
			try {
				const fullColor = getComputedStyle(otherMark).color;
				parentAction.focus();
				const focusVisible = parentAction.matches(':focus-visible');
				await Promise.resolve();
				await Promise.resolve();
				const routeColor = getComputedStyle(otherMark).color;
				const routeRunning = scopedRunning().length;
				const routeColorsMatch = colorsMatch();
				const oldTop = lanes[1].getBoundingClientRect().top;
				toggle.click();
				await Promise.resolve();
				await Promise.resolve();
				const newTop = lanes[1].getBoundingClientRect().top;
				const items = root.querySelectorAll(
					'[data-testid="kanban-card"][data-diagram-parent]'
				).length;
				const expandedRunning = scopedRunning().length;
				const expandedColorsMatch = colorsMatch();
				return {
					focusVisible,
					fullColor,
					routeColor,
					routeRunning,
					routeColorsMatch,
					oldTop,
					newTop,
					items,
					expandedRunning,
					expandedColorsMatch,
					created
				};
			} finally {
				Element.prototype.animate = original;
			}
		},
		{ parent: parent.id, other: other.id }
	);
	expect(sample.focusVisible).toBe(true);
	expect(sample.routeColor).not.toBe(sample.fullColor);
	expect(sample.routeRunning).toBe(0);
	expect(sample.routeColorsMatch).toBe(true);
	expect(sample.items).toBe(2);
	expect(sample.newTop).toBeGreaterThan(sample.oldTop);
	expect(sample.expandedRunning).toBe(0);
	expect(sample.expandedColorsMatch).toBe(true);
	expect(sample.created).toEqual([]);
});

test('projects a parent route collapsed and a subtask route expanded', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1440, height: 1000 });
	await load(page, isolatedParent(true));
	await expect(card(page, 'P').getByRole('button', { name: /^Show subtasks of / })).toBeVisible();
	await page.mouse.move(0, 0);
	await expect.poll(() => routeEdges(page)).toEqual([]);
	const p = await routePaint(page, 'P');
	const u = await routePaint(page, 'U');
	await keyboardFocus(page, action(page, 'P'));
	await expect.poll(async () => (await routePaint(page, 'U')).border).not.toBe(u.border);
	expect((await routePaint(page, 'U')).icon).not.toBe(u.icon);
	expect(await routePaint(page, 'P')).toEqual(p);
	expect(await routeEdges(page)).toEqual([]);
	const toggle = card(page, 'P').getByRole('button', { name: /^Show subtasks of / });
	await toggle.click();
	await page.mouse.move(0, 0);
	await expect(
		board(page).getByRole('group', { name: 'Subtasks of P' }).getByTestId('kanban-card')
	).toHaveCount(2);
	await expect.poll(() => routePaint(page, 'U')).toEqual(u);
	const baseline = Object.fromEntries(
		await Promise.all(
			['P', 'U', 'C1', 'C2'].map(async (id) => [id, await routePaint(page, id)] as const)
		)
	);
	await keyboardFocus(page, action(page, 'C2'));
	await expect.poll(() => routeEdges(page)).toEqual(['C1->C2']);
	for (const id of ['C1', 'C2']) expect(await routePaint(page, id)).toEqual(baseline[id]);
	for (const id of ['P', 'U']) {
		const paint = await routePaint(page, id);
		expect(paint.border).not.toBe(baseline[id].border);
		expect(paint.icon).not.toBe(baseline[id].icon);
	}
});

test('mixes a focused off-route card and keeps its focus outline at full strength', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1440, height: 1000 });
	await load(
		page,
		makePlan([
			kanbanTask('A'),
			kanbanTask('C', { parentId: 'A' }),
			kanbanTask('B'),
			kanbanTask('D', { dependsOn: ['B'] }),
			kanbanTask('U')
		])
	);
	await page.mouse.move(0, 0);
	const toggle = card(page, 'A').getByTestId('kanban-subtasks-toggle');
	await keyboardFocus(page, toggle);
	const paint = (id: string) =>
		card(page, id).evaluate((node) => {
			const color = (selector: string) => getComputedStyle(node.querySelector(selector)!).color;
			return {
				border: getComputedStyle(node).borderLeftColor,
				station: color('[data-diagram-station]'),
				title: color('[data-testid="kanban-card-title"]'),
				metadata: color('.secondary'),
				ready: getComputedStyle(node.querySelector('.ready-dot')!).backgroundColor
			};
		});
	const outline = () =>
		toggle.evaluate((node) => {
			const style = getComputedStyle(node);
			return {
				visible: node.matches(':focus-visible'),
				color: style.outlineColor,
				style: style.outlineStyle,
				width: parseFloat(style.outlineWidth)
			};
		});
	const fullPaint = await paint('A');
	const fullOutline = await outline();
	expect(fullOutline.visible).toBe(true);
	expect(fullOutline.style).not.toBe('none');
	expect(fullOutline.width).toBeGreaterThan(0);
	await action(page, 'B').hover();
	await expect.poll(() => routeEdges(page)).toEqual(['B->D']);
	await expect(card(page, 'A')).toHaveAttribute('data-dimmed', 'true');
	await expect(card(page, 'U')).toHaveAttribute('data-dimmed', 'true');
	await expect(toggle).toBeFocused();
	expect(await outline()).toEqual(fullOutline);
	const mixedPaint = await paint('U');
	for (const key of Object.keys(fullPaint) as (keyof typeof fullPaint)[]) {
		expect(mixedPaint[key]).not.toBe(fullPaint[key]);
	}
	await expect.poll(() => paint('A')).toEqual(mixedPaint);
});

test('paints dependency curves above cards with local casing and no arrowheads', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1440, height: 1800 });
	await load(page, isolatedParent(true));
	await card(page, 'P').getByTestId('kanban-subtasks-toggle').click();
	await page.mouse.move(0, 0);
	await expect(board(page).getByTestId('kanban-family-line')).toHaveCount(2);
	await expect(board(page).getByTestId('kanban-dependency')).toHaveCount(0);
	await keyboardFocus(page, action(page, 'C2'));
	const line = board(page).getByTestId('kanban-dependency');
	await expect(line).toHaveCount(1);
	await expect(line).toHaveAttribute('d', /[Cc]/);
	await expect(line).toHaveCSS('stroke-width', '2px');
	await expect(line).toHaveCSS('marker-end', 'none');
	const casing = line.locator('..').locator('path[data-casing]');
	expect(await casing.count()).toBeGreaterThan(0);
	for (const stroke of await casing.all()) await expect(stroke).toHaveCSS('stroke-width', '4px');
	const family = board(page).getByTestId('kanban-family-line');
	for (const stroke of await family.all()) {
		await expect(stroke).toHaveCSS('stroke-width', '1.5px');
		const casings = stroke.locator('..').locator('path[data-casing]');
		expect(await casings.count()).toBeGreaterThan(0);
		for (const casing of await casings.all())
			await expect(casing).toHaveCSS('stroke-width', '3.5px');
	}
	const layering = await line.evaluate((node) => {
		const svg = node.closest('svg')!;
		const strip = node.closest('[data-testid="kanban-strip"]');
		const style = getComputedStyle(svg);
		const focused = document.activeElement!.closest('[data-diagram-task]')!;
		return {
			strip: !!strip,
			pointerEvents: style.pointerEvents,
			overlay: Number(style.zIndex),
			card: Number(getComputedStyle(focused).zIndex)
		};
	});
	expect(layering).toEqual({ strip: true, pointerEvents: 'none', overlay: 10, card: 15 });
});

test('routes same-column dependencies outside endpoint and intervening card text', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1440, height: 1800 });
	await load(
		page,
		makePlan([
			kanbanTask('A', {
				status: 'in_progress',
				title: 'First endpoint title',
				owners: ['Ada'],
				start: '2027-01-03',
				end: '2027-01-04'
			}),
			kanbanTask('U', {
				status: 'in_progress',
				title: 'Intervening card title',
				owners: ['Lin'],
				start: '2027-01-03',
				end: '2027-01-04'
			}),
			kanbanTask('B', {
				status: 'in_progress',
				title: 'Last endpoint title',
				owners: ['Sam'],
				start: '2027-01-03',
				end: '2027-01-04',
				dependsOn: ['A']
			})
		])
	);
	await keyboardFocus(page, action(page, 'A'));
	const line = board(page).getByTestId('kanban-dependency');
	await expect(line).toHaveCount(1);
	const geometry = await line.evaluate((node) => {
		const path = node as SVGPathElement;
		const matrix = path.getScreenCTM()!;
		const length = path.getTotalLength();
		const point = (distance: number) => {
			const p = path.getPointAtLength(distance);
			return new DOMPoint(p.x, p.y).matrixTransform(matrix);
		};
		const cards = ['A', 'U', 'B'].map((id) => {
			const card = document.querySelector<HTMLElement>(
				`[data-testid="kanban"] [data-diagram-task="${id}"]`
			)!;
			const station = card
				.querySelector<HTMLElement>('[data-diagram-station]')!
				.getBoundingClientRect();
			const title = card.querySelector<HTMLElement>('[data-testid="kanban-card-title"]')!;
			const metadata = [...card.children].filter((element) => element.matches('div.secondary.h-4'));
			return {
				box: card.getBoundingClientRect(),
				station: {
					x: station.left + station.width / 2,
					y: station.top + station.height / 2,
					radius: station.width / 2
				},
				text: [title, ...metadata].map((element) => element.getBoundingClientRect())
			};
		});
		const samples = Array.from({ length: Math.ceil(length * 2) + 1 }, (_, i) =>
			point(Math.min(i / 2, length))
		);
		const start = point(0),
			end = point(length);
		return {
			d: path.getAttribute('d'),
			textBoxCount: cards.map((card) => card.text.length),
			crossesText: samples.some((p) =>
				cards.some((card) =>
					card.text.some(
						(box) =>
							p.x >= box.left - 1 &&
							p.x <= box.right + 1 &&
							p.y >= box.top - 1 &&
							p.y <= box.bottom + 1
					)
				)
			),
			outsideCards: samples
				.filter((p) => p.y > cards[0].station.y + 0.01 && p.y < cards[2].station.y - 0.01)
				.every((p) => p.x < Math.min(cards[0].box.left, cards[2].box.left)),
			endpoints: [
				[start, cards[0]],
				[end, cards[2]]
			].map(([point, card]) => {
				const p = point as DOMPoint;
				const endpoint = card as (typeof cards)[number];
				return {
					gap:
						Math.hypot(p.x - endpoint.station.x, p.y - endpoint.station.y) -
						endpoint.station.radius,
					inlineStart: p.x < endpoint.station.x
				};
			})
		};
	});
	expect(geometry.d).toMatch(/C/);
	expect(geometry.d).not.toMatch(/[LQ]/);
	expect(geometry.textBoxCount).toEqual([3, 3, 3]);
	expect(geometry.crossesText).toBe(false);
	expect(geometry.outsideCards).toBe(true);
	for (const endpoint of geometry.endpoints) {
		expect(endpoint.inlineStart).toBe(true);
		expect(endpoint.gap).toBeGreaterThanOrEqual(1);
		expect(endpoint.gap).toBeLessThanOrEqual(2);
	}
});

test('keeps a first-column gutter casing inside the clip at minimum width and during horizontal scroll', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 480, height: 1000 });
	await load(
		page,
		makePlan([
			kanbanTask('A', { dependsOn: ['C'] }),
			kanbanTask('B', { dependsOn: ['A'] }),
			kanbanTask('C', { status: 'in_progress' })
		])
	);
	await page.mouse.move(0, 0);
	await keyboardFocus(page, action(page, 'A'));
	const line = board(page).getByTestId('kanban-dependency');
	await expect(line).toHaveCount(2);
	const sameColumn = board(page).locator(
		'[data-testid="kanban-dependency"][data-from="A"][data-to="B"]'
	);
	await expect(sameColumn).toHaveCount(1);
	await expect
		.poll(() =>
			strip(page).evaluate((node) => {
				const content = node.firstElementChild!;
				return content.getBoundingClientRect().width;
			})
		)
		.toBe(576);
	const geometry = () =>
		sameColumn.evaluate((node) => {
			const path = node as SVGPathElement;
			const root = path.closest('[data-testid="kanban"]')!;
			const matrix = path.getScreenCTM()!;
			const length = path.getTotalLength();
			const clipLeft = root
				.querySelector('[data-testid="kanban-stage-heading"]')!
				.getBoundingClientRect().right;
			const strip = root.querySelector('[data-testid="kanban-strip"]')!;
			const stripRight = strip.getBoundingClientRect().right;
			const casing = path.parentElement!.querySelector('[data-casing]')!;
			const halfCasing = parseFloat(getComputedStyle(casing).strokeWidth) / 2;
			const samples = Array.from({ length: Math.ceil(length * 2) + 1 }, (_, i) => {
				const p = path.getPointAtLength(Math.min(i / 2, length));
				return new DOMPoint(p.x, p.y).matrixTransform(matrix);
			});
			const cards = ['A', 'B'].map((id) => {
				const card = root.querySelector(`[data-diagram-task="${id}"]`)!.getBoundingClientRect();
				return { left: card.left, right: card.right };
			});
			return {
				halfCasing,
				clearance: Math.min(...samples.map((p) => p.x)) - halfCasing - clipLeft,
				cardsPartlyVisible: cards.every(
					(card) => card.left >= clipLeft && card.right > stripRight && card.left < stripRight
				),
				endpoints: [0, length].map((distance, i) => {
					const point = path.getPointAtLength(distance);
					const screen = new DOMPoint(point.x, point.y).matrixTransform(matrix);
					const station = root
						.querySelector(`[data-diagram-station="${['A', 'B'][i]}"]`)!
						.getBoundingClientRect();
					return (
						Math.hypot(
							screen.x - station.left - station.width / 2,
							screen.y - station.top - station.height / 2
						) -
						station.width / 2
					);
				})
			};
		});
	const assertGutter = async () => {
		await expect.poll(async () => (await geometry()).clearance).toBeGreaterThanOrEqual(-0.01);
		const sample = await geometry();
		expect(sample.halfCasing).toBe(2);
		for (const gap of sample.endpoints) {
			expect(gap).toBeGreaterThanOrEqual(1);
			expect(gap).toBeLessThanOrEqual(2);
		}
	};
	await strip(page).evaluate((node) => (node.scrollLeft = 0));
	await assertGutter();
	await strip(page).evaluate((node) => {
		// Make the right clip pass through both first-column cards.
		node.style.maxWidth = '13rem';
		node.scrollLeft = 1;
	});
	await expect.poll(() => strip(page).evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
	await expect.poll(async () => (await geometry()).cardsPartlyVisible).toBe(true);
	await assertGutter();
});

test('leaves two rem from the parent row to the first subtask card', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await load(page, isolatedParent(true));
	await card(page, 'P').getByTestId('kanban-subtasks-toggle').click();
	const gap = await board(page).evaluate((root) => {
		const row = root
			.querySelector('[data-diagram-task="P"]')!
			.closest('[data-testid="kanban-card-row"]')!;
		const children = [...root.querySelectorAll<HTMLElement>('[data-diagram-parent="P"]')];
		return {
			actual:
				Math.min(...children.map((child) => child.getBoundingClientRect().top)) -
				row.getBoundingClientRect().bottom,
			expected: 2 * parseFloat(getComputedStyle(document.documentElement).fontSize)
		};
	});
	expect(gap.actual).toBeCloseTo(gap.expected, 1);
});

test('keeps family endpoints attached through entry, exit and interrupted motion', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.setViewportSize({ width: 1440, height: 1800 });
	await load(page, isolatedParent(true));
	await page.mouse.move(0, 0);
	const control = card(page, 'P').getByTestId('kanban-subtasks-toggle');
	await control.click();
	await expect(board(page).getByTestId('kanban-family-line')).toHaveCount(2);
	await control.click();
	await waitForAnimations(board(page));
	const result = await board(page).evaluate(async (root) => {
		const toggle = root.querySelector<HTMLButtonElement>(
			'[data-diagram-task="P"] [data-testid="kanban-subtasks-toggle"]'
		)!;
		const band = root.querySelector<HTMLElement>('[data-testid="kanban-band"][data-parent="P"]')!;
		const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
		const sample = () => {
			const errors: number[] = [];
			const parent = root.querySelector<HTMLElement>('[data-diagram-task="P"]')!;
			const parentBox = parent.getBoundingClientRect();
			const parentStation = parent
				.querySelector<HTMLElement>('[data-diagram-station]')!
				.getBoundingClientRect();
			const bandBox = band.getBoundingClientRect();
			const viewport = root
				.querySelector<HTMLElement>('[data-testid="kanban-scroll"]')!
				.getBoundingClientRect();
			const visible = (box: DOMRect) =>
				box.right > viewport.left &&
				box.left < viewport.right &&
				box.bottom > viewport.top &&
				box.top < viewport.bottom;
			for (const child of root.querySelectorAll<HTMLElement>('[data-diagram-parent="P"]')) {
				const box = child.getBoundingClientRect();
				const endpointVisible =
					box.top > bandBox.top && box.top < bandBox.bottom && visible(box) && visible(parentBox);
				if (
					endpointVisible &&
					!root.querySelector(
						`[data-testid="kanban-family-line"][data-parent="P"][data-child="${child.dataset.diagramTask}"]`
					)
				)
					errors.push(Infinity);
			}
			for (const line of root.querySelectorAll<SVGPathElement>(
				'[data-testid="kanban-family-line"][data-parent="P"]'
			)) {
				const child = root.querySelector<HTMLElement>(
					`[data-diagram-task="${line.dataset.child}"]`
				);
				if (!child || !line.getScreenCTM() || !band.getBoundingClientRect().height) continue;
				const childBox = child.getBoundingClientRect();
				const childStation = child
					.querySelector<HTMLElement>('[data-diagram-station]')!
					.getBoundingClientRect();
				const matrix = line.getScreenCTM()!;
				const p = line.getPointAtLength(0);
				const q = line.getPointAtLength(line.getTotalLength());
				const start = new DOMPoint(p.x, p.y).matrixTransform(matrix);
				const end = new DOMPoint(q.x, q.y).matrixTransform(matrix);
				errors.push(
					Math.max(
						Math.abs(start.x - parentStation.left - parentStation.width / 2),
						Math.abs(start.y - parentBox.bottom),
						Math.abs(end.x - childStation.left - childStation.width / 2),
						Math.abs(end.y - childBox.top)
					)
				);
			}
			return errors;
		};
		const originalAnimate = Element.prototype.animate;
		let captured: Animation[] = [];
		let heightCreated: (() => void) | undefined;
		// Pause at creation, before a slow frame can finish the geometry move.
		Element.prototype.animate = function (keyframes, options) {
			const animation = originalAnimate.call(this, keyframes, options);
			const end = animation.effect!.getComputedTiming().endTime;
			// Let Svelte's zero-duration setup animations start the content fades.
			if (root.contains(this) && typeof end === 'number' && end > 0 && Number.isFinite(end)) {
				animation.pause();
				animation.currentTime = 0;
				captured.push(animation);
				if (
					this === band &&
					(animation.effect as KeyframeEffect).getKeyframes().some((frame) => 'height' in frame)
				)
					heightCreated?.();
			}
			return animation;
		};
		const begin = async () => {
			captured = [];
			const ready = new Promise<void>((resolve) => (heightCreated = resolve));
			toggle.click();
			await ready;
			await nextFrame();
			await nextFrame();
			return captured;
		};
		const step = async (animations: Animation[], fraction: number) => {
			for (const animation of animations) {
				if (animation.playState === 'idle') continue;
				const end = animation.effect!.getComputedTiming().endTime;
				if (typeof end === 'number' && Number.isFinite(end)) animation.currentTime = end * fraction;
			}
			// Let the geometry sampler read this position, then let Svelte paint the paths.
			await nextFrame();
			await nextFrame();
			return { fraction, errors: sample(), height: band.getBoundingClientRect().height };
		};
		const finish = async (animations: Animation[]) => {
			for (const animation of animations) if (animation.playState !== 'idle') animation.finish();
			await nextFrame();
			await nextFrame();
		};
		const samplePhase = async (animations: Animation[]) => {
			const samples = [];
			for (const fraction of [0, 0.25, 0.5, 0.75, 1])
				samples.push(await step(animations, fraction));
			await finish(animations);
			return samples;
		};
		try {
			const entry = await samplePhase(await begin());
			const exit = await samplePhase(await begin());
			const reopening = await begin();
			const beforeRetarget = await step(reopening, 0.5);
			const interrupted = await samplePhase(await begin());
			return { entry, exit, interrupted, beforeRetarget };
		} finally {
			Element.prototype.animate = originalAnimate;
			for (const animation of captured) if (animation.playState !== 'idle') animation.finish();
		}
	});
	expect(result.beforeRetarget.errors.length).toBeGreaterThan(0);
	for (const error of result.beforeRetarget.errors) expect(error).toBeLessThanOrEqual(3);
	for (const phase of [result.entry, result.exit, result.interrupted]) {
		expect(phase.map((sample) => sample.fraction)).toEqual([0, 0.25, 0.5, 0.75, 1]);
		expect(phase.some((sample) => sample.errors.length > 0)).toBe(true);
		for (const sample of phase)
			for (const error of sample.errors) expect(error).toBeLessThanOrEqual(3);
	}
	expect(result.entry[2].height).toBeGreaterThan(result.entry[0].height);
	expect(result.entry[2].height).toBeLessThan(result.entry[4].height);
	for (const phase of [result.exit, result.interrupted]) {
		expect(phase[2].height).toBeLessThan(phase[0].height);
		expect(phase[2].height).toBeGreaterThan(phase[4].height);
	}
	expect(result.interrupted[0].height).toBeCloseTo(result.beforeRetarget.height, 0);
	await waitForAnimations(board(page));
	await expect(board(page).getByTestId('kanban-family-line')).toHaveCount(0);
});

test('clips connector casing to card, band and background ground in dark mode', async ({
	page
}) => {
	await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1440, height: 1800 });
	const plan = isolatedParent(true);
	const outside = plan.tasks.find((task) => task.id === 'U')!;
	outside.status = 'in_progress';
	outside.dependsOn = ['C2'];
	await load(page, plan);
	await card(page, 'P').getByTestId('kanban-subtasks-toggle').click();
	await keyboardFocus(page, action(page, 'C2'));
	await expect(board(page).getByTestId('kanban-dependency')).toHaveCount(2);
	const rendered = await board(page).evaluate((root) => {
		const band = root.querySelector<HTMLElement>(
			'[data-testid="kanban-band"][data-expanded="true"]'
		)!;
		const bandBox = band.getBoundingClientRect();
		const contains = (box: DOMRect, p: DOMPoint, inset = 0) =>
			p.x >= box.left + inset &&
			p.x <= box.right - inset &&
			p.y >= box.top + inset &&
			p.y <= box.bottom - inset;
		const surfaces = [...root.querySelectorAll<HTMLElement>('[data-diagram-task]')].map((card) => ({
			box: card.getBoundingClientRect(),
			ground: getComputedStyle(card).backgroundColor,
			child: !!card.dataset.diagramParent
		}));
		const coverage = new Set<string>();
		const failures: string[] = [];
		let structureValid = true;
		for (const ink of root.querySelectorAll<SVGPathElement>(
			'[data-testid="kanban-family-line"], [data-testid="kanban-dependency"]'
		)) {
			const casings = [...ink.parentElement!.querySelectorAll<SVGPathElement>('path[data-casing]')];
			const matrix = ink.getScreenCTM()!;
			structureValid &&=
				casings.length > 0 &&
				casings[0].dataset.ground === 'background' &&
				!casings[0].hasAttribute('clip-path');
			for (const casing of casings) {
				structureValid &&=
					casing.getAttribute('d') === ink.getAttribute('d') &&
					getComputedStyle(casing).filter === 'none' &&
					!!(casing.compareDocumentPosition(ink) & Node.DOCUMENT_POSITION_FOLLOWING);
				if (casing === casings[0]) continue;
				const ref = casing.getAttribute('clip-path')?.match(/^url\(#(.+)\)$/)?.[1];
				const clip = ref ? document.getElementById(ref) : null;
				structureValid &&=
					clip?.tagName.toLowerCase() === 'clippath' &&
					clip.getAttribute('clipPathUnits') === 'userSpaceOnUse' &&
					clip.querySelectorAll('rect').length === 1 &&
					['card', 'band'].includes(casing.dataset.ground ?? '');
			}
			const length = ink.getTotalLength();
			for (let at = 0.5; at < length; at += 0.5) {
				const p = ink.getPointAtLength(at);
				const screen = new DOMPoint(p.x, p.y).matrixTransform(matrix);
				const card = surfaces.find(
					(surface) =>
						contains(surface.box, screen, 3) && (!surface.child || contains(bandBox, screen, 3))
				);
				const insideBand = contains(bandBox, screen, 3);
				// Omit anti-aliased borders. Other samples prove the actual paint selection.
				if (!card && surfaces.some((surface) => contains(surface.box, screen, -3))) continue;
				if (!insideBand && contains(bandBox, screen, -3)) continue;
				const expected = card
					? { kind: 'card', ground: card.ground }
					: insideBand
						? { kind: 'band', ground: getComputedStyle(band).backgroundColor }
						: { kind: 'background', ground: getComputedStyle(root).backgroundColor };
				let painted: SVGPathElement | undefined;
				for (const casing of casings) {
					const ref = casing.getAttribute('clip-path')?.match(/^url\(#(.+)\)$/)?.[1];
					if (!ref) {
						painted = casing;
						continue;
					}
					const rect = document.getElementById(ref)?.querySelector<SVGRectElement>('rect');
					if (
						rect &&
						p.x >= rect.x.baseVal.value &&
						p.x <= rect.x.baseVal.value + rect.width.baseVal.value &&
						p.y >= rect.y.baseVal.value &&
						p.y <= rect.y.baseVal.value + rect.height.baseVal.value
					)
						painted = casing;
				}
				coverage.add(expected.kind);
				if (
					!painted ||
					painted.dataset.ground !== expected.kind ||
					getComputedStyle(painted).stroke !== expected.ground
				)
					failures.push(
						`${expected.kind} at ${screen.x},${screen.y}: ${painted?.dataset.ground}/${painted && getComputedStyle(painted).stroke}, expected ${expected.ground}`
					);
			}
		}
		return { structureValid, coverage: [...coverage].sort(), failures: failures.slice(0, 10) };
	});
	expect(rendered.structureValid).toBe(true);
	expect(rendered.coverage).toEqual(['background', 'band', 'card']);
	expect(rendered.failures).toEqual([]);
});

test('preserves band boundaries and connector strokes in forced colors', async ({ page }) => {
	await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1440, height: 1800 });
	await load(page, isolatedParent(true));
	await card(page, 'P').getByTestId('kanban-subtasks-toggle').click();
	await keyboardFocus(page, action(page, 'C2'));
	const dependency = board(page).getByTestId('kanban-dependency');
	const family = board(page).getByTestId('kanban-family-line');
	await expect(dependency).toHaveCount(1);
	await expect(family).toHaveCount(2);
	const colors = await board(page).evaluate((root) => {
		const system = document.createElement('span');
		system.style.color = 'CanvasText';
		system.style.backgroundColor = 'Canvas';
		root.append(system);
		const ink = getComputedStyle(system).color;
		const ground = getComputedStyle(system).backgroundColor;
		system.remove();
		const line = root.querySelector<SVGPathElement>('[data-testid="kanban-dependency"]')!;
		const familyLine = root.querySelector<SVGPathElement>('[data-testid="kanban-family-line"]')!;
		const casing = (path: SVGPathElement) =>
			getComputedStyle(path.parentElement!.querySelector('path[data-casing]')!).stroke;
		return {
			ink,
			ground,
			dependency: getComputedStyle(line).stroke,
			family: getComputedStyle(familyLine).stroke,
			dependencyCasing: casing(line),
			familyCasing: casing(familyLine),
			toggle: getComputedStyle(root.querySelector('[data-testid="kanban-subtasks-toggle"] svg')!)
				.stroke,
			bandBorder: getComputedStyle(
				root.querySelector('[data-testid="kanban-band"][data-expanded="true"]')!
			).borderTopColor
		};
	});
	expect(colors.dependency).toBe(colors.ink);
	expect(colors.family).toBe(colors.ink);
	expect(colors.toggle).toBe(colors.ink);
	expect(colors.dependencyCasing).toBe(colors.ground);
	expect(colors.familyCasing).toBe(colors.ground);
	expect(colors.bandBorder).not.toBe(colors.ground);
});

test('keeps unrelated cycle connectors hidden until their own route is focused', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 1440, height: 1800 });
	await load(page, unrelatedCycle());
	await expect(board(page).getByTestId('kanban-card')).toHaveCount(4);
	const lines = board(page).getByTestId('kanban-dependency');
	await page.mouse.move(0, 0);
	await expect(lines).toHaveCount(0);
	const baseline = Object.fromEntries(
		await Promise.all(
			['A', 'B', 'X', 'Y'].map(async (id) => [id, await routePaint(page, id)] as const)
		)
	);
	await keyboardFocus(page, station(page, 'A'));
	await expect
		.poll(() =>
			lines.evaluateAll((items) =>
				items.map((item) => `${item.getAttribute('data-from')}->${item.getAttribute('data-to')}`)
			)
		)
		.toEqual(['A->B']);
	for (const id of ['A', 'B']) expect(await routePaint(page, id)).toEqual(baseline[id]);
	for (const id of ['X', 'Y']) {
		const paint = await routePaint(page, id);
		expect(paint.border).not.toBe(baseline[id].border);
		expect(paint.icon).not.toBe(baseline[id].icon);
	}
	await keyboardFocus(page, station(page, 'X'));
	await expect
		.poll(() =>
			lines.evaluateAll((items) =>
				items
					.map((item) => `${item.getAttribute('data-from')}->${item.getAttribute('data-to')}`)
					.sort()
			)
		)
		.toEqual(['X->Y', 'Y->X']);
	for (const id of ['X', 'Y']) expect(await routePaint(page, id)).toEqual(baseline[id]);
	for (const id of ['A', 'B']) {
		const paint = await routePaint(page, id);
		expect(paint.border).not.toBe(baseline[id].border);
		expect(paint.icon).not.toBe(baseline[id].icon);
	}
	for (const line of await lines.all()) {
		await expect(line).toHaveAttribute('data-cycle', 'true');
		await expect(line).toHaveCSS('stroke-dasharray', '1px, 4px');
		await expect(line).toHaveCSS('stroke-linecap', 'round');
	}
	await expect(page.getByTestId('task-dialog')).toHaveCount(0);
});

test('hovering the whole card activates its route and moving between its actions retains it', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 1800 });
	await load(page, unrelatedCycle());
	const lines = board(page).getByTestId('kanban-dependency');
	await page.mouse.move(0, 0);
	await expect(lines).toHaveCount(0);
	await action(page, 'A').hover();
	await expect(lines).toHaveCount(1);
	await expect(lines.first()).toHaveAttribute('data-from', 'A');
	await station(page, 'A').hover();
	await expect(lines).toHaveCount(1);
	await page.mouse.move(0, 0);
	await expect(lines).toHaveCount(0);
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
	test(`transfers task focus across Gantt and Kanban with a nonzero board offset (${reducedMotion})`, async ({
		page
	}) => {
		await page.emulateMedia({ reducedMotion });
		await page.setViewportSize({ width: 1440, height: 1000 });
		const plan = done300();
		for (const task of plan.tasks) {
			task.start = '2027-01-02';
			task.end = '2027-01-04';
		}
		await load(page, plan);
		await keyboardFocus(page, action(page, 'D150'));
		await expect
			.poll(() => vertical(page).evaluate((element) => element.scrollTop))
			.toBeGreaterThan(0);
		for (const view of ['gantt', 'kanban']) {
			// Keep task focus while the switch runs, as in the shared stage regression.
			const choice = page.getByTestId(`diagram-view-${view}`);
			if (reducedMotion === 'reduce') {
				const immediate = await choice.evaluate(async (choice) => {
					(choice as HTMLElement).click();
					await new Promise(requestAnimationFrame);
					const root = document.querySelector('[data-testid="diagram-stage"]')!;
					const focused = document.activeElement;
					return {
						view: root.getAttribute('data-view'),
						layers: root.querySelectorAll('[data-diagram-layer]').length,
						task: focused?.closest('[data-route-target]')?.getAttribute('data-route-target'),
						label: focused?.getAttribute('data-diagram-label'),
						moving: root
							.getAnimations({ subtree: true })
							.filter(
								(animation) =>
									animation.playState === 'running' &&
									Number(animation.effect?.getComputedTiming().duration) > 1
							).length
					};
				});
				expect(immediate).toMatchObject({ view, layers: 1, task: 'D150', moving: 0 });
				if (view === 'kanban') expect(immediate.label).toBe('D150');
			} else {
				const held = await holdViewChange(page, view, 0.5);
				try {
					await held.seek(0.5);
					const motion = await diagramStage(page).evaluate((stage) => ({
						flight: !!stage.querySelector('[data-diagram-flight]'),
						transforms: [...stage.querySelectorAll('[data-diagram-task]')].flatMap((node) =>
							node
								.getAnimations()
								.filter(
									(animation) =>
										animation.playState !== 'finished' &&
										(animation.effect as KeyframeEffect)
											.getKeyframes()
											.some((frame) => frame.transform !== undefined)
								)
						).length
					}));
					expect(motion.flight).toBe(true);
					expect(motion.transforms).toBe(0);
				} finally {
					await held.release();
				}
			}
			await expectView(page, view);
			const target = diagramStage(page).locator(`[data-diagram-label="D150"]`);
			if (view === 'kanban') {
				await expect(target).toBeFocused();
				await expectKanbanFocusContained(target);
			} else {
				await expect
					.poll(() =>
						page.evaluate(() =>
							document.activeElement
								?.closest('[data-route-target]')
								?.getAttribute('data-route-target')
						)
					)
					.toBe('D150');
				await expect
					.poll(() =>
						page.evaluate(() => {
							const item = document
								.querySelector('[data-testid="diagram-stage"] [data-diagram-task="D150"]')!
								.getBoundingClientRect();
							const scroller = document
								.querySelector('[data-testid="gantt-scroller"]')!
								.getBoundingClientRect();
							const stickyHeader = document
								.querySelector('[data-testid="gantt-scroller"] .sticky.top-0')!
								.getBoundingClientRect();
							const body = document
								.querySelector('[data-testid="timeline-body"]')!
								.getBoundingClientRect();
							return (
								item.top >= stickyHeader.bottom - 1 &&
								item.top >= scroller.top - 1 &&
								item.bottom <= scroller.bottom + 1 &&
								item.top >= body.top - 1 &&
								item.bottom <= body.bottom + 1
							);
						})
					)
					.toBe(true);
			}
		}
	});
}

test('a dialog status edit moves the card to the new column without reloading', async ({
	page
}) => {
	await load(page, makePlan([kanbanTask('A')]));
	await expect(column(page, 'todo').locator('[data-diagram-task="A"]')).toHaveCount(1);
	await action(page, 'A').click();
	const dialog = page.getByTestId('task-dialog');
	await expect(dialog).toBeVisible();
	await setTaskStatus(page, dialog, 'done');
	await expect(column(page, 'done').locator('[data-diagram-task="A"]')).toHaveCount(1);
	await expect(column(page, 'todo').locator('[data-diagram-task="A"]')).toHaveCount(0);
	await expectCounts(page, [0, 0, 0, 1]);
	await expect(dialog).toBeVisible();
});

test('returns focus to a moved card and reveals it when the task dialog closes on Escape', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.setViewportSize({ width: 520, height: 800 });
	const plan = makePlan([
		...Array.from({ length: 10 }, (_, i) =>
			kanbanTask(`D${String(i + 1).padStart(2, '0')}`, {
				status: 'done',
				createdAt: new Date(Date.UTC(2027, 0, 1, 0, 0, i)).toISOString()
			})
		),
		kanbanTask('A', { createdAt: '2027-01-01T00:00:20.000Z' }),
		...Array.from({ length: 24 }, (_, i) =>
			kanbanTask(`T${String(i + 1).padStart(2, '0')}`, {
				createdAt: new Date(Date.UTC(2027, 0, 1, 0, 1, i)).toISOString()
			})
		)
	]);
	plan.remarks.push({
		id: 'scroll-notes',
		title: 'Scroll notes',
		bullets: Array.from({ length: 30 }, (_, i) => `Scroll note ${i + 1}`)
	});
	await load(page, plan);
	await expect(workspaceContent(page)).toHaveAttribute('data-layout', 'tabs');
	await expect
		.poll(() => workspaceContent(page).evaluate((el) => el.scrollHeight > el.clientHeight))
		.toBe(true);
	await expect(timelineHandle(page)).toHaveAttribute('aria-expanded', 'true');
	const fullIsland = await workspaceTabSize(page);
	expect(fullIsland.tab).toBe(40);

	await expect(column(page, 'todo').locator('[data-diagram-task="A"]')).toHaveCount(1);
	await action(page, 'A').click();
	const dialog = page.getByTestId('task-dialog');
	await expect(dialog).toBeVisible();
	await setTaskStatus(page, dialog, 'done');
	await expect(column(page, 'done').locator('[data-diagram-task="A"]')).toHaveCount(1);
	const monitor = await startTimelineIslandMonitor(page);
	let samples: Awaited<ReturnType<typeof monitor.stop>>;
	try {
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await expect(action(page, 'A')).toBeFocused();
		await expect.poll(() => strip(page).evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
		await expect.poll(() => vertical(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
		await expectKanbanFocusContained(action(page, 'A'));
		await expect(timelineHandle(page)).toHaveAttribute('aria-expanded', 'true');
		expect(await workspaceTabSize(page)).toEqual(fullIsland);
		await waitForAnimations(page.locator('#timeline'));
		await waitForAnimations(workspaceTabs(page));
		await waitForAnimations(board(page));
		await waitForFrames(page, 2);
		await expect
			.poll(() =>
				workspaceContent(page).evaluate(
					(root) =>
						root
							.getAnimations({ subtree: true })
							.filter(
								(animation) =>
									Number.isFinite(animation.effect?.getComputedTiming().endTime) &&
									animation.playState === 'running'
							).length
				)
			)
			.toBe(0);
	} finally {
		samples = await monitor.stop();
	}
	expect(samples.length).toBeGreaterThan(1);
	for (const sample of samples) {
		expect(sample).toEqual({ expanded: 'true', ...fullIsland });
	}
});

test('reveals an offscreen station target when keyboard focus reaches it', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await load(page, done300());
	await keyboardFocus(page, action(page, 'D150'));
	await vertical(page).evaluate((element) => (element.scrollTop = 0));
	// The station comes before the main action in Tab order.
	await page.keyboard.press('Shift+Tab');
	await expect(station(page, 'D150')).toBeFocused();
	await expect
		.poll(() => vertical(page).evaluate((element) => element.scrollTop))
		.toBeGreaterThan(0);
	await expect(station(page, 'D150')).toBeInViewport();
	await expect
		.poll(() =>
			board(page).evaluate((root) => {
				const station = root
					.querySelector('[data-diagram-station="D150"]')!
					.getBoundingClientRect();
				const heading = root
					.querySelector('[data-testid="kanban-heading"]')!
					.getBoundingClientRect();
				return station.top >= heading.bottom - 1;
			})
		)
		.toBe(true);
});

test('retains station focus across an undone column move and falls back after removal', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await load(page, makePlan([kanbanTask('A'), kanbanTask('B')]));
	await action(page, 'A').click();
	const dialog = page.getByTestId('task-dialog');
	await setTaskStatus(page, dialog, 'done');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await keyboardFocus(page, station(page, 'A'));
	await page.keyboard.press('ControlOrMeta+z');
	await expect(column(page, 'todo').locator('[data-diagram-task="A"]')).toHaveCount(1);
	await expect(station(page, 'A')).toBeFocused();
	await expect(station(page, 'A')).toBeInViewport();

	await action(page, 'A').click();
	await setTaskStatus(page, dialog, 'canceled');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(action(page, 'A')).toHaveCount(1);
	await keyboardFocus(page, station(page, 'A'));
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(action(page, 'A')).toHaveCount(0);
	await expect(page.getByTestId('diagram-view-kanban')).toBeFocused();
});

test('keeps the focused station clear of sticky headings after an animated undo', async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.setViewportSize({ width: 390, height: 844 });
	await load(page, makePlan([kanbanTask('A'), kanbanTask('B')]));
	await page.addStyleTag({ content: 'html { font-size: 32px !important; }' });
	await action(page, 'A').click();
	const dialog = page.getByTestId('task-dialog');
	await setTaskStatus(page, dialog, 'done');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await waitForAnimations(board(page));
	await keyboardFocus(page, station(page, 'A'));
	await expectKanbanFocusContained(station(page, 'A'));
	await page.keyboard.press('ControlOrMeta+z');
	await expect(column(page, 'todo').locator('[data-diagram-task="A"]')).toHaveCount(1);
	await waitForFrames(page, 2);
	await waitForAnimations(board(page));
	await waitForFrames(page, 2);
	await expect(station(page, 'A')).toBeFocused();
	await expectKanbanFocusContained(station(page, 'A'));
});

test('returns focus to the view choice when a removed card has no survivors in its column', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await load(
		page,
		makePlan([
			kanbanTask('U'),
			kanbanTask('A', { dependsOn: ['U'] }),
			kanbanTask('B', { dependsOn: ['A'] })
		])
	);
	await expect(column(page, 'blocked').locator('[data-diagram-task]')).toHaveCount(2);
	await action(page, 'A').click();
	const dialog = page.getByTestId('task-dialog');
	await setTaskStatus(page, dialog, 'canceled');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await page.keyboard.press('ControlOrMeta+z');
	await expect(action(page, 'A')).toHaveCount(1);
	await keyboardFocus(page, station(page, 'A'));
	await page.keyboard.press('ControlOrMeta+Shift+z');
	await expect(action(page, 'A')).toHaveCount(0);
	await expect(column(page, 'todo').locator('[data-diagram-task="B"]')).toHaveCount(1);
	await expect(page.getByTestId('diagram-view-kanban')).toBeFocused();
});

test('updates the connector as another card reorders its focused endpoint', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	await page.setViewportSize({ width: 1440, height: 1800 });
	await load(
		page,
		makePlan([kanbanTask('B'), kanbanTask('C'), kanbanTask('D', { dependsOn: ['C'] })])
	);
	await action(page, 'B').click();
	const dialog = page.getByTestId('task-dialog');
	await setTaskStatus(page, dialog, 'done');
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await keyboardFocus(page, action(page, 'D'));
	await keyboardFocus(page, station(page, 'C'));
	const line = board(page).getByTestId('kanban-dependency');
	await expect
		.poll(() =>
			board(page).evaluate((root) => {
				const stripRect = root
					.querySelector<HTMLElement>('[data-testid="kanban-strip"]')!
					.getBoundingClientRect();
				const scrollRect = root
					.querySelector<HTMLElement>('[data-testid="kanban-scroll"]')!
					.getBoundingClientRect();
				const heading = root
					.querySelector<HTMLElement>('[data-testid="kanban-heading"]')!
					.getBoundingClientRect();
				const left = Math.max(scrollRect.left, stripRect.left);
				const right = Math.min(scrollRect.right, stripRect.right);
				const top = Math.max(scrollRect.top, stripRect.top) + heading.height;
				const bottom = Math.min(scrollRect.bottom, stripRect.bottom);
				return ['C', 'D'].every((id) => {
					const box = root
						.querySelector<HTMLElement>(`[data-diagram-task="${id}"]`)!
						.getBoundingClientRect();
					const dot = root
						.querySelector<HTMLElement>(`[data-diagram-station="${id}"]`)!
						.getBoundingClientRect();
					return (
						box.left >= left - 1 &&
						box.right <= right + 1 &&
						box.top >= top - 1 &&
						box.bottom <= bottom + 1 &&
						dot.left >= left - 1 &&
						dot.right <= right + 1 &&
						dot.top >= top - 1 &&
						dot.bottom <= bottom + 1
					);
				});
			})
		)
		.toBe(true);
	await expect(line).toHaveCount(1);
	await expect(line).toHaveAttribute('data-from', 'C');
	await expect(line).toHaveAttribute('data-to', 'D');
	await page.keyboard.press('ControlOrMeta+z');
	await expect(column(page, 'todo').locator('[data-diagram-task="C"]')).toHaveCount(1);
	await waitForAnimations(board(page));
	await expect(station(page, 'C')).toBeFocused();
	await expect(line).toHaveCount(1);
	await expect(line).toHaveAttribute('data-from', 'C');
	await expect(line).toHaveAttribute('data-to', 'D');
	await expect
		.poll(() =>
			line.evaluate((node) => {
				const path = node as SVGPathElement;
				const matrix = path.getScreenCTM()!;
				return ['C', 'D'].map((id, i) => {
					const point = path.getPointAtLength(i === 0 ? 0 : path.getTotalLength());
					const screen = new DOMPoint(point.x, point.y).matrixTransform(matrix);
					const dot = document
						.querySelector<HTMLElement>(`[data-testid="kanban"] [data-diagram-station="${id}"]`)!
						.getBoundingClientRect();
					const gap =
						Math.hypot(screen.x - dot.left - dot.width / 2, screen.y - dot.top - dot.height / 2) -
						dot.width / 2;
					return gap >= 1 && gap <= 2;
				});
			})
		)
		.toEqual([true, true]);
	await expect(line).toHaveAttribute('d', /[Cc]/);
});

test('keeps Kanban, dialog edits and Preview available after an offline reload', async ({
	page,
	context
}) => {
	await load(page, isolatedParent());
	await waitForOfflineReady(page);
	try {
		await context.setOffline(true);
		await page.reload();
		await expectView(page, 'kanban');
		const toggle = card(page, 'P').getByTestId('kanban-subtasks-toggle');
		await toggle.click();
		const band = board(page).getByRole('group', { name: 'Subtasks of P' });
		await expect(band.getByTestId('kanban-card')).toHaveCount(2);
		await expect(card(page, 'C1')).toBeVisible();
		await expect(card(page, 'C2')).toBeVisible();
		await expect(board(page).getByTestId('kanban-family-line')).toHaveCount(2);
		await action(page, 'C1').click();
		const dialog = page.getByTestId('task-dialog');
		await expect(dialog).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		await expect(action(page, 'C1')).toBeFocused();
		await action(page, 'U').click();
		await expect(dialog).toBeVisible();
		await setTaskStatus(page, dialog, 'done');
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		const preview = await openPreview(page);
		await preview.getByTestId('print-diagram-kanban').click();
		await preview.getByTestId('print-subtasks').click();
		const fragments = preview.locator('[data-fragment="kanban-scene"]');
		await expect(
			fragments.getByTestId('sheet-kanban-band-caption').filter({ visible: true })
		).toHaveText('Subtasks of P');
		await expect(fragments.locator('[data-task-id="C1"], [data-task-id="C2"]')).toHaveCount(2);
		await expectNoPaperLines(fragments);
		await expect.poll(async () => (await storedViewer(page)).printDiagrams).toContain('kanban');
		await expect.poll(async () => (await storedViewer(page)).printSubtasks).toBe(true);
		const printDiagrams = (await storedViewer(page)).printDiagrams;
		await page.keyboard.press('Escape');
		await page.reload();
		await expectView(page, 'kanban');
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await expect(board(page).getByRole('group', { name: 'Subtasks of P' })).toHaveCount(0);
		await expectCounts(page, [0, 1, 0, 1]);
		const viewer = await storedViewer(page);
		expect(viewer.diagramView).toBe('kanban');
		expect(viewer.printDiagrams).toEqual(printDiagrams);
		expect(viewer.printSubtasks).toBe(true);
	} finally {
		await context.setOffline(false);
	}
});

test.describe('coarse pointer band control', () => {
	test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
	test('a touch tap toggles the band without opening details or a route', async ({ page }) => {
		await load(page, isolatedParent());
		const show = card(page, 'P').getByRole('button', { name: 'Show subtasks of P (2)' });
		await show.tap();
		await expect(
			card(page, 'P').getByRole('button', { name: 'Hide subtasks of P' })
		).toHaveAttribute('aria-expanded', 'true');
		await expect(page.getByTestId('task-dialog')).toHaveCount(0);
		await expect.poll(() => routeEdges(page)).toEqual([]);
		await card(page, 'P').getByRole('button', { name: 'Hide subtasks of P' }).tap();
		await expect(show).toHaveAttribute('aria-expanded', 'false');
	});
});

test('keeps a visible band boundary in light, dark and forced colors', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
	await load(page, isolatedParent());
	const toggle = card(page, 'P').getByRole('button', { name: 'Show subtasks of P (2)' });
	const id = await toggle.getAttribute('aria-controls');
	await toggle.click();
	const band = page.locator(`[id="${id}"]`);
	await expect(band.getByRole('group', { name: 'Subtasks of P' })).toBeVisible();
	for (const colorScheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
		const boundaries = await band.evaluate((element) => {
			const style = getComputedStyle(element);
			const board = element.closest('[data-testid="kanban"]')!;
			const context = document.createElement('canvas').getContext('2d')!;
			const luminance = (color: string) => {
				context.clearRect(0, 0, 1, 1);
				context.fillStyle = color;
				context.fillRect(0, 0, 1, 1);
				const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
				const linear = (value: number) => {
					const channel = value / 255;
					return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
				};
				return {
					value: 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue),
					alpha
				};
			};
			const fill = luminance(style.backgroundColor);
			const ground = luminance(getComputedStyle(board).backgroundColor);
			const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
			return (['Top', 'Bottom'] as const).map((edge) => {
				const border = luminance(style[`border${edge}Color`]);
				return {
					edge,
					width: parseFloat(style[`border${edge}Width`]),
					style: style[`border${edge}Style`],
					opaque: border.alpha === 255 && fill.alpha === 255 && ground.alpha === 255,
					fillContrast: contrast(border.value, fill.value),
					groundContrast: contrast(border.value, ground.value)
				};
			});
		});
		for (const boundary of boundaries) {
			const description = `${colorScheme} ${boundary.edge.toLowerCase()} border`;
			expect(boundary.width, description).toBeGreaterThan(0);
			expect(boundary.style, description).not.toBe('none');
			expect(boundary.opaque, description).toBe(true);
			expect(boundary.fillContrast, `${description} against band fill`).toBeGreaterThanOrEqual(3);
			expect(
				boundary.groundContrast,
				`${description} against board background`
			).toBeGreaterThanOrEqual(3);
		}
	}
	const colors = await band.evaluate((element) => {
		const probe = document.createElement('div');
		probe.style.backgroundColor = 'var(--muted)';
		element.append(probe);
		const result = {
			band: getComputedStyle(element).backgroundColor,
			muted: getComputedStyle(probe).backgroundColor
		};
		probe.remove();
		return result;
	});
	expect(colors.band).toBe(colors.muted);
	await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
	const border = await band.evaluate((element) => {
		const style = getComputedStyle(element);
		const probe = document.createElement('div');
		probe.style.color = 'CanvasText';
		element.append(probe);
		const result = {
			width: parseFloat(style.borderTopWidth),
			color: style.borderTopColor,
			canvasText: getComputedStyle(probe).color
		};
		probe.remove();
		return result;
	});
	expect(border.width).toBeGreaterThan(0);
	expect(border.color).toBe(border.canvasText);
});

test('paper cards use fixed inline slots and retain accessible family and child context', async ({
	page
}) => {
	const plan = makePlan([
		kanbanTask('P', {
			title: 'Parent with a full description',
			owners: ['Alexandria Montgomery', 'Benjamin Fitzgerald'],
			start: '2027-01-03',
			end: '2027-02-14'
		}),
		kanbanTask('C', { parentId: 'P', title: 'Canceled child', status: 'canceled' }),
		kanbanTask('A', { parentId: 'P', title: 'Active child', owners: ['Ada'] })
	]);
	await load(page, plan);
	const preview = await kanbanPreview(page);
	const detail = preview.getByTestId('print-subtasks');
	if ((await detail.getAttribute('aria-checked')) === 'true') await detail.click();
	const fragments = preview.locator('[data-fragment="kanban-scene"]');
	await expect(fragments.getByTestId('sheet-kanban-band')).toHaveCount(0);
	await expectNoPaperLines(fragments);
	await expect(fragments.locator('[data-task-id="C"]')).toHaveCount(0);
	const parent = fragments.locator('[data-testid="sheet-kanban-card"][data-task-id="P"]');
	await expect(parent).toHaveAccessibleName('Parent with a full description');
	await expect(parent).toHaveAccessibleDescription(/Alexandria Montgomery.*Benjamin Fitzgerald/);
	await expect(parent).toHaveAccessibleDescription(/Jan 3.*Feb 14/);
	await expect(parent).toHaveAccessibleDescription(/Ready\. Subtasks ready: 1/i);
	await expect(parent).toHaveAccessibleDescription(/1 ready.*1 canceled/i);
	await expect(parent).toHaveAccessibleDescription(/s1.*Todo/i);
	expect(await visibleKanbanSummaries(fragments)).toBe(0);
	const description = parent.locator('.accessible-description');
	await description.evaluate((node) => {
		node.style.cssText = 'position: static; width: auto; height: auto; clip-path: none';
	});
	expect(await visibleKanbanSummaries(fragments)).toBe(1);
	await description.evaluate((node) => node.removeAttribute('style'));
	await detail.click();
	await expect(fragments.getByTestId('sheet-kanban-band-caption')).toHaveText(
		'Subtasks of Parent with a full description'
	);
	await expectNoPaperLines(fragments);
	const child = fragments.locator('[data-testid="sheet-kanban-card"][data-task-id="C"]');
	await expect(child).toHaveAccessibleName('Canceled child');
	await expect(child).toHaveAccessibleDescription(/Parent with a full description/);
	await expect(child).toHaveAccessibleDescription(/Canceled, in the Done column/);
	await expect(child.getByTestId('sheet-kanban-card-title')).toHaveCSS(
		'text-decoration-line',
		/line-through/
	);
	await expect(child.locator('xpath=ancestor::*[@data-column="done"]')).toHaveCount(1);
	for (const fontSize of ['16px', '32px']) {
		await page.locator('html').evaluate((node, size) => {
			node.style.fontSize = size;
		}, fontSize);
		await expect
			.poll(() =>
				fragments.getByTestId('sheet-kanban-card').evaluateAll(
					(cards) =>
						cards.length === 3 &&
						cards.every((card) => {
							const style = getComputedStyle(card);
							const title = card.querySelector('[data-testid="sheet-kanban-card-title"]');
							const icon = card.querySelector('svg[viewBox="0 0 24 24"]');
							if (!title || !icon) return false;
							const titleBox = title.getBoundingClientRect();
							const iconBox = icon.getBoundingClientRect();
							return (
								Math.abs(card.getBoundingClientRect().height - 75) < 0.5 &&
								parseFloat(style.paddingTop) === 6 &&
								parseFloat(style.borderTopWidth) === 1 &&
								getComputedStyle(title).fontSize === '11px' &&
								Math.abs(parseFloat(getComputedStyle(title).lineHeight) - 14.85) < 0.1 &&
								Math.abs(iconBox.width - 12) < 0.5 &&
								Math.abs(iconBox.height - 12) < 0.5 &&
								iconBox.top < titleBox.bottom &&
								iconBox.bottom > titleBox.top
							);
						})
				)
			)
			.toBe(true);
	}
});

test('paper bands paginate whole rows with captions and unchanged measured heights', async ({
	page
}) => {
	const children = Array.from({ length: 35 }, (_, i) =>
		kanbanTask(`C${i}`, {
			parentId: 'P',
			title: `Child ${i}`,
			createdAt: new Date(Date.UTC(2027, 0, 1, 0, 0, i)).toISOString()
		})
	);
	const plan = makePlan([
		kanbanTask('P', {
			title: 'A long parent title that wraps the printed band caption across several lines'
		}),
		...children,
		kanbanTask('Q', { title: 'Second parent' }),
		kanbanTask('Q1', { parentId: 'Q', status: 'in_progress' }),
		kanbanTask('R', { title: 'Later row' })
	]);
	await load(page, plan);
	const preview = await kanbanPreview(page);
	const detail = preview.getByTestId('print-subtasks');
	if ((await detail.getAttribute('aria-checked')) !== 'true') await detail.click();
	for (const size of ['a4', 'letter']) {
		await preview.getByTestId(`paper-${size}`).click();
		await expect(preview.getByTestId('sheets')).toHaveAttribute('data-paper', size);
		const fragments = preview.locator('[data-fragment="kanban-scene"]');
		await expect.poll(() => fragments.count()).toBeGreaterThan(1);
		await expect
			.poll(() =>
				fragments
					.getByTestId('sheet-kanban-card')
					.evaluateAll((cards) => cards.map((card) => card.getAttribute('data-task-id')).sort())
			)
			.toEqual(plan.tasks.map((task) => task.id).sort());
		await expectPaperGeometry(page);
		await expect
			.poll(() =>
				fragments.evaluateAll((parts) =>
					parts.every((part) => {
						const bands = [
							...part.querySelectorAll<HTMLElement>('[data-testid="sheet-kanban-band"]')
						];
						const items = [
							...part.querySelectorAll<HTMLElement>('[data-testid="sheet-kanban-item"]')
						];
						return (
							items.every((item) => {
								const measured = document.querySelector(
									`[data-sheet-measurer] [data-testid="sheet-kanban-item"][data-item="${item.dataset.item}"]`
								);
								return (
									!!measured &&
									Math.abs(
										measured.getBoundingClientRect().height - item.getBoundingClientRect().height
									) <= 1
								);
							}) &&
							bands.every((band) => {
								const caption = band.querySelector<HTMLElement>(
									'[data-testid="sheet-kanban-band-caption"]'
								);
								return (
									!!caption &&
									!!caption.textContent?.includes('Subtasks of') &&
									caption.getBoundingClientRect().height >= 12.6 &&
									getComputedStyle(caption).fontSize === '9px' &&
									getComputedStyle(band).backgroundColor !== 'rgba(0, 0, 0, 0)' &&
									getComputedStyle(band).printColorAdjust === 'exact'
								);
							})
						);
					})
				)
			)
			.toBe(true);
		await expect(
			fragments.locator('[data-testid="sheet-kanban-band"][data-parent-id="P"]')
		).not.toHaveCount(1);
		let parentFragments = 0;
		let hiddenCaptions = 0;
		for (const fragment of await fragments.all()) {
			const seenParents = new Set<string>();
			for (const band of await fragment.getByTestId('sheet-kanban-band').all()) {
				const parentId = (await band.getAttribute('data-parent-id'))!;
				const caption = band.getByTestId('sheet-kanban-band-caption');
				if (seenParents.has(parentId)) {
					await expect(caption).not.toBeVisible();
					hiddenCaptions++;
				} else {
					await expect(caption).toBeVisible();
					seenParents.add(parentId);
					if (parentId === 'P') parentFragments++;
				}
			}
		}
		expect(parentFragments).toBeGreaterThan(1);
		expect(hiddenCaptions).toBeGreaterThan(0);
	}
});

test('a first band row can start on the next sheet', async ({ page }) => {
	// Paper rows have fixed heights. With one plain card row before six parents, the sheet break
	// falls between a parent row and its band. Change this offset if the paper metrics change.
	const tasks = [
		kanbanTask('T0', { title: 'Plain 0' }),
		...Array.from({ length: 6 }, (_, i) => [
			kanbanTask(`P${i}`, { title: `Parent ${i}` }),
			kanbanTask(`C${i}`, { parentId: `P${i}`, title: `Child ${i}` })
		]).flat()
	];
	await load(page, makePlan(tasks));
	const preview = await kanbanPreview(page);
	const detail = preview.getByTestId('print-subtasks');
	if ((await detail.getAttribute('aria-checked')) !== 'true') await detail.click();
	const fragments = preview.locator('[data-fragment="kanban-scene"]');
	await expect.poll(() => fragments.count()).toBeGreaterThan(1);
	await expect
		.poll(() =>
			fragments.evaluateAll((parts) => {
				for (let i = 1; i < parts.length; i++) {
					const item = parts[i].querySelector<HTMLElement>('[data-testid="sheet-kanban-item"]');
					if (item?.dataset.kind !== 'band-row') continue;
					const band = item.querySelector<HTMLElement>('[data-testid="sheet-kanban-band"]');
					const parentId = band?.dataset.parentId;
					const parent = parts[i - 1].querySelector<HTMLElement>(
						`[data-testid="sheet-kanban-card"][data-task-id="${parentId}"]`
					);
					if (!band || !parent || !parentId) continue;
					const previousItems = parts[i - 1].querySelectorAll('[data-testid="sheet-kanban-item"]');
					const caption = band.querySelector('[data-testid="sheet-kanban-band-caption"]');
					const child = band.querySelector('[data-testid="sheet-kanban-card"]');
					const fill = getComputedStyle(band).backgroundColor;
					const canvas = document.createElement('canvas');
					const context = canvas.getContext('2d')!;
					context.fillStyle = fill;
					context.fillRect(0, 0, 1, 1);
					const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
					return (
						!!previousItems[previousItems.length - 1]?.contains(parent) &&
						!!caption?.textContent?.includes(band.dataset.parentTitle ?? 'missing parent') &&
						!!child &&
						!!band
							.getAttribute('aria-label')
							?.includes(band.dataset.parentTitle ?? 'missing parent') &&
						alpha === 255 &&
						Math.abs(red - green) <= 2 &&
						Math.abs(green - blue) <= 2 &&
						red < 255
					);
				}
				return false;
			})
		)
		.toBe(true);
	const continuationIndex = await fragments.evaluateAll((parts) =>
		parts.findIndex((part, i) => {
			if (i === 0) return false;
			const first = part.querySelector<HTMLElement>('[data-testid="sheet-kanban-item"]');
			const band = first?.querySelector<HTMLElement>('[data-testid="sheet-kanban-band"]');
			const previousItems = parts[i - 1].querySelectorAll('[data-testid="sheet-kanban-item"]');
			const parent = parts[i - 1].querySelector(
				`[data-testid="sheet-kanban-card"][data-task-id="${band?.dataset.parentId}"]`
			);
			return !!parent && !!previousItems[previousItems.length - 1]?.contains(parent);
		})
	);
	expect(continuationIndex).toBeGreaterThan(0);
	const continuationCaption = fragments
		.nth(continuationIndex)
		.getByTestId('sheet-kanban-item')
		.first()
		.getByTestId('sheet-kanban-band-caption');
	await expect(continuationCaption).toBeVisible();
});

test('paper band fill requests exact color in print media', async ({ page }) => {
	await load(page, isolatedParent());
	const preview = await kanbanPreview(page);
	const detail = preview.getByTestId('print-subtasks');
	if ((await detail.getAttribute('aria-checked')) !== 'true') await detail.click();
	await expect(preview.getByTestId('sheet-kanban-band')).not.toHaveCount(0);
	await page.emulateMedia({ media: 'print' });
	const bands = preview.getByTestId('sheet-kanban-band');
	for (const band of await bands.all()) {
		await expect(band).toHaveCSS('print-color-adjust', 'exact');
		await expect(band).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	}
});
