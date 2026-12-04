// Public API of the `news` module (M9). Other modules import ONLY from here.
import { lazyComponent } from '../common';
// the newspaper's code loads when it opens (M32)
export const NewspaperPanel = lazyComponent(() => import('./NewspaperPanel').then((m) => m.NewspaperPanel));
export { useNews } from './liveStore';
export { newsBuildingKeys, opensNews } from './newsText';
export { useTodayPostBubbles } from './islandPosts';
