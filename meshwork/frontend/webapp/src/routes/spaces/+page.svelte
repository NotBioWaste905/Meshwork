<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { api, type Space } from '$lib/api';
	import { liveRefresh } from '$lib/liveRefresh';
	import { spaces } from '$lib/space.svelte';

	let list = $state<Space[]>([]);
	let loading = $state(true);
	let error = $state('');
	let saving = $state(false);
	let newName = $state('');
	/** A name field has focus: a poll must not overwrite what is being typed. */
	let typing = $state(false);

	const graphs = (n: number) => `${n} graph${n === 1 ? '' : 's'}`;
	const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

	async function load(poll = false) {
		if (poll && (typing || saving)) return;
		try {
			list = await api.listSpaces();
			spaces.list = list;
			spaces.loaded = true;
			error = '';
		} catch (e) {
			if (loading || list.length === 0) error = `Failed to load spaces: ${message(e)}`;
			else console.warn('Background refresh failed:', e);
		}
		loading = false;
	}

	onMount(() => {
		load();
		return liveRefresh(() => load(true));
	});

	async function run(action: string, request: () => Promise<unknown>): Promise<boolean> {
		saving = true;
		let failure = '';
		try {
			await request();
		} catch (e) {
			failure = `Failed to ${action}: ${message(e)}`;
		}
		saving = false;
		await load();
		error = failure;
		return !failure;
	}

	async function add(event: SubmitEvent) {
		event.preventDefault();
		const name = newName.trim();
		if (saving || !name) return;
		if (await run('create space', () => api.createSpace(name))) newName = '';
	}

	async function rename(space: Space, input: HTMLInputElement) {
		const name = input.value.trim();
		if (!name || name === space.name) {
			input.value = space.name;
			return;
		}
		if (!(await run('rename space', () => api.renameSpace(space.id, name)))) {
			input.value = space.name;
		}
	}

	function onNameKeydown(event: KeyboardEvent, space: Space) {
		const input = event.currentTarget as HTMLInputElement;
		if (event.key === 'Enter') input.blur();
		else if (event.key === 'Escape') {
			input.value = space.name;
			input.blur();
		}
	}
</script>

<svelte:head><title>Spaces · Meshwork</title></svelte:head>

<main class="box-border flex max-w-4xl flex-col gap-8 px-10 pt-8 pb-12">
	<header class="flex flex-col gap-1">
		<h1 class="m-0 text-3xl font-semibold tracking-tight">Spaces</h1>
		<p class="text-muted m-0 text-[15px]">
			Spaces group graphs. The one you pick is remembered in this browser. A link to a graph stays
			<code class="font-mono text-[13px]">/graph/…</code> and opens it from any space.
		</p>
	</header>

	<form class="flex flex-wrap items-center gap-3" onsubmit={add}>
		<input
			type="text"
			class="field w-64 text-[15px]"
			placeholder="New space name"
			aria-label="New space name"
			autocomplete="off"
			bind:value={newName}
		/>
		<button type="submit" class="btn btn-primary" disabled={saving || !newName.trim()}
			>Create</button
		>
	</form>

	{#if error}
		<div class="bg-st-blocked-bg text-danger rounded-lg p-3 text-sm" role="alert">{error}</div>
	{/if}

	{#if !loading && list.length === 0 && !error}
		<div class="card flex flex-col gap-2 p-6">
			<strong class="font-semibold">No spaces yet</strong>
			<span class="text-muted text-sm">Create one above. Graphs need a space to live in.</span>
		</div>
	{:else if list.length > 0}
		<ul class="card m-0 list-none divide-y divide-[var(--color-line-soft)] p-0" aria-label="Spaces">
			{#each list as space (space.id)}
				<li class="flex flex-wrap items-center gap-3 px-5 py-3">
					<input
						type="text"
						class="field h-9 min-w-40 flex-1 text-[15px]"
						aria-label="Name of {space.name}"
						autocomplete="off"
						value={space.name}
						disabled={saving}
						onfocus={() => (typing = true)}
						onblur={(e) => {
							typing = false;
							rename(space, e.currentTarget);
						}}
						onkeydown={(e) => onNameKeydown(e, space)}
					/>
					<span class="text-muted w-24 text-right text-sm">{graphs(space.graph_count)}</span>
					{#if space.id === spaces.currentId}
						<span class="text-muted w-28 text-right text-sm">Current</span>
					{:else}
						<a
							href="/graphs"
							class="btn btn-secondary btn-sm h-9 px-3"
							onclick={(event) => {
								// Selecting makes this row drop the link, which would cancel navigation.
								event.preventDefault();
								spaces.select(space.id);
								goto('/graphs');
							}}>Show graphs</a
						>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</main>
