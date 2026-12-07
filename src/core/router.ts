import { InteractionType, ResponseType, choices, privateReply, readCommand, type Interaction, type InteractionResponse } from './discord.ts';
import { UserError, type Feature } from './feature.ts';
import type { Context } from '../context.ts';

export function makeRouter(features: Feature[]) {
  const owner = new Map<string, Feature>();
  for (const f of features) {
    for (const c of f.commands) {
      const taken = owner.get(c.name);
      if (taken) throw new Error(`/${c.name} is claimed by both ${taken.name} and ${f.name}`);
      owner.set(c.name, f);
    }
  }

  return async function route(i: Interaction, ctx: Context): Promise<InteractionResponse> {
    if (i.type === InteractionType.Ping) return { type: ResponseType.Pong };
    const cmd = readCommand(i);
    const feature = owner.get(cmd.command);

    if (i.type === InteractionType.Autocomplete) {
      if (!feature?.autocomplete) return choices([]);
      try {
        return await feature.autocomplete(i, cmd, ctx);
      } catch (err) {
        console.error('Autocomplete failed', cmd.command, cmd.sub, cmd.focused, err);
        return choices([]);
      }
    }

    if (i.type === InteractionType.ApplicationCommand) {
      if (!feature) return privateReply("GoatBot doesn't know that command.");
      try {
        return await feature.command(i, cmd, ctx);
      } catch (err) {
        if (err instanceof UserError) return privateReply(err.message);
        console.error('Command failed', cmd.command, cmd.sub, err);
        return privateReply('Something went wrong on our end. Try again in a minute.');
      }
    }

    throw new Error(`Unhandled interaction type ${i.type}`);
  };
}
