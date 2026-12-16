import { maskSource, tokenize, type SourceToken } from '../source';

export type ApexDeclarationKind = 'class' | 'interface' | 'enum' | 'trigger' | 'method';

export interface ApexDeclaration {
  kind: ApexDeclarationKind;
  name: string;
  qualifiedName: string;
  signature: string;
  startIndex: number;
  endIndex: number;
}

export interface ApexSupertype {
  /** Possibly dotted name such as `Outer.Base`. */
  name: string;
  relation: 'inherit' | 'implements';
  /** Qualified name of the declaring type. */
  ownerQualifiedName: string;
}

export interface ApexParseResult {
  tokens: SourceToken[];
  declarations: ApexDeclaration[];
  supertypes: ApexSupertype[];
  /** Token positions already represented by a supertype relation. */
  consumedTokens: Set<number>;
}

interface Frame {
  kind: 'type' | 'block';
  qualifiedName: string;
  declaration?: ApexDeclaration;
}

const TYPE_KEYWORDS = new Set(['class', 'interface', 'enum']);
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * Lightweight structural parse of an Apex class, interface, enum, or trigger.
 * It tracks braces to find declarations and ignores method bodies.
 */
export function parseApex(content: string): ApexParseResult {
  const tokens = tokenize(maskSource(content, { maskStrings: true }));
  const result: ApexParseResult = {
    tokens,
    declarations: [],
    supertypes: [],
    consumedTokens: new Set(),
  };
  const stack: Frame[] = [];
  const sliceSignature = (from: number, to: number): string =>
    content.slice(from, to).replace(/\s+/g, ' ').trim();
  let memberStart = 0;
  let index = 0;

  while (index < tokens.length) {
    const token = tokens[index];
    const top = stack[stack.length - 1];

    if (token.text === '}') {
      const frame = stack.pop();
      if (frame?.declaration) {
        frame.declaration.endIndex = token.index + 1;
      }
      memberStart = index + 1;
      index += 1;
      continue;
    }

    if (token.text === '{') {
      stack.push({ kind: 'block', qualifiedName: top?.qualifiedName ?? '' });
      memberStart = index + 1;
      index += 1;
      continue;
    }

    if (top && top.kind === 'block') {
      index += 1;
      continue;
    }

    if (token.text === ';') {
      memberStart = index + 1;
      index += 1;
      continue;
    }

    if (token.text === '@') {
      index = skipAnnotation(tokens, index + 1);
      memberStart = index;
      continue;
    }

    const startIndex = tokens[memberStart]?.index ?? token.index;

    if (TYPE_KEYWORDS.has(token.text.toLowerCase()) && isDeclarationName(tokens, index)) {
      const opening = findHeaderEnd(tokens, index + 2);
      if (opening === -1) {
        index += 2;
        continue;
      }

      const name = tokens[index + 1].text;
      const qualifiedName = top ? `${top.qualifiedName}.${name}` : name;
      const declaration = createDeclaration({
        kind: token.text.toLowerCase() as ApexDeclarationKind,
        name,
        qualifiedName,
        signature: sliceSignature(startIndex, tokens[opening].index),
        startIndex,
      });
      result.declarations.push(declaration);
      collectSupertypes(tokens, index + 2, opening, qualifiedName, result);
      stack.push({ kind: 'type', qualifiedName, declaration });
      index = opening + 1;
      memberStart = index;
      continue;
    }

    if (!top && token.text.toLowerCase() === 'trigger' && isDeclarationName(tokens, index)) {
      const opening = findHeaderEnd(tokens, index + 2);
      if (opening !== -1) {
        const name = tokens[index + 1].text;
        const declaration = createDeclaration({
          kind: 'trigger',
          name,
          qualifiedName: name,
          signature: sliceSignature(token.index, tokens[opening].index),
          startIndex: token.index,
        });
        result.declarations.push(declaration);
        stack.push({ kind: 'block', qualifiedName: name, declaration });
        index = opening + 1;
        memberStart = index;
        continue;
      }
    }

    if (token.text === '(' && top && isMethodHeader(tokens, memberStart, index)) {
      const closing = findClosingParenthesis(tokens, index);
      const name = tokens[index - 1].text;
      const next = tokens[closing + 1];
      const declaration = createDeclaration({
        kind: 'method',
        name,
        qualifiedName: `${top.qualifiedName}.${name}`,
        signature: sliceSignature(startIndex, (tokens[closing]?.index ?? startIndex) + 1),
        startIndex,
      });
      result.declarations.push(declaration);

      if (next?.text === '{') {
        stack.push({ kind: 'block', qualifiedName: top.qualifiedName, declaration });
        index = closing + 2;
      } else {
        declaration.endIndex = tokens[closing].index + 1;
        index = closing + 1;
      }
      memberStart = index;
      continue;
    }

    index += 1;
  }

  return result;
}

function createDeclaration(
  declaration: Omit<ApexDeclaration, 'endIndex'>,
): ApexDeclaration {
  return { ...declaration, endIndex: declaration.startIndex + declaration.signature.length };
}

function isDeclarationName(tokens: SourceToken[], keywordIndex: number): boolean {
  const name = tokens[keywordIndex + 1];
  return Boolean(name && IDENTIFIER.test(name.text)) && tokens[keywordIndex - 1]?.text !== '.';
}

function findHeaderEnd(tokens: SourceToken[], from: number): number {
  for (let index = from; index < tokens.length; index += 1) {
    if (tokens[index].text === '{') {
      return index;
    }
    if (tokens[index].text === ';') {
      return -1;
    }
  }
  return -1;
}

function skipAnnotation(tokens: SourceToken[], from: number): number {
  let index = from + 1;
  while (tokens[index]?.text === '.' && tokens[index + 1]) {
    index += 2;
  }
  return tokens[index]?.text === '(' ? findClosingParenthesis(tokens, index) + 1 : index;
}

function findClosingParenthesis(tokens: SourceToken[], openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < tokens.length; index += 1) {
    if (tokens[index].text === '(') {
      depth += 1;
    } else if (tokens[index].text === ')') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return tokens.length - 1;
}

function isMethodHeader(tokens: SourceToken[], memberStart: number, parenthesisIndex: number): boolean {
  if (!IDENTIFIER.test(tokens[parenthesisIndex - 1]?.text ?? '')) {
    return false;
  }

  for (let index = memberStart; index < parenthesisIndex; index += 1) {
    if (tokens[index].text === '=') {
      return false;
    }
  }

  const closing = findClosingParenthesis(tokens, parenthesisIndex);
  const next = tokens[closing + 1]?.text;
  return next === '{' || next === ';';
}

function collectSupertypes(
  tokens: SourceToken[],
  from: number,
  to: number,
  ownerQualifiedName: string,
  result: ApexParseResult,
): void {
  let mode: ApexSupertype['relation'] | null = null;
  let genericDepth = 0;
  let current: number[] = [];

  const flush = (): void => {
    if (mode && current.length > 0) {
      const name = current
        .map(position => tokens[position].text)
        .filter(text => text !== '.')
        .join('.');
      result.supertypes.push({ name, relation: mode, ownerQualifiedName });
      current.forEach(position => result.consumedTokens.add(position));
    }
    current = [];
  };

  for (let index = from; index < to; index += 1) {
    const text = tokens[index].text;
    const keyword = text.toLowerCase();

    if (text === '<') {
      genericDepth += 1;
    } else if (text === '>') {
      genericDepth = Math.max(0, genericDepth - 1);
    } else if (genericDepth > 0) {
      continue;
    } else if (keyword === 'extends' || keyword === 'implements') {
      flush();
      mode = keyword === 'extends' ? 'inherit' : 'implements';
    } else if (text === ',') {
      flush();
    } else if (mode && (IDENTIFIER.test(text) || text === '.')) {
      current.push(index);
    }
  }

  flush();
}
