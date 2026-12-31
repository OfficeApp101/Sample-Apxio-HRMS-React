// ============================================================================
// Apxio HRMS — Typed Domain Event Bus & Integration Outbox
// Decouples core HRMS actions from notifications, webhooks, ERP sync, and
// audit middleware. Mirrors NestJS EventEmitter2 / BullMQ outbox semantics.
// ============================================================================

import { useEffect, useState } from 'react';
import { mintId } from '../engine/idGenerator';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export const EVENT_OUTBOX_STORAGE_KEY = 'apxio_domain_event_outbox_v1';

export type DomainEventType =
  | 'payroll.locked'
  | 'payroll.unlocked'
  | 'offer.approved'
  | 'associate.day1_confirmed'
  | 'exit.initiated'
  | 'invoice.irn_generated'
  | 'approval.decided'
  | 'dpdp.breach_logged';

export interface DomainEvent<TPayload = Record<string, unknown>> {
  id: string;
  type: DomainEventType;
  occurredAtIso: string;
  actor: string;
  tenantClientId?: string;
  payload: TPayload;
  deliveredToWebhooks: boolean;
}

type EventListener = (event: DomainEvent) => void;

const listeners = new Map<DomainEventType | '*', Set<EventListener>>();

export const onDomainEvent = (
  type: DomainEventType | '*',
  handler: EventListener
): (() => void) => {
  const bucket = listeners.get(type) ?? new Set<EventListener>();
  bucket.add(handler);
  listeners.set(type, bucket);
  return () => {
    bucket.delete(handler);
  };
};

export const readDomainEventOutbox = (): DomainEvent[] =>
  storageRepo.getJson<DomainEvent[]>(EVENT_OUTBOX_STORAGE_KEY, []);

export const markOutboxEventsDelivered = (eventIds: string[]): void => {
  if (eventIds.length === 0) return;
  const idSet = new Set(eventIds);
  const next = readDomainEventOutbox().map((evt) =>
    idSet.has(evt.id) ? { ...evt, deliveredToWebhooks: true } : evt
  );
  storageRepo.setJson(EVENT_OUTBOX_STORAGE_KEY, next);
  notifyAuxStoreChanged(EVENT_OUTBOX_STORAGE_KEY);
};

/** Emits a typed domain event to all subscribers & appends to the persistent Outbox (last 200) */
export const emitDomainEvent = <TPayload extends Record<string, unknown>>(params: {
  type: DomainEventType;
  actor: string;
  tenantClientId?: string;
  payload: TPayload;
}): DomainEvent<TPayload> => {
  const event: DomainEvent<TPayload> = {
    id: mintId('evt'),
    type: params.type,
    occurredAtIso: new Date().toISOString(),
    actor: params.actor,
    tenantClientId: params.tenantClientId,
    payload: params.payload,
    deliveredToWebhooks: false,
  };

  const prev = readDomainEventOutbox();
  storageRepo.setJson(EVENT_OUTBOX_STORAGE_KEY, [event, ...prev].slice(0, 200));
  notifyAuxStoreChanged(EVENT_OUTBOX_STORAGE_KEY);

  const targets = [
    ...(listeners.get(params.type) ?? []),
    ...(listeners.get('*') ?? []),
  ];
  targets.forEach((fn) => {
    try {
      fn(event);
    } catch {
      // Isolate listener failures
    }
  });

  return event;
};

/** Reactive hook for CommandCenter / Integration Hub to observe the Domain Event Outbox */
export const useDomainEventOutbox = () => {
  const [events, setEvents] = useState<DomainEvent[]>(readDomainEventOutbox);

  useEffect(() => {
    const sync = (): void => setEvents(readDomainEventOutbox());
    const unsub = onDomainEvent('*', sync);
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => {
      unsub();
      window.removeEventListener(AUX_UPDATED_EVENT, sync);
    };
  }, []);

  return { events, markOutboxEventsDelivered };
};
