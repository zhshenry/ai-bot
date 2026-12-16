export interface ClipboardCell {
  align?: string;
  parts: { text: string; href?: string }[];
}
export function tableFormats(rows: ClipboardCell[][]): { html: string; text: string } | undefined;
