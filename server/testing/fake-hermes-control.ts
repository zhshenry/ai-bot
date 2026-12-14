#!/usr/bin/env node
import { appendFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("hermes 1.0.0-fixture"); process.exit(0); }
const path = process.env.FIXTURE_HERMES_CONTROL;
if (!path || args.join(" ") !== "gateway attach --json --timeout 5") process.exit(2);
const target = JSON.parse(readFileSync(path, "utf8"));
appendFileSync(`${path}.calls`, `${JSON.stringify({ args, home: process.env.HERMES_HOME })}\n`);
console.log(JSON.stringify(target));
