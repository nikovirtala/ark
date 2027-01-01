#!/usr/bin/env node
import { createRequire } from "node:module";
import { processIO } from "@nikovirtala/ledger/cli";
import { issuesCli } from "../kinds/issues/cli/commands.js";
import { runKindCli } from "./kind-bin.js";

// Read at run time, relative to dist/issues-cli.js, which sits next to ../package.json (this file is bundled, never run from src/cli).
const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

process.exitCode = await runKindCli("issues", issuesCli(version), processIO());
