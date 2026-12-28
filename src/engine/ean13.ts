import { rectPath, type Path } from './path';

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function checkDigit(first12: string): number {
  const sum = [...first12].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10;
}

export function normalizeEan(input: string): { digits: string } | { error: string } {
  const d = input.replace(/[\s-]/g, '');
  if (!/^\d*$/.test(d)) return { error: 'Use digits only.' };
  if (d.length !== 12 && d.length !== 13) return { error: `Enter 12 or 13 digits. You entered ${d.length}.` };
  const check = checkDigit(d.slice(0, 12));
  if (d.length === 13 && Number(d[12]) !== check) return { error: `The check digit should be ${check}, not ${d[12]}.` };
  return { digits: d.slice(0, 12) + check };
}

/** 95 modules, `1` for a bar. */
export function eanModules(digits: string): string {
  const right = (d: string) => [...L[Number(d)]].map((b) => (b === '1' ? '0' : '1')).join('');
  const g = (d: string) => [...right(d)].reverse().join('');
  const parity = PARITY[Number(digits[0])];
  const left = [...digits.slice(1, 7)].map((d, i) => (parity[i] === 'L' ? L[Number(d)] : g(d))).join('');
  return `101${left}01010${[...digits.slice(7)].map(right).join('')}101`;
}

export const EAN_TOTAL_MODULES = 113; // 11 quiet + 95 + 7 quiet
export function eanBars(digits: string, w: number, h: number): Path {
  const bits = eanModules(digits);
  const x = w / EAN_TOTAL_MODULES;
  const path: Path = [];
  for (let i = 0; i < 95; i++) {
    if (bits[i] === '0') continue;
    let n = 1;
    while (bits[i + n] === '1') n++;
    const guard = i < 3 || (i >= 45 && i < 50) || i >= 92;
    path.push(...rectPath((11 + i) * x, x * 2, n * x, h - x * (guard ? 6 : 11)));
    i += n;
  }
  return path;
}
