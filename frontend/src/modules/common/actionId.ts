/** A client action ID: the server ignores a write it has already seen with the same ID. */
export function newActionId(): string {
  return crypto.randomUUID();
}
