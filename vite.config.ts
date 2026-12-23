import { defineConfig } from 'vite';
import { handBridge } from './server/hand-bridge.ts';

export default defineConfig({ plugins: [handBridge()] });
