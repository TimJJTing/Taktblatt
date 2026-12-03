<script lang="ts">
	import type { HTMLAttributes } from 'svelte/elements';
	import { stageColorVar, stagePaperColor } from '#lib/components/plan/colors.ts';
	import { STAGE_BADGE_TEXT, type StageColor } from '#lib/domain/palette.ts';
	import { motionDuration } from '#lib/motion.ts';
	import { cn } from '#lib/utils.ts';

	interface Props extends Omit<HTMLAttributes<HTMLElement>, 'color'> {
		color: StageColor;
		/** The caller supplies the localized stage label. */
		label: string;
		/** Static paper output. Colors stay light. */
		still?: boolean;
		/** Render a button when the badge is a control. */
		as?: 'span' | 'button';
	}

	let {
		color,
		label,
		still = false,
		as = 'span',
		class: className,
		...restProps
	}: Props = $props();
</script>

<svelte:element
	this={as}
	type={as === 'button' ? 'button' : undefined}
	{...restProps}
	class={cn(
		'stage-badge inline-flex shrink-0 items-center justify-center rounded-sm px-1.5 py-0.5 text-xs font-semibold tabular-nums',
		className
	)}
	class:still
	style:background-color={still ? stagePaperColor(color) : stageColorVar(color)}
	style:color={still
		? STAGE_BADGE_TEXT.light
		: `light-dark(${STAGE_BADGE_TEXT.light}, ${STAGE_BADGE_TEXT.dark})`}
	style:transition-duration={`${still ? 0 : motionDuration(150)}ms`}
>
	{label}
</svelte:element>

<style>
	.stage-badge {
		transition-property: color, background-color;
	}
	.stage-badge:where(button) {
		transition-property: color, background-color, box-shadow;
	}
	.still {
		transition: none;
	}
	/* The global reduced-motion rule keeps a 0.01 ms transition. Remove it here, so a
	   color or side change applies in the same frame. */
	@media (prefers-reduced-motion: reduce) {
		.stage-badge {
			transition: none;
		}
	}
</style>
