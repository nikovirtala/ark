#!/usr/bin/env node
import { createRequire } from "node:module";
import { processIO } from "@nikovirtala/ledger/cli";
import { adrCli } from "../kinds/adr/cli/commands.js";
import { runKindCli } from "./kind-bin.js";

// Read at run time, relative to dist/cli.js, which sits next to ../package.json (this file is bundled, never run from src/cli).
const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

process.exitCode = await runKindCli("adr", adrCli(version), processIO());
