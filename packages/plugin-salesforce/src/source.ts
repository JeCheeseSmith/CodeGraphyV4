export interface SourceToken {
  text: string;
  index: number;
}

/**
 * Replaces comments (and optionally string contents) with spaces so offsets
 * and line numbers still match the original source.
 */
export function maskSource(content: string, options: { maskStrings: boolean }): string {
  const output = content.split('');
  let index = 0;

  const blank = (from: number, to: number): void => {
    for (let position = from; position < to; position += 1) {
      if (output[position] !== '\n' && output[position] !== '\r') {
        output[position] = ' ';
      }
    }
  };

  while (index < content.length) {
    const char = content[index];
    const next = content[index + 1];

    if (char === '/' && next === '/') {
      const end = findLineEnd(content, index);
      blank(index, end);
      index = end;
    } else if (char === '/' && next === '*') {
      const closing = content.indexOf('*/', index + 2);
      const end = closing === -1 ? content.length : closing + 2;
      blank(index, end);
      index = end;
    } else if (char === '\'' || char === '"' || char === '`') {
      const end = findStringEnd(content, index, char);
      if (options.maskStrings) {
        blank(index + 1, Math.max(index + 1, end - 1));
      }
      index = end;
    } else {
      index += 1;
    }
  }

  return output.join('');
}

export function tokenize(maskedContent: string): SourceToken[] {
  const tokens: SourceToken[] = [];
  for (const match of maskedContent.matchAll(/[A-Za-z_$][\w$]*|\S/g)) {
    tokens.push({ text: match[0], index: match.index });
  }
  return tokens;
}

export class LineIndex {
  private readonly lineStarts: number[] = [0];

  constructor(content: string) {
    for (let index = 0; index < content.length; index += 1) {
      if (content[index] === '\n') {
        this.lineStarts.push(index + 1);
      }
    }
  }

  /** One-based line and column for a zero-based offset. */
  locate(offset: number): { line: number; column: number } {
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.lineStarts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return { line: low + 1, column: offset - this.lineStarts[low] + 1 };
  }
}

function findLineEnd(content: string, from: number): number {
  const end = content.indexOf('\n', from);
  return end === -1 ? content.length : end;
}

function findStringEnd(content: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < content.length) {
    const char = content[index];
    if (char === '\\') {
      index += 2;
      continue;
    }
    if (char === quote) {
      return index + 1;
    }
    if (char === '\n' && quote !== '`') {
      return index;
    }
    index += 1;
  }
  return content.length;
}
