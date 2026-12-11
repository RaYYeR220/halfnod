import { parentPort } from 'node:worker_threads';
import { solveTree } from './trees';

parentPort?.on('message', (m: { p: Float64Array; positions: Int32Array }) => {
  parentPort?.postMessage(solveTree(m.p, m.positions));
});
