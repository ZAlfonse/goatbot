import { ADMINISTRATOR, MANAGE_EVENTS, type Interaction } from './discord.ts';

/**
 * Officers: anyone holding the configured officer role, or without one configured, anyone with Manage
 * Events. Server admins always count. Officer commands also set default_member_permissions so Discord
 * hides them from everyone else, but server admins can override that, so the check here is the real one.
 */
export function isOfficer(i: Interaction, officerRoleId: string | null) {
  const perms = BigInt(i.member?.permissions ?? '0');
  if ((perms & ADMINISTRATOR) !== 0n) return true;
  if (officerRoleId) return i.member?.roles.includes(officerRoleId) ?? false;
  return (perms & MANAGE_EVENTS) !== 0n;
}

/**
 * Guild members: anyone holding one of the configured member roles (new-goat, pug and the ranks above),
 * plus officers. With no roles configured, everyone in the server counts.
 */
export function isMember(i: Interaction, memberRoleIds: readonly string[], officerRoleId: string | null) {
  if (memberRoleIds.length === 0 || isOfficer(i, officerRoleId)) return true;
  const roles = i.member?.roles ?? [];
  return memberRoleIds.some(id => roles.includes(id));
}

export const OFFICER_PERMISSIONS = String(MANAGE_EVENTS);
