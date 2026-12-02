export function isRetiredWorkflowSource(source: string | undefined): boolean {
  return source?.startsWith("skill-burger") === true;
}
