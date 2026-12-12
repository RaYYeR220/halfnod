import { ImageResponse } from 'next/og';

/** The half-filled circle, full bleed: home screens round the corners themselves. */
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
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#17261f' }}>
        <svg width={px * 0.56} height={px * 0.56} viewBox="0 0 22 22">
          <circle cx="11" cy="11" r="9.5" fill="none" stroke="#e9efe9" strokeWidth="1.6" />
          <path d="M11 1.5a9.5 9.5 0 0 1 0 19z" fill="#e9efe9" />
        </svg>
      </div>
    ),
    { width: px, height: px },
  );
}
