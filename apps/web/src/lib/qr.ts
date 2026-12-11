import { encode } from 'uqr';

/**
 * A QR code as one SVG path (dark modules as horizontal runs), drawn on a `size`×`size` grid that
 * includes the quiet zone. Shared by the site and the extension so both draw the same code.
 */
export function qrPath(text: string, border = 2): { size: number; d: string } {
  const qr = encode(text, { ecc: 'M', border });
  let d = '';
  qr.data.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      if (!row[x]) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < row.length && row[x + w]) w++;
      d += `M${x} ${y}h${w}v1h-${w}z`;
      x += w;
    }
  });
  return { size: qr.size, d };
}
