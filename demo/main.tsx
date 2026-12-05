import './bootstrap';
import { createRoot } from 'react-dom/client';
import {
  RouterProvider,
  createHashHistory,
  createRouter,
} from '@tanstack/react-router';
import { routeTree } from '../src/routeTree.gen';
import '../src/styles.css';
import './styles.css';
const router = createRouter({
  routeTree,
  history: createHashHistory(),
  scrollRestoration: true,
});
const root = document.getElementById('root');
if (!root) throw new Error('Demo mount point missing');
createRoot(root).render(<RouterProvider router={router} />);
