<!--
	The task modal. It shows all fields of a task, plus Stage, Parent, Note and Dependencies.
	Each field saves on blur. Esc closes the modal. The caller supplies the focus return target.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { overlayScrollbarInside } from '#lib/components/app/overlay-scrollbar.ts';
	import DateRangeField from '#lib/components/edit/DateRangeField.svelte';
	import InlineText from '#lib/components/edit/InlineText.svelte';
	import OwnerField from '#lib/components/edit/OwnerField.svelte';
	import ReadyDot from '#lib/components/edit/ReadyDot.svelte';
	import DeleteConfirm from '#lib/components/app/DeleteConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import TaskStatusSelect from '#lib/components/task/TaskStatusSelect.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import {
		deleteImpact,
		isValidMoveTarget,
		moveConflicts,
		type MoveConflicts,
		type MoveTarget
	} from '#lib/domain/dependencies.ts';
	import { formatRangeDisplay } from '#lib/domain/format.ts';
	import { squashSubtasks, subtaskFloor } from '#lib/domain/derive.ts';
	import { uiIntl } from '#lib/ui-language.ts';
	import { allOwners } from '#lib/domain/owners.ts';
	import { m } from '#lib/paraglide/messages.js';
	import {
		addTask,
		moveTask,
		removeTasks,
		renameOwnerEverywhere,
		updateTask
	} from '#lib/state/commands.ts';
	import { getEditing } from '#lib/state/editing.svelte.ts';
	import { getViewer } from '#lib/state/viewer.svelte.ts';
	import { getWorkspace } from '#lib/state/workspace.svelte.ts';
	import DependencyPicker from './DependencyPicker.svelte';
	import MoveConflictDialog from './MoveConflictDialog.svelte';
	import NoteEditor from './NoteEditor.svelte';

	const ws = getWorkspace();
	const editing = getEditing();
	const viewer = getViewer();
	let pendingSubtask = $state<{ stageId: string; parentId: string } | null>(null);

	const task = $derived(
		editing.detailsTaskId ? ws.index.byId.get(editing.detailsTaskId) : undefined
	);
	const open = $derived(task !== undefined);
	const children = $derived(task ? (ws.index.children.get(task.id) ?? []) : []);
	const isParent = $derived(children.length > 0);
	const subtaskValues = $derived(isParent ? squashSubtasks(children) : undefined);
	const taskState = $derived(task ? ws.index.state.get(task.id) : undefined);
	const eff = $derived(taskState?.eff ?? null);
	const locale = uiIntl();
	const titleText = $derived(task?.title || m.task_untitled());
	const ownerSuggestions = $derived(
		allOwners(
			ws.plan.tasks.map((t) => t.owners),
			locale
		)
	);
	const stageNumber = (id: string) => ws.plan.stages.findIndex((s) => s.id === id) + 1;
	const stageName = (id: string) => {
		const stage = ws.plan.stages.find((s) => s.id === id);
		return m.label_qualifier({
			name: m.stage_label({ n: stageNumber(id) }),
			qualifier: stage?.title || m.stage_title_placeholder({ n: stageNumber(id) })
		});
	};
	const parentOptions = $derived(
		task
			? ws.plan.tasks.filter(
					(t) =>
						t.id !== task.id &&
						isValidMoveTarget(ws.plan, task.id, { stageId: task.stageId, parentId: t.id })
				)
			: []
	);

	let confirmDelete = $state(false);
	const impact = $derived(task && confirmDelete ? deleteImpact(ws.plan, [task.id]) : null);

	let pendingMove = $state<{ target: MoveTarget; conflicts: MoveConflicts } | null>(null);

	function close() {
		editing.detailsTaskId = null;
	}

	async function returnFocus(event: Event) {
		event.preventDefault();
		const resolve = editing.detailsReturnResolver;
		const from = editing.detailsReturnFocus;
		editing.detailsReturnResolver = null;
		// Let both the task dialog and its delete confirmation release their focus scopes.
		await tick();
		if (open) return;
		if (pendingSubtask) {
			const { stageId, parentId } = pendingSubtask;
			pendingSubtask = null;
			viewer.setExpanded(ws.plan.id, parentId, true);
			editing.newTaskId = addTask(ws, stageId, { parentId });
			return;
		}
		const target = resolve ? resolve() : from;
		target?.focus({ preventScroll: !!resolve });
	}

	function requestMove(target: MoveTarget) {
		if (!task) return;
		const conflicts = moveConflicts(ws.plan, task.id, target);
		if (conflicts.fixes.length) {
			pendingMove = { target, conflicts };
			return;
		}
		moveTask(ws, task.id, { target, fixes: [] });
	}

	function confirmMove() {
		if (task && pendingMove)
			moveTask(ws, task.id, {
				target: pendingMove.target,
				fixes: pendingMove.conflicts.fixes
			});
		pendingMove = null;
	}

	function deleteTask() {
		if (!task) return;
		confirmDelete = false;
		const id = task.id;
		close();
		removeTasks(ws, [id]);
	}
</script>

<Dialog.Root {open} onOpenChange={(o) => !o && close()}>
	<Dialog.Content
		{@attach overlayScrollbarInside}
		class="max-h-[90vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-xl"
		onCloseAutoFocus={returnFocus}
		data-testid="task-dialog"
	>
		{#if task && eff}
			<Dialog.Header>
				<Dialog.Title class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
					{task.parentId ? m.modal_title_subtask() : m.modal_title_task()}
				</Dialog.Title>
				<Dialog.Description class="sr-only">{titleText}</Dialog.Description>
			</Dialog.Header>

			<div class="-mt-2 flex items-center gap-2">
				<TaskStatusSelect
					status={eff.status}
					task={titleText}
					disabled={isParent}
					onChange={(status) => updateTask(ws, task.id, { status })}
				/>
				<div class="min-w-0 flex-1 text-lg font-semibold">
					<InlineText
						value={task.title}
						label={m.field_title()}
						placeholder={m.task_title_placeholder()}
						onCommit={(title) => updateTask(ws, task.id, { title })}
						testId="dialog-title"
					/>
				</div>
			</div>

			<dl
				class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2.5 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]"
			>
				<dt class="text-muted-foreground">{m.column_deliverable()}</dt>
				<dd>
					<InlineText
						value={task.deliverable}
						label={m.column_deliverable()}
						placeholder="–"
						onCommit={(deliverable) => updateTask(ws, task.id, { deliverable })}
					/>
				</dd>

				<dt class="text-muted-foreground">{m.field_range()}</dt>
				<dd>
					<DateRangeField
						floor={subtaskFloor(children)}
						start={task.start}
						end={task.end}
						label={m.field_range()}
						onCommit={(range) => updateTask(ws, task.id, range)}
					>
						{#snippet trigger({ props })}
							<button
								{...props}
								type="button"
								class="rounded-sm px-1.5 py-0.5 text-left tabular-nums hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
								data-testid="dialog-range"
							>
								{#if task.start || task.end}
									{formatRangeDisplay(task.start, task.end, locale)}
								{:else}
									<span class="text-muted-foreground">{m.target_empty()}</span>
								{/if}
							</button>
						{/snippet}
					</DateRangeField>
				</dd>

				<dt class="text-muted-foreground">{m.column_owner()}</dt>
				<dd>
					<OwnerField
						locked={subtaskValues?.owners}
						owners={task.owners}
						suggestions={ownerSuggestions}
						label={m.column_owner()}
						onChange={(owners) => updateTask(ws, task.id, { owners })}
						onRename={(from, to) => renameOwnerEverywhere(ws, from, to)}
					/>
				</dd>

				<dt class="text-muted-foreground">{m.field_stage()}</dt>
				<dd>
					{#if task.parentId === null}
						<Select.Root
							type="single"
							value={task.stageId}
							onValueChange={(stageId) => stageId && requestMove({ stageId, parentId: null })}
						>
							<Select.Trigger
								size="sm"
								class="max-w-full"
								aria-label={m.field_stage()}
								data-testid="dialog-stage"
							>
								<span class="truncate">{stageName(task.stageId)}</span>
							</Select.Trigger>
							<Select.Content>
								{#each ws.plan.stages as stage (stage.id)}
									<Select.Item value={stage.id} label={stageName(stage.id)}>
										{stageName(stage.id)}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					{:else}
						<span class="px-1.5">{stageName(task.stageId)}</span>
					{/if}
				</dd>

				<dt class="text-muted-foreground">{m.field_parent()}</dt>
				<dd>
					{#if isParent}
						<span class="px-1.5 text-muted-foreground">{m.field_parent_locked()}</span>
					{:else}
						<Select.Root
							type="single"
							value={task.parentId ?? ''}
							onValueChange={(parentId) =>
								requestMove({ stageId: task.stageId, parentId: parentId || null })}
						>
							<Select.Trigger
								size="sm"
								class="max-w-full"
								aria-label={m.field_parent()}
								data-testid="dialog-parent"
							>
								<span class="truncate">
									{task.parentId
										? ws.index.byId.get(task.parentId)?.title || m.task_untitled()
										: m.field_parent_none()}
								</span>
							</Select.Trigger>
							<Select.Content>
								<Select.Item value="" label={m.field_parent_none()}>
									{m.field_parent_none()}
								</Select.Item>
								{#each parentOptions as option (option.id)}
									<Select.Item value={option.id} label={option.title || m.task_untitled()}>
										{option.title || m.task_untitled()}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					{/if}
				</dd>
			</dl>

			<section class="flex flex-col gap-1.5">
				<h3 class="text-sm text-muted-foreground">{m.field_note()}</h3>
				<NoteEditor
					note={task.note}
					tasks={ws.plan.tasks}
					selfId={task.id}
					onCommit={(note) => updateTask(ws, task.id, { note })}
				/>
			</section>

			<section class="flex flex-col gap-1.5">
				<h3 class="flex items-center gap-2 text-sm text-muted-foreground">
					{m.field_dependencies()}
					<ReadyDot readiness={taskState?.readiness ?? { kind: 'inactive' }} />
				</h3>
				<DependencyPicker {task} />
			</section>

			<Dialog.Footer class="mt-2 sm:justify-between">
				<Button
					variant="ghost"
					class="text-destructive hover:text-destructive"
					onclick={() => (confirmDelete = true)}
				>
					{m.task_delete()}
				</Button>
				<div class="flex justify-end gap-2">
					{#if task.parentId === null}
						<Button
							variant="outline"
							onclick={() => {
								pendingSubtask = { stageId: task.stageId, parentId: task.id };
								close();
							}}
						>
							{m.task_add_subtask()}
						</Button>
					{/if}
					<Button onclick={close} data-testid="dialog-ok">{m.action_ok()}</Button>
				</div>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<DeleteConfirm
	bind:open={confirmDelete}
	title={m.task_delete_title({ task: titleText })}
	body={m.task_delete_body({
		subtasks: impact?.subtasks ?? 0,
		dependents: impact?.dependents ?? 0
	})}
	onConfirm={deleteTask}
/>

{#if pendingMove}
	<MoveConflictDialog
		open
		taskTitle={titleText}
		conflicts={pendingMove.conflicts}
		onConfirm={confirmMove}
		onCancel={() => (pendingMove = null)}
	/>
{/if}
