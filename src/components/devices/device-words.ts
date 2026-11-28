export const sshServerAnchor = (alias: string) => `ssh:${alias}`;
export const sshAliasOfAnchor = (anchor: string | null) => (anchor?.startsWith("ssh:") ? anchor.slice(4) || null : null);
