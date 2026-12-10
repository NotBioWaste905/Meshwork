<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { session } from '$lib/session.svelte';
	import { spaces } from '$lib/space.svelte';
	import Avatar from './Avatar.svelte';

	let path = $derived(page.url.pathname);
	let onGraphs = $derived(path.startsWith('/graph'));
	let onActors = $derived(path.startsWith('/actors'));
	let onSpaces = $derived(path.startsWith('/spaces'));
	let onMe = $derived(path === '/me');

	let open = $state(false);
	let root = $state<HTMLDivElement>();
	let mark = $derived((spaces.current?.name ?? 'Space').trim().slice(0, 1).toUpperCase() || '·');

	const item = 'flex size-11 items-center justify-center rounded-[10px]';

	onMount(() => {
		spaces.load();
	});

	// The opening click must not also close the panel, so the listener is attached afterwards.
	$effect(() => {
		if (!open) return;
		const close = (event: MouseEvent) => {
			if (root && !root.contains(event.target as Node)) open = false;
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') open = false;
		};
		const id = setTimeout(() => document.addEventListener('click', close), 0);
		document.addEventListener('keydown', onKey);
		return () => {
			clearTimeout(id);
			document.removeEventListener('click', close);
			document.removeEventListener('keydown', onKey);
		};
	});

	function choose(id: string) {
		spaces.select(id);
		open = false;
	}
</script>

<nav
	aria-label="Primary"
	class="bg-rail sticky top-0 z-30 box-border flex h-screen w-16 flex-none flex-col items-center gap-2 py-4"
>
	<a
		href="/graphs"
		aria-label="Meshwork home"
		class="bg-accent mb-4 flex size-9 items-center justify-center rounded-[10px]"
	>
		<svg
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="#fff"
			stroke-width="2"
			stroke-linecap="round"
			aria-hidden="true"
		>
			<circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle
				cx="18"
				cy="18"
				r="2.5"
			/>
			<path d="M8.3 11l7.4-4M8.3 13l7.4 4" />
		</svg>
	</a>
	<div class="relative mb-2" bind:this={root}>
		<button
			type="button"
			aria-label={spaces.current ? `Space: ${spaces.current.name}` : 'Choose a space'}
			aria-haspopup="dialog"
			aria-expanded={open}
			aria-controls="space-switcher"
			title={spaces.current?.name ?? 'Spaces'}
			aria-current={onSpaces ? 'page' : undefined}
			class="{item} text-sm font-semibold {open || onSpaces
				? 'bg-rail-active text-white'
				: 'text-rail-ink hover:text-white'}"
			onclick={() => (open = !open)}>{mark}</button
		>
		{#if open}
			<div
				id="space-switcher"
				class="border-line bg-surface absolute top-0 left-full z-40 ml-2 w-60 rounded-xl border p-1.5 shadow-[0_8px_24px_rgba(18,22,28,.16)]"
			>
				<p class="text-muted m-0 px-2.5 py-1.5 text-xs font-medium tracking-wide uppercase">
					Space
				</p>
				{#if spaces.error && spaces.list.length === 0}
					<p class="text-danger m-0 px-2.5 py-1.5 text-sm" role="alert">{spaces.error}</p>
				{:else if !spaces.loaded}
					<p class="text-muted m-0 px-2.5 py-1.5 text-sm">Loading…</p>
				{/if}
				<ul class="m-0 list-none p-0">
					{#each spaces.list as space (space.id)}
						<li>
							<button
								type="button"
								class="hover:bg-canvas flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm {space.id ===
								spaces.currentId
									? 'bg-canvas font-semibold'
									: ''}"
								aria-current={space.id === spaces.currentId ? 'true' : undefined}
								onclick={() => choose(space.id)}
							>
								<span class="min-w-0 flex-1 truncate">{space.name}</span>
								<span class="text-muted text-xs">{space.graph_count}</span>
							</button>
						</li>
					{/each}
				</ul>
				<a
					href="/spaces"
					class="text-accent hover:bg-canvas mt-1 flex rounded-lg px-2.5 py-2 text-sm font-medium no-underline"
					onclick={(event) => {
						// Closing the panel removes this link before the click can follow it.
						event.preventDefault();
						open = false;
						goto('/spaces');
					}}>Manage spaces</a
				>
			</div>
		{/if}
	</div>
	<a
		href="/graphs"
		aria-label="Graphs"
		aria-current={onGraphs ? 'page' : undefined}
		class="{item} {onGraphs ? 'bg-rail-active text-white' : 'text-rail-ink hover:text-white'}"
	>
		<svg
			width="22"
			height="22"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<rect x="4" y="4" width="7" height="7" rx="1.5" /><rect
				x="13"
				y="4"
				width="7"
				height="7"
				rx="1.5"
			/>
			<rect x="4" y="13" width="7" height="7" rx="1.5" /><rect
				x="13"
				y="13"
				width="7"
				height="7"
				rx="1.5"
			/>
		</svg>
	</a>
	<a
		href="/actors"
		aria-label="Actors"
		aria-current={onActors ? 'page' : undefined}
		class="{item} {onActors ? 'bg-rail-active text-white' : 'text-rail-ink hover:text-white'}"
	>
		<svg
			width="22"
			height="22"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
			<path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.4c1.9.8 3 2.9 3 5.6" />
		</svg>
	</a>
	<a
		href="/me"
		aria-label={session.me ? `You: ${session.me.name}` : 'Sign in'}
		title={session.me ? `Signed in as ${session.me.name}` : 'Sign in with an actor token'}
		aria-current={onMe ? 'page' : undefined}
		class="{item} mt-auto {onMe ? 'bg-rail-active text-white' : 'text-rail-ink hover:text-white'}"
	>
		{#if session.me}
			<Avatar name={session.me.name} size={30} agent={session.me.kind === 'agent'} />
		{:else}
			<svg
				width="22"
				height="22"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
			</svg>
		{/if}
	</a>
</nav>
