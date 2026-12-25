import { browser } from '$app/environment';
import { api, type Space } from './api';

/** localStorage key for the space the graphs list and "New graph" use. */
export const SPACE_KEY = 'meshwork:spaceId';
/** Matches the backend's default space, which holds graphs created without one. */
export const DEFAULT_SPACE_ID = 'default';

/**
 * The space the UI is working in. It is remembered in this browser, the same way the last
 * opened graph is. Graph URLs stay `/graph/<id>` (they are not nested under a space), so a
 * link keeps opening that graph whichever space is selected here.
 */
class Spaces {
	list = $state.raw<Space[]>([]);
	currentId = $state(DEFAULT_SPACE_ID);
	loaded = $state(false);
	error = $state('');

	current = $derived(this.list.find((space) => space.id === this.currentId) ?? null);

	constructor() {
		if (!browser) return;
		try {
			const saved = localStorage.getItem(SPACE_KEY);
			if (saved) this.currentId = saved;
		} catch {
			// stay on the default space
		}
	}

	/** Display name; the id itself when the list has not been loaded yet. */
	nameOf(id: string | null | undefined): string {
		if (!id) return '';
		return this.list.find((space) => space.id === id)?.name ?? id;
	}

	async load() {
		try {
			this.list = await api.listSpaces();
			if (this.list.length > 0 && !this.list.some((space) => space.id === this.currentId)) {
				const fallback =
					this.list.find((space) => space.id === DEFAULT_SPACE_ID)?.id ?? this.list[0].id;
				this.select(fallback);
			}
			this.error = '';
		} catch (error) {
			this.error = error instanceof Error ? error.message : String(error);
		}
		this.loaded = true;
	}

	select(id: string) {
		this.currentId = id;
		if (!browser) return;
		try {
			localStorage.setItem(SPACE_KEY, id);
		} catch {
			// this tab only
		}
	}
}

export const spaces = new Spaces();
