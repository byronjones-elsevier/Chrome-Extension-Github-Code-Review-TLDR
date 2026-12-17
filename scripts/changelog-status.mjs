// Prints the git-derived facts that CHANGELOG.md must not contain: each merge
// commit on the first-parent history of the current branch, with its merge time
// in UTC. The merge subject names the pull request and branch.
import { execFileSync } from "node:child_process";

const log = execFileSync("git", ["log", "--first-parent", "--merges", "--format=%ct%x09%h%x09%s"], {
  encoding: "utf8",
});

for (const line of log.split("\n").filter(Boolean)) {
  const [epoch, hash, subject] = line.split("\t");
  const utc = new Date(Number(epoch) * 1000).toISOString().replace(".000Z", "Z");
  console.log(`${utc}  ${hash}  ${subject}`);
}
