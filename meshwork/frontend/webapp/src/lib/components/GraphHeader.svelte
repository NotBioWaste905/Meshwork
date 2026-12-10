<script lang="ts">
	import { goto } from '$app/navigation';
	import TopBar from './TopBar.svelte';
	import ActorAvatar from './ActorAvatar.svelte';
	import { graphStore } from '$lib/graphStore.svelte';
	import { spaces } from '$lib/space.svelte';

	let { view }: { view: 'graph' | 'board' | 'table' } = $props();

	let menu = $state(false);
	let root = $state<HTMLSpanElement>();
	let target = $state('');
	let moving = $state(false);
	let moveError = $state('');

	let here = $derived(graphStore.graph?.space ?? null);
	let others = $derived(spaces.list.filter((space) => space.id !== here));

	$effect(() => {
		if (!menu) return;
		spaces.load();
		const close = (event: MouseEvent) => {
			if (root && !root.contains(event.target as Node)) menu = false;
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') menu = false;
		};
		const id = setTimeout(() => document.addEventListener('click', close), 0);
		document.addEventListener('keydown', onKey);
		return () => {
			clearTimeout(id);
			document.removeEventListener('click', close);
			document.removeEventListener('keydown', onKey);
		};
	});

	$effect(() => {
		if (!others.some((space) => space.id === target)) target = others[0]?.id ?? '';
	});

	async function move(event: SubmitEvent) {
		event.preventDefault();
		if (!target || moving) return;
		moving = true;
		moveError = '';
		const ok = await graphStore.moveToSpace(target);
		moving = false;
		if (ok) menu = false;
		else moveError = graphStore.error;
	}

	let base = $derived(`/graph/${graphStore.graphId}`);
	let tabs = $derived([
		{ id: 'graph', label: 'Graph', href: base },
		{ id: 'board', label: 'Board', href: `${base}/board` },
		{ id: 'table', label: 'Table', href: `${base}/table` }
	]);
	const MAX_AVATARS = 4;
	let shown = $derived(graphStore.users.slice(0, MAX_AVATARS));
	let hidden = $derived(graphStore.users.slice(MAX_AVATARS));
</script>

<TopBar>
	{#snippet left()}
		<a href="/graphs" class="text-muted no-underline">Graphs</a>
		<span class="text-faint">/</span>
		<span class="relative flex items-center gap-0.5" bind:this={root}>
			<strong class="font-semibold">{graphStore.name}</strong>
			<button
				type="button"
				class="text-muted hover:text-ink flex size-8 items-center justify-center rounded-lg"
				aria-label="Graph menu"
				aria-haspopup="dialog"
				aria-expanded={menu}
				aria-controls="graph-menu"
				onclick={() => (menu = !menu)}
			>
				<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
					<circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle
						cx="19"
						cy="12"
						r="1.7"
					/>
				</svg>
			</button>
			{#if menu}
				<div
					id="graph-menu"
					class="border-line bg-surface absolute top-full left-0 z-30 mt-2 w-72 rounded-xl border p-3 shadow-[0_8px_24px_rgba(18,22,28,.16)]"
				>
					<p class="text-muted m-0 text-xs font-medium tracking-wide uppercase">
						In {spaces.nameOf(here) || '…'}
					</p>
					{#if !spaces.loaded}
						<p class="text-muted m-0 mt-2 text-sm">Loading…</p>
					{:else if others.length === 0}
						<p class="m-0 mt-2 text-sm">This is the only space.</p>
						<a
							href="/spaces"
							class="text-accent mt-2 inline-block text-sm font-medium"
							onclick={(event) => {
								event.preventDefault();
								menu = false;
								goto('/spaces');
							}}>Manage spaces</a
						>
					{:else}
						<form class="mt-2 flex flex-col gap-2" onsubmit={move}>
							<label class="text-sm font-medium" for="move-space">Move to</label>
							<select
								id="move-space"
								class="field h-9 text-sm"
								bind:value={target}
								disabled={moving}
							>
								{#each others as space (space.id)}
									<option value={space.id}>{space.name}</option>
								{/each}
							</select>
							<button type="submit" class="btn btn-primary btn-sm" disabled={moving || !target}>
								{moving ? 'Moving…' : 'Move'}
							</button>
							{#if moveError}
								<p class="text-danger m-0 text-sm" role="alert">{moveError}</p>
							{/if}
						</form>
					{/if}
				</div>
			{/if}
		</span>
	{/snippet}
	{#snippet center()}
		<div
			role="tablist"
			aria-label="Projection"
			class="bg-surface-2 flex gap-0.5 rounded-[10px] p-[3px]"
		>
			{#each tabs as tab (tab.id)}
				<a
					href={tab.href}
					role="tab"
					aria-selected={view === tab.id}
					aria-current={view === tab.id ? 'page' : undefined}
					class="flex h-8 items-center rounded-lg px-4 text-sm no-underline {view === tab.id
						? 'bg-surface text-ink font-semibold shadow-[0_1px_2px_rgba(18,22,28,.12)]'
						: 'text-ink-3 font-medium'}">{tab.label}</a
				>
			{/each}
		</div>
	{/snippet}
	{#snippet right()}
		{#if shown.length > 0}
			<div class="flex" role="group" aria-label="Assignees in this graph">
				{#each shown as user, i (user)}
					<span class={i > 0 ? '-ml-2' : ''}><ActorAvatar id={user} size={30} ring /></span>
				{/each}
				{#if hidden.length > 0}
					<span
						class="bg-surface-2 text-ink-3 -ml-2 inline-flex size-[30px] items-center justify-center rounded-full border-2 border-white text-[11px] font-semibold"
						title={hidden.map((id) => graphStore.actorName(id)).join(', ')}>+{hidden.length}</span
					>
				{/if}
			</div>
		{/if}
		<button
			type="button"
			class="btn btn-primary btn-sm"
			onclick={() => (graphStore.newTaskOpen = true)}
		>
			<svg
				width="16"
				height="16"
				viewBox="0 0 24 24"
				fill="none"
				stroke="#fff"
				stroke-width="2.4"
				stroke-linecap="round"
				aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg
			>New task
		</button>
	{/snippet}
</TopBar>
