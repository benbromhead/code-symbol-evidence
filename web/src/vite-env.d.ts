/// <reference types="vite/client" />

declare module 'virtual:demo-dataset' {
  import type { DemoDataset } from './types/dataset';
  export const DEMO_DATASET: DemoDataset;
}
