/** The desktop app's own page for this computer: not a browser, a server's page, or client mode. */
export const pageIsThisComputer = (): boolean =>
  typeof window !== "undefined"
  && Boolean(window.ogb?.platform)
  && window.ogb?.remoteClient?.active !== true;
