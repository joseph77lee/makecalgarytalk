// Public API of the `share-cards` module (M11). Other modules import ONLY from here.
import { lazyComponent } from '../common';
// the share card's code loads when it opens (M32)
export const ShareCardDialog = lazyComponent(() => import('./ShareCardDialog').then((m) => m.ShareCardDialog));
export type { ShareCard, ShareCardKind } from './card';
