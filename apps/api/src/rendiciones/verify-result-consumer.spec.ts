// Tests of how the consumer reads the result out of a verify.results stream entry (D23).
import { parseResult, RESULT_FIELD } from './verify-result-consumer.js';

describe('parseResult (D23)', () => {
  it('reads the JSON of the resultado field', () => {
    const fields = [
      RESULT_FIELD,
      '{"job_id":"j","gasto_id":7,"estado":"error"}',
    ];

    expect(parseResult(fields)).toEqual({
      job_id: 'j',
      gasto_id: 7,
      estado: 'error',
    });
  });

  it('names the fields it got when resultado is missing', () => {
    expect(() => parseResult(['otro', 'valor'])).toThrow(
      'Mensaje sin campo "resultado": otro valor',
    );
  });
});
