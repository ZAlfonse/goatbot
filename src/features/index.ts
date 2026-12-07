// Every feature GoatBot has. Add a new one here; the router and the command registration pick it up.
import { help } from './help/index.ts';
import { identity } from './identity/index.ts';
import { reserves } from './reserves/index.ts';
import type { Feature } from '../core/feature.ts';

const described: Feature[] = [identity, reserves];

/** /goat help lists every command in `described`; new features show up there without changes to help. */
export const features: Feature[] = [...described, help(described)];

export const allCommands = () => features.flatMap(f => f.commands);
