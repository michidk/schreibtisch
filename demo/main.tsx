import { createRoot } from 'react-dom/client';
import { DemoApp } from './app';
import '../src/styles.css';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Demo mount point missing');
createRoot(root).render(<DemoApp />);
