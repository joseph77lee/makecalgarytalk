// Public API of the `admin` module (M14). Other modules import ONLY from here.
import { lazyComponent } from '../common';

// operators only: its code loads when the dashboard opens (M32)
export const AdminDashboard = lazyComponent(() => import('./AdminDashboard').then((m) => m.AdminDashboard));
