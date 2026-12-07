// Every feature GoatBot has. Add a new one here; the router and the command registration pick it up.
import { identity } from './identity/index.ts';
import { reserves } from './reserves/index.ts';
import type { Feature } from '../core/feature.ts';

export const features: Feature[] = [identity, reserves];

export const allCommands = () => features.flatMap(f => f.commands);
