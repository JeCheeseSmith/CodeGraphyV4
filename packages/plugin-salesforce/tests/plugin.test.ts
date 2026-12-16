import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSalesforcePlugin } from '../src/plugin';
import { createWorkspaceRoot, removeWorkspaceRoot, writeWorkspaceFile } from './workspace';

const roots: string[] = [];

function createWorkspace(files: Record<string, string>) {
  const root = createWorkspaceRoot();
  roots.push(root);
  const absolute: Record<string, string> = {};
  for (const [relativePath, contents] of Object.entries(files)) {
    absolute[relativePath] = writeWorkspaceFile(root, relativePath, contents);
  }
  return { root, absolute };
}

async function indexedPlugin(root: string, absolutePaths: string[]) {
  const plugin = createSalesforcePlugin();
  await plugin.onPreAnalyze?.(
    absolutePaths.map(absolutePath => ({
      absolutePath,
      relativePath: path.relative(root, absolutePath),
      content: '',
    })),
    root,
  );
  return plugin;
}

const APEX = 'force-app/main/default/classes';
const LWC = 'force-app/main/default/lwc';

afterEach(() => {
  roots.splice(0).forEach(removeWorkspaceRoot);
});

describe('Apex analysis', () => {
  it('links inheritance, interfaces, static calls, instantiation, and type usage', async () => {
    const { root, absolute } = createWorkspace({
      [`${APEX}/BaseService.cls`]: 'public virtual class BaseService {}',
      [`${APEX}/Auditable.cls`]: 'public interface Auditable {}',
      [`${APEX}/Helper.cls`]: 'public class Helper { public static void run() {} }',
      [`${APEX}/Model.cls`]: 'public class Model {}',
      [`${APEX}/Repo.cls`]: 'public class Repo {}',
      [`${APEX}/AccountService.cls`]: `
        public class AccountService extends BaseService implements Auditable {
          // Ignored.run();
          private Model current;
          public void go() { Helper.run(); new Repo(); String s = 'Model'; }
        }`,
    });
    const plugin = await indexedPlugin(root, Object.values(absolute));
    const file = absolute[`${APEX}/AccountService.cls`];

    const result = await plugin.analyzeFile!(file, fs.readFileSync(file, 'utf8'), root);

    const edges = (result.relations ?? []).map(({ kind, sourceId, toFilePath }) =>
      `${kind}:${sourceId}:${path.basename(toFilePath ?? '')}`,
    ).sort();
    expect(edges).toEqual([
      'call:apex-static-call:Helper.cls',
      'implements:apex-implements:Auditable.cls',
      'inherit:apex-extends:BaseService.cls',
      'reference:apex-instantiation:Repo.cls',
      'reference:apex-type-reference:Model.cls',
    ]);
  });

  it('emits symbols for classes, methods, and triggers with line ranges', async () => {
    const { root, absolute } = createWorkspace({
      [`${APEX}/Foo.cls`]: 'public class Foo {\n  public void bar() {\n  }\n}\n',
      'force-app/main/default/triggers/FooTrigger.trigger':
        'trigger FooTrigger on Account (before insert) {\n  Foo.bar();\n}\n',
    });
    const plugin = await indexedPlugin(root, Object.values(absolute));

    const cls = await plugin.analyzeFile!(absolute[`${APEX}/Foo.cls`], 'public class Foo {\n  public void bar() {\n  }\n}\n', root);
    expect(cls.symbols).toMatchObject([
      { id: `${APEX}/Foo.cls#Foo:class`, kind: 'class', range: { startLine: 1, endLine: 4 } },
      { id: `${APEX}/Foo.cls#Foo.bar:method`, kind: 'method', range: { startLine: 2, endLine: 3 } },
    ]);

    const triggerPath = absolute['force-app/main/default/triggers/FooTrigger.trigger'];
    const trigger = await plugin.analyzeFile!(
      triggerPath,
      'trigger FooTrigger on Account (before insert) {\n  Foo.bar();\n}\n',
      root,
    );
    expect(trigger.symbols).toMatchObject([
      { kind: 'trigger', metadata: { pluginKind: 'apex-trigger' } },
    ]);
    expect(trigger.relations).toMatchObject([
      { kind: 'call', toFilePath: absolute[`${APEX}/Foo.cls`] },
    ]);
  });

  it('builds a method-level call graph with symbol endpoints', async () => {
    const service = [
      'public class Service extends Base {',
      '  private Repo repo = new Repo();',
      '  public void run() { helper(); this.helper(); repo.load(1); Util.format(2); }',
      '  private void helper() { Util.format(3); }',
      '}',
    ].join('\n');
    const { root, absolute } = createWorkspace({
      [`${APEX}/Service.cls`]: service,
      [`${APEX}/Base.cls`]: 'public virtual class Base {}',
      [`${APEX}/Repo.cls`]: 'public class Repo { public void load(Integer id) {} }',
      [`${APEX}/Util.cls`]: 'public class Util { public static String format(Integer v) { return null; } }',
    });
    const plugin = await indexedPlugin(root, Object.values(absolute));

    const { relations = [] } = await plugin.analyzeFile!(absolute[`${APEX}/Service.cls`], service, root);
    const summarize = (kind: string) => relations
      .filter(relation => relation.kind === kind)
      .map(relation => [
        relation.fromSymbolId?.split('#')[1],
        relation.toSymbolId?.split('#')[1] ?? relation.metadata?.memberName ?? relation.specifier,
        path.basename(relation.toFilePath ?? ''),
      ].join(' -> '))
      .sort();

    expect(summarize('inherit')).toEqual(['Service:class -> Base -> Base.cls']);
    expect(summarize('call')).toEqual([
      'Service.helper:method -> format -> Util.cls',
      'Service.run:method -> Service.helper:method -> Service.cls',
      'Service.run:method -> format -> Util.cls',
      'Service.run:method -> load -> Repo.cls',
    ]);
  });

  it('skips symbols when the symbol feature is disabled', async () => {
    const { root, absolute } = createWorkspace({ [`${APEX}/Foo.cls`]: 'public class Foo {}' });
    const plugin = await indexedPlugin(root, Object.values(absolute));

    const result = await plugin.analyzeFile!(
      absolute[`${APEX}/Foo.cls`],
      'public class Foo {}',
      root,
      { fileSystem: {} as never, features: { symbols: false } },
    );

    expect(result.symbols).toBeUndefined();
  });

  it('resolves sibling classes without a workspace index', async () => {
    const { root, absolute } = createWorkspace({
      [`${APEX}/A.cls`]: 'public class A { B b; }',
      [`${APEX}/B.cls`]: 'public class B {}',
    });

    const result = await createSalesforcePlugin().analyzeFile!(
      absolute[`${APEX}/A.cls`],
      'public class A { B b; }',
      root,
    );

    expect(result.relations).toMatchObject([{ toFilePath: absolute[`${APEX}/B.cls`] }]);
  });
});

describe('Lightning Web Component analysis', () => {
  const component = (name: string, script: string, html = '<template></template>') => ({
    [`${LWC}/${name}/${name}.js`]: script,
    [`${LWC}/${name}/${name}.html`]: html,
  });

  it('links component imports, Apex methods, and bundle files', async () => {
    const script = `
      import { LightningElement, wire } from 'lwc';
      import getContacts from '@salesforce/apex/ContactController.getContacts';
      import label from '@salesforce/label/c.Greeting';
      import helper from 'c/formatHelper';
      import template from './alt.html';
      // import ignored from 'c/ghost';
      export default class ContactList extends LightningElement {}
    `;
    const { root, absolute } = createWorkspace({
      ...component('contactList', script),
      ...component('formatHelper', 'export default function format() {}'),
      [`${LWC}/contactList/alt.html`]: '<template></template>',
      [`${LWC}/contactList/contactList.css`]: '',
      [`${LWC}/contactList/contactList.js-meta.xml`]: '<LightningComponentBundle/>',
      [`${APEX}/ContactController.cls`]: 'public class ContactController {}',
    });
    const plugin = await indexedPlugin(root, Object.values(absolute));

    const result = await plugin.analyzeFile!(absolute[`${LWC}/contactList/contactList.js`], script, root);

    const edges = (result.relations ?? []).map(({ kind, sourceId, toFilePath }) =>
      `${kind}:${sourceId}:${path.basename(toFilePath ?? '')}`,
    ).sort();
    expect(edges).toEqual([
      'call:lwc-apex-method:ContactController.cls',
      'import:lwc-bundle-import:alt.html',
      'import:lwc-component-import:formatHelper.js',
      'reference:lwc-bundle-config:contactList.js-meta.xml',
      'reference:lwc-bundle-stylesheet:contactList.css',
      'reference:lwc-bundle-template:contactList.html',
    ]);
    expect(result.relations?.find(relation => relation.sourceId === 'lwc-apex-method')?.metadata)
      .toEqual({ className: 'ContactController', method: 'getContacts', memberName: 'getContacts' });
  });

  it('links child components used in templates', async () => {
    const html = `
      <template>
        <!-- <c-ghost-card></c-ghost-card> -->
        <c-child-card record={record}></c-child-card>
        <lightning-button label="x"></lightning-button>
      </template>`;
    const { root, absolute } = createWorkspace({
      ...component('parent', 'export default class Parent {}', html),
      ...component('childCard', 'export default class ChildCard {}'),
    });
    const plugin = await indexedPlugin(root, Object.values(absolute));

    const result = await plugin.analyzeFile!(absolute[`${LWC}/parent/parent.html`], html, root);

    expect(result.relations).toMatchObject([{
      kind: 'reference',
      sourceId: 'lwc-template-component',
      toFilePath: absolute[`${LWC}/childCard/childCard.js`],
      metadata: { component: 'childCard' },
    }]);
  });

  it('links named component imports to the imported function', async () => {
    const script = "import { formatName, trim as t } from 'c/formatHelper';";
    const { root, absolute } = createWorkspace({
      ...component('user', script),
      ...component('formatHelper', 'export function formatName() {}'),
    });
    const plugin = await indexedPlugin(root, Object.values(absolute));

    const { relations = [] } = await plugin.analyzeFile!(absolute[`${LWC}/user/user.js`], script, root);

    expect(relations.filter(relation => relation.sourceId === 'lwc-component-import')
      .map(relation => relation.metadata?.importedName)).toEqual(['formatName', 'trim']);
  });

  it('ignores JavaScript and HTML outside LWC bundles', async () => {
    const { root, absolute } = createWorkspace({ 'src/app.js': "import 'c/anything';", 'src/page.html': '<c-x></c-x>' });
    const plugin = await indexedPlugin(root, Object.values(absolute));

    expect((await plugin.analyzeFile!(absolute['src/app.js'], "import 'c/anything';", root)).relations).toEqual([]);
    expect((await plugin.analyzeFile!(absolute['src/page.html'], '<c-x></c-x>', root)).relations).toEqual([]);
  });

  it('requests dependents for re-analysis when a class or component appears', async () => {
    const { root, absolute } = createWorkspace({
      ...component('card', 'export default class Card {}'),
      [`${APEX}/Existing.cls`]: 'public class Existing {}',
    });
    const plugin = await indexedPlugin(root, Object.values(absolute));
    const added = writeWorkspaceFile(root, `${APEX}/Added.cls`, 'public class Added {}');

    const targets = await plugin.onFilesChanged!(
      [{ absolutePath: added, relativePath: `${APEX}/Added.cls`, content: 'public class Added {}' }],
      root,
    );

    expect(targets).toEqual(expect.arrayContaining([
      `${APEX}/Existing.cls`,
      `${APEX}/Added.cls`,
      `${LWC}/card/card.js`,
    ]));

    expect(await plugin.onFilesChanged!(
      [{ absolutePath: added, relativePath: `${APEX}/Added.cls`, content: 'public class Added {}' }],
      root,
    )).toEqual([]);
  });
});

describe('createSalesforcePlugin', () => {
  it('exposes manifest metadata and graph capabilities', () => {
    const plugin = createSalesforcePlugin();

    expect(plugin).toMatchObject({
      id: 'codegraphy.salesforce',
      name: 'Salesforce',
      supportedExtensions: ['.cls', '.trigger', '.js', '.html'],
    });
    expect(plugin.contributeGraphScopeCapabilities?.()).toMatchObject({
      edgeTypes: ['import', 'call', 'inherit', 'implements', 'reference'],
    });
    expect(plugin.contributeNodeTypes?.()).toMatchObject([
      { id: 'plugin:codegraphy.salesforce:symbol:apex-trigger', matchSymbolKinds: ['trigger'] },
    ]);
  });
});
