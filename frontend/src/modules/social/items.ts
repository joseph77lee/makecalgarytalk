/** Display names of decoration items (badge rewards). */
export const ITEM_NAME: Record<string, string> = {
  flower_bed: 'Flower bed',
  birdhouse: 'Birdhouse',
  lamp_post: 'Lamp post',
  bench: 'Bench',
  well: 'Well',
  mailbox: 'Painted mailbox',
};
export const itemName = (key: string) => ITEM_NAME[key] ?? key.replace(/_/g, ' ');
