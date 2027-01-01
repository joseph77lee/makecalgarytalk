/** Display names of decoration items (badge rewards). */
export const ITEM_NAME: Record<string, string> = {
  flower_bed: 'Flower bed',
  birdhouse: 'Birdhouse',
  lamp_post: 'Lamp post',
  bench: 'Bench',
  well: 'Well',
  mailbox: 'Painted mailbox',
  wall_shield: 'Wall shield',
  hitching_post: 'Hitching post',
  cat_bowl: 'Cat’s bowl',
  fort_plaque: 'Fort Era plaque',
  luggage_cart: 'Luggage cart',
  spyglass: 'Spyglass',
};
export const itemName = (key: string) => ITEM_NAME[key] ?? key.replace(/_/g, ' ');
