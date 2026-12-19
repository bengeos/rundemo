// The folder where the skill keeps things between runs: the browser profile, the share sign-in and downloaded demos.
// It was ~/.web-app-demo under the skill's earlier name. What is there is moved over the first time this runs.
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

export const home = join(homedir(), '.rundemo');

const old = join(homedir(), '.web-app-demo');
if (existsSync(old)) {
  try {
    mkdirSync(home, { recursive: true, mode: 0o700 });
    for (const name of readdirSync(old)) {
      // The rundemo command keeps its own share.json in the new folder, in another format.
      const to = join(home, name === 'share.json' ? 'skill.json' : name);
      if (!existsSync(to)) renameSync(join(old, name), to);
    }
    rmdirSync(old);
  } catch {}
}
