/** What opens inside a sheet scrolls into view; on a small phone it would sit under the footer. */
export const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });
