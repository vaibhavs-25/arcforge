import { describe, it, expect } from 'vitest';
import { FactResolver } from '../../src/factsource/factResolver.js';
import { MapFactSourceRegistry } from '../../src/factsource/registry.js';
import { InMemoryFactSource } from '../../src/factsource/adapters/inMemoryFactSource.js';
import type { FactLookup } from '../../src/factsource/factSource.js';

const orderLookup: FactLookup = { alias: 'order', lookup: 'orders', keyField: '_body.order_id' };

function resolverWith(source: InMemoryFactSource, opts = {}) {
  const registry = new MapFactSourceRegistry({ orders: source });
  return new FactResolver(registry, { timeoutMs: 100, maxRetries: 2, backoffMs: 1, cacheTtlMs: 5000, ...opts });
}

describe('FactResolver', () => {
  it('serves a cache hit without re-calling the source', async () => {
    const source = new InMemoryFactSource({ 'ORD-1': { refundable: 500 } });
    const resolver = resolverWith(source);

    const first = await resolver.resolve([orderLookup], { _body: { order_id: 'ORD-1' } });
    const second = await resolver.resolve([orderLookup], { _body: { order_id: 'ORD-1' } });

    expect(first['order']).toEqual({ kind: 'facts', facts: { refundable: 500 } });
    expect(second['order']).toEqual({ kind: 'facts', facts: { refundable: 500 } });
    expect(source.callCount).toBe(1); // second resolve came from cache
  });

  it('maps a timeout to unknown', async () => {
    const source = new InMemoryFactSource({ 'ORD-1': { refundable: 500 } }, { delayMs: 200 });
    const resolver = resolverWith(source, { timeoutMs: 20, maxRetries: 0 });

    const set = await resolver.resolve([orderLookup], { _body: { order_id: 'ORD-1' } });
    expect(set['order'].kind).toBe('unknown');
  });

  it('retries a transient failure and then succeeds', async () => {
    const source = new InMemoryFactSource({ 'ORD-1': { refundable: 500 } }, { script: ['transient'] });
    const resolver = resolverWith(source, { maxRetries: 2, backoffMs: 1 });

    const set = await resolver.resolve([orderLookup], { _body: { order_id: 'ORD-1' } });
    expect(set['order']).toEqual({ kind: 'facts', facts: { refundable: 500 } });
    expect(source.callCount).toBe(2); // one failure + one success
  });

  it('yields unknown when transient failures exhaust the retries', async () => {
    const source = new InMemoryFactSource(
      { 'ORD-1': { refundable: 500 } },
      { script: ['transient', 'transient', 'transient', 'transient'] },
    );
    const resolver = resolverWith(source, { maxRetries: 2, backoffMs: 1 });

    const set = await resolver.resolve([orderLookup], { _body: { order_id: 'ORD-1' } });
    expect(set['order'].kind).toBe('unknown');
    // Exhausted retries mean the source could not be reached — unavailable.
    expect(set['order']).toMatchObject({ kind: 'unknown', cause: 'unavailable' });
    expect(source.callCount).toBe(3); // initial + 2 retries
  });

  it('maps a timeout to unknown with cause "unavailable"', async () => {
    const source = new InMemoryFactSource({ 'ORD-1': { refundable: 500 } }, { delayMs: 200 });
    const resolver = resolverWith(source, { timeoutMs: 20, maxRetries: 0 });

    const set = await resolver.resolve([orderLookup], { _body: { order_id: 'ORD-1' } });
    expect(set['order']).toMatchObject({ kind: 'unknown', cause: 'unavailable' });
  });

  it('does NOT retry a definitive not-found (cause "not_found")', async () => {
    const source = new InMemoryFactSource({ 'ORD-1': { refundable: 500 } }, { script: ['notfound'] });
    const resolver = resolverWith(source, { maxRetries: 3, backoffMs: 1 });

    const set = await resolver.resolve([orderLookup], { _body: { order_id: 'ORD-1' } });
    expect(set['order']).toMatchObject({ kind: 'unknown', cause: 'not_found' });
    expect(source.callCount).toBe(1); // a 4xx/not-found is final — no retry
  });

  it('resolves multiple lookups and keys them by alias', async () => {
    const orders = new InMemoryFactSource({ 'ORD-1': { refundable: 500 } });
    const customers = new InMemoryFactSource({ 'CUST-9': { tier: 'gold' } });
    const registry = new MapFactSourceRegistry({ orders, customers });
    const resolver = new FactResolver(registry, { timeoutMs: 100, backoffMs: 1 });

    const lookups: FactLookup[] = [
      { alias: 'order', lookup: 'orders', keyField: '_body.order_id' },
      { alias: 'customer', lookup: 'customers', keyField: '_body.customer_id' },
    ];
    const set = await resolver.resolve(lookups, { _body: { order_id: 'ORD-1', customer_id: 'CUST-9' } });

    expect(set['order']).toEqual({ kind: 'facts', facts: { refundable: 500 } });
    expect(set['customer']).toEqual({ kind: 'facts', facts: { tier: 'gold' } });
  });

  it('is unknown when the key field is absent from the request', async () => {
    const source = new InMemoryFactSource({ 'ORD-1': { refundable: 500 } });
    const resolver = resolverWith(source);

    const set = await resolver.resolve([orderLookup], { _body: {} });
    expect(set['order'].kind).toBe('unknown');
    expect(source.callCount).toBe(0); // never consulted without a key
  });

  it('is unknown when no source is registered for the lookup id', async () => {
    const resolver = new FactResolver(new MapFactSourceRegistry({}), { timeoutMs: 50 });
    const set = await resolver.resolve([orderLookup], { _body: { order_id: 'ORD-1' } });
    expect(set['order'].kind).toBe('unknown');
  });
});
