import type { Metadata } from 'next';
import { LatencyApp } from './latency-app';

export const metadata: Metadata = { title: 'Halfnod phone switch latency' };

export default function LatencyPage() {
  return <LatencyApp />;
}
