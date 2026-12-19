import { appendFileSync } from "node:fs";
import { loadShardWeights, planShards } from "../testing/duration-sequencer.ts";
import { hash } from "./runner-io.mjs";

export function splitContracts(steps, root, shard, output) {
  if (![1, 2, 3].includes(shard)) throw new Error("Unknown release contract shard.");
  const affected = steps.find(step => step.name === "affected-contracts");
  const args = affected?.args.slice(3) ?? [];
  const files = args.filter(arg => !arg.startsWith("--")).sort();
  const flags = args.filter(arg => arg.startsWith("--"));
  const {shardOf, loads} = planShards(files, loadShardWeights(root, "win32"), 3);
  const mine = files.filter((_, i) => shardOf[i] === shard - 1);
  const plan = hash(JSON.stringify([steps.filter(step => step !== affected), files, flags, shardOf]));
  if (output) appendFileSync(output, `plan${shard}=${plan}\n`);
  console.log(`Contract shard ${shard}: ${mine.length}/${files.length} files, estimated seconds ${loads.join("/")}`);
  return steps.flatMap(step => {
    if (step === affected) return mine.length ? [{...step, args: [...step.args.slice(0, 3), ...mine, ...flags]}] : [];
    return shard === 1 || step.name === "file-guard" ? [step] : [];
  });
}
