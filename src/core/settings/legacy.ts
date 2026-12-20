import type { FileState } from "../store/index.ts";
import type { SettingTable, SettingValue } from "./defs.ts";
import { CAEL_ROOT, getLeaf, LEGACY_ROOT } from "./paths.ts";
import { checkValue } from "./validate.ts";

/**
 * The leaves of `table` to write into one file that still holds their values under the legacy root
 * only: a legacy value that is valid, and whose new key the same file does not set. The old keys are
 * never removed — a user who rolls back still finds them — and a new key always wins, so a value the
 * user already changed through Cael is not overwritten by the move. `piPrism.icons` backs two tables,
 * and each declares it, so both come away filled.
 */
export function legacyPatch(table: SettingTable, file: FileState): Record<string, SettingValue> | undefined {
	if (file.status !== "ok") return undefined;
	const patch: Record<string, SettingValue> = {};
	for (const def of table.settings) {
		if (def.legacy === undefined || def.legacy.length === 0) continue;
		const current = getLeaf(file.root, [CAEL_ROOT, table.id, def.key].join("."));
		if (current !== undefined) continue;
		for (const path of def.legacy) {
			const raw = getLeaf(file.root, [LEGACY_ROOT, path].join("."));
			if (raw === undefined) continue;
			const check = checkValue(def, raw);
			// The first valid legacy path wins, in the order the row declares them, as the resolver would read them.
			if (check.ok) {
				patch[def.key] = check.value;
				break;
			}
		}
	}
	return Object.keys(patch).length === 0 ? undefined : patch;
}
