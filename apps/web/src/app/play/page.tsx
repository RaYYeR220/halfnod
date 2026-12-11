import index from '../../../public/playground/index.json';
import type { PackIndex } from '../../lib/play/pack';
import { PlayApp } from './play-app';

export default async function PlayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const theme = q.theme === 'b' ? 'b' : 'a';
  const task = typeof q.task === 'string' ? q.task : null;
  return <PlayApp index={index as unknown as PackIndex} initialTheme={theme} initialTask={task} />;
}
