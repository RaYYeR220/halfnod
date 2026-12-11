import { ImageResponse } from 'next/og';

/** Placeholder app icon (a switch: light disc, accent centre); final art comes with the design direction. */
const SIZES = ['180', '192', '512'] as const;

export const dynamicParams = false;

export function generateStaticParams(): { size: string }[] {
  return SIZES.map((size) => ({ size }));
}

export async function GET(_req: Request, ctx: { params: Promise<{ size: string }> }): Promise<Response> {
  const { size } = await ctx.params;
  const px = (SIZES as readonly string[]).includes(size) ? Number(size) : 192;
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0a0a0b' }}>
        <div
          style={{
            width: px * 0.56,
            height: px * 0.56,
            borderRadius: '50%',
            background: '#f7f5f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div style={{ width: px * 0.2, height: px * 0.2, borderRadius: '50%', background: '#ff5a1f' }} />
        </div>
      </div>
    ),
    { width: px, height: px },
  );
}
