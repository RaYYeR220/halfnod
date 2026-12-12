import type { Metadata } from 'next';
import { LatencyApp } from './latency-app';

export const metadata: Metadata = { title: 'Phone switch latency' };

export default function LatencyPage() {
  return <LatencyApp />;
}
