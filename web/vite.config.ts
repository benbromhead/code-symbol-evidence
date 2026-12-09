import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function normalizeLf(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function demoDatasetPlugin(): Plugin {
  const virtualId = 'virtual:demo-dataset';
  const resolvedId = '\0' + virtualId;

  return {
    name: 'demo-dataset-plugin',
    resolveId(id) {
      if (id === virtualId) {
        return resolvedId;
      }
      return null;
    },
    load(id) {
      if (id !== resolvedId) {
        return null;
      }

      const manifestPath = path.join(REPO_ROOT, 'fixtures', 'manifest.json');
      const goldPath = path.join(REPO_ROOT, 'fixtures', 'gold.json');
      const replayPath = path.join(REPO_ROOT, 'fixtures', 'selector_replay.json');
      const resultsPath = path.join(REPO_ROOT, 'examples', 'fixture_replay_results.json');
      const liveResultsPath = path.join(REPO_ROOT, 'examples', 'live_osp_gen1_report.json');

      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
        files: Array<{ path: string }>;
      };
      const gold = JSON.parse(fs.readFileSync(goldPath, 'utf-8'));
      const selectorReplay = JSON.parse(fs.readFileSync(replayPath, 'utf-8'));
      const results = JSON.parse(fs.readFileSync(resultsPath, 'utf-8'));
      const liveResults = JSON.parse(fs.readFileSync(liveResultsPath, 'utf-8'));

      const repoFiles: Record<string, string> = {};
      for (const fileMeta of manifest.files) {
        const fullPath = path.join(REPO_ROOT, 'fixtures', 'repo', fileMeta.path);
        repoFiles[fileMeta.path] = normalizeLf(fs.readFileSync(fullPath, 'utf-8'));
      }

      const payload = {
        manifest,
        gold,
        selectorReplay,
        results,
        liveResults,
        repoFiles,
      };

      return `export const DEMO_DATASET = ${JSON.stringify(payload)};\n`;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), demoDatasetPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-') || id.includes('node_modules/victory-vendor')) {
            return 'charts';
          }
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
