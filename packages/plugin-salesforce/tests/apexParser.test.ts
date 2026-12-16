import { describe, expect, it } from 'vitest';
import { parseApex } from '../src/apex/parser';

describe('parseApex', () => {
  it('finds types, nested types, methods, and constructors', () => {
    const { declarations } = parseApex(`
      public with sharing class AccountService extends BaseService implements Auditable, Runnable {
        private Integer count = compute();
        public AccountService() { count = 1; }
        @AuraEnabled(cacheable=true)
        public static List<Account> getAccounts(String name) {
          if (name != null) { return [SELECT Id FROM Account]; }
          return null;
        }
        public class Inner { public void run() {} }
        public enum Mode { FAST, SLOW }
      }
    `);

    expect(declarations.map(({ kind, qualifiedName }) => `${kind}:${qualifiedName}`)).toEqual([
      'class:AccountService',
      'method:AccountService.AccountService',
      'method:AccountService.getAccounts',
      'class:AccountService.Inner',
      'method:AccountService.Inner.run',
      'enum:AccountService.Mode',
    ]);
  });

  it('reads signatures without annotations and ignores comments and strings', () => {
    const { declarations } = parseApex(`
      // class Fake {}
      global interface Worker { /* void hidden(); */ void work(String s); }
      class Holder { String text = 'class Nope { void x() {} }'; }
    `);

    expect(declarations.map(({ qualifiedName }) => qualifiedName)).toEqual([
      'Worker',
      'Worker.work',
      'Holder',
    ]);
    expect(declarations[1].signature).toBe('void work(String s)');
  });

  it('records extends and implements clauses', () => {
    const { supertypes } = parseApex(
      'public class A extends Outer.Base implements B, C<D> {} public interface I extends J, K {}',
    );

    expect(supertypes).toEqual([
      { name: 'Outer.Base', relation: 'inherit', ownerQualifiedName: 'A' },
      { name: 'B', relation: 'implements', ownerQualifiedName: 'A' },
      { name: 'C', relation: 'implements', ownerQualifiedName: 'A' },
      { name: 'J', relation: 'inherit', ownerQualifiedName: 'I' },
      { name: 'K', relation: 'inherit', ownerQualifiedName: 'I' },
    ]);
  });

  it('parses triggers', () => {
    const { declarations } = parseApex(
      'trigger AccountTrigger on Account (before insert) { Handler.run(Trigger.new); }',
    );

    expect(declarations).toMatchObject([{ kind: 'trigger', name: 'AccountTrigger' }]);
  });
});
