<!--
	The Work plan stage badge opens the curated color palette.
	A color that another stage uses has a warning ring.
-->
<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import { mergeProps } from 'bits-ui';
	import Hint from '#lib/components/app/Hint.svelte';
	import StageBadge from '#lib/components/diagram/StageBadge.svelte';
	import { focusRadio, radioGroupIndex } from '#lib/browser/keyboard.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import { STAGE_COLOR_KEYS, type StageColor } from '#lib/domain/palette.ts';
	import { motionDuration } from '#lib/motion.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.ts';
	import { colorName, stageColorVar } from './colors.ts';

	interface Props {
		value: StageColor;
		number: number;
		/** Colors of the other stages. */
		used: readonly StageColor[];
		onChange: (color: StageColor) => void;
	}

	let { value, number, used, onChange }: Props = $props();
	let open = $state(false);
	let group = $state<HTMLDivElement | null>(null);
	let focusedColor = $state<StageColor | null>(null);

	function onOpenChange(next: boolean) {
		focusedColor = value;
		open = next;
	}

	function onKeydown(event: KeyboardEvent, key: StageColor) {
		const next = radioGroupIndex(event, STAGE_COLOR_KEYS.indexOf(key), STAGE_COLOR_KEYS.length);
		if (next === null) return;
		event.preventDefault();
		focusedColor = STAGE_COLOR_KEYS[next];
		onChange(focusedColor);
		focusRadio(group, next);
	}
	const duplicate = $derived(used.includes(value));
	const label = $derived(m.stage_badge({ n: number }));
</script>

<Popover.Root {open} {onOpenChange}>
	<Popover.Trigger>
		{#snippet child({ props })}
			<StageBadge
				{...props}
				as="button"
				color={value}
				{label}
				class={cn(
					"relative cursor-pointer ring-offset-background outline-none after:absolute after:-inset-0.5 after:content-[''] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
					duplicate
						? 'ring-2 ring-warning ring-offset-1 hover:ring-offset-2'
						: 'hover:ring-1 hover:ring-ring'
				)}
				aria-label={m.label_qualifier({
					name: label,
					qualifier: m.stage_color({ color: colorName(value) })
				})}
				data-testid="stage-color"
			/>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content
		class="w-auto p-2"
		align="start"
		onOpenAutoFocus={(event) => {
			event.preventDefault();
			group?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true });
		}}
	>
		<div
			bind:this={group}
			class="grid grid-cols-4 gap-1.5"
			role="radiogroup"
			aria-label={m.stage_color({ color: '' })}
		>
			{#each STAGE_COLOR_KEYS as key (key)}
				{@const name = used.includes(key)
					? m.label_qualifier({ name: colorName(key), qualifier: m.stage_color_in_use() })
					: colorName(key)}
				<Hint text={name}>
					{#snippet child({ props })}
						<button
							{...mergeProps(props, {
								onclick: () => {
									onChange(key);
									open = false;
								},
								onkeydown: (event: KeyboardEvent) => onKeydown(event, key)
							})}
							type="button"
							role="radio"
							tabindex={key === (focusedColor ?? value) ? 0 : -1}
							aria-checked={key === value}
							aria-label={name}
							class="relative flex size-7 items-center justify-center rounded-md transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
							style:transition-duration={`${motionDuration(150)}ms`}
							style="background: {stageColorVar(key)}"
						>
							{#if key === value}<CheckIcon class="size-4 text-white" aria-hidden="true" />{/if}
							{#if used.includes(key) && key !== value}
								<span
									class="absolute -top-0.5 -right-0.5 size-2 rounded-full border border-background bg-warning"
									aria-hidden="true"
								></span>
							{/if}
						</button>
					{/snippet}
				</Hint>
			{/each}
		</div>
		{#if duplicate}
			<p class="mt-2 max-w-44 text-xs text-muted-foreground">{m.stage_color_in_use()}</p>
		{/if}
	</Popover.Content>
</Popover.Root>
