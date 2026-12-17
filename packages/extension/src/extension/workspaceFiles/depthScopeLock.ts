const lockedProviders = new WeakSet<object>();

export function setDepthScopeLocked(provider: object, locked: boolean): void {
  if (locked) {
    lockedProviders.add(provider);
  } else {
    lockedProviders.delete(provider);
  }
}

export function isDepthScopeLocked(provider: object): boolean {
  return lockedProviders.has(provider);
}
