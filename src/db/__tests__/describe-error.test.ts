import { describe, expect, it } from 'vitest';

import { describeDbError } from '../describe-error';

describe('describeDbError', () => {
  it("shows the database's own message and code instead of Drizzle's query dump", () => {
    const cause = Object.assign(new Error('relation "environment_types" does not exist'), {
      code: '42P01',
    });
    const error = new Error('Failed query: insert into "environment_types" ... params: a,b', {
      cause,
    });
    expect(describeDbError(error)).toBe(
      'Query failed: relation "environment_types" does not exist (42P01)',
    );
  });

  it('falls back to the message, or the value itself', () => {
    expect(describeDbError(new Error('connect ECONNREFUSED'))).toBe('connect ECONNREFUSED');
    expect(describeDbError('boom')).toBe('boom');
  });
});
