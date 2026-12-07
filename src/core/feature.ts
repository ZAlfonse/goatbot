// What a feature is: a set of slash commands and the code that answers them. Features are listed in
// src/features/index.ts; the router sends each interaction to the feature that owns the command.
import type { CommandInput, Interaction, InteractionResponse } from './discord.ts';
import type { Context } from '../context.ts';

/** A slash command definition as Discord takes it. https://discord.com/developers/docs/interactions/application-commands */
export interface CommandDefinition {
  name: string;
  description: string;
  dm_permission?: boolean;
  default_member_permissions?: string;
  options?: unknown[];
}

export interface Feature {
  name: string;
  commands: CommandDefinition[];
  command(i: Interaction, cmd: CommandInput, ctx: Context): Promise<InteractionResponse>;
  autocomplete?(i: Interaction, cmd: CommandInput, ctx: Context): Promise<InteractionResponse>;
}

/** Thrown for anything the person can fix; the message is the reply, so it follows the voice rules. */
export class UserError extends Error {}
