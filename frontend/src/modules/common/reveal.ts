/** What opens inside a sheet scrolls into view; on a small phone it would sit under the footer. */
export function reveal(el: HTMLElement | null): void {
  // Returns nothing: newer Chrome gives back a promise here, which React would take for an effect's clean-up.
  void el?.scrollIntoView({ block: 'nearest' });
}
