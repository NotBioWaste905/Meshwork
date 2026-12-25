// Mirrors meshwork/backend_rs/src/schemas.rs
export enum Status {
	TODO = 'TODO',
	IN_PROGRESS = 'IN_PROGRESS',
	DONE = 'DONE',
	REVIEW = 'REVIEW',
	BLOCKED = 'BLOCKED'
}

export enum Priority {
	LOW = 'LOW',
	NORMAL = 'NORMAL',
	HIGH = 'HIGH'
}

// A type alias rather than an interface so it fits xyflow's Record<string, unknown> node data.
export type Task = {
	id: string;
	name: string;
	description: string;
	/** IDs of the tasks blocking this one. */
	depends_on: string[];
	/** IDs of the assigned actors. On input an actor may also be given by name. */
	users: string[];
	/** ID of the actor who asked for the task and checks the result; null when nobody. */
	reporter: string | null;
	tags: string[];
	status: Status;
	priority: Priority;
	/** Link to the task's pull request, an http(s) URL; empty when there is none. */
	pr_url: string;
	/** Milliseconds since the epoch; null for tasks older than this field. */
	created_at: number | null;
	/** Last change to the task's fields, status, edges or assignees; null like created_at. */
	updated_at: number | null;
	/** Actor ID of whoever created the task, if known. */
	created_by: string | null;
	/** Saved canvas position (top-left corner); null until the node was placed. */
	position: { x: number; y: number } | null;
	graph_id: string;
};

/** Body for creating a task: the server assigns the ID, the graph comes from the URL. */
export type NewTask = Pick<Task, 'name'> &
	Partial<
		Pick<
			Task,
			| 'description'
			| 'depends_on'
			| 'users'
			| 'tags'
			| 'status'
			| 'priority'
			| 'pr_url'
			| 'reporter'
		>
	>;

/** Body for editing a task: omitted fields stay unchanged, lists are replaced. */
export type TaskUpdate = Partial<
	Omit<
		Task,
		'id' | 'graph_id' | 'reporter' | 'created_at' | 'updated_at' | 'created_by' | 'position'
	>
> & {
	/** Actor ID or name; '' removes the reporter. */
	reporter?: string;
};

/** Graph metadata with task counters. `name` is the goal; empty for graphs created without one. */
export type Graph = {
	id: string;
	name: string;
	task_count: number;
	done_count: number;
	blocked_count: number;
	/** Milliseconds since the epoch; null for the oldest graphs. */
	created_at: number | null;
	/** Latest change to the graph or any of its tasks. */
	updated_at: number | null;
	/** Actor ID of whoever created the graph, if known. */
	created_by: string | null;
	/** ID of the space this graph belongs to; null only before the startup migration has seen it. */
	space: string | null;
};

/** A space: the top-level container of graphs. */
export type Space = {
	id: string;
	name: string;
	graph_count: number;
	/** Milliseconds since the epoch. */
	created_at: number | null;
	updated_at: number | null;
	/** Actor ID of whoever created the space, if known. */
	created_by: string | null;
};

export type ActorKind = 'human' | 'agent';

/** Someone who works on tasks, a person or an AI agent. Global, shared by all graphs. */
export type Actor = {
	/** A UUID; actors migrated from free-text assignees keep that text as their ID. */
	id: string;
	/** Unique among actors. */
	name: string;
	kind: ActorKind;
	/** Number of tasks assigned to the actor, across all graphs. */
	task_count: number;
};

/** One of the signed-in actor's tokens; the token itself is never shown again. */
export type OwnToken = {
	id: string;
	label: string;
	/** Milliseconds since the epoch. */
	created_at: number;
	/** When the token stops working, ms since the epoch; null = until revoked. */
	expires_at: number | null;
	actor_id: string;
	actor_name: string;
	/** The token this browser uses. */
	current: boolean;
};

/** One entry of a task's change log. */
export type TaskEvent = {
	id: string;
	kind: 'created' | 'field' | 'blocker_added' | 'blocker_removed';
	/** For `field`: name, description, status, priority, pr_url, reporter, users or tags. */
	field: string | null;
	/** JSON values; the description is logged as changed, without its text. */
	from: unknown;
	to: unknown;
	/** Actor ID; null without a token or once the actor was deleted. */
	actor: string | null;
	/** Milliseconds since the epoch. */
	at: number;
};

/** A note an actor left on a task. */
export type Comment = {
	id: string;
	/** Markdown. */
	body: string;
	/** Actor ID of the author; null once that actor was deleted. */
	author: string | null;
	/** Milliseconds since the epoch. */
	created_at: number;
};

export const API_BASE_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';

export class ApiError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

export class MeshworkAPI {
	private baseUrl: string;
	/** Actor token sent with every request (see session.svelte.ts); '' sends none. */
	private token = '';
	/** Requests wait for this: the check of a stored token, which may drop a revoked one. */
	private ready: Promise<unknown> = Promise.resolve();
	/**
	 * Called when a request made with the current token (or none) gets a 401: the backend
	 * requires a token, or the one in use stopped working. `withToken` tells which.
	 */
	onUnauthorized: (withToken: boolean) => void = () => {};

	constructor(baseUrl: string = API_BASE_URL) {
		this.baseUrl = baseUrl;
	}

	setToken(token: string) {
		this.token = token;
	}

	/** Holds requests until `check` settles. */
	waitFor(check: Promise<unknown>) {
		this.ready = check.catch(() => {});
	}

	/** `token` given: sent as is, without waiting (used to check tokens). */
	private async request<T>(
		method: string,
		path: string,
		body?: unknown,
		token?: string
	): Promise<T> {
		if (token === undefined) {
			await this.ready;
			token = this.token;
		}
		const headers: Record<string, string> = {};
		if (body !== undefined) headers['Content-Type'] = 'application/json';
		if (token) headers['Authorization'] = `Bearer ${token}`;
		const response = await fetch(`${this.baseUrl}${path}`, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const text = await response.text();
		const data = text ? JSON.parse(text) : null;
		if (!response.ok) {
			if (response.status === 401 && token === this.token) this.onUnauthorized(!!token);
			throw new ApiError(response.status, data?.message ?? text ?? response.statusText);
		}
		return data as T;
	}

	// Graph operations
	/** `space` is a space id; omitted, the graph is created in the default space. */
	createGraph(name?: string, space?: string): Promise<{ ID: string; name: string; space: string }> {
		const body: { name?: string; space?: string } = {};
		if (name !== undefined) body.name = name;
		if (space) body.space = space;
		return this.request(
			'POST',
			'/v0/create_graph',
			name === undefined && !body.space ? undefined : body
		);
	}

	/** All graphs, newest first. `space` limits the list to one space. */
	listGraphs(space?: string): Promise<Graph[]> {
		const query = space ? `?space=${encodeURIComponent(space)}` : '';
		return this.request('GET', `/v0/graphs${query}`);
	}

	getGraph(graphId: string): Promise<Graph> {
		return this.request('GET', `/v0/${graphId}`);
	}

	/** Rename and/or move. Omitted fields stay unchanged. */
	updateGraph(graphId: string, patch: { name?: string; space?: string }): Promise<Graph> {
		return this.request('PUT', `/v0/${graphId}`, patch);
	}

	renameGraph(graphId: string, name: string): Promise<Graph> {
		return this.updateGraph(graphId, { name });
	}

	/** Oldest first. */
	listSpaces(): Promise<Space[]> {
		return this.request('GET', '/v0/spaces');
	}

	createSpace(name: string): Promise<Space> {
		return this.request('POST', '/v0/spaces', { name });
	}

	renameSpace(spaceId: string, name: string): Promise<Space> {
		return this.request('PUT', `/v0/spaces/${spaceId}`, { name });
	}

	/** The actor of a token: the given one, or the one in use. 401 without a valid token. */
	me(token?: string): Promise<Actor> {
		return this.request('GET', '/v0/me', undefined, token ?? this.token);
	}

	/** The signed-in actor's tokens. */
	listOwnTokens(): Promise<OwnToken[]> {
		return this.request('GET', '/v0/me/tokens');
	}

	/** Another token for the signed-in actor; `token` is shown only in this response. */
	issueOwnToken(label: string): Promise<{ token: string; info: Omit<OwnToken, 'current'> }> {
		return this.request('POST', '/v0/me/tokens', { label });
	}

	revokeOwnToken(tokenId: string): Promise<{ message: string }> {
		return this.request('DELETE', `/v0/me/tokens/${tokenId}`);
	}

	// Actor operations
	/** All actors, by name. */
	listActors(): Promise<Actor[]> {
		return this.request('GET', '/v0/actors');
	}

	getActor(actorId: string): Promise<Actor> {
		return this.request('GET', `/v0/actors/${actorId}`);
	}

	/** 409 when the name is taken. */
	addActor(actor: { name: string; kind?: ActorKind }): Promise<Actor> {
		return this.request('POST', '/v0/actors', actor);
	}

	updateActor(actorId: string, patch: Partial<Pick<Actor, 'name' | 'kind'>>): Promise<Actor> {
		return this.request('PUT', `/v0/actors/${actorId}`, patch);
	}

	/** 409 while the actor is assigned to tasks, unless `unassign` drops those assignments. */
	deleteActor(actorId: string, unassign = false): Promise<{ message: string }> {
		return this.request('DELETE', `/v0/actors/${actorId}?unassign=${unassign}`);
	}

	/** Moves the actor's tasks to `into` (an ID or name) and deletes it; returns the one kept. */
	mergeActor(actorId: string, into: string): Promise<Actor> {
		return this.request('POST', `/v0/actors/${actorId}/merge`, { into });
	}

	// Task operations
	getAllTasks(graphId: string): Promise<Task[]> {
		return this.request('GET', `/v0/${graphId}/all_tasks`);
	}

	/** The frontier: TODO tasks whose dependencies are all DONE. */
	getReadyTasks(graphId: string, unassignedOnly = false): Promise<Task[]> {
		return this.request('GET', `/v0/${graphId}/ready_tasks?unassigned_only=${unassignedOnly}`);
	}

	getTask(graphId: string, taskId: string): Promise<Task> {
		return this.request('GET', `/v0/${graphId}/task/${taskId}`);
	}

	addTask(graphId: string, task: NewTask): Promise<Task> {
		return this.request('POST', `/v0/${graphId}/task/add/`, task);
	}

	updateTask(graphId: string, taskId: string, task: TaskUpdate): Promise<Task> {
		return this.request('PUT', `/v0/${graphId}/task/${taskId}`, task);
	}

	/** The task's change log, oldest first. */
	listEvents(graphId: string, taskId: string): Promise<TaskEvent[]> {
		return this.request('GET', `/v0/${graphId}/task/${taskId}/events`);
	}

	/** Oldest first. */
	listComments(graphId: string, taskId: string): Promise<Comment[]> {
		return this.request('GET', `/v0/${graphId}/task/${taskId}/comments`);
	}

	/** Signed as the token's actor; 401 when signed out. */
	addComment(graphId: string, taskId: string, body: string): Promise<Comment> {
		return this.request('POST', `/v0/${graphId}/task/${taskId}/comments`, { body });
	}

	deleteTask(graphId: string, taskId: string): Promise<{ message: string }> {
		return this.request('DELETE', `/v0/${graphId}/task/${taskId}`);
	}

	/** `dependency` blocks `dependee`; on the canvas the edge goes dependency → dependee. */
	/** Saves canvas positions, task ID -> top-left corner; tasks left out keep theirs. */
	saveLayout(
		graphId: string,
		positions: Record<string, { x: number; y: number }>
	): Promise<{ message: string }> {
		return this.request('PUT', `/v0/${graphId}/layout`, { positions });
	}

	connectNodes(
		graphId: string,
		dependency: string,
		dependee: string
	): Promise<{ message: string }> {
		return this.request('POST', `/v0/${graphId}/connect_nodes/`, {
			node_dependency: dependency,
			node_dependee: dependee
		});
	}

	disconnectNodes(
		graphId: string,
		dependency: string,
		dependee: string
	): Promise<{ message: string }> {
		return this.request('POST', `/v0/${graphId}/disconnect_nodes/`, {
			node_dependency: dependency,
			node_dependee: dependee
		});
	}
}

export const api = new MeshworkAPI();
