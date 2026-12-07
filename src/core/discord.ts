// The slice of Discord's interactions API GoatBot uses. https://discord.com/developers/docs/interactions

export const InteractionType = { Ping: 1, ApplicationCommand: 2, Autocomplete: 4 } as const;
export const ResponseType = { Pong: 1, ChannelMessage: 4, AutocompleteResult: 8 } as const;
export const OptionType = { Subcommand: 1, String: 3, Integer: 4, User: 6 } as const;
export const EPHEMERAL = 1 << 6;
export const ADMINISTRATOR = 1n << 3n;
export const MANAGE_EVENTS = 1n << 33n;

export interface CommandOption {
  name: string;
  type: number;
  value?: string | number | boolean;
  focused?: boolean;
  options?: CommandOption[];
}

export interface Interaction {
  type: number;
  guild_id?: string;
  data?: { name: string; options?: CommandOption[]; resolved?: { users?: Record<string, { username: string; global_name?: string | null }> } };
  member?: { user: { id: string; username: string }; roles: string[]; permissions?: string };
  user?: { id: string; username: string };
}

export interface Choice {
  name: string;
  value: string;
}

export type InteractionResponse =
  | { type: typeof ResponseType.Pong }
  | { type: typeof ResponseType.ChannelMessage; data: { content: string; flags?: number; allowed_mentions: { parse: [] } } }
  | { type: typeof ResponseType.AutocompleteResult; data: { choices: Choice[] } };

/** A reply only the person who ran the command sees. */
export const privateReply = (content: string): InteractionResponse => ({
  type: ResponseType.ChannelMessage,
  data: { content: clip(content), flags: EPHEMERAL, allowed_mentions: { parse: [] } },
});

/** A reply the whole channel sees. Never pings anyone. */
export const publicReply = (content: string): InteractionResponse => ({
  type: ResponseType.ChannelMessage,
  data: { content: clip(content), allowed_mentions: { parse: [] } },
});

export const choices = (list: Choice[]): InteractionResponse => ({
  type: ResponseType.AutocompleteResult,
  // Discord allows 25 choices, names and values up to 100 characters.
  data: { choices: list.slice(0, 25).map(c => ({ name: c.name.slice(0, 100), value: c.value.slice(0, 100) })) },
});

const clip = (s: string) => (s.length > 2000 ? s.slice(0, 1990) + '\n...' : s);

/** The subcommand that was run and its options as a flat map. */
export function readCommand(i: Interaction) {
  const sub = i.data?.options?.find(o => o.type === OptionType.Subcommand);
  // Commands without subcommands (/goat-iam) carry their options at the top level.
  const opts = sub ? sub.options ?? [] : i.data?.options ?? [];
  const values = new Map(opts.map(o => [o.name, o.value]));
  return {
    command: i.data?.name ?? '',
    sub: sub?.name ?? '',
    focused: opts.find(o => o.focused)?.name ?? null,
    string: (name: string) => {
      const v = values.get(name);
      return typeof v === 'string' ? v : v == null ? null : String(v);
    },
    integer: (name: string) => {
      const v = values.get(name);
      return typeof v === 'number' ? v : null;
    },
  };
}
export type CommandInput = ReturnType<typeof readCommand>;

export const userOf = (i: Interaction) => i.member?.user ?? i.user ?? null;
