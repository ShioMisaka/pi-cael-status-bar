// Runs every test/**/*.test.ts with node:test. The glob is expanded here because Windows shells do not expand it.
import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";

const files = (await readdir("test", { recursive: true }))
	.filter((entry) => entry.endsWith(".test.ts"))
	.map((entry) => `test/${entry.replaceAll("\\", "/")}`)
	.sort();
const child = spawn(process.execPath, ["--experimental-strip-types", "--test", ...files], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
