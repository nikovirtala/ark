#!/usr/bin/env node
import { createRequire } from "node:module";
import { processIO } from "@nikovirtala/ledger/cli";
import { runArk } from "./cli/dispatch.js";

// Read at run time, relative to dist/ark.js, which sits next to ../package.json (this file is bundled, never run from src).
const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

process.exitCode = await runArk(processIO(), version);
