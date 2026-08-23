import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

function getBaseUrl(env: Env) {
	const value = String(
		(env as unknown as { DUNGEON_API_BASE_URL?: string })
			.DUNGEON_API_BASE_URL ?? "",
	)
		.trim()
		.replace(/\/+$/, "");

	if (!value) {
		throw new Error("DUNGEON_API_BASE_URL is not configured.");
	}

	return value;
}

function getCredential(env: Env) {
	const value = String(
		(env as unknown as { DUNGEON_API_CREDENTIAL?: string })
			.DUNGEON_API_CREDENTIAL ?? "",
	).trim();

	if (!value) {
		throw new Error("DUNGEON_API_CREDENTIAL is not configured.");
	}

	return value.toLowerCase().startsWith("bearer ")
		? value
		: `Bearer ${value}`;
}

async function callDungeonApi(
	env: Env,
	path: string,
	options: RequestInit = {},
) {
	const headers = new Headers(options.headers);

	headers.set("OAI-Sites-Authorization", getCredential(env));
	headers.set("Accept", "application/json");

	if (options.body) {
		headers.set("Content-Type", "application/json");
	}

	const response = await fetch(`${getBaseUrl(env)}${path}`, {
		...options,
		headers,
	});

	const text = await response.text();

	let data: unknown;

	try {
		data = JSON.parse(text);
	} catch {
		data = { status: response.status, body: text };
	}

	if (!response.ok) {
		throw new Error(
			`Dungeon Player Display returned ${response.status}: ${JSON.stringify(data)}`,
		);
	}

	return data;
}

function createServer(env: Env) {
	const server = new McpServer({
		name: "Dungeon Player Display Sync",
		version: "1.0.0",
	});

	server.registerTool(
		"getPlayerSafeGameState",
		{
			description:
				"Retrieve the current player-safe Dungeon Player Display state, including the current stateRevision.",
			inputSchema: z.object({}),
		},
		async () => {
			try {
				const state = await callDungeonApi(
					env,
					"/api/game-state/player",
					{ method: "GET" },
				);

				return {
					content: [
						{
							type: "text",
							text: JSON.stringify(state, null, 2),
						},
					],
				};
			} catch (error) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text:
								error instanceof Error
									? error.message
									: "Unable to retrieve dungeon state.",
						},
					],
				};
			}
		},
	);

	server.registerTool(
		"updateGameState",
		{
			description:
				"Apply a partial player-facing update to the Dungeon Player Display using the current stateRevision.",
			inputSchema: z.object({
				expectedRevision: z
					.number()
					.int()
					.min(1)
					.describe(
						"The current stateRevision returned by getPlayerSafeGameState.",
					),
				summary: z
					.string()
					.min(1)
					.describe("Short description of the change."),
				patch: z
					.record(z.string(), z.unknown())
					.describe(
						"Only the player-facing game-state fields that should change.",
					),
			}),
		},
		async ({ expectedRevision, summary, patch }) => {
			try {
				const result = await callDungeonApi(
					env,
					"/api/game-state/update",
					{
						method: "POST",
						body: JSON.stringify({
							expectedRevision,
							summary,
							patch,
						}),
					},
				);

				return {
					content: [
						{
							type: "text",
							text: JSON.stringify(result, null, 2),
						},
					],
				};
			} catch (error) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text:
								error instanceof Error
									? error.message
									: "Unable to update dungeon state.",
						},
					],
				};
			}
		},
	);

	return server;
}

export default {
	fetch(request: Request, env: Env, ctx: ExecutionContext) {
		const handler = createMcpHandler(() => createServer(env));
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler<Env>;
