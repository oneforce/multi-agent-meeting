import { deepClone } from "./object.js";
import { applyPatchOperations } from "./json-patch.js";

export class InMemoryTraceStore {
  constructor(records = []) {
    this.records = records.map(deepClone);
  }

  append(record) {
    const stored = deepClone(record);
    this.records.push(stored);
    return deepClone(stored);
  }

  query(filter = {}) {
    return this.records.filter((record) => {
      return Object.entries(filter).every(([key, value]) => value === undefined || record[key] === value);
    }).map(deepClone);
  }

  get(recordId) {
    return deepClone(this.records.find((record) => record.trace_id === recordId || record.record_id === recordId));
  }

  all() {
    return this.records.map(deepClone);
  }
}

export class InMemoryMessageStore {
  constructor(records = []) {
    this.records = new Map(records.map((record) => [record.message_id, deepClone(record)]));
  }

  save(message) {
    this.records.set(message.message_id, deepClone(message));
    return { message_ref: message.message_id };
  }

  get(messageId) {
    return deepClone(this.records.get(messageId));
  }

  query(filter = {}) {
    return [...this.records.values()].filter((message) => {
      return Object.entries(filter).every(([key, value]) => value === undefined || message[key] === value);
    }).map(deepClone);
  }
}

export class InMemoryEventStore {
  constructor(events = []) {
    this.events = events.map(deepClone);
    this.deadLetters = [];
  }

  append(event) {
    this.events.push(deepClone(event));
    return { event_ref: event.event_id };
  }

  appendDeadLetter(deadLetter) {
    this.deadLetters.push(deepClone(deadLetter));
    return { dead_letter_ref: deadLetter.dead_letter_id };
  }

  query(filter = {}) {
    return this.events.filter((event) => {
      return Object.entries(filter).every(([key, value]) => value === undefined || event[key] === value);
    }).map(deepClone);
  }
}

export class InMemoryStateStore {
  constructor(initial = {}) {
    this.states = new Map();
    for (const [meetingId, state] of Object.entries(initial)) {
      this.states.set(meetingId, { version: state.version ?? 0, state: deepClone(state.state ?? state) });
    }
  }

  ensure(meetingId, initialState = {}) {
    if (!this.states.has(meetingId)) {
      this.states.set(meetingId, { version: 0, state: deepClone(initialState) });
    }
    return this.get(meetingId);
  }

  get(meetingId) {
    const entry = this.states.get(meetingId) ?? { version: 0, state: {} };
    return deepClone(entry);
  }

  commit(meetingId, expectedVersion, operations) {
    const entry = this.states.get(meetingId) ?? { version: 0, state: {} };
    if (expectedVersion !== undefined && entry.version !== expectedVersion) {
      return {
        committed: false,
        reason: "state_version_conflict",
        current_version: entry.version,
        expected_version: expectedVersion
      };
    }
    const applied = applyPatchOperations(entry.state, operations);
    const nextEntry = { version: entry.version + 1, state: applied.state };
    this.states.set(meetingId, nextEntry);
    return {
      committed: true,
      previous_version: entry.version,
      state_version: nextEntry.version,
      state: deepClone(nextEntry.state),
      diffs: applied.diffs
    };
  }
}
