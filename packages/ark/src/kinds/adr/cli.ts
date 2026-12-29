#!/usr/bin/env node
import { createRequire } from "node:module";
import { processIO, runCli } from "@nikovirtala/ledger/cli";
import { adrCli } from "./cli/commands.js";

// Read at run time, relative to dist/cli.js, which sits next to ../package.json (this file is bundled, never run from src/kinds/adr).
const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

process.exitCode = await runCli(adrCli(version), processIO());
