// Purpose: Describe mind_map results for direct calls and Codemode scripts.
import { type Static, Type } from "typebox";

const strings = Type.Array(Type.String());
const line = Type.Integer({ minimum: 1 });
const lines = Type.Array(line);
const count = Type.Integer({ minimum: 0 });
const task = Type.Object({
	line: Type.Optional(line),
	label: Type.String(),
	path: strings,
	status: Type.Unsafe<"group" | "open" | "now" | "next" | "idea" | "done">({
		type: "string",
		enum: ["group", "open", "now", "next", "idea", "done"],
	}),
	description: Type.Optional(Type.String()),
	progress: Type.Optional(Type.String()),
	evidence: Type.Optional(Type.String()),
	id: Type.Optional(Type.String()),
	source: Type.Optional(Type.String()),
	title: Type.Optional(Type.String()),
	origins: Type.Optional(
		Type.Array(
			Type.Object({
				host: Type.String(),
				line,
				source: Type.Optional(Type.String()),
			}),
		),
	),
	conflict: Type.Optional(Type.Boolean()),
	canTake: Type.Optional(Type.Boolean()),
});

const topic = Type.Object({
	line,
	title: Type.String(),
	parent: Type.Optional(Type.String()),
	body: Type.String(),
	flow: Type.Optional(strings),
	analogy: Type.Optional(strings),
	references: strings,
	missing: strings,
	changed: strings,
	unverified: strings,
});

export const outputSchema = Type.Object({
	warnings: Type.Optional(strings),
	file: Type.Optional(Type.String()),
	topics: Type.Optional(Type.Array(topic)),
	report: Type.Optional(
		Type.Object({
			root: Type.String(),
			scanned: count,
			inventory: strings,
			leads: Type.Array(
				Type.Object({
					source: Type.String(),
					excerpt: Type.String(),
					possibleTasks: lines,
				}),
			),
			warnings: strings,
			review: Type.Optional(
				Type.Array(
					Type.Pick(topic, [
						"line",
						"title",
						"changed",
						"missing",
						"unverified",
					]),
				),
			),
			guidance: Type.String(),
		}),
	),
	mode: Type.Optional(Type.String()),
	result: Type.Optional(Type.String()),
	feedback: Type.Optional(Type.String()),
	line: Type.Optional(line),
	title: Type.Optional(Type.String()),
	revision: Type.Optional(Type.String()),
	total: Type.Optional(count),
	offset: Type.Optional(count),
	tasks: Type.Optional(Type.Array(task)),
	pinned: Type.Optional(line),
	queue: Type.Optional(lines),
	queueDone: Type.Optional(count),
	queueMissing: Type.Optional(count),
});

export type Result = Static<typeof outputSchema>;

export function response(value: Result) {
	const text = JSON.stringify(value);
	const structuredContent: Result = JSON.parse(text);
	return {
		content: [{ type: "text" as const, text }],
		details: value,
		structuredContent,
	};
}
