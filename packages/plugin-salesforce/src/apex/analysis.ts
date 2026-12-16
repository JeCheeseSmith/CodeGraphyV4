import type { IAnalysisRelation, IAnalysisSymbol } from '@codegraphy-dev/plugin-api';
import type { SalesforceRegistry } from '../registry';
import { LineIndex, type SourceToken } from '../source';
import { parseApex, type ApexDeclaration, type ApexParseResult } from './parser';

export const APEX_LANGUAGE = 'apex';
export const APEX_TRIGGER_KIND = 'apex-trigger';

const DECLARATION_KEYWORDS = new Set(['class', 'interface', 'enum', 'trigger']);
const IDENTIFIER = /^[A-Za-z_]\w*$/;
/** Tokens that can directly precede an unqualified call expression. */
const CALL_CONTEXT = new Set([
  ';', '{', '}', '(', ',', '=', '!', '&', '|', '+', '-', '*', '/', '?', ':', 'return', 'else', 'throw',
]);
const VARIABLE_TERMINATORS = new Set(['=', ';', ',', ')', ':']);

interface AnalyzeOptions {
  relativePath: string;
  sourcePluginId: string;
  includeSymbols: boolean;
}

type NewRelation = Omit<IAnalysisRelation, 'fromFilePath' | 'resolvedPath' | 'toFilePath'> & {
  toFilePath: string | null;
};

export function analyzeApex(
  filePath: string,
  content: string,
  registry: SalesforceRegistry,
  options: AnalyzeOptions,
): { relations: IAnalysisRelation[]; symbols: IAnalysisSymbol[] } {
  const parsed = parseApex(content);
  const symbolIds = assignSymbolIds(parsed.declarations, options.relativePath);
  return {
    relations: extractApexRelations(filePath, parsed, registry, options.includeSymbols ? symbolIds : null),
    symbols: options.includeSymbols
      ? extractApexSymbols(filePath, content, parsed, symbolIds, options.sourcePluginId)
      : [],
  };
}

/** Stable symbol ids; overloads get a numeric suffix so each declaration stays unique. */
export function assignSymbolIds(
  declarations: readonly ApexDeclaration[],
  relativePath: string,
): Map<ApexDeclaration, string> {
  const ids = new Map<ApexDeclaration, string>();
  const used = new Set<string>();

  for (const declaration of declarations) {
    const baseId = `${relativePath}#${declaration.qualifiedName}:${declaration.kind}`;
    let id = baseId;
    for (let overload = 2; used.has(id); overload += 1) {
      id = `${baseId}~${overload}`;
    }
    used.add(id);
    ids.set(declaration, id);
  }

  return ids;
}

export function extractApexRelations(
  filePath: string,
  parsed: ApexParseResult,
  registry: SalesforceRegistry,
  symbolIds: ReadonlyMap<ApexDeclaration, string> | null,
): IAnalysisRelation[] {
  const relations: IAnalysisRelation[] = [];
  const seen = new Set<string>();
  const resolved = new Map<string, string | null>();
  const { tokens, declarations } = parsed;

  const resolveClass = (className: string): string | null => {
    const key = className.toLowerCase();
    if (!resolved.has(key)) {
      resolved.set(key, registry.resolveApexClass(className, filePath));
    }
    return resolved.get(key) ?? null;
  };

  const symbolIdOf = (declaration: ApexDeclaration | undefined): string | undefined =>
    declaration ? symbolIds?.get(declaration) : undefined;

  const addRelation = (relation: NewRelation, dedupeKey: string): void => {
    if (!relation.toFilePath) {
      return;
    }

    const key = [
      relation.kind,
      relation.sourceId,
      relation.fromSymbolId ?? '',
      relation.toFilePath,
      dedupeKey,
    ].join(':');
    if (seen.has(key)) {
      return;
    }

    seen.add(key);
    relations.push({
      ...relation,
      fromFilePath: filePath,
      resolvedPath: relation.toFilePath,
    });
  };

  const enclosingDeclaration = (offset: number): ApexDeclaration | undefined => {
    let best: ApexDeclaration | undefined;
    for (const declaration of declarations) {
      if (
        declaration.startIndex <= offset
        && offset < declaration.endIndex
        && (!best || declaration.startIndex >= best.startIndex)
      ) {
        best = declaration;
      }
    }
    return best;
  };

  const ownerPrefix = (declaration: ApexDeclaration | undefined): string => {
    if (!declaration) {
      return '';
    }
    const qualifiedName = declaration.kind === 'method'
      ? declaration.qualifiedName.slice(0, declaration.qualifiedName.lastIndexOf('.'))
      : declaration.qualifiedName;
    return `${qualifiedName}.`.toLowerCase();
  };

  const sameFileMethod = (name: string, from: ApexDeclaration | undefined): ApexDeclaration | undefined => {
    const prefix = ownerPrefix(from);
    return declarations.find(candidate =>
      candidate.kind === 'method'
      && candidate.qualifiedName.toLowerCase() === `${prefix}${name.toLowerCase()}`,
    );
  };

  const variableTypes = collectVariableTypes(tokens, resolveClass);

  for (const supertype of parsed.supertypes) {
    const segments = supertype.name.split('.');
    const className = segments.find(segment => resolveClass(segment)) ?? segments[0];
    const owner = declarations.find(declaration => declaration.qualifiedName === supertype.ownerQualifiedName);
    addRelation({
      kind: supertype.relation,
      sourceId: supertype.relation === 'inherit' ? 'apex-extends' : 'apex-implements',
      toFilePath: resolveClass(className),
      specifier: className,
      ...withFromSymbol(symbolIdOf(owner)),
    }, className.toLowerCase());
  }

  tokens.forEach((token, index) => {
    if (parsed.consumedTokens.has(index) || !IDENTIFIER.test(token.text)) {
      return;
    }

    const previous = tokens[index - 1]?.text.toLowerCase();
    if (previous === '.' || (previous && DECLARATION_KEYWORDS.has(previous))) {
      return;
    }

    const caller = enclosingDeclaration(token.index);
    const from = withFromSymbol(symbolIdOf(caller));
    const targetPath = resolveClass(token.text);
    const member = readMemberCall(tokens, index);

    if (targetPath) {
      if (member) {
        addRelation({
          kind: 'call',
          sourceId: 'apex-static-call',
          toFilePath: targetPath,
          specifier: token.text,
          metadata: { memberName: member, className: token.text },
          ...from,
        }, member.toLowerCase());
      } else {
        addRelation({
          kind: 'reference',
          sourceId: previous === 'new' ? 'apex-instantiation' : 'apex-type-reference',
          toFilePath: targetPath,
          specifier: token.text,
          ...from,
        }, token.text.toLowerCase());
      }
      return;
    }

    const variableType = variableTypes.get(token.text.toLowerCase());
    if (variableType && member) {
      addRelation({
        kind: 'call',
        sourceId: 'apex-instance-call',
        toFilePath: resolveClass(variableType),
        specifier: variableType,
        metadata: { memberName: member, className: variableType },
        ...from,
      }, `${variableType}.${member}`.toLowerCase());
      return;
    }

    if (tokens[index + 1]?.text === '(' && isCallContext(tokens, index)) {
      const target = sameFileMethod(token.text, caller);
      const targetId = symbolIdOf(target);
      if (target && targetId && target !== caller) {
        addRelation({
          kind: 'call',
          sourceId: 'apex-local-call',
          toFilePath: filePath,
          specifier: token.text,
          toSymbolId: targetId,
          ...from,
        }, targetId);
      }
    }
  });

  return relations;
}

export function extractApexSymbols(
  filePath: string,
  content: string,
  parsed: ApexParseResult,
  symbolIds: ReadonlyMap<ApexDeclaration, string>,
  sourcePluginId: string,
): IAnalysisSymbol[] {
  const lines = new LineIndex(content);

  return parsed.declarations.map((declaration) => {
    const start = lines.locate(declaration.startIndex);
    const end = lines.locate(Math.max(declaration.startIndex, declaration.endIndex - 1));

    return {
      id: symbolIds.get(declaration) as string,
      name: declaration.name,
      kind: declaration.kind,
      filePath,
      signature: declaration.signature,
      range: {
        startLine: start.line,
        startColumn: start.column,
        endLine: end.line,
        endColumn: end.column + 1,
      },
      metadata: {
        language: APEX_LANGUAGE,
        source: sourcePluginId,
        ...(declaration.kind === 'trigger' ? { pluginKind: APEX_TRIGGER_KIND } : {}),
      },
    };
  });
}

function withFromSymbol(symbolId: string | undefined): { fromSymbolId?: string } {
  return symbolId ? { fromSymbolId: symbolId } : {};
}

/** `Name.member(` yields `member`; anything else yields null. */
function readMemberCall(tokens: SourceToken[], index: number): string | null {
  const member = tokens[index + 2]?.text;
  return tokens[index + 1]?.text === '.' && IDENTIFIER.test(member ?? '') && tokens[index + 3]?.text === '('
    ? member
    : null;
}

function isCallContext(tokens: SourceToken[], index: number): boolean {
  const previous = tokens[index - 1]?.text.toLowerCase();
  if (previous === '.') {
    return tokens[index - 2]?.text.toLowerCase() === 'this';
  }
  return previous === undefined || CALL_CONTEXT.has(previous);
}

/** Maps variable, field, and parameter names to the project class they are declared with. */
function collectVariableTypes(
  tokens: SourceToken[],
  resolveClass: (className: string) => string | null,
): Map<string, string> {
  const variables = new Map<string, string>();

  tokens.forEach((token, index) => {
    if (!IDENTIFIER.test(token.text) || tokens[index - 1]?.text === '.' || !resolveClass(token.text)) {
      return;
    }

    const nameToken = tokens[index + 1];
    const terminator = tokens[index + 2]?.text;
    if (
      nameToken
      && IDENTIFIER.test(nameToken.text)
      && terminator !== undefined
      && VARIABLE_TERMINATORS.has(terminator)
    ) {
      variables.set(nameToken.text.toLowerCase(), token.text);
    }
  });

  return variables;
}
